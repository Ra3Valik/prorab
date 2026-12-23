import type { AsanaTask, Task } from './types'

/** Сегодня в формате ГГГГ-ММ-ДД по местному времени */
export const today = () => new Date().toLocaleDateString('sv')

export type Term = 'overdue' | 'today' | 'later' | 'none'
export const term = (task: Task, now = today()): Term =>
  !task.due ? 'none' : task.due < now ? 'overdue' : task.due === now ? 'today' : 'later'

/** Сначала открытые по сроку, без срока после них, готовые в конце */
export const sorted = (tasks: Task[]) =>
  [...tasks].sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? '9999').localeCompare(b.due ?? '9999'))

export const doneCount = (tasks: Task[]) => tasks.filter((t) => t.done).length

export const newTask = (title: string, due: string | null = null): Task => ({ id: crypto.randomUUID(), title: title.trim(), done: false, due })

/** Вносит открытые задачи из Asana. Чего среди них больше нет, то там сделали или убрали. Свои задачи не трогает. keep: сделанное здесь в Asana остаётся открытым */
export function mergeAsana(tasks: Task[], incoming: AsanaTask[], keep = false): Task[] {
  const open = new Map(incoming.map((t) => [t.id, t]))
  const known = new Set(tasks.map((t) => t.asana))
  return [
    ...tasks.map((t) => {
      const fresh = t.asana && open.get(t.asana)
      if (fresh) return { ...t, title: fresh.title, due: fresh.due, done: keep && t.done }
      return t.asana ? { ...t, done: true } : t
    }),
    ...incoming.filter((t) => !known.has(t.id)).map((t) => ({ ...newTask(t.title, t.due), asana: t.id })),
  ]
}
