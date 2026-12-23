import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tr } from '../shared/i18n.ts'
import type { Chat, ChatAsk, ChatItem, ChatMode, ServerAccess } from '../shared/types'
import { exec } from './exec.ts'
import { killTree, parseWslPath } from './runner.ts'

/** Путь к самой программе: .cmd-обёртка из npm не умеет работать в папках WSL и портит кавычки */
async function claudeFile(): Promise<string> {
  if (process.platform !== 'win32') return 'claude'
  const found = (await exec('where.exe', ['claude'])).out.split(/\r?\n/).filter(Boolean)
  const exe = found.find((f) => f.toLowerCase().endsWith('.exe'))
  const inside = found.map((f) => join(f, '..', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')).find(existsSync)
  const file = exe ?? inside
  if (!file) throw new Error(tr('Claude Code не найден. Установите его и войдите в аккаунт: claude.com/claude-code'))
  return file
}

export async function launchClaude(args: string[], cwd: string, input: string, open = false): Promise<ChildProcess> {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  const child = spawn(await claudeFile(), ['-p', ...args], {
    cwd, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'],
  })
  child.stdout!.setEncoding('utf8')
  child.stderr!.setEncoding('utf8')
  child.stdin!.on('error', () => {})
  child.stdin!.write(input)
  // Открытый ввод нужен чату: через него уходят ответы на вопросы о разрешениях
  if (!open) child.stdin!.end()
  return child
}

const MODES: Record<ChatMode, string[]> = {
  // Только встроенные инструменты чтения, без MCP и без команд
  read: ['--tools', 'Read,Grep,Glob', '--strict-mcp-config', '--permission-mode', 'dontAsk'],
  edit: ['--permission-mode', 'acceptEdits'],
  // Команды проверяет автоматический режим самого Claude Code, о спорных он спросит
  full: ['--permission-mode', 'auto'],
}

/**
 * Правки по сетевым путям, то есть в папках WSL, acceptEdits всегда требует подтвердить вручную.
 * Поэтому там их проверяет автоматический режим, а команд среди инструментов нет.
 * ponytail: команды в проектах WSL идут через Windows. Если Claude Code поставят внутри WSL, запускать его там
 */
const WSL_EDIT = ['--tools', 'Read,Grep,Glob,Edit,Write,NotebookEdit', '--strict-mcp-config', '--permission-mode', 'auto']

/** Вопросы о разрешениях приходят в общий поток, ответы ждут на вводе */
const STREAM = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'host', '--permission-prompt-tool', 'stdio']

/** Сервер Claude видит только через наш mcp.ts. При просмотре ssh из его команд закрыт */
function serverArgs({ alias, full }: ServerAccess): string[] {
  const server = { command: process.execPath, args: [join(__dirname, 'mcp.js'), alias, full ? 'full' : 'read'], env: { ELECTRON_RUN_AS_NODE: '1' } }
  const ssh = ['ssh', 'scp', 'sftp', 'rsync'].flatMap((c) => [`Bash(${c}:*)`, `PowerShell(${c}:*)`])
  return ['--mcp-config', JSON.stringify({ mcpServers: { server } }), '--allowedTools', 'mcp__server', '--disallowedTools', ['AskUserQuestion', ...(full ? [] : ssh)].join(',')]
}

/** Ошибку входа Claude Code объясняет по-английски и советует команду, которой в Prorab нет */
export const explainClaude = (text: string) =>
  /not logged in|please run \/login|oauth token|authentication_error|invalid (?:api key|authentication)|\b401\b/i.test(text) ? tr('Claude Code вышел из аккаунта: вход просрочен или отозван. Нажмите «Открыть в терминале» и выполните /login') : text

type Json = Record<string, any>

function describeTool(name: string, input: Json, cwd: string): string {
  const normal = (path: string) => path.replaceAll('\\', '/')
  const file = normal(String(input.file_path ?? input.notebook_path ?? input.path ?? ''))
  const root = `${normal(cwd)}/`
  const short = file.toLowerCase().startsWith(root.toLowerCase()) ? file.slice(root.length) : file
  if (name === 'mcp__server__run_command') return tr('выполняет на сервере: {command}', { command: String(input.command ?? '').slice(0, 300) })
  if (name.startsWith('mcp__server__')) return tr('смотрит на сервере: {what}', { what: String(input.path ?? input.name ?? tr('общее состояние')) })
  if (name === 'Read') return tr('читает {file}', { file: short })
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(name)) return tr('меняет {file}', { file: short })
  if (name === 'Bash' || name === 'PowerShell') return tr('выполняет: {command}', { command: String(input.command ?? '').slice(0, 300) })
  if (name === 'Grep' || name === 'Glob') return tr('ищет {pattern}', { pattern: String(input.pattern ?? '') })
  return name
}

