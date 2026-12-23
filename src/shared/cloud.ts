import type { Folder, Group, Pins, Project, Store, View } from './types'

/** Путь, доверие и программы у каждого компьютера свои */
export type CloudProject = Omit<Project, 'path' | 'trusted' | 'needs'>
export type Cloud = { v: 1; folders: Folder[]; projects: CloudProject[]; pins: Pins; groups: Group[]; /** Нет у версий до 0.13 */ view?: View }

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Порядок ключей не важен: база его не хранит */
export function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]))
  if (isObject(a) && isObject(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k]))
  return a === b
}

const keyOf = (v: unknown) => (isObject(v) ? v.id : v)
const isKeyed = (list: unknown[]) => list.every((v) => typeof keyOf(v) === 'string')

/** Свой порядок, если его меняли, иначе порядок из облака. Новое встаёт после своего соседа */
function mergeOrder(base: unknown[], local: unknown[], remote: unknown[]): unknown[] {
  const kept = (list: unknown[]) => list.filter((k) => base.includes(k))
  const localMoved = !same(kept(local), base.filter((k) => local.includes(k)))
  const [main, other] = localMoved ? [local, remote] : [remote, local]
  const out = [...main]
  other.forEach((key, i) => {
    if (out.includes(key)) return
    const before = other.slice(0, i).findLast((k) => out.includes(k))
    out.splice(before === undefined ? 0 : out.indexOf(before) + 1, 0, key)
  })
  return out
}

/** Трёхстороннее слияние: base это то, что было при прошлой синхронизации. Спор решает prefer */
export function merge3(base: unknown, local: unknown, remote: unknown, prefer: 'local' | 'remote', name = ''): unknown {
  if (same(local, remote) || same(remote, base)) return local
  if (same(local, base)) return remote
  // Удалили на одном устройстве, изменили на другом: изменённое важнее
  if (local === undefined) return remote
  if (remote === undefined) return local
  if (Array.isArray(local) && Array.isArray(remote) && isKeyed(local) && isKeyed(remote)) {
    const old = Array.isArray(base) && isKeyed(base) ? base : []
    const pick = (list: unknown[], key: unknown) => list.find((v) => keyOf(v) === key)
    return mergeOrder(old.map(keyOf), local.map(keyOf), remote.map(keyOf))
      .map((key) => merge3(pick(old, key), pick(local, key), pick(remote, key), prefer))
      .filter((v) => v !== undefined)
  }
  // Схема связей имеет смысл только целиком
  if (isObject(local) && isObject(remote) && name !== 'graph') {
    const old = isObject(base) ? base : {}
    const keys = [...new Set([...Object.keys(remote), ...Object.keys(local)])]
    return Object.fromEntries(keys.map((k) => [k, merge3(old[k], local[k], remote[k], prefer, k)]).filter(([, v]) => v !== undefined))
  }
  return prefer === 'local' ? local : remote
}

export const toCloud = ({ folders, projects, pins, groups, view }: Store): Cloud => ({
  v: 1, folders, pins, groups, view,
  projects: projects.map(({ path: _path, trusted: _trusted, needs: _needs, ...rest }) => rest),
})

/** Один и тот же проект, добавленный на двух компьютерах, узнаём по репозиторию */
function adopt(store: Store, cloud: Cloud): Store {
  const mine = new Set(store.projects.map((p) => p.id))
  const theirs = new Set(cloud.projects.map((p) => p.id))
  const free = store.projects.filter((p) => p.repo && !theirs.has(p.id))
  const ids = new Map<string, string>()
  for (const p of cloud.projects.filter((c) => c.repo && !mine.has(c.id))) {
    const close = free.filter((f) => f.repo.toLowerCase() === p.repo.toLowerCase() && !ids.has(f.id))
    const twin = close.find((f) => f.name === p.name) ?? (close.length === 1 ? close[0] : undefined)
    if (twin) ids.set(twin.id, p.id)
  }
  if (!ids.size) return store
  const swap = (id: string) => ids.get(id) ?? id
  return {
    ...store,
    projects: store.projects.map((p) => ({ ...p, id: swap(p.id) })),
    pins: Object.fromEntries(Object.entries(store.pins).map(([k, list]) => [k, list.map(swap)])),
    groups: store.groups.map((g) => ({
      ...g, projectIds: g.projectIds.map(swap),
      graph: g.graph && { ...g.graph, nodes: g.graph.nodes.map((n) => ({ ...n, id: swap(n.id) })), edges: g.graph.edges.map((e) => ({ ...e, from: swap(e.from), to: swap(e.to) })) },
    })),
  }
}

/** Вносит изменения из облака. При первой синхронизации base нет, и спор решает облако */
export function applyCloud(before: Store, base: Cloud | null, remote: Cloud): Store {
  const store = adopt(before, remote)
  const merged = merge3(base ?? undefined, toCloud(store), remote, base ? 'local' : 'remote') as Cloud
  const projects = merged.projects.map((p): Project => {
    const own = store.projects.find((x) => x.id === p.id)
    // Новая команда из облака не должна запуститься без вопроса
    const trusted = !!own?.trusted && p.commands.every((c) => own.commands.includes(c))
    return { ...p, path: own?.path ?? '', trusted, needs: own?.needs ?? null }
  })
  const ids = new Set(projects.map((p) => p.id))
  const folders = new Set(merged.folders.map((f) => f.id))
  return {
    ...store,
    folders: merged.folders,
    projects: projects.map((p) => (p.folderId && !folders.has(p.folderId) ? { ...p, folderId: null } : p)),
    pins: merged.pins,
    view: { ...store.view, ...merged.view },
    groups: merged.groups.map((g) => ({ ...g, projectIds: g.projectIds.filter((id) => ids.has(id)) })),
  }
}
