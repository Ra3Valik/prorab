import { useState } from 'react'
import { tr } from '../../shared/i18n'
import { AsanaRow, CommentForm } from './Asana'
import { doneCount, mark, newTask, sorted, term, type Term } from '../../shared/tasks'
import type { Project, Task, View } from '../../shared/types'
import { track } from './feedback'

type Change = (tasks: Task[]) => void
type Look = { view: View; onView(patch: Partial<View>): void }

/** Поиск, порядок и сделанные задачи. Выбор хранится в профиле и общий для всех списков */
function TaskTools({ view, onView, query, onQuery }: Look & { query: string; onQuery(text: string): void }) {
  return (
    <div className="controls task-tools">
      <input type="search" value={query} placeholder={tr('Найти задачу')} aria-label={tr('Найти задачу')} onChange={(e) => onQuery(e.target.value)} />
      <select value={view.tasks} aria-label={tr('Порядок задач')} onChange={(e) => onView({ tasks: e.target.value as View['tasks'] })}>
        <option value="date">{tr('По дате')}</option>
        <option value="name">{tr('По имени')}</option>
      </select>
      <label className="check"><input type="checkbox" checked={!view.hideDone} onChange={(e) => onView({ hideDone: !e.target.checked })} />{tr('Показывать сделанные')}</label>
    </div>
  )
}
const matches = (query: string, ...texts: string[]) => texts.join(' ').toLowerCase().includes(query.trim().toLowerCase())

function TaskRow({ task, tasks, project, onChange, onOpen, onClaude, onComment }: { onClaude?(task: Task): void; onComment?(task: Task): void; task: Task; tasks: Task[]; project?: string; onChange: Change; onOpen?(): void }) {
  const patch = (next: Partial<Task>) => onChange(tasks.map((t) => (t.id === task.id ? { ...t, ...next } : t)))
  return (
    <li className={task.done ? 'done' : undefined}>
      <input type="checkbox" checked={task.done} aria-label={task.title} onChange={(e) => onChange(tasks.map((t) => (t.id === task.id ? mark(t, e.target.checked) : t)))} />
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
      {task.done && task.doneAt ? <time dateTime={task.doneAt}>{tr('сделано {date}', { date: new Date(task.doneAt).toLocaleDateString() })}</time> : <input
        type="date"
        className={!task.done && term(task) === 'overdue' ? 'late' : undefined}
        value={task.due ?? ''}
        readOnly={!!task.asana}
        aria-label={tr('Срок')}
        onChange={(e) => patch({ due: e.target.value || null })}
      />}
      {onClaude && !task.done && <button className="link" title={tr('Откроется вкладка Claude с готовым запросом')} onClick={() => onClaude(task)}>{tr('Поручить Claude')}</button>}
      {onComment && task.asana && <button className="link" onClick={() => onComment(task)}>{tr('Комментарий')}</button>}
      {task.asana && (
        <button className="link" title={tr('Открыть задачу в Asana')} onClick={() => void window.prorab.openUrl(`https://app.asana.com/0/0/${task.asana}`)}>Asana</button>
      )}
      <button className="quiet" aria-label={tr('Удалить задачу {title}', { title: task.title })} title={task.asana ? tr('Убрать из Prorab, в Asana задача останется') : tr('Удалить')} onClick={() => onChange(tasks.filter((t) => t.id !== task.id))}>×</button>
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

export function TaskList({ project, view, onView, onChange, onAsana, onError, onClaude }: Look & { onClaude?(task: Task): void; project: Project; onChange: Change; onAsana(asana: Project['asana']): Promise<void>; onError(e: unknown): void }) {
  const { id: projectId, tasks } = project
  const [ideas, setIdeas] = useState<string[] | 'wait' | null>(null)
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [query, setQuery] = useState('')
  const [comment, setComment] = useState<Task | null>(null)
  const shown = sorted(tasks, view.tasks).filter((t) => !(view.hideDone && t.done) && matches(query, t.title))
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
          aria-busy={ideas === 'wait'}
          onClick={() => { setIdeas('wait'); track(window.prorab.suggestTasks(projectId)).then(setIdeas, (e) => { setIdeas(null); onError(e) }) }}
        >
          {ideas === 'wait' ? tr('Claude думает…') : tr('Предложить задачи с Claude')}
        </button>
      )}
      {tasks.length > 1 && <TaskTools view={view} onView={onView} query={query} onQuery={setQuery} />}
      {query.trim() && !shown.length && <p className="dim">{tr('Ничего не нашлось.')}</p>}
      <ul className="tasks">{shown.map((t) => <TaskRow key={t.id} task={t} tasks={tasks} onChange={onChange} onClaude={onClaude} onComment={setComment} />)}</ul>
      {comment && <CommentForm project={project} task={comment} onClose={() => setComment(null)} />}
    </div>
  )
}

/** Задачи всех проектов: открытые по срокам или одним списком по имени, сделанные в конце */
export function TasksPage(props: Look & { projects: Project[]; onChange(projectId: string, tasks: Task[]): void; onOpen(project: Project): void }) {
  const { view } = props
  const [query, setQuery] = useState('')
  const owner = new Map(props.projects.flatMap((project) => project.tasks.map((t) => [t, project] as const)))
  const all = sorted([...owner.keys()], view.tasks).filter((t) => matches(query, t.title, owner.get(t)!.name)).map((task) => ({ task, project: owner.get(task)! }))
  const open = all.filter(({ task }) => !task.done)
  const done = view.hideDone ? [] : all.filter(({ task }) => task.done)
  const titles: [Term, string][] = [['overdue', tr('Просрочено')], ['today', tr('Сегодня')], ['later', tr('Позже')], ['none', tr('Без срока')]]
  const groups: [string, typeof all][] = [
    ...(view.tasks === 'name' ? [[tr('Открытые'), open] as [string, typeof all]] : titles.map(([kind, title]): [string, typeof all] => [title, open.filter(({ task }) => term(task) === kind)])),
    [tr('Сделанные'), done],
  ]
  const withTasks = props.projects.filter((p) => p.tasks.length)
  return (
    <main className="links">
      {(withTasks.length > 0 || open.length === 0) && (
        <section className="tile">
          <h2>{tr('Задачи')}</h2>
          {withTasks.length > 0 && <TaskTools view={view} onView={props.onView} query={query} onQuery={setQuery} />}
          {open.length === 0 && <p>{query.trim() ? !all.length && tr('Ничего не нашлось.') : withTasks.length ? tr('Все задачи сделаны.') : tr('Задач пока нет. Добавьте их на вкладке «Задачи» в проекте, и здесь появится общий список по срокам.')}</p>}
        </section>
      )}
      {groups.map(([title, items]) => items.length > 0 && (
          <section className="tile" key={title}>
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
      ))}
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
