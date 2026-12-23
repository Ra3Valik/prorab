import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isMap, parseDocument, type Document } from 'yaml'
import { tr } from '../shared/i18n.ts'
import type { Command } from '../shared/types'
import { exec, systemTar } from './exec.ts'
import { planGitlab, SHARE } from './gitlab.ts'
import { parseWslPath } from './runner.ts'

const VERSION = '0.2.99'
/** Контрольные суммы из релиза nektos/act */
const BUILDS: Record<string, [file: string, sha256: string]> = {
  'win32-x64': ['act_Windows_x86_64.zip', 'f65de87205f8a45bf73d8fc63819cab65f60195f1e815a4c472e944af723d6a6'],
  'win32-arm64': ['act_Windows_arm64.zip', '61da54b51aa3bbb4597665d3b42b814ee3b7dce2b3c5462e261a8f62592d709c'],
  'linux-x64': ['act_Linux_x86_64.tar.gz', '244abf6b011257ae959be907d618a8243863991020190c9107e151b545e32cdd'],
  'linux-arm64': ['act_Linux_arm64.tar.gz', 'e7544abd0d74a06fd63a158a45c0f935c54a3f8759bf4c615034b1eb66d3a950'],
  'darwin-x64': ['act_Darwin_x86_64.tar.gz', '67129cc527906cad2cbfe90fbae73d0fc9c077d481c8fea2da874c94e0500203'],
  'darwin-arm64': ['act_Darwin_arm64.tar.gz', '53e650238211e6af86458c252e896dac30497eb16fecf08dd7fef4d9ce6eec5b'],
}
// ponytail: один образ на все версии Ubuntu, отдельные образы, если кому-то важна 22.04
const IMAGE = 'catthehacker/ubuntu:act-latest'
const RUNNERS = ['ubuntu-latest', 'ubuntu-24.04', 'ubuntu-22.04', 'ubuntu-slim', 'self-hosted']

const DEPLOY_NAME = /deploy|release|publish|выкат|выклад|депло|релиз|публик/i
const DEPLOY_RUN =
  /\b(rsync|ssh|scp|sftp|kubectl|helm|terraform|ansible-playbook|deploy|gh release|git push|twine upload)\b|\b(npm|pnpm|yarn|bun|cargo)\s+publish\b/i
const SECRET = /secrets\.(?!GITHUB_TOKEN\b)\w/

type Json = Record<string, any>

/** Шаг, который на своём компьютере выполнять нельзя: выкатка, чужие секреты или доступ к Docker */
export function isRisky(step: Json): boolean {
  return (
    DEPLOY_NAME.test(`${step.name ?? ''} ${step.id ?? ''} ${step.uses ?? ''}`) ||
    DEPLOY_RUN.test(String(step.run ?? '')) ||
    /\bdocker\b/.test(`${step.run ?? ''} ${step.uses ?? ''}`) ||
    SECRET.test(JSON.stringify(step))
  )
}

/** Почему задачу нельзя запустить целиком. null, если можно */
function jobProblem(id: string, job: Json): string | null {
  const os = JSON.stringify(job['runs-on'] ?? '')
  if (job.uses) return tr('вызывает другой workflow')
  if (/windows|macos/i.test(os) && !/ubuntu/i.test(os)) return tr('нужна Windows или macOS')
  if (job.environment || DEPLOY_NAME.test(`${id} ${job.name ?? ''}`)) return tr('выкатка')
  return null
}

type Plan = { name: string; event: string; doc: Document; jobs: { id: string; title: string; problem: string | null; skipped: string[] }[] }

