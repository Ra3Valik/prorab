import { useEffect, useState } from 'react'
import { tr } from '../../shared/i18n'
import type { AsanaProject, AsanaTask, Project, Task } from '../../shared/types'
import { Spinner, toast, track } from './feedback'
import { errorText, Modal } from './forms'

type Link = NonNullable<Project['asana']>
const has = (text: string, query: string) => text.toLowerCase().includes(query.trim().toLowerCase())

/** Задачи проекта берутся из Asana, если она подключена на этом компьютере */
export function AsanaRow({ asana, onAsana, onError }: { asana: Project['asana']; onAsana(asana: Project['asana']): Promise<void>; onError(e: unknown): void }) {
  const [connected, setConnected] = useState(false)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState(false)
  const [doing, setDoing] = useState<'refresh' | 'unlink' | 'restore' | null>(null)
  const run = (kind: typeof doing, work: Promise<unknown>, done?: string) => {
    setBusy(true)
    setDoing(kind)
    void track(work).then(() => done && toast(done), onError).finally(() => { setBusy(false); setDoing(null) })
  }
  useEffect(() => {
    window.prorab.services().then((s) => {
      setConnected(s.asana)
      // Тихое обновление при открытии: без сообщения, только крутилка у кнопки
      if (s.asana && asana) run('refresh', onAsana(asana))
    }, onError)
  }, [])
  if (!connected) return asana && <p className="dim">{tr('Задачи связаны с Asana, но на этом компьютере она не подключена.')}</p>
  return (
    <>
      {asana ? (
        <div className="controls">
          <span>{tr('Asana: {name}', { name: asana.name })}{asana.mine && `, ${tr('только мои')}`}{asana.keep && `, ${tr('там не закрываются')}`}</span>
          <button className="link" disabled={busy} aria-busy={doing === 'refresh'} onClick={() => run('refresh', onAsana(asana), tr('Задачи из Asana обновлены'))}>{doing === 'refresh' ? tr('Обновляю…') : tr('Обновить')}</button>
          <button className="link" disabled={busy} onClick={() => setForm(true)}>{tr('Настроить')}</button>
          {!!asana.hidden?.length && <button className="link" disabled={busy} aria-busy={doing === 'restore'} onClick={() => run('restore', onAsana({ ...asana, hidden: [] }), tr('Сохранено'))}>{tr('Вернуть убранные ({n})', { n: asana.hidden.length })}</button>}
          <button className="link" disabled={busy} title={tr('Задачи из Asana пропадут отсюда, в самой Asana ничего не изменится')} aria-busy={doing === 'unlink'} onClick={() => run('unlink', onAsana(null), tr('Asana отвязана'))}>{tr('Отвязать')}</button>
        </div>
      ) : (
        <button className="link" onClick={() => setForm(true)}>{tr('Взять задачи из Asana')}</button>
      )}
      {form && <AsanaLink old={asana} onClose={() => setForm(false)} onDone={onAsana} />}
    </>
  )
}

