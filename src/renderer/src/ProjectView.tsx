import { normalizeUrl } from '../../shared/url'
import { isBotProject, tr, type Key } from '../../shared/i18n'
import { Fragment, useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { missingProgram } from '../../shared/log'
import { Art } from './Art'
import { FindSite } from './FindSite'
import { ChatTab, prepare } from './ChatTab'
import { FullButton, Splitter } from './Layout'
import { TaskList } from './Tasks'
import { Spinner, toast, track, useBusy } from './feedback'
import { STAGING, type Chat, type ChatMode, type Command, type Containers, type Folder, type GitState, type Group, type Inspection, type Ping, type Project, type Run, type ServerAccess, type Server, type Service, type Task, type ToolStatus, type View } from '../../shared/types'

/** Что не закоммичено и не отправлено. Пустая строка, если всё на сервере */
export const gitText = ({ changed, ahead, behind }: GitState) =>
  [
    changed && tr('изменено файлов: {n}', { n: changed }),
    ahead && tr('не отправлено коммитов: {n}', { n: ahead }),
    behind && tr('не получено коммитов: {n}', { n: behind }),
  ].filter(Boolean).join(', ')

/** README и ответы нейронки: без HTML, ссылки открываются в браузере */
export const markdownOf = (onError: (e: unknown) => void) => (text: string) => (
  <Markdown
    remarkPlugins={[remarkGfm]}
    skipHtml
    components={{
      a: ({ href, children }) =>
        href && /^https?:/.test(href) ? (
          <a href={href} onClick={(e) => { e.preventDefault(); window.prorab.openUrl(href).catch(onError) }}>{children}</a>
        ) : (
          <>{children}</>
        ),
      img: ({ src, alt }) =>
        typeof src === 'string' && src.startsWith('https:') ? <img src={src} alt={alt} /> : <i>{alt}</i>,
    }}
  >
    {text}
  </Markdown>
)

function draftReadme(project: Project, found: Inspection): string {
  const old = found.readme?.text.trim() || `# ${project.name}\n\n${project.description || tr('Что делает проект и для кого он.')}`
  const sections = [
    [tr('Стек'), found.stack.map((s) => `- ${s}`).join('\n')],
    [tr('Установка'), tr('Что нужно установить и какие команды выполнить.')],
    [tr('Запуск'), tr('Как запустить проект локально.')],
    [tr('Тесты'), tr('Как проверить, что всё работает.')],
  ] as const
  const missing = sections.filter(([title, body]) => body && !old.toLowerCase().includes(`# ${title.toLowerCase()}`))
  return [old, ...missing.map(([title, body]) => `## ${title}\n\n${body}`)].join('\n\n') + '\n'
}

const GROUPS: [Command['kind'], Key][] = [
  ['setup', 'Подготовка'],
  ['start', 'Запуск'],
  ['test', 'Тесты'],
  ['pipeline', 'Пайплайн на этом компьютере'],
  ['staging', 'Стейджинг'],
  ['other', 'Остальное'],
]

/** Зелёный при успехе, красный при ошибке, голубой во время работы */
const runTone = (run: Run) => (run.running ? 'busy' : run.stopped ? '' : run.code === 0 ? 'good' : 'bad')

function runStatus(run: Run): string {
  if (run.running) return tr('работает')
  if (run.stopped) return tr('остановлено')
  return run.code === 0 ? tr('готово') : run.code === null ? tr('ошибка') : tr('ошибка, код {code}', { code: run.code })
}

function Log({ run }: { run: Run }) {
  const ref = useRef<HTMLPreElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    if (follow.current) ref.current!.scrollTop = ref.current!.scrollHeight
  }, [run.log])
  return (
    <pre
      ref={ref}
      className="log"
      tabIndex={0}
      aria-label={tr('Вывод {command}', { command: run.command })}
      onScroll={(e) => {
        const el = e.currentTarget
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30
      }}
    >
      {run.log || (run.running ? tr('Жду вывод…') : tr('Команда ничего не вывела.'))}
    </pre>
  )
}

