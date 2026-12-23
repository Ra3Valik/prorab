import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tr } from '../shared/i18n.ts'
import type { ServerItem, ServerState } from '../shared/types'
import { exec } from './exec.ts'
import { explainSsh, listServers } from './ssh.ts'

/** Всё одним подключением и только на чтение */
const SCRIPT = `export LC_ALL=C
echo '#os'; (. /etc/os-release 2>/dev/null; echo $PRETTY_NAME)
echo '#kernel'; uname -r
echo '#cores'; nproc
echo '#up'; cat /proc/uptime /proc/loadavg
echo '#mem'; cat /proc/meminfo
echo '#disk'; df -Pk / | tail -1
if [ -d ~/admin/logs/sites ]; then
echo '#home'; timeout 20 du -sk ~ 2>/dev/null
echo '#logs'; cd ~/admin/logs && ls -t */*/*.log 2>/dev/null | head -200
else
echo '#docker'; command -v docker >/dev/null && docker ps -a --format '{{.Names}}|{{.Image}}|{{.State}}|{{.Status}}' 2>/dev/null
echo '#services'; systemctl list-units --type=service --state=running,failed --no-legend --plain 2>/dev/null
fi
exit 0`

/** Службы самой системы: показываем их, только если они упали */
const SYSTEM = /^(systemd-|getty@|serial-getty@|user@|dbus|polkit|ModemManager|multipathd|udisks2|upower|fwupd|rsyslog|snapd|unattended-upgrades|packagekit|networkd-|accounts-daemon|irqbalance|chrony|cron\b|ssh\b|sshd\b|containerd|qemu-guest-agent|atd\b|acpid)/

export function parseState(output: string): ServerState {
  const parts = new Map<string, string[]>()
  let current: string[] = []
  for (const line of output.split(/\r?\n/)) {
    if (/^#[a-z]+$/.test(line)) parts.set(line.slice(1), (current = []))
    else if (line.trim()) current.push(line.trim())
  }
  const get = (name: string) => parts.get(name) ?? []
  const hosting = parts.has('logs')
  const mem = (key: string) => Number(get('mem').find((l) => l.startsWith(`${key}:`))?.split(/\s+/)[1] ?? 0) * 1024
  const [, size, used] = (get('disk')[0] ?? '').split(/\s+/)
  const items: ServerItem[] = []
  for (const line of get('docker')) {
    const [name = '', image = '', state = '', status = ''] = line.split('|')
    items.push({ kind: 'container', name, text: `${image}, ${status}`, ok: state === 'running' && !status.includes('unhealthy') })
  }
  for (const line of get('services')) {
    const [unit = '', , active, , ...about] = line.split(/\s+/)
    const failed = active === 'failed'
    if (failed || !SYSTEM.test(unit)) items.push({ kind: 'service', name: unit.replace(/\.service$/, ''), text: about.join(' '), ok: !failed })
  }
  const seen = new Set<string>()
  for (const name of get('logs')) {
    // Файлы идут от новых к старым, за каждый журнал берём последний день
    const key = name.replace(/-?\d{4}-\d\d(-\d\d)?\.log$/, '').replace(/\/\d{4}\//, '/')
    if (!seen.has(key)) items.push({ kind: 'log', name, text: '', ok: true })
    seen.add(key)
  }
  return {
    os: get('os')[0] ?? '',
    hosting: !hosting ? null : get('kernel')[0]?.includes('alwaysdata') ? 'alwaysdata' : 'other',
    // На общем хостинге это показатели чужой машины, а не ваши
    uptime: hosting ? null : Number(get('up')[0]?.split(' ')[0] ?? 0),
    load: hosting ? null : Number(get('up')[1]?.split(' ')[0] ?? 0) / Math.max(1, Number(get('cores')[0]) || 1),
    memory: hosting || !mem('MemTotal') ? null : { total: mem('MemTotal'), used: mem('MemTotal') - mem('MemAvailable') },
    disk: hosting
      ? { total: 0, used: Number(get('home')[0]?.split(/\s+/)[0] ?? 0) * 1024 }
      : size ? { total: Number(size) * 1024, used: Number(used) * 1024 } : null,
    items,
  }
}

export const sshArgs = (alias: string) => ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'StrictHostKeyChecking=yes', alias]

export async function run(alias: string, script: string, timeout = 40_000): Promise<string> {
  if (!listServers().some((s) => s.alias === alias)) throw new Error(tr('Такого сервера нет в ~/.ssh/config'))
  const { code, out, err } = await exec('ssh', [...sshArgs(alias), script], { timeout })
  if (code !== 0) throw new Error(`${alias}: ${explainSsh(code, err || out).text}`)
  return out
}

export const inspectServer = async (alias: string) => parseState(await run(alias, SCRIPT))

/** Имя уходит в команду на сервере, поэтому пропускаем только безопасные символы */
export function itemCommand(action: 'logs' | 'restart', kind: ServerItem['kind'], name: string): string {
  const safe = kind === 'log' ? /^[a-z]+\/\d{4}\/\w[\w.-]*\.log$/ : /^\w[\w@.:-]*$/
  if (!safe.test(name)) throw new Error(tr('Неверный формат данных'))
  const root = '$([ $(id -u) = 0 ] || echo sudo -n)'
  if (action === 'logs') {
    if (kind === 'container') return `docker logs --tail 300 ${name} 2>&1`
    if (kind === 'service') return `journalctl -u ${name} -n 300 --no-pager -o short-iso 2>&1`
    return `tail -n 300 ~/admin/logs/${name} 2>&1`
  }
  if (kind === 'container') return `docker restart ${name} 2>&1`
  if (kind === 'service') return `${root} systemctl restart ${name} 2>&1`
  throw new Error(tr('Неверный формат данных'))
}

export const serverLogs = (alias: string, kind: ServerItem['kind'], name: string) => run(alias, itemCommand('logs', kind, name))

const API = 'https://api.alwaysdata.com/v1'
type Crypt = { isEncryptionAvailable(): boolean; encryptString(text: string): Buffer; decryptString(data: Buffer): string }

const readKeys = (file: string): Record<string, string> => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {})

