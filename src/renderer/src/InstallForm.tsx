import { useState } from 'react'
import { tr } from '../../shared/i18n'
import type { Project } from '../../shared/types'
import { Modal } from './forms'

/** Ставит на этот компьютер проект, который добавили на другом */
export function InstallForm(props: { project: Project; dir: string; onClose(): void; onDone(path: string, dir: string): Promise<void> }) {
  const [dir, setDir] = useState(props.dir)
  const pick = () => window.prorab.pickFolder().then((path) => path && setDir(path))
  return (
    <Modal
      title={tr('Установить проект')}
      submit={dir ? tr('Скачать сюда') : tr('Выбрать папку')}
      submitting={dir ? tr('Скачиваю…') : undefined}
      onClose={props.onClose}
      onSubmit={async () => {
        if (!dir) return void (await pick())
        await props.onDone(await window.prorab.install(props.project.id, dir), dir)
      }}
    >
      <p>{tr('Prorab скачает {repo} и покажет, что README говорит об установке. Сами команды без вас не запустятся.', { repo: props.project.repo.replace(/^https?:\/\//, '') })}</p>
      {dir && (
        <div className="field">
          {tr('Папка для проектов')}
          <div className="path"><code>{dir}</code><button type="button" className="quiet" onClick={() => void pick()}>{tr('Выбрать другую')}</button></div>
        </div>
      )}
    </Modal>
  )
}