function AsanaLink({ old, onClose, onDone }: { old: Project['asana']; onClose(): void; onDone(asana: Link): Promise<void> }) {
  const [list, setList] = useState<AsanaProject[] | null>(null)
  const [chosen, setChosen] = useState<{ id: string; name: string } | null>(old)
  const [query, setQuery] = useState('')
  const [mine, setMine] = useState(old?.mine ?? true)
  const [keep, setKeep] = useState(old?.keep ?? false)
  const [tasks, setTasks] = useState<AsanaTask[] | null>(null)
  const [needle, setNeedle] = useState('')
  const [problem, setProblem] = useState('')
  const show = (e: unknown) => setProblem(errorText(e))
  useEffect(() => void window.prorab.asanaProjects().then((all) => setList(all.sort((a, b) => a.name.localeCompare(b.name))), show), [])
  useEffect(() => {
    setTasks(null)
    if (!chosen) return
    let live = true
    window.prorab.asanaTasks(chosen.id, mine).then((t) => live && setTasks(t), (e) => live && show(e))
    return () => { live = false }
  }, [chosen?.id, mine])
  const projects = list?.filter((p) => has(`${p.name} ${p.workspace}`, query)) ?? []
  const shown = tasks?.filter((t) => has(t.title, needle)) ?? []
  return (
    <Modal
      title={tr('Задачи из Asana')}
      submit={old ? tr('Сохранить') : tr('Связать')}
      submitting={tr('Загружаю…')}
      done={old ? tr('Сохранено') : tr('Проект связан с Asana')}
      onClose={onClose}
      onSubmit={async () => {
        if (!chosen) throw new Error(tr('Выберите проект'))
        await onDone({ id: chosen.id, name: chosen.name, mine, ...(keep && { keep }) })
        onClose()
      }}
    >
      <div className="field">
        {tr('Проект в Asana')}
        <input type="search" autoFocus value={query} placeholder={tr('Найти проект')} aria-label={tr('Найти проект')} onChange={(e) => setQuery(e.target.value)} />
        <ul className="pick">
          {!list && !problem && <li className="dim"><Spinner />{tr('Загружаю…')}</li>}
          {list && !projects.length && <li className="dim">{tr('Ничего не нашлось.')}</li>}
          {projects.map((p) => (
            <li key={p.id}><label><input type="radio" name="asana" checked={chosen?.id === p.id} onChange={() => setChosen(p)} /><span>{p.name}</span><small>{p.workspace}</small></label></li>
          ))}
        </ul>
      </div>
      <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />{tr('Только назначенные мне')}</label>
      <label className="check"><input type="checkbox" checked={!keep} onChange={(e) => setKeep(!e.target.checked)} />{tr('Выполнил здесь, закрыть и в Asana')}</label>
      {chosen && (
        <div className="field">
          {tasks ? tr('Открытых задач: {n}', { n: tasks.length }) : tr('Открытые задачи')}
          {(tasks?.length ?? 0) > 5 && <input type="search" value={needle} placeholder={tr('Найти задачу')} aria-label={tr('Найти задачу')} onChange={(e) => setNeedle(e.target.value)} />}
          <ul className="pick">
            {!tasks && !problem && <li className="dim"><Spinner />{tr('Загружаю…')}</li>}
            {shown.map((t) => <li key={t.id}><span>{t.title}</span>{t.due && <small>{t.due}</small>}</li>)}
          </ul>
        </div>
      )}
      {problem && <p className="bad" role="alert">{problem}</p>}
    </Modal>
  )
}

/** Комментарий к задаче в Asana. Уходит, только когда вы нажмёте «Отправить» */
export function CommentForm({ project, task, onClose }: { project: Project; task: Task; onClose(): void }) {
  const [text, setText] = useState('')
  const [writing, setWriting] = useState(false)
  const [problem, setProblem] = useState('')
  return (
    <Modal title={tr('Комментарий в Asana')} submit={tr('Отправить')} submitting={tr('Отправляю…')} done={tr('Комментарий отправлен в Asana')} onClose={onClose} onSubmit={async () => { await window.prorab.asanaComment(task.asana!, text); onClose() }}>
      <p>{task.title}</p>
      <label>
        {tr('Текст')}
        <textarea rows={6} value={text} required autoFocus onChange={(e) => setText(e.target.value)} />
        <small>{tr('Его увидят все, у кого есть доступ к задаче.')}</small>
      </label>
      <button
        type="button"
        className="action"
        disabled={writing}
        aria-busy={writing}
        onClick={() => { setWriting(true); setProblem(''); track(window.prorab.draftComment(project.id, task.asana!, text)).then(setText, (e) => setProblem(errorText(e))).finally(() => setWriting(false)) }}
      >
        {writing ? tr('Claude пишет…') : text.trim() ? tr('Переписать с Claude') : tr('Написать с Claude')}
      </button>
      <p className="dim">{tr('Claude получит описание задачи, ваш черновик и заголовки последних коммитов.')}</p>
      {problem && <p className="bad" role="alert">{problem}</p>}
    </Modal>
  )
}
