import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Folder, Project } from '../../shared/types'
import { normalizeUrl } from '../../shared/url'

const TAGS = ['приложение', 'сайт', 'бот', 'api', 'библиотека']
const COLORS = [
  ['#1793D1', 'Синий'], ['#8CC265', 'Зелёный'], ['#E05561', 'Красный'], ['#D9A343', 'Жёлтый'],
  ['#C162DE', 'Пурпурный'], ['#42B3C2', 'Бирюзовый'],
] as const

function Modal(props: {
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

  const run = (action: () => Promise<void>) =>
    action().catch((e) => setError(`Не удалось сохранить: ${e instanceof Error ? e.message : e}`))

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
          <button className="primary">{props.submit}</button>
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
  onClose(): void
  onSave(project: Project): Promise<void>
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

  const urlField = (key: 'localUrl' | 'stagingUrl', label: string, placeholder: string) => (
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
    </label>
  )

  return (
    <Modal
      title={props.isNew ? 'Новый проект' : 'Изменить проект'}
      submit={props.isNew ? 'Добавить проект' : 'Сохранить'}
      remove={props.isNew ? undefined : { label: 'Убрать из Прораба', confirm: 'Точно убрать? Файлы останутся на диске', run: props.onRemove }}
      onClose={props.onClose}
      onSubmit={() =>
        props.onSave({
          ...p,
          name: p.name.trim(),
          description: p.description.trim(),
          tags: withNewTag(),
          localUrl: normalizeUrl(p.localUrl) ?? '',
          stagingUrl: normalizeUrl(p.stagingUrl) ?? '',
        })
      }
    >
      <label>Название<input value={p.name} required pattern=".*\S.*" autoFocus onChange={(e) => set({ name: e.target.value })} /></label>
      <label>Описание<input value={p.description} onChange={(e) => set({ description: e.target.value })} /></label>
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
      <div className="pair">
        {urlField('localUrl', 'Локальный адрес', 'localhost:3000')}
        {urlField('stagingUrl', 'Стейджинг', 'stage.example.com')}
      </div>
      <label>
        Папка в Прорабе
        <select value={p.folderId ?? ''} onChange={(e) => set({ folderId: e.target.value || null })}>
          <option value="">Без папки</option>
          {props.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      <div className="field" role="group" aria-label="Теги">
        Теги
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