/** Проверяет адрес при появлении. Чтобы проверить снова, меняйте key. */
export function PingStatus({ url, onError }: { url: string; onError(e: unknown): void }) {
  const [ping, setPing] = useState<Ping | null>(null)
  useEffect(() => {
    window.prorab.ping(url).then(setPing, onError)
  }, [url])
  return <span className={ping ? (ping.ok ? 'good' : 'bad') : 'dim'}>{ping?.text ?? <><Spinner />{tr('проверяю…')}</>}</span>
}

function Needs({ ids, onError }: { ids: string[]; onError(e: unknown): void }) {
  const [tools, setTools] = useState<ToolStatus[] | null>(null)
  const [waiting, setWaiting] = useState<string[]>([])
  const refresh = () => window.prorab.tools().then(setTools, onError)

  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  // Программы стартуют не сразу, поэтому после нажатия две минуты следим за ними
  useEffect(() => {
    if (!waiting.length) return
    const poll = setInterval(refresh, 3000)
    const stop = setTimeout(() => setWaiting([]), 120_000)
    return () => {
      clearInterval(poll)
      clearTimeout(stop)
    }
  }, [waiting])
  useEffect(() => {
    setWaiting((old) => {
      const left = old.filter((id) => !tools?.find((t) => t.id === id)?.running)
      return left.length === old.length ? old : left
    })
  }, [tools])

  if (!tools) return <span className="dim"><Spinner />{tr('проверяю…')}</span>
  return (
    <ul className="needs">
      {tools.filter((t) => ids.includes(t.id)).map((t) => (
        <li key={t.id}>
          {t.name}{' '}
          {t.running ? (
            <span className="good">{tr('работает')}</span>
          ) : waiting.includes(t.id) ? (
            <span className="dim"><Spinner />{tr('запускается…')}</span>
          ) : t.installed ? (
            <>
              <span className="bad">{tr('не запущен')}</span>{' '}
              <button
                className="link"
                onClick={() => track(window.prorab.startTool(t.id)).then(() => { setWaiting((old) => [...old, t.id]); toast(tr('{name} запускается', { name: t.name }), 'info') }, onError)}
              >
                {tr('запустить {name}', { name: t.name })}
              </button>
            </>
          ) : (
            <span className="bad">{tr('не установлен')}</span>
          )}
        </li>
      ))}
    </ul>
  )
}

