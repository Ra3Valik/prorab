import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Store } from '../shared/types'

export const emptyStore = (): Store => ({
  version: 1,
  folders: [
    { id: 'work', name: 'Рабочие', color: '#1793D1' },
    { id: 'personal', name: 'Личные', color: '#8CC265' },
  ],
  projects: [],
})

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const hasStrings = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  isObject(v) && keys.every((k) => typeof v[k] === 'string')

export function assertStore(v: unknown): asserts v is Store {
  const ok =
    isObject(v) &&
    v.version === 1 &&
    Array.isArray(v.folders) &&
    v.folders.every((f) => hasStrings(f, ['id', 'name', 'color'])) &&
    Array.isArray(v.projects) &&
    v.projects.every(
      (p) =>
        hasStrings(p, ['id', 'name', 'description', 'path', 'localUrl', 'stagingUrl']) &&
        (p.folderId === null || typeof p.folderId === 'string') &&
        Array.isArray(p.tags) &&
        p.tags.every((t) => typeof t === 'string'),
    )
  if (!ok) throw new Error('Неверный формат данных')
}

/** Повреждённый файл не затирается: он переименовывается, а путь копии возвращается в `backup`. */
export function loadStore(file: string): { store: Store; backup?: string } {
  if (!existsSync(file)) return { store: emptyStore() }
  const raw = readFileSync(file, 'utf8')
  try {
    const store: unknown = JSON.parse(raw)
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
