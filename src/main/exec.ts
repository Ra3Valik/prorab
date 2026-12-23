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
