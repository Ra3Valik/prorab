import { app, shell } from 'electron'
import electronUpdater from 'electron-updater'

const { autoUpdater } = electronUpdater
const RELEASES = 'https://github.com/Ra3Valik/prorab/releases/latest'

/** Сборка для macOS не подписана, а deb ставит система, поэтому там только открываем страницу релиза */
const canInstall = process.platform === 'win32' || !!process.env.APPIMAGE

autoUpdater.autoDownload = false
autoUpdater.autoInstallOnAppQuit = false
autoUpdater.logger = null

/** Версия новее установленной или null. Без сети и при разработке тоже null */
export async function checkUpdate(): Promise<string | null> {
  if (!app.isPackaged) return null
  try {
    const result = await autoUpdater.checkForUpdates()
    return result?.isUpdateAvailable ? result.updateInfo.version : null
  } catch {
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
