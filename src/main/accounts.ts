import { tr } from '../shared/i18n.ts'
import { safeStorage } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { Account, AccountKind } from '../shared/types'
import { fetchLogin, gitBase, type Credentials } from './git'

/** Лежит отдельно от prorab.json: токены не должны попасть в будущую синхронизацию. */
type Saved = Account & { secret: string }

const read = (file: string): Saved[] => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [])

function write(file: string, accounts: Saved[]) {
  writeFileSync(`${file}.tmp`, JSON.stringify(accounts, null, 2), { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

export const listAccounts = (file: string): Account[] => read(file).map(({ secret: _, ...account }) => account)

export async function addAccount(file: string, kind: AccountKind, host: string, token: string) {
  if (kind !== 'github' && kind !== 'gitlab') throw new Error(tr('Неизвестный тип аккаунта'))
  if (!/^[\w.-]+$/.test(token.trim())) throw new Error(tr('Это не похоже на токен'))
  if (!safeStorage.isEncryptionAvailable()) throw new Error(tr('Система не даёт зашифровать токен, сохранять его открытым нельзя'))
  const credentials: Credentials = { kind, base: gitBase(kind, host), token: token.trim() }
  const login = await fetchLogin(credentials)
  const id = `${credentials.base}/${login}`
  const secret = safeStorage.encryptString(credentials.token).toString('base64')
  write(file, [...read(file).filter((a) => a.id !== id), { id, kind, base: credentials.base, login, secret }])
}

export const removeAccount = (file: string, id: string) => write(file, read(file).filter((a) => a.id !== id))

export function credentials(file: string, id: string): Credentials {
  const account = read(file).find((a) => a.id === id)
  if (!account) throw new Error(tr('Аккаунт не найден'))
  try {
    return { ...account, token: safeStorage.decryptString(Buffer.from(account.secret, 'base64')) }
  } catch {
    throw new Error(tr('Не удалось расшифровать токен. Подключите аккаунт заново'))
  }
}
