import { safeStorage } from 'electron'
import type { Crypt } from './secrets'

/** На Linux без связки ключей Electron «шифрует» паролем, который известен всем. Такое не принимаем */
export const crypt: Crypt = {
  isEncryptionAvailable: () =>
    safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
  encryptString: (text) => safeStorage.encryptString(text),
  decryptString: (data) => safeStorage.decryptString(data),
}
