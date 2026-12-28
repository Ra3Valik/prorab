import { useEffect, useState } from 'react'
import crane from '../../../build/icon.svg?inline'
import { tr } from '../../shared/i18n'
import type { Project } from '../../shared/types'
import { errorText, Modal } from './forms'
import { initials } from './Layout'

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

/** Из облака могла прийти и обычная ссылка, а картинка с чужого сайта выдала бы, что вы открыли проект */
const isArt = (art: string | undefined): art is string => /^data:image\/(png|svg\+xml);base64,/.test(art ?? '')

/** Рисунок символами из того же поля, без него кран */
const textOf = (art: string | undefined) => (art?.startsWith('text:') ? art.slice(5) : CRANE)
const Drawn = ({ art, alt }: { art: string | undefined; alt: string }) => (isArt(art) ? <img src={art} alt={alt} /> : <pre aria-hidden="true">{textOf(art)}</pre>)

/** Кран для Prorab не заглушка, а его собственный значок */
const isProrab = ({ name, repo }: Project) => /^prorab$/i.test(name.trim()) || /ra3valik\/prorab(\.git)?\/?$/i.test(repo)

/** Значок в свёрнутом списке: своя картинка или рисунок символами, без них буквы */
export function Thumb({ project }: { project: Project }) {
  const { art, name } = project
  if (art?.startsWith('text:')) {
    const lines = textOf(art).split('\n')
    // Через viewBox рисунок любого размера вписывается в значок целиком
    return (
      <svg viewBox={`0 0 ${Math.max(...lines.map((l) => l.length)) * 6} ${lines.length * 12}`}>
        {lines.map((l, i) => <text key={i} y={i * 12 + 9}>{l}</text>)}
      </svg>
    )
  }
  if (isArt(art)) return <img src={art} alt="" />
  return isProrab(project) ? <img src={crane} alt="" /> : initials(name)
}

/** Картинка проекта: своя или кран */
export function Art({ project, onArt }: { project: Project; onArt(art: string): Promise<void> }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="art" aria-label={tr('Картинка проекта')} title={tr('Сменить картинку')} onClick={() => setOpen(true)}>
        <Drawn art={project.art} alt="" />
      </button>
      {open && <ArtForm project={project} onClose={() => setOpen(false)} onArt={onArt} />}
    </>
  )
}

function ArtForm({ project, onClose, onArt }: { project: Project; onClose(): void; onArt(art: string): Promise<void> }) {
  const [art, setArt] = useState(project.art ?? '')
  const [text, setText] = useState(project.art?.startsWith('text:') ?? false)
  const [logo, setLogo] = useState<string | null>(null)
  const [wish, setWish] = useState('')
  const [drawing, setDrawing] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => void window.prorab.projectLogo(project.id).then(setLogo, () => {}), [])
  const take = (work: Promise<string | null>) => {
    setProblem('')
    return work.then((next) => next && setArt(next), (e) => setProblem(errorText(e)))
  }
  return (
    <Modal title={tr('Картинка проекта')} submit={tr('Сохранить')} onClose={onClose} onSubmit={async () => { await onArt(art); onClose() }}>
      <div className="art-preview"><Drawn art={art} alt={tr('Выбранная картинка')} /></div>
      <div className="controls">
        {logo && <button type="button" className="action" onClick={() => setArt(logo)}>{tr('Логотип из проекта')}</button>}
        <button type="button" className="action" onClick={() => void take(window.prorab.pickLogo())}>{tr('Выбрать файл')}</button>
        {art && <button type="button" className="quiet" onClick={() => setArt('')}>{tr('Вернуть кран')}</button>}
      </div>
      <label>
        {tr('Как рисовать')}
        <select value={text ? 'text' : 'svg'} onChange={(e) => setText(e.target.value === 'text')}>
          <option value="svg">{tr('Цветная картинка')}</option>
          <option value="text">{tr('Символами, как кран')}</option>
        </select>
      </label>
      <label>
        {tr('Пожелания к рисунку')}
        <input value={wish} maxLength={300} placeholder={tr('Например: велосипед, две линии, без текста')} onChange={(e) => setWish(e.target.value)} />
        <small>{logo ? tr('Claude нарисует картинку по мотивам логотипа из проекта. Он получит логотип, название и описание.') : tr('Логотипа в проекте нет, поэтому Claude придумает его сам по названию и описанию.')}</small>
      </label>
      <button type="button" className="action" disabled={drawing} onClick={() => { setDrawing(true); void take(window.prorab.drawLogo(project.id, logo, wish, text)).finally(() => setDrawing(false)) }}>
        {drawing ? tr('Claude рисует…') : tr('Нарисовать с Claude')}
      </button>
      {problem && <p className="bad" role="alert">{problem}</p>}
    </Modal>
  )
}
