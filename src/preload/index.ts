import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge, Chat, Run } from '../shared/types'

const api: Bridge = {
  load: () => ipcRenderer.invoke('load'),
  save: (store) => ipcRenderer.invoke('save', store),
  pickFolder: () => ipcRenderer.invoke('pickFolder'),
  inspect: (path) => ipcRenderer.invoke('inspect', path),
  writeReadme: (projectId, text) => ipcRenderer.invoke('writeReadme', projectId, text),
  openFolder: (projectId) => ipcRenderer.invoke('openFolder', projectId),
  openUrl: (url) => ipcRenderer.invoke('openUrl', url),
  ping: (url) => ipcRenderer.invoke('ping', url),
  containers: (projectId) => ipcRenderer.invoke('containers', projectId),
  stopContainers: (projectId) => ipcRenderer.invoke('stopContainers', projectId),
  runs: () => ipcRenderer.invoke('runs'),
  start: (projectId, command) => ipcRenderer.invoke('start', projectId, command),
  needsAct: (projectId, command) => ipcRenderer.invoke('needsAct', projectId, command),
  installAct: (projectId) => ipcRenderer.invoke('installAct', projectId),
  stop: (projectId, command) => ipcRenderer.invoke('stop', projectId, command),
  pickProgram: () => ipcRenderer.invoke('pickProgram'),
  buildGraph: (projectIds, ai) => ipcRenderer.invoke('buildGraph', projectIds, ai),
  findProjects: () => ipcRenderer.invoke('findProjects'),
  chats: () => ipcRenderer.invoke('chats'),
  sendChat: (projectId, prompt, mode) => ipcRenderer.invoke('sendChat', projectId, prompt, mode),
  stopChat: (projectId) => ipcRenderer.invoke('stopChat', projectId),
  resetChat: (projectId) => ipcRenderer.invoke('resetChat', projectId),
  openTerminal: (projectId) => ipcRenderer.invoke('openTerminal', projectId),
  services: () => ipcRenderer.invoke('services'),
  connectClaude: (key) => ipcRenderer.invoke('connectClaude', key),
  disconnectService: (name) => ipcRenderer.invoke('disconnectService', name),
  translate: (texts) => ipcRenderer.invoke('translate', texts),
  draftReadme: (projectId) => ipcRenderer.invoke('draftReadme', projectId),
  suggestTasks: (projectId) => ipcRenderer.invoke('suggestTasks', projectId),
  suggestIdea: (idea) => ipcRenderer.invoke('suggestIdea', idea),
  tools: () => ipcRenderer.invoke('tools'),
  startTool: (id) => ipcRenderer.invoke('startTool', id),
  accounts: () => ipcRenderer.invoke('accounts'),
  addAccount: (kind, host, token) => ipcRenderer.invoke('addAccount', kind, host, token),
  removeAccount: (id) => ipcRenderer.invoke('removeAccount', id),
  repos: (accountId) => ipcRenderer.invoke('repos', accountId),
  clone: (accountId, url) => ipcRenderer.invoke('clone', accountId, url),
  gitStates: () => ipcRenderer.invoke('gitStates'),
  createRepo: (projectId, options) => ipcRenderer.invoke('createRepo', projectId, options),
  checkRemote: (projectId) => ipcRenderer.invoke('checkRemote', projectId),
  gitSystems: () => ipcRenderer.invoke('gitSystems'),
  checkGit: (distro) => ipcRenderer.invoke('checkGit', distro),
  setIdentity: (distro, user, email) => ipcRenderer.invoke('setIdentity', distro, user, email),
  servers: () => ipcRenderer.invoke('servers'),
  addServer: (server) => ipcRenderer.invoke('addServer', server),
  inspectServer: (alias) => ipcRenderer.invoke('inspectServer', alias),
  serverLogs: (alias, kind, name) => ipcRenderer.invoke('serverLogs', alias, kind, name),
  restartItem: (alias, kind, name) => ipcRenderer.invoke('restartItem', alias, kind, name),
  hostingSites: (alias) => ipcRenderer.invoke('hostingSites', alias),
  connectHosting: (alias, key) => ipcRenderer.invoke('connectHosting', alias, key),
  disconnectHosting: (alias) => ipcRenderer.invoke('disconnectHosting', alias),
  checkServer: (alias, acceptNew) => ipcRenderer.invoke('checkServer', alias, acceptNew),
  fingerprints: (alias) => ipcRenderer.invoke('fingerprints', alias),
  keys: () => ipcRenderer.invoke('keys'),
  createKey: (name) => ipcRenderer.invoke('createKey', name),
  copy: (text) => ipcRenderer.invoke('copy', text),
  windowAction: (action) => ipcRenderer.invoke('windowAction', action),
  onChat(callback) {
    const listener = (_event: unknown, chat: Chat) => callback(chat)
    ipcRenderer.on('chat', listener)
    return () => ipcRenderer.off('chat', listener)
  },
  onRun(callback) {
    const listener = (_event: unknown, run: Run) => callback(run)
    ipcRenderer.on('run', listener)
    return () => ipcRenderer.off('run', listener)
  },
}
contextBridge.exposeInMainWorld('prorab', api)
