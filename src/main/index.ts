import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Api, Project } from '../shared/types'
import { normalizeUrl } from '../shared/url'
import { inspect } from './inspect'
import { loadStore, saveStore } from './store'

if (!app.requestSingleInstanceLock()) app.quit()

let window: BrowserWindow | null = null
const storeFile = () => join(app.getPath('userData'), 'prorab.json')

function findProject(id: unknown): Project {
  const project = loadStore(storeFile()).store.projects.find((p) => p.id === id)
  if (!project) throw new Error('Проект не найден')
  return project
}

function openUrl(url: string) {
  const safe = normalizeUrl(url)
  if (safe) return shell.openExternal(safe)
  throw new Error('Такой адрес открыть нельзя')
}

const api: Api = {
  async load() {
    const { store, backup } = loadStore(storeFile())
    if (backup) {
      dialog.showErrorBox('Файл с проектами повреждён', `Прораб начал с пустого списка. Старый файл сохранён:\n${backup}`)
    }
    return store
  },
  async save(store) {
    saveStore(storeFile(), store)
  },
  async pickFolder() {
    const result = await dialog.showOpenDialog(window!, { title: 'Папка проекта', properties: ['openDirectory'] })
    return result.filePaths[0] ?? null
  },
  async inspect(path) {
    return inspect(String(path))
  },
  async writeReadme(projectId, text) {
    const { path } = findProject(projectId)
    const existing = (await readdir(path)).find((f) => /^readme\.(md|markdown)$/i.test(f))
    await writeFile(join(path, existing ?? 'README.md'), String(text))
  },
  async openFolder(projectId) {
    const error = await shell.openPath(findProject(projectId).path)
    if (error) throw new Error(error)
  },
  async openUrl(url) {
    await openUrl(url)
  },
}

function createWindow() {
  window = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 760,
    minHeight: 520,
    show: false,
    autoHideMenuBar: true,
    title: 'Прораб',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true },
  })
  window.once('ready-to-show', () => window?.show())
  window.on('closed', () => (window = null))
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) window.loadURL(devUrl)
  else window.loadFile(join(__dirname, '../renderer/index.html'))
}

app.on('second-instance', () => {
  if (window?.isMinimized()) window.restore()
  window?.focus()
})
app.on('activate', () => window ?? createWindow())
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit())

app.whenReady().then(() => {
  for (const [name, handler] of Object.entries(api)) {
    ipcMain.handle(name, (_event, ...args) => (handler as (...a: unknown[]) => unknown)(...args))
  }
  createWindow()
})