/** Разбирает workflow и выключает в нём всё, что выходит за пределы компьютера */
export function planWorkflow(text: string): Plan | null {
  const doc = parseDocument(text)
  if (doc.errors.length || !isMap(doc.contents)) return null
  const flow: Json = doc.toJS()
  const events = typeof flow.on === 'string' ? [flow.on] : Array.isArray(flow.on) ? flow.on : Object.keys(flow.on ?? {})
  const event = ['pull_request', 'push', 'workflow_dispatch'].find((e) => events.includes(e))
  if (!event || !flow.jobs || typeof flow.jobs !== 'object') return null

  const jobs = Object.entries(flow.jobs as Record<string, Json>)
    .filter(([id, job]) => /^[\w-]+$/.test(id) && job && typeof job === 'object')
    .map(([id, job]) => {
      const problem = jobProblem(id, job)
      const skipped: string[] = []
      if (problem) doc.setIn(['jobs', id, 'if'], false)
      else {
        for (const [i, step] of (Array.isArray(job.steps) ? job.steps : []).entries()) {
          if (!step || !isRisky(step)) continue
          doc.setIn(['jobs', id, 'steps', i, 'if'], false)
          skipped.push(String(step.name ?? step.uses ?? step.run).split('\n')[0]!.slice(0, 60))
        }
      }
      return { id, title: String(job.name ?? id), problem, skipped }
    })
  return { name: String(flow.name ?? ''), event, doc, jobs }
}

const FOLDER = '.github/workflows'

/** Команды для всего пайплайна и для каждой его задачи */
function describe(plan: Omit<Plan, 'doc'>, command: string, missing: string[] = []): Command[] {
  const jobs = plan.jobs.filter((j) => !j.problem)
  if (!jobs.length) return []
  const skipped = [...plan.jobs.filter((j) => j.problem).map((j) => `${j.title} (${j.problem})`), ...jobs.flatMap((j) => j.skipped), ...missing]
  return [
    { kind: 'pipeline', command, title: plan.name, skipped },
    ...(jobs.length > 1 ? jobs.map((j): Command => ({ kind: 'pipeline', command: `${command} -j ${j.id}`, title: `${plan.name}: ${j.title}`, skipped: j.skipped })) : []),
  ]
}

/** Что из GitHub Actions и GitLab CI можно прогнать на этом компьютере */
export async function detectPipelines(path: string): Promise<Command[]> {
  const files = await readdir(join(path, FOLDER)).catch(() => [])
  const out: Command[] = []
  const gitlab = await planGitlab(path, isRisky, IMAGE)
  if (gitlab) {
    const [all, ...rest] = describe(gitlab, 'act -W .gitlab-ci.yml', gitlab.missing)
    if (all) out.push({ ...all, stages: gitlab.stages }, ...rest)
    // Настоящая сборка этой стадии ещё и отправляет образ, здесь только проверяем, что он собирается
    gitlab.images.forEach((command, i) => {
      const first = !all && i === 0
      const skipped = first ? gitlab.jobs.map((j) => `${j.title} (${j.problem})`) : []
      out.push({ kind: 'pipeline', command, title: tr('GitLab CI: сборка образа, без отправки'), skipped, ...(first ? { stages: gitlab.stages } : {}) })
    })
  }
  for (const file of files.filter((f) => /^[\w.-]+\.ya?ml$/.test(f)).sort()) {
    const plan = planWorkflow(await readFile(join(path, FOLDER, file), 'utf8').catch(() => ''))
    if (plan) out.push(...describe({ ...plan, name: plan.name || file }, `act -W ${FOLDER}/${file}`))
  }
  return out
}

const systemOf = (path: string) => (parseWslPath(path) ? 'linux' : process.platform)
const actFile = (dir: string, system: string) => join(dir, `act-${VERSION}-${system}`, system === 'win32' ? 'act.exe' : 'act')

export const hasAct = (dir: string, path: string) => existsSync(actFile(dir, systemOf(path)))

export async function installAct(dir: string, path: string): Promise<void> {
  const system = systemOf(path)
  const build = BUILDS[`${system}-${process.arch}`]
  if (!build) throw new Error(tr('Для этой системы нет готовой программы act'))
  const [file, sha256] = build
  let data: Buffer
  try {
    const response = await fetch(`https://github.com/nektos/act/releases/download/v${VERSION}/${file}`, { signal: AbortSignal.timeout(120_000) })
    if (!response.ok) throw new Error(String(response.status))
    data = Buffer.from(await response.arrayBuffer())
  } catch {
    throw new Error(tr('Не удалось скачать act. Проверьте интернет и попробуйте ещё раз'))
  }
  if (createHash('sha256').update(data).digest('hex') !== sha256) throw new Error(tr('Скачанный файл act повреждён или подменён, он не сохранён'))
  const target = actFile(dir, system)
  const folder = join(target, '..')
  await mkdir(folder, { recursive: true })
  const archive = join(dir, file)
  await writeFile(archive, data)
  const result = await exec(systemTar, ['-xf', archive, '-C', folder, system === 'win32' ? 'act.exe' : 'act'], { timeout: 60_000 })
  await rm(archive, { force: true })
  if (result.code !== 0 || !existsSync(target)) throw new Error(tr('Не удалось распаковать act'))
}

