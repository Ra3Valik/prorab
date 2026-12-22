import { tr } from '../shared/i18n.ts'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Inspection } from '../shared/types'
import { detectCommands } from './commands.ts'
import { detectPipelines } from './pipelines.ts'
import { parseWslPath } from './runner.ts'

const README = /^readme(\.(md|markdown|txt|rst))?$/i
const MAX_BYTES = 1_000_000

async function read(path: string): Promise<string> {
  try {
    if ((await stat(path)).size > MAX_BYTES) return ''
    return (await readFile(path, 'utf8')).replace(/^\uFEFF/, '')
  } catch {
    return ''
  }
}

const json = (text: string): Record<string, any> => {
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

export async function inspect(path: string): Promise<Inspection> {
  const result: Inspection = {
    exists: false, readme: null, stack: [], tags: [], description: '', branch: null, remote: null,
    telegram: '', envMissing: false, commands: [], needs: [], summary: '',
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

  const pkg = json(pkgText)
  const composer = json(composerText)
  const nodeDeps = { ...pkg.dependencies, ...pkg.devDependencies }
  const phpDeps = { ...composer.require }
  const python = `${requirements}\n${pyproject}`.toLowerCase()
  const has = (...names: string[]) => names.some((n) => files.includes(n))
  const add = (condition: unknown, name: string) => condition && result.stack.push(name)

  add(has('package.json'), 'Node.js')
  for (const [dep, name] of NODE_STACK) add(dep in nodeDeps, name)
  add(has('composer.json') || files.some((f) => f.endsWith('.php')), 'PHP')
  add('laravel/framework' in phpDeps, 'Laravel')
  add(has('requirements.txt', 'pyproject.toml', 'manage.py'), 'Python')
  for (const name of ['Django', 'Flask', 'FastAPI']) add(python.includes(name.toLowerCase()), name)
  add(has('go.mod'), 'Go')
  add(has('Cargo.toml'), 'Rust')
  add(has('Dockerfile', 'compose.yml', 'compose.yaml', 'docker-compose.yml', 'docker-compose.yaml'), 'Docker')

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
  result.commands = detectCommands({
    files, dirs, pkg, python: result.stack.includes('Python'), windows: process.platform === 'win32' && !parseWslPath(path),
  })

  if (dirs.includes('.github')) result.commands.push(...(await detectPipelines(path)))

  const description = pkg.description || composer.description
  if (typeof description === 'string') result.description = description
  return result
}
