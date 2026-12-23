import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Tool, ToolStatus } from '../shared/types'

const windows = process.platform === 'win32'

function run(file: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 6000, maxBuffer: 10_000_000 }, (error, stdout) =>
      resolve(error ? null : stdout),
    )
  })
}

/** Имена запущенных программ в нижнем регистре */
export function parseProcesses(output: string): Set<string> {
  return new Set(output.split(/\r?\n/).map((line) => (line.match(/^"([^"]+)"/)?.[1] ?? line).trim().toLowerCase()))
}

async function dockerPath(): Promise<string> {
  if (process.platform === 'darwin') return '/Applications/Docker.app'
  if (process.platform === 'linux') return '/opt/docker-desktop/bin/docker-desktop'
  return join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Docker', 'Docker', 'Docker Desktop.exe')
}

async function ospanelPath(): Promise<string> {
  const root = 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
  const found = windows ? await run('reg', ['query', root, '/s', '/f', 'ospanel.exe', '/d']) : null
  return found?.match(/DisplayIcon\s+REG_SZ\s+"?(.+?ospanel\.exe)/i)?.[1] ?? 'C:\\OSPanel\\bin\\ospanel.exe'
}

/** Путь к программе, которую надо открыть, или null, если она не установлена */
export async function toolPath(id: string, custom: Tool[]): Promise<string | null> {
  const path =
    id === 'docker' ? await dockerPath() : id === 'ospanel' ? await ospanelPath() : custom.find((t) => t.id === id)?.path
  return path && existsSync(path) ? path : null
}

export async function toolStatuses(custom: Tool[]): Promise<ToolStatus[]> {
  const [list, docker] = await Promise.all([
    windows ? run('tasklist', ['/FO', 'CSV', '/NH']) : run('ps', ['-axco', 'comm']),
    // Окно Docker Desktop появляется раньше, чем готов сам движок, поэтому спрашиваем движок
    run('docker', ['version', '--format', '{{.Server.Version}}']),
  ])
  const processes = parseProcesses(list ?? '')
  const all = [{ id: 'docker', name: 'Docker' }, ...(windows ? [{ id: 'ospanel', name: 'OSPanel' }] : []), ...custom]
  return Promise.all(
    all.map(async (tool) => {
      const path = await toolPath(tool.id, custom)
      const running = tool.id === 'docker' ? docker !== null : processes.has(basename(path ?? '-').toLowerCase())
      return { id: tool.id, name: tool.name, running, installed: path !== null }
    }),
  )
}
