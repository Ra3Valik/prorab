import { languageOf, setLanguage, tr } from '../shared/i18n.ts'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, net, Notification, shell, Tray } from 'electron'
import icon from '../../build/icons/48x48.png?asset'
import { existsSync, writeFileSync } from 'node:fs'
import { access, readdir, writeFile } from 'node:fs/promises'
import { pingCommand, setCron } from './cron'
import { exec, freshPath } from './exec'
import { findLogo, readLogo } from './logo'
import { findSites } from './sites'
import { join } from 'node:path'
import { STAGING, type Api, type GitState, type Project } from '../shared/types'
import { normalizeUrl } from '../shared/url'
import { drawLogo, draftComment, askApi, askCli, checkKey, draftReadme, suggestIdea, suggestTasks, translate, type Ask } from './ai'
import { fetchLogin } from './git'
import { addAccount, credentials, listAccounts, removeAccount } from './accounts'
import { createAsana } from './asana'
import { createChats, openTerminal } from './claude'
import { createCloud } from './cloud'
import { crypt } from './crypt'
import { containers, stopContainers } from './docker'
import { checkGit, checkRemote, cloneRepo, createRepo, fetchRepos, gitState, gitSystems, setIdentity, wslDistros } from './git'
import { inspect, originOf } from './inspect'
import { buildGraph, findProjects } from './links'
import { hasAct, installAct, preparePipeline } from './pipelines'
import { createRunner, isCompose } from './runner'
import { createHosting, inspectServer, serverLogs } from './servers'
import { addServer, checkServer, createKey, fingerprints, listKeys, listServers } from './ssh'
import { createSecrets } from './secrets'
import { checkStagingServer, installCompose, planStaging, prepareStaging, removeStaging } from './staging'
import { loadStore, saveStore } from './store'
import { checkUpdate, installUpdate } from './update'
import { toolPath, toolStatuses } from './tools'

if (!app.requestSingleInstanceLock()) app.quit()

let window: BrowserWindow | null = null
const storeFile = () => join(app.getPath('userData'), 'prorab.json')

const accountsFile = () => join(app.getPath('userData'), 'accounts.json')

const runner = createRunner((run) => {
  if (window && !window.isDestroyed()) window.webContents.send('run', run)
})

const chats = createChats(
  (chat) => {
    if (window && !window.isDestroyed()) window.webContents.send('chat', chat)
  },
  (chat) => {
    if (!window || window.isDestroyed() || window.isFocused()) return
    const name = loadStore(storeFile()).store.projects.find((p) => p.id === chat.projectId)?.name ?? 'Prorab'
    const last = chat.items.findLast((i) => i.kind === 'text' || i.kind === 'error')?.text ?? ''
    const note = new Notification({ title: tr('Claude закончил: {name}', { name }), body: last.slice(0, 200) })
    note.on('click', showWindow)
    note.show()
  },
  (chat) => {
    if (!window || window.isDestroyed() || window.isFocused()) return
    const name = loadStore(storeFile()).store.projects.find((p) => p.id === chat.projectId)?.name ?? 'Prorab'
    const note = new Notification({ title: tr('Claude ждёт разрешения: {name}', { name }), body: chat.asks.at(-1)?.text.slice(0, 200) ?? '' })
    note.on('click', showWindow)
    note.show()
  },
)

const hosting = createHosting(() => join(app.getPath('userData'), 'hosting.json'), crypt)

const secrets = createSecrets(() => join(app.getPath('userData'), 'secrets.json'), crypt)

const asana = createAsana(() => secrets.get('asana'))

const cloud = createCloud(() => join(app.getPath('userData'), 'cloud.json'), secrets)

/** Папка для проектов из настроек, с неё начинаются окна выбора */
const startDir = () => loadStore(storeFile()).store.projectsDir || undefined

const ask: Ask = (prompt, png) => {
  const key = secrets.get('claude')
  return key ? askApi(key, prompt, png) : askCli(prompt, join(app.getPath('userData'), 'claude'), png)
}

