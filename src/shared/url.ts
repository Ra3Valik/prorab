/** Приводит введённый адрес к http(s). Пустая строка остаётся пустой, негодный адрес даёт null. */
export function normalizeUrl(input: string): string | null {
  const value = input.trim()
  if (!value) return ''
  const local = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.)/i.test(value)
  const full = /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `${local ? 'http' : 'https'}://${value}`
  if (!URL.canParse(full)) return null
  const url = new URL(full)
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
}

/** @name, t.me/name или t.me/name/app → name или name/app. Пустая строка остаётся пустой, негодное имя даёт null. */
export function normalizeTelegram(input: string): string | null {
  const value = input.trim()
  if (!value) return ''
  const name = value.replace(/^(https?:\/\/)?(t\.me|telegram\.me)\//i, '').replace(/^@/, '').replace(/[?#].*$/, '').replace(/\/$/, '')
  return /^[a-z]\w{3,31}(\/\w{3,30})?$/i.test(name) ? name : null
}
