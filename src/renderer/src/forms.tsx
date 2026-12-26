import { version } from '../../../package.json'
import { isBotProject, isForeign, tr, type Language } from '../../shared/i18n'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { RepoPicker, repoLink } from './Repos'
import type { Folder, Project, Store, Tool, View } from '../../shared/types'
import { normalizeTelegram, normalizeUrl } from '../../shared/url'
import { toast, track } from './feedback'

const TAGS = ['приложение', 'сайт', 'бот', 'библиотека'] as const
const COLORS = [
  ['#1793D1', 'Синий'], ['#8CC265', 'Зелёный'], ['#E05561', 'Красный'], ['#D9A343', 'Жёлтый'],
  ['#C162DE', 'Пурпурный'], ['#42B3C2', 'Бирюзовый'],
] as const

export const errorText = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '\w+': (Error: )?/, '')

export function Modal(props: {
  title: string
  submit: string
  /** false, пока отправлять нечего */
  ready?: boolean
  /** Текст на кнопке, пока идёт дело, например «Сохраняю…» */
  submitting?: string
  /** Сообщение после успеха */
  done?: string
  remove?: { label: string; confirm: string; done?: string; run(): Promise<void> }
  onClose(): void
  onSubmit(): Promise<void>
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => ref.current?.showModal(), [])

  const [busy, setBusy] = useState<'submit' | 'remove' | null>(null)
  const run = (kind: 'submit' | 'remove', action: () => Promise<void>, done?: string) => {
    setBusy(kind)
    setError('')
    return track(action())
      .then(() => done && toast(done), (e) => setError(errorText(e)))
      .finally(() => setBusy(null))
  }

  return (
    <dialog ref={ref} className="tile" onClose={props.onClose} aria-label={props.title}>
      <h2>{props.title}</h2>
      <form onSubmit={(e) => { e.preventDefault(); if (!busy) void run('submit', props.onSubmit, props.done) }}>
        {props.children}
        {error && <p className="bad" role="alert">{error}</p>}
        <div className="actions">
          {props.remove && (
            <button
              type="button"
              className="danger"
              disabled={!!busy}
              aria-busy={busy === 'remove'}
              onClick={() => (confirming ? void run('remove', props.remove!.run, props.remove!.done) : setConfirming(true))}
            >
              {confirming ? props.remove.confirm : props.remove.label}
            </button>
          )}
          <button type="button" className="quiet" onClick={() => ref.current?.close()}>{tr('Отмена')}</button>
          <button className="primary" disabled={!!busy || props.ready === false} aria-busy={busy === 'submit'}>{busy === 'submit' ? (props.submitting ?? props.submit) : props.submit}</button>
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
  /** build: сразу создать репозиторий */
  onSave(project: Project, tools: Tool[], build: boolean): Promise<void>
  /** Репозитории, которые уже есть у других проектов */
  taken: string[]
  onConnect(): void
  onRemove(): Promise<void>
}) {
  const [p, setP] = useState(props.project)
  const [newTag, setNewTag] = useState('')
  const [git, setGit] = useState<'none' | 'new' | 'mine'>(props.project.repo ? 'mine' : 'none')
  const set = (patch: Partial<Project>) => setP((old) => ({ ...old, ...patch }))
  const tags = [...new Set([...TAGS.map((t) => tr(t)), 'api', ...props.knownTags, ...p.tags])]

  const withNewTag = () => {
    const tag = newTag.trim().toLowerCase()
    return tag ? [...new Set([...p.tags, tag])] : p.tags
  }

  const [commands, setCommands] = useState(p.commands.join('\n'))

  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState('')
  const ask = (question: Promise<Partial<Project>>) => {
    setAsking(true)
    setProblem('')
    track(question).then(set, (e) => setProblem(errorText(e))).finally(() => setAsking(false))
  }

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

  const isBot = isBotProject(p.tags)

  const urlField = (key: 'localUrl' | 'stagingUrl', label: string, placeholder: string, hint: string) => (
    <label>
      {label}
      <input
        value={p[key]}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => {
          e.target.setCustomValidity(normalizeUrl(e.target.value) === null ? tr('Нужен адрес вида localhost:3000 или example.com') : '')
          set({ [key]: e.target.value })
        }}
      />
      <small>{hint}</small>
    </label>
  )

  return (
    <Modal
      title={p.placed ? (props.isNew ? tr('Новый проект') : tr('Изменить проект')) : props.isNew ? tr('Новая идея') : tr('Изменить идею')}
      submit={!props.isNew ? tr('Сохранить') : p.placed ? tr('Добавить проект') : tr('Записать идею')}
      submitting={tr('Сохраняю…')}
      done={!props.isNew ? tr('Сохранено') : p.placed ? tr('Проект добавлен') : tr('Идея записана')}
      remove={props.isNew ? undefined : { label: tr('Убрать из Prorab'), confirm: tr('Точно убрать? Файлы останутся на диске'), done: tr('Проект {name} убран из Prorab', { name: props.project.name }), run: props.onRemove }}
      onClose={props.onClose}
      onSubmit={() =>
        props.onSave({
          ...p,
          name: p.name.trim(),
          description: p.description.trim(),
          features: p.features.trim(),
          tags: withNewTag(),
          localUrl: normalizeUrl(p.localUrl) ?? '',
          stagingUrl: normalizeUrl(p.stagingUrl) ?? '',
          telegram: normalizeTelegram(p.telegram) ?? '',
          commands: [...new Set(commands.split('\n').map((c) => c.trim()).filter(Boolean))],
          trusted: p.trusted && p.path === props.project.path,
          ...(!p.placed && git !== 'mine' && { repo: '' }),
        }, custom, !p.placed && git === 'new')
      }
    >
      <label>{tr('Название')}<input value={p.name} required pattern=".*\S.*" autoFocus onChange={(e) => set({ name: e.target.value })} /></label>
      <label>{tr('Описание')}<input value={p.description} onChange={(e) => set({ description: e.target.value })} /></label>
      {(!p.placed || p.features) && (
        <label>
          {tr('Основной функционал')}
          <textarea rows={6} value={p.features} placeholder={tr('- Вход через Telegram\n- Оплата картой')} onChange={(e) => set({ features: e.target.value })} />
          <small>{tr('Можно в Markdown.')}</small>
        </label>
      )}
      {!p.placed && (
        <div className="field">
          <label>
            Git
            <select value={git} onChange={(e) => setGit(e.target.value as typeof git)}>
              <option value="none">{tr('Пока без репозитория')}</option>
              <option value="new">{tr('Создать новый репозиторий')}</option>
              <option value="mine">{tr('Взять мой репозиторий из GitHub или GitLab')}</option>
            </select>
          </label>
          {git === 'new' && <small>{tr('После сохранения Prorab спросит имя и место. Идея сразу станет проектом с папкой.')}</small>}
          {git === 'mine' && <RepoPicker value={p.repo} taken={props.taken} onConnect={props.onConnect} onPick={(r) => set({ repo: repoLink(r), name: p.name || r.name.split('/').pop()!, description: p.description || r.description })} />}
        </div>
      )}
      <div className="assist">
        {!p.placed && (
          <button type="button" className="link" disabled={asking} aria-busy={asking} onClick={() => ask(window.prorab.suggestIdea({ name: p.name, description: p.description, features: p.features }))}>
            {asking ? tr('Claude думает…') : p.name || p.description ? tr('Развить идею с Claude') : tr('Придумать идею с Claude')}
          </button>
        )}
        {p.placed && isForeign(p.description) && (
          <button type="button" className="link" disabled={asking} aria-busy={asking} onClick={() => ask(window.prorab.translate([p.description]).then(([description]) => ({ description })))}>
            {asking ? tr('Перевожу…') : tr('Перевести описание')}
          </button>
        )}
        {problem && <span className="bad">{problem}</span>}
      </div>
      {props.summary && props.summary !== p.description && (
        <button type="button" className="link from-readme" title={props.summary} onClick={() => set({ description: props.summary })}>
          {tr('Взять описание из README')}
        </button>
      )}
      <div className="field" role="group" aria-label={tr('Теги')}>
        {tr('Что это за проект')}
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
            placeholder={tr('свой тег')}
            aria-label={tr('Свой тег')}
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
      {p.path && <div className="field">
        {tr('Папка на диске')}
        <div className="path">
          <code>{p.path}</code>
          <button
            type="button"
            className="quiet"
            onClick={() => window.prorab.pickFolder().then((path) => path && set({ path }))}
          >
            {tr('Выбрать другую')}
          </button>
        </div>
      </div>}
      {(isBot || p.telegram) && (
        <label>
          Telegram
          <input
            value={p.telegram}
            placeholder={tr('@my_bot или t.me/my_bot/app')}
            spellCheck={false}
            onChange={(e) => {
              e.target.setCustomValidity(
                normalizeTelegram(e.target.value) === null ? tr('Нужно имя вида @my_bot или ссылка t.me/my_bot/app') : '',
              )
              set({ telegram: e.target.value })
            }}
          />
          <small>
            {tr('Обычный бот: @my_bot. Бот с Mini App: t.me/my_bot/app, где app это короткое имя приложения. Его показывает BotFather по команде /myapps.')}
          </small>
        </label>
      )}
      {p.path && urlField(
        'localUrl',
        tr('Локальный адрес'),
        'localhost:3000',
        isBot
          ? tr('Где отвечает сервер бота на этом компьютере. Можно не заполнять: после запуска Prorab возьмёт адрес из лога. Если бот работает без сервера (polling), оставьте пустым.')
          : tr('Где проект открывается на этом компьютере. Можно не заполнять: после запуска Prorab возьмёт адрес из лога.'),
      )}
      {urlField(
        'stagingUrl',
        tr('Адрес на сервере'),
        isBot ? 'bot.example.com' : 'stage.example.com',
        isBot
          ? tr('Публичный адрес, куда Telegram шлёт обновления или где лежит Mini App. По нему видно, жив ли бот на сервере.')
          : tr('Стейджинг или рабочий сайт: адрес, который открывается из интернета. По нему видно, жив ли проект.'),
      )}
      {p.path && <div className="field" role="group" aria-label={tr('Что должно работать')}>
        {tr('Что должно работать до запуска')}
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
          <button type="button" onClick={() => void addProgram()}>{tr('Другая программа…')}</button>
        </div>
        <small>{tr('На странице проекта будет видно, запущены ли они, и появится кнопка запуска.')}</small>
      </div>}
      <label>
        {tr('Папка в Prorab')}
        <select value={p.folderId ?? ''} onChange={(e) => set({ folderId: e.target.value || null })}>
          <option value="">{tr('Без папки')}</option>
          {props.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      {p.path && <label>
        {tr('Свои команды, по одной в строке')}
        <textarea rows={2} value={commands} spellCheck={false} placeholder="python -m app" onChange={(e) => setCommands(e.target.value)} />
        <small>{tr('Только если Prorab не нашёл нужную команду сам. Первая станет кнопкой «Запустить».')}</small>
      </label>}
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
      title={props.isNew ? tr('Новая папка') : tr('Изменить папку')}
      submit={props.isNew ? tr('Создать папку') : tr('Сохранить')}
      done={props.isNew ? tr('Папка создана') : tr('Сохранено')}
      remove={props.isNew ? undefined : { label: tr('Удалить папку'), confirm: tr('Точно удалить? Проекты останутся'), done: tr('Папка удалена'), run: props.onRemove }}
      onClose={props.onClose}
      onSubmit={() => props.onSave({ ...f, name: f.name.trim() })}
    >
      <label>{tr('Название')}<input value={f.name} required pattern=".*\S.*" autoFocus onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <fieldset className="colors">
        <legend>{tr('Цвет')}</legend>
        {COLORS.map(([color, name]) => (
          <input
            key={color}
            type="radio"
            name="color"
            aria-label={tr(name)}
            title={tr(name)}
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
    <Modal title={tr('Первый запуск')} submit={tr('Разрешить и запустить')} onClose={props.onClose} onSubmit={props.onAllow}>
      <p>
        {tr('Prorab выполнит {command} в папке {path} с вашими правами. Разрешайте, только если доверяете коду. Для этого проекта вопрос больше не появится.', {
          command: props.command,
          path: props.project.path,
        })}
      </p>
    </Modal>
  )
}

export function SettingsForm({ store, update, ...props }: { store: Store; /** Версия, до которой можно обновиться */ update: string | null; onFound(version: string | null): void; onUpdate(): void; onClose(): void; onSave(language: Language, projectsDir: string, view: Partial<View>, translate: Project[]): Promise<void> }) {
  const [language, setLanguage] = useState(store.language)
  const [start, setStart] = useState(store.view.start)
  const [tray, setTray] = useState(store.view.tray)
  const [translate, setTranslate] = useState(false)
  const [check, setCheck] = useState<'wait' | 'latest' | Error | null>(null)
  const [dir, setDir] = useState(store.projectsDir)
  const foreign = store.projects.filter((p) => isForeign((language !== store.language && p.descriptions?.[language]) || p.description, language))
  return (
    <Modal
      title={tr('Настройки')}
      submit={tr('Сохранить')}
      submitting={translate && foreign.length ? tr('Перевожу…') : tr('Сохраняю…')}
      done={tr('Настройки сохранены')}
      onClose={props.onClose}
      onSubmit={() => props.onSave(language, dir, { start, tray }, translate ? foreign : [])}
    >
      <label>
        {tr('Язык')}
        <select value={language} autoFocus onChange={(e) => setLanguage(e.target.value as Language)}>
          <option value="ru">Русский</option>
          <option value="en">English</option>
        </select>
        <small>{tr('Стандартные папки и теги тоже переведутся, свои останутся как есть.')}</small>
      </label>
      {foreign.length > 0 && (
        <label className="check"><input type="checkbox" checked={translate} onChange={(e) => setTranslate(e.target.checked)} />{tr('Перевести описания проектов с Claude ({n})', { n: foreign.length })}</label>
      )}
      <label>
        {tr('При запуске открывать')}
        <select value={store.folders.some((f) => f.id === start) ? start : ''} onChange={(e) => setStart(e.target.value)}>
          <option value="">{tr('Все проекты')}</option>
          {store.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      {!navigator.userAgent.includes('Macintosh') && <label className="check"><input type="checkbox" checked={tray} onChange={(e) => setTray(e.target.checked)} />{tr('По крестику прятать Prorab в трей, а не закрывать')}</label>}
      <div className="field">
        {tr('Папка для проектов')}
        <div className="path">
          <code>{dir || tr('не выбрана')}</code>
          {dir && <button type="button" className="quiet" onClick={() => setDir('')}>{tr('Убрать')}</button>}
          <button type="button" className="quiet" onClick={() => void window.prorab.pickFolder().then((path) => path && setDir(path))}>{dir ? tr('Выбрать другую') : tr('Выбрать папку')}</button>
        </div>
        <small>{tr('Сюда Prorab предложит клонировать и создавать проекты.')}</small>
      </div>
      <p>
        {tr('Версия {version}', { version })}{' '}
        <button type="button" className="link" onClick={() => void window.prorab.openUrl(`https://github.com/Ra3Valik/prorab/releases/tag/v${version}`)}>{tr('Что нового')}</button>
      </p>
      <div className="controls">
        {/* Проверка нужна и при уже найденной версии: за это время могла выйти ещё более новая */}
        {update && <button type="button" className="primary" onClick={props.onUpdate}>{tr('Обновить до {version}', { version: update })}</button>}
        <button type="button" className={update ? 'quiet' : 'action'} disabled={check === 'wait'} aria-busy={check === 'wait'} onClick={() => { setCheck('wait'); track(window.prorab.checkUpdate(true)).then((v) => { props.onFound(v); setCheck('latest') }, (e) => setCheck(new Error(errorText(e)))) }}>
          {check === 'wait' ? tr('Проверяю…') : update ? tr('Проверить ещё раз') : tr('Проверить обновления')}
        </button>
        {!update && check === 'latest' && <span className="good" role="status">{tr('У вас последняя версия')}</span>}
        {check instanceof Error && <span className="bad" role="alert">{check.message}</span>}
      </div>
    </Modal>
  )
}
