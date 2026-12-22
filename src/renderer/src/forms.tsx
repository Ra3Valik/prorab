import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Folder, Project, Tool } from '../../shared/types'
import { normalizeTelegram, normalizeUrl } from '../../shared/url'

const TAGS = ['приложение', 'сайт', 'бот', 'api', 'библиотека']
const COLORS = [
  ['#1793D1', 'Синий'], ['#8CC265', 'Зелёный'], ['#E05561', 'Красный'], ['#D9A343', 'Жёлтый'],
  ['#C162DE', 'Пурпурный'], ['#42B3C2', 'Бирюзовый'],
] as const

export const errorText = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '\w+': (Error: )?/, '')

export function Modal(props: {
  title: string
  submit: string
  remove?: { label: string; confirm: string; run(): Promise<void> }
  onClose(): void
  onSubmit(): Promise<void>
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => ref.current?.showModal(), [])

  const [busy, setBusy] = useState(false)
  const run = (action: () => Promise<void>) => {
    setBusy(true)
    setError('')
    return action().catch((e) => setError(errorText(e))).finally(() => setBusy(false))
  }

  return (
    <dialog ref={ref} className="tile" onClose={props.onClose} aria-label={props.title}>
      <h2>{props.title}</h2>
      <form onSubmit={(e) => { e.preventDefault(); void run(props.onSubmit) }}>
        {props.children}
        {error && <p className="bad" role="alert">{error}</p>}
        <div className="actions">
          {props.remove && (
            <button
              type="button"
              className="danger"
              onClick={() => (confirming ? void run(props.remove!.run) : setConfirming(true))}
            >
              {confirming ? props.remove.confirm : props.remove.label}
            </button>
          )}
          <button type="button" className="quiet" onClick={() => ref.current?.close()}>Отмена</button>
          <button className="primary" disabled={busy}>{props.submit}</button>
        </div>
      </form>
    </dialog>
  )
}