/** Уменьшает картинку: она лежит в списке проектов и ездит между устройствами */
function shrink(file: string): string | null {
  const image = nativeImage.createFromPath(file)
  if (image.isEmpty()) return null
  const { width, height } = image.getSize()
  const side = Math.max(width, height)
  return (side > 256 ? image.resize({ width: Math.round((width * 256) / side), height: Math.round((height * 256) / side), quality: 'best' }) : image).toDataURL()
}

const actDir = () => join(app.getPath('userData'), 'act')
/** Уборка за пайплайнами, которые ещё идут */
const cleanups = new Set<() => Promise<void>>()

async function deploy(project: Project, env: string | null) {
  if (runner.list().some((r) => r.projectId === project.id && r.command === STAGING && r.running)) return
  const { shell, clean } = await prepareStaging(join(app.getPath('userData'), 'staging'), project, env)
  cleanups.add(clean)
  // Папка своя, а не проекта: проект из WSL иначе запустил бы ssh внутри WSL, с другими ключами
  runner.start(project.id, app.getPath('userData'), STAGING, shell, () => void clean().finally(() => cleanups.delete(clean)))
}

async function findCommand(project: Project, command: string) {
  if (project.commands.includes(command)) return { kind: 'start' }
  return (await inspect(project.path)).commands.find((c) => c.command === command)
}

function findProject(id: unknown): Project {
  const project = loadStore(storeFile()).store.projects.find((p) => p.id === id)
  if (!project) throw new Error(tr('Проект не найден'))
  return project
}

/** Проект с папкой. У идеи её ещё нет */
function findOnDisk(id: unknown): Project {
  const project = findProject(id)
  if (!project.path) throw new Error(tr('У идеи ещё нет папки'))
  return project
}

function openUrl(url: string) {
  const safe = normalizeUrl(url)
  if (safe) return shell.openExternal(safe)
  throw new Error(tr('Такой адрес открыть нельзя'))
}

async function knownSystem(distro: string | null) {
  if (distro !== null && !(await wslDistros()).includes(distro)) throw new Error(tr('Такой системы нет'))
}

