import { tr } from '../shared/i18n.ts'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Inspection } from '../shared/types'
import { findCompose } from './compose.ts'
import { detectCommands } from './commands.ts'
import { detectPipelines } from './pipelines.ts'
import { parseWslPath } from './runner.ts'

const README = /^readme(\.(md|markdown|txt|rst))?$/i
const MAX_BYTES = 1_000_000

export async function read(path: string): Promise<string> {
  try {
    if ((await stat(path)).size > MAX_BYTES) return ''
    return (await readFile(path, 'utf8')).replace(/^\uFEFF/, '')
  } catch {
    return ''
  }
}

export const json = (text: string): Record<string, any> => {
  try {
    return JSON.parse(text) ?? {}
  } catch {
    return {}
  }
}

/** Короткий README: меньше 200 знаков текста без заголовков, картинок и разметки. */
export function isThin(text: string): boolean {
  const prose = text
    .replace(/<[^>]*>/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/^#+ .*$/gm, '')
    .replace(/[\s#*`>|_-]+/g, ' ')
    .trim()
  return prose.length < 200
}

/** Первый абзац README, похожий на описание, без разметки и не длиннее 200 знаков. */
export function summarize(text: string): string {
  const blocks = text.replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, '').replace(/<!--[\s\S]*?-->/g, '').split(/\n\s*\n/)
  for (const block of blocks) {
    const prose = block
      .replace(/^#+ .*$/gm, '')
      .replace(/\[?!\[[^\]]*\]\([^)]*\)(\]\([^)]*\))?/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]*>/g, '')
      .replace(/\*\*|__|`/g, '')
      .trim()
    if (prose.length < 20 || /^([-*+>|]|\d+\.)\s?/.test(prose)) continue
    const line = prose.replace(/\s+/g, ' ')
    if (line.length <= 200) return line
    const cut = line.slice(0, 200)
    const sentence = cut.match(/^.{40,}[.!?](?=\s)/)?.[0]
    return sentence ?? `${cut.slice(0, cut.lastIndexOf(' '))}…`
  }
  return ''
}

/** Адрес origin без логина и токена, ссылкой на веб-страницу, если она выводится из адреса. */
export function originUrl(config: string): string | null {
  const section = config.match(/\[remote "origin"\]([^[]*)/)?.[1]
  const url = section?.match(/^\s*url\s*=\s*(\S+)/m)?.[1]
  if (!url) return null
  const ssh = url.match(/^(?:ssh:\/\/)?[^@/\s]+@([^:/]+)(?::\d+(?=\/))?[:/](.+)$/)
  if (ssh) return `https://${ssh[1]}/${ssh[2]!.replace(/\.git$/, '')}`
  if (!/^https?:\/\//.test(url) || !URL.canParse(url)) return null
  const clean = new URL(url)
  clean.username = clean.password = clean.search = clean.hash = ''
  return clean.href.replace(/\.git$/, '')
}

export const originOf = async (path: string) => originUrl(await read(join(path, '.git', 'config')))

/** Разделы README о том, как поставить и запустить проект */
export function installGuide(readme: string): string {
  const out: string[] = []
  let level = 0
  let code = false
  for (const line of readme.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) code = !code
    const [, marks, title] = (!code && line.match(/^(#{1,6})\s+(.+)/)) || []
    if (marks && (!level || marks.length <= level)) {
      level = /install|set ?up|getting started|quick ?start|running|development|установ|настройк|запуск|запустить|разработк|быстрый старт/i.test(title!) ? marks.length : 0
    }
    if (level) out.push(line)
  }
  return out.join('\n').trim().slice(0, 8000)
}

const NODE_STACK: [string, string][] = [
  ['electron', 'Electron'],
  ['next', 'Next.js'],
  ['nuxt', 'Nuxt'],
  ['react', 'React'],
  ['vue', 'Vue'],
  ['svelte', 'Svelte'],
  ['@nestjs/core', 'NestJS'],
  ['express', 'Express'],
]

/** Папки, где лежит чужой или собранный код */
export const SKIP = /^(\..*|node_modules|vendor|dist|build|out|target|coverage|venv|__pycache__|docs|public|storage)$/i

function detectStack(files: string[], pkg: Record<string, any>, composer: Record<string, any>, python: string): string[] {
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  const has = (...names: string[]) => names.some((n) => files.includes(n))
  const found: [unknown, string][] = [
    [has('package.json'), 'Node.js'],
    ...NODE_STACK.map(([dep, name]): [boolean, string] => [dep in deps, name]),
    [has('composer.json') || files.some((f) => f.endsWith('.php')), 'PHP'],
    ['laravel/framework' in (composer.require ?? {}), 'Laravel'],
    [has('requirements.txt', 'pyproject.toml', 'manage.py'), 'Python'],
    ...['Django', 'Flask', 'FastAPI'].map((name): [boolean, string] => [python.includes(name.toLowerCase()), name]),
    [has('go.mod'), 'Go'],
    [has('Cargo.toml'), 'Rust'],
    [has('Dockerfile', 'compose.yml', 'compose.yaml', 'docker-compose.yml', 'docker-compose.yaml'), 'Docker'],
  ]
  return found.filter(([yes]) => yes).map(([, name]) => name)
}

async function nestedStack(dir: string): Promise<string[]> {
  const files: string[] = await readdir(dir).catch(() => [])
  const text = (name: string) => (files.includes(name) ? read(join(dir, name)) : Promise.resolve(''))
  const [pkg, composer, requirements, pyproject] = await Promise.all(['package.json', 'composer.json', 'requirements.txt', 'pyproject.toml'].map(text))
  return detectStack(files, json(pkg!), json(composer!), `${requirements}\n${pyproject}`.toLowerCase())
}

export async function inspect(path: string): Promise<Inspection> {
  const result: Inspection = {
    exists: false, readme: null, stack: [], tags: [], description: '', branch: null, remote: null,
    telegram: '', envMissing: false, commands: [], needs: [], summary: '', install: '',
  }
  let files: string[]
  let dirs: string[]
  try {
    const entries = await readdir(path, { withFileTypes: true })
    files = entries.filter((e) => e.isFile()).map((e) => e.name)
    dirs = entries.filter((e) => !e.isFile()).map((e) => e.name)
  } catch {
    return result
  }
  result.exists = true

  const file = (name: string) => (files.includes(name) ? read(join(path, name)) : Promise.resolve(''))
  const readmeName = files.find((f) => /^readme\.(md|markdown)$/i.test(f)) ?? files.find((f) => README.test(f))
  const [readme, pkgText, composerText, requirements, pyproject, envExample, head, config] = await Promise.all([
    readmeName ? read(join(path, readmeName)) : '',
    file('package.json'), file('composer.json'), file('requirements.txt'), file('pyproject.toml'), file('.env.example'),
    read(join(path, '.git', 'HEAD')), read(join(path, '.git', 'config')),
  ])

  if (readmeName) result.readme = { file: readmeName, text: readme, thin: isThin(readme) }
  result.branch = head.match(/^ref: refs\/heads\/(.+)/)?.[1]?.trim() ?? null
  result.remote = originUrl(config)
  result.install = installGuide(readme)

  const pkg = json(pkgText)
  const nested = await Promise.all(dirs.filter((d) => !SKIP.test(d)).slice(0, 40).map((d) => nestedStack(join(path, d))))
  const composer = json(composerText)
  const nodeDeps = { ...pkg.dependencies, ...pkg.devDependencies }
  const python = `${requirements}\n${pyproject}`.toLowerCase()
  const has = (...names: string[]) => names.some((n) => files.includes(n))

  const own: string[] = detectStack(files, pkg, composer, python)
  // Части проекта часто лежат в подпапках, Docker показываем последним
  const all = new Set<string>([...own, ...nested.flat()])
  if (all.delete('Docker')) all.add('Docker')
  result.stack = [...all]

  const botDeps = ['telegraf', 'grammy', 'node-telegram-bot-api', 'discord.js']
  if (botDeps.some((d) => d in nodeDeps) || /aiogram|telebot|telegram-bot|discord\.py/.test(python)) {
    result.tags.push(tr('бот'))
  } else if ('electron' in nodeDeps) result.tags.push(tr('приложение'))
  else if (['next', 'nuxt', 'react', 'vue', 'svelte'].some((d) => d in nodeDeps) || has('index.html')) {
    result.tags.push(tr('сайт'))
  }

  result.telegram =
    readme.match(/t\.me\/(\w{2,29}bot\/\w{3,30})\b/i)?.[1] ??
    readme.match(/(?:t\.me\/|@)(\w{2,29}bot)\b/i)?.[1] ?? envExample.match(/^\w*BOT_(?:USER)?NAME\s*=\s*["']?@?(\w{2,29}bot)\b/im)?.[1] ?? ''
  result.summary = summarize(readme)
  if (result.stack.includes('Docker')) result.needs.push('docker')
  if (dirs.includes('.osp') || /[\\/]ospanel[\\/]home[\\/]/i.test(path)) result.needs.push('ospanel')
  result.envMissing = has('.env.example') && !has('.env')
  const compose = await findCompose(path)
  if (compose && !result.needs.includes('docker')) result.needs.push('docker')
  result.commands = detectCommands({
    compose,
    files, dirs, pkg, python: result.stack.includes('Python'), windows: process.platform === 'win32' && !parseWslPath(path),
  })

  if (dirs.includes('.github') || files.includes('.gitlab-ci.yml')) result.commands.push(...(await detectPipelines(path)))

  const description = pkg.description || composer.description
  if (typeof description === 'string') result.description = description
  return result
}
