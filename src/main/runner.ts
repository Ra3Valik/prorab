import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import type { Run } from '../shared/types'

export const isCompose = (command: string) => /\bdocker[ -]compose\b/.test(command)
const MAX_LOG = 100_000
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d+[^\s'"<>)\]]*/
const LISTENING = /\b(?:listening|running|started|serving)\b[^\n]*?[:\s](\d{4,5})\b/i

export function findUrl(log: string): string | null {
  const url = log.match(LOCAL_URL)?.[0].replace('0.0.0.0', 'localhost')
  const port = log.match(LISTENING)?.[1]
  return url ?? (port ? `http://localhost:${port}` : null)
}

/** \\wsl.localhost\Ubuntu\home\me → { distro: 'Ubuntu', path: '/home/me' } */
export function parseWslPath(path: string): { distro: string; path: string } | null {
  const match = path.match(/^\\\\wsl(?:\.localhost|\$)\\([^\\]+)(.*)$/i)
  return match && { distro: match[1]!, path: match[2]!.replaceAll('\\', '/') || '/' }
}

function launch(cwd: string, command: string): ChildProcess {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  const wsl = parseWslPath(cwd)
  if (wsl) {
    // -i нужен, чтобы подхватился nvm и прочее из .bashrc
    const args = ['-d', wsl.distro, '--cd', wsl.path, '--', 'bash', '-lic', command]
    return spawn('wsl.exe', args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  }
  const windows = process.platform === 'win32'
  return spawn(windows ? `chcp 65001>nul & ${command}` : command, {
    cwd, env, shell: true, windowsHide: true, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'],
  })
}

export function killTree(child: ChildProcess) {
  if (!child.pid) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
  else process.kill(-child.pid, 'SIGTERM')
}

export function createRunner(onChange: (run: Run) => void) {
  const items = new Map<string, { run: Run; child: ChildProcess }>()
  const key = (projectId: string, command: string) => `${projectId}\n${command}`

  function stop(projectId: string, command: string) {
    const item = items.get(key(projectId, command))
    if (!item?.run.running) return
    item.run.stopped = true
    killTree(item.child)
  }

  return {
    list: () => [...items.values()].map((i) => i.run),
    /** shell это то, что выполнится на самом деле, если оно отличается от показанной команды */
    start(projectId: string, cwd: string, command: string, shell = command, onEnd?: () => void) {
      if (items.get(key(projectId, command))?.run.running) return
      const run: Run = { projectId, command, running: true, stopped: false, code: null, log: '', url: null }
      const child = launch(cwd, shell)
      items.set(key(projectId, command), { run, child })

      let timer: NodeJS.Timeout | null = null
      const flush = () => {
        if (timer) clearTimeout(timer)
        timer = null
        onChange({ ...run })
      }
      const append = (chunk: string) => {
        const text = stripVTControlCharacters(chunk)
          .replace(/\r\n/g, '\n')
          .replace(/^bash: (cannot set terminal process group|no job control).*\n/gm, '')
        run.log = (run.log + text).slice(-MAX_LOG)
        // Compose пишет в лог порты внутри контейнеров, снаружи они другие. Адреса найдёт docker.ts.
        // У пайплайна адреса тоже внутри контейнера
        if (shell === command && !isCompose(command)) run.url ??= findUrl(run.log)
        timer ??= setTimeout(flush, 100)
      }
      for (const stream of [child.stdout!, child.stderr!]) stream.setEncoding('utf8').on('data', append)
      const finish = (code: number | null) => {
        if (!run.running) return
        run.running = false
        run.code = code
        flush()
        onEnd?.()
      }
      child.on('error', (e) => {
        append(`${e.message}\n`)
        finish(null)
      })
      child.on('close', finish)
      flush()
    },
    stop,
    stopAll() {
      for (const { run } of items.values()) stop(run.projectId, run.command)
    },
  }
}