const api: Api = {
  async load() {
    const { store, backup } = loadStore(storeFile())
    setLanguage(store.language)
    if (backup) {
      dialog.showErrorBox(tr('Файл с проектами повреждён'), tr('Prorab начал с пустого списка. Старый файл сохранён:\n{file}', { file: backup }))
    }
    return store
  },
  async save(store) {
    saveStore(storeFile(), store)
    setLanguage(store.language)
  },
  async pickFolder() {
    const result = await dialog.showOpenDialog(window!, { title: tr('Папка проекта'), properties: ['openDirectory'] })
    return result.filePaths[0] ?? null
  },
  async inspect(path) {
    return inspect(String(path))
  },
  async writeReadme(projectId, text) {
    const { path } = findOnDisk(projectId)
    const existing = (await readdir(path)).find((f) => /^readme\.(md|markdown)$/i.test(f))
    await writeFile(join(path, existing ?? 'README.md'), String(text))
  },
  async openFolder(projectId) {
    const error = await shell.openPath(findOnDisk(projectId).path)
    if (error) throw new Error(error)
  },
  async openUrl(url) {
    await openUrl(url)
  },
  async ping(url) {
    const safe = normalizeUrl(url)
    if (!safe) return { ok: false, text: tr('неверный адрес') }
    const started = Date.now()
    try {
      const response = await net.fetch(safe, { signal: AbortSignal.timeout(8000), credentials: 'omit', cache: 'no-store' })
      void response.body?.cancel()
      const ok = response.status < 500
      return { ok, text: ok ? tr('отвечает, {status}, {ms} мс', { status: response.status, ms: Date.now() - started }) : tr('ошибка сервера, {status}', { status: response.status }) }
    } catch (e) {
      // Обычное дело для локального https: сервер жив, но сертификат самоподписанный
      if (String(e).includes('ERR_CERT_')) return { ok: true, text: tr('отвечает, сертификат не доверенный') }
      return { ok: false, text: tr('не отвечает') }
    }
  },
  async containers(projectId) {
    return containers(findOnDisk(projectId).path)
  },
  async stopContainers(projectId) {
    await stopContainers(findOnDisk(projectId).path)
  },
  async runs() {
    return runner.list()
  },
  async start(projectId, command) {
    const project = findOnDisk(projectId)
    // Здесь ничего из проекта не выполняется, только на сервере
    if (command === STAGING) return deploy(project, null)
    if (!project.trusted) throw new Error(tr('Сначала разрешите запуск команд для этого проекта'))
    const found = await findCommand(project, command)
    if (!found) throw new Error(tr('Такой команды в проекте больше нет'))
    await freshPath()
    if (found.kind !== 'pipeline' || !command.startsWith('act ')) return runner.start(project.id, project.path, command)
    const { shell, clean } = await preparePipeline(actDir(), project.path, command)
    cleanups.add(clean)
    runner.start(project.id, project.path, command, shell, () => void clean().finally(() => cleanups.delete(clean)))
  },
  async needsAct(projectId, command) {
    const project = findOnDisk(projectId)
    return (await findCommand(project, command))?.kind === 'pipeline' && command.startsWith('act ') && !hasAct(actDir(), project.path)
  },
  async installAct(projectId) {
    await installAct(actDir(), findOnDisk(projectId).path)
  },
  async stop(projectId, command) {
    runner.stop(projectId, command)
    // Без этого остановится только сама команда, а контейнеры продолжат работать
    if (isCompose(command)) await stopContainers(findOnDisk(projectId).path)
  },
  async pickProgram() {
    const result = await dialog.showOpenDialog(window!, {
      title: tr('Программа'),
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: tr('Программы'), extensions: ['exe'] }] : [],
    })
    return result.filePaths[0] ?? null
  },
  async buildGraph(projectIds, ai) {
    return buildGraph(projectIds.map(findProject).filter((p) => p.path), ai === true ? ask : null)
  },
  async findProjects() {
    const result = await dialog.showOpenDialog(window!, { title: tr('Папка, где лежат проекты'), properties: ['openDirectory'] })
    return result.filePaths[0] ? findProjects(result.filePaths[0]) : []
  },
  async chats() {
    return chats.list()
  },
  async sendChat(projectId, prompt, mode, server) {
    const project = findOnDisk(projectId)
    // Claude Code выполняет настройки и хуки из папки проекта, поэтому нужно то же доверие, что и для команд
    if (!project.trusted) throw new Error(tr('Сначала разрешите запуск команд для этого проекта'))
    if (!['read', 'edit', 'full'].includes(mode) || !String(prompt).trim()) throw new Error(tr('Неверный формат данных'))
    if (!(await inspect(project.path)).exists) throw new Error(tr('папка не найдена'))
    if (server && !listServers().some((s) => s.alias === server.alias)) throw new Error(tr('Такого сервера нет в ~/.ssh/config'))
    await freshPath()
    void chats.send(project.id, project.path, String(prompt), mode, server && { alias: server.alias, full: server.full === true })
  },
  async answerChat(projectId, id, answer) {
    if (!['once', 'always', 'deny'].includes(answer)) throw new Error(tr('Неверный формат данных'))
    chats.answer(projectId, String(id), answer)
  },
  async checkAccess() {
    const checks: [string, () => Promise<unknown>][] = listAccounts(accountsFile()).map((a) => [a.id, async () => fetchLogin(credentials(accountsFile(), a.id))])
    const claude = secrets.get('claude')
    const token = secrets.get('asana')
    if (claude) checks.push(['claude', () => checkKey(claude)])
    if (token) checks.push(['asana', () => asana.check(token)])
    const bad: Record<string, string> = {}
    await Promise.all(checks.map(([name, check]) => check().catch((e) => { bad[name] = e instanceof Error ? e.message : String(e) })))
    return bad
  },
  async stopChat(projectId) {
    chats.stop(projectId)
  },
  async resetChat(projectId) {
    chats.reset(projectId)
  },
  async openTerminal(projectId) {
    await openTerminal(findOnDisk(projectId).path, chats.list().find((c) => c.projectId === projectId)?.session ?? null)
  },
  async services() {
    return { claude: secrets.get('claude') !== null, asana: secrets.get('asana') !== null }
  },
  async connectClaude(key) {
    const clean = String(key).trim()
    if (!/^[\w-]{20,300}$/.test(clean)) throw new Error(tr('Это не похоже на ключ Claude API'))
    await checkKey(clean)
    secrets.set('claude', clean)
  },
  async connectAsana(token) {
    const clean = String(token).trim()
    if (!/^[\w/:.-]{20,300}$/.test(clean)) throw new Error(tr('Это не похоже на токен'))
    await asana.check(clean)
    secrets.set('asana', clean)
  },
  async asanaProjects() {
    return asana.projects()
  },
  async asanaTasks(projectId, mine) {
    return asana.tasks(String(projectId), mine === true)
  },
  async asanaComment(taskId, text) {
    await asana.comment(String(taskId), String(text))
  },
  async draftComment(projectId, taskId, draft) {
    return draftComment(ask, findProject(projectId), await asana.notes(String(taskId)), String(draft))
  },
  async projectLogo(projectId) {
    const { path } = findProject(projectId)
    const file = path && (await findLogo(path))
    return file ? readLogo(file, shrink) : null
  },
  async pickLogo() {
    const { filePaths } = await dialog.showOpenDialog(window!, { properties: ['openFile'], filters: [{ name: tr('Картинки'), extensions: ['svg', 'png', 'jpg', 'jpeg'] }] })
    return filePaths[0] ? readLogo(filePaths[0], shrink) : null
  },
  async drawLogo(projectId, logo, wish, text) {
    return drawLogo(ask, findProject(projectId), logo === null ? null : String(logo), String(wish), text === true)
  },
  async findSites(alias) {
    if (/\.alwaysdata\.(net|com)$/i.test(listServers().find((s) => s.alias === alias)?.host ?? '')) {
      const sites = await hosting.sites(alias)
      if (!sites) throw new Error(tr('Чтобы увидеть сайты Alwaysdata, подключите его ключ API: «Подключения», раздел «Серверы»'))
      return sites.flatMap((s) => s.text.replace(/ \([^)]*\)$/, '').split(', ')).filter((a) => /^[\w.-]+\.[a-z]+(\/|$)/i.test(a)).map((a) => ({ name: a, url: `https://${a}` }))
    }
    return findSites(alias)
  },
  async setCron(alias, on) {
    await setCron(alias, on ? pingCommand(cloud.ping()) : null)
  },
  async pingTask() {
    return tr('Выполни команду и напиши мне, только если она завершилась ошибкой:\n\n{command}', { command: pingCommand(cloud.ping()) })
  },
  async hostingKeys() {
    return hosting.aliases()
  },
  async asanaComplete(taskId, done) {
    await asana.complete(String(taskId), done === true)
  },
  checkUpdate,
  async installUpdate() {
    quitting = true
    try {
      const installing = await installUpdate(stopAll, (progress) => {
        if (window && !window.isDestroyed()) window.webContents.send('updateProgress', progress)
      })
      // Открыли страницу релиза: приложение остаётся работать как обычно
      if (!installing) quitting = false
      return installing
    } catch (e) {
      quitting = false
      throw e
    }
  },
  async disconnectService(name) {
    secrets.set(String(name), null)
  },
  async translate(texts) {
    return translate(ask, texts.map(String))
  },
  async draftReadme(projectId) {
    return draftReadme(ask, findOnDisk(projectId))
  },
  async suggestTasks(projectId) {
    return suggestTasks(ask, findProject(projectId))
  },
  async suggestIdea(idea) {
    return suggestIdea(ask, idea, loadStore(storeFile()).store.projects.map((p) => p.name))
  },
  async tools() {
    return toolStatuses(loadStore(storeFile()).store.tools)
  },
  async startTool(id) {
    const path = await toolPath(id, loadStore(storeFile()).store.tools)
    if (!path) throw new Error(tr('Программа не найдена. Возможно, она не установлена или перемещена'))
    const error = await shell.openPath(path)
    if (error) throw new Error(error)
  },
  async accounts() {
    return listAccounts(accountsFile())
  },
  async addAccount(kind, host, token) {
    await addAccount(accountsFile(), kind, String(host), String(token))
  },
  async removeAccount(id) {
    removeAccount(accountsFile(), id)
  },
  async repos(accountId) {
    return fetchRepos(credentials(accountsFile(), accountId))
  },
  async clone(accountId, url) {
    const result = await dialog.showOpenDialog(window!, {
      title: tr('Куда клонировать'),
      defaultPath: startDir(),
      buttonLabel: tr('Клонировать сюда'),
      properties: ['openDirectory', 'createDirectory'],
    })
    const parent = result.filePaths[0]
    return parent ? cloneRepo(credentials(accountsFile(), accountId), String(url), parent) : null
  },
  async gitStates() {
    const states: Record<string, GitState> = {}
    const queue = loadStore(storeFile()).store.projects.filter((p) => p.path)
    const work = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const has = await access(join(p.path, '.git')).then(() => true, () => false)
        const state = has && (await gitState(p.path))
        if (state) states[p.id] = state
      }
    }
    await Promise.all(Array.from({ length: 4 }, work))
    return states
  },
  async createRepo(projectId, { name, accountId, isPrivate }) {
    const { name: title, description, features } = findProject(projectId)
    const account = accountId === null ? null : credentials(accountsFile(), accountId)
    const result = await dialog.showOpenDialog(window!, { title: tr('Где создать папку проекта'), defaultPath: startDir(), buttonLabel: tr('Создать здесь'), properties: ['openDirectory', 'createDirectory'] })
    if (!result.filePaths[0]) return null
    const readme = [`# ${title}`, description, features && `## ${tr('Основной функционал')}\n\n${features}`].filter(Boolean).join('\n\n')
    return createRepo(account, result.filePaths[0], String(name), isPrivate !== false, `${readme}\n`)
  },
  async install(projectId, dir) {
    const { repo, path } = findProject(projectId)
    if (path || !repo) throw new Error(tr('Неверный формат данных'))
    const account = listAccounts(accountsFile()).find((a) => repo.toLowerCase().startsWith(`${a.base}/`.toLowerCase()))
    return cloneRepo(account ? credentials(accountsFile(), account.id) : null, repo, String(dir))
  },
  async cloudAccount() {
    return cloud.account()
  },
  async cloudConnect(login) {
    return cloud.connect(login)
  },
  async cloudDisconnect() {
    cloud.disconnect()
  },
  async cloudPull() {
    const repos: Record<string, string> = {}
    const placed = loadStore(storeFile()).store.projects.filter((p) => p.path)
    const [state] = await Promise.all([cloud.pull(), ...placed.map(async (p) => { repos[p.id] = (await originOf(p.path)) ?? '' })])
    return { ...state, repos }
  },
  async cloudPush(data, remote, rev) {
    return cloud.push(data, remote, rev)
  },
  async checkRemote(projectId) {
    return checkRemote(findOnDisk(projectId).path)
  },
  gitSystems,
  async checkGit(distro) {
    await knownSystem(distro)
    const projects = loadStore(storeFile()).store.projects.filter((p) => p.path)
    const remotes = await Promise.all(projects.map(async (p) => (await inspect(p.path)).remote))
    return checkGit(distro, projects.filter((_p, i) => remotes[i]))
  },
  async setIdentity(distro, user, email) {
    await knownSystem(distro)
    await setIdentity(distro, String(user).trim(), String(email).trim())
  },
  async stagingPlan(projectId) {
    return planStaging(findOnDisk(projectId).path)
  },
  async stagingServer(alias, name) {
    return checkStagingServer(alias, String(name))
  },
  async installCompose(alias) {
    await installCompose(alias)
  },
  async deployStaging(projectId, env) {
    await deploy(findOnDisk(projectId), env === null ? null : String(env))
  },
  async removeStaging(projectId) {
    await removeStaging(findProject(projectId))
  },
  async servers() {
    return listServers()
  },
  async addServer(server) {
    addServer(server)
  },
  async inspectServer(alias) {
    return inspectServer(alias)
  },
  async serverLogs(alias, kind, name) {
    return serverLogs(alias, kind, name)
  },
  async restartItem(alias, kind, name) {
    await hosting.restart(alias, kind, name)
  },
  async hostingSites(alias) {
    return hosting.sites(alias)
  },
  async connectHosting(alias, key) {
    await hosting.connect(alias, key)
  },
  async disconnectHosting(alias) {
    hosting.disconnect(alias)
  },
  async checkServer(alias, acceptNew) {
    return checkServer(alias, acceptNew === true)
  },
  fingerprints,
  async keys() {
    return listKeys()
  },
  createKey,
  async copy(text) {
    clipboard.writeText(String(text))
  },
  async windowAction(action) {
    if (action === 'minimize') window?.minimize()
    else if (action === 'close') window?.close()
    else if (window?.isMaximized()) window.unmaximize()
    else window?.maximize()
  },
}

