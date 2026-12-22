import { contextBridge, ipcRenderer } from 'electron'
import type { Api } from '../shared/types'

const api: Api = {
  load: () => ipcRenderer.invoke('load'),
  save: (store) => ipcRenderer.invoke('save', store),
  pickFolder: () => ipcRenderer.invoke('pickFolder'),
  inspect: (path) => ipcRenderer.invoke('inspect', path),
  writeReadme: (projectId, text) => ipcRenderer.invoke('writeReadme', projectId, text),
  openFolder: (projectId) => ipcRenderer.invoke('openFolder', projectId),
  openUrl: (url) => ipcRenderer.invoke('openUrl', url),
}
contextBridge.exposeInMainWorld('prorab', api)
