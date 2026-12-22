import { tr } from '../shared/i18n.ts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { AccountKind, GitSystem, Ping, Repo } from '../shared/types'
import { exec } from './exec.ts'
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

async function api(c: Credentials, path: string): Promise<any> {
  const root = c.kind === 'gitlab' ? `${c.base}/api/v4` : c.base === 'https://github.com' ? 'https://api.github.com' : `${c.base}/api/v3`
  let response: Response
  try {
    response = await fetch(root + path, {
      headers: { Authorization: `Bearer ${c.token}`, 'User-Agent': 'prorab' },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new Error(tr('{host} не отвечает', { host: new URL(c.base).host }))
  }
  if (response.status === 401) throw new Error(tr('Токен не подошёл: неверный, отозван или истёк'))
  if (response.status === 403) throw new Error(tr('Токену не хватает прав'))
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

/** Клонирует в parent/<имя>. Токен передаётся через окружение и не попадает ни в .git/config, ни в список процессов. */
export async function cloneRepo(c: Credentials, repoUrl: string, parent: string): Promise<string> {
  if (!repoUrl.startsWith(`${c.base}/`)) throw new Error(tr('Репозиторий с другого сервера'))
  const name = repoUrl.split('/').pop()!.replace(/\.git$/, '')
  if (!/^[\w.-]+$/.test(name) || /^\.+$/.test(name)) throw new Error(tr('Неподходящее имя репозитория'))
  const target = join(parent, name)
  if (existsSync(target)) throw new Error(tr('Папка {path} уже есть. Добавьте её как локальный проект', { path: target }))
  const login = c.kind === 'gitlab' ? 'oauth2' : 'x-access-token'
  const { code, err } = await exec('git', ['clone', '--', repoUrl, target], {
    timeout: 30 * 60_000,
    env: {
      ...QUIET,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: `http.${c.base}/.extraHeader`,
      GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`${login}:${c.token}`).toString('base64')}`,
    },
  })
  if (code !== 0) throw new Error(err.trim().split('\n').pop() || tr('Не удалось клонировать'))
  return target
}

/** Есть ли доступ к origin из той системы, где лежит проект */
export async function checkRemote(path: string): Promise<Ping> {
  const args = ['ls-remote', 'origin', 'HEAD']
  const wsl = parseWslPath(path)
  const env = Object.entries(QUIET).map(([k, v]) => `${k}=${v}`)
  const { code, err } = wsl
    ? await exec('wsl.exe', ['-d', wsl.distro, '--cd', wsl.path, '--exec', 'env', ...env, 'git', ...args], { timeout: 30_000 })
    : await exec('git', args, { cwd: path, env: QUIET, timeout: 30_000 })
  if (code === 0) return { ok: true, text: tr('доступ есть') }
  if (/dubious ownership/i.test(err)) return { ok: false, text: tr('git не доверяет папке: у неё другой владелец') }
  if (/host key verification/i.test(err)) return { ok: false, text: tr('git-сервер ещё не знаком этой системе') }
  if (/permission denied|authentication|could not read|not found|denied/i.test(err)) return { ok: false, text: tr('нет доступа') }
  return { ok: false, text: err.trim().split('\n').pop()?.slice(0, 160) || tr('проверить не удалось') }
}

export const parseDistros = (output: string) =>
  output.replaceAll('\0', '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('docker-desktop'))

/** git в самой системе и в каждом дистрибутиве WSL */
export async function gitSystems(): Promise<GitSystem[]> {
  const windows = process.platform === 'win32'
  const describe = async (name: string, prefix: string[]): Promise<GitSystem> => {
    const git = (...args: string[]) => {
      const [file, ...rest] = [...prefix, 'git', ...args]
      return exec(file!, rest, { timeout: 20_000 })
    }
    const version = await git('--version')
    const [user, email] = await Promise.all([git('config', '--global', 'user.name'), git('config', '--global', 'user.email')])
    return {
      name,
      version: version.out.match(/\d+\.\d+(\.\d+)?/)?.[0] ?? '',
      user: user.out.trim(),
      email: email.out.trim(),
    }
  }
  const distros = windows ? parseDistros((await exec('wsl.exe', ['-l', '-q'], { encoding: 'utf16le' })).out) : []
  return Promise.all([
    describe(windows ? 'Windows' : tr('Эта система'), []),
    ...distros.map((d) => describe(`WSL ${d}`, ['wsl.exe', '-d', d, '--exec'])),
  ])
}
