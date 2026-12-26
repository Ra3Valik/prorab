import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { tr } from '../../shared/i18n'

/** Отклик на действия: всплывающие сообщения, полоска занятости и крутилка на кнопках */

type Tone = 'good' | 'bad' | 'info'
type Toast = { id: number; text: string; tone: Tone }

let toasts: Toast[] = []
let pending = 0
let seq = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

const dismiss = (id: number) => {
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

/** Сообщение в углу окна. Ошибки висят, пока их не закроют, остальное уходит само */
export function toast(text: string, tone: Tone = 'good') {
  const id = ++seq
  // Повтор того же текста не плодит копии, а поднимает сообщение наверх
  toasts = [...toasts.filter((t) => t.text !== text), { id, text, tone }].slice(-4)
  emit()
  if (tone !== 'bad') setTimeout(() => dismiss(id), tone === 'info' ? 5000 : 3500)
}

/** Пока дело идёт, под строкой меню бежит полоска */
export async function track<T>(work: Promise<T>): Promise<T> {
  pending++
  emit()
  try {
    return await work
  } finally {
    pending--
    emit()
  }
}

/** Состояние «занято» для кнопки: run ставит флаг на время дела и показывает его полоской */
export function useBusy() {
  const [busy, setBusy] = useState(false)
  const run = <T,>(work: Promise<T>) => {
    setBusy(true)
    return track(work).finally(() => setBusy(false))
  }
  return [busy, run] as const
}

export const Spinner = () => <span className="spinner" aria-hidden="true" />

export function Activity() {
  const count = useSyncExternalStore(subscribe, () => pending)
  const [shown, setShown] = useState(false)
  // Быстрые дела не мигают полоской
  useEffect(() => {
    if (!count) return void setShown(false)
    const timer = setTimeout(() => setShown(true), 150)
    return () => clearTimeout(timer)
  }, [count > 0])
  return <div className={shown ? 'activity on' : 'activity'} aria-hidden="true" />
}

export function Toasts() {
  const list = useSyncExternalStore(subscribe, () => toasts)
  const ref = useRef<HTMLDivElement>(null)
  // Окна-диалоги лежат в верхнем слое, поэтому сообщения поднимаем туда же и каждый раз выше них
  useLayoutEffect(() => {
    const el = ref.current!
    if (el.matches(':popover-open')) el.hidePopover()
    if (list.length) el.showPopover()
  }, [list])
  return (
    <div ref={ref} className="toasts" popover="manual" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`} role={t.tone === 'bad' ? 'alert' : 'status'}>
          <span>{t.text}</span>
          <button className="quiet" aria-label={tr('Закрыть')} title={tr('Закрыть')} onClick={() => dismiss(t.id)}>×</button>
        </div>
      ))}
    </div>
  )
}
