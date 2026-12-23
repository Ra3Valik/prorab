import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'

type Json = Record<string, any>
export const COMPOSE_FILE = /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/
const plain = /^(docker-)?compose\.ya?ml$/

/** Сервисы, которые собираются из папки dir или берут из неё файлы */
export function servicesOf(text: string, from: string, dir: string): { name: string; built: boolean }[] {
  let flow: Json
  try {
    flow = parse(text, { merge: true, logLevel: 'silent' }) ?? {}
  } catch {
    return []
  }
  const key = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path).replaceAll('\\', '/')
  const root = key(resolve(dir))
  const inside = (path: unknown) => {
    if (typeof path !== 'string' || !/^(\.|[a-z]:[\\/])/i.test(path)) return false
    const full = key(resolve(from, path))
    return full === root || full.startsWith(`${root}/`)
  }
  return Object.entries((flow.services ?? {}) as Record<string, Json>).flatMap(([name, service]) => {
    if (!/^[\w.-]+$/.test(name) || !service) return []
    const built = inside(typeof service.build === 'string' ? service.build : service.build && (service.build.context ?? '.'))
    // "./src:/app" и "C:/src:/app": двоеточие после буквы диска не разделяет
    const mounts = (Array.isArray(service.volumes) ? service.volumes : []).map((v: unknown) => (typeof v === 'string' ? v.match(/^([a-z]:)?[^:]*/i)![0] : (v as Json)?.source))
    return built || mounts.some(inside) ? [{ name, built }] : []
  })
}

export type Compose = { command: string; /** Сам проект собирается в контейнере, а не только его база */ whole: boolean; dir: string; services: string[] }

/**
 * Compose, который поднимает этот проект: свой или из папки выше, когда несколько сервисов лежат рядом.
 * Для чужого compose запускаем только сервисы этого проекта, остальное Docker поднимет по зависимостям
 */
export async function findCompose(path: string): Promise<Compose | null> {
  for (const up of ['', '../', '../../']) {
    const dir = join(path, up)
    const files = (await readdir(dir).catch(() => [])).filter((f) => COMPOSE_FILE.test(f)).sort((a, b) => a.length - b.length)
    for (const file of files) {
      const found = servicesOf(await readFile(join(dir, file), 'utf8').catch(() => ''), dir, path)
      if (up && !found.length) continue
      const services = up ? found.map((s) => s.name) : []
      const flag = plain.test(file) && !up ? '' : ` -f ${up}${file}`
      return { command: `docker compose${flag} up${services.map((s) => ` ${s}`).join('')}`, whole: found.some((s) => s.built), dir, services }
    }
  }
  return null
}
