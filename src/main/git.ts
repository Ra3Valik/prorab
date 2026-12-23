import { tr } from '../shared/i18n.ts'
import { existsSync, mkdtempSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AccountKind, GitCheck, GitState, GitSystem, Ping, Repo } from '../shared/types'
import { exec, type Result } from './exec.ts'
import { parseWslPath } from './runner.ts'

export type Credentials = { kind: AccountKind; base: string; token: string }

/** Адрес сервера git: только https, кроме этого же компьютера, иначе токен уйдёт открытым текстом. */
export function gitBase(kind: AccountKind, input: string): string {
  const value = input.trim() || (kind === 'github' ? 'github.com' : 'gitlab.com')
  const full = /^https?:\/\//i.test(value) ? value : `https://${value}`
  if (!URL.canParse(full)) throw new Error(tr('Неверный адрес сервера'))
  const url = new URL(full)
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error(tr('Нужен адрес с https, иначе токен можно перехватить'))
  }
  return url.origin + url.pathname.replace(/\/+$/, '')
}

async function api(c: Credentials, path: string, body?: object): Promise<any> {
  const root = c.kind === 'gitlab' ? `${c.base}/api/v4` : c.base === 'https://github.com' ? 'https://api.github.com' : `${c.base}/api/v3`
  let response: Response
  try {
    response = await fetch(root + path, {
      method: body ? 'POST' : 'GET',
      body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${c.token}`, 'User-Agent': 'prorab', ...(body && { 'Content-Type': 'application/json' }) },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new Error(tr('{host} не отвечает', { host: new URL(c.base).host }))
  }
  if (response.status === 401) throw new Error(tr('Токен не подошёл: неверный, отозван или истёк'))
  if (response.status === 403) throw new Error(tr('Токену не хватает прав'))
  if (body && (response.status === 422 || response.status === 400)) throw new Error(tr('Репозиторий с таким именем уже есть, или имя не подходит'))
  if (!response.ok) throw new Error(tr('{host} ответил ошибкой {status}', { host: new URL(c.base).host, status: response.status }))
  return response.json()
}

export async function fetchLogin(c: Credentials): Promise<string> {
  const user = await api(c, '/user')
  const login = c.kind === 'gitlab' ? user.username : user.login
  if (typeof login !== 'string') throw new Error(tr('По этому адресу не похоже на GitHub или GitLab'))
  return login
}

/** ponytail: последние 300 репозиториев по активности, поиск через API, если этого станет мало */
export async function fetchRepos(c: Credentials): Promise<Repo[]> {
  const path = c.kind === 'gitlab' ? '/projects?membership=true&simple=true&order_by=last_activity_at' : '/user/repos?sort=pushed'
  const repos: Repo[] = []
  for (let page = 1; page <= 3; page++) {
    const items: any[] = await api(c, `${path}&per_page=100&page=${page}`)
    for (const r of items) {
      repos.push({
        name: r.path_with_namespace ?? r.full_name,
        url: r.http_url_to_repo ?? r.clone_url,
        description: r.description ?? '',
      })
    }
    if (items.length < 100) break
  }
  return repos
}

const QUIET = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' }

/** Вход по токену через окружение: он не попадает ни в .git/config, ни в список процессов */
const tokenEnv = (c: Credentials) => ({
  ...QUIET,
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: `http.${c.base}/.extraHeader`,
  GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`${c.kind === 'gitlab' ? 'oauth2' : 'x-access-token'}:${c.token}`).toString('base64')}`,
})

/** Клонирует в parent/<имя> */
export async function cloneRepo(c: Credentials | null, repoUrl: string, parent: string): Promise<string> {
  if (c ? !repoUrl.startsWith(`${c.base}/`) : !/^https?:\/\//.test(repoUrl)) throw new Error(tr('Репозиторий с другого сервера'))
  const name = repoUrl.split('/').pop()!.replace(/\.git$/, '')
  if (!/^[\w.-]+$/.test(name) || /^\.+$/.test(name)) throw new Error(tr('Неподходящее имя репозитория'))
  const target = join(parent, name)
  if (existsSync(target)) throw new Error(tr('Папка {path} уже есть. Добавьте её как локальный проект', { path: target }))
  const { code, err } = await exec('git', ['clone', '--', repoUrl, target], {
    timeout: 30 * 60_000,
    env: c ? tokenEnv(c) : QUIET,
  })
  if (code !== 0 && !c && /Username|Authentication|not found|prompts/i.test(err)) throw new Error(tr('Репозиторий не открылся без входа. Подключите аккаунт в «Подключениях» и попробуйте снова'))
  if (code !== 0) throw new Error(err.trim().split('\n').pop() || tr('Не удалось клонировать'))
  return target
}

/** Новый проект: папка с README, первый коммит и, если дан аккаунт, репозиторий на сервере */
export async function createRepo(c: Credentials | null, parent: string, name: string, isPrivate: boolean, readme: string): Promise<{ path: string; warning: string }> {
  if (!/^\w[\w.-]*$/.test(name) || name.endsWith('.git')) throw new Error(tr('Неподходящее имя репозитория'))
  if (parseWslPath(parent)) throw new Error(tr('Здесь нужна папка Windows. Для WSL создайте репозиторий сами и укажите папку'))
  const target = join(parent, name)
  if (existsSync(target)) throw new Error(tr('Папка {path} уже есть. Добавьте её как локальный проект', { path: target }))
  const git = async (args: string[], env: Record<string, string> = QUIET) => {
    const result = await exec('git', args, { cwd: target, env, timeout: 60_000 })
    if (result.code !== 0) throw new Error(explainGit(result))
  }
  let url = ''
  await mkdir(target)
  try {
    await writeFile(join(target, 'README.md'), readme)
    await git(['init', '-q', '-b', 'main'])
    await git(['add', 'README.md'])
    // Без этой настройки git сам придумал бы почту вида user@computer
    await git(['-c', 'user.useConfigOnly=true', 'commit', '-q', '-m', 'Initial commit'])
    if (c) {
      const made = c.kind === 'gitlab'
        ? await api(c, '/projects', { name, path: name, visibility: isPrivate ? 'private' : 'public' })
        : await api(c, '/user/repos', { name, private: isPrivate })
      url = String(made.http_url_to_repo ?? made.clone_url)
    }
  } catch (e) {
    // Папку создали только что сами, поэтому можно убрать
    await rm(target, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    throw e
  }
  if (!c) return { path: target, warning: '' }
  try {
    if (!url.startsWith(`${c.base}/`)) throw new Error(tr('Репозиторий с другого сервера'))
    await git(['remote', 'add', 'origin', url])
    await git(['push', '-q', '-u', 'origin', 'main'], tokenEnv(c))
    return { path: target, warning: '' }
  } catch (e) {
    return { path: target, warning: tr('Репозиторий создан, но отправить в него первый коммит не вышло: {error}', { error: (e as Error).message }) }
  }
}

export function parseStatus(output: string): GitState & { upstream: boolean } {
  const lines = output.split('\n').filter(Boolean)
  const [, ahead, behind] = output.match(/^# branch\.ab \+(\d+) -(\d+)/m) ?? []
  return { changed: lines.filter((l) => !l.startsWith('#')).length, ahead: Number(ahead ?? 0), behind: Number(behind ?? 0), upstream: ahead !== undefined }
}

/** Команда git в папке проекта, только для чтения */
function gitOf(path: string) {
  const wsl = parseWslPath(path)
  // fsmonitor из настроек проекта мог бы запустить чужую программу
  const args = ['-c', 'core.fsmonitor=false']
  return (...rest: string[]) =>
    wsl
      ? exec('wsl.exe', ['-d', wsl.distro, '--cd', wsl.path, '--exec', 'env', 'GIT_OPTIONAL_LOCKS=0', 'git', ...args, ...rest])
      : exec('git', [...args, ...rest], { cwd: path, env: { GIT_OPTIONAL_LOCKS: '0' } })
}

export const lastCommits = async (path: string) => (await gitOf(path)('log', '-15', '--no-show-signature', '--format=%s')).out.split(/\r?\n/).filter(Boolean)

/** null, если это не git или он не ответил */
export async function gitState(path: string): Promise<GitState | null> {
  const git = gitOf(path)
  const status = await git('status', '--porcelain=v2', '--branch')
  if (status.code !== 0) return null
  const { upstream, ...state } = parseStatus(status.out)
  // Ветку ещё не отправляли: считаем коммиты, которых нет ни в одной ветке сервера
  if (!upstream && (await git('remote')).out.trim()) state.ahead = Number((await git('rev-list', '--count', 'HEAD', '--not', '--remotes')).out) || 0
  return state
}

/** Запускает git без вопросов в самой системе или в дистрибутиве WSL */
async function gitIn(distro: string | null, cwd: string | undefined, args: string[], timeout = 30_000): Promise<Result> {
  const run = (env: Record<string, string>, rest: string[]) =>
    distro === null
      ? exec('git', rest, { cwd, env, timeout })
      : exec(
          'wsl.exe',
          ['-d', distro, ...(cwd ? ['--cd', cwd] : []), '--exec', 'env', ...Object.entries(env).map(([k, v]) => `${k}=${v}`), 'git', ...rest],
          { env: { WSL_UTF8: '1' }, timeout },
        )
  // GIT_SSH_COMMAND перекрывает core.sshCommand, поэтому свою команду пользователя надо сохранить
  const ssh = (await run({}, ['config', 'core.sshCommand'])).out.trim() || 'ssh'
  return run({ ...QUIET, GIT_SSH_COMMAND: `${ssh} -o BatchMode=yes -o ConnectTimeout=10` }, args)
}

export function explainGit({ err, out }: Pick<Result, 'err' | 'out'>): string {
  if (/dubious ownership/i.test(err)) return tr('git не доверяет папке: у неё другой владелец')
  if (/host key verification/i.test(err)) return tr('git-сервер ещё не знаком этой системе')
  if (/permission denied \(/i.test(err)) return tr('SSH-ключ не подошёл: он не добавлен на сервер git или не указан в ~/.ssh/config этой системы')
  if (/could not read (username|password)|authentication failed|terminal prompts disabled/i.test(err)) return tr('нет сохранённого входа на сервер git')
  if (/tell me who you are|auto-detect email|empty ident/i.test(err)) return tr('не указана почта для коммитов')
  if (/src refspec HEAD/i.test(err)) return tr('в проекте ещё нет коммитов')
  if (/not found|denied|not granted|\b403\b/i.test(err)) return tr('нет доступа')
  // Так exec сообщает, что процесс убит по таймауту
  if (/^Command failed/.test(err)) return tr('система не ответила вовремя')
  return (err.trim() || out.trim()).split('\n').pop()?.slice(0, 160) || tr('проверить не удалось')
}

/** Есть ли доступ к origin из той системы, где лежит проект */
export async function checkRemote(path: string): Promise<Ping> {
  const wsl = parseWslPath(path)
  const result = await gitIn(wsl?.distro ?? null, wsl?.path ?? path, ['ls-remote', 'origin', 'HEAD'])
  return result.code === 0 ? { ok: true, text: tr('доступ есть') } : { ok: false, text: explainGit(result) }
}

/** Пробный коммит с настоящими настройками пользователя, в том числе с подписью, во временном репозитории */
async function tryCommit(distro: string | null): Promise<Ping> {
  let dir = ''
  try {
    dir = distro === null ? mkdtempSync(join(tmpdir(), 'prorab-')) : (await exec('wsl.exe', ['-d', distro, '--exec', 'mktemp', '-d'], { timeout: 20_000 })).out.trim()
    if (!dir) return { ok: false, text: tr('система не ответила вовремя') }
    let result = await gitIn(distro, dir, ['init', '-q'])
    if (result.code === 0) result = await gitIn(distro, dir, ['commit', '--allow-empty', '-q', '-m', 'Prorab check'])
    return result.code === 0 ? { ok: true, text: tr('проходит') } : { ok: false, text: explainGit(result) }
  } finally {
    // rmSync в Electron на Windows падает на файлах git «только для чтения». Мусор в temp не повод для ошибки
    if (distro === null) await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    else if (/^\/tmp\/tmp\.\w+$/.test(dir)) await exec('wsl.exe', ['-d', distro, '--exec', 'rm', '-rf', dir])
  }
}

/** Пробный пуш: git входит на сервер с правом записи, но с --dry-run ничего не отправляет */
export async function tryPush(path: string): Promise<Ping> {
  const wsl = parseWslPath(path)
  const args = ['push', '--dry-run', '--no-verify', 'origin', 'HEAD:refs/heads/prorab-check']
  const result = await gitIn(wsl?.distro ?? null, wsl?.path ?? path, args)
  return result.code === 0 ? { ok: true, text: tr('проходит') } : { ok: false, text: explainGit(result) }
}

/** Проверяет одну систему: коммит и пуш во все её проекты */
export async function checkGit(distro: string | null, projects: { name: string; path: string }[]): Promise<GitCheck[]> {
  const mine = projects.filter((p) => (parseWslPath(p.path)?.distro.toLowerCase() ?? null) === (distro?.toLowerCase() ?? null))
  return Promise.all([
    tryCommit(distro).then((r) => ({ name: tr('Пробный коммит'), ...r })),
    ...mine.map((p) => tryPush(p.path).then((r) => ({ name: tr('Пуш в {name}', { name: p.name }), ...r }))),
  ])
}

/** Меняет имя и почту для коммитов во всей системе (git config --global) */
export async function setIdentity(distro: string | null, user: string, email: string): Promise<void> {
  if (!/^[^\s@<>-][^\s@<>]*@[^\s@<>]+$/.test(email)) throw new Error(tr('Неверная почта'))
  if (!user || /^-|[<>\r\n]/.test(user)) throw new Error(tr('Неверное имя'))
  for (const [key, value] of [['user.name', user], ['user.email', email]] as const) {
    const result = await gitIn(distro, undefined, ['config', '--global', key, value])
    if (result.code !== 0) throw new Error(explainGit(result))
    // wsl.exe меняет некоторые символы, поэтому сверяем, что записалось именно это
    if ((await gitIn(distro, undefined, ['config', '--global', key])).out.trim() !== value) throw new Error(tr('git сохранил не то, что вы ввели. Уберите необычные символы'))
  }
}

export const parseDistros = (output: string) =>
  output.replaceAll('\0', '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('docker-desktop'))

export const wslDistros = async () =>
  process.platform === 'win32' ? parseDistros((await exec('wsl.exe', ['-l', '-q'], { encoding: 'utf16le' })).out) : []

/** git в самой системе и в каждом дистрибутиве WSL */
export async function gitSystems(): Promise<GitSystem[]> {
  const windows = process.platform === 'win32'
  const describe = async (name: string, distro: string | null, prefix: string[]): Promise<GitSystem> => {
    const git = (...args: string[]) => {
      const [file, ...rest] = [...prefix, 'git', ...args]
      return exec(file!, rest, { timeout: 20_000 })
    }
    const version = await git('--version')
    const [user, email] = await Promise.all([git('config', '--global', 'user.name'), git('config', '--global', 'user.email')])
    return {
      name,
      distro,
      version: version.out.match(/\d+\.\d+(\.\d+)?/)?.[0] ?? '',
      user: user.out.trim(),
      email: email.out.trim(),
    }
  }
  const distros = await wslDistros()
  return Promise.all([
    describe(windows ? 'Windows' : tr('Эта система'), null, []),
    ...distros.map((d) => describe(`WSL ${d}`, d, ['wsl.exe', '-d', d, '--exec'])),
  ])
}
