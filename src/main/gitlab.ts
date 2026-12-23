import { readFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { Document, parseDocument, type ScalarTag, type CollectionTag } from 'yaml'
import { tr } from '../shared/i18n.ts'

type Json = Record<string, any>
type Job = { id: string; title: string; problem: string | null; skipped: string[] }

/** Общий том прогона: через него задачи передают друг другу artifacts. Настоящее имя подставит preparePipeline */
export const SHARE = 'prorab-share-volume'

const GLOBAL = ['stages', 'variables', 'default', 'include', 'workflow', 'image', 'services', 'before_script', 'after_script', 'cache', 'spec']
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

class Reference {
  path: string[]
  constructor(path: string[]) {
    this.path = path
  }
}
const reference: CollectionTag & ScalarTag = {
  tag: '!reference',
  collection: 'seq',
  resolve: (seq: any) => new Reference(seq.items.map((i: any) => String(i.value ?? i))),
} as any

function parse(text: string): Json {
  const doc = parseDocument(text, { merge: true, customTags: [reference], logLevel: 'silent' })
  const flow = doc.errors.length ? null : doc.toJS()
  return isObject(flow) ? flow : {}
}

const merge = (a: Json, b: Json): Json => {
  const out = { ...a }
  for (const [k, v] of Object.entries(b)) out[k] = isObject(v) && isObject(out[k]) && !(v instanceof Reference) ? merge(out[k], v) : v
  return out
}

/** Файлы include: local. Шаблоны GitLab и чужие проекты недоступны, о них сообщаем */
async function load(root: string, file: string, missing: string[], depth = 0): Promise<Json> {
  const flow = parse(await readFile(join(root, file), 'utf8').catch(() => ''))
  let base: Json = {}
  for (const item of [flow.include ?? []].flat()) {
    const local = typeof item === 'string' && !/^https?:/.test(item) ? item : item?.local
    const path = typeof local === 'string' ? posix.normalize(`/${local}`).slice(1) : ''
    if (!path || /[*$]/.test(path) || depth > 5) missing.push(`include ${typeof item === 'string' ? item : JSON.stringify(item)}`.slice(0, 60))
    else base = merge(base, await load(root, path, missing, depth + 1))
  }
  return merge(base, flow)
}

function expand(flow: Json, name: string, seen: string[] = []): Json {
  const job = flow[name]
  if (!isObject(job) || seen.includes(name)) return {}
  const base = [job.extends ?? []].flat().reduce((all: Json, parent: string) => merge(all, expand(flow, String(parent), [...seen, name])), {})
  return merge(base, job)
}

/** Собирает script в плоский список строк и подставляет !reference */
function lines(flow: Json, value: unknown, depth = 0): string[] {
  if (depth > 10 || value === undefined || value === null) return []
  if (value instanceof Reference) {
    const [job, ...rest] = value.path
    return lines(flow, rest.reduce<any>((v, key) => v?.[key], expand(flow, job!)), depth + 1)
  }
  return Array.isArray(value) ? value.flatMap((v) => lines(flow, v, depth + 1)) : [String(value)]
}

const values = (variables: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(isObject(variables) ? variables : {})
      .filter(([k]) => /^\w+$/.test(k))
      .map(([k, v]) => [k, String(isObject(v) ? (v.value ?? '') : v)]),
  )

/** Переменные GitLab могут ссылаться друг на друга, поэтому $ оставляем, а запуск команд внутри значения нет */
const quoted = (value: string) => `"${value.replace(/[\\"`]/g, '\\$&').replaceAll('$(', '\\$(')}"`
const single = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`

const fill = (text: string, vars: Record<string, string>) => text.replace(/\$\{?(\w+)\}?/g, (whole, name) => vars[name] ?? whole)

/** Сборка образа без отправки в реестр: docker build -f Dockerfile --target base . */
export function imageBuilds(script: string[], vars: Record<string, string>): string[] {
  const text = script.join('\n').replace(/\\\n/g, ' ')
  return [...text.matchAll(/^\s*docker (?:buildx )?build (.+)$/gm)].flatMap(([, rest]) => {
    const words = fill(rest!, vars).split(/\s+(?:&&|\|\||;|>)/)[0]!.trim().split(/\s+/)
    const keep: string[] = []
    let context = ''
    for (let i = 0; i < words.length; i++) {
      const [flag = '', inline] = words[i]!.split(/=(.*)/)
      if (!flag.startsWith('-')) context = words[i]!
      else if (/^(--pull|--no-cache|--push|--load|--quiet|-q|--rm|--provenance)$/.test(flag)) continue
      else {
        const value = inline ?? words[++i] ?? ''
        if (/^(-f|--file|--target|--platform)$/.test(flag)) keep.push(flag, value)
      }
    }
    const parts = [...keep, context]
    return context && parts.every((w) => /^[\w./-]+$/.test(w)) ? [`docker build ${parts.join(' ')}`] : []
  })
}

/** Переводит .gitlab-ci.yml в workflow для act. Рискованные задачи не выполняются */
export async function planGitlab(root: string, isRisky: (step: Json) => boolean, fallback: string): Promise<{ name: string; event: string; doc: Document; jobs: Job[]; missing: string[]; stages: { name: string; runs: boolean }[]; images: string[] } | null> {
  const missing: string[] = []
  const flow = await load(root, '.gitlab-ci.yml', missing)
  const names = Object.keys(flow).filter((n) => !n.startsWith('.') && !GLOBAL.includes(n) && isObject(flow[n]))
  if (!names.length) return null
  const stages: string[] = ['.pre', ...(Array.isArray(flow.stages) ? flow.stages.map(String) : ['build', 'test', 'deploy']), '.post']
  const defaults = { ...flow, ...(isObject(flow.default) ? flow.default : {}) }

  const used = new Set<string>()
  const jobs = names.map((name) => {
    let id = name.replace(/[^\w-]+/g, '-').replace(/^(?=[\d-])/, '_')
    while (used.has(id)) id += '_'
    used.add(id)
    const job: Json = expand(flow, name)
    const variables = { ...values(flow.variables), ...values(job.variables) }
    const image = job.image ?? defaults.image
    const container = fill(String(isObject(image) ? image.name : (image ?? fallback)), variables)
    const script = [...lines(flow, job.before_script ?? defaults.before_script), ...lines(flow, job.script)]
    const stage = String(job.stage ?? 'test')
    const rules: Json[] = Array.isArray(job.rules) ? job.rules.filter(isObject) : []
    const manual = (when: unknown) => when === 'manual' || when === 'never' || when === 'delayed'
    const problem =
      job.trigger ? tr('вызывает другой пайплайн')
      : job.environment || name === 'pages' || isRisky({ name: `${name} ${stage}`, run: script.join('\n') }) ? tr('выкатка или Docker')
      : manual(job.when) || (rules.length > 0 && rules.every((r) => manual(r.when))) ? tr('запускается вручную')
      : container.includes('$') ? tr('образ задан переменной')
      : !script.length ? tr('нет команд')
      : null
    return { id, name, title: name, stage, job, variables, container, script, problem, skipped: [] as string[] }
  })

  const active = jobs.filter((j) => !j.problem)
  const out: Json = {}
  for (const j of active) {
    const paths = lines(flow, j.job.artifacts?.paths).map((p) => fill(p, j.variables)).filter((p) => !p.includes('$') && !p.startsWith('/'))
    const needs = Array.isArray(j.job.needs)
      ? j.job.needs.map((n: any) => String(isObject(n) ? n.job : n)).flatMap((n: string) => active.filter((a) => a.name === n))
      : active.filter((a) => stages.indexOf(a.stage) < stages.indexOf(j.stage))
    const env = {
      CI: 'true', GITLAB_CI: 'true', CI_PROJECT_DIR: '$PWD', CI_PROJECT_NAME: 'project', CI_JOB_NAME: j.name, CI_JOB_STAGE: j.stage,
      CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'local', CI_COMMIT_REF_NAME: 'local', CI_COMMIT_REF_SLUG: 'local', CI_COMMIT_SHA: 'local', CI_COMMIT_SHORT_SHA: 'local',
      ...j.variables,
    }
    const services = [j.job.services ?? defaults.services ?? []].flat().map((s: any, i: number) => {
      const image = fill(String(isObject(s) ? s.name : s), j.variables)
      const alias = isObject(s) && s.alias ? String(s.alias).split(/[\s,]+/)[0]! : image.replace(/[:@].*$/, '').replaceAll('/', '-')
      return [/^[a-z][\w-]*$/i.test(alias) ? alias : `service${i}`, { image, env: j.variables }]
    })
    const body = [
      ...Object.entries(env).map(([k, v]) => `export ${k}=${quoted(v)}`),
      ...j.script.flatMap((line) => [`echo ${single(`$ ${line.split('\n')[0]}`)}`, line]),
    ].join('\n')
    // Как и GitLab, берём bash, если он есть в образе
    const run = [
      `if [ -d /prorab-share ]; then cp -R /prorab-share/. . 2>/dev/null || true; fi`,
      `cat > /tmp/prorab-job.sh <<'PRORAB_END'`, body, 'PRORAB_END',
      'if command -v bash >/dev/null 2>&1; then bash -eo pipefail /tmp/prorab-job.sh; else sh -e /tmp/prorab-job.sh; fi',
      ...(paths.length ? [`for f in ${paths.map((p) => (/^[\w./*-]+$/.test(p) ? p : single(p))).join(' ')}; do if [ -e "$f" ]; then tar cf - "$f" | tar xf - -C /prorab-share; fi; done`] : []),
    ].join('\n')
    out[j.id] = {
      name: j.name.replaceAll('${{', ''),
      'runs-on': 'ubuntu-latest',
      container: { image: j.container, volumes: [`${SHARE}:/prorab-share`] },
      ...(needs.length ? { needs: needs.map((n) => n.id) } : {}),
      ...(services.length ? { services: Object.fromEntries(services) } : {}),
      steps: [{ name: 'script', shell: 'sh', run: run.replaceAll('${{', '$ {{'), ...(j.job.allow_failure ? { 'continue-on-error': true } : {}) }],
    }
  }
  return { name: 'GitLab CI', event: 'push', doc: new Document({ on: 'push', jobs: out }), jobs, missing,
    images: [...new Set(jobs.filter((j) => j.problem).flatMap((j) => imageBuilds(j.script, j.variables)))],
    stages: stages.flatMap((name) => {
      const own = jobs.filter((j) => j.stage === name)
      return own.length ? [{ name, runs: own.some((j) => !j.problem || imageBuilds(j.script, j.variables).length > 0) }] : []
    }),
  }
}
