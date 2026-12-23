import { useEffect, useState } from 'react'
import { tr } from '../../shared/i18n'
import type { Server, View } from '../../shared/types'
import { Modal } from './forms'

/** Бесплатный проект Supabase засыпает через неделю без запросов. Здесь выбирают, кто будет его будить */
export function KeepAwake({ awake, onClose, onDone }: { awake: View['awake']; onClose(): void; onDone(awake: View['awake']): Promise<void> }) {
  const old = awake.startsWith('ssh:') ? awake.slice(4) : ''
  const [way, setWay] = useState<'server' | 'claude' | 'own'>(awake === 'claude' || awake === 'own' ? awake : 'server')
  const [servers, setServers] = useState<Server[]>([])
  const [server, setServer] = useState(old)
  const [task, setTask] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    void window.prorab.servers().then(setServers, () => {})
    void window.prorab.pingTask().then(setTask, () => {})
  }, [])
  const option = (id: typeof way, label: string) => <label className="check"><input type="radio" name="way" checked={way === id} onChange={() => setWay(id)} />{label}</label>
  return (
    <Modal
      title={tr('Чтобы база не засыпала')}
      submit={way === 'server' ? tr('Настроить') : tr('Готово')}
      remove={old ? { label: tr('Убрать задание'), confirm: tr('Точно убрать?'), run: async () => { await window.prorab.setCron(old, false); await onDone(''); onClose() } } : undefined}
      onClose={onClose}
      onSubmit={async () => {
        if (way === 'server') await window.prorab.setCron(server, true)
        // Прежний сервер больше не нужен. Если он недоступен, лишний запрос в день не помешает
        if (old && (way !== 'server' || old !== server)) await window.prorab.setCron(old, false).catch(() => {})
        await onDone(way === 'server' ? `ssh:${server}` : way)
        onClose()
      }}
    >
      <p>{tr('Supabase приостанавливает бесплатный проект, если к нему неделю не обращались. Хватит одного запроса в день.')}</p>
      {option('server', tr('Мой сервер, через cron'))}
      {way === 'server' && (
        <label>
          {tr('Сервер')}
          <select value={server} required onChange={(e) => setServer(e.target.value)}>
            <option value="">{tr('Выберите сервер')}</option>
            {servers.map((s) => <option key={s.alias} value={s.alias}>{s.alias}, {s.host}</option>)}
          </select>
          <small>{tr('Prorab сделает пробный запрос и добавит одну строку в crontab. Остальные задания останутся как есть. На сервер попадёт адрес проекта и его открытый ключ.')}</small>
        </label>
      )}
      {option('claude', tr('Ежедневное задание в Claude'))}
      {way === 'claude' && (
        <div className="field">
          <div className="controls">
            <button type="button" className="action" disabled={!task} onClick={() => void window.prorab.copy(task).then(() => setCopied(true))}>{copied ? tr('Скопировано') : tr('Скопировать задание')}</button>
            <button type="button" className="link" onClick={() => void window.prorab.openUrl('https://claude.ai/code')}>{tr('Открыть Claude')}</button>
          </div>
          <small>{tr('Создайте в Claude задание по расписанию, раз в день, и вставьте этот текст. Если Claude напишет, что адрес недоступен, разрешите его в настройках сети этого задания.')}</small>
        </div>
      )}
      {option('own', tr('У меня уже всё настроено'))}
    </Modal>
  )
}
