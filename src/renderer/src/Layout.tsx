import { useRef } from 'react'
import { tr } from '../../shared/i18n'
import type { View } from '../../shared/types'

/** Перегородка между соседними частями. Пока её тянут, меняется только CSS, в профиль размер попадает в конце */
export function Splitter({ axis, name, min, label, onDone }: { axis: 'x' | 'y'; name: `--${string}`; min: number; label: string; onDone(size: number): void }) {
  const ref = useRef<HTMLDivElement>(null)
  const area = () => ref.current!.parentElement!
  const show = (size: number) => area().style.setProperty(name, `${size}px`)
  const limit = (size: number) => Math.round(Math.max(min, Math.min(size, (axis === 'x' ? area().clientWidth : area().clientHeight) * 0.8)))
  const measure = () => {
    const before = ref.current!.previousElementSibling!.getBoundingClientRect()
    return axis === 'x' ? before.width : before.height
  }
  const size = useRef(0)
  return (
    <div
      ref={ref}
      className={`splitter ${axis}`}
      role="separator"
      tabIndex={0}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      title={tr('Потяните, чтобы изменить размер. Двойной щелчок вернёт прежний')}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        const start = measure() - (axis === 'x' ? e.clientX : e.clientY)
        const el = e.currentTarget
        size.current = 0
        el.onpointermove = (m) => show((size.current = limit(start + (axis === 'x' ? m.clientX : m.clientY))))
        el.onlostpointercapture = () => {
          el.onpointermove = el.onlostpointercapture = null
          if (size.current) onDone(size.current)
        }
      }}
      onDoubleClick={() => { area().style.removeProperty(name); onDone(0) }}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -20, ArrowUp: -20, ArrowRight: 20, ArrowDown: 20 }[e.key]
        if (!step) return
        e.preventDefault()
        e.stopPropagation()
        const next = limit(measure() + step)
        show(next)
        onDone(next)
      }}
    />
  )
}

/** Разворачивает часть окна на всё место и обратно */
export function FullButton({ part, view, onView }: { part: 'card' | 'work'; view: View; onView(patch: Partial<View>): void }) {
  const on = view.full === part
  const label = on ? tr('Вернуть размер') : tr('Развернуть')
  return (
    <button className="quiet full" aria-label={label} title={`${label}${on ? ' (Esc)' : ''}`} aria-pressed={on} onClick={() => onView({ full: on ? '' : part })}>
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d={on ? 'M6 2v4H2M10 14v-4h4M6 6 1.5 1.5M10 10l4.5 4.5' : 'M10 2h4v4M6 14H2v-4M14 2 9.5 6.5M2 14l4.5-4.5'} />
      </svg>
    </button>
  )
}

const SIDES = { full: 'compact', compact: 'hidden', hidden: 'full' } as const

/** Список проектов: целиком, только значки или скрыт */
export function SideButton({ view, onView }: { view: View; onView(patch: Partial<View>): void }) {
  const label = { full: tr('Оставить от списка только значки'), compact: tr('Скрыть список'), hidden: tr('Показать список') }[view.side]
  return (
    <button className="quiet side" aria-label={label} title={`${label} (Ctrl+B)`} onClick={() => onView({ side: SIDES[view.side], full: '' })}>
      <svg viewBox="0 0 18 14" width="18" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M1 1h16v12H1z" />
        {view.side !== 'hidden' && <path d={view.side === 'full' ? 'M7 1v12M3 4h2M3 7h2M3 10h2' : 'M4.5 1v12'} />}
      </svg>
    </button>
  )
}

/** Две буквы вместо значка: «bike-rental-api» превращается в «BR» */
export const initials = (name: string) => {
  const words = name.split(/[\s_.-]+/).filter(Boolean)
  return ((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? words[0]?.[1] ?? '')).toUpperCase()
}
