import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tr } from '../shared/i18n.ts'

export type Crypt = { isEncryptionAvailable(): boolean; encryptString(text: string): Buffer; decryptString(data: Buffer): string }
export type Secrets = ReturnType<typeof createSecrets>

/** Ключи внешних сервисов. Шифрует их система, в синхронизацию они не попадают */
export function createSecrets(file: () => string, crypt: Crypt) {
  const read = (): Record<string, string> => (existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : {})
  return {
    get(name: string): string | null {
      const saved = read()[name]
      if (!saved) return null
      try {
        return crypt.decryptString(Buffer.from(saved, 'base64'))
      } catch {
        // Файл перенесли с другого компьютера или сменилась учётная запись: ключ придётся ввести заново
        return null
      }
    },
    /** null удаляет ключ */
    set(name: string, value: string | null) {
      if (value !== null && !crypt.isEncryptionAvailable()) throw new Error(tr('Система не даёт зашифровать токен, сохранять его открытым нельзя'))
      const { [name]: _, ...rest } = read()
      const next = value === null ? rest : { ...rest, [name]: crypt.encryptString(value).toString('base64') }
      writeFileSync(`${file()}.tmp`, JSON.stringify(next, null, 2), { mode: 0o600 })
      renameSync(`${file()}.tmp`, file())
    },
  }
}
