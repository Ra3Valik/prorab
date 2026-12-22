import type { Service } from '../shared/types'
import { exec } from './exec.ts'
import { parseWslPath } from './runner.ts'

/** Порты баз и очередей. Их не опрашиваем: MySQL после оборванных соединений блокирует хост. */
const NOT_WEB = new Set([22, 25, 1025, 1433, 1521, 2181, 3306, 5432, 5671, 5672, 6379, 9092, 11211, 27017, 33060])
const FORMAT = ['ID', 'Ports', 'Label "com.docker.compose.service"', 'Label "com.docker.compose.project.working_dir"']
  .map((field) => `{{.${field}}}`)
  .join('\t')

export type Published = { id: string; name: string; port: number; inner: number }

/** Опубликованные порты контейнеров, запущенных из этой папки или вложенных в неё */
export function parseContainers(output: string, dir: string): Published[] {
  const normal = (path: string) => path.replaceAll('\\', '/').replace(/\/+$/, '')
  // В Windows регистр в путях не важен, в Linux важен
  const same = (path: string) => (/^[a-z]:/i.test(path) ? normal(path).toLowerCase() : normal(path)) + '/'
  const found = new Map<number, Published>()
  for (const line of output.split(/\r?\n/)) {
    const [id, ports, name, from] = line.split('\t')
    if (!id || !ports || !name || !from || !same(from).startsWith(same(dir))) continue
    // Соседние порты docker склеивает: 0.0.0.0:8000-8002->8000-8002/tcp
    for (const [, first, last, inner] of ports.matchAll(/:(\d+)(?:-(\d+))?->(\d+)(?:-\d+)?\/tcp/g)) {
      for (let port = Number(first); port <= Number(last ?? first); port++) {
        found.set(port, { id, name, port, inner: Number(inner) + port - Number(first) })
      }
    }
  }
  return [...found.values()].sort((a, b) => a.port - b.port)
}

const known = new Map<string, Service>()

/** Возвращает адрес, если на порту отвечает сайт. Ответ 200 запоминается, чтобы не дёргать сайт снова. */
export async function probe({ id, name, port, inner }: Published): Promise<Service | null> {
  if (NOT_WEB.has(inner)) return null
  if (String(inner).endsWith('443')) return { name, url: `https://localhost:${port}/` }
  const key = `${id}:${port}`
  const service = known.get(key) ?? { name, url: `http://localhost:${port}/` }
  if (known.has(key)) return service
  try {
    const response = await fetch(service.url, { redirect: 'manual', signal: AbortSignal.timeout(3000) })
    if (!response.ok) {
      void response.body?.cancel()
      return service
    }
    const html = response.headers.get('content-type')?.includes('html') ? await response.text() : ''
    const title = html.match(/<title[^>]*>([^<]+)/i)?.[1]!.replaceAll('&amp;', '&').replace(/\s+/g, ' ').trim()
    const named = { ...service, name: title?.slice(0, 60) || name }
    known.set(key, named)
    return named
  } catch {
    return null
  }
}

/** Сайты, которые сейчас открыты в контейнерах проекта */
export async function dockerServices(path: string): Promise<Service[]> {
  const args = ['ps', '--no-trunc', '--format', FORMAT]
  const wsl = parseWslPath(path)
  let found = parseContainers((await exec('docker', args)).out, wsl?.path ?? path)
  // Docker может быть установлен только внутри WSL
  if (wsl && !found.length) {
    found = parseContainers((await exec('wsl.exe', ['-d', wsl.distro, '--exec', 'docker', ...args])).out, wsl.path)
  }
  return (await Promise.all(found.map(probe))).filter((s) => s !== null)
}
