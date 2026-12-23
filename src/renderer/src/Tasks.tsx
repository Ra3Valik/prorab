import { useEffect, useState } from 'react'
import { tr } from '../../shared/i18n'
import { Modal } from './forms'
import { doneCount, newTask, sorted, term, type Term } from '../../shared/tasks'
import type { AsanaProject, Project, Task } from '../../shared/types'

type Change = (tasks: Task[]) => void

function TaskRow({ task, tasks, project, onChange, onOpen, onClaude }: { onClaude?(task: Task): void; task: Task; tasks: Task[]; project?: string; onChange: Change; onOpen?(): void }) {
  const patch = (next: Partial<Task>) => onChange(tasks.map((t) => (t.id === task.id ? { ...t, ...next } : t)))
  return (
    <li className={task.done ? 'done' : undefined}>
      <input type="checkbox" checked={task.done} aria-label={task.title} onChange={(e) => patch({ done: e.target.checked })} />
      <input
        className="title"
        readOnly={!!task.asana}
        key={task.title}
        defaultValue={task.title}
        aria-label={tr('Название задачи')}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => {
          const title = e.target.value.trim()
          if (!title) e.target.value = task.title
          else if (title !== task.title) patch({ title })
        }}
      />
      {project && <button className="link" onClick={onOpen}>{project}</button>}
      <input
        type="date"
        className={!task.done && term(task) === 'overdue' ? 'late' : undefined}
        value={task.due ?? ''}
        readOnly={!!task.asana}
        aria-label={tr('Срок')}
        onChange={(e) => patch({ due: e.target.value || null })}
      />
      {onClaude && !task.done && <button className="link" title={tr('Откроется вкладка Claude с готовым запросом')} onClick={() => onClaude(task)}>{tr('Поручить Claude')}</button>}
      {task.asana ? (
        <button className="link" title={tr('Открыть задачу в Asana')} onClick={() => void window.prorab.openUrl(`https://app.asana.com/0/0/${task.asana}`)}>Asana</button>
      ) : <button className="quiet" aria-label={tr('Удалить задачу {title}', { title: task.title })} title={tr('Удалить')} onClick={() => onChange(tasks.filter((t) => t.id !== task.id))}>×</button>}
    </li>
  )
}

export function Progress({ tasks }: { tasks: Task[] }) {
  const done = doneCount(tasks)
  return (
    <div className="progress">
      <span>{tr('Готово {done} из {total}', { done, total: tasks.length })}</span>
      <div className="gauge"><i style={{ width: `${tasks.length ? (done / tasks.length) * 100 : 0}%` }} /></div>
    </div>
  )
}

export function TaskList({ project, onChange, onAsana, onError, onClaude }: { onClaude?(task: Task): void; project: Project; onChange: Change; onAsana(asana: Project['asana']): Promise<void>; onError(e: unknown): void }) {
  const { id: projectId, tasks } = project
  const [ideas, setIdeas] = useState<string[] | 'wait' | null>(null)
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  return (
    <div className="task-list">
      {tasks.length > 0 && <Progress tasks={tasks} />}
      <AsanaRow asana={project.asana} onAsana={onAsana} onError={onError} />
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim()) return
          onChange([...tasks, newTask(title, due || null)])
          setTitle('')
          setDue('')
        }}
      >
        <input value={title} placeholder={tr('Новая задача')} aria-label={tr('Новая задача')} onChange={(e) => setTitle(e.target.value)} />
        <input type="date" value={due} aria-label={tr('Срок новой задачи')} onChange={(e) => setDue(e.target.value)} />
        <button className="action" disabled={!title.trim()}>{tr('Добавить')}</button>
      </form>
      {Array.isArray(ideas) ? (
        <div className="offer ideas">
          <ul className="rows">
            {ideas.map((t) => (
              <li key={t}><div>{t}</div><button className="action" onClick={() => { onChange([...tasks, newTask(t, null)]); setIdeas(ideas.filter((x) => x !== t)) }}>{tr('Взять')}</button></li>
            ))}
          </ul>
          <button className="quiet" onClick={() => setIdeas(null)}>{tr('Скрыть предложения')}</button>
        </div>
      ) : (
        <button
          className="link"
          disabled={ideas === 'wait'}
          title={tr('Claude получит описание, стек, README и список задач. Код и .env не передаются')}
          onClick={() => { setIdeas('wait'); window.prorab.suggestTasks(projectId).then(setIdeas, (e) => { setIdeas(null); onError(e) }) }}
        >
          {ideas === 'wait' ? tr('Claude думает…') : tr('Предложить задачи с Claude')}
        </button>
      )}
      <ul className="tasks">{sorted(tasks).map((t) => <TaskRow key={t.id} task={t} tasks={tasks} onChange={onChange} onClaude={onClaude} />)}</ul>
    </div>
  )
}