/** Убирает контейнеры прогона: если act прервать, сам он их не удалит */
async function removeContainers(distro: string | null, name: string): Promise<void> {
  const docker = (...args: string[]) =>
    distro === null ? exec('docker', args) : exec('wsl.exe', ['-d', distro, '--exec', 'docker', ...args])
  const find = async (...args: string[]) => (await docker(...args, '--filter', `name=act-${name}-`)).out.split(/\s+/).filter(Boolean)
  const containers = await find('ps', '-aq')
  if (containers.length) await docker('rm', '-f', '-v', ...containers)
  const volumes = await find('volume', 'ls', '-q')
  if (volumes.length) await docker('volume', 'rm', '-f', ...volumes)
  const networks = await find('network', 'ls', '-q')
  if (networks.length) await docker('network', 'rm', ...networks)
}

/** Готовит безопасную копию workflow и команду для её запуска */
export async function preparePipeline(dir: string, path: string, command: string): Promise<{ shell: string; clean(): Promise<void> }> {
  const [, source, job] = command.match(/^act -W (\.gitlab-ci\.yml|\.github\/workflows\/[\w.-]+)(?: -j ([\w-]+))?$/) ?? []
  const plan = source === '.gitlab-ci.yml' ? await planGitlab(path, isRisky, IMAGE) : source && planWorkflow(await readFile(join(path, source), 'utf8'))
  if (!plan) throw new Error(tr('Такой команды в проекте больше нет'))
  // По имени workflow act называет контейнеры, по нему же мы их потом находим
  const name = `prorab-${randomBytes(4).toString('hex')}`
  plan.doc.set('name', name)
  plan.doc.set('on', [plan.event])
  const copy = join(dir, `${name}.yml`)
  await mkdir(dir, { recursive: true })
  await writeFile(copy, plan.doc.toString({ lineWidth: 0 }).replaceAll(SHARE, `act-${name}-share`))

  const wsl = parseWslPath(path)
  const place = async (target: string) =>
    wsl ? (await exec('wsl.exe', ['-d', wsl.distro, '--exec', 'wslpath', '-u', target.replaceAll('\\', '/')])).out.trim() : target
  const quote = (value: string) => (systemOf(path) === 'win32' ? `"${value}"` : `'${value.replaceAll("'", `'\\''`)}'`)
  const [act, flow] = await Promise.all([place(actFile(dir, systemOf(path))), place(copy)])
  // Без этого act сам подхватит .env, .secrets и .vars проекта
  const nothing = quote(`${flow}.none`)
  const shell = [
    quote(act), plan.event, '-W', quote(flow), ...(job ? ['-j', job] : []),
    ...['--env-file', '--secret-file', '--var-file', '--input-file'].flatMap((flag) => [flag, nothing]),
    // Иначе act возьмёт настоящий токен из gh
    '-s', 'GITHUB_TOKEN=',
    // Контейнеры пайплайна не должны управлять остальными контейнерами на компьютере
    '--container-daemon-socket', '-',
    '--no-cache-server', '--pull=false', '--rm', '--log-prefix-job-id',
    ...(/actions\/(upload|download)-artifact/.test(String(plan.doc)) ? ['--artifact-server-path', quote(`${flow}.artifacts`)] : []),
    ...RUNNERS.flatMap((runner) => ['-P', `${runner}=${IMAGE}`]),
  ].join(' ')
  return {
    shell,
    async clean() {
      await removeContainers(wsl?.distro ?? null, name)
      await Promise.all([copy, `${copy}.artifacts`].map((p) => rm(p, { recursive: true, force: true })))
    },
  }
}
