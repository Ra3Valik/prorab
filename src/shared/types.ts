import type { Cloud } from './cloud'
import type { Language } from './i18n'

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
  tasks: Task[]
  /** Основной функционал в Markdown, в первую очередь для идей */
  features: string
  /** Папка есть хотя бы на одном устройстве. false это идея, а true с пустым path значит «на другом устройстве» */
  placed: boolean
  /** Ссылка на репозиторий без логина, чтобы установить проект на другом устройстве */
  repo: string
  staging: Staging | null
  /** Проект в Asana, откуда берутся задачи. mine: только назначенные мне */
  asana: { id: string; name: string; mine: boolean; /** Не закрывать задачи в Asana, когда они сделаны здесь */ keep?: boolean; /** Задачи, которые убрали только из Prorab */ hidden?: string[] } | null
  /** Описание на других языках, чтобы не переводить его второй раз */
  descriptions?: Partial<Record<Language, string>>
  /** Своя картинка вместо крана: data:image/… или text: и рисунок символами */
  art?: string
}

/** Стейджинг на своём сервере: папка ~/prorab/<name>, наружу открыт port, внутри это service и его порт target */
export type Staging = { server: string; name: string; port: number; service: string; target: number }
/** env это содержимое .env.example, services можно открыть наружу */
export type StagingPlan = { kind: 'compose' | 'dockerfile' | 'node' | 'build' | 'static' | 'page' | null; services: { name: string; port: number }[]; env: string }
/** Свободные байты, свободный порт и лежит ли там уже .env */
export type StagingServer = { memory: number; disk: number; port: number; env: boolean; /** Почему выкатить нельзя. install: можно ли поставить Compose кнопкой */ problem?: { text: string; install: boolean } }

/** due в формате ГГГГ-ММ-ДД */
export type Task = { id: string; title: string; done: boolean; due: string | null; /** Когда сделана. Нет у сделанных до 0.15 */ doneAt?: string; /** id в Asana, если задача оттуда */ asana?: string }
export type AsanaProject = { id: string; name: string; workspace: string }
export type AsanaTask = { id: string; title: string; due: string | null }

/** changed: изменённые файлы без коммита, ahead: коммиты, которых нет на сервере, behind: которых нет здесь */
export type GitState = { changed: number; ahead: number; behind: number }

/** Своя программа, добавленная пользователем */
export type Tool = { id: string; name: string; path: string }

export type ToolStatus = { id: string; name: string; running: boolean; installed: boolean }

/** from зависит от to. source: нашли по коду или предложил Claude */
export type GraphEdge = { from: string; to: string; label: string; source: 'code' | 'ai' }
/** nodes это пояснения к проектам и внешние системы с id вида ext:discord */
export type Graph = { nodes: { id: string; name: string; note: string }[]; edges: GraphEdge[]; summary: string; ai: boolean; at: number }
/** Связанные проекты, например одна экосистема */
export type Group = { id: string; name: string; projectIds: string[]; graph: Graph | null }

/** Закреплённые проекты по спискам: ключ это id папки или 'all'. Порядок задаёт сам массив projects */
export type Pins = Record<string, string[]>

/** projectsDir: куда предлагать ставить проекты, пусто если не выбрано */
export type Store = { version: 1; language: Language; projectsDir: string; folders: Folder[]; projects: Project[]; tools: Tool[]; pins: Pins; groups: Group[]; view: View }

/** Как разложен интерфейс. Размеры в пикселях, 0 значит «как задумано» */
export type View = {
  /** Папка, с которой Prorab открывается. Пусто: все проекты */
  start: string
  side: 'full' | 'compact' | 'hidden'
  list: number
  top: number
  commands: number
  /** Что развёрнуто на всё окно */
  full: '' | 'card' | 'work'
  /** Крестик прячет окно в трей */
  tray: boolean
  /** Кто будит базу Supabase: ssh:<сервер>, задание в Claude или сам пользователь. Пусто: никто */
  awake: '' | 'claude' | 'own' | `ssh:${string}`
  /** Порядок задач. Сделанные всегда в конце */
  tasks: 'date' | 'name'
  hideDone: boolean
  /** Прятать в списке проекты, которые лежат на другом устройстве */
  hideAway: boolean
}
export const DEFAULT_VIEW: View = { start: '', side: 'full', list: 0, top: 0, commands: 0, full: '', tray: true, awake: '', tasks: 'date', hideDone: false, hideAway: false }

export type Command = {
  kind: 'setup' | 'start' | 'test' | 'pipeline' | 'staging' | 'other'
  command: string
  /** Только у пайплайна: название и шаги, которые локально не выполняются */
  title?: string
  skipped?: string[]
  /** Стадии GitLab CI: какие из них идут на этом компьютере */
  stages?: { name: string; runs: boolean }[]
}

export type Run = {
  projectId: string
  command: string
  running: boolean
  stopped: boolean
  code: number | null
  log: string
  url: string | null
}

