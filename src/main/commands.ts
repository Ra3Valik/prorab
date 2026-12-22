import type { Command } from '../shared/types'

type Input = {
  files: string[]
  dirs: string[]
  pkg: Record<string, any>
  python: boolean
  /** Команды пойдут в cmd.exe, а не в bash */
  windows: boolean
}

const START = ['dev', 'start', 'serve', 'develop']
const LIFECYCLE = /^(pre|post)|^(install|prepare|prepublishOnly)$/

/** Команды, которые можно предложить для проекта. Первая с kind=start считается основной. */
export function detectCommands({ files, dirs, pkg, python, windows }: Input): Command[] {
  const out: Command[] = []
  const add = (kind: Command['kind'], command: string) => out.push({ kind, command })
  const has = (name: string) => files.includes(name)

  if (has('package.json')) {
    const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm'
    if (!dirs.includes('node_modules')) add('setup', `${pm} install`)
    // Имя скрипта попадает в командную строку, поэтому только безопасные символы
    const names = Object.keys(pkg.scripts ?? {}).filter((n) => /^[\w:.-]+$/.test(n) && !LIFECYCLE.test(n))
    const starts = START.filter((n) => names.includes(n))
    for (const n of starts) add('start', `${pm} run ${n}`)
    if (names.includes('test') && !String(pkg.scripts.test).includes('no test specified')) add('test', `${pm} run test`)
    for (const n of names) if (!starts.includes(n) && n !== 'test') add('other', `${pm} run ${n}`)
  }
  if (has('composer.json') && !dirs.includes('vendor')) add('setup', 'composer install')
  if (has('artisan')) {
    add('start', 'php artisan serve')
    add('test', 'php artisan test')
  }
  if (python) {
    const venv = ['.venv', 'venv'].find((d) => dirs.includes(d))
    const py = venv ? (windows ? `${venv}\\Scripts\\python` : `${venv}/bin/python`) : windows ? 'python' : 'python3'
    if (has('manage.py')) {
      add('start', `${py} manage.py runserver`)
      add('test', `${py} manage.py test`)
    } else {
      const entry = ['main.py', 'bot.py', 'app.py'].find(has)
      if (entry) add('start', `${py} ${entry}`)
      if (dirs.includes('tests')) add('test', `${py} -m pytest`)
    }
  }
  if (has('go.mod')) {
    if (has('main.go')) add('start', 'go run .')
    add('test', 'go test ./...')
  }
  if (has('Cargo.toml')) {
    add('start', 'cargo run')
    add('test', 'cargo test')
  }
  const compose = files.filter((f) => /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/.test(f)).sort((a, b) => a.length - b.length)[0]
  if (compose) {
    const base = /^(docker-)?compose\.ya?ml$/.test(compose)
    add('start', base ? 'docker compose up' : `docker compose -f ${compose} up`)
  }
  return out
}
