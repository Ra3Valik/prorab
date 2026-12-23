import type { Task } from './types'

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
