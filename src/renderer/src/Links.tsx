import dagre from '@dagrejs/dagre'
import { useMemo, useState } from 'react'
import { tr } from '../../shared/i18n'
import type { Folder, Graph, Group, Project, Run } from '../../shared/types'
import { Spinner, toast, track } from './feedback'
import { Modal } from './forms'

const HEIGHT = 34
const width = (name: string) => Math.max(90, name.length * 8.5 + 26)

type Box = { id: string; name: string; external: boolean; color?: string }

function Diagram(props: { boxes: Box[]; graph: Graph; selected: string | null; onSelect(id: string | null): void }) {
  const { boxes, graph, selected, onSelect } = props
  const layout = useMemo(() => {
    const g = new dagre.graphlib.Graph()
    g.setGraph({ rankdir: 'LR', nodesep: 16, ranksep: 90, marginx: 12, marginy: 12 })
    g.setDefaultEdgeLabel(() => ({}))
    for (const b of boxes) g.setNode(b.id, { width: width(b.name), height: HEIGHT })
    for (const e of graph.edges) g.setEdge(e.from, e.to)
    dagre.layout(g)
    return g
  }, [boxes, graph])
  // Линии могут выходить за рамку, которую dagre посчитал по блокам
  const points = [...boxes.map((b) => layout.node(b.id)).flatMap((n) => [{ x: n.x - n.width / 2, y: n.y - n.height / 2 }, { x: n.x + n.width / 2, y: n.y + n.height / 2 }]), ...graph.edges.flatMap((e) => layout.edge(e.from, e.to).points)]
  const left = Math.min(...points.map((p) => p.x)) - 10
  const top = Math.min(...points.map((p) => p.y)) - 10
  const size = { width: Math.max(...points.map((p) => p.x)) + 10 - left, height: Math.max(...points.map((p) => p.y)) + 10 - top }
  const near = (id: string) => !selected || id === selected || graph.edges.some((e) => (e.from === selected && e.to === id) || (e.to === selected && e.from === id))
  const curve = (points: { x: number; y: number }[]) => {
    const [first, ...rest] = points
    const last = rest.at(-1)!
    const middle = rest.slice(0, -1).map((p, i) => {
      const next = rest[i + 1]!
      return i === rest.length - 2 ? `${p.x},${p.y} ${last.x},${last.y}` : `${p.x},${p.y} ${(p.x + next.x) / 2},${(p.y + next.y) / 2}`
    })
    return `M${first!.x},${first!.y}${middle.length ? middle.map((m) => `Q${m}`).join('') : `L${last.x},${last.y}`}`
  }

  return (
    <div className="diagram" onClick={() => onSelect(null)}>
      <svg viewBox={`${left} ${top} ${size.width} ${size.height}`} style={{ maxWidth: size.width * 1.25, minWidth: size.width * 0.7 }} role="group" aria-label={tr('Схема связей')}>
        <defs>
          <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0 0L8 4L0 8z" fill="context-stroke" />
          </marker>
        </defs>
        {graph.edges.map((e) => (
          <path
            key={`${e.from} ${e.to}`}
            className={`edge ${e.source} ${selected && e.from !== selected && e.to !== selected ? 'faded' : ''} ${selected && (e.from === selected || e.to === selected) ? 'lit' : ''}`}
            d={curve(layout.edge(e.from, e.to).points)}
            markerEnd="url(#arrow)"
          >
            <title>{e.label}</title>
          </path>
        ))}
        {boxes.map((b) => {
          const { x, y } = layout.node(b.id)
          const w = width(b.name)
          return (
            <g
              key={b.id}
              className={`node ${b.external ? 'external' : ''} ${near(b.id) ? '' : 'faded'}`}
              style={{ '--c': b.color } as React.CSSProperties}
              transform={`translate(${x - w / 2} ${y - HEIGHT / 2})`}
              role="button"
              tabIndex={0}
              aria-pressed={b.id === selected}
              aria-label={b.name}
              onClick={(e) => { e.stopPropagation(); onSelect(b.id === selected ? null : b.id) }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(b.id === selected ? null : b.id) } }}
            >
              <rect width={w} height={HEIGHT} />
              <text x={w / 2} y={HEIGHT / 2 + 5} textAnchor="middle">{b.name}</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export function Links(props: {
  groups: Group[]
  projects: Project[]
  folders: Folder[]
  initial: string | null
  onSave(change: (groups: Group[]) => Group[], added?: Project[]): Promise<void>
  runs: Run[]
  onStart(group: Group): void
  onOpen(project: Project): void
  onError(e: unknown): void
}) {
  const { groups, projects, folders, onError } = props
  const [groupId, setGroupId] = useState(props.initial)
  const [selected, setSelected] = useState<string | null>(null)
  const [form, setForm] = useState<Group | 'ai' | null>(null)
  const [outside, setOutside] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [ai, setAi] = useState(false)
  const group = groups.find((g) => g.id === groupId) ?? groups[0]

  const members = projects.filter((p) => group?.projectIds.includes(p.id))
  const external = group?.graph?.nodes.filter((n) => n.id.startsWith('ext:')) ?? []
  const { boxes, graph, lonely, notes } = useMemo(() => {
    const ids = new Set(members.map((p) => p.id))
    const extra = outside ? external : []
    for (const n of extra) ids.add(n.id)
    // Проект могли убрать из группы уже после анализа
    const edges = group?.graph?.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) ?? []
    const used = new Set(edges.flatMap((e) => [e.from, e.to]))
    return {
      graph: { ...(group?.graph ?? { nodes: [], summary: '', ai: false, at: 0 }), edges },
      boxes: [
        ...members.filter((p) => used.has(p.id)).map((p) => ({ id: p.id, name: p.name, external: false, color: folders.find((f) => f.id === p.folderId)?.color })),
        ...extra.filter((n) => used.has(n.id)).map((n) => ({ id: n.id, name: n.name, external: true })),
      ] as Box[],
      lonely: members.filter((p) => !used.has(p.id)),
      notes: new Map(group?.graph?.nodes.map((n) => [n.id, n.note])),
    }
  }, [group, projects, outside])

  const working = props.runs.filter((r) => r.running && members.some((p) => p.id === r.projectId))
  const nameOf = (id: string) => boxes.find((b) => b.id === id)?.name ?? id
  const chosen = projects.find((p) => p.id === selected)
  const shown = graph.edges.filter((e) => !selected || e.from === selected || e.to === selected)

  async function analyze(target: Group, ai: boolean, added: Project[] = []) {
    setBusy(target.id)
    setAi(ai)
    setSelected(null)
    try {
      // Новые проекты сначала сохраняем, иначе главный процесс их не найдёт
      await props.onSave((old) => (old.some((g) => g.id === target.id) ? old.map((g) => (g.id === target.id ? target : g)) : [...old, target]), added)
      const next = await track(window.prorab.buildGraph(target.projectIds, ai))
      await props.onSave((old) => old.map((g) => (g.id === target.id ? { ...g, graph: next } : g)))
      toast(tr('Схема связей «{name}» готова', { name: target.name }))
    } catch (e) {
      onError(e)
    } finally {
      setBusy(null)
    }
  }

  const create = () => setForm({ id: crypto.randomUUID(), name: '', projectIds: [], graph: null })

  return (
    <main className="links">
      <section className="tile">
        <h2>{tr('Связи')}</h2>
        {groups.length === 0 ? (
          <>
            <p>{tr('Соберите связанные проекты в группу, например все части одной экосистемы. Prorab найдёт, кто от кого зависит, и нарисует схему.')}</p>
            <button className="primary" onClick={create}>{tr('Создать группу')}</button>
          </>
        ) : (
          <div className="groups">
            <div className="tags" role="group" aria-label={tr('Группы')}>
              {groups.map((g) => (
                <button key={g.id} aria-pressed={g === group} onClick={() => { setGroupId(g.id); setSelected(null) }}>{g.name}</button>
              ))}
            </div>
            <button className="quiet" onClick={create}>{tr('Новая группа')}</button>
            <span className="space" />
            {group && (
              <>
                <button className="quiet" onClick={() => setForm(group)}>{tr('Изменить группу')}</button>
                <button className="action" disabled={!!busy} aria-busy={!!busy && !ai} onClick={() => void analyze(group, false)}>{tr('Найти по коду')}</button>
                <button className="primary" disabled={!!busy} aria-busy={!!busy && ai} onClick={() => (group.graph?.ai ? void analyze(group, true) : setForm('ai'))}>{tr('Разобрать с Claude')}</button>
              </>
            )}
          </div>
        )}
        {busy && <p role="status"><Spinner />{tr('Разбираю проекты. С Claude это может занять пару минут, окно можно не закрывать и работать дальше.')}</p>}
        {!busy && graph.summary && <p className="summary">{graph.summary}</p>}
      </section>

      {group && !busy && (
        <section className="tile map">
          <h2>{group.name}</h2>
          {external.length > 0 && (
            <button className="quiet" aria-pressed={outside} onClick={() => { setOutside(!outside); setSelected(null) }}>
              {outside ? tr('Скрыть внешние системы') : tr('Показать внешние системы ({count})', { count: external.length })}
            </button>
          )}
          {boxes.length > 0 ? (
            <Diagram boxes={boxes} graph={graph} selected={selected} onSelect={setSelected} />
          ) : (
            <p>{tr('Связей по коду не видно. Попробуйте разобрать с Claude: он читает README и сопоставляет описания.')}</p>
          )}
          {boxes.length > 0 && (
            <footer>
              <span className="legend">{tr('найдено по коду')}</span>
              {graph.ai && <span className="legend ai">{tr('предположил Claude')}</span>}
              <span>{tr('Стрелка идёт к тому, от кого проект зависит.')}</span>
            </footer>
          )}
          {lonely.length > 0 && <p>{tr('Без связей с другими проектами: {names}', { names: lonely.map((p) => p.name).join(', ') })}</p>}
        </section>
      )}

      {group && members.some((p) => p.path) && (
        <section className="tile">
          <h2>{tr('Запуск')}</h2>
          <div className="groups">
            <button className="primary" onClick={() => props.onStart(group)}>{tr('Запустить все')}</button>
            {working.length > 0 && (
              <button className="action" onClick={() => void track(Promise.all(working.map((r) => window.prorab.stop(r.projectId, r.command)))).then(() => toast(tr('Всё остановлено')), onError)}>{tr('Остановить все ({count})', { count: working.length })}</button>
            )}
          </div>
          {working.length > 0 && (
            <ul className="rows">
              {working.map((r) => (
                <li key={r.projectId + r.command}>
                  <div><b>{members.find((p) => p.id === r.projectId)?.name}</b><span>{r.command}</span></div>
                  {r.url && <button className="link" onClick={() => window.prorab.openUrl(r.url!).catch(onError)}>{r.url.replace(/^https?:\/\//, '')}</button>}
                </li>
              ))}
            </ul>
          )}
          <p>{tr('Сначала запускаются проекты, от которых зависят другие.')}</p>
        </section>
      )}

      {group && !busy && shown.length > 0 && (
        <section className="tile">
          <h2>{selected ? nameOf(selected) : tr('Все связи')}</h2>
          {selected && notes.get(selected) && <p>{notes.get(selected)}</p>}
          {chosen && <button className="action" onClick={() => props.onOpen(chosen)}>{tr('Открыть проект')}</button>}
          <ul className="rows">
            {shown.map((e) => (
              <li key={`${e.from} ${e.to}`}>
                <div><b>{nameOf(e.from)} → {nameOf(e.to)}</b><span>{e.label}{e.source === 'ai' && `, ${tr('предположил Claude')}`}</span></div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {form === 'ai' && group && (
        <Modal title={tr('Разобрать с Claude')} submit={tr('Отправить')} onClose={() => setForm(null)} onSubmit={async () => { setForm(null); void analyze(group, true) }}>
          <p>{tr('Prorab передаст в ваш Claude Code названия и стек проектов, начало README и ARCHITECTURE.md, имена переменных из .env.example и compose, адреса серверов из них и списки пакетов.')}</p>
          <p>{tr('Код, файлы .env и значения переменных не передаются. Запрос расходует лимит вашей подписки Claude.')}</p>
        </Modal>
      )}
      {form && form !== 'ai' && (
        <GroupForm
          group={form}
          isNew={!groups.some((g) => g.id === form.id)}
          projects={projects}
          folders={folders}
          onClose={() => setForm(null)}
          onRemove={async () => { await props.onSave((old) => old.filter((g) => g.id !== form.id)); setForm(null); toast(tr('Группа удалена')) }}
          onSave={async (next, added) => {
            setForm(null)
            setGroupId(next.id)
            void analyze(next, false, added)
          }}
        />
      )}
    </main>
  )
}

/** Проект с тем, что Prorab нашёл в папке сам */
export async function newProject(path: string, folderId: string | null): Promise<{ project: Project; summary: string }> {
  const found = await window.prorab.inspect(path)
  return {
    summary: found.summary,
    project: {
      id: crypto.randomUUID(),
      name: path.split(/[\\/]/).filter(Boolean).pop() ?? path,
      description: found.description || found.summary,
      path,
      folderId,
      tags: found.tags,
      localUrl: '',
      stagingUrl: '',
      telegram: found.telegram,
      commands: [],
      trusted: false,
      needs: found.needs,
      tasks: [],
      features: '',
      placed: true,
      repo: found.remote ?? '',
      staging: null,
      asana: null,
    },
  }
}

function GroupForm(props: {
  group: Group
  isNew: boolean
  projects: Project[]
  folders: Folder[]
  onClose(): void
  onSave(group: Group, added: Project[]): Promise<void>
  onRemove(): Promise<void>
}) {
  const { projects, folders } = props
  const [name, setName] = useState(props.group.name)
  const [ids, setIds] = useState(props.group.projectIds)
  const [paths, setPaths] = useState<string[]>([])
  const [chosen, setChosen] = useState<string[]>([])
  const [folderId, setFolderId] = useState('')
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const known = (path: string) => projects.find((p) => p.path.toLowerCase() === path.toLowerCase())

  async function find() {
    const found = await track(window.prorab.findProjects())
    if (!found.length) return
    setIds((old) => [...new Set([...old, ...found.map((p) => known(p)?.id).filter((id) => id !== undefined)])])
    const fresh = found.filter((p) => !known(p) && !paths.includes(p))
    setPaths([...paths, ...fresh])
    setChosen([...chosen, ...fresh])
    if (!name) setName(found[0]!.split(/[\\/]/).at(-2) ?? '')
  }

  return (
    <Modal
      title={props.isNew ? tr('Новая группа') : tr('Изменить группу')}
      submit={props.isNew ? tr('Создать группу') : tr('Сохранить')}
      submitting={tr('Сохраняю…')}
      remove={props.isNew ? undefined : { label: tr('Удалить группу'), confirm: tr('Точно удалить? Проекты останутся'), run: props.onRemove }}
      onClose={props.onClose}
      onSubmit={async () => {
        if (ids.length + chosen.length < 2) throw new Error(tr('Выберите хотя бы два проекта'))
        const added = (await Promise.all(chosen.map((path) => newProject(path, folderId || null)))).map((x) => x.project)
        await props.onSave({ ...props.group, name: name.trim(), projectIds: [...ids, ...added.map((p) => p.id)] }, added)
      }}
    >
      <label>{tr('Название')}<input value={name} required pattern=".*\S.*" autoFocus onChange={(e) => setName(e.target.value)} /></label>
      {projects.length > 0 && (
        <fieldset className="checks">
          <legend>{tr('Проекты')}</legend>
          {projects.map((p) => (
            <label key={p.id}><input type="checkbox" checked={ids.includes(p.id)} onChange={() => setIds(toggle(ids, p.id))} />{p.name}</label>
          ))}
        </fieldset>
      )}
      {paths.length > 0 && (
        <>
          <fieldset className="checks">
            <legend>{tr('Новые проекты с диска')}</legend>
            {paths.map((p) => (
              <label key={p} title={p}><input type="checkbox" checked={chosen.includes(p)} onChange={() => setChosen(toggle(chosen, p))} />{p.split(/[\\/]/).pop()}</label>
            ))}
          </fieldset>
          <label>
            {tr('Положить новые в папку')}
            <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
              <option value="">{tr('Без папки')}</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
        </>
      )}
      <button type="button" className="action from-disk" onClick={() => void find()}>{tr('Добавить проекты с диска…')}</button>
    </Modal>
  )
}
