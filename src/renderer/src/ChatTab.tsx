import { useEffect, useRef, useState, type ReactNode } from 'react'
import { tr } from '../../shared/i18n'
import type { Chat, ChatMode, Project } from '../../shared/types'

/** Недописанный текст и режим живут, пока открыто приложение */
const drafts = new Map<string, string>()
let lastMode: ChatMode = 'edit'

/** Анализ проекта: только чтение, код видит сам Claude Code */
const PRESETS = [
  ['Разобрать проект', 'Разбери этот проект: что он делает, из каких частей состоит, как запускается, как части связаны. Коротко, со ссылками на файлы.'],
  ['Найти слабые места', 'Найди в проекте ошибки, дыры в безопасности и места, которые сломаются первыми. Отсортируй по важности и укажи файлы. Ничего не меняй.'],
] as const

export function ChatTab(props: {
  project: Project
  chat: Chat | undefined
  markdown(text: string): ReactNode
  onSend(prompt: string, mode: ChatMode): void
  onReset(): void
  onError(e: unknown): void
}) {
  const { project, chat, onError } = props
  const [text, setText] = useState(drafts.get(project.id) ?? '')
  const [mode, setMode] = useState(lastMode)
  const list = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const running = chat?.running ?? false

  useEffect(() => {
    if (follow.current && list.current) list.current.scrollTop = list.current.scrollHeight
  }, [chat?.items])

  const write = (value: string) => {
    drafts.set(project.id, value)
    setText(value)
  }
  const send = () => {
    if (running || !text.trim()) return
    follow.current = true
    props.onSend(text.trim(), mode)
  }
  // Поле очищаем, только когда сообщение ушло: пользователь мог отказаться в окне доверия
  const count = chat?.items.filter((i) => i.kind === 'user').length ?? 0
  const sent = useRef(count)
  useEffect(() => {
    if (count > sent.current) write('')
    sent.current = count
  }, [count])

  return (
    <div className="chat">
      <div
        className="messages"
        ref={list}
        tabIndex={0}
        role="log"
        aria-label={tr('Разговор с Claude')}
        onScroll={(e) => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
      >
        {!chat?.items.length && (
          <div className="tags">
            {PRESETS.map(([label, prompt]) => (
              <button key={label} onClick={() => { write(tr(prompt)); lastMode = 'read'; setMode('read') }}>{tr(label)}</button>
            ))}
          </div>
        )}
        {!chat?.items.length && <p className="dim">{tr('Напишите, что сделать в этом проекте. Claude Code работает прямо в его папке, с вашей подпиской и настройками.')}</p>}
        {chat?.items.map((item, i) =>
          item.kind === 'text' ? <article key={i}>{props.markdown(item.text)}</article> : <p key={i} className={item.kind}>{item.text}</p>,
        )}
        {running && <p className="tool" role="status">{tr('Claude работает…')}</p>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send() }}>
        <textarea
          rows={3}
          value={text}
          aria-label={tr('Запрос для Claude')}
          placeholder={tr('Например: найди, почему падает тест авторизации')}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            send()
          }}
        />
        <div className="controls">
          <select value={mode} aria-label={tr('Что можно Claude')} onChange={(e) => { lastMode = e.target.value as ChatMode; setMode(lastMode) }}>
            <option value="read">{tr('Только читать')}</option>
            <option value="edit">{tr('Менять файлы')}</option>
            <option value="full">{tr('Менять файлы и запускать команды')}</option>
          </select>
          <span className="space" />
          {!!chat?.items.length && !running && <button type="button" className="quiet" onClick={props.onReset}>{tr('Новый разговор')}</button>}
          <button
            type="button"
            className="quiet"
            disabled={running}
            title={tr('Обычный Claude Code в отдельном окне. Начатый здесь разговор продолжится там')}
            onClick={() => window.prorab.openTerminal(project.id).catch(onError)}
          >
            {tr('Открыть в терминале')}
          </button>
          {running ? (
            <button type="button" className="action" onClick={() => window.prorab.stopChat(project.id).catch(onError)}>{tr('Остановить')}</button>
          ) : (
            <button className="primary" disabled={!text.trim()}>{tr('Отправить')}</button>
          )}
        </div>
      </form>
    </div>
  )
}