/** Вопрос о разрешении в понятном виде. Команду показываем целиком: по обрезанной решать нельзя */
export function readAsk(event: Json): { ask: ChatAsk; input: Json; rules: Json[] } | null {
  const request = event.request ?? {}
  if (event.type !== 'control_request' || request.subtype !== 'can_use_tool') return null
  const { tool_name: tool, input = {} } = request
  const command = tool === 'Bash' || tool === 'PowerShell'
  const file = input.file_path ?? input.notebook_path
  const rules = (request.permission_suggestions ?? []).filter((s: Json) => s.type === 'addRules' && s.behavior === 'allow')
  return {
    input,
    rules: rules.map((s: Json) => ({ ...s, destination: 'localSettings' })),
    ask: {
      id: String(event.request_id),
      title: command ? tr('Claude хочет выполнить команду') : file ? tr('Claude хочет изменить файл') : tr('Claude хочет использовать {tool}', { tool: String(tool) }),
      text: String(command ? input.command : file ?? JSON.stringify(input, null, 2)),
      rule: rules.flatMap((s: Json) => s.rules ?? []).map((r: Json) => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName)).join(', '),
    },
  }
}

/** Превращает строку вывода Claude Code в записи разговора */
export function readEvent(line: string, cwd: string): { session?: string; items: ChatItem[] } {
  let event: Json
  try {
    event = JSON.parse(line)
  } catch {
    return { items: [] }
  }
  const items: ChatItem[] = []
  if (event.type === 'assistant' && !event.parent_tool_use_id) {
    for (const part of event.message?.content ?? []) {
      if (part.type === 'text' && part.text.trim()) items.push({ kind: 'text', text: part.text })
      if (part.type === 'tool_use') items.push({ kind: 'tool', text: describeTool(String(part.name), part.input ?? {}, cwd) })
    }
  } else if (event.type === 'system' && event.subtype === 'permission_denied') {
    items.push({ kind: 'denied', text: tr('не разрешено в этом режиме: {tool}', { tool: String(event.tool_name) }) })
  } else if (event.type === 'result' && event.is_error) {
    items.push({ kind: 'error', text: explainClaude(String(event.result || event.errors?.join('\n') || tr('Claude не ответил'))) })
  }
  return { session: event.type === 'system' && event.subtype === 'init' ? event.session_id : undefined, items }
}

