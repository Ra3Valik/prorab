import { moveProject, ordered, togglePin } from '../../shared/order'
import { languageOf, setLanguage, switchLanguage, tr } from '../../shared/i18n'
import { useEffect, useRef, useState } from 'react'
import { byDependencies } from '../../shared/order'
import { applyCloud, same, toCloud, type Cloud } from '../../shared/cloud'
import { DEFAULT_VIEW, STAGING, type View, type Chat, type ChatMode, type CloudAccount, type Folder, type GitState, type Group, type Project, type Run, type ServerAccess, type Store, type Task, type UpdateProgress } from '../../shared/types'
import { Connections, type OpenServer } from './Connections'
import { AddForm, repoLink, type Chosen } from './Repos'
import { InstallForm } from './InstallForm'
import { isArt } from './Art'
import { initials, SideButton, Splitter } from './Layout'
import { mark, mergeAsana } from '../../shared/tasks'
import { StagingForm } from './StagingForm'
import { errorText, FolderForm, Modal, ProjectForm, SettingsForm, TrustDialog } from './forms'
import { Links, newProject } from './Links'
import { BuildForm, IdeaView } from './IdeaView'
import { gitText, markdownOf, ProjectView } from './ProjectView'
import { TasksPage } from './Tasks'
import { Activity, Spinner, toast, Toasts, track } from './feedback'

/** Папка для идей. Появляется вместе с первой из них */
const IDEAS = 'ideas'
const ideasFolder = (): Folder => ({ id: IDEAS, name: tr('Идеи'), color: '#D9A343' })

type Start = { project: Project; command: string }
type Dialog = { kind: 'update' | 'add' } | { kind: 'build' | 'install' | 'staging' | 'unstage'; project: Project } | { kind: 'installed'; project: Project; guide: string; setup: string | null } | { kind: 'group'; items: (Start & { commands: string[] })[] } | { kind: 'act'; project: Project; command: string } | { kind: 'settings' } | { kind: 'project'; project: Project; isNew: boolean; summary: string } | { kind: 'folder'; folder: Folder; isNew: boolean } | { kind: 'trust'; project: Project; command: string; run(project: Project): void }

const isMac = navigator.userAgent.includes('Macintosh')