export function ProjectForm(props: {
  project: Project
  isNew: boolean
  folders: Folder[]
  knownTags: string[]
  tools: Tool[]
  summary: string
  onClose(): void
  onSave(project: Project, tools: Tool[]): Promise<void>
  onRemove(): Promise<void>
}) {
  const [p, setP] = useState(props.project)
  const [newTag, setNewTag] = useState('')
  const set = (patch: Partial<Project>) => setP((old) => ({ ...old, ...patch }))
  const tags = [...new Set([...TAGS, ...props.knownTags, ...p.tags])]

  const withNewTag = () => {
    const tag = newTag.trim().toLowerCase()
    return tag ? [...new Set([...p.tags, tag])] : p.tags
  }

  const [commands, setCommands] = useState(p.commands.join('\n'))

  const [custom, setCustom] = useState(props.tools)
  const needs = p.needs ?? []
  const toolChoices = [{ id: 'docker', name: 'Docker' }, { id: 'ospanel', name: 'OSPanel' }, ...custom]

  async function addProgram() {
    const path = await window.prorab.pickProgram()
    if (!path) return
    const known = custom.find((t) => t.path.toLowerCase() === path.toLowerCase())
    const tool = known ?? { id: crypto.randomUUID(), name: path.split(/[\\/]/).pop()!.replace(/\.exe$/i, ''), path }
    if (!known) setCustom([...custom, tool])
    set({ needs: [...new Set([...needs, tool.id])] })
  }

  const isBot = p.tags.includes('бот')

  const urlField = (key: 'localUrl' | 'stagingUrl', label: string, placeholder: string, hint: string) => (
    <label>
      {label}
      <input
        value={p[key]}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => {
          e.target.setCustomValidity(normalizeUrl(e.target.value) === null ? 'Нужен адрес вида localhost:3000 или example.com' : '')
          set({ [key]: e.target.value })
        }}
      />
      <small>{hint}</small>
    </label>
  )

  return (
    <Modal
      title={props.isNew ? 'Новый проект' : 'Изменить проект'}
      submit={props.isNew ? 'Добавить проект' : 'Сохранить'}
      remove={props.isNew ? undefined : { label: 'Убрать из Prorab', confirm: 'Точно убрать? Файлы останутся на диске', run: props.onRemove }}
      onClose={props.onClose}
      onSubmit={() =>
        props.onSave({
          ...p,
          name: p.name.trim(),
          description: p.description.trim(),
          tags: withNewTag(),
          localUrl: normalizeUrl(p.localUrl) ?? '',
          stagingUrl: normalizeUrl(p.stagingUrl) ?? '',
          telegram: normalizeTelegram(p.telegram) ?? '',
          commands: [...new Set(commands.split('\n').map((c) => c.trim()).filter(Boolean))],
          trusted: p.trusted && p.path === props.project.path,
        }, custom)
      }
    >
      <label>Название<input value={p.name} required pattern=".*\S.*" autoFocus onChange={(e) => set({ name: e.target.value })} /></label>
      <label>Описание<input value={p.description} onChange={(e) => set({ description: e.target.value })} /></label>
      {props.summary && props.summary !== p.description && (
        <button type="button" className="link from-readme" title={props.summary} onClick={() => set({ description: props.summary })}>
          Взять описание из README
        </button>
      )}
      <div className="field" role="group" aria-label="Теги">
        Что это за проект
        <div className="tags">
          {tags.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={p.tags.includes(t)}
              onClick={() => set({ tags: p.tags.includes(t) ? p.tags.filter((x) => x !== t) : [...p.tags, t] })}
            >
              {t}
            </button>
          ))}
          <input
            value={newTag}
            placeholder="свой тег"
            aria-label="Свой тег"
            onChange={(e) => setNewTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !newTag.trim()) return
              e.preventDefault()
              set({ tags: withNewTag() })
              setNewTag('')
            }}
          />
        </div>
      </div>
      <div className="field">
        Папка на диске
        <div className="path">
          <code>{p.path}</code>
          <button
            type="button"
            className="quiet"
            onClick={() => window.prorab.pickFolder().then((path) => path && set({ path }))}
          >
            Выбрать другую
          </button>
        </div>
      </div>
      {(isBot || p.telegram) && (
        <label>
          Telegram
          <input
            value={p.telegram}
            placeholder="@my_bot или t.me/my_bot/app"
            spellCheck={false}
            onChange={(e) => {
              e.target.setCustomValidity(
                normalizeTelegram(e.target.value) === null ? 'Нужно имя вида @my_bot или ссылка t.me/my_bot/app' : '',
              )
              set({ telegram: e.target.value })
            }}
          />
          <small>
            Обычный бот: @my_bot. Бот с Mini App: t.me/my_bot/app, где app это короткое имя приложения из BotFather. Если
            Telegram пишет, что приложение не найдено, его ещё нет в BotFather: создайте командой /newapp.
          </small>
        </label>
      )}
      {urlField(
        'localUrl',
        'Локальный адрес',
        'localhost:3000',
        isBot
          ? 'Где отвечает сервер бота на этом компьютере. Можно не заполнять: после запуска Prorab возьмёт адрес из лога. Если бот работает без сервера (polling), оставьте пустым.'
          : 'Где проект открывается на этом компьютере. Можно не заполнять: после запуска Prorab возьмёт адрес из лога.',
      )}
      {urlField(
        'stagingUrl',
        'Адрес на сервере',
        isBot ? 'bot.example.com' : 'stage.example.com',
        isBot
          ? 'Публичный адрес, куда Telegram шлёт обновления или где лежит Mini App. По нему видно, жив ли бот на сервере.'
          : 'Стейджинг или рабочий сайт: адрес, который открывается из интернета. По нему видно, жив ли проект.',
      )}
      <div className="field" role="group" aria-label="Что должно работать">
        Что должно работать до запуска
        <div className="tags">
          {toolChoices.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={needs.includes(t.id)}
              onClick={() => set({ needs: needs.includes(t.id) ? needs.filter((n) => n !== t.id) : [...needs, t.id] })}
            >
              {t.name}
            </button>
          ))}
          <button type="button" onClick={() => void addProgram()}>Другая программа…</button>
        </div>
        <small>На странице проекта будет видно, запущены ли они, и появится кнопка запуска.</small>
      </div>
      <label>
        Папка в Prorab
        <select value={p.folderId ?? ''} onChange={(e) => set({ folderId: e.target.value || null })}>
          <option value="">Без папки</option>
          {props.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      <label>
        Свои команды, по одной в строке
        <textarea rows={2} value={commands} spellCheck={false} placeholder="python -m app" onChange={(e) => setCommands(e.target.value)} />
        <small>Только если Prorab не нашёл нужную команду сам. Первая станет кнопкой «Запустить».</small>
      </label>
    </Modal>
  )
}

export function FolderForm(props: {
  folder: Folder
  isNew: boolean
  onClose(): void
  onSave(folder: Folder): Promise<void>
  onRemove(): Promise<void>
}) {
  const [f, setF] = useState(props.folder)
  return (
    <Modal
      title={props.isNew ? 'Новая папка' : 'Изменить папку'}
      submit={props.isNew ? 'Создать папку' : 'Сохранить'}
      remove={props.isNew ? undefined : { label: 'Удалить папку', confirm: 'Точно удалить? Проекты останутся', run: props.onRemove }}
      onClose={props.onClose}
      onSubmit={() => props.onSave({ ...f, name: f.name.trim() })}
    >
      <label>Название<input value={f.name} required pattern=".*\S.*" autoFocus onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <fieldset className="colors">
        <legend>Цвет</legend>
        {COLORS.map(([color, name]) => (
          <input
            key={color}
            type="radio"
            name="color"
            aria-label={name}
            title={name}
            checked={f.color === color}
            onChange={() => setF({ ...f, color })}
            style={{ '--c': color } as React.CSSProperties}
          />
        ))}
      </fieldset>
    </Modal>
  )
}

export function TrustDialog(props: { project: Project; command: string; onClose(): void; onAllow(): Promise<void> }) {
  return (
    <Modal title="Первый запуск" submit="Разрешить и запустить" onClose={props.onClose} onSubmit={props.onAllow}>
      <p>
        Prorab выполнит <code>{props.command}</code> в папке <code>{props.project.path}</code> с вашими правами. Разрешайте,
        только если доверяете коду. Для этого проекта вопрос больше не появится.
      </p>
    </Modal>
  )
}
