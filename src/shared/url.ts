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
