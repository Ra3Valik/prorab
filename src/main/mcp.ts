import { createInterface } from 'node:readline'
import { inspectServer, run, serverLogs } from './servers.ts'

/**
 * Доступ Claude к одному серверу по протоколу MCP. Отдельный процесс, его запускает Claude Code:
 * mcp.js <сервер> read|full. В режиме read есть только эти готовые действия, своих команд нет.
 */
const [alias = '', access] = process.argv.slice(2)
type Json = Record<string, any>

export const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`

/** Файлы, где обычно лежат пароли и ключи. Проверяем настоящий путь, чтобы не обойти ссылкой */
const SECRET = '*/.env|*/.env.*|*/env|*/.ssh/*|*/.gnupg/*|*/.aws/*|*/.kube/*|*/.docker/*|*/.git/config|*/.git-credentials|*/.netrc|*/.pgpass|*/.my.cnf|*/shadow|*/shadow-|*/gshadow|*/gshadow-|/proc/*|/run/secrets/*|*.pem|*.key|*.p12|*.pfx|*id_rsa*|*id_ed25519*|*id_ecdsa*|*_history'

export const readCommand = (path: string) =>
  `f=$(realpath -e -- ${quote(path)}) || exit 1; case "$f" in ${SECRET}) echo 'This file may contain secrets, access is denied'; exit 0;; esac; if [ -d "$f" ]; then ls -la -- "$f"; else head -c 100000 -- "$f"; fi`

const text = { type: 'string' }
const tools: { name: string; description: string; inputSchema: Json; call(args: Json): Promise<string> }[] = [
  {
    name: 'overview',
    description: 'Load, memory, disk, containers, services and log files of the server',
    inputSchema: { type: 'object', properties: {} },
    call: async () => JSON.stringify(await inspectServer(alias), null, 1),
  },
  {
    name: 'logs',
    description: 'Last 300 log lines of a container, a service or a log file listed in the overview',
    inputSchema: { type: 'object', properties: { kind: { enum: ['container', 'service', 'log'] }, name: text }, required: ['kind', 'name'] },
    call: ({ kind, name }) => serverLogs(alias, kind, String(name)),
  },
  {
    name: 'read_path',
    description: 'List a folder or read the first 100 KB of a file. Files with secrets are not available',
    inputSchema: { type: 'object', properties: { path: text }, required: ['path'] },
    call: ({ path }) => run(alias, readCommand(String(path))),
  },
  ...(access === 'full' ? [{
    name: 'run_command',
    description: 'Run a shell command on the server. Say what you are going to change before you change it',
    inputSchema: { type: 'object', properties: { command: text }, required: ['command'] },
    call: ({ command }: Json) => run(alias, `{ ${String(command)}\n} 2>&1; echo "exit code: $?"`, 300_000),
  }] : []),
]

async function answer({ method, params }: Json): Promise<Json> {
  if (method === 'initialize') return { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'prorab', version: '1' } }
  if (method === 'tools/list') return { tools: tools.map(({ call: _, ...tool }) => tool) }
  if (method === 'ping') return {}
  if (method !== 'tools/call') throw new Error(`Unknown method ${method}`)
  const tool = tools.find((t) => t.name === params?.name)
  if (!tool) throw new Error('Unknown tool')
  try {
    return { content: [{ type: 'text', text: (await tool.call(params.arguments ?? {})) || '(empty)' }] }
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: (e as Error).message }] }
  }
}

// В тестах файл только подключают, без сервера в аргументах
if (access === 'read' || access === 'full') {
  createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim()) return
    const message = JSON.parse(line) as Json
    // У уведомлений нет id, отвечать на них нельзя
    if (message.id === undefined) return
    answer(message)
      .then((result) => ({ result }), (e: Error) => ({ error: { code: -32601, message: e.message } }))
      .then((body) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, ...body })}\n`))
  })
}
