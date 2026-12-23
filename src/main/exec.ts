import { execFile } from 'node:child_process'
import { join } from 'node:path'

/** В PATH может стоять tar из Git, он не понимает пути Windows и zip */
export const systemTar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'

export type Result = { code: number; out: string; err: string }

/** Запускает программу без оболочки. Не бросает исключений: ошибка запуска даёт code = -1. */
export function exec(
  file: string,
  args: string[],
  options: { cwd?: string; env?: Record<string, string>; timeout?: number; encoding?: BufferEncoding } = {},
): Promise<Result> {
  return new Promise((resolve) => {
    const { env, timeout = 15_000, encoding = 'utf8', cwd } = options
    execFile(
      file,
      args,
      { cwd, timeout, encoding, windowsHide: true, maxBuffer: 10_000_000, env: { ...process.env, ...env } },
      (error, out, err) => {
        const code = !error ? 0 : typeof error.code === 'number' ? error.code : -1
        resolve({ code, out, err: err || (code === -1 ? (error?.message ?? '') : '') })
      },
    )
  })
}

/** Дописывает к now новые папки. Прежний порядок не меняет, повторы не добавляет: у cmd PATH не длиннее 8191 знака */
export function joinPath(now: string[], extra: string[]): string {
  const key = (p: string) => p.toLowerCase().replace(/[\\/]+$/, '')
  const known = new Set(now.map(key))
  return [...now, ...extra.filter((p) => !known.has(key(p)) && known.add(key(p)))].join(';')
}

/** Программу могли установить, пока Prorab открыт: добавляем новые папки из PATH, как это сделал бы новый терминал */
export async function freshPath(): Promise<void> {
  if (process.platform !== 'win32') return
  const read = async (key: string) => (await exec('reg.exe', ['query', key, '/v', 'Path'])).out.match(/REG_(?:EXPAND_)?SZ\s+(.+)/)?.[1]?.trim() ?? ''
  const saved = await Promise.all(['HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', 'HKCU\\Environment'].map(read))
  const list = (text: string) => text.split(';').filter((p) => !/%path%/i.test(p)).map((p) => p.trim().replace(/%([^%]+)%/g, (whole, name) => process.env[name] ?? whole)).filter(Boolean)
  process.env.PATH = joinPath(list(process.env.PATH ?? ''), saved.flatMap(list))
}
