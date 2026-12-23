import { getLanguage, tr } from '../shared/i18n.ts'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DEFAULT_VIEW, type Store } from '../shared/types.ts'

export const emptyStore = (): Store => ({
  version: 1,
  language: getLanguage(),
  projectsDir: '',
  folders: [
    { id: 'work', name: tr('Рабочие'), color: '#1793D1' },
    { id: 'personal', name: tr('Личные'), color: '#8CC265' },
  ],
  projects: [],
  tools: [],
  pins: {},
  groups: [],
  view: DEFAULT_VIEW,
})

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const hasStrings = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  isObject(v) && keys.every((k) => typeof v[k] === 'string')

export function assertStore(v: unknown): asserts v is Store {
  const ok =
    isObject(v) &&
    v.version === 1 &&
    (v.language === 'ru' || v.language === 'en') &&
    typeof v.projectsDir === 'string' &&
    Array.isArray(v.folders) &&
    v.folders.every((f) => hasStrings(f, ['id', 'name', 'color'])) &&
    Array.isArray(v.groups) &&
    v.groups.every(
      (g) =>
        hasStrings(g, ['id', 'name']) &&
        Array.isArray(g.projectIds) &&
        g.projectIds.every((id) => typeof id === 'string') &&
        (g.graph === null ||
          (isObject(g.graph) &&
            Array.isArray(g.graph.nodes) &&
            g.graph.nodes.every((n) => hasStrings(n, ['id', 'name', 'note'])) &&
            Array.isArray(g.graph.edges) &&
            g.graph.edges.every((e) => hasStrings(e, ['from', 'to', 'label', 'source'])))),
    ) &&
    hasStrings(v.view, ['start', 'side', 'full', 'awake', 'tasks']) &&
    ['list', 'top', 'commands'].every((k) => Number.isFinite((v.view as Record<string, unknown>)[k])) &&
    isObject(v.pins) &&
    Object.values(v.pins).every((ids) => Array.isArray(ids) && ids.every((id) => typeof id === 'string')) &&
    Array.isArray(v.tools) &&
    v.tools.every((t) => hasStrings(t, ['id', 'name', 'path'])) &&
    Array.isArray(v.projects) &&
    v.projects.every(
      (p) =>
        hasStrings(p, ['id', 'name', 'description', 'path', 'localUrl', 'stagingUrl', 'telegram', 'features', 'repo']) &&
        typeof p.placed === 'boolean' &&
        (p.asana === null || hasStrings(p.asana, ['id', 'name'])) &&
        (p.staging === null || hasStrings(p.staging, ['server', 'name', 'service'])) &&
        Array.isArray(p.tasks) &&
        p.tasks.every((t) => hasStrings(t, ['id', 'title']) && typeof t.done === 'boolean' && (t.due === null || typeof t.due === 'string')) &&
        typeof p.trusted === 'boolean' &&
        (p.needs === null || (Array.isArray(p.needs) && p.needs.every((n) => typeof n === 'string'))) &&
        Array.isArray(p.commands) &&
        p.commands.every((c) => typeof c === 'string') &&
        (p.folderId === null || typeof p.folderId === 'string') &&
        Array.isArray(p.tags) &&
        p.tags.every((t) => typeof t === 'string'),
    )
  if (!ok) throw new Error(tr('Неверный формат данных'))
}

/** Повреждённый файл не затирается: он переименовывается, а путь копии возвращается в `backup`. */
export function loadStore(file: string): { store: Store; backup?: string } {
  if (!existsSync(file)) return { store: emptyStore() }
  const raw = readFileSync(file, 'utf8')
  try {
    const store = JSON.parse(raw)
    // Поля, которых не было в прошлых версиях
    store.tools ??= []
    store.language ??= 'ru'
    store.projectsDir ??= ''
    store.projects = store.projects.map((p: { path: string }) => ({ telegram: '', commands: [], trusted: false, needs: null, tasks: [], features: '', repo: '', placed: p.path !== '', staging: null, asana: null, ...p }))
    // До появления ручного порядка список шёл по алфавиту
    if (!store.pins) store.projects.sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'ru'))
    store.pins ??= {}
    store.groups ??= []
    store.view = { ...DEFAULT_VIEW, ...store.view }
    assertStore(store)
    return { store }
  } catch {
    const backup = `${file}.broken-${Date.now()}`
    renameSync(file, backup)
    return { store: emptyStore(), backup }
  }
}

export function saveStore(file: string, store: unknown): void {
  assertStore(store)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(store, null, 2))
  renameSync(`${file}.tmp`, file)
}
