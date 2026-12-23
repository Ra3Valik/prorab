import { useEffect, useState } from 'react'
import { tr } from '../../shared/i18n'
import type { Project, Server, Site } from '../../shared/types'
import { errorText, Modal } from './forms'
import { PingStatus } from './ProjectView'

/** Ищет на сервере, где уже открыт проект. Адреса проверяются отсюда, с этого компьютера */
export function FindSite({ project, onClose, onKey, onPick }: { project: Project; onClose(): void; /** Сайты Alwaysdata видны только по ключу API */ onKey(server: Server): void; onPick(url: string): Promise<void> }) {
  const [servers, setServers] = useState<Server[]>([])
  const [server, setServer] = useState('')
  const [sites, setSites] = useState<Site[] | null>(null)
  const [query, setQuery] = useState('')
  const [url, setUrl] = useState('')
  const [problem, setProblem] = useState('')
  const [keys, setKeys] = useState<string[]>([])
  const chosen = servers.find((s) => s.alias === server)
  const noKey = !!chosen && /\.alwaysdata\.(net|com)$/i.test(chosen.host) && !keys.includes(server)
  const show = (e: unknown) => setProblem(errorText(e))
  useEffect(() => void window.prorab.hostingKeys().then(setKeys).then(() => window.prorab.servers()).then(setServers).catch(show), [])
  useEffect(() => {
    setSites(null)
    setProblem('')
    setUrl('')
    if (!server || noKey) return
    let live = true
    window.prorab.findSites(server).then((s) => live && setSites(s), (e) => live && show(e))
    return () => { live = false }
  }, [server, noKey])
  // Похожие на проект по названию показываем первыми, порядок по алфавиту сохраняется
  const words = `${project.name} ${project.repo.split('/').pop()}`.toLowerCase().split(/[^a-zа-яё0-9]+/).filter((w) => w.length > 2)
  const near = (s: Site) => words.filter((w) => `${s.name} ${s.url}`.toLowerCase().includes(w)).length
  const shown = sites?.filter((s) => `${s.name} ${s.url}`.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => near(b) - near(a)) ?? []
  return (
    <Modal title={tr('Найти на сервере')} submit={tr('Сохранить адрес')} ready={!!url} onClose={onClose} onSubmit={async () => {
      await onPick(url)
      onClose()
    }}>
      <label>
        {tr('Сервер')}
        <select value={server} required autoFocus onChange={(e) => setServer(e.target.value)}>
          <option value="">{tr('Выберите сервер')}</option>
          {servers.map((s) => <option key={s.alias} value={s.alias}>{s.alias}, {s.host}</option>)}
        </select>
        <small>{noKey ? tr('Сайты Alwaysdata видны только по ключу API.') : server && !problem ? (sites ? tr('Вход с этого компьютера работает. Найдено адресов: {n}', { n: sites.length }) : tr('Проверяю сервер…')) : tr('Prorab посмотрит контейнеры, открытые порты и настройки nginx, Apache и Caddy. Менять ничего не будет.')}</small>
      </label>
      {noKey && <button type="button" className="action" onClick={() => onKey(chosen)}>{tr('Подключить ключ API')}</button>}
      {problem && <p className="bad" role="alert">{problem}</p>}
      {(sites?.length ?? 0) > 6 && <input type="search" value={query} placeholder={tr('Найти адрес')} aria-label={tr('Найти адрес')} onChange={(e) => setQuery(e.target.value)} />}
      {sites && (
        <ul className="pick tall">
          {!shown.length && <li className="dim">{sites.length ? tr('Ничего не нашлось.') : tr('Сайтов на этом сервере не видно. Бота, который работает без своего адреса, здесь не будет.')}</li>}
          {shown.map((s) => (
            <li key={s.url}><label><input type="radio" name="site" checked={url === s.url} onChange={() => setUrl(s.url)} /><span>{s.name}<small>{s.url.replace(/\/$/, '')}</small></span><PingStatus url={s.url} onError={show} /></label></li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
