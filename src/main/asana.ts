import { tr } from '../shared/i18n.ts'
import type { AsanaProject, AsanaTask } from '../shared/types'

const API = 'https://app.asana.com/api/1.0'
type Json = Record<string, any>

/** Asana по личному токену. Пишем туда только отметку «сделано» и комментарии, которые отправил пользователь */
export function createAsana(token: () => string | null) {
  async function request(path: string, key: string, body?: object, method = 'PUT'): Promise<Json> {
    let response: Response
    try {
      response = await fetch(`${API}${path}`, {
        method: body ? method : 'GET',
        headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(body && { 'content-type': 'application/json' }) },
        body: body && JSON.stringify({ data: body }),
        signal: AbortSignal.timeout(20_000),
      })
    } catch {
      throw new Error(tr('{host} не отвечает', { host: 'Asana' }))
    }
    if (response.status === 401) throw new Error(tr('Asana не приняла токен: он неверный или отозван'))
    if (response.status === 403 || response.status === 404) throw new Error(tr('Asana не даёт доступ к этому проекту или задаче'))
    if (response.status === 429) throw new Error(tr('Asana просит подождать, запросов слишком много'))
    if (!response.ok) throw new Error(tr('{host} ответил ошибкой {status}', { host: 'Asana', status: response.status }))
    return (await response.json()) as Json
  }
  const key = () => {
    const saved = token()
    if (!saved) throw new Error(tr('Сначала подключите Asana в «Подключениях»'))
    return saved
  }
  /** ponytail: не больше 1000 записей, дальше понадобится поиск */
  async function all(path: string): Promise<Json[]> {
    const out: Json[] = []
    let offset = ''
    for (let page = 0; page < 10; page++) {
      const { data, next_page } = await request(`${path}&limit=100${offset && `&offset=${encodeURIComponent(offset)}`}`, key())
      out.push(...data)
      offset = next_page?.offset ?? ''
      if (!offset) break
    }
    return out
  }
  const checkId = (id: string) => {
    if (!/^\d+$/.test(id)) throw new Error(tr('Неверный формат данных'))
    return id
  }
  return {
    async check(candidate: string) {
      await request('/users/me', candidate)
    },
    async projects(): Promise<AsanaProject[]> {
      const spaces = await all('/workspaces?opt_fields=name')
      const lists = await Promise.all(spaces.map(async (space) =>
        (await all(`/projects?workspace=${space.gid}&archived=false&opt_fields=name`)).map((p) => ({ id: String(p.gid), name: String(p.name), workspace: String(space.name) }))))
      return lists.flat()
    },
    /** Открытые задачи проекта, при mine только назначенные владельцу токена */
    async tasks(projectId: string, mine: boolean): Promise<AsanaTask[]> {
      const [me, list] = await Promise.all([
        mine ? request('/users/me', key()) : null,
        all(`/tasks?project=${checkId(projectId)}&completed_since=now&opt_fields=name,due_on,completed,assignee`),
      ])
      return list
        .filter((t) => !t.completed && String(t.name).trim() && (!me || t.assignee?.gid === me.data.gid))
        .map((t) => ({ id: String(t.gid), title: String(t.name), due: /^\d{4}-\d\d-\d\d$/.test(t.due_on) ? t.due_on : null }))
    },
    async notes(taskId: string): Promise<{ title: string; notes: string }> {
      const { data } = await request(`/tasks/${checkId(taskId)}?opt_fields=name,notes`, key())
      return { title: String(data.name), notes: String(data.notes ?? '').slice(0, 6000) }
    },
    async comment(taskId: string, text: string) {
      if (!text.trim()) throw new Error(tr('Напишите текст комментария'))
      await request(`/tasks/${checkId(taskId)}/stories`, key(), { text: text.trim() }, 'POST')
    },
    async complete(taskId: string, done: boolean) {
      await request(`/tasks/${checkId(taskId)}`, key(), { completed: done })
    },
  }
}