/** Сайт в контейнере проекта. name это заголовок страницы или имя сервиса */
export type Service = { name: string; url: string }

export type Containers = { running: number; sites: Service[] }

/** Что можно Claude в проекте: читать, менять файлы, ещё и запускать команды */
export type ChatMode = 'read' | 'edit' | 'full'
/** Доступ Claude к серверу: только готовые действия для просмотра или любые команды */
export type ServerAccess = { alias: string; full: boolean }
export type ChatItem = { kind: 'user' | 'text' | 'tool' | 'denied' | 'error'; text: string }
export type Chat = { projectId: string; running: boolean; session: string | null; items: ChatItem[]; asks: ChatAsk[] }
/** Claude ждёт разрешения. rule: что запомнится, если разрешить навсегда */
export type ChatAsk = { id: string; title: string; text: string; rule: string }

/** Адрес, который сервер отдаёт наружу */
export type Site = { name: string; url: string }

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
  /** Разделы README об установке и запуске */
  install: string
  /** Первый содержательный абзац README */
  summary: string
}

export type AccountKind = 'github' | 'gitlab'
export type Account = { id: string; kind: AccountKind; base: string; login: string }
export type Repo = { name: string; url: string; description: string }
export type Server = { alias: string; host: string; user: string; port: number }
export type NewServer = Server & { key: string }
export type ServerItem = { kind: 'site' | 'container' | 'service' | 'log'; name: string; text: string; ok: boolean }
/** load: доля занятых ядер; total = 0, если предел неизвестен; null там, где показатель не ваш */
export type ServerState = {
  os: string
  hosting: 'alwaysdata' | 'other' | null
  uptime: number | null
  load: number | null
  memory: { total: number; used: number } | null
  disk: { total: number; used: number } | null
  items: ServerItem[]
}
export type SshKey = { name: string; type: string; comment: string; publicKey: string }
export type GitCheck = Ping & { name: string }
/** distro пуст у самой системы, у WSL это имя дистрибутива */
export type GitSystem = { name: string; distro: string | null; version: string; user: string; email: string }

/** at: когда синхронизация удалась в последний раз */
export type CloudAccount = { url: string; email: string; at: number | null }
export type CloudLogin = { url: string; key: string; email: string; password: string; create: boolean }

/** Что подключено по ключу */
export type Services = { claude: boolean; asana: boolean }
export type Idea = { name: string; description: string; features: string }

