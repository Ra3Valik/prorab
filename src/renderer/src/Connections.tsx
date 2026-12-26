import { tr } from '../../shared/i18n'
import { useEffect, useState } from 'react'
import type { Account, AccountKind, GitCheck, GitSystem, Ping, Repo, Server, SshKey } from '../../shared/types'
import { Spinner, toast, track } from './feedback'
import { Modal } from './forms'
import { ServerView } from './ServerView'
import { Services, type ServicesProps } from './Services'

type Props = { onError(e: unknown): void; onCloned(path: string): void }
type CloudProps = Pick<ServicesProps, 'cloud' | 'cloudError' | 'onSync' | 'onCloud' | 'awake' | 'onAwake'>
type Form = 'account' | 'server' | 'key' | { identity: GitSystem } | { trust: string; prints: string[] }

/** Открытый сервер. askKey: сразу спросить ключ API */
export type OpenServer = { server: Server; askKey: boolean }

export function Connections({ onError, onCloned, open, onOpen, ...cloud }: Props & CloudProps & { open: OpenServer | null; onOpen(server: OpenServer | null): void }) {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [servers, setServers] = useState<Server[]>([])
  const [keys, setKeys] = useState<SshKey[]>([])
  const [systems, setSystems] = useState<GitSystem[] | null>(null)
  const [checks, setChecks] = useState<Record<string, Ping & { unknown?: boolean }>>({})
  const [gitChecks, setGitChecks] = useState<Record<string, GitCheck[] | 'checking' | undefined>>({})
  const [form, setForm] = useState<Form | null>(null)
  const [opened, setOpened] = useState<Account | null>(null)
  const [copied, setCopied] = useState('')
  const [withKey, setWithKey] = useState<string[] | null>(null)
  // Список обновляется и после возвращения со страницы сервера, где ключ могли подключить
  useEffect(() => void window.prorab.hostingKeys().then(setWithKey, () => {}), [open])

  const [access, setAccess] = useState<Record<string, string>>({})
  // Проверяем молча: без сети ошибка здесь ни о чём не говорит
  const loadAccess = () => void window.prorab.checkAccess().then(setAccess, () => {})
  useEffect(loadAccess, [])
  const loadAccounts = () => window.prorab.accounts().then(setAccounts, onError)
  const loadSsh = () => {
    window.prorab.servers().then(setServers, onError)
    window.prorab.keys().then(setKeys, onError)
  }
  const loadGit = () => window.prorab.gitSystems().then(setSystems, onError)
  useEffect(() => {
    void loadAccounts()
    loadSsh()
    void loadGit()
  }, [])

  const [checking, setChecking] = useState<string[]>([])
  function check(alias: string, acceptNew = false) {
    setChecking((old) => [...old, alias])
    return track(window.prorab.checkServer(alias, acceptNew))
      .then((r) => setChecks((old) => ({ ...old, [alias]: r })), onError)
      .finally(() => setChecking((old) => old.filter((a) => a !== alias)))
  }

  function checkGit({ name, distro }: GitSystem) {
    const show = (result?: GitCheck[] | 'checking') => setGitChecks((old) => ({ ...old, [name]: result }))
    show('checking')
    track(window.prorab.checkGit(distro)).then(show, (e) => { show(); onError(e) })
  }

  const copy = (key: SshKey) => window.prorab.copy(key.publicKey).then(() => { setCopied(key.name); toast(tr('Открытый ключ {name} скопирован', { name: key.name })) }, onError)
  const [removing, setRemoving] = useState('')

  if (open) return <ServerView {...open} onBack={() => onOpen(null)} onError={onError} />
  return (
    <main className="connections">
      <Services onError={onError} access={access} onAccess={loadAccess} {...cloud} />
      <section className="tile wide">
        <h2>{tr('Аккаунты git')}</h2>
        {accounts.length === 0 && <p>{tr('Подключите GitHub или GitLab, чтобы выбирать репозитории из списка. Сами проекты без вас не добавятся.')}</p>}
        <ul className="rows">
          {accounts.map((a) => (
            <li key={a.id}>
              <div><b>{a.login}</b><span>{a.base.replace(/^https?:\/\//, '')}</span>{access[a.id] && <span className="bad">{access[a.id]}</span>}</div>
              {access[a.id] && <button className="action" onClick={() => setForm('account')}>{tr('Заменить токен')}</button>}
              <button className="action" onClick={() => setOpened(opened?.id === a.id ? null : a)}>
                {opened?.id === a.id ? tr('Скрыть репозитории') : tr('Репозитории')}
              </button>
              <button
                className="quiet"
                disabled={removing === a.id}
                aria-busy={removing === a.id}
                onClick={() => {
                  setRemoving(a.id)
                  track(window.prorab.removeAccount(a.id).then(() => { setOpened(null); return loadAccounts() }))
                    .then(() => toast(tr('Аккаунт {login} отключён', { login: a.login })), onError)
                    .finally(() => setRemoving(''))
                }}
              >
                {tr('Отключить')}
              </button>
            </li>
          ))}
        </ul>
        {opened && <Repos key={opened.id} account={opened} onError={onError} onCloned={onCloned} />}
        <button className="action" onClick={() => setForm('account')}>{tr('Подключить аккаунт')}</button>
      </section>

      <section className="tile">
        <h2>{tr('Серверы')}</h2>
        <p>{tr('Список из ~/.ssh/config. «Проверить» только входит на сервер, «Открыть» показывает нагрузку, контейнеры, службы и логи.')}</p>
        <ul className="rows">
          {servers.map((s) => {
            const result = checks[s.alias]
            return (
              <li key={s.alias}>
                <div>
                  <b>{s.alias}</b>
                  <span>{s.user && `${s.user}@`}{s.host}{s.port !== 22 && `:${s.port}`}</span>
                  {checking.includes(s.alias) ? <span><Spinner />{tr('проверяю…')}</span> : result && <span className={result.ok ? 'good' : 'bad'}>{result.text}</span>}
                </div>
                {withKey && !withKey.includes(s.alias) && /\.alwaysdata\.(net|com)$/i.test(s.host) && <button className="action" onClick={() => onOpen({ server: s, askKey: true })}>{tr('Подключить ключ API')}</button>}
                {result?.unknown && !checking.includes(s.alias) && (
                  <button className="quiet" onClick={() => window.prorab.fingerprints(s.alias).then((prints) => setForm({ trust: s.alias, prints }), onError)}>
                    {tr('Познакомиться')}
                  </button>
                )}
                <button className="quiet" disabled={checking.includes(s.alias)} aria-busy={checking.includes(s.alias)} onClick={() => void check(s.alias)}>{tr('Проверить')}</button>
                <button className="action" onClick={() => onOpen({ server: s, askKey: false })}>{tr('Открыть')}</button>
              </li>
            )
          })}
        </ul>
        <button className="action" onClick={() => setForm('server')}>{tr('Добавить сервер')}</button>
      </section>

      <section className="tile">
        <h2>{tr('SSH-ключи')}</h2>
        <p>{tr('Открытую часть ключа вставляют в настройки GitHub, GitLab или на сервер. Закрытую Prorab не читает.')}</p>
        <ul className="rows">
          {keys.map((k) => (
            <li key={k.name}>
              <div><b>{k.name}</b><span>{k.type}{k.comment && `, ${k.comment}`}</span></div>
              <button className="action" onClick={() => void copy(k)}>{copied === k.name ? tr('Скопирован') : tr('Копировать открытый')}</button>
            </li>
          ))}
        </ul>
        <button className="action" onClick={() => setForm('key')}>{tr('Создать ключ')}</button>
      </section>

      <section className="tile wide">
        <h2>{tr('Git на этом компьютере')}</h2>
        <p>{tr('Проверка делает пробный коммит во временной папке и пробует войти на сервер git с правом записи. В проекты и на сервер ничего не попадает.')}</p>
        {!systems && <p><Spinner />{tr('Проверяю…')}</p>}
        <ul className="rows">
          {systems?.map((s) => {
            const result = gitChecks[s.name]
            return <li key={s.name}>
              <div>
                <b>{s.name}</b>
                {s.version ? <span>git {s.version}</span> : <span className="bad">{tr('git не найден')}</span>}
                {s.version && (s.email ? <span>{tr('коммиты от {user}, {email}', { user: s.user || tr('без имени'), email: s.email })}</span> : <span className="bad">{tr('не указана почта для коммитов')}</span>)}
                {Array.isArray(result) && result.map((r) => <span key={r.name} className={r.ok ? 'good' : 'bad'}>{r.name}: {r.text}</span>)}
              </div>
              {s.version && <button className="quiet" onClick={() => setForm({ identity: s })}>{tr('Изменить подпись')}</button>}
              {s.version && (
                <button className="action" disabled={result === 'checking'} aria-busy={result === 'checking'} onClick={() => checkGit(s)}>
                  {result === 'checking' ? tr('Проверяю…') : tr('Проверить коммит и пуш')}
                </button>
              )}
            </li>
          })}
        </ul>
      </section>

      {form === 'account' && (
        <AccountForm onError={onError} onClose={() => setForm(null)} onDone={async () => { await loadAccounts(); loadAccess(); setForm(null) }} />
      )}
      {form === 'server' && <ServerForm keys={keys} onClose={() => setForm(null)} onDone={() => { loadSsh(); setForm(null) }} />}
      {form === 'key' && <KeyForm onClose={() => setForm(null)} onDone={(key) => { loadSsh(); void copy(key); setForm(null) }} />}
      {typeof form === 'object' && form && 'identity' in form && (
        <IdentityForm system={form.identity} onClose={() => setForm(null)} onDone={async () => { await loadGit(); setForm(null) }} />
      )}
      {typeof form === 'object' && form && 'trust' in form && (
        <Modal
          title={tr('Первое подключение')}
          submit={tr('Отпечаток верный, подключиться')}
          submitting={tr('Подключаюсь…')}
          onClose={() => setForm(null)}
          onSubmit={async () => {
            await check(form.trust, true)
            setForm(null)
          }}
        >
          <p>{tr('Сверьте отпечаток {name} с тем, что показывает хостинг. Если он не совпадает, подключаться нельзя.', { name: form.trust })}</p>
          {form.prints.length ? form.prints.map((p) => <code key={p}>{p}</code>) : <p className="bad">{tr('Сервер не прислал отпечаток.')}</p>}
        </Modal>
      )}
    </main>
  )
}

function Repos({ account, onError, onCloned }: Props & { account: Account }) {
  const [repos, setRepos] = useState<Repo[] | null>(null)
  const [query, setQuery] = useState('')
  const [cloning, setCloning] = useState('')
  useEffect(() => {
    window.prorab.repos(account.id).then(setRepos, (e) => { setRepos([]); onError(e) })
  }, [])

  async function clone(repo: Repo) {
    setCloning(repo.name)
    try {
      const path = await track(window.prorab.clone(account.id, repo.url))
      if (!path) return
      toast(tr('Репозиторий {name} склонирован', { name: repo.name }))
      onCloned(path)
    } catch (e) {
      onError(e)
    } finally {
      setCloning('')
    }
  }

  if (!repos) return <p><Spinner />{tr('Загружаю репозитории…')}</p>
  const needle = query.trim().toLowerCase()
  const visible = repos.filter((r) => `${r.name} ${r.description}`.toLowerCase().includes(needle))
  return (
    <>
      <input type="search" placeholder={tr('Найти репозиторий')} aria-label={tr('Найти репозиторий')} value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul className="rows repos">
        {visible.map((r) => (
          <li key={r.name}>
            <div><b>{r.name}</b>{r.description && <span>{r.description}</span>}</div>
            <button className="action" disabled={!!cloning} aria-busy={cloning === r.name} onClick={() => void clone(r)}>
              {cloning === r.name ? tr('Клонирую…') : tr('Клонировать')}
            </button>
          </li>
        ))}
      </ul>
      {visible.length === 0 && <p>{needle ? tr('Ничего не нашлось.') : tr('Репозиториев нет.')}</p>}
    </>
  )
}

function AccountForm(props: { onClose(): void; onDone(): Promise<void>; onError(e: unknown): void }) {
  const [kind, setKind] = useState<AccountKind>('github')
  const [host, setHost] = useState('')
  const [token, setToken] = useState('')
  const site = (host.trim() || `${kind}.com`).replace(/^https?:\/\//, '').replace(/\/+$/, '')
  const tokenPage =
    kind === 'github'
      ? `https://${site}/settings/tokens/new?description=Prorab&scopes=repo`
      : `https://${site}/-/user_settings/personal_access_tokens?name=Prorab&scopes=read_api,read_repository`
  return (
    <Modal
      title={tr('Подключить аккаунт')}
      submit={tr('Подключить')}
      submitting={tr('Проверяю токен…')}
      done={tr('Аккаунт подключён')}
      onClose={props.onClose}
      onSubmit={async () => {
        await window.prorab.addAccount(kind, host, token)
        await props.onDone()
      }}
    >
      <label>
        {tr('Сервис')}
        <select value={kind} onChange={(e) => setKind(e.target.value as AccountKind)} autoFocus>
          <option value="github">GitHub</option>
          <option value="gitlab">GitLab</option>
        </select>
      </label>
      <label>
        {tr('Адрес')}
        <input value={host} placeholder={`${kind}.com`} spellCheck={false} onChange={(e) => setHost(e.target.value)} />
        <small>{tr('Заполняйте, только если сервер свой, например git.example.com.')}</small>
      </label>
      <label>
        {tr('Токен доступа')}
        <input type="password" value={token} required autoComplete="off" onChange={(e) => setToken(e.target.value)} />
        <small>
          {kind === 'github'
            ? tr('Нужно право repo. Токен шифруется и остаётся только на этом компьютере.')
            : tr('Нужны права read_api и read_repository. Токен шифруется и остаётся только на этом компьютере.')}
        </small>
      </label>
      <button type="button" className="link from-readme" onClick={() => window.prorab.openUrl(tokenPage).catch(props.onError)}>
        {tr('Создать токен на {site}', { site })}
      </button>
    </Modal>
  )
}

function ServerForm(props: { keys: SshKey[]; onClose(): void; onDone(): void }) {
  const [s, setS] = useState({ alias: '', host: '', user: '', port: 22, key: '' })
  const text = (key: 'alias' | 'host' | 'user', label: string, placeholder: string, hint?: string) => (
    <label>
      {label}
      <input value={s[key]} required placeholder={placeholder} spellCheck={false} onChange={(e) => setS({ ...s, [key]: e.target.value.trim() })} />
      {hint && <small>{hint}</small>}
    </label>
  )
  return (
    <Modal
      title={tr('Новый сервер')}
      submit={tr('Добавить сервер')}
      done={tr('Сервер добавлен в ~/.ssh/config')}
      onClose={props.onClose}
      onSubmit={async () => {
        await window.prorab.addServer(s)
        props.onDone()
      }}
    >
      {text('alias', tr('Название'), 'my-vps', tr('Короткое имя латиницей. Его же можно писать в терминале: ssh my-vps.'))}
      {text('host', tr('Адрес'), '203.0.113.10')}
      {text('user', tr('Пользователь'), 'root')}
      <label>
        {tr('Порт')}
        <input type="number" min={1} max={65535} required value={s.port || ''} onChange={(e) => setS({ ...s, port: Number(e.target.value) })} />
      </label>
      <label>
        {tr('Ключ')}
        <select value={s.key} onChange={(e) => setS({ ...s, key: e.target.value })}>
          <option value="">{tr('По умолчанию')}</option>
          {props.keys.map((k) => <option key={k.name}>{k.name}</option>)}
        </select>
        <small>{tr('Сервер допишется в ~/.ssh/config, прежний файл сохранится рядом.')}</small>
      </label>
    </Modal>
  )
}

function KeyForm(props: { onClose(): void; onDone(key: SshKey): void }) {
  const [name, setName] = useState('')
  return (
    <Modal title={tr('Новый SSH-ключ')} submit={tr('Создать и скопировать')} submitting={tr('Создаю ключ…')} onClose={props.onClose} onSubmit={async () => props.onDone(await window.prorab.createKey(name))}>
      <label>
        {tr('Имя файла')}
        <input value={name} required autoFocus placeholder="my-vps" spellCheck={false} onChange={(e) => setName(e.target.value.trim())} />
        <small>{tr('Ключ появится в ~/.ssh без пароля, открытая часть сразу окажется в буфере обмена.')}</small>
      </label>
    </Modal>
  )
}

function IdentityForm({ system, onClose, onDone }: { system: GitSystem; onClose(): void; onDone(): Promise<void> }) {
  const [user, setUser] = useState(system.user)
  const [email, setEmail] = useState(system.email)
  return (
    <Modal
      title={tr('Подпись коммитов: {name}', { name: system.name })}
      submit={tr('Сохранить')}
      done={tr('Подпись коммитов сохранена')}
      onClose={onClose}
      onSubmit={async () => {
        await window.prorab.setIdentity(system.distro, user, email)
        await onDone()
      }}
    >
      <label>{tr('Имя')}<input value={user} required autoFocus onChange={(e) => setUser(e.target.value)} /></label>
      <label>
        {tr('Почта')}
        <input type="email" value={email} required onChange={(e) => setEmail(e.target.value)} />
        <small>{tr('Действует для всех новых коммитов в этой системе. Если у проекта указана своя почта, останется она.')}</small>
      </label>
    </Modal>
  )
}
