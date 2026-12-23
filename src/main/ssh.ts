import { tr } from '../shared/i18n.ts'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { NewServer, Ping, Server, SshKey } from '../shared/types'
import { exec } from './exec.ts'

const NAME = /^\w[\w.-]*$/
const sshDir = () => join(homedir(), '.ssh')

/** Серверы из ~/.ssh/config. ponytail: Include и Match не разбираются, добавить, если понадобятся. */
export function parseServers(config: string): Server[] {
  const servers: Server[] = []
  let current: Server | null = null
  for (const line of config.split(/\r?\n/)) {
    const [, key, value] = line.match(/^\s*(\w+)(?:\s*=\s*|\s+)"?(.*?)"?\s*$/) ?? []
    if (!key || !value) continue
    const name = key.toLowerCase()
    if (name === 'host' || name === 'match') {
      const alias = name === 'host' ? value.split(/\s+/).find((a) => NAME.test(a)) : undefined
      current = alias ? { alias, host: alias, user: '', port: 22 } : null
      if (current) servers.push(current)
    } else if (current && name === 'hostname') current.host = value
    else if (current && name === 'user') current.user = value
    else if (current && name === 'port') current.port = Number(value)
  }
  return servers
}

const readConfig = () => {
  const file = join(sshDir(), 'config')
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

export const listServers = () => parseServers(readConfig()).sort((a, b) => a.alias.localeCompare(b.alias))

export function serverBlock(s: NewServer): string {
  if (!NAME.test(s.alias)) throw new Error(tr('В названии можно использовать латинские буквы, цифры, точку и дефис'))
  if (!/^[\w.:-]+$/.test(s.host) || s.host.startsWith('-')) throw new Error(tr('Неверный адрес сервера'))
  if (!/^\w[\w.@+-]*$/.test(s.user)) throw new Error(tr('Неверное имя пользователя'))
  if (!Number.isInteger(s.port) || s.port < 1 || s.port > 65535) throw new Error(tr('Порт должен быть от 1 до 65535'))
  if (s.key && !NAME.test(s.key)) throw new Error(tr('Неверное имя ключа'))
  const key = s.key ? `    IdentityFile ~/.ssh/${s.key}\n    IdentitiesOnly yes\n` : ''
  return `\nHost ${s.alias}\n    HostName ${s.host}\n    User ${s.user}\n    Port ${s.port}\n${key}`
}

/** Дописывает сервер в конец ~/.ssh/config, прежний файл сохраняет рядом. */
export function addServer(server: NewServer) {
  const block = serverBlock(server)
  const config = readConfig()
  if (parseServers(config).some((s) => s.alias === server.alias)) throw new Error(tr('Сервер с таким названием уже есть'))
  mkdirSync(sshDir(), { recursive: true, mode: 0o700 })
  const file = join(sshDir(), 'config')
  if (config) copyFileSync(file, `${file}.prorab-backup`)
  appendFileSync(file, config && !config.endsWith('\n') ? `\n${block}` : block, { mode: 0o600 })
}

export function explainSsh(code: number, output: string): Ping & { unknown?: boolean } {
  if (code === 0) return { ok: true, text: tr('вход работает') }
  if (/successfully authenticated|welcome to gitlab|disallowed command|does not provide shell/i.test(output)) {
    return { ok: true, text: tr('ключ принят') }
  }
  if (/identification has changed/i.test(output)) return { ok: false, text: tr('ключ сервера изменился, возможна подмена') }
  if (/host key verification failed/i.test(output)) return { ok: false, unknown: true, text: tr('сервер ещё не знаком') }
  if (/permission denied|too many authentication/i.test(output)) return { ok: false, text: tr('ключ не принят или защищён паролем') }
  if (/could not resolve/i.test(output)) return { ok: false, text: tr('адрес не найден') }
  if (/timed out|refused|unreachable|closed by|reset by/i.test(output)) return { ok: false, text: tr('не отвечает') }
  return { ok: false, text: output.trim().split('\n').pop()?.slice(0, 160) || tr('не удалось подключиться') }
}

function known(alias: string): Server {
  const server = listServers().find((s) => s.alias === alias)
  if (!server) throw new Error(tr('Такого сервера нет в ~/.ssh/config'))
  return server
}

export async function checkServer(alias: string, acceptNew = false) {
  known(alias)
  const { code, out, err } = await exec('ssh', [
    '-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8',
    '-o', `StrictHostKeyChecking=${acceptNew ? 'accept-new' : 'yes'}`, alias, 'exit',
  ])
  return explainSsh(code, `${out}\n${err}`)
}

/** Отпечатки ключей сервера, чтобы сверить их перед первым подключением */
export async function fingerprints(alias: string): Promise<string[]> {
  const { host, port } = known(alias)
  const scan = await exec('ssh-keyscan', ['-T', '8', '-p', String(port), host])
  const lines = scan.out.split(/\r?\n/).filter((l) => l && !l.startsWith('#'))
  const { createHash } = await import('node:crypto')
  return lines.map((line) => {
    const [, type, key] = line.split(/\s+/)
    const hash = createHash('sha256').update(Buffer.from(key ?? '', 'base64')).digest('base64').replace(/=+$/, '')
    return `${type} SHA256:${hash}`
  })
}

export function listKeys(): SshKey[] {
  if (!existsSync(sshDir())) return []
  return readdirSync(sshDir())
    .filter((f) => f.endsWith('.pub'))
    .map((f) => {
      const publicKey = readFileSync(join(sshDir(), f), 'utf8').trim()
      const [type = '', , ...comment] = publicKey.split(/\s+/)
      return { name: f.slice(0, -4), type: type.replace(/^ssh-/, ''), comment: comment.join(' '), publicKey }
    })
}

export async function createKey(name: string): Promise<SshKey> {
  if (!NAME.test(name) || name.endsWith('.pub')) throw new Error(tr('В названии можно использовать латинские буквы, цифры, точку и дефис'))
  const file = join(sshDir(), name)
  if (existsSync(file) || existsSync(`${file}.pub`)) throw new Error(tr('Ключ с таким именем уже есть'))
  mkdirSync(sshDir(), { recursive: true, mode: 0o700 })
  const { code, err } = await exec('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `${name}@prorab`, '-f', file])
  if (code !== 0) throw new Error(err.trim() || tr('Не удалось создать ключ'))
  return listKeys().find((k) => k.name === name)!
}