export function ProjectView(props: {
  project: Project
  view: View
  onView(patch: Partial<View>): void
  folder: Folder | undefined
  onEdit(patch: Partial<Project>, summary: string): void
  onError(e: unknown): void
  runs: Run[]
  onStart(command: string): void
  groups: Group[]
  projects: Project[]
  onOpen(project: Project): void
  onGroup(id: string): void
  chat: Chat | undefined
  onSend(prompt: string, mode: ChatMode, server: ServerAccess | null): void
  onStaging(remove: boolean): void
  onReset(): void
  onPatch(patch: Partial<Project>): Promise<unknown>
  onServerKey(server: Server): void
  git: GitState | undefined
  onTasks(tasks: Task[]): void
  onAsana(asana: Project['asana']): Promise<void>
}) {
  const { project, folder, onError, runs } = props
  const [found, setFound] = useState<Inspection | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [writing, setWriting] = useState(false)
  const [tab, setTab] = useState<'readme' | 'run' | 'chat' | 'tasks'>(props.chat?.running ? 'chat' : runs.some((r) => r.running) ? 'run' : 'readme')
  const [checks, setChecks] = useState(0)
  const [access, setAccess] = useState<Ping | 'checking' | null>(null)
  const [shown, setShown] = useState<string | null>(null)
  const [finding, setFinding] = useState(false)
  const [login, setLogin] = useState<Ping | 'checking' | null>(null)

  useEffect(() => {
    let live = true
    const refresh = () => window.prorab.inspect(project.path).then((r) => live && setFound(r), onError)
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      live = false
      window.removeEventListener('focus', refresh)
    }
  }, [project.path])

  // Выкатку запускает окно настроек, её ход сразу показываем, а в конце проверяем адрес
  const deploying = runs.some((r) => r.command === STAGING && r.running)
  useEffect(() => {
    if (deploying) {
      setShown(STAGING)
      setTab('run')
    } else setChecks((n) => n + 1)
  }, [deploying])

  // После установки зависимостей и сборок состав папки меняется
  const active = runs.filter((r) => r.running).length
  useEffect(() => {
    window.prorab.inspect(project.path).then(setFound, onError)
  }, [active, props.chat?.running])

  const link = (url: string, text?: string) => (
    <a href={url} onClick={(e) => { e.preventDefault(); window.prorab.openUrl(url).catch(onError) }}>
      {text ?? url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
    </a>
  )

  const markdown = markdownOf(onError)
  /** Готовит запрос для Claude. Отправляет его пользователь */
  const askClaude = (prompt: string, mode: ChatMode, server?: ServerAccess) => {
    prepare(project.id, prompt, mode, server)
    setTab('chat')
  }

  const [savingReadme, runSave] = useBusy()
  async function saveReadme() {
    try {
      await runSave((async () => {
        await window.prorab.writeReadme(project.id, draft!)
        setFound(await window.prorab.inspect(project.path))
      })())
      setDraft(null)
      toast(tr('README сохранён'))
    } catch (e) {
      onError(e)
    }
  }

  const readme = found?.readme
  const commands: Command[] = [
    ...project.commands.map((command) => ({ kind: 'start' as const, command })),
    ...(found?.commands ?? []).filter((c) => !project.commands.includes(c.command)),
    ...(project.staging ? [{ kind: 'staging' as const, command: STAGING, title: tr('Выкатить на {server}', { server: project.staging.server }) }] : []),
  ]
  // Меняется, когда сервер поднялся или остановился: повод проверить локальный адрес заново
  const listening = runs.filter((r) => r.running).map((r) => r.command + r.url).join()
  const [{ running: containers, sites: services }, setContainers] = useState<Containers>({ running: 0, sites: [] })
  const [stopping, setStopping] = useState(false)
  useEffect(() => {
    let live = true
    let busy = false
    const refresh = () => {
      if (busy) return
      busy = true
      window.prorab.containers(project.id).then((c) => live && setContainers(c), onError).finally(() => (busy = false))
    }
    refresh()
    // Контейнеры поднимаются не сразу, поэтому первые две минуты смотрим чаще
    const poll = setInterval(refresh, 5000)
    const stop = setTimeout(() => clearInterval(poll), 120_000)
    window.addEventListener('focus', refresh)
    return () => {
      live = false
      clearInterval(poll)
      clearTimeout(stop)
      window.removeEventListener('focus', refresh)
    }
  }, [project.path, listening, checks])
  const setup = commands.find((c) => c.kind === 'setup')
  const main = commands.find((c) => c.kind === 'start')
  const test = commands.find((c) => c.kind === 'test')
  const pipeline = commands.find((c) => c.kind === 'pipeline')
  const staging = commands.find((c) => c.kind === 'staging')
  const isBot = isBotProject(project.tags)
  const telegram = project.telegram || (isBot && found?.telegram) || ''
  const [bot, miniApp] = telegram.split('/')
  const needs = project.needs ?? found?.needs ?? []
  const onEdit = () => props.onEdit({ telegram, needs }, found?.summary ?? '')
  const unset = <button className="link" onClick={onEdit}>{tr('указать')}</button>
  const localUrl = project.localUrl || runs.find((r) => r.running && r.url)?.url
  const local: Service[] = [
    ...(localUrl ? [services.find((s) => s.url === normalizeUrl(localUrl)) ?? { name: '', url: localUrl }] : []),
    ...services.filter((s) => s.url !== normalizeUrl(localUrl ?? '')),
  ]
  const address = (url: string, name = '') => <>{link(url)} {name && `${name} `}<PingStatus key={`${listening}${checks}${name}`} url={url} onError={onError} /></>
  const openTelegram = (path: string) => window.prorab.openUrl(`https://t.me/${path}`).catch(onError)
  const run = runs.find((r) => r.command === shown) ?? runs.at(-1)
  const running = (command: string) => runs.some((r) => r.command === command && r.running)

  const halt = (done: Promise<void>, message: string) => {
    setStopping(true)
    void track(done).then(() => toast(message), onError).finally(() => { setStopping(false); setChecks((n) => n + 1) })
  }
  // Контейнеры могли запустить и из терминала, их тоже можно остановить
  const compose = (command: string) => /\bdocker[ -]compose\b/.test(command)
  const loose = containers > 0 && !runs.some((r) => r.running && compose(r.command))
  const toggle = (command: string) => {
    setShown(command)
    if (running(command)) return halt(window.prorab.stop(project.id, command), tr('Остановлено: {command}', { command }))
    setTab('run')
    props.onStart(command)
  }
  const action = (item: Command, label: string, stopLabel: string, className = 'action') => (
    <button className={className} title={item.command} onClick={() => toggle(item.command)}>
      {running(item.command) ? stopLabel : label}
    </button>
  )

  const failed = run && !run.running && !run.stopped && run.code !== 0
  const missing = failed ? missingProgram(run.log) : null
  return (
    <div className="stack" style={{ '--top': props.view.top ? `${props.view.top}px` : undefined } as React.CSSProperties}>
      <section className="tile fetch" style={{ '--c': folder?.color } as React.CSSProperties}>
        <h2>{tr('О проекте')}</h2>
        <Art project={project} onArt={async (art) => void (await props.onPatch({ art }))} />
        <div>
          <h1>{project.name}</h1>
          {project.description && <p>{project.description}</p>}
          <dl>
            {(bot || isBot) && <><dt>Telegram</dt><dd>{bot ? <>{link(`https://t.me/${bot}`, `@${bot}`)}{miniApp && <>, {link(`https://t.me/${telegram}`, 'Mini App')}</>}</> : unset}</dd></>}
            <dt>{tr('Локально')}</dt><dd>{local.length ? <ul className="needs">{local.map((s) => <li key={s.url}>{address(s.url, s.name)}</li>)}</ul> : <>{unset}{main && <span className="dim">{tr(' или запустите проект, адрес найдётся сам')}</span>}</>}</dd>
            <dt>{tr('На сервере')}</dt><dd>{project.stagingUrl ? address(project.stagingUrl) : <>{unset}<span className="dim">{tr(', чтобы видеть, жив ли проект')}</span></>}{' '}
              {project.staging ? (
                <><button className="link" onClick={() => props.onStaging(false)}>{tr('настроить')}</button>, <button className="link" onClick={() => props.onStaging(true)}>{tr('удалить стейджинг')}</button>,{' '}
                  {login === 'checking' ? <span className="dim">{tr('проверяю…')}</span> : login ? <span className={login.ok ? 'good' : 'bad'}>{project.staging.server}: {login.text}</span> : (
                    <button className="link" title={tr('Пускает ли сервер с этого компьютера')} onClick={() => { setLogin('checking'); window.prorab.checkServer(project.staging!.server, false).then(setLogin, (e) => { setLogin(null); onError(e) }) }}>{tr('проверить доступ')}</button>
                  )}</>
              ) : <><button className="link" onClick={() => setFinding(true)}>{tr('найти на сервере')}</button>{found?.branch && <>, <button className="link" onClick={() => props.onStaging(false)}>{tr('создать стейджинг')}</button></>}</>}
              {finding && <FindSite project={project} onClose={() => setFinding(false)} onKey={props.onServerKey} onPick={async (stagingUrl) => void (await props.onPatch({ stagingUrl }))} />}</dd>
            {needs.length > 0 && <><dt>{tr('Нужны')}</dt><dd><Needs key={needs.join()} ids={needs} onError={onError} /></dd></>}
            <dt>{tr('На диске')}</dt>
            <dd>
              {found && !found.exists ? (
                <span className="bad">{project.path} ({tr('папка не найдена')}, <button className="link" onClick={onEdit}>{tr('указать другую')}</button>)</span>
              ) : (
                <button className="link" onClick={() => window.prorab.openFolder(project.id).catch(onError)}>{project.path}</button>
              )}
            </dd>
            {found?.remote && <><dt>{tr('Репозиторий')}</dt><dd>{link(found.remote)}{found.branch && tr(', ветка {branch}', { branch: found.branch })}{' '}
              {access === 'checking' ? <span className="dim"><Spinner />{tr('проверяю…')}</span> : access ? <span className={access.ok ? 'good' : 'bad'}>{access.text}</span> : (
                <button className="link" onClick={() => { setAccess('checking'); track(window.prorab.checkRemote(project.id)).then(setAccess, (e) => { setAccess(null); onError(e) }) }}>{tr('проверить доступ')}</button>
              )}</dd></>}
            {found?.branch && !found.remote && <><dt>{tr('Ветка')}</dt><dd>{found.branch}</dd></>}
            {props.git && <><dt>{tr('Изменения')}</dt><dd className={gitText(props.git) ? 'warn-text' : 'dim'}>{gitText(props.git) || tr('всё закоммичено и отправлено')}</dd></>}
            {!!found?.stack.length && <><dt>{tr('Стек')}</dt><dd>{found.stack.join(', ')}</dd></>}
            {props.groups.map((g) => {
              const near = new Set(g.graph?.edges.flatMap((e) => (e.from === project.id ? [e.to] : e.to === project.id ? [e.from] : [])))
              return (
                <Fragment key={g.id}>
                  <dt>{tr('Связи')}</dt>
                  <dd>
                    <button className="link" onClick={() => props.onGroup(g.id)}>{g.name}</button>
                    {props.projects.filter((p) => near.has(p.id)).map((p, i) => (
                      <Fragment key={p.id}>{i ? ', ' : ': '}<button className="link" onClick={() => props.onOpen(p)}>{p.name}</button></Fragment>
                    ))}
                  </dd>
                </Fragment>
              )
            })}
            {project.tags.length > 0 && <><dt>{tr('Теги')}</dt><dd>{project.tags.join(', ')}</dd></>}
          </dl>
          {found?.envMissing && <p className="warn">{tr('Есть .env.example, но нет .env. Скопируйте файл и заполните значения, иначе проект может не запуститься.')}</p>}
          <div className="actions-row">
            {setup && action(setup, tr('Установить зависимости'), tr('Прервать установку'), 'primary')}
            {(loose || stopping) && (
              <button className="action" disabled={stopping} aria-busy={stopping} onClick={() => halt(window.prorab.stopContainers(project.id), tr('Контейнеры остановлены'))}>
                {stopping ? tr('Останавливаю…') : tr('Остановить контейнеры ({count})', { count: containers })}
              </button>
            )}
            {main && !((loose || stopping) && compose(main.command)) && action(main, tr('Запустить'), tr('Остановить'), setup ? 'action' : 'primary')}
            {test && action(test, tr('Прогнать тесты'), tr('Прервать тесты'))}
            {staging && action(staging, tr('Обновить стейджинг'), tr('Прервать выкатку'))}
            {pipeline && action(pipeline, tr('Прогнать пайплайн'), tr('Прервать пайплайн'))}
            {(local.length > 0 || project.stagingUrl) && (
              <button className="action" title={tr('Проверить, отвечает ли проект локально и на сервере')} onClick={() => setChecks(checks + 1)}>{tr('Проверить адреса')}</button>
            )}
            {bot && <button className="action" onClick={() => openTelegram(bot)}>{tr('Открыть бота')}</button>}
            {miniApp && <button className="action" title={tr('Если Telegram пишет, что приложение не найдено, проверьте его короткое имя в BotFather')} onClick={() => openTelegram(telegram)}>{tr('Открыть Mini App')}</button>}
            {commands.length > 0 && <button className="quiet" onClick={() => setTab('run')}>{tr('Все команды')}</button>}
            {found?.exists && commands.length === 0 && <button className="quiet" onClick={onEdit}>{tr('Добавить команду запуска')}</button>}
          </div>
        </div>
        <div className="edit"><button className="quiet" onClick={onEdit}>{tr('Изменить')}</button><FullButton part="card" view={props.view} onView={props.onView} /></div>
      </section>
      <Splitter axis="y" name="--top" min={90} label={tr('Высота карточки')} onDone={(top) => props.onView({ top })} />

      <section className="tile readme">
        <h2 className="tabs">
          <button aria-pressed={tab === 'readme'} onClick={() => setTab('readme')}>{readme?.file ?? 'README'}</button>
          <button aria-pressed={tab === 'run'} onClick={() => setTab('run')}>{tr('Команды')}{active > 0 && ` (${active})`}</button>
          <button aria-pressed={tab === 'tasks'} onClick={() => setTab('tasks')}>{tr('Задачи')}{project.tasks.some((t) => !t.done) && ` (${project.tasks.filter((t) => !t.done).length})`}</button>
          <button aria-pressed={tab === 'chat'} onClick={() => setTab('chat')}>Claude{props.chat?.asks.length ? ' ?' : props.chat?.running && ' …'}</button>
        </h2>
        <FullButton part="work" view={props.view} onView={props.onView} />
        {tab === 'tasks' ? (
          <div className="scroll"><TaskList project={project} view={props.view} onView={props.onView} onAsana={props.onAsana} onChange={props.onTasks} onError={onError} onClaude={(task) => askClaude(tr('Сделай задачу: {title}', { title: task.title }), 'edit')} /></div>
        ) : tab === 'chat' ? (
          <ChatTab project={project} chat={props.chat} markdown={markdown} onSend={props.onSend} onReset={props.onReset} onError={onError} />
        ) : tab === 'run' ? (
          <div className="runner" style={{ '--commands': props.view.commands ? `${props.view.commands}px` : undefined } as React.CSSProperties}>
            <div className="commands">
              {GROUPS.map(([kind, title]) => {
                const items = commands.filter((c) => c.kind === kind)
                return items.length > 0 && (
                  <section key={kind}>
                    <h3>{tr(title)}</h3>
                    {items.map((c) => {
                      const last = runs.find((r) => r.command === c.command)
                      return (
                        <div key={c.command} className="command" aria-current={run?.command === c.command}>
                          <button className="name" title={c.command} disabled={!last} onClick={() => setShown(c.command)}>
                            {c.title ?? c.command}
                            {c.stages && <small className="stages">{c.stages.map((s, i) => <span key={s.name} className={s.runs ? 'good' : undefined}>{i > 0 && ' → '}{s.name}</span>)}</small>}
                            {!!c.skipped?.length && <small>{tr('Только проверка. Не выполнятся шаги, которым нужен сервер или секреты: {steps}', { steps: c.skipped.join(', ') })}</small>}
                            {last && <small className={runTone(last)}>{last.running && <Spinner />}{runStatus(last)}</small>}
                          </button>
                          <button className="action" onClick={() => toggle(c.command)} aria-label={last?.running ? tr('Остановить {command}', { command: c.command }) : tr('Запустить {command}', { command: c.command })}>
                            {last?.running ? tr('Стоп') : tr('Пуск')}
                          </button>
                        </div>
                      )
                    })}
                  </section>
                )
              })}
              <button className="quiet" onClick={onEdit}>{tr('Добавить свою команду')}</button>
            </div>
            <Splitter axis="x" name="--commands" min={150} label={tr('Ширина списка команд')} onDone={(commands) => props.onView({ commands })} />
            <div className="output">
              {run ? (
                <>
                  <p><b>{commands.find((c) => c.command === run.command && c.kind === 'staging')?.title ?? run.command}</b> <span className={runTone(run)}>{run.running && <Spinner />}{runStatus(run)}</span>{run.running && run.url && <>, {link(run.url)}</>}</p>
                  <Log key={run.command} run={run} />
                  {failed && run.command === STAGING && project.staging && (
                    <div className="fix">
                      <span>{tr('Выкатка не удалась. Claude сможет смотреть логи на сервере, но менять там ничего не будет.')}</span>
                      <button className="action" onClick={() => askClaude(tr('Выкатка этого проекта на сервер {server} не удалась. Prorab отправляет туда последний коммит в папку ~/prorab/{name}, собирает его через docker compose и ждёт ответа на порту {port}. Если в проекте нет Dockerfile, Prorab делает его сам, но свой Dockerfile важнее. Найди причину и исправь её в проекте. Если дело в самом сервере, напиши, что на нём сделать. Конец вывода:\n\n{log}', { server: project.staging!.server, name: project.staging!.name, port: project.staging!.port, log: run.log.trim().slice(-3000) }), 'edit', { alias: project.staging!.server, full: false })}>
                        {tr('Решить с Claude')}
                      </button>
                    </div>
                  )}
                  {failed && run.command !== STAGING && (
                    <div className="fix">
                      <span>{missing ? tr('На компьютере нет программы {name}.', { name: missing }) : tr('Команда завершилась с ошибкой.')}</span>
                      <button className="action" onClick={() => askClaude(missing
                        ? tr('Команда {command} не запустилась: на этом компьютере нет программы {name}. Установи её подходящим способом и проверь, что она запускается.', { command: run.command, name: missing })
                        : tr('Команда {command} завершилась с ошибкой. Найди причину и исправь. Конец вывода:\n\n{log}', { command: run.command, log: run.log.trim().slice(-3000) }), 'full')}>
                        {missing ? tr('Установить {name} с Claude', { name: missing }) : tr('Исправить с Claude')}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p>{tr('Запустите команду, и здесь появится её вывод.')}</p>
              )}
            </div>
          </div>
        ) : draft !== null ? (
          <div className="editor">
            <textarea aria-label={tr('Текст README')} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
            <div className="actions">
              <button className="quiet" onClick={() => setDraft(null)}>{tr('Отмена')}</button>
              <button className="primary" onClick={saveReadme} disabled={!draft.trim() || savingReadme} aria-busy={savingReadme}>{savingReadme ? tr('Сохраняю…') : tr('Сохранить README')}</button>
            </div>
          </div>
        ) : (
          <div className="scroll" tabIndex={0}>
            {found?.exists && (!readme || readme.thin) && (
              <div className="offer">
                <p>{readme ? tr('README совсем короткий. Можно дополнить его разделами про установку и запуск.') : tr('В проекте нет README. Можно начать с заготовки.')}</p>
                <button className="primary" onClick={() => setDraft(draftReadme(project, found))}>
                  {readme ? tr('Дополнить README') : tr('Создать README')}
                </button>
                <button
                  className="action"
                  disabled={writing}
                  aria-busy={writing}
                  title={tr('Claude получит описание, стек, README и список задач. Код и .env не передаются')}
                  onClick={() => { setWriting(true); track(window.prorab.draftReadme(project.id)).then(setDraft, onError).finally(() => setWriting(false)) }}
                >
                  {writing ? tr('Claude пишет…') : tr('Написать с Claude')}
                </button>
              </div>
            )}
            {readme && (
              <article>
                {markdown(readme.text)}
              </article>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
