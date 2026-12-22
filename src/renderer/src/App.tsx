import { useEffect, useRef, useState } from 'react'
import type { Folder, Project, Store } from '../../shared/types'
import { FolderForm, ProjectForm } from './forms'
import { ProjectView } from './ProjectView'

type Dialog = { kind: 'project'; project: Project; isNew: boolean } | { kind: 'folder'; folder: Folder; isNew: boolean }

const errorText = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '\w+': (Error: )?/, '')

export function App() {
  const [store, setStore] = useState<Store | null>(null)
  const [folderId, setFolderId] = useState<string | null>(null)
  const [tag, setTag] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [error, setError] = useState('')
  const search = useRef<HTMLInputElement>(null)

  const fail = (e: unknown) => setError(errorText(e))

  useEffect(() => {
    window.prorab.load().then(setStore, fail)
  }, [])

  const projects = store?.projects ?? []
  const folders = store?.folders ?? []
  const needle = query.trim().toLowerCase()
  const inFolder = projects.filter((p) => !folderId || p.folderId === folderId)
  const tags = [...new Set(inFolder.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b, 'ru'))
  const activeTag = tag && tags.includes(tag) ? tag : null
  const visible = inFolder
    .filter((p) => !activeTag || p.tags.includes(activeTag))
    .filter((p) => [p.name, p.description, p.path, ...p.tags].some((s) => s.toLowerCase().includes(needle)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  const selected = visible.find((p) => p.id === selectedId) ?? visible[0]

  async function save(next: Store) {
    await window.prorab.save(next)
    setStore(next)
  }

  async function addProject() {
    try {
      const path = await window.prorab.pickFolder()
      if (!path) return
      const known = projects.find((p) => p.path.toLowerCase() === path.toLowerCase())
      if (known) {
        reveal(known)
        return setError(`Эта папка уже добавлена: ${known.name}`)
      }
      const found = await window.prorab.inspect(path)
      const project: Project = {
        id: crypto.randomUUID(),
        name: path.split(/[\\/]/).filter(Boolean).pop() ?? path,
        description: found.description,
        path,
        folderId,
        tags: found.tags,
        localUrl: '',
        stagingUrl: '',
      }
      setDialog({ kind: 'project', project, isNew: true })
    } catch (e) {
      fail(e)
    }
  }

  function reveal(project: Project) {
    setFolderId(null)
    setTag(null)
    setQuery('')
    setSelectedId(project.id)
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (dialog || !store) return
      if (e.altKey && /^Digit[1-9]$/.test(e.code)) {
        const index = Number(e.code.slice(5)) - 1
        if (index > folders.length) return
        e.preventDefault()
        return setFolderId(index ? folders[index - 1]!.id : null)
      }
      const typing = (e.target as HTMLElement).matches('input, textarea, select')
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const inSearch = e.target === search.current
      if (inSearch && e.key === 'Escape') {
        setQuery('')
        return search.current?.blur()
      }
      // e.code, чтобы клавиши работали и в русской раскладке
      const down = e.key === 'ArrowDown' || (!typing && e.code === 'KeyJ')
      const up = e.key === 'ArrowUp' || (!typing && e.code === 'KeyK')
      if ((down || up) && (!typing || inSearch) && visible.length) {
        e.preventDefault()
        const index = visible.indexOf(selected!) + (down ? 1 : -1)
        const next = visible[Math.min(Math.max(index, 0), visible.length - 1)]!
        setSelectedId(next.id)
        document.getElementById(`p-${next.id}`)?.scrollIntoView({ block: 'nearest' })
      } else if (!typing && e.code === 'Slash') {
        e.preventDefault()
        search.current?.focus()
      } else if (!typing && e.code === 'KeyN') {
        e.preventDefault()
        void addProject()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!store) return <p className="boot">{error || 'Читаю список проектов…'}</p>

  const folder = folders.find((f) => f.id === folderId)

  return (
    <div className="desktop">
      <header className="bar">
        <nav aria-label="Папки">
          <button aria-current={!folder} onClick={() => setFolderId(null)} title="Alt+1">
            Все <small>{projects.length}</small>
          </button>
          {folders.map((f, i) => (
            <button
              key={f.id}
              aria-current={f === folder}
              onClick={() => setFolderId(f.id)}
              title={i < 8 ? `Alt+${i + 2}` : undefined}
              style={{ '--c': f.color } as React.CSSProperties}
            >
              {f.name} <small>{projects.filter((p) => p.folderId === f.id).length}</small>
            </button>
          ))}
        </nav>
        {folder && (
          <button className="quiet" onClick={() => setDialog({ kind: 'folder', folder, isNew: false })}>
            Изменить папку
          </button>
        )}
        <button
          className="quiet"
          onClick={() => setDialog({ kind: 'folder', folder: { id: crypto.randomUUID(), name: '', color: '#42B3C2' }, isNew: true })}
        >
          Новая папка
        </button>
        <button className="primary" onClick={addProject}>Добавить проект</button>
      </header>

      {error && (
        <p className="error" role="alert">
          {error} <button className="quiet" onClick={() => setError('')}>Закрыть</button>
        </p>
      )}

      {projects.length === 0 ? (
        <main className="tile welcome">
          <h1>Пока пусто</h1>
          <p>Укажите папку проекта на диске. Прораб определит стек, найдёт README и git, а в самой папке ничего не изменит.</p>
          <p>Проекты из WSL лежат в <code>\\wsl.localhost</code>, их можно добавить так же.</p>
          <button className="primary" onClick={addProject}>Добавить проект</button>
        </main>
      ) : (
        <div className="tiles">
          <section className="tile list">
            <h2>Проекты</h2>
            <input
              ref={search}
              type="search"
              placeholder="Поиск"
              aria-label="Поиск по проектам"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {tags.length > 0 && (
              <div className="tags" role="group" aria-label="Теги">
                {tags.map((t) => (
                  <button key={t} aria-pressed={t === activeTag} onClick={() => setTag(t === activeTag ? null : t)}>{t}</button>
                ))}
              </div>
            )}
            <ul>
              {visible.map((p) => (
                <li key={p.id}>
                  <button
                    id={`p-${p.id}`}
                    aria-current={p === selected}
                    onClick={() => setSelectedId(p.id)}
                    style={{ '--c': folders.find((f) => f.id === p.folderId)?.color } as React.CSSProperties}
                  >
                    <b>{p.name}</b>
                    <span>{p.description || p.path}</span>
                  </button>
                </li>
              ))}
            </ul>
            {visible.length === 0 && (
              <p className="none">
                {needle || activeTag ? 'Ничего не нашлось. Измените поиск или снимите тег.' : 'В этой папке нет проектов.'}
              </p>
            )}
            <footer><kbd>j</kbd><kbd>k</kbd> выбор <kbd>/</kbd> поиск <kbd>n</kbd> новый</footer>
          </section>
          {selected ? (
            <ProjectView
              key={selected.id + selected.path}
              project={selected}
              folder={folders.find((f) => f.id === selected.folderId)}
              onEdit={() => setDialog({ kind: 'project', project: selected, isNew: false })}
              onError={fail}
            />
          ) : (
            <div />
          )}
        </div>
      )}

      {dialog?.kind === 'project' && (
        <ProjectForm
          {...dialog}
          folders={folders}
          knownTags={[...new Set(projects.flatMap((p) => p.tags))]}
          onClose={() => setDialog(null)}
          onSave={async (project) => {
            await save({ ...store, projects: [...projects.filter((p) => p.id !== project.id), project] })
            if (dialog.isNew) reveal(project)
            setDialog(null)
          }}
          onRemove={async () => {
            await save({ ...store, projects: projects.filter((p) => p.id !== dialog.project.id) })
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'folder' && (
        <FolderForm
          {...dialog}
          onClose={() => setDialog(null)}
          onSave={async (f) => {
            await save({ ...store, folders: dialog.isNew ? [...folders, f] : folders.map((x) => (x.id === f.id ? f : x)) })
            setFolderId(f.id)
            setDialog(null)
          }}
          onRemove={async () => {
            const { id } = dialog.folder
            await save({
              ...store,
              folders: folders.filter((f) => f.id !== id),
              projects: projects.map((p) => (p.folderId === id ? { ...p, folderId: null } : p)),
            })
            setFolderId(null)
            setDialog(null)
          }}
        />
      )}
    </div>
  )
}
