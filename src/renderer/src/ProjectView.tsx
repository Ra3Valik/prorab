import { useEffect, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Folder, Inspection, Project } from '../../shared/types'

const CRANE = String.raw`
     _|\____________
 ___/_|_\__________/
|##|  |X|       |
      |X|       |
      |X|      _|_
      |X|     |###|
      |X|
  ____|X|____
 /___________\ `.slice(1)

function draftReadme(project: Project, found: Inspection): string {
  const old = found.readme?.text.trim() || `# ${project.name}\n\n${project.description || 'Что делает проект и для кого он.'}`
  const sections = [
    ['Стек', found.stack.map((s) => `- ${s}`).join('\n')],
    ['Установка', 'Что нужно установить и какие команды выполнить.'],
    ['Запуск', 'Как запустить проект локально.'],
    ['Тесты', 'Как проверить, что всё работает.'],
  ] as const
  const missing = sections.filter(([title, body]) => body && !old.toLowerCase().includes(`# ${title.toLowerCase()}`))
  return [old, ...missing.map(([title, body]) => `## ${title}\n\n${body}`)].join('\n\n') + '\n'
}

export function ProjectView(props: {
  project: Project
  folder: Folder | undefined
  onEdit(): void
  onError(e: unknown): void
}) {
  const { project, folder, onEdit, onError } = props
  const [found, setFound] = useState<Inspection | null>(null)
  const [draft, setDraft] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    const refresh = () => window.prorab.inspect(project.path).then((r) => live && setFound(r), onError)
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      live = false
      window.removeEventListener('focus', refresh)
    }
  }, [project.path])

  const link = (url: string) => (
    <a href={url} onClick={(e) => { e.preventDefault(); window.prorab.openUrl(url).catch(onError) }}>
      {url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
    </a>
  )
  const unset = <button className="link" onClick={onEdit}>указать</button>

  async function saveReadme() {
    try {
      await window.prorab.writeReadme(project.id, draft!)
      setFound(await window.prorab.inspect(project.path))
      setDraft(null)
    } catch (e) {
      onError(e)
    }
  }

  const readme = found?.readme

  return (
    <div className="stack">
      <section className="tile fetch" style={{ '--c': folder?.color } as React.CSSProperties}>
        <h2>О проекте</h2>
        <pre aria-hidden="true">{CRANE}</pre>
        <div>
          <h1>{project.name}</h1>
          {project.description && <p>{project.description}</p>}
          <dl>
            <dt>Локально</dt><dd>{project.localUrl ? link(project.localUrl) : unset}</dd>
            <dt>Стейджинг</dt><dd>{project.stagingUrl ? link(project.stagingUrl) : unset}</dd>
            <dt>На диске</dt>
            <dd>
              {found && !found.exists ? (
                <span className="bad">{project.path} (папка не найдена, <button className="link" onClick={onEdit}>указать другую</button>)</span>
              ) : (
                <button className="link" onClick={() => window.prorab.openFolder(project.id).catch(onError)}>{project.path}</button>
              )}
            </dd>
            {found?.remote && <><dt>Репозиторий</dt><dd>{link(found.remote)}</dd></>}
            {found?.branch && <><dt>Ветка</dt><dd>{found.branch}</dd></>}
            {!!found?.stack.length && <><dt>Стек</dt><dd>{found.stack.join(', ')}</dd></>}
            <dt>Папка</dt><dd>{folder?.name ?? 'без папки'}</dd>
            {project.tags.length > 0 && <><dt>Теги</dt><dd>{project.tags.join(', ')}</dd></>}
          </dl>
        </div>
        <button className="quiet edit" onClick={onEdit}>Изменить</button>
      </section>

      <section className="tile readme">
        <h2>{readme?.file ?? 'README'}</h2>
        {draft !== null ? (
          <div className="editor">
            <textarea aria-label="Текст README" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
            <div className="actions">
              <button className="quiet" onClick={() => setDraft(null)}>Отмена</button>
              <button className="primary" onClick={saveReadme} disabled={!draft.trim()}>Сохранить README</button>
            </div>
          </div>
        ) : (
          <div className="scroll" tabIndex={0}>
            {found?.exists && (!readme || readme.thin) && (
              <div className="offer">
                <p>{readme ? 'README совсем короткий. Можно дополнить его разделами про установку и запуск.' : 'В проекте нет README. Можно начать с заготовки.'}</p>
                <button className="primary" onClick={() => setDraft(draftReadme(project, found))}>
                  {readme ? 'Дополнить README' : 'Создать README'}
                </button>
              </div>
            )}
            {readme && (
              <article>
                <Markdown
                  remarkPlugins={[remarkGfm]}
                  skipHtml
                  components={{
                    a: ({ href, children }) =>
                      href && /^https?:/.test(href) ? (
                        <a href={href} onClick={(e) => { e.preventDefault(); window.prorab.openUrl(href).catch(onError) }}>{children}</a>
                      ) : (
                        <>{children}</>
                      ),
                    img: ({ src, alt }) =>
                      typeof src === 'string' && src.startsWith('https:') ? <img src={src} alt={alt} /> : <i>{alt}</i>,
                  }}
                >
                  {readme.text}
                </Markdown>
              </article>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
