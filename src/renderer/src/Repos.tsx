import { useEffect, useState } from 'react'
import { tr } from '../../shared/i18n'
import type { Account, Repo } from '../../shared/types'
import { errorText, Modal } from './forms'

export type Chosen = Repo & { accountId: string }
/** Адрес без .git, в таком виде он хранится в проекте */
export const repoLink = (repo: Repo) => repo.url.replace(/\.git$/, '')

/** Репозитории всех подключённых аккаунтов одним списком */
export function RepoPicker({ value, taken, onPick, onConnect }: { value: string; taken: string[]; onPick(repo: Chosen): void; onConnect(): void }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [repos, setRepos] = useState<Chosen[]>([])
  const [left, setLeft] = useState(0)
  const [query, setQuery] = useState('')
  const [problem, setProblem] = useState('')
  useEffect(() => {
    let live = true
    const show = (e: unknown) => live && setProblem(errorText(e))
    window.prorab.accounts().then((list) => {
      if (!live) return
      setAccounts(list)
      setLeft(list.length)
      // Аккаунты независимы: если один не ответил, остальные всё равно видны
      for (const { id: accountId } of list) {
        window.prorab.repos(accountId)
          .then((found) => live && setRepos((old) => [...old, ...found.map((r) => ({ ...r, accountId }))]), show)
          .finally(() => live && setLeft((n) => n - 1))
      }
    }, show)
    return () => { live = false }
  }, [])
  const known = new Set(taken.map((t) => t.toLowerCase()))
  const shown = repos.filter((r) => `${r.name} ${r.description}`.toLowerCase().includes(query.trim().toLowerCase()))
  if (accounts?.length === 0) return <p>{tr('Аккаунтов git пока нет.')} <button type="button" className="link" onClick={onConnect}>{tr('Подключить GitHub или GitLab')}</button></p>
  return (
    <>
      <input type="search" value={query} placeholder={tr('Найти репозиторий')} aria-label={tr('Найти репозиторий')} onChange={(e) => setQuery(e.target.value)} />
      <ul className="pick tall">
        {shown.map((r) => {
          const url = repoLink(r)
          const busy = known.has(url.toLowerCase())
          return (
            <li key={r.accountId + r.url}><label><input type="radio" name="repo" disabled={busy} checked={value === url} onChange={() => onPick(r)} /><span>{r.name}{r.description && <small>{r.description}</small>}</span>{busy && <small>{tr('уже в Prorab')}</small>}</label></li>
          )
        })}
        {!accounts || left > 0 ? <li className="dim">{tr('Загружаю репозитории…')}</li> : !shown.length && <li className="dim">{tr('Ничего не нашлось.')}</li>}
      </ul>
      {problem && <p className="bad" role="alert">{problem}</p>}
    </>
  )
}

/** Откуда взять новый проект: папка, свой репозиторий или пока только идея */
export function AddForm(props: {
  taken: string[]
  onClose(): void
  onFolder(): void
  onIdea(repo?: Chosen): void
  onConnect(): void
  onCloned(path: string): void
}) {
  const [chosen, setChosen] = useState<Chosen | null>(null)
  const [cloning, setCloning] = useState(false)
  return (
    <Modal
      title={tr('Добавить проект')}
      submit={cloning ? tr('Клонирую…') : tr('Скачать и добавить')}
      ready={!!chosen}
      onClose={props.onClose}
      onSubmit={async () => {
        setCloning(true)
        try {
          const path = await window.prorab.clone(chosen!.accountId, chosen!.url)
          if (path) props.onCloned(path)
        } finally {
          setCloning(false)
        }
      }}
    >
      <div className="controls">
        <button type="button" className="action" autoFocus onClick={props.onFolder}>{tr('Папка на этом компьютере')}</button>
        <button type="button" className="action" onClick={() => props.onIdea()}>{tr('Новая идея')}</button>
      </div>
      <div className="field">
        {tr('Или из моего GitHub и GitLab')}
        <RepoPicker value={chosen ? repoLink(chosen) : ''} taken={props.taken} onPick={setChosen} onConnect={props.onConnect} />
      </div>
      {chosen && !cloning && <button type="button" className="link" title={tr('Скачать можно будет потом, из карточки идеи')} onClick={() => props.onIdea(chosen)}>{tr('Не скачивать, записать как идею')}</button>}
    </Modal>
  )
}
