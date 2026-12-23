import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tr } from '../shared/i18n.ts'

const DIRS = ['', 'public', 'static', 'assets', 'src/assets', 'resources', 'build', 'app', 'src/app', 'images', 'public/images', 'public/img', 'docs', '.github']
const RANK = [/^logo\.svg$/i, /^logo[\w-]*\.(svg|png|jpe?g)$/i, /^icon\.(svg|png)$/i, /^(apple-touch-icon|android-chrome)[\w-]*\.png$/i, /^icon[\w-]*\.(svg|png)$/i, /^favicon\.svg$/i, /^favicon[\w-]*\.(png|ico)$/i]
const MAX_SVG = 60_000

/** Логотип или значок, который уже лежит в проекте */
export async function findLogo(root: string): Promise<string | null> {
  const lists = await Promise.all(DIRS.map(async (dir) => (await readdir(join(root, dir)).catch(() => [])).map((name) => ({ name, file: join(root, dir, name) }))))
  for (const good of RANK) {
    const found = lists.flat().find((f) => good.test(f.name))
    if (found) return found.file
  }
  return null
}

const toUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`

/**
 * Одна картинка SVG без скриптов и чужих ссылок. Она и так показывается через <img>, где код не выполняется,
 * но от нейронки ничего такого быть не должно вовсе
 */
export function cleanSvg(text: string): string | null {
  let svg = text.match(/<svg[\s\S]*<\/svg>/i)?.[0]
  if (!svg || svg.length > MAX_SVG || /<(script|foreignObject|image|iframe)|\son\w+\s*=|href\s*=\s*["'](?!#)|url\(\s*["']?(?!#)|@import/i.test(svg)) return null
  if (!/\sxmlns\s*=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  return toUrl(svg)
}

/** Картинка для карточки. shrink уменьшает растровую до PNG, null значит «не картинка» */
export async function readLogo(file: string, shrink: (file: string) => string | null): Promise<string> {
  if (/\.svg$/i.test(file)) {
    if ((await stat(file)).size > MAX_SVG) throw new Error(tr('Картинка слишком большая: SVG должен быть меньше 60 КБ'))
    return toUrl(await readFile(file, 'utf8'))
  }
  const png = shrink(file)
  if (!png) throw new Error(tr('Не получилось открыть картинку. Подойдут PNG, JPG и SVG'))
  return png
}