/** Служебные события потока, остальное разбирает readEvent */
function control(line: string): Json | null {
  if (!/"type":"(control_|result)/.test(line)) return null
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}

export function createChats(onChange: (chat: Chat) => void, onDone: (chat: Chat) => void, onAsk: (chat: Chat) => void = () => {}) {
  type Pending = NonNullable<ReturnType<typeof readAsk>>
  const chats = new Map<string, { chat: Chat; child: ChildProcess | null; stopped: boolean; pending: Pending[] }>()

  return {
    list: () => [...chats.values()].map((c) => c.chat),
    async send(projectId: string, cwd: string, prompt: string, mode: ChatMode, server: ServerAccess | null) {
      const entry = chats.get(projectId) ?? { chat: { projectId, running: false, session: null, items: [], asks: [] } as Chat, child: null, stopped: false, pending: [] }
      if (entry.chat.running) return
      chats.set(projectId, entry)
      const { chat } = entry
      const push = (...items: ChatItem[]) => {
        // ponytail: храним последние 500 записей, полная история есть в самом Claude Code
        chat.items = [...chat.items, ...items].slice(-500)
        onChange({ ...chat })
      }
      chat.running = true
      push({ kind: 'user', text: prompt })
      entry.stopped = false
      const finish = (error?: string) => {
        if (!chat.running) return
        chat.running = false
        entry.pending = []
        chat.asks = []
        entry.child = null
        push(...(error ? [{ kind: 'error', text: error } as const] : []))
        if (!entry.stopped) onDone(chat)
      }
      try {
        const args = [...STREAM, ...(server ? [] : ['--disallowedTools', 'AskUserQuestion']), ...(mode === 'edit' && parseWslPath(cwd) ? WSL_EDIT : MODES[mode]), ...(server ? serverArgs(server) : []), ...(chat.session ? ['--resume', chat.session] : [])]
        const child = await launchClaude(args, cwd, `${JSON.stringify({ type: 'user', message: { role: 'user', content: prompt } })}\n`, true)
        entry.child = child
        let rest = ''
        let err = ''
        let answered = false
        child.stdout!.on('data', (data: string) => {
          const lines = (rest + data).split('\n')
          rest = lines.pop()!
          for (const line of lines) {
            const event = control(line)
            const pending = event && readAsk(event)
            if (pending) {
              entry.pending.push(pending)
              chat.asks = entry.pending.map((p) => p.ask)
              push()
              onAsk(chat)
              continue
            }
            if (event?.type === 'control_cancel_request') {
              entry.pending = entry.pending.filter((p) => p.ask.id !== event.request_id)
              chat.asks = entry.pending.map((p) => p.ask)
              push()
              continue
            }
            if (event?.type === 'result') child.stdin!.end()
            const { session, items } = readEvent(line, cwd)
            if (session) chat.session = session
            if (items.length) {
              answered = true
              push(...items)
            }
          }
        })
        child.stderr!.on('data', (data: string) => (err = (err + data).slice(-2000)))
        child.on('error', (e) => finish(e.message))
        child.on('close', () => {
          finish(entry.stopped || answered ? undefined : explainClaude(err.trim()) || tr('Claude не ответил'))
        })
      } catch (e) {
        finish(e instanceof Error ? e.message : String(e))
      }
    },
    answer(projectId: string, id: string, answer: 'once' | 'always' | 'deny') {
      const entry = chats.get(projectId)
      const found = entry?.pending.find((p) => p.ask.id === id)
      if (!entry?.child || !found) return
      const response = answer === 'deny'
        ? { behavior: 'deny', message: 'The user denied this action.' }
        : { behavior: 'allow', updatedInput: found.input, ...(answer === 'always' && found.rules.length ? { updatedPermissions: found.rules } : {}) }
      entry.child.stdin!.write(`${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: id, response } })}\n`)
      entry.pending = entry.pending.filter((p) => p !== found)
      entry.chat.asks = entry.pending.map((p) => p.ask)
      if (answer === 'deny') entry.chat.items = [...entry.chat.items, { kind: 'denied', text: tr('вы не разрешили: {text}', { text: found.ask.text.slice(0, 300) }) }]
      onChange({ ...entry.chat })
    },
    stop(projectId: string) {
      const entry = chats.get(projectId)
      if (!entry?.child) return
      entry.stopped = true
      entry.chat.items = [...entry.chat.items, { kind: 'denied', text: tr('остановлено') }]
      killTree(entry.child)
    },
    reset(projectId: string) {
      if (!chats.get(projectId)?.chat.running) chats.delete(projectId)
    },
    stopAll() {
      for (const { child } of chats.values()) if (child) killTree(child)
    },
  }
}

/** Открывает обычный Claude Code в терминале, при желании с того же места разговора */
export async function openTerminal(path: string, session: string | null): Promise<void> {
  if (process.platform !== 'win32') throw new Error(tr('Пока работает только в Windows'))
  const resume = session && /^[\w-]+$/.test(session) ? ['--resume', session] : []
  const wsl = parseWslPath(path)
  const args = wsl
    ? ['wsl.exe', '-d', wsl.distro, '--cd', wsl.path, '--', 'bash', '-lic', ['claude', ...resume].join(' ')]
    : ['-d', path, await claudeFile(), ...resume]
  await new Promise<void>((resolve, reject) => {
    // Точка с запятой для Windows Terminal разделяет команды
    const child = spawn('wt.exe', args.map((a) => a.replaceAll(';', '\\;')), { detached: true, stdio: 'ignore' })
    child.on('error', () => reject(new Error(tr('Не найден Windows Terminal. Установите его из Microsoft Store'))))
    child.on('spawn', () => {
      child.unref()
      resolve()
    })
  })
}
