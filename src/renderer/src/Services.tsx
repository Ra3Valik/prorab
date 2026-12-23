import { useEffect, useState } from 'react'
import { tr } from '../../shared/i18n'
import type { Services as State } from '../../shared/types'
import { Modal } from './forms'

/** Подключения к внешним сервисам по ключу */
export function Services({ onError }: { onError(e: unknown): void }) {
  const [state, setState] = useState<State | null>(null)
  const [form, setForm] = useState<'claude' | null>(null)
  const load = () => window.prorab.services().then(setState, onError)
  useEffect(() => void load(), [])
  const disconnect = (name: keyof State) => window.prorab.disconnectService(name).then(load, onError)

  return (
    <section className="tile wide">
      <h2>{tr('Сервисы')}</h2>
      <ul className="rows">
        <li>
          <div>
            <b>Claude</b>
            <span>
              {state?.claude
                ? tr('Работает через Claude API по вашему ключу. Чат в проекте всегда идёт через Claude Code.')
                : tr('Работает через Claude Code с вашей подпиской. Можно подключить ключ Claude API, тогда Claude Code для подсказок не нужен.')}
            </span>
          </div>
          {state?.claude ? (
            <button className="quiet" onClick={() => void disconnect('claude')}>{tr('Отключить')}</button>
          ) : (
            <button className="action" onClick={() => setForm('claude')}>{tr('Подключить ключ API')}</button>
          )}
        </li>
      </ul>
      {form === 'claude' && <KeyForm onClose={() => setForm(null)} onDone={async () => { await load(); setForm(null) }} />}
    </section>
  )
}

function KeyForm(props: { onClose(): void; onDone(): Promise<void> }) {
  const [key, setKey] = useState('')
  return (
    <Modal
      title={tr('Ключ Claude API')}
      submit={tr('Подключить')}
      onClose={props.onClose}
      onSubmit={async () => {
        await window.prorab.connectClaude(key)
        await props.onDone()
      }}
    >
      <label>
        {tr('Ключ')}
        <input type="password" value={key} required autoFocus autoComplete="off" placeholder="sk-ant-…" onChange={(e) => setKey(e.target.value)} />
        <small>{tr('Ключ шифруется и остаётся только на этом компьютере. Запросы оплачиваются с вашего счёта Claude API, модель Claude Opus 5.6.')}</small>
      </label>
      <button type="button" className="link from-readme" onClick={() => void window.prorab.openUrl('https://platform.claude.com/settings/keys')}>{tr('Создать ключ')}</button>
    </Modal>
  )
}
