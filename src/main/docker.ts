import { tr } from '../shared/i18n.ts'
import type { Containers, Service } from '../shared/types'
import { findCompose, type Compose } from './compose.ts'
import { exec } from './exec.ts'
import { parseWslPath } from './runner.ts'

/** Порты баз и очередей. Их не опрашиваем: MySQL после оборванных соединений блокирует хост. */
export const NOT_WEB = new Set([22, 25, 1025, 1433, 1521, 2181, 3306, 5432, 5671, 5672, 6379, 9092, 11211, 27017, 33060])
const FORMAT = ['ID', 'Ports', 'Label "com.docker.compose.service"', 'Label "com.docker.compose.project.working_dir"']
  .map((field) => `{{.${field}}}`)
  .join('\t')

export type Published = { id: string; name: string; port: number; inner: number }

/** Контейнеры, запущенные из этой папки или вложенных в неё, и их открытые порты */
export function parseContainers(output: string, dir: string, shared: Pick<Compose, 'dir' | 'services'> | null = null): { ids: string[]; ports: Published[] } {
  const normal = (path: string) => path.replaceAll('\\', '/').replace(/\/+$/, '')
  // В Windows регистр в путях не важен, в Linux важен
  const same = (path: string) => (/^[a-z]:/i.test(path) ? normal(path).toLowerCase() : normal(path)) + '/'
  const ids: string[] = []
  const found = new Map<number, Published>()
  for (const line of output.split(/\r?\n/)) {
    const [id, ports = '', name = '', from] = line.split('\t')
    if (!id || !from || !(same(from).startsWith(same(dir)) || (shared?.services.includes(name) && same(from) === same(shared.dir)))) continue
    ids.push(id)
    // Соседние порты docker склеивает: 0.0.0.0:8000-8002->8000-8002/tcp
    for (const [, first, last, inner] of ports.matchAll(/:(\d+)(?:-(\d+))?->(\d+)(?:-\d+)?\/tcp/g)) {
      for (let port = Number(first); port <= Number(last ?? first); port++) {
        found.set(port, { id, name, port, inner: Number(inner) + port - Number(first) })
      }
    }
  }
  return { ids, ports: [...found.values()].sort((x, y) => x.port - y.port) }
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

async function findContainers(path: string) {
  const args = ['ps', '--no-trunc', '--format', FORMAT]
  const wsl = parseWslPath(path)
  const system = (...rest: string[]) => exec('docker', rest, { timeout: 120_000 })
  const compose = await findCompose(path)
  const shared = compose?.services.length ? { ...compose, dir: parseWslPath(compose.dir)?.path ?? compose.dir } : null
  const found = parseContainers((await system(...args)).out, wsl?.path ?? path, shared)
  if (!wsl || found.ids.length) return { ...found, docker: system }
  // Docker может быть установлен только внутри WSL
  const inside = (...rest: string[]) => exec('wsl.exe', ['-d', wsl.distro, '--exec', 'docker', ...rest], { timeout: 120_000 })
  return { ...parseContainers((await inside(...args)).out, wsl.path, shared), docker: inside }
}

/** Сколько контейнеров проекта работает и какие сайты в них открыты */
export async function containers(path: string): Promise<Containers> {
  const { ids, ports } = await findContainers(path)
  return { running: ids.length, sites: (await Promise.all(ports.map(probe))).filter((s) => s !== null) }
}

/** Останавливает контейнеры, но не удаляет: данные и сами контейнеры остаются */
export async function stopContainers(path: string): Promise<void> {
  const { ids, docker } = await findContainers(path)
  if (!ids.length) return
  const result = await docker('stop', ...ids)
  if (result.code !== 0) throw new Error(result.err.trim().split('\n').pop() || tr('Не удалось остановить контейнеры'))
}
