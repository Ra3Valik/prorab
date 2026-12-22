export type Folder = { id: string; name: string; color: string }

export type Project = {
  id: string
  name: string
  description: string
  path: string
  folderId: string | null
  tags: string[]
  localUrl: string
  stagingUrl: string
  /** Бот в Telegram без @, для Mini App с коротким именем: my_bot или my_bot/app */
  telegram: string
  /** Свои команды в дополнение к найденным */
  commands: string[]
  /** Пользователь разрешил запускать команды из этой папки */
  trusted: boolean
  /** Что должно работать до запуска: id программ. null значит «как определил Prorab» */
  needs: string[] | null
}

/** Своя программа, добавленная пользователем */
export type Tool = { id: string; name: string; path: string }

export type ToolStatus = { id: string; name: string; running: boolean; installed: boolean }

export type Store = { version: 1; folders: Folder[]; projects: Project[]; tools: Tool[] }

export type Command = { kind: 'setup' | 'start' | 'test' | 'other'; command: string }

export type Run = {
  projectId: string
  command: string
  running: boolean
  stopped: boolean
  code: number | null
  log: string
  url: string | null
}

export type Ping = { ok: boolean; text: string }

export type Inspection = {
  exists: boolean
  readme: { file: string; text: string; thin: boolean } | null
  stack: string[]
  tags: string[]
  description: string
  branch: string | null
  remote: string | null
  telegram: string
  envMissing: boolean
  commands: Command[]
  needs: string[]
  /** Первый содержательный абзац README */
  summary: string
}

export type Api = {
  load(): Promise<Store>
  save(store: Store): Promise<void>
  pickFolder(): Promise<string | null>
  inspect(path: string): Promise<Inspection>
  writeReadme(projectId: string, text: string): Promise<void>
  openFolder(projectId: string): Promise<void>
  openUrl(url: string): Promise<void>
  ping(url: string): Promise<Ping>
  runs(): Promise<Run[]>
  start(projectId: string, command: string): Promise<void>
  stop(projectId: string, command: string): Promise<void>
  pickProgram(): Promise<string | null>
  tools(): Promise<ToolStatus[]>
  startTool(id: string): Promise<void>
  windowAction(action: 'minimize' | 'maximize' | 'close'): Promise<void>
}

export type Bridge = Api & { onRun(callback: (run: Run) => void): () => void }
