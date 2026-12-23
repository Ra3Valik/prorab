import type { AsanaTask, Task, View } from './types'

/** Сегодня в формате ГГГГ-ММ-ДД по местному времени */
export const today = () => new Date().toLocaleDateString('sv')

export type Term = 'overdue' | 'today' | 'later' | 'none'
export const term = (task: Task, now = today()): Term =>
  !task.due ? 'none' : task.due < now ? 'overdue' : task.due === now ? 'today' : 'later'

/** Открытые по сроку (без срока после них) или по имени. Сделанные всегда в конце, при порядке по дате последние сделанные первыми */
export const sorted = (tasks: Task[], by: View['tasks'] = 'date') =>
  [...tasks].sort((a, b) =>
    Number(a.done) - Number(b.done) ||
    (by === 'name' ? 0 : a.done ? (b.doneAt ?? '').localeCompare(a.doneAt ?? '') : (a.due ?? '9999').localeCompare(b.due ?? '9999')) ||
    a.title.localeCompare(b.title, 'ru', { numeric: true }))

export const mark = ({ doneAt: _, ...task }: Task, done: boolean): Task => ({ ...task, done, ...(done && { doneAt: new Date().toISOString() }) })

export const doneCount = (tasks: Task[]) => tasks.filter((t) => t.done).length

export const newTask = (title: string, due: string | null = null): Task => ({ id: crypto.randomUUID(), title: title.trim(), done: false, due })

/** Вносит открытые задачи из Asana. Чего среди них больше нет, то там сделали или убрали. Свои задачи не трогает. keep: сделанное здесь в Asana остаётся открытым. hidden: эти задачи пользователь убрал */
export function mergeAsana(tasks: Task[], incoming: AsanaTask[], keep = false, hidden: string[] = []): Task[] {
  const open = new Map(incoming.map((t) => [t.id, t]))
  const known = new Set(tasks.map((t) => t.asana))
  return [
    ...tasks.map((t) => {
      const fresh = t.asana && open.get(t.asana)
      if (fresh) return { ...(t.done && !keep ? mark(t, false) : t), title: fresh.title, due: fresh.due }
      return t.asana && !t.done ? mark(t, true) : t
    }),
    ...incoming.filter((t) => !known.has(t.id) && !hidden.includes(t.id)).map((t) => ({ ...newTask(t.title, t.due), asana: t.id })),
  ]
}
