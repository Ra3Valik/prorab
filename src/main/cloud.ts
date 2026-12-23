import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { same, type Cloud } from '../shared/cloud.ts'
import { tr } from '../shared/i18n.ts'
import type { CloudAccount, CloudLogin } from '../shared/types'
import type { Secrets } from './secrets.ts'

type Json = Record<string, any>
/** base это облако на момент прошлой синхронизации, с ним сравниваются обе стороны */
type Saved = CloudAccount & { key: string; user: string; base: Cloud | null }

const isCloud = (v: any): v is Cloud =>
  v?.v === 1 && [v.folders, v.projects, v.groups].every((list) => Array.isArray(list) && list.every((x) => typeof x?.id === 'string')) && typeof v.pins === 'object' && v.pins !== null

/** Ключ с полным доступом обходит защиту строк, его в приложении быть не должно */
function assertPublicKey(key: string) {
  const [, payload] = key.split('.')
  let role = ''
  try {
    role = payload ? JSON.parse(Buffer.from(payload, 'base64url').toString()).role : ''
  } catch {
    // Не JWT: ключ нового вида
  }
  if (key.startsWith('sb_secret_') || role === 'service_role') throw new Error(tr('Это секретный ключ с полным доступом. Нужен открытый: publishable или anon'))
  if (!/^[\w.-]{20,1000}$/.test(key)) throw new Error(tr('Это не похоже на ключ Supabase'))
}

/** Учётная запись и синхронизация через Supabase пользователя */
export function createCloud(file: () => string, secrets: Secrets) {
  let access: { token: string; until: number } | null = null
  let refreshing: Promise<string> | null = null

  const read = (): Saved | null => (existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : null)
  const write = (saved: Saved) => {
    writeFileSync(`${file()}.tmp`, JSON.stringify(saved, null, 2), { mode: 0o600 })
    renameSync(`${file()}.tmp`, file())
  }

  async function request(to: { url: string; key: string }, path: string, { token, method = 'GET', body, headers }: { token?: string; method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Json> {
    let response: Response
    try {
      response = await fetch(`${to.url}${path}`, {
        method,
        headers: { apikey: to.key, 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      })
    } catch {
      throw new Error(tr('Облако не отвечает. Проверьте интернет и не стоит ли проект Supabase на паузе'))
    }
    const data = (await response.json().catch(() => ({}))) as Json
    if (response.ok) return data
    const code = String(data.error_code ?? data.code ?? '')
    if (code === 'invalid_credentials') throw new Error(tr('Неверная почта или пароль'))
    if (code === 'email_not_confirmed') throw new Error(tr('Почта ещё не подтверждена. Откройте письмо от Supabase и войдите снова'))
    if (code === 'PGRST205' || code === '42P01') throw new Error(tr('В проекте Supabase нет таблицы Prorab. Выполните SQL из окна подключения'))
    if (response.status >= 500) throw new Error(tr('Облако не отвечает. Проверьте интернет и не стоит ли проект Supabase на паузе'))
    throw new Error(tr('Supabase ответил: {text}', { text: String(data.msg ?? data.message ?? data.error_description ?? response.status).slice(0, 200) }))
  }

  function keep(session: Json) {
    access = { token: String(session.access_token), until: Date.now() + (Number(session.expires_in) - 60) * 1000 }
    // Ключ обновления одноразовый, новый нужно сохранить сразу
    secrets.set('cloud', String(session.refresh_token))
    return access.token
  }

  function token(saved: Saved): Promise<string> {
    if (access && access.until > Date.now()) return Promise.resolve(access.token)
    return (refreshing ??= (async () => {
      const refresh = secrets.get('cloud')
      if (!refresh) throw new Error(tr('Войдите в облако заново'))
      try {
        return keep(await request(saved, '/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refresh } }))
      } catch (e) {
        // Сеть вернётся, а отозванный вход сам не починится
        if (!(e as Error).message.startsWith('Supabase')) throw e
        secrets.set('cloud', null)
        throw new Error(tr('Войдите в облако заново'))
      }
    })().finally(() => (refreshing = null)))
  }

  const current = () => {
    const saved = read()
    if (!saved) throw new Error(tr('Облако не подключено'))
    return saved
  }

  return {
    /** Адрес и открытый ключ для запроса, который будит базу */
    ping() {
      const { url, key } = current()
      return { url, key }
    },
    account(): CloudAccount | null {
      const saved = read()
      return saved && { url: saved.url, email: saved.email, at: saved.at }
    },
    /** false: аккаунт создан, но сначала нужно подтвердить почту */
    async connect({ url, key, email, password, create }: CloudLogin): Promise<boolean> {
      const base = String(url).trim().replace(/\/+$/, '')
      if (!/^https:\/\/[\w.-]+(:\d+)?$/.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) throw new Error(tr('Нужен адрес вида https://xxxx.supabase.co'))
      const to = { url: base, key: String(key).trim() }
      assertPublicKey(to.key)
      const body = { email: String(email).trim(), password: String(password) }
      const session = await request(to, create ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password', { method: 'POST', body })
      if (!session.access_token) return false
      const bearer = String(session.access_token)
      // Таблицу проверяем сразу, чтобы не сообщать об ошибке позже
      await request(to, '/rest/v1/prorab?select=rev', { token: bearer })
      keep(session)
      const old = read()
      const user = String(session.user.id)
      write({ ...to, user, email: body.email, at: null, base: old?.url === base && old.user === user ? old.base : null })
      return true
    },
    disconnect() {
      access = null
      secrets.set('cloud', null)
      rmSync(file(), { force: true })
    },
    async pull(): Promise<{ base: Cloud | null; remote: Cloud | null; rev: number }> {
      const saved = current()
      const rows = (await request(saved, '/rest/v1/prorab?select=data,rev', { token: await token(saved) })) as unknown as { data: unknown; rev: number }[]
      const row = rows[0]
      if (row && !isCloud(row.data)) throw new Error(tr('Данные в облаке записала более новая версия Prorab. Обновите приложение'))
      return { base: saved.base, remote: (row?.data as Cloud | undefined) ?? null, rev: row?.rev ?? 0 }
    },
    /** remote уже внесён в местный список. false, если другое устройство успело записать раньше */
    async push(data: Cloud, remote: Cloud | null, rev: number): Promise<boolean> {
      const saved = current()
      const done = (base: Cloud | null, at = saved.at) => write({ ...current(), base, at })
      if (remote) done(remote)
      if (remote && same(data, remote)) {
        done(remote, Date.now())
        return true
      }
      const bearer = await token(saved)
      const headers = { prefer: 'return=representation' }
      const row = { data, rev: rev + 1, updated_at: new Date().toISOString() }
      try {
        const rows = (await (remote
          ? request(saved, `/rest/v1/prorab?user_id=eq.${saved.user}&rev=eq.${rev}`, { method: 'PATCH', token: bearer, headers, body: row })
          : request(saved, '/rest/v1/prorab', { method: 'POST', token: bearer, headers, body: row }))) as unknown as unknown[]
        if (!rows.length) return false
      } catch (e) {
        // Первую запись одновременно сделали два устройства
        if (!remote && /duplicate/i.test((e as Error).message)) return false
        throw e
      }
      done(data, Date.now())
      return true
    },
  }
}