export type Api = {
  load(): Promise<Store>
  save(store: Store): Promise<void>
  pickFolder(): Promise<string | null>
  inspect(path: string): Promise<Inspection>
  writeReadme(projectId: string, text: string): Promise<void>
  openFolder(projectId: string): Promise<void>
  openUrl(url: string): Promise<void>
  ping(url: string): Promise<Ping>
  containers(projectId: string): Promise<Containers>
  stopContainers(projectId: string): Promise<void>
  runs(): Promise<Run[]>
  start(projectId: string, command: string): Promise<void>
  /** Нужно ли сначала скачать act, чтобы выполнить эту команду */
  needsAct(projectId: string, command: string): Promise<boolean>
  installAct(projectId: string): Promise<void>
  stop(projectId: string, command: string): Promise<void>
  pickProgram(): Promise<string | null>
  /** Строит схему связей. С ai отправляет сведения о проектах в Claude Code */
  buildGraph(projectIds: string[], ai: boolean): Promise<Graph>
  /** Спрашивает папку и возвращает её подпапки, похожие на проекты */
  findProjects(): Promise<string[]>
  chats(): Promise<Chat[]>
  sendChat(projectId: string, prompt: string, mode: ChatMode, server: ServerAccess | null): Promise<void>
  answerChat(projectId: string, id: string, answer: 'once' | 'always' | 'deny'): Promise<void>
  stopChat(projectId: string): Promise<void>
  resetChat(projectId: string): Promise<void>
  openTerminal(projectId: string): Promise<void>
  services(): Promise<Services>
  /** Проверяет ключ бесплатным запросом и сохраняет. Без ключа подсказки идут через Claude Code */
  connectClaude(key: string): Promise<void>
  connectAsana(token: string): Promise<void>
  asanaProjects(): Promise<AsanaProject[]>
  asanaTasks(projectId: string, mine: boolean): Promise<AsanaTask[]>
  /** Ставит или снимает отметку «сделано» в самой Asana */
  asanaComplete(taskId: string, done: boolean): Promise<void>
  asanaComment(taskId: string, text: string): Promise<void>
  /** Черновик комментария. draft это то, что уже написал пользователь */
  draftComment(projectId: string, taskId: string, draft: string): Promise<string>
  /** Логотип, который лежит в самом проекте */
  projectLogo(projectId: string): Promise<string | null>
  pickLogo(): Promise<string | null>
  /** text: рисовать символами, как кран */
  drawLogo(projectId: string, logo: string | null, wish: string, text: boolean): Promise<string>
  findSites(alias: string): Promise<Site[]>
  /** Ежедневный запрос к Supabase в crontab сервера */
  setCron(alias: string, on: boolean): Promise<void>
  /** Текст задания для Claude с тем же запросом */
  pingTask(): Promise<string>
  /** Новая версия Prorab или null */
  /** loud: проверку попросил пользователь, и об ошибке надо сказать */
  checkUpdate(loud: boolean): Promise<string | null>
  /** Скачивает и ставит новую версию. false, если вместо этого открыта страница релиза */
  installUpdate(): Promise<boolean>
  /** Просроченные и отозванные ключи: id аккаунта или имя сервиса и что с ним не так */
  checkAccess(): Promise<Record<string, string>>
  disconnectService(name: keyof Services): Promise<void>
  /** Переводит на язык интерфейса, порядок сохраняется */
  translate(texts: string[]): Promise<string[]>
  /** Черновик README, ничего не записывает */
  draftReadme(projectId: string): Promise<string>
  suggestTasks(projectId: string): Promise<string[]>
  suggestIdea(idea: Idea): Promise<Idea>
  tools(): Promise<ToolStatus[]>
  startTool(id: string): Promise<void>
  accounts(): Promise<Account[]>
  addAccount(kind: AccountKind, host: string, token: string): Promise<void>
  removeAccount(id: string): Promise<void>
  repos(accountId: string): Promise<Repo[]>
  /** Спрашивает папку и клонирует. null, если пользователь передумал */
  clone(accountId: string, url: string): Promise<string | null>
  /** Незакоммиченное и неотправленное по всем проектам с git. Сеть не нужна */
  gitStates(): Promise<Record<string, GitState>>
  /** Спрашивает место, создаёт папку с README, а с аккаунтом и репозиторий. null, если передумали */
  createRepo(projectId: string, options: { name: string; accountId: string | null; isPrivate: boolean }): Promise<{ path: string; warning: string } | null>
  /** Клонирует проект из облака в dir и возвращает папку */
  install(projectId: string, dir: string): Promise<string>
  cloudAccount(): Promise<CloudAccount | null>
  /** false: нужно подтвердить почту и войти ещё раз */
  cloudConnect(login: CloudLogin): Promise<boolean>
  cloudDisconnect(): Promise<void>
  /** repos: адреса репозиториев местных проектов */
  cloudPull(): Promise<{ base: Cloud | null; remote: Cloud | null; rev: number; repos: Record<string, string> }>
  cloudPush(data: Cloud, remote: Cloud | null, rev: number): Promise<boolean>
  checkRemote(projectId: string): Promise<Ping>
  gitSystems(): Promise<GitSystem[]>
  /** Пробный коммит и пробный пуш в проекты этой системы. Ничего не отправляет */
  checkGit(distro: string | null): Promise<GitCheck[]>
  setIdentity(distro: string | null, user: string, email: string): Promise<void>
  stagingPlan(projectId: string): Promise<StagingPlan>
  stagingServer(alias: string, name: string): Promise<StagingServer>
  /** Выкатывает последний коммит, ход виден среди команд. env = null оставляет прежний .env */
  /** Ставит Docker Compose из пакетов системы. Другие пакеты не обновляет и не удаляет */
  installCompose(alias: string): Promise<void>
  deployStaging(projectId: string, env: string | null): Promise<void>
  removeStaging(projectId: string): Promise<void>
  servers(): Promise<Server[]>
  addServer(server: NewServer): Promise<void>
  inspectServer(alias: string): Promise<ServerState>
  serverLogs(alias: string, kind: ServerItem['kind'], name: string): Promise<string>
  restartItem(alias: string, kind: ServerItem['kind'], name: string): Promise<void>
  /** Серверы, для которых сохранён ключ API */
  hostingKeys(): Promise<string[]>
  hostingSites(alias: string): Promise<ServerItem[] | null>
  connectHosting(alias: string, key: string): Promise<void>
  disconnectHosting(alias: string): Promise<void>
  checkServer(alias: string, acceptNew: boolean): Promise<Ping & { unknown?: boolean }>
  fingerprints(alias: string): Promise<string[]>
  keys(): Promise<SshKey[]>
  createKey(name: string): Promise<SshKey>
  copy(text: string): Promise<void>
  windowAction(action: 'minimize' | 'maximize' | 'close'): Promise<void>
}

/** Ход скачивания обновления. percent 100 значит, что скачано и идёт установка */
export type UpdateProgress = { percent: number; transferred: number; total: number }

export type Bridge = Api & {
  onRun(callback: (run: Run) => void): () => void
  onChat(callback: (chat: Chat) => void): () => void
  onUpdateProgress(callback: (progress: UpdateProgress) => void): () => void
}

/** Под этой командой в журнале видна выкатка */
export const STAGING = 'prorab staging'
