import { app, shell } from 'electron'
import electronUpdater from 'electron-updater'
import { tr } from '../shared/i18n'

const { autoUpdater } = electronUpdater
const RELEASES = 'https://github.com/Ra3Valik/prorab/releases/latest'

/** Сборка для macOS не подписана, а deb ставит система, поэтому там только открываем страницу релиза */
const canInstall = process.platform === 'win32' || !!process.env.APPIMAGE

autoUpdater.autoDownload = false
autoUpdater.autoInstallOnAppQuit = false
autoUpdater.logger = null

/** Версия новее установленной или null. loud: проверку попросил пользователь, тогда ошибку не прячем */
export async function checkUpdate(loud: boolean): Promise<string | null> {
  if (!app.isPackaged) {
    if (loud) throw new Error(tr('Это сборка для разработки, она не обновляется'))
    return null
  }
  try {
    const result = await autoUpdater.checkForUpdates()
    return result?.isUpdateAvailable ? result.updateInfo.version : null
  } catch {
    if (loud) throw new Error(tr('Не получилось проверить обновления. Проверьте интернет и попробуйте ещё раз'))
    // Проверка идёт сама по себе, ошибка сети никого не должна отвлекать
    return null
  }
}

/** Скачивает обновление, сверяет контрольную сумму, даёт закончить дела и перезапускает приложение */
export async function installUpdate(finish: () => Promise<void>): Promise<void> {
  if (!canInstall) return shell.openExternal(RELEASES)
  await autoUpdater.downloadUpdate()
  await finish()
  autoUpdater.quitAndInstall(true, true)
}
