import { useEffect, useState } from 'react'
import { tr } from '../../shared/i18n'
import type { Server, ServerItem, ServerState } from '../../shared/types'
import { Spinner, toast, track } from './feedback'
import { Modal } from './forms'

const size = (bytes: number) => (bytes < 1e9 ? tr('{n} МБ', { n: Math.round(bytes / 1024 ** 2) }) : tr('{n} ГБ', { n: (bytes / 1024 ** 3).toFixed(1) }))

function uptime(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  return hours < 48 ? tr('{n} ч', { n: hours }) : tr('{n} дн.', { n: Math.floor(hours / 24) })
}

function Meter({ label, share, text }: { label: string; share: number | null; text: string }) {
  const percent = share === null ? 0 : Math.min(100, Math.round(share * 100))
  return (
    <div className="meter">
      <b>{label}</b>
      <span>{text}</span>
      {share !== null && <div className={percent >= 85 ? 'gauge high' : 'gauge'}><i style={{ width: `${percent}%` }} /></div>}
    </div>
  )
}

export function ServerView({ server, askKey, onBack, onError }: { server: Server; /** Сразу спросить ключ API хостинга */ askKey: boolean; onBack(): void; onError(e: unknown): void }) {
  const { alias } = server
  const [state, setState] = useState<ServerState | null>(null)
  const [sites, setSites] = useState<ServerItem[] | null>(null)
  const [busy, setBusy] = useState(true)
  const [log, setLog] = useState<{ title: string; text: string | null } | null>(null)
  const [form, setForm] = useState<'key' | ServerItem | null>(askKey ? 'key' : null)
  const [key, setKey] = useState('')
  const title = (item: ServerItem) => (item.kind === 'site' ? item.text : item.name)

  async function load() {
    setBusy(true)
    try {
      await track((async () => {
        const next = await window.prorab.inspectServer(alias)
        setState(next)
        if (next.hosting === 'alwaysdata') setSites(await window.prorab.hostingSites(alias))
      })())
    } catch (e) {
      onError(e)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => void load(), [alias])

  async function openLog(item: ServerItem) {
    setLog({ title: item.name, text: null })
    try {
      const text = await track(window.prorab.serverLogs(alias, item.kind, item.name))
      setLog((old) => (old?.title === item.name ? { title: item.name, text } : old))
    } catch (e) {
      setLog(null)
      onError(e)
    }
  }

  const items = [...(sites ?? []), ...(state?.items ?? [])]
  const kinds = { site: tr('сайт'), container: tr('контейнер'), service: tr('служба'), log: tr('журнал') }
  return (
    <main className="connections">
      <section className="tile wide">
        <h2>{alias}</h2>
        <div className="controls">
          <button className="quiet" onClick={onBack}>{tr('Все подключения')}</button>
          <span className="space" />
          {sites && <button className="quiet" onClick={() => track(window.prorab.disconnectHosting(alias)).then(() => { setSites(null); toast(tr('Ключ API отключён')) }, onError)}>{tr('Отключить ключ API')}</button>}
          <button className="action" disabled={busy} aria-busy={busy} onClick={() => void load()}>{busy ? tr('Проверяю…') : tr('Обновить')}</button>
        </div>
        {!state && <p>{busy ? <><Spinner />{tr('Проверяю…')}</> : tr('Нет данных. Проверьте подключение и нажмите «Обновить».')}</p>}
        {state && (
          <div className="meters">
            {state.load !== null && <Meter label={tr('Процессор')} share={state.load} text={`${Math.round(state.load * 100)}%`} />}
            {state.memory && <Meter label={tr('Память')} share={state.memory.used / state.memory.total} text={`${size(state.memory.used)} / ${size(state.memory.total)}`} />}
            {state.disk && <Meter label={tr('Диск')} share={state.disk.total ? state.disk.used / state.disk.total : null} text={state.disk.total ? `${size(state.disk.used)} / ${size(state.disk.total)}` : size(state.disk.used)} />}
            {state.uptime !== null && <Meter label={tr('Работает')} share={null} text={uptime(state.uptime)} />}
            {state.os && <Meter label={tr('Система')} share={null} text={state.os} />}
          </div>
        )}
        {state?.hosting && <p>{tr('Это общий хостинг: нагрузка и память там общие с другими, поэтому Prorab показывает только ваше.')}</p>}
      </section>

      {state && (
        <section className={log ? 'tile' : 'tile wide'}>
          <h2>{tr('Что запущено')}</h2>
          {state.hosting === 'alwaysdata' && !sites && !busy && (
            <>
              <p>{tr('Чтобы видеть и перезапускать сайты, подключите ключ API Alwaysdata.')}</p>
              <button className="action" onClick={() => { setKey(''); setForm('key') }}>{tr('Подключить ключ API')}</button>
            </>
          )}
          {items.length === 0 && <p>{tr('Контейнеров и своих служб нет.')}</p>}
          <ul className="rows">
            {items.map((item) => (
              <li key={item.kind + item.name}>
                <div>
                  <b>{title(item)}</b>
                  <span className={item.ok ? '' : 'bad'}>{kinds[item.kind]}{item.kind !== 'site' && item.text && `, ${item.text}`}{item.kind === 'service' && !item.ok && `, ${tr('упала')}`}</span>
                </div>
                {item.kind !== 'log' && <button className="quiet" onClick={() => setForm(item)}>{tr('Перезапустить')}</button>}
                {item.kind !== 'site' && <button className="action" onClick={() => void openLog(item)}>{tr('Логи')}</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {log && (
        <section className="tile">
          <h2>{log.title}</h2>
          <pre className="server-log" tabIndex={0} ref={(el) => { if (el) el.scrollTop = el.scrollHeight }}>{log.text === null ? <><Spinner />{tr('Загружаю…')}</> : log.text.trim() || tr('Пусто')}</pre>
          <button className="quiet" onClick={() => setLog(null)}>{tr('Закрыть')}</button>
        </section>
      )}

      {form === 'key' && (
        <Modal
          title={tr('Ключ API Alwaysdata')}
          submit={tr('Подключить')}
          done={tr('Ключ API подключён')}
          onClose={() => setForm(null)}
          onSubmit={async () => {
            await window.prorab.connectHosting(alias, key.trim())
            setKey('')
            setForm(null)
            setSites(await window.prorab.hostingSites(alias))
          }}
        >
          <label>
            {tr('Токен доступа')}
            <input type="password" value={key} required autoFocus autoComplete="off" onChange={(e) => setKey(e.target.value)} />
            <small>{tr('Токен шифруется и остаётся только на этом компьютере. С ним Prorab покажет ваши сайты и сможет их перезапускать.')}</small>
          </label>
          <p><button type="button" className="link" onClick={() => void window.prorab.openUrl('https://admin.alwaysdata.com/token/')}>{tr('Создать токен в панели Alwaysdata')}</button></p>
        </Modal>
      )}
      {form && form !== 'key' && (
        <Modal
          title={tr('Перезапуск')}
          submit={tr('Перезапустить')}
          submitting={tr('Перезапускаю…')}
          done={tr('{name} перезапущен', { name: title(form) })}
          onClose={() => setForm(null)}
          onSubmit={async () => {
            await window.prorab.restartItem(alias, form.kind, form.name)
            setForm(null)
            void load()
          }}
        >
          <p>{tr('Перезапустить {name} на сервере {server}? На это время он перестанет отвечать.', { name: title(form), server: alias })}</p>
        </Modal>
      )}
    </main>
  )
}
