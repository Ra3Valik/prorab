import { useEffect, useState } from 'react'
import { tr } from '../../shared/i18n'
import type { Project, Server, Staging, StagingPlan, StagingServer } from '../../shared/types'
import { Spinner } from './feedback'
import { Modal } from './forms'

const KINDS = {
  compose: 'Prorab поднимет сервисы из Docker Compose проекта.',
  dockerfile: 'Prorab соберёт проект по его Dockerfile.',
  node: 'Prorab соберёт проект на Node.js и запустит npm start.',
  build: 'Prorab соберёт сайт командой build и отдаст готовые файлы.',
  static: 'Prorab отдаст файлы сайта как есть.',
  page: 'Кода пока нет, поэтому на стейджинге будет страница с названием и описанием идеи.',
} as const

const slug = (project: Project) => {
  const name = project.repo.split('/').pop() || project.path.split(/[\\/]/).pop() || project.name
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || `project-${project.id.slice(0, 8)}`
}

/** Создание стейджинга и его настройки */
export function StagingForm(props: { project: Project; changed: number; onClose(): void; onDone(staging: Staging, url: string, env: string | null): Promise<void> }) {
  const { project } = props
  const old = project.staging
  const [plan, setPlan] = useState<StagingPlan | null>(null)
  const [servers, setServers] = useState<Server[]>([])
  const [server, setServer] = useState(old?.server ?? '')
  const [state, setState] = useState<StagingServer | null>(null)
  const [problem, setProblem] = useState('')
  const [service, setService] = useState(old ? `${old.service}:${old.target}` : '')
  const [port, setPort] = useState(old?.port ?? 0)
  const [env, setEnv] = useState('')
  const [newEnv, setNewEnv] = useState(false)
  const name = old?.name ?? slug(project)
  const text = (e: unknown) => setProblem(String((e as Error).message ?? e).replace(/^Error invoking remote method '\w+': (Error: )?/, ''))

  useEffect(() => {
    window.prorab.servers().then(setServers, text)
    window.prorab.stagingPlan(project.id).then((p) => {
      setPlan(p)
      setEnv(p.env)
      if (!old && p.services[0]) setService(`${p.services[0].name}:${p.services[0].port}`)
    }, text)
  }, [])
  const [round, setRound] = useState(0)
  const [installable, setInstallable] = useState(false)
  const [installing, setInstalling] = useState(false)
  useEffect(() => {
    setState(null)
    setProblem('')
    setInstallable(false)
    if (!server) return
    let live = true
    window.prorab.stagingServer(server, name).then((s) => {
      if (!live) return
      if (s.problem) setProblem(s.problem.text)
      setInstallable(!!s.problem?.install)
      setState(s.problem ? null : s)
      if (!old || old.server !== server) setPort(s.port)
    }, (e) => live && text(e))
    return () => { live = false }
  }, [server, round])

  const host = servers.find((s) => s.alias === server)?.host ?? ''
  const asksEnv = plan && plan.kind !== 'static' && plan.kind !== 'page'
  const mb = (bytes: number) => Math.round(bytes / 1024 ** 2)
  return (
    <Modal
      title={old ? tr('Настройки стейджинга') : tr('Создать стейджинг')}
      submit={tr('Выкатить')}
      submitting={tr('Готовлю выкатку…')}
      onClose={props.onClose}
      onSubmit={async () => {
        if (!plan?.kind || !state) throw new Error(problem || tr('Сервер ещё не проверен'))
        const at = service.lastIndexOf(':')
        const staging = { server, name, port, service: service.slice(0, at), target: Number(service.slice(at + 1)) }
        await props.onDone(staging, `http://${host.includes(':') ? `[${host}]` : host}:${port}/`, asksEnv && (!state.env || newEnv) ? env : null)
      }}
    >
      {plan && <p>{plan.kind ? tr(KINDS[plan.kind]) : tr('Prorab не понял, как собрать проект. Добавьте в него Dockerfile или попросите об этом Claude на соседней вкладке.')}</p>}
      {plan?.kind && plan.kind !== 'page' && props.changed > 0 && <p className="warn-text">{tr('Уедет последний коммит. Незакоммиченные изменения ({n}) на стейджинг не попадут.', { n: props.changed })}</p>}
      <label>
        {tr('Сервер')}
        <select value={server} required autoFocus onChange={(e) => setServer(e.target.value)}>
          <option value="">{tr('Выберите сервер')}</option>
          {servers.map((s) => <option key={s.alias} value={s.alias}>{s.alias}, {s.host}</option>)}
        </select>
        {server && !state && !problem && <small><Spinner />{tr('Проверяю сервер…')}</small>}
        {state && <small>{tr('Свободно памяти: {memory} МБ, места на диске: {disk} ГБ', { memory: mb(state.memory), disk: Math.round(mb(state.disk) / 1024) })}</small>}
      </label>
      {problem && <p className="bad" role="alert">{problem}</p>}
      {installable && (
        <div className="field">
          <button type="button" className="action" disabled={installing} onClick={() => { setInstalling(true); window.prorab.installCompose(server).then(() => setRound(round + 1), text).finally(() => setInstalling(false)) }}>
            {installing ? tr('Устанавливаю…') : tr('Установить Compose на {name}', { name: server })}
          </button>
          <small>{tr('Prorab поставит один пакет через apt. Работающие контейнеры это не затронет, другие пакеты не обновятся.')}</small>
        </div>
      )}
      {state && plan?.kind !== 'page' && plan?.kind !== 'static' && mb(state.memory) < 800 && <p className="warn-text">{tr('Памяти мало. Сборка может занять её всю и задеть то, что на сервере уже работает.')}</p>}
      {plan && plan.services.length > 1 && (
        <label>
          {tr('Что открыть по адресу стейджинга')}
          <select value={service} onChange={(e) => setService(e.target.value)}>
            {plan.services.map((s) => <option key={`${s.name}:${s.port}`} value={`${s.name}:${s.port}`}>{s.name}, {s.port}</option>)}
          </select>
          <small>{tr('Остальные сервисы, в том числе базы данных, снаружи доступны не будут.')}</small>
        </label>
      )}
      {state && (
        <label>
          {tr('Порт на сервере')}
          <input type="number" min={1} max={65535} required value={port} onChange={(e) => setPort(Number(e.target.value))} />
        </label>
      )}
      {state?.env && asksEnv && <label className="check"><input type="checkbox" checked={newEnv} onChange={(e) => setNewEnv(e.target.checked)} />{tr('Заменить .env, который уже лежит на сервере')}</label>}
      {state && asksEnv && (!state.env || newEnv) && (
        <label>
          {tr('Файл .env для стейджинга')}
          <textarea rows={6} value={env} spellCheck={false} placeholder="KEY=value" onChange={(e) => setEnv(e.target.value)} />
          <small>{tr('Хранится только на сервере. Не вставляйте сюда боевые пароли и токены: стейджинг открыт в интернет.')}</small>
        </label>
      )}
      <p className="dim">{tr('Сайт откроется по адресу http, его увидит каждый, кто знает адрес. Файлы будут на сервере в папке ~/prorab/{name}.', { name })}</p>
    </Modal>
  )
}