/** Открытые задачи всех проектов по срокам */
export function TasksPage(props: { projects: Project[]; onChange(projectId: string, tasks: Task[]): void; onOpen(project: Project): void }) {
  const open = props.projects.flatMap((project) => project.tasks.filter((t) => !t.done).map((task) => ({ project, task })))
  open.sort((a, b) => (a.task.due ?? '').localeCompare(b.task.due ?? ''))
  const titles: [Term, string][] = [['overdue', tr('Просрочено')], ['today', tr('Сегодня')], ['later', tr('Позже')], ['none', tr('Без срока')]]
  const withTasks = props.projects.filter((p) => p.tasks.length)
  return (
    <main className="links">
      {open.length === 0 && (
        <section className="tile">
          <h2>{tr('Задачи')}</h2>
          <p>{withTasks.length ? tr('Все задачи сделаны.') : tr('Задач пока нет. Добавьте их на вкладке «Задачи» в проекте, и здесь появится общий список по срокам.')}</p>
        </section>
      )}
      {titles.map(([kind, title]) => {
        const items = open.filter(({ task }) => term(task) === kind)
        return items.length > 0 && (
          <section className="tile" key={kind}>
            <h2>{title}</h2>
            <ul className="tasks">
              {items.map(({ project, task }) => (
                <TaskRow
                  key={task.id} task={task} tasks={project.tasks} project={project.name}
                  onChange={(tasks) => props.onChange(project.id, tasks)} onOpen={() => props.onOpen(project)}
                />
              ))}
            </ul>
          </section>
        )
      })}
      {withTasks.length > 0 && (
        <section className="tile">
          <h2>{tr('Прогресс')}</h2>
          <ul className="rows">
            {withTasks.map((p) => (
              <li key={p.id}><div><button className="link" onClick={() => props.onOpen(p)}>{p.name}</button></div><Progress tasks={p.tasks} /></li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}

/** Привязка к Asana. Пока она не подключена, ничего не показывает */
function AsanaRow({ asana, onAsana, onError }: { asana: Project['asana']; onAsana(asana: Project['asana']): Promise<void>; onError(e: unknown): void }) {
  const [connected, setConnected] = useState(false)
  const [busy, setBusy] = useState(false)
  const [list, setList] = useState<AsanaProject[] | null>(null)
  const [chosen, setChosen] = useState('')
  const [mine, setMine] = useState(true)
  const run = (work: Promise<unknown>) => {
    setBusy(true)
    void work.catch(onError).finally(() => setBusy(false))
  }
  useEffect(() => {
    window.prorab.services().then((s) => {
      setConnected(s.asana)
      if (s.asana && asana) run(onAsana(asana))
    }, onError)
  }, [])
  if (!connected) return asana && <p className="dim">{tr('Задачи связаны с Asana, но на этом компьютере она не подключена.')}</p>
  return (
    <>
      {asana ? (
        <div className="controls">
          <span>{tr('Asana: {name}', { name: asana.name })}{asana.mine && `, ${tr('только мои')}`}</span>
          <button className="link" disabled={busy} onClick={() => run(onAsana(asana))}>{busy ? tr('Обновляю…') : tr('Обновить')}</button>
          <button className="link" disabled={busy} title={tr('Задачи из Asana пропадут отсюда, в самой Asana ничего не изменится')} onClick={() => run(onAsana(null))}>{tr('Отвязать')}</button>
        </div>
      ) : (
        <button className="link" disabled={busy} onClick={() => run(window.prorab.asanaProjects().then(setList))}>{busy ? tr('Загружаю…') : tr('Взять задачи из Asana')}</button>
      )}
      {list && (
        <Modal
          title={tr('Задачи из Asana')}
          submit={tr('Связать')}
          onClose={() => setList(null)}
          onSubmit={async () => {
            await onAsana({ id: chosen, name: list.find((p) => p.id === chosen)!.name, mine })
            setList(null)
          }}
        >
          <label>
            {tr('Проект в Asana')}
            <select value={chosen} required autoFocus onChange={(e) => setChosen(e.target.value)}>
              <option value="">{tr('Выберите проект')}</option>
              {list.map((p) => <option key={p.id} value={p.id}>{p.name}, {p.workspace}</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />{tr('Только назначенные мне')}</label>
          <p className="dim">{tr('Название и срок меняются в Asana. Отметка о выполнении здесь сразу закроет задачу и там.')}</p>
        </Modal>
      )}
    </>
  )
}
