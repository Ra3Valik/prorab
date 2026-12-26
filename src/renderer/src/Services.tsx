import { useEffect, useState } from 'react'
import { tr } from '../../shared/i18n'
import schema from '../../../supabase/schema.sql?raw'
import type { CloudAccount, Services as State, View } from '../../shared/types'
import { toast, track } from './feedback'
import { Modal } from './forms'
import { KeepAwake } from './KeepAwake'

export type ServicesProps = {
  cloud: CloudAccount | null
  cloudError: string
  /** Текст ошибки или пустая строка */
  onSync(): Promise<string>
  /** Вошли или вышли */
  onCloud(): Promise<void>
  /** Кто будит базу, чтобы Supabase её не остановил */
  awake: View['awake']
  onAwake(awake: View['awake']): Promise<void>
  onError(e: unknown): void
  /** Что не так с сохранёнными ключами */
  access: Record<string, string>
  onAccess(): void
}

/** Подключения к внешним сервисам по ключу */
export function Services({ onError, cloud, cloudError, onSync, onCloud, access, onAccess, awake, onAwake }: ServicesProps) {
  const [syncing, setSyncing] = useState(false)
  const [state, setState] = useState<State | null>(null)
  const [form, setForm] = useState<'claude' | 'asana' | 'cloud' | 'awake' | null>(null)
  const load = () => window.prorab.services().then(setState, onError)
  const problem = (name: string) => access[name] && <span className="bad">{access[name]}</span>
  useEffect(() => void load(), [])
  const [leaving, setLeaving] = useState<string | null>(null)
  /** Отключение с крутилкой на кнопке и сообщением в конце */
  const leave = (name: string, work: Promise<unknown>, done: string) => {
    setLeaving(name)
    void track(work).then(() => toast(done), onError).finally(() => setLeaving(null))
  }
  const disconnect = (name: keyof State, title: string) => leave(name, window.prorab.disconnectService(name).then(load), tr('{name} отключён', { name: title }))

  return (
    <section className="tile wide">
      <h2>{tr('Сервисы')}</h2>
      <ul className="rows">
        <li>
          <div>
            <b>{tr('Облако')}</b>
            {!cloud && <span>{tr('Проекты, папки, идеи и задачи появятся на всех ваших устройствах. Данные лежат в вашем проекте Supabase, это бесплатно.')}</span>}
            {cloud && <span>{cloud.email}, {cloud.url.replace(/^https?:\/\//, '')}</span>}
            {cloud && (cloudError ? <span className="bad">{cloudError}</span> : cloud.at && <span className="good">{tr('синхронизировано {time}', { time: new Date(cloud.at).toLocaleString() })}</span>)}
          </div>
          {cloud && (
            <button
              className="action"
              disabled={syncing}
              aria-busy={syncing}
              onClick={() => {
                setSyncing(true)
                void track(onSync())
                  .then((problem) => (problem ? toast(tr('Синхронизация не удалась: {error}', { error: problem }), 'bad') : toast(tr('Синхронизировано'))))
                  .finally(() => setSyncing(false))
              }}
            >
              {syncing ? tr('Синхронизирую…') : tr('Синхронизировать')}
            </button>
          )}
          {cloud && <button className="quiet" disabled={leaving === 'cloud'} aria-busy={leaving === 'cloud'} title={tr('Проекты останутся и здесь, и в облаке')} onClick={() => leave('cloud', window.prorab.cloudDisconnect().then(onCloud), tr('Вы вышли из облака'))}>{tr('Выйти')}</button>}
          {(!cloud || cloudError === tr('Войдите в облако заново')) && <button className="action" onClick={() => setForm('cloud')}>{tr('Войти')}</button>}
        </li>
        {cloud && (
          <li>
            <div>
              <b>{tr('Чтобы база не засыпала')}</b>
              {awake ? <span className="good">{awake === 'claude' ? tr('Запрос отправляет задание в Claude') : awake === 'own' ? tr('Вы настроили это сами') : tr('Запрос раз в день отправляет сервер {name}', { name: awake.slice(4) })}</span>
                : <span className="bad">{tr('Не настроено. Через неделю без запросов Supabase остановит бесплатный проект.')}</span>}
            </div>
            <button className={awake ? 'quiet' : 'action'} onClick={() => setForm('awake')}>{awake ? tr('Изменить') : tr('Настроить')}</button>
          </li>
        )}
        <li>
          <div>
            <b>Claude</b>
            <span>
              {state?.claude
                ? tr('Работает через Claude API по вашему ключу. Чат в проекте всегда идёт через Claude Code.')
                : tr('Работает через Claude Code с вашей подпиской. Можно подключить ключ Claude API, тогда Claude Code для подсказок не нужен.')}
            </span>
            {problem('claude')}
          </div>
          {access.claude && <button className="action" onClick={() => setForm('claude')}>{tr('Заменить ключ')}</button>}
          {state?.claude ? (
            <button className="quiet" disabled={leaving === 'claude'} aria-busy={leaving === 'claude'} onClick={() => disconnect('claude', tr('Ключ Claude API'))}>{tr('Отключить')}</button>
          ) : (
            <button className="action" onClick={() => setForm('claude')}>{tr('Подключить ключ API')}</button>
          )}
        </li>
        <li>
          <div>
            <b>Asana</b>
            <span>{state?.asana ? tr('Подключена. Свяжите проект с Asana на его вкладке «Задачи».') : tr('Задачи из Asana появятся рядом с вашими, в нужных проектах.')}</span>
            {problem('asana')}
          </div>
          {access.asana && <button className="action" onClick={() => setForm('asana')}>{tr('Заменить ключ')}</button>}
          {state?.asana ? (
            <button className="quiet" disabled={leaving === 'asana'} aria-busy={leaving === 'asana'} onClick={() => disconnect('asana', 'Asana')}>{tr('Отключить')}</button>
          ) : (
            <button className="action" onClick={() => setForm('asana')}>{tr('Подключить')}</button>
          )}
        </li>
      </ul>
      {form === 'awake' && <KeepAwake awake={awake} onClose={() => setForm(null)} onDone={onAwake} />}
      {form === 'cloud' && <CloudForm url={cloud?.url ?? ''} email={cloud?.email ?? ''} onClose={() => setForm(null)} onDone={async () => { await onCloud(); await onSync(); setForm(null) }} />}
      {form === 'asana' && <AsanaForm onClose={() => setForm(null)} onDone={async () => { await load(); onAccess(); setForm(null) }} />}
      {form === 'claude' && <KeyForm onClose={() => setForm(null)} onDone={async () => { await load(); onAccess(); setForm(null) }} />}
    </section>
  )
}

function KeyForm(props: { onClose(): void; onDone(): Promise<void> }) {
  const [key, setKey] = useState('')
  return (
    <Modal
      title={tr('Ключ Claude API')}
      submit={tr('Подключить')}
      submitting={tr('Проверяю ключ…')}
      done={tr('Ключ Claude API подключён')}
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

function CloudForm(props: { url: string; email: string; onClose(): void; onDone(): Promise<void> }) {
  const [login, setLogin] = useState({ url: props.url, key: '', email: props.email, password: '', create: false })
  const [copied, setCopied] = useState(false)
  const [note, setNote] = useState('')
  const field = (key: 'url' | 'key' | 'email' | 'password', label: string, extra: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label>
      {label}
      <input {...extra} value={login[key]} required spellCheck={false} onChange={(e) => setLogin({ ...login, [key]: e.target.value })} />
    </label>
  )
  return (
    <Modal
      title={tr('Облако')}
      submit={login.create ? tr('Создать аккаунт') : tr('Войти')}
      submitting={tr('Подключаюсь…')}
      onClose={props.onClose}
      onSubmit={async () => {
        setNote('')
        if (await window.prorab.cloudConnect(login)) {
          await props.onDone()
          return void toast(tr('Облако подключено'))
        }
        setLogin({ ...login, create: false })
        setNote(tr('Supabase отправил письмо на {email}. Откройте ссылку из него, а потом войдите. Страница после ссылки может не открыться, это нормально.', { email: login.email }))
      }}
    >
      <ol className="steps">
        <li><button type="button" className="link" onClick={() => void window.prorab.openUrl('https://supabase.com/dashboard/projects')}>{tr('Создайте бесплатный проект Supabase')}</button></li>
        <li>
          <button type="button" className="link" onClick={() => void window.prorab.copy(schema).then(() => setCopied(true))}>{copied ? tr('SQL скопирован') : tr('Скопируйте SQL')}</button>
          {tr(' и выполните его один раз в SQL Editor')}
        </li>
        <li>{tr('Возьмите адрес и открытый ключ в Project Settings → API Keys')}</li>
      </ol>
      {field('url', tr('Адрес проекта'), { placeholder: 'https://xxxx.supabase.co', autoFocus: true })}
      {field('key', tr('Открытый ключ'), { placeholder: 'sb_publishable_…', autoComplete: 'off' })}
      {field('email', tr('Почта'), { type: 'email' })}
      {field('password', tr('Пароль'), { type: 'password', minLength: 6, autoComplete: 'off' })}
      <p className="dim">{tr('Это отдельный аккаунт внутри вашей базы, а не вход на supabase.com. При первом входе придумайте пароль и поставьте галочку ниже.')}</p>
      <label className="check"><input type="checkbox" checked={login.create} onChange={(e) => setLogin({ ...login, create: e.target.checked })} />{tr('У меня ещё нет аккаунта, создать')}</label>
      {note && <p className="good" role="status">{note}</p>}
      <p className="dim">{tr('Папки на диске, токены, ключи и разрешения на запуск не покидают этот компьютер.')}</p>
    </Modal>
  )
}

function AsanaForm(props: { onClose(): void; onDone(): Promise<void> }) {
  const [token, setToken] = useState('')
  return (
    <Modal title="Asana" submit={tr('Подключить')} submitting={tr('Проверяю токен…')} done={tr('Asana подключена')} onClose={props.onClose} onSubmit={async () => { await window.prorab.connectAsana(token); await props.onDone() }}>
      <label>
        {tr('Личный токен доступа')}
        <input type="password" value={token} required autoFocus autoComplete="off" onChange={(e) => setToken(e.target.value)} />
        <small>{tr('Токен шифруется и остаётся только на этом компьютере.')}</small>
      </label>
      <p><button type="button" className="link" onClick={() => void window.prorab.openUrl('https://app.asana.com/0/my-apps')}>{tr('Создать токен в Asana')}</button></p>
    </Modal>
  )
}