async function api(token: string, path: string, method = 'GET') {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Basic ${Buffer.from(`${token}:`).toString('base64')}`, accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  })
  if (response.status === 401 || response.status === 403) throw new Error(tr('Alwaysdata не принял ключ API: он неверный, просрочен или отозван'))
  if (!response.ok) throw new Error(tr('Alwaysdata ответил ошибкой {status}', { status: response.status }))
  return response
}

/** Ключи Alwaysdata лежат отдельно и зашифрованы, как и токены git */
export function createHosting(file: () => string, crypt: Crypt) {
  const token = (alias: string) => {
    const saved = readKeys(file())[alias]
    return saved ? crypt.decryptString(Buffer.from(saved, 'base64')) : null
  }
  const write = (keys: Record<string, string>) => {
    writeFileSync(`${file()}.tmp`, JSON.stringify(keys, null, 2), { mode: 0o600 })
    renameSync(`${file()}.tmp`, file())
  }
  return {
    aliases: () => Object.keys(readKeys(file())),
    /** null, если ключ ещё не подключён */
    async sites(alias: string): Promise<ServerItem[] | null> {
      const key = token(alias)
      if (!key) return null
      const list = (await (await api(key, '/site/')).json()) as { id: number; type?: string; name?: string; addresses?: string[] }[]
      return list.map((s) => ({ kind: 'site', name: String(s.id), text: `${s.addresses?.join(', ') || s.name || s.id}${s.type ? ` (${s.type})` : ''}`, ok: true }))
    },
    async connect(alias: string, key: string) {
      if (!/^\w{8,200}$/.test(key)) throw new Error(tr('Это не похоже на токен'))
      if (!crypt.isEncryptionAvailable()) throw new Error(tr('Система не даёт зашифровать токен, сохранять его открытым нельзя'))
      await api(key, '/site/')
      write({ ...readKeys(file()), [alias]: crypt.encryptString(key).toString('base64') })
    },
    disconnect(alias: string) {
      const { [alias]: _, ...rest } = readKeys(file())
      write(rest)
    },
    async restart(alias: string, kind: ServerItem['kind'], name: string) {
      if (kind !== 'site') return void (await run(alias, itemCommand('restart', kind, name), 90_000))
      const key = token(alias)
      if (!key || !/^\d+$/.test(name)) throw new Error(tr('Неверный формат данных'))
      await api(key, `/site/${name}/restart/`, 'POST')
    },
  }
}