function createWindow() {
  window = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 760,
    minHeight: 520,
    show: false,
    // Шапку рисует сам интерфейс. На macOS остаётся системная.
    frame: process.platform === 'darwin',
    backgroundColor: '#23272b',
    title: 'Prorab',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true },
  })
  window.once('ready-to-show', () => window?.show())
  window.on('closed', () => (window = null))
  window.on('close', (event) => {
    if (quitting || process.platform === 'darwin' || !loadStore(storeFile()).store.view.tray) return
    event.preventDefault()
    void toTray()
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) window.loadURL(devUrl)
  else window.loadFile(join(__dirname, '../renderer/index.html'))
}

let tray: Tray | null = null
let quitting = false

function showWindow() {
  if (!window) return createWindow()
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

/** В первый раз предупреждаем, иначе покажется, что программа закрылась */
async function toTray() {
  const noted = join(app.getPath('userData'), 'tray-noted')
  if (!existsSync(noted)) {
    const { response } = await dialog.showMessageBox(window!, {
      type: 'info', title: 'Prorab', message: tr('Prorab продолжит работать в трее'),
      detail: tr('Запущенные проекты и Claude не остановятся. Открыть или закрыть Prorab можно через значок рядом с часами. Больше об этом не напомним, изменить поведение можно в настройках.'),
      buttons: [tr('Понятно'), tr('Закрыть совсем'), tr('Отмена')], defaultId: 0, cancelId: 2, noLink: true,
    })
    if (response === 2) return
    writeFileSync(noted, '')
    if (response === 1) return app.quit()
  }
  window?.hide()
}

function createTray() {
  tray = new Tray(icon)
  tray.setToolTip('Prorab')
  tray.on('click', showWindow)
  // Меню собираем при каждом открытии: язык могли сменить
  const menu = () => Menu.buildFromTemplate([{ label: tr('Открыть Prorab'), click: showWindow }, { type: 'separator' }, { label: tr('Закрыть Prorab'), click: () => app.quit() }])
  if (process.platform === 'linux') tray.setContextMenu(menu())
  else tray.on('right-click', () => tray?.popUpContextMenu(menu()))
}

app.on('second-instance', showWindow)
app.on('activate', () => window ?? createWindow())
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit())

