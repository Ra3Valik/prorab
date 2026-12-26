import { useEffect, useRef, useState, type ReactNode } from 'react'
import { tr } from '../../shared/i18n'
import { Spinner, track } from './feedback'
import type { Chat, ChatMode, Project, Server, ServerAccess } from '../../shared/types'

/** Недописанный текст и режим живут, пока открыто приложение */
const drafts = new Map<string, string>()
let lastMode: ChatMode = 'edit'
/** Проекты, где последний запрос был только на чтение: там предложим исправить найденное */
const readOnly = new Set<string>()
/** Доступ к серверу помним отдельно для каждого проекта и не дольше, чем открыто приложение */
const accesses = new Map<string, ServerAccess>()

/** Готовит запрос из другой вкладки. Начатый текст не теряем */
export function prepare(projectId: string, prompt: string, mode: ChatMode, server?: ServerAccess) {
  if (server) accesses.set(projectId, server)
  const old = drafts.get(projectId)?.trim()
  drafts.set(projectId, old && !old.includes(prompt) ? `${old}\n\n${prompt}` : prompt)
  lastMode = mode
}

/** Анализ проекта: только чтение, код видит сам Claude Code */
const PRESETS = [
  ['Разобрать проект', 'Разбери этот проект: что он делает, из каких частей состоит, как запускается, как части связаны. Коротко, со ссылками на файлы.'],
  ['Найти слабые места', 'Найди в проекте ошибки, дыры в безопасности и места, которые сломаются первыми. Отсортируй по важности и укажи файлы. Ничего не меняй.'],
] as const

export function ChatTab(props: {
  project: Project
  chat: Chat | undefined
  markdown(text: string): ReactNode
  onSend(prompt: string, mode: ChatMode, server: ServerAccess | null): void
  onReset(): void
  onError(e: unknown): void
}) {
  const { project, chat, onError } = props
  const [text, setText] = useState(drafts.get(project.id) ?? '')
  const [mode, setMode] = useState(lastMode)
  const [servers, setServers] = useState<Server[]>([])
  const [server, setServer] = useState(accesses.get(project.id) ?? null)
  useEffect(() => void window.prorab.servers().then(setServers, onError), [])
  const allow = (value: ServerAccess | null) => {
    if (value) accesses.set(project.id, value)
    else accesses.delete(project.id)
    setServer(value)
  }
  const list = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const running = chat?.running ?? false
  const [stopping, setStopping] = useState(false)

  useEffect(() => {
    if (follow.current && list.current) list.current.scrollTop = list.current.scrollHeight
  }, [chat?.items, chat?.asks])

  const write = (value: string) => {
    drafts.set(project.id, value)
    setText(value)
  }
  const answer = (id: string, value: 'once' | 'always' | 'deny') => void window.prorab.answerChat(project.id, id, value).catch(onError)
  const send = () => {
    if (running || !text.trim()) return
    if (mode === 'read') readOnly.add(project.id)
    else readOnly.delete(project.id)
    follow.current = true
    props.onSend(text.trim(), mode, server)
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
        {chat?.asks.map((ask) => (
          <div key={ask.id} className="ask" role="alertdialog" aria-label={ask.title}>
            <b>{ask.title}</b>
            <pre tabIndex={0}>{ask.text}</pre>
            <div className="controls">
              <button className="primary" onClick={() => answer(ask.id, 'once')}>{tr('Разрешить')}</button>
              {ask.rule && <button className="action" title={tr('Правило запишется в настройки Claude Code этого проекта: {rule}', { rule: ask.rule })} onClick={() => answer(ask.id, 'always')}>{tr('Всегда в этом проекте')}</button>}
              <button className="quiet" onClick={() => answer(ask.id, 'deny')}>{tr('Запретить')}</button>
            </div>
            {ask.rule && <small>{tr('Всегда разрешать: {rule}', { rule: ask.rule })}</small>}
          </div>
        ))}
        {running && !chat?.asks.length && <p className="tool" role="status"><Spinner />{tr('Claude работает…')}</p>}
        {!running && chat?.items.at(-1)?.kind === 'text' && readOnly.has(project.id) && (
          <button className="action fixit" onClick={() => { lastMode = 'edit'; setMode('edit'); readOnly.delete(project.id); props.onSend(tr('Исправь то, что ты нашёл, начиная с самого важного. В конце коротко перечисли, что изменилось.'), 'edit', server) }}>{tr('Исправить найденное')}</button>
        )}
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
            <option value="edit">{tr('Менять файлы, о командах спрашивать')}</option>
            <option value="full">{tr('Менять файлы и запускать команды')}</option>
          </select>
          {servers.length > 0 && (
            <select value={server?.alias ?? ''} aria-label={tr('Сервер для Claude')} onChange={(e) => allow(e.target.value ? { alias: e.target.value, full: false } : null)}>
              <option value="">{tr('Без сервера')}</option>
              {servers.map((s) => <option key={s.alias} value={s.alias}>{tr('Сервер {name}', { name: s.alias })}</option>)}
            </select>
          )}
          {server && (
            <select value={server.full ? 'full' : 'read'} aria-label={tr('Что можно Claude на сервере')} onChange={(e) => allow({ ...server, full: e.target.value === 'full' })}>
              <option value="read">{tr('только смотреть')}</option>
              <option value="full">{tr('любые команды на сервере')}</option>
            </select>
          )}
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
            <button type="button" className="action" disabled={stopping} aria-busy={stopping} onClick={() => { setStopping(true); track(window.prorab.stopChat(project.id)).catch(onError).finally(() => setStopping(false)) }}>{tr('Остановить')}</button>
          ) : (
            <button className="primary" disabled={!text.trim()}>{tr('Отправить')}</button>
          )}
        </div>
      </form>
    </div>
  )
}
