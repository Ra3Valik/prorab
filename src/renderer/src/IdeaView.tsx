import { useEffect, useState, type ReactNode } from 'react'
import { tr } from '../../shared/i18n'
import { Art } from './Art'
import { FullButton, Splitter } from './Layout'
import type { Account, Folder, Project, Task, View } from '../../shared/types'
import { toast } from './feedback'
import { Modal } from './forms'
import { TaskList } from './Tasks'

/** Проект без папки: идея или проект, который лежит на другом устройстве */
export function IdeaView(props: {
  project: Project
  view: View
  onView(patch: Partial<View>): void
  folder: Folder | undefined
  markdown(text: string): ReactNode
  onPatch(patch: Partial<Project>): Promise<unknown>
  onEdit(): void
  onTasks(tasks: Task[]): void
  onAsana(asana: Project['asana']): Promise<void>
  onFolder(path: string, staging: boolean): Promise<void>
  onBuild(): void
  onInstall(): void
  onError(e: unknown): void
}) {
  const { project, onError } = props
  const away = project.placed
  return (
    <div className="stack" style={{ '--top': props.view.top ? `${props.view.top}px` : undefined } as React.CSSProperties}>
      <section className="tile fetch idea" style={{ '--c': props.folder?.color } as React.CSSProperties}>
        <h2>{away ? tr('Проект на другом устройстве') : tr('Идея')}</h2>
        <Art project={project} onArt={async (art) => void (await props.onPatch({ art }))} />
        <div>
          <h1>{project.name}</h1>
          {project.description && <p>{project.description}</p>}
          {away && <p>{project.repo ? project.repo.replace(/^https?:\/\//, '') : tr('У проекта нет репозитория на сервере, поэтому скачать его нельзя. Перенесите папку сами и укажите её здесь.')}</p>}
          {!away && project.repo && <p><button className="link" onClick={() => void window.prorab.openUrl(project.repo).catch(onError)}>{project.repo.replace(/^https?:\/\//, '')}</button></p>}
          {project.features ? <article>{props.markdown(project.features)}</article> : !away && <p>{tr('Опишите основной функционал кнопкой «Изменить», он попадёт в README, когда начнёте разработку.')}</p>}
          <div className="actions-row">
            {!away && !project.repo ? <button className="primary" onClick={props.onBuild}>{tr('Начать разработку')}</button> : project.repo && <button className="primary" onClick={props.onInstall}>{away ? tr('Установить') : tr('Скачать и начать')}</button>}
            <button className="action" onClick={() => void window.prorab.pickFolder().then(async (path) => { if (path) { await props.onFolder(path, false); toast(tr('Папка привязана')) } }).catch(onError)}>{tr('Папка уже есть')}</button>
          </div>
        </div>
        <div className="edit"><button className="quiet" onClick={props.onEdit}>{tr('Изменить')}</button><FullButton part="card" view={props.view} onView={props.onView} /></div>
      </section>
      <Splitter axis="y" name="--top" min={90} label={tr('Высота карточки')} onDone={(top) => props.onView({ top })} />
      <section className="tile readme">
        <h2>{tr('Задачи')}</h2>
        <FullButton part="work" view={props.view} onView={props.onView} />
        <div className="scroll"><TaskList project={project} view={props.view} onView={props.onView} onAsana={props.onAsana} onChange={props.onTasks} onError={onError} /></div>
      </section>
    </div>
  )
}

/** Папка, первый коммит и репозиторий для идеи */
export function BuildForm({ project, onClose, onFolder, onError }: { project: Project; onClose(): void; onFolder(path: string, staging: boolean): Promise<void>; onError(e: unknown): void }) {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountId, setAccountId] = useState('')
  const [name, setName] = useState(/^[\w. -]+$/.test(project.name) ? project.name.trim().toLowerCase().replaceAll(' ', '-') : '')
  const [open, setOpen] = useState(false)
  const [staging, setStaging] = useState(false)
  useEffect(() => void window.prorab.accounts().then(setAccounts, onError), [])
  return (
    <Modal
      title={tr('Начать разработку')}
      submit={tr('Выбрать место и создать')}
      submitting={tr('Создаю проект…')}
      onClose={onClose}
      onSubmit={async () => {
        const made = await window.prorab.createRepo(project.id, { name, accountId: accountId || null, isPrivate: !open })
        if (!made) return
        await onFolder(made.path, staging)
        toast(tr('Проект создан, первый коммит сделан'))
        if (made.warning) onError(new Error(made.warning))
      }}
    >
      <p>{tr('Prorab создаст папку с README из описания и функционала и сделает первый коммит. Задачи останутся в проекте.')}</p>
      <label>
        {tr('Имя папки и репозитория')}
        <input value={name} required autoFocus pattern="[A-Za-z0-9_][A-Za-z0-9_.\-]*" placeholder="my-project" spellCheck={false} title={tr('Латинские буквы, цифры, точка и дефис')} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        {tr('Где создать репозиторий')}
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="">{tr('Только на этом компьютере')}</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.login}, {a.base.replace(/^https?:\/\//, '')}</option>)}
        </select>
        <small>{accounts.length ? tr('Токену нужно право создавать репозитории: repo у GitHub, api у GitLab.') : tr('Чтобы создать репозиторий и в GitHub или GitLab, подключите аккаунт в «Подключениях».')}</small>
      </label>
      {accountId && <label className="check"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />{tr('Открытый репозиторий, его увидят все')}</label>}
      <label className="check"><input type="checkbox" checked={staging} onChange={(e) => setStaging(e.target.checked)} />{tr('Потом создать стейджинг на своём сервере')}</label>
    </Modal>
  )
}
