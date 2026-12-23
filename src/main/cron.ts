import { tr } from '../shared/i18n.ts'
import { quote } from './mcp.ts'
import { run } from './servers.ts'

const MARK = '# prorab-ping'

export function pingCommand({ url, key }: { url: string; key: string }): string {
  // Строка попадёт в crontab и в оболочку
  if (!/^https?:\/\/[\w.:-]+$/.test(url) || !/^[\w.-]+$/.test(key)) throw new Error(tr('Неверный формат данных'))
  return `curl -fsS -m 30 -X POST '${url}/rest/v1/rpc/prorab_ping' -H 'apikey: ${key}'`
}

/** command = null убирает задание. Чужие строки crontab остаются, прежний файл сохраняется рядом */
export function cronScript(command: string | null): string {
  return `export LC_ALL=C
command -v crontab >/dev/null || { echo ${quote(tr('На этом сервере нет cron. Выберите другой'))} >&2; exit 3; }
${command ? `${command} >/dev/null || { echo ${quote(tr('Сервер не достучался до Supabase'))} >&2; exit 4; }` : ''}
if ! old=$(crontab -l 2>&1); then case "$old" in *"no crontab"*) old= ;; *) echo "$old" >&2; exit 5 ;; esac; fi
[ -z "$old" ] || printf '%s\\n' "$old" > "$HOME/.crontab.prorab-backup"
{ [ -z "$old" ] || printf '%s\\n' "$old" | grep -vF ${quote(MARK)}; ${command ? `echo ${quote(`23 6 * * * ${command} >/dev/null 2>&1 ${MARK}`)};` : 'true;'} } | crontab -`
}

export const setCron = (alias: string, command: string | null) => run(alias, cronScript(command), 60_000)
