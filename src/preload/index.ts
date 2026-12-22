import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge, Run } from '../shared/types'

const api: Bridge = {
  load: () => ipcRenderer.invoke('load'),
  save: (store) => ipcRenderer.invoke('save', store),
  pickFolder: () => ipcRenderer.invoke('pickFolder'),
  inspect: (path) => ipcRenderer.invoke('inspect', path),
  writeReadme: (projectId, text) => ipcRenderer.invoke('writeReadme', projectId, text),
  openFolder: (projectId) => ipcRenderer.invoke('openFolder', projectId),
  openUrl: (url) => ipcRenderer.invoke('openUrl', url),
  ping: (url) => ipcRenderer.invoke('ping', url),
  runs: () => ipcRenderer.invoke('runs'),
  start: (projectId, command) => ipcRenderer.invoke('start', projectId, command),
  stop: (projectId, command) => ipcRenderer.invoke('stop', projectId, command),
  pickProgram: () => ipcRenderer.invoke('pickProgram'),
  tools: () => ipcRenderer.invoke('tools'),
  startTool: (id) => ipcRenderer.invoke('startTool', id),
  windowAction: (action) => ipcRenderer.invoke('windowAction', action),
  onRun(callback) {
    const listener = (_event: unknown, run: Run) => callback(run)
    ipcRenderer.on('run', listener)
    return () => ipcRenderer.off('run', listener)
  },
}
contextBridge.exposeInMainWorld('prorab', api)