function WindowButtons() {
  const isFull = () => outerWidth >= screen.availWidth && outerHeight >= screen.availHeight
  const [full, setFull] = useState(isFull)
  useEffect(() => {
    const onResize = () => setFull(isFull())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  if (isMac) return null
  const button = (action: 'minimize' | 'maximize' | 'close', label: string, path: string) => (
    <button className={action} aria-label={label} title={label} onClick={() => window.prorab.windowAction(action)}>
      <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d={path} />
      </svg>
    </button>
  )
  return (
    <div className="window-buttons">
      {button('minimize', tr('Свернуть'), 'M1 6h10')}
      {full
        ? button('maximize', tr('Вернуть размер'), 'M1 4h7v7H1zM4 4V1h7v7H8')
        : button('maximize', tr('Развернуть'), 'M1.5 1.5h9v9h-9z')}
      {button('close', tr('Закрыть'), 'M1.5 1.5l9 9M10.5 1.5l-9 9')}
    </div>
  )
}

/** Скачивание новой версии с полоской хода, затем перезапуск */
function UpdateDialog({ version, onClose, onError }: { version: string; onClose(): void; onError(e: unknown): void }) {
  const [progress, setProgress] = useState<UpdateProgress | null>(null)
  useEffect(() => window.prorab.onUpdateProgress(setProgress), [])
  const mb = (bytes: number) => (bytes / 1024 ** 2).toFixed(1)
  const ready = progress?.percent === 100
  return (
    <Modal
      title={tr('Обновление Prorab')}
      submit={tr('Обновить и перезапустить')}
      submitting={ready ? tr('Перезапускаю…') : tr('Скачиваю…')}
      onClose={onClose}
      onSubmit={async () => {
        setProgress({ percent: 0, transferred: 0, total: 0 })
        try {
          // Где поставить нельзя, Prorab открывает страницу релиза
          if (!(await window.prorab.installUpdate())) {
            toast(tr('Открыл страницу релиза, скачайте новую версию оттуда'), 'info')
            onClose()
          }
        } catch (e) {
          setProgress(null)
          throw e
        }
      }}
    >
      <p>{tr('Prorab скачает версию {version} и перезапустится. Всё, что запущено из него, остановится. Проекты и настройки останутся.', { version })}</p>
      {progress ? (
        <div className="update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.percent)}>
          <span>
            {ready
              ? tr('Скачано. Останавливаю запущенное и перезапускаюсь…')
              : progress.total
                ? tr('Скачано {percent}%: {done} из {total} МБ', { percent: Math.floor(progress.percent), done: mb(progress.transferred), total: mb(progress.total) })
                : tr('Начинаю скачивание…')}
          </span>
          <div className="gauge"><i style={{ width: `${progress.percent}%` }} /></div>
        </div>
      ) : (
        <p><button type="button" className="link" onClick={() => void window.prorab.openUrl(`https://github.com/Ra3Valik/prorab/releases/tag/v${version}`).catch(onError)}>{tr('Что нового')}</button></p>
      )}
    </Modal>
  )
}

export function App() {
  const [store, setStore] = useState<Store | null>(null)
  const [folderId, setFolderId] = useState<string | null>(null)
  const [tag, setTag] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState<'projects' | 'connections' | 'links' | 'tasks'>('projects')
  const [server, setServer] = useState<OpenServer | null>(null)
  /** Со страницы сервера возвращаемся к списку подключений, остальные страницы ведут к проектам */
  const back = () => (page === 'connections' && server ? setServer(null) : setPage('projects'))
  const openConnections = (open: OpenServer | null = null) => { setDialog(null); setServer(open); setPage('connections') }
  const [linkGroup, setLinkGroup] = useState<string | null>(null)
  const [runs, setRuns] = useState<Run[]>([])
  const [chats, setChats] = useState<Chat[]>([])
  const [git, setGit] = useState<Record<string, GitState>>({})
  const search = useRef<HTMLInputElement>(null)
  const latest = useRef<Store | null>(null)
  const [cloud, setCloud] = useState<CloudAccount | null>(null)
  const [cloudError, setCloudError] = useState('')
  const sync = useRef({ busy: false, again: false, sent: null as Cloud | null })

  const fail = (e: unknown) => toast(errorText(e), 'bad')
  /** Имя проекта для сообщений, которые приходят в любой момент */
  const nameOf = (projectId: string) => latest.current?.projects.find((p) => p.id === projectId)?.name ?? 'Prorab'

  useEffect(() => {
    window.prorab.load().then((s) => { latest.current = s; setStore(s); if (s.folders.some((f) => f.id === s.view.start)) setFolderId(s.view.start) }, (e) => setError(errorText(e)))
    window.prorab.cloudAccount().then(setCloud, fail)
    // Чем кончилась команда, видно на любой странице, а не только на странице проекта
    const working = new Set<string>()
    const thinking = new Set<string>()
    window.prorab.runs().then((list) => {
      for (const r of list) if (r.running) working.add(`${r.projectId}\n${r.command}`)
      setRuns(list)
    }, fail)
    window.prorab.chats().then((list) => {
      for (const c of list) if (c.running) thinking.add(c.projectId)
      setChats(list)
    }, fail)
    const offRun = window.prorab.onRun((run) => {
      const key = `${run.projectId}\n${run.command}`
      if (run.running) working.add(key)
      else if (working.delete(key) && !run.stopped) {
        const what = run.command === STAGING ? tr('выкатка') : run.command
        if (run.code === 0) toast(tr('{name}: {command}, готово', { name: nameOf(run.projectId), command: what }))
        else toast(tr('{name}: {command}, ошибка', { name: nameOf(run.projectId), command: what }), 'bad')
      }
      setRuns((old) => [...old.filter((r) => r.projectId !== run.projectId || r.command !== run.command), run])
    })
    const offChat = window.prorab.onChat((chat) => {
      if (chat.running) thinking.add(chat.projectId)
      else if (thinking.delete(chat.projectId)) toast(tr('Claude закончил: {name}', { name: nameOf(chat.projectId) }), 'info')
      setChats((old) => [...old.filter((c) => c.projectId !== chat.projectId), chat])
    })
    return () => {
      offRun()
      offChat()
    }
  }, [])

  setLanguage(store?.language ?? languageOf(navigator.language))
  document.documentElement.lang = store?.language ?? 'en'
  const projects = store?.projects ?? []
  const folders = store?.folders ?? []
  const needle = query.trim().toLowerCase()
  const inFolder = projects.filter((p) => !folderId || p.folderId === folderId)
  const tags = [...new Set(inFolder.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b, 'ru'))
  const activeTag = tag && tags.includes(tag) ? tag : null
  const view = folderId ?? 'all'
  const pins = store?.pins[view] ?? []
  /** Проект добавлен на другом устройстве, а здесь его папки нет */
  const isAway = (p: Project) => p.placed && !p.path
  const away = inFolder.filter(isAway).length
  const hideAway = store?.view.hideAway ?? false
  const visible = ordered(inFolder, pins)
    .filter((p) => !(hideAway && isAway(p)))
    .filter((p) => !activeTag || p.tags.includes(activeTag))
    .filter((p) => [p.name, p.description, p.path, ...p.tags].some((s) => s.toLowerCase().includes(needle)))
  const selected = visible.find((p) => p.id === selectedId) ?? visible[0]

  const [drag, setDrag] = useState<{ id: string; over: string } | null>(null)
  /** Нижнюю половину списка тянут вверх и ставят перед целью, верхнюю вниз и ставят после */
  const move = (id: string, target: string) => {
    const index = (p: string) => visible.findIndex((x) => x.id === p)
    save(moveProject(store!, view, id, target, index(id) < index(target))).catch(fail)
  }

  /** Самый свежий список, в том числе ещё не записанный: на него опираются изменения, идущие одновременно */
  async function save(next: Store) {
    const before = latest.current
    latest.current = next
    try {
      await track(window.prorab.save(next))
    } catch (e) {
      if (latest.current === next) latest.current = before
      throw e
    }
    setStore(latest.current)
  }
  /** Для долгих дел: пока шёл анализ, список проектов могли изменить */
  const update = (change: (old: Store) => Store) => save(change(latest.current!))

  const layout = store?.view ?? DEFAULT_VIEW
  const setView = (patch: Partial<View>) => void update((old) => ({ ...old, view: { ...old.view, ...patch } })).catch(fail)

  /** Забирает чужие изменения, вносит их в свой список и отправляет свои. Возвращает текст ошибки или пустую строку */
  async function syncNow(): Promise<string> {
    const state = sync.current
    if (state.busy) {
      state.again = true
      return ''
    }
    state.busy = true
    let problem = ''
    try {
      // Не вышло отправить, значит, другое устройство успело раньше: повторяем с его изменениями
      for (let attempt = 0; attempt < 5; attempt++) {
        const { base, remote, rev, repos } = await window.prorab.cloudPull()
        const old = latest.current!
        const own = { ...old, projects: old.projects.map((p) => (repos[p.id] ? { ...p, repo: repos[p.id]! } : p)) }
        const next = remote ? applyCloud(own, base, remote) : own
        if (!same(next, old)) await save(next)
        const data = toCloud(latest.current!)
        if (!(await window.prorab.cloudPush(data, remote, rev))) continue
        state.sent = data
        break
      }
      setCloudError('')
    } catch (e) {
      problem = errorText(e)
      setCloudError(problem)
    } finally {
      state.busy = false
      window.prorab.cloudAccount().then(setCloud, fail)
      if (state.again) {
        state.again = false
        void syncNow()
      }
    }
    return problem
  }

  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    const check = () => void window.prorab.checkUpdate(false).then(setVersion, () => {})
    check()
    const timer = setInterval(check, 60 * 60_000)
    return () => clearInterval(timer)
  }, [])

  const online = !!store && !!cloud
  useEffect(() => {
    if (!online) return
    void syncNow()
    const timer = setInterval(() => void syncNow(), 5 * 60_000)
    const onFocus = () => void syncNow()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [online])
  useEffect(() => {
    if (!online || (sync.current.sent && same(sync.current.sent, toCloud(store!)))) return
    const timer = setTimeout(() => void syncNow(), 3000)
    return () => clearTimeout(timer)
  }, [online, store])

  function sendChat(project: Project, prompt: string, mode: ChatMode, server: ServerAccess | null) {
    if (!project.trusted) return setDialog({ kind: 'trust', project, command: 'claude', run: (p) => sendChat(p, prompt, mode, server) })
    window.prorab.sendChat(project.id, prompt, mode, server).catch(fail)
  }

  async function start(project: Project, command: string) {
    if (!project.trusted && command !== STAGING) return setDialog({ kind: 'trust', project, command, run: (p) => void start(p, command) })
    try {
      if (await window.prorab.needsAct(project.id, command)) return setDialog({ kind: 'act', project, command })
      await track(window.prorab.start(project.id, command))
    } catch (e) {
      fail(e)
    }
  }

  /** Запускает части группы: сначала те, от которых зависят другие */
  async function startGroup(group: Group) {
    try {
      const members = byDependencies(group.projectIds, group.graph?.edges ?? []).map((id) => projects.find((p) => p.id === id)).filter((p) => p !== undefined)
      const found = await Promise.all(members.filter((p) => p.path).map(async (project) => {
        const commands = [...new Set([...project.commands, ...(await window.prorab.inspect(project.path)).commands.filter((c) => c.kind === 'start').map((c) => c.command)])]
        return { project, command: commands[0] ?? '', commands }
      }))
      const items = found.filter((i) => i.command && !runs.some((r) => r.projectId === i.project.id && i.commands.includes(r.command) && r.running))
      if (!items.length) return toast(tr('Нечего запускать: команд запуска нет, или всё уже работает'), 'info')
      setDialog({ kind: 'group', items })
    } catch (e) {
      fail(e)
    }
  }

  async function startAll(items: Start[]) {
    await track((async () => {
      for (const { project, command } of items) {
        await window.prorab.start(project.id, command)
        // Сервисы из одного compose нельзя поднимать одновременно: Docker создаст общую базу дважды и упадёт
        if (!/^docker compose /.test(command)) continue
        for (let i = 0; i < 300; i++) {
          await new Promise((r) => setTimeout(r, 2000))
          const run = (await window.prorab.runs()).find((r) => r.projectId === project.id && r.command === command)
          if (!run?.running || (await window.prorab.containers(project.id)).running) break
        }
      }
    })())
    toast(tr('Запущено проектов: {n}', { n: items.length }))
  }

  const patchProject = (projectId: string, change: (p: Project) => Partial<Project>) =>
    update((old) => ({ ...old, projects: old.projects.map((p) => (p.id === projectId ? { ...p, ...change(p) } : p)) }))

  async function setTasks(projectId: string, tasks: Task[]) {
    const before = latest.current!.projects.find((p) => p.id === projectId)
    const old = before?.tasks ?? []
    const gone = old.filter((o) => o.asana && !tasks.some((t) => t.id === o.id)).map((o) => o.asana!)
    const ticked = tasks.filter((t) => t.asana && !before?.asana?.keep && old.some((o) => o.id === t.id && o.done !== t.done))
    const toggled = tasks.find((t) => old.some((o) => o.id === t.id && o.done !== t.done))
    const done = toggled
      ? toggled.done ? tr('Задача выполнена: {title}', { title: toggled.title }) : tr('Задача снова открыта: {title}', { title: toggled.title })
      : tasks.length > old.length ? tr('Задача добавлена')
      : tasks.length < old.length ? tr('Задача удалена')
      : tr('Задача сохранена')
    try {
      // Задачу из Asana убрали только здесь: запоминаем, чтобы она не вернулась при обновлении
      await patchProject(projectId, ({ asana }) => ({ tasks, ...(asana && gone.length > 0 && { asana: { ...asana, hidden: [...(asana.hidden ?? []), ...gone] } }) }))
      for (const t of ticked) await track(window.prorab.asanaComplete(t.asana!, t.done))
      toast(ticked.length ? `${done}. ${tr('В Asana тоже')}` : done)
    } catch (e) {
      fail(e)
      // В Asana отметка не попала, возвращаем как было
      const back = new Map(ticked.map((t) => [t.id, !t.done]))
      if (back.size) await patchProject(projectId, (p) => ({ tasks: p.tasks.map((t) => (back.has(t.id) ? mark(t, back.get(t.id)!) : t)) })).catch(fail)
    }
  }

  /** Привязывает проект к Asana, обновляет задачи оттуда или отвязывает (null) */
  async function syncAsana(projectId: string, asana: Project['asana']) {
    const incoming = asana && (await track(window.prorab.asanaTasks(asana.id, asana.mine)))
    await patchProject(projectId, (p) => {
      const own = asana?.id === p.asana?.id && asana?.mine === p.asana?.mine ? p.tasks : p.tasks.filter((t) => !t.asana)
      if (!asana || !incoming) return { asana, tasks: own }
      // Пока шёл запрос, могли убрать ещё одну задачу. Пустой список значит «вернуть все»
      const { hidden: asked, ...link } = asana
      const hidden = asked?.length === 0 || p.asana?.id !== asana.id ? [] : (p.asana.hidden ?? [])
      return { asana: { ...link, ...(hidden.length > 0 && { hidden }) }, tasks: mergeAsana(own, incoming, asana.keep, hidden) }
    })
  }

  function addIdea(repo?: Chosen) {
    const project: Project = {
      id: crypto.randomUUID(), name: repo?.name.split('/').pop() ?? '', description: repo?.description ?? '', path: '', folderId: IDEAS, tags: [], localUrl: '', stagingUrl: '',
      telegram: '', commands: [], trusted: false, needs: null, tasks: [], features: '', placed: false, repo: repo ? repoLink(repo) : '', staging: null, asana: null,
    }
    setDialog({ kind: 'project', project, isNew: true, summary: '' })
  }

  /** Идея получила папку и стала обычным проектом */
  async function giveFolder(id: string, path: string) {
    const known = latest.current!.projects.find((p) => p.path.toLowerCase() === path.toLowerCase())
    if (known) throw new Error(tr('Эта папка уже добавлена: {name}', { name: known.name }))
    const { project: found } = await newProject(path, null)
    await update((old) => ({
      ...old,
      projects: old.projects.map((p) => (p.id === id ? { ...p, path, placed: true, folderId: p.folderId === IDEAS ? null : p.folderId, repo: found.repo || p.repo, tags: [...new Set([...p.tags, ...found.tags])], needs: found.needs, telegram: p.telegram || found.telegram, description: p.description || found.description } : p)),
    }))
  }

  // Состояние git меняется и снаружи: в редакторе, терминале или после работы Claude
  const busyCount = runs.filter((r) => r.running).length + chats.filter((c) => c.running).length
  const paths = projects.map((p) => p.path).join('\n')
  useEffect(() => {
    if (!paths) return
    let live = true
    let busy = false
    const refresh = () => {
      if (busy || document.hidden) return
      busy = true
      // Подсказка второстепенная: если git не ответил, просто не показываем её
      window.prorab.gitStates().then((s) => live && setGit(s), () => {}).finally(() => (busy = false))
    }
    refresh()
    const timer = setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    return () => {
      live = false
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [paths, busyCount])

  async function addProject(ready?: string) {
    try {
      const path = ready ?? (await window.prorab.pickFolder())
      if (!path) return
      const known = projects.find((p) => p.path.toLowerCase() === path.toLowerCase())
      if (known) {
        reveal(known)
        return toast(tr('Эта папка уже добавлена: {name}', { name: known.name }), 'info')
      }
      const { project, summary } = await track(newProject(path, folderId))
      // Этот репозиторий уже известен с другого устройства, второй раз его не заводим
      const away = projects.find((p) => p.placed && !p.path && p.repo && p.repo.toLowerCase() === project.repo.toLowerCase())
      if (away) {
        await giveFolder(away.id, path)
        toast(tr('Папка привязана к проекту {name}', { name: away.name }))
        return reveal(away)
      }
      setDialog({ kind: 'project', project, isNew: true, summary })
    } catch (e) {
      fail(e)
    }
  }

  function openFolder(id: string | null) {
    setPage('projects')
    setFolderId(id)
  }

  function reveal(project: Project) {
    setPage('projects')
    setFolderId(null)
    setTag(null)
    setQuery('')
    setSelectedId(project.id)
    // Иначе проект с другого устройства не найдётся в списке
    if (isAway(project) && hideAway) setView({ hideAway: false })
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (dialog || !store) return
      if (e.altKey && /^Digit[1-9]$/.test(e.code)) {
        const index = Number(e.code.slice(5)) - 1
        if (index > folders.length) return
        e.preventDefault()
        return openFolder(index ? folders[index - 1]!.id : null)
      }
      const typing = (e.target as HTMLElement).matches('input, textarea, select')
      if (e.key === 'Escape' && !typing && page !== 'projects') return back()
      if (page !== 'projects') return
      if (e.key === 'Escape' && !typing && layout.full) return setView({ full: '' })
      if (e.ctrlKey && e.code === 'KeyB') {
        e.preventDefault()
        return setView({ side: layout.side === 'full' ? 'compact' : layout.side === 'compact' ? 'hidden' : 'full', full: '' })
      }
      if (e.altKey && !typing && selected && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        const target = visible[visible.indexOf(selected) + (e.key === 'ArrowUp' ? -1 : 1)]
        if (target) move(selected.id, target.id)
        return setSelectedId(selected.id)
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const inSearch = e.target === search.current
      if (inSearch && e.key === 'Escape') {
        setQuery('')
        return search.current?.blur()
      }
      // e.code, чтобы клавиши работали и в русской раскладке
      const down = e.key === 'ArrowDown' || (!typing && e.code === 'KeyJ')
      const up = e.key === 'ArrowUp' || (!typing && e.code === 'KeyK')
      if ((down || up) && (!typing || inSearch) && visible.length) {
        e.preventDefault()
        const index = visible.indexOf(selected!) + (down ? 1 : -1)
        const next = visible[Math.min(Math.max(index, 0), visible.length - 1)]!
        setSelectedId(next.id)
        document.getElementById(`p-${next.id}`)?.scrollIntoView({ block: 'nearest' })
      } else if (!typing && e.code === 'Slash') {
        e.preventDefault()
        search.current?.focus()
      } else if (!typing && e.code === 'KeyN') {
        e.preventDefault()
        setDialog({ kind: 'add' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!store) {
    return (
      <div className="desktop">
        <header className="bar"><nav /><WindowButtons />{!error && <div className="activity on" aria-hidden="true" />}</header>
        <p className={error ? 'boot bad' : 'boot'} role={error ? 'alert' : 'status'}>{error || <><Spinner />{tr('Читаю список проектов…')}</>}</p>
      </div>
    )
  }

  const folder = folders.find((f) => f.id === folderId)

  return (
    <div className="desktop">
      <header className="bar">
        {page === 'projects' && projects.length > 0
          ? <SideButton view={layout} onView={setView} />
          : page !== 'projects' && <button className="quiet back" title="Esc" onClick={back}>← {tr('Назад')}</button>}
        <nav aria-label={tr('Папки')}>
          <button aria-current={!folder && page === 'projects'} onClick={() => openFolder(null)} title="Alt+1">
            {tr('Все')} <small>{projects.length}</small>
          </button>
          {folders.map((f, i) => (
            <button
              key={f.id}
              aria-current={f === folder && page === 'projects'}
              onClick={() => openFolder(f.id)}
              title={i < 8 ? `Alt+${i + 2}` : undefined}
              style={{ '--c': f.color } as React.CSSProperties}
            >
              {f.name} <small>{projects.filter((p) => p.folderId === f.id).length}</small>
            </button>
          ))}
          <button className="quiet" aria-label={tr('Новая папка')} title={tr('Новая папка')} onClick={() => setDialog({ kind: 'folder', folder: { id: crypto.randomUUID(), name: '', color: '#42B3C2' }, isNew: true })}>+</button>
        </nav>
        {folder && page === 'projects' && (
          <button className="quiet" onClick={() => setDialog({ kind: 'folder', folder, isNew: false })}>
            {tr('Изменить папку')}
          </button>
        )}
        {version && <button className="action" onClick={() => setDialog({ kind: 'update' })}>{tr('Обновить до {version}', { version })}</button>}
        <button className="quiet" aria-pressed={page === 'tasks'} onClick={() => setPage(page === 'tasks' ? 'projects' : 'tasks')}>{tr('Задачи')}</button>
        <button className="quiet" aria-pressed={page === 'links'} onClick={() => { setLinkGroup(null); setPage(page === 'links' ? 'projects' : 'links') }}>{tr('Связи')}</button>
        <button className="quiet" aria-pressed={page === 'connections'} title={cloudError && tr('Синхронизация не удалась: {error}', { error: cloudError })} onClick={() => (page === 'connections' ? back() : openConnections())}>{tr('Подключения')}{cloudError && <span className="bad"> !</span>}</button>
        <button className="primary" onClick={() => setDialog({ kind: 'add' })}>{tr('Добавить проект')}</button>
        <button className="quiet" aria-label={tr('Настройки')} title={tr('Настройки')} onClick={() => setDialog({ kind: 'settings' })}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M3 7h10M19 7h2M3 17h2M11 17h10" />
            <circle cx="16" cy="7" r="3" />
            <circle cx="8" cy="17" r="3" />
          </svg>
        </button>
        <WindowButtons />
        <Activity />
      </header>
      <Toasts />

      {page === 'tasks' ? (
        <TasksPage view={layout} onView={setView} projects={projects} onChange={(id, tasks) => void setTasks(id, tasks)} onOpen={reveal} />
      ) : page === 'links' ? (
        <Links
          key={linkGroup}
          groups={store.groups}
          projects={projects}
          folders={folders}
          initial={linkGroup}
          onError={fail}
          onOpen={reveal}
          runs={runs}
          onStart={(g) => void startGroup(g)}
          onSave={(change, added = []) =>
            update((old) => ({ ...old, groups: change(old.groups), projects: [...added, ...old.projects] }))
          }
        />
      ) : page === 'connections' ? (
        <Connections
          open={server}
          onOpen={setServer}
          onError={fail}
          onCloned={(path) => void addProject(path)}
          awake={layout.awake}
          onAwake={async (awake) => void (await update((old) => ({ ...old, view: { ...old.view, awake } })))}
          cloud={cloud}
          cloudError={cloudError}
          onSync={syncNow}
          onCloud={async () => { sync.current.sent = null; setCloudError(''); setCloud(await window.prorab.cloudAccount()) }}
        />
      ) : projects.length === 0 ? (
        <main className="tile welcome">
          <h1>{tr('Пока пусто')}</h1>
          <p>{tr('Укажите папку проекта на диске. Prorab определит стек, найдёт README и git, а в самой папке ничего не изменит.')}</p>
          <p>{tr('Проекты из WSL лежат в \\\\wsl.localhost, их можно добавить так же.')}</p>
          <div className="actions-row">
            <button className="primary" onClick={() => void addProject()}>{tr('Добавить проект')}</button>
            <button className="action" onClick={() => setDialog({ kind: 'add' })}>{tr('Взять из GitHub или GitLab')}</button>
            <button className="action" onClick={() => addIdea()}>{tr('Записать идею')}</button>
          </div>
        </main>
      ) : (
        <div className={`tiles side-${layout.side} ${layout.full && `full-${layout.full}`}`} style={{ '--list': layout.list ? `${layout.list}px` : undefined } as React.CSSProperties}>
          <section className="tile list">
            <h2>{tr('Проекты')}</h2>
            <div className="find">
              <input
                ref={search}
                type="search"
                placeholder={tr('Поиск')}
                aria-label={tr('Поиск по проектам')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button className="action" title={tr('Проект без папки: описание, функционал и задачи')} onClick={() => addIdea()}>{tr('Идея')}</button>
            </div>
            {tags.length > 0 && (
              <div className="tags" role="group" aria-label={tr('Теги')}>
                {tags.map((t) => (
                  <button key={t} aria-pressed={t === activeTag} onClick={() => setTag(t === activeTag ? null : t)}>{t}</button>
                ))}
              </div>
            )}
            {away > 0 && (
              <label className="show-away" title={tr('Проекты, которые добавлены на другом устройстве, а здесь их папки нет')}>
                <input type="checkbox" checked={!hideAway} onChange={(e) => setView({ hideAway: !e.target.checked })} />
                {tr('Показывать «не здесь» ({n})', { n: away })}
              </label>
            )}
            <ul>
              {visible.map((p) => (
                <li
                  key={p.id}
                  draggable
                  className={drag && drag.over === p.id && drag.id !== p.id ? (visible.findIndex((x) => x.id === drag.id) < visible.indexOf(p) ? 'drop-after' : 'drop-before') : undefined}
                  onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; setDrag({ id: p.id, over: p.id }) }}
                  onDragOver={(e) => { if (!drag) return; e.preventDefault(); if (drag.over !== p.id) setDrag({ ...drag, over: p.id }) }}
                  onDrop={(e) => { e.preventDefault(); if (drag && drag.id !== p.id) move(drag.id, p.id) }}
                  onDragEnd={() => setDrag(null)}
                >
                  <button
                    id={`p-${p.id}`}
                    aria-current={p === selected}
                    title={layout.side === 'compact' ? p.name : undefined}
                    aria-label={layout.side === 'compact' ? p.name : undefined}
                    onClick={() => setSelectedId(p.id)}
                    style={{ '--c': folders.find((f) => f.id === p.folderId)?.color } as React.CSSProperties}
                  >
                    <span className="logo" aria-hidden="true">{isArt(p.art) ? <img src={p.art} alt="" /> : initials(p.name)}</span>
                    <b>{p.name}</b>
                    <span className="marks">
                      {git[p.id] && gitText(git[p.id]!) && (
                        <i title={gitText(git[p.id]!)}>{git[p.id]!.ahead > 0 && `↑${git[p.id]!.ahead} `}{git[p.id]!.changed > 0 && `●${git[p.id]!.changed}`}</i>
                      )}
                      {!p.placed ? <em className="idea">{tr('идея')}</em> : !p.path && <em className="away">{tr('не здесь')}</em>}
                      {chats.some((c) => c.projectId === p.id && c.running) && <em className="ai">{chats.some((c) => c.projectId === p.id && c.asks.length) ? tr('claude ждёт') : 'claude'}</em>}
                      {runs.some((r) => r.projectId === p.id && r.running) && <em>{tr('запущен')}</em>}
                    </span>
                    <span>{p.description || p.path}</span>
                  </button>
                  <button
                    className="pin"
                    aria-pressed={pins.includes(p.id)}
                    aria-label={pins.includes(p.id) ? tr('Открепить {name}', { name: p.name }) : tr('Закрепить {name}', { name: p.name })}
                    title={pins.includes(p.id) ? tr('Открепить') : folder ? tr('Закрепить в этой папке') : tr('Закрепить')}
                    onClick={() => save(togglePin(store, view, p.id)).then(() => toast(pins.includes(p.id) ? tr('Проект {name} откреплён', { name: p.name }) : tr('Проект {name} закреплён', { name: p.name })), fail)}
                  >
                    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                      <path d="M5 1.5h6M6 1.5v5L3.5 9.5h9L10 6.5v-5M8 9.5v5" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
            {visible.length === 0 && (
              <p className="none">
                {needle || activeTag ? tr('Ничего не нашлось. Измените поиск или снимите тег.') : tr('В этой папке нет проектов.')}
              </p>
            )}
            <footer><kbd>j</kbd><kbd>k</kbd> {tr('выбор')} <kbd>/</kbd> {tr('поиск')} <kbd>n</kbd> {tr('новый')}</footer>
          </section>
          <Splitter axis="x" name="--list" min={56} label={tr('Ширина списка')} onDone={(list) => setView(list && list < 150 ? { side: 'compact' } : { side: 'full', list })} />
          {selected && !selected.path ? (
            <IdeaView
              view={layout}
              onView={setView}
              key={selected.id}
              project={selected}
              folder={folders.find((f) => f.id === selected.folderId)}
              markdown={markdownOf(fail)}
              onPatch={(patch) => patchProject(selected.id, () => patch)}
              onEdit={() => setDialog({ kind: 'project', project: selected, isNew: false, summary: '' })}
              onTasks={(tasks) => void setTasks(selected.id, tasks)}
              onAsana={(asana) => syncAsana(selected.id, asana)}
              onFolder={async (path, staging) => {
                await giveFolder(selected.id, path)
                if (staging) setDialog({ kind: 'staging', project: latest.current!.projects.find((p) => p.id === selected.id)! })
              }}
              onBuild={() => setDialog({ kind: 'build', project: selected })}
              onInstall={() => setDialog({ kind: 'install', project: selected })}
              onError={fail}
            />
          ) : selected ? (
            <ProjectView
              view={layout}
              onView={setView}
              key={selected.id + selected.path}
              project={selected}
              folder={folders.find((f) => f.id === selected.folderId)}
              onEdit={(patch, summary) => setDialog({ kind: 'project', project: { ...selected, ...patch }, isNew: false, summary })}
              onError={fail}
              runs={runs.filter((r) => r.projectId === selected.id)}
              onStart={(command) => void start(selected, command)}
              git={git[selected.id]}
              onTasks={(tasks) => void setTasks(selected.id, tasks)}
              onAsana={(asana) => syncAsana(selected.id, asana)}
              chat={chats.find((c) => c.projectId === selected.id)}
              onPatch={(patch) => patchProject(selected.id, () => patch)}
              onSend={(prompt, mode, server) => sendChat(selected, prompt, mode, server)}
              onServerKey={(s) => openConnections({ server: s, askKey: true })}
              onStaging={(remove) => setDialog({ kind: remove ? 'unstage' : 'staging', project: selected })}
              onReset={() => window.prorab.resetChat(selected.id).then(() => setChats((old) => old.filter((c) => c.projectId !== selected.id)), fail)}
              groups={store.groups.filter((g) => g.projectIds.includes(selected.id))}
              projects={projects}
              onOpen={reveal}
              onGroup={(id) => { setLinkGroup(id); setPage('links') }}
            />
          ) : (
            <div />
          )}
        </div>
      )}

      {dialog?.kind === 'settings' && (
        <SettingsForm
          store={store}
          update={version}
          onFound={setVersion}
          onUpdate={() => setDialog({ kind: 'update' })}
          onClose={() => setDialog(null)}
          onSave={async (language, projectsDir, view, foreign) => {
            await update((old) => ({ ...switchLanguage(old, language), projectsDir, view: { ...old.view, ...view } }))
            if (foreign.length) {
              const texts = await window.prorab.translate(foreign.map((p) => p.description))
              const ready = new Map(foreign.map((p, i) => [p.id, texts[i]!]))
              await update((old) => ({ ...old, projects: old.projects.map((p) => (ready.has(p.id) ? { ...p, description: ready.get(p.id)!, descriptions: { ...p.descriptions, [language]: ready.get(p.id)! } } : p)) }))
            }
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'add' && (
        <AddForm
          taken={projects.filter((p) => p.path || !p.placed).map((p) => p.repo)}
          onClose={() => setDialog(null)}
          onFolder={() => { setDialog(null); void addProject() }}
          onIdea={addIdea}
          onConnect={() => openConnections()}
          onCloned={(path) => { setDialog(null); void addProject(path) }}
        />
      )}
      {dialog?.kind === 'build' && (
        <BuildForm
          project={dialog.project}
          onClose={() => setDialog(null)}
          onError={fail}
          onFolder={async (path, staging) => {
            await giveFolder(dialog.project.id, path)
            setDialog(staging ? { kind: 'staging', project: latest.current!.projects.find((p) => p.id === dialog.project.id)! } : null)
          }}
        />
      )}
      {dialog?.kind === 'project' && (
        <ProjectForm
          {...dialog}
          folders={dialog.project.folderId === IDEAS && !folders.some((f) => f.id === IDEAS) ? [...folders, ideasFolder()] : folders}
          knownTags={[...new Set(projects.flatMap((p) => p.tags))]}
          onClose={() => setDialog(null)}
          tools={store.tools}
          taken={projects.filter((p) => p.id !== dialog.project.id).map((p) => p.repo)}
          onConnect={() => openConnections()}
          onSave={async (project, tools, build) => {
            const first = project.folderId === IDEAS && !folders.some((f) => f.id === IDEAS)
            // Прежние идеи без папки переезжают туда же
            const others = first ? projects.map((p) => (!p.placed && !p.folderId ? { ...p, folderId: IDEAS } : p)) : projects
            // Описание изменили, значит, сохранённые переводы устарели
            if (project.description !== dialog.project.description) project = { ...project, descriptions: undefined }
            const next = dialog.isNew ? [project, ...others] : others.map((p) => (p.id === project.id ? project : p))
            // Свои программы, которые больше никому не нужны, забываем
            await save({ ...store, folders: first ? [...folders, ideasFolder()] : folders, projects: next, tools: tools.filter((t) => next.some((p) => p.needs?.includes(t.id))) })
            if (dialog.isNew) reveal(project)
            setDialog(build ? { kind: 'build', project } : null)
          }}
          onRemove={async () => {
            for (const r of runs) if (r.projectId === dialog.project.id && r.running) await window.prorab.stop(r.projectId, r.command)
            await update((old) => ({ ...old, projects: old.projects.filter((p) => p.id !== dialog.project.id), groups: old.groups.map((g) => ({ ...g, projectIds: g.projectIds.filter((id) => id !== dialog.project.id) })) }))
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'trust' && (
        <TrustDialog
          {...dialog}
          onClose={() => setDialog(null)}
          onAllow={async () => {
            const project = { ...dialog.project, trusted: true }
            await save({ ...store, projects: projects.map((p) => (p.id === project.id ? project : p)) })
            setDialog(null)
            dialog.run(project)
          }}
        />
      )}
      {dialog?.kind === 'group' && (
        <Modal
          title={tr('Запустить группу')}
          submit={dialog.items.every((i) => i.project.trusted) ? tr('Запустить') : tr('Разрешить и запустить')}
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            const chosen = dialog.items.filter((i) => i.command)
            await update((old) => ({ ...old, projects: old.projects.map((p) => {
              const item = chosen.find((i) => i.project.id === p.id)
              // Выбранную команду ставим первой, тогда она станет и кнопкой «Запустить»
              return item ? { ...p, trusted: true, commands: item.command === item.commands[0] ? p.commands : [item.command, ...p.commands.filter((c) => c !== item.command)] } : p
            }) }))
            setDialog(null)
            void startAll(chosen).catch(fail)
          }}
        >
          <p>{tr('Prorab выполнит эти команды с вашими правами, по очереди. Выбор запомнится.')}</p>
          {dialog.items.map(({ project, command, commands }) => (
            <label key={project.id}>
              {project.name}
              <select aria-label={project.name} value={command} onChange={(e) => setDialog({ ...dialog, items: dialog.items.map((i) => (i.project.id === project.id ? { ...i, command: e.target.value } : i)) })}>
                {commands.map((c) => <option key={c} value={c}>{c}</option>)}
                <option value="">{tr('Не запускать')}</option>
              </select>
            </label>
          ))}
        </Modal>
      )}
      {dialog?.kind === 'update' && <UpdateDialog version={version ?? ''} onClose={() => setDialog(null)} onError={fail} />}
      {dialog?.kind === 'staging' && (
        <StagingForm
          project={dialog.project}
          changed={git[dialog.project.id]?.changed ?? 0}
          onClose={() => setDialog(null)}
          onDone={async (staging, stagingUrl, env) => {
            const { id } = dialog.project
            await update((old) => ({ ...old, projects: old.projects.map((p) => (p.id === id ? { ...p, staging, stagingUrl } : p)) }))
            await window.prorab.deployStaging(id, env)
            setDialog(null)
            toast(tr('Выкатка на {server} началась, ход виден на вкладке «Команды»', { server: staging.server }), 'info')
          }}
        />
      )}
      {dialog?.kind === 'unstage' && (
        <Modal
          title={tr('Удалить стейджинг')}
          submit={tr('Удалить с сервера')}
          submitting={tr('Удаляю…')}
          done={tr('Стейджинг удалён')}
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            const { id, stagingUrl } = dialog.project
            await window.prorab.removeStaging(id)
            await update((old) => ({ ...old, projects: old.projects.map((p) => (p.id === id ? { ...p, staging: null, stagingUrl: p.stagingUrl === stagingUrl ? '' : p.stagingUrl } : p)) }))
            setDialog(null)
          }}
        >
          <p>{tr('На сервере {server} исчезнут контейнеры стейджинга, его база данных и папка ~/prorab/{name}. Проект на компьютере и всё остальное на сервере останутся.', { server: dialog.project.staging?.server ?? '', name: dialog.project.staging?.name ?? '' })}</p>
        </Modal>
      )}
      {dialog?.kind === 'install' && (
        <InstallForm
          project={dialog.project}
          dir={store.projectsDir}
          onClose={() => setDialog(null)}
          onDone={async (path, dir) => {
            const { id } = dialog.project
            await giveFolder(id, path)
            await update((old) => ({ ...old, projectsDir: old.projectsDir || dir }))
            const found = await window.prorab.inspect(path)
            setDialog({ kind: 'installed', project: latest.current!.projects.find((p) => p.id === id)!, guide: found.install, setup: found.commands.find((c) => c.kind === 'setup')?.command ?? null })
          }}
        />
      )}
      {dialog?.kind === 'installed' && (
        <Modal
          title={tr('Проект на месте')}
          submit={dialog.setup ? tr('Установить зависимости') : tr('Готово')}
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            setDialog(null)
            if (dialog.setup) void start(dialog.project, dialog.setup)
          }}
        >
          <p>{dialog.guide ? tr('Вот что README говорит об установке:') : tr('В README нет раздела об установке. Посмотрите команды на странице проекта.')}</p>
          {dialog.guide && <article className="guide">{markdownOf(fail)(dialog.guide)}</article>}
        </Modal>
      )}
      {dialog?.kind === 'act' && (
        <Modal
          title={tr('Первый прогон пайплайна')}
          submit={tr('Скачать и запустить')}
          submitting={tr('Скачиваю…')}
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            await window.prorab.installAct(dialog.project.id)
            setDialog(null)
            void start(dialog.project, dialog.command)
          }}
        >
          <p>{tr('Prorab скачает с GitHub программу act (9 МБ), она выполняет пайплайны в Docker. При первом прогоне Docker загрузит образ Ubuntu, около 600 МБ.')}</p>
          <p>{tr('Выкатка, шаги с секретами и шаги с Docker не выполняются. Файлы из .gitignore, например .env, и ваши токены пайплайн не получит.')}</p>
        </Modal>
      )}
      {dialog?.kind === 'folder' && (
        <FolderForm
          {...dialog}
          onClose={() => setDialog(null)}
          onSave={async (f) => {
            await save({ ...store, folders: dialog.isNew ? [...folders, f] : folders.map((x) => (x.id === f.id ? f : x)) })
            setFolderId(f.id)
            setDialog(null)
          }}
          onRemove={async () => {
            const { id } = dialog.folder
            await save({
              ...store,
              folders: folders.filter((f) => f.id !== id),
              projects: projects.map((p) => (p.folderId === id ? { ...p, folderId: null } : p)),
            })
            setFolderId(null)
            setDialog(null)
          }}
        />
      )}
    </div>
  )
}