/** Останавливает всё запущенное и убирает за пайплайнами */
async function stopAll() {
  runner.stopAll()
  chats.stopAll()
  const all = [...cleanups]
  cleanups.clear()
  await Promise.allSettled(all.map((clean) => clean()))
}

app.on('before-quit', (event) => {
  quitting = true
  const wait = cleanups.size > 0
  const done = stopAll()
  if (!wait) return
  event.preventDefault()
  void done.then(() => app.quit())
})

/** Программа, открытая из меню macOS или Linux, не видит PATH из настроек оболочки: Homebrew, nvm, ~/.local/bin */
async function loadPath() {
  if (process.platform === 'win32') return
  const { out } = await exec(process.env.SHELL || '/bin/sh', ['-ilc', 'echo "prorab:$PATH:prorab"'], { timeout: 5000 })
  const path = out.match(/prorab:(\/.*):prorab/)?.[1]
  if (path) process.env.PATH = path
}

app.whenReady().then(async () => {
  await loadPath()
  setLanguage(languageOf(app.getLocale()))
  for (const [name, handler] of Object.entries(api)) {
    ipcMain.handle(name, (_event, ...args) => (handler as (...a: unknown[]) => unknown)(...args))
  }
  // Без этого Windows не показывает уведомления. При разработке нельзя: Electron создаст в «Пуске» свой ярлык
  // с тем же идентификатором, и установленный Prorab получит чужой значок
  if (app.isPackaged) app.setAppUserModelId('io.github.ra3valik.prorab')
  createWindow()
  if (process.platform !== 'darwin') createTray()
})
