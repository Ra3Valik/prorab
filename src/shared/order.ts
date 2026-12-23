import type { GraphEdge, Project, Store } from './types'

/** Закреплённые в этом списке проекты идут первыми. view это id папки или 'all' */
export function ordered(projects: Project[], pins: string[] = []): Project[] {
  return [...projects.filter((p) => pins.includes(p.id)), ...projects.filter((p) => !pins.includes(p.id))]
}

export function togglePin(store: Store, view: string, id: string): Store {
  const pins = store.pins[view] ?? []
  return { ...store, pins: { ...store.pins, [view]: pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id] } }
}

/** Ставит проект рядом с target. Рядом с закреплённым он закрепляется, рядом с обычным открепляется */
export function moveProject(store: Store, view: string, id: string, target: string, after: boolean): Store {
  const moved = store.projects.find((p) => p.id === id)
  if (!moved || id === target) return store
  const projects = store.projects.filter((p) => p !== moved)
  projects.splice(projects.findIndex((p) => p.id === target) + (after ? 1 : 0), 0, moved)
  const pinned = (p: string) => (store.pins[view] ?? []).includes(p)
  const next = { ...store, projects }
  return pinned(id) === pinned(target) ? next : togglePin(next, view, id)
}

/** Сначала те, от кого зависят остальные. Циклы не мешают */
export function byDependencies(ids: string[], edges: GraphEdge[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const visit = (id: string) => {
    if (seen.has(id) || !ids.includes(id)) return
    seen.add(id)
    for (const e of edges) if (e.from === id) visit(e.to)
    out.push(id)
  }
  ids.forEach(visit)
  return out
}
