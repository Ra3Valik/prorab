import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { inspect, installGuide, isThin, originUrl, summarize } from '../src/main/inspect.ts'
import { createServer } from 'node:http'
import { checkGit, cloneRepo, explainGit, fetchLogin, fetchRepos, gitBase, parseDistros, createRepo, gitState, parseStatus } from '../src/main/git.ts'
import { cronScript, pingCommand } from '../src/main/cron.ts'
import { cleanSvg, cleanText, findLogo, readLogo } from '../src/main/logo.ts'
import { parseSites } from '../src/main/sites.ts'
import { findCompose } from '../src/main/compose.ts'
import { freshPath, joinPath } from '../src/main/exec.ts'
import { missingProgram } from '../src/shared/log.ts'
import { parseContainers, probe } from '../src/main/docker.ts'
import { moveProject, ordered, togglePin, byDependencies } from '../src/shared/order.ts'
import { mark, mergeAsana, newTask, sorted, term } from '../src/shared/tasks.ts'
import { drawLogo, askApi, checkKey, draftReadme, suggestIdea, suggestTasks, translate } from '../src/main/ai.ts'
import { applyCloud, merge3, toCloud, type Cloud } from '../src/shared/cloud.ts'
import { composeFile, planStaging } from '../src/main/staging.ts'
import { createSecrets } from '../src/main/secrets.ts'
import { readAsk, readEvent } from '../src/main/claude.ts'
import { itemCommand, parseState } from '../src/main/servers.ts'
import { collectFacts, findEdges, mergeAnswer, type Facts } from '../src/main/links.ts'
import { detectPipelines, isRisky, planWorkflow } from '../src/main/pipelines.ts'
import { imageBuilds, planGitlab } from '../src/main/gitlab.ts'
import { explainSsh, parseServers, serverBlock } from '../src/main/ssh.ts'
import { detectCommands } from '../src/main/commands.ts'
import { createRunner, findUrl, parseWslPath } from '../src/main/runner.ts'
import { emptyStore, loadStore, saveStore } from '../src/main/store.ts'
import { parseProcesses } from '../src/main/tools.ts'
import type { Project, Store, Task } from '../src/shared/types.ts'
import { isForeign, languageOf, setLanguage, switchLanguage, tr, translations } from '../src/shared/i18n.ts'
import { normalizeTelegram, normalizeUrl } from '../src/shared/url.ts'

const temp = () => mkdtempSync(join(tmpdir(), 'prorab-'))
const origin = (url: string) => originUrl(`[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = x\n`)

test('адреса', () => {
  assert.equal(normalizeUrl(' localhost:3000 '), 'http://localhost:3000/')
  assert.equal(normalizeUrl('stage.example.com'), 'https://stage.example.com/')
  assert.equal(normalizeUrl(''), '')
  assert.equal(normalizeUrl('file:///c:/windows'), null)
  assert.equal(normalizeUrl('javascript:alert(1)'), null)
})

test('origin не раскрывает токен', () => {
  assert.equal(origin('https://user:secret@github.com/a/b.git'), 'https://github.com/a/b')
  assert.equal(origin('git@gitlab.example.com:group/sub/app.git'), 'https://gitlab.example.com/group/sub/app')
  assert.equal(origin('ssh://git@git.example.com:2222/a/b.git'), 'https://git.example.com/a/b')
  assert.equal(origin('C:/repos/a'), null)
  assert.equal(originUrl(''), null)
})

test('короткий README', () => {
  assert.equal(isThin('# Проект\n\n![x](https://example.com/very/long.png)'), true)
  assert.equal(isThin('Полезное описание проекта. '.repeat(20)), false)
})

test('осмотр папки', async () => {
  const dir = temp()
  mkdirSync(join(dir, '.git'))
  writeFileSync(join(dir, '.git', 'HEAD'), 'ref: refs/heads/feature/x\n')
  writeFileSync(join(dir, 'package.json'), '{"description":"Бот","dependencies":{"grammy":"1"}}')
  writeFileSync(join(dir, 'readme.md'), '# Бот')
  const result = await inspect(dir)
  assert.equal(result.branch, 'feature/x')
  assert.deepEqual(result.stack, ['Node.js'])
  assert.deepEqual(result.tags, ['бот'])
  assert.equal(result.readme?.file, 'readme.md')
  assert.equal((await inspect(join(dir, 'нет'))).exists, false)
})

test('хранилище: запись, чтение, повреждённый файл', () => {
  const dir = temp()
  const file = join(dir, 'prorab.json')
  const store = emptyStore()
  assert.deepEqual(loadStore(file).store, store)
  store.folders.push({ id: 'x', name: 'Учёба', color: '#E05561' })
  saveStore(file, store)
  assert.deepEqual(loadStore(file).store, store)
  assert.throws(() => saveStore(file, { version: 1, folders: [] }))
  writeFileSync(file, '{оборвано')
  assert.ok(loadStore(file).backup)
  assert.ok(readdirSync(dir).some((f) => f.includes('.broken-')))
})

test('старый файл данных без новых полей читается', () => {
  const file = join(temp(), 'prorab.json')
  const old = { id: '1', name: 'a', description: '', path: 'C:\\a', folderId: null, tags: [], localUrl: '', stagingUrl: '' }
  writeFileSync(file, JSON.stringify({ version: 1, folders: [], projects: [old] }))
  const { store, backup } = loadStore(file)
  assert.equal(backup, undefined)
  assert.deepEqual(store.projects[0], { ...old, telegram: '', commands: [], trusted: false, needs: null, tasks: [], features: '', repo: '', placed: true, staging: null, asana: null })
  assert.deepEqual(store.tools, [])
})

test('username бота', async () => {
  assert.equal(normalizeTelegram('https://t.me/demo_bot?start=1'), 'demo_bot')
  assert.equal(normalizeTelegram('@demo_bot'), 'demo_bot')
  assert.equal(normalizeTelegram('t.me/demo_bot/app?startapp=1'), 'demo_bot/app')
  assert.equal(normalizeTelegram('demo_bot/app/x'), null)
  assert.equal(normalizeTelegram(''), '')
  assert.equal(normalizeTelegram('не бот'), null)
  const dir = temp()
  writeFileSync(join(dir, '.env.example'), 'BOT_TOKEN=\nBOT_USERNAME=demo_bot\n')
  const found = await inspect(dir)
  assert.equal(found.telegram, 'demo_bot')
  assert.equal(found.envMissing, true)
  writeFileSync(join(dir, 'README.md'), 'Бот @demo_bot, списки: `t.me/demo_bot/app?startapp=l_1`')
  assert.equal((await inspect(dir)).telegram, 'demo_bot/app')
})

test('команды проекта', () => {
  const pkg = { scripts: { build: 'x', test: 'x', dev: 'x', postinstall: 'x', 'a & del': 'x' } }
  const list = detectCommands({ files: ['package.json', 'pnpm-lock.yaml'], dirs: [], pkg, python: false, windows: true, compose: { command: 'docker compose -f compose.dev.yaml up', whole: false } })
  assert.deepEqual(list.map((c) => c.command), [
    'pnpm install', 'pnpm run dev', 'pnpm run test', 'pnpm run build', 'docker compose -f compose.dev.yaml up',
  ])
  const py = detectCommands({ files: ['bot.py'], dirs: ['.venv', 'tests'], pkg: {}, python: true, windows: true })
  assert.deepEqual(py.map((c) => c.command), ['.venv\\Scripts\\python bot.py', '.venv\\Scripts\\python -m pytest'])
})

test('пути WSL', () => {
  assert.deepEqual(parseWslPath('\\\\wsl.localhost\\Ubuntu\\home\\me'), { distro: 'Ubuntu', path: '/home/me' })
  assert.deepEqual(parseWslPath('\\\\wsl$\\Debian'), { distro: 'Debian', path: '/' })
  assert.equal(parseWslPath('C:\\a'), null)
})

test('запуск, код выхода и остановка вместе с дочерними процессами', async () => {
  const dir = temp()
  writeFileSync(join(dir, 'ok.js'), 'console.log("\\x1b[32mготово\\x1b[0m http://localhost:4321/x"); process.exit(3)')
  writeFileSync(join(dir, 'child.js'), 'console.log("pid=" + process.pid); setInterval(() => {}, 1000)')
  writeFileSync(join(dir, 'long.js'), 'require("child_process").spawn(process.execPath, ["child.js"], { stdio: "inherit" })')
  let changed = () => {}
  const runner = createRunner(() => changed())
  const until = (check: () => boolean) =>
    new Promise<void>((resolve) => (changed = () => check() && resolve(), changed()))
  const find = (command: string) => runner.list().find((r) => r.command === command)

  runner.start('p', dir, 'node ok.js')
  await until(() => find('node ok.js')?.running === false)
  const done = find('node ok.js')!
  assert.equal(done.code, 3)
  assert.match(done.log, /^готово/m)
  assert.equal(done.url, 'http://localhost:4321/x')

  runner.start('p', dir, 'node long.js')
  await until(() => /pid=\d+/.test(find('node long.js')?.log ?? ''))
  const pid = Number(find('node long.js')!.log.match(/pid=(\d+)/)![1])
  runner.stopAll()
  await until(() => find('node long.js')?.running === false)
  assert.equal(find('node long.js')!.stopped, true)
  // Осиротевший процесс исчезает не сразу: его ещё должна убрать система
  const alive = () => { try { return process.kill(pid, 0) } catch { return false } }
  for (let i = 0; i < 50 && alive(); i++) await new Promise((r) => setTimeout(r, 100))
  assert.equal(alive(), false)
})

test('адрес из лога', () => {
  assert.equal(findUrl('  Local:   http://localhost:5173/\n'), 'http://localhost:5173/')
  assert.equal(findUrl('app listening on :::3000\n'), 'http://localhost:3000')
  assert.equal(findUrl('build finished in 1200 ms'), null)
})

test('описание из README', () => {
  const badge = '[![CI](https://x/a.svg)](https://x)'
  assert.equal(summarize(`# Имя\n\n${badge}\n\n- пункт списка подлиннее\n\n**Списки** того, что [вы](https://x) пробовали.\n\nЕщё`), 'Списки того, что вы пробовали.')
  assert.equal(summarize('```sh\nnpm install something long\n```\n'), '')
  assert.ok(summarize('слово '.repeat(100)).length <= 201)
})

test('зависимости и список процессов', async () => {
  assert.ok(parseProcesses('"ospanel.exe","12","Console","1","9 K"\r\n').has('ospanel.exe'))
  const dir = temp()
  mkdirSync(join(dir, '.osp'))
  writeFileSync(join(dir, 'compose.yml'), '')
  assert.deepEqual((await inspect(dir)).needs, ['docker', 'ospanel'])
})

test('серверы из ~/.ssh/config', () => {
  const list = parseServers('Host *\n  User all\nHost web w2\n\tHostName = 1.2.3.4\n  Port 2222\n  user deploy\nMatch host x\n  User no\n')
  assert.deepEqual(list, [{ alias: 'web', host: '1.2.3.4', user: 'deploy', port: 2222 }])
  const server = { alias: 'new', host: 'example.com', user: 'me', port: 22, key: 'id_new' }
  assert.deepEqual(parseServers(serverBlock(server))[0], { alias: 'new', host: 'example.com', user: 'me', port: 22 })
  assert.throws(() => serverBlock({ ...server, host: 'a\nProxyCommand calc' }))
  assert.throws(() => serverBlock({ ...server, alias: '-oProxyCommand=calc' }))
  assert.throws(() => serverBlock({ ...server, user: 'me\n' }))
})

test('ответы ssh', () => {
  assert.equal(explainSsh(0, '').ok, true)
  assert.equal(explainSsh(1, "Hi me! You've successfully authenticated, but GitHub does not provide shell access.").ok, true)
  assert.equal(explainSsh(255, 'Host key verification failed.').unknown, true)
  assert.equal(explainSsh(255, 'WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!\nHost key verification failed.').unknown, undefined)
  assert.equal(explainSsh(255, 'me@h: Permission denied (publickey).').ok, false)
})

test('git-аккаунты: адрес, вход, список, чужой сервер', async () => {
  assert.equal(gitBase('github', ''), 'https://github.com')
  assert.equal(gitBase('gitlab', 'git.example.com/'), 'https://git.example.com')
  assert.throws(() => gitBase('gitlab', 'http://git.example.com'))
  assert.deepEqual(parseDistros('U\0b\0u\0n\0t\0u\0\r\ndocker-desktop\r\n'), ['Ubuntu'])
  const server = createServer((q, r) => {
    r.statusCode = q.headers.authorization === 'Bearer good' ? 200 : 401
    r.end(JSON.stringify(q.url!.startsWith('/api/v4/user') ? { username: 'me' } : [{ path_with_namespace: 'g/app', http_url_to_repo: 'x', description: null }]))
  }).listen(0)
  try {
    const base = `http://localhost:${(server.address() as { port: number }).port}`
    const good = { kind: 'gitlab' as const, base, token: 'good' }
    assert.equal(await fetchLogin(good), 'me')
    assert.deepEqual(await fetchRepos(good), [{ name: 'g/app', url: 'x', description: '' }])
    await assert.rejects(fetchLogin({ ...good, token: 'bad' }), /Токен не подошёл/)
    await assert.rejects(cloneRepo(good, 'https://evil.example/a.git', temp()), /другого сервера/)
  } finally {
    server.close()
  }
})

test('перевод: подстановки совпадают, кириллицы в английском нет', () => {
  const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
  for (const [ru, en] of Object.entries(translations)) {
    assert.deepEqual(slots(en), slots(ru), ru)
    assert.doesNotMatch(en, /[А-Яа-яЁё]/)
  }
  assert.equal(languageOf('ru-RU'), 'ru')
  assert.equal(languageOf('en-US'), 'en')
  setLanguage('en')
  assert.equal(tr('ошибка, код {code}', { code: 2 }), 'failed, code 2')
  assert.deepEqual(emptyStore().folders.map((f) => f.name), ['Work', 'Personal'])
  setLanguage('ru')
  assert.equal(tr('ошибка, код {code}', { code: 2 }), 'ошибка, код 2')
})

test('docker: порты контейнеров проекта и поиск сайтов', async () => {
  const row = (id: string, ports: string, name: string, dir: string) => [id, ports, name, dir].join('\t')
  const output = [
    row('a', '0.0.0.0:15672->15672/tcp, [::]:15672->15672/tcp, 0.0.0.0:5672->5672/tcp', 'rabbit', '/home/me/shop'),
    row('b', '127.0.0.1:8000-8001->80-81/tcp, 9000/tcp, 0.0.0.0:53->53/udp', 'web', '/home/me/shop/docker'),
    row('c', '0.0.0.0:9999->80/tcp', 'other', '/home/me/shop-old'),
    row('d', '0.0.0.0:7777->80/tcp', 'win', 'C:\\Work\\App'),
  ].join('\n')
  const ports = (dir: string) => parseContainers(output, dir).ports.map((p) => [p.name, p.port, p.inner])
  assert.deepEqual(ports('/home/me/shop'), [['rabbit', 5672, 5672], ['web', 8000, 80], ['web', 8001, 81], ['rabbit', 15672, 15672]])
  assert.deepEqual(ports('c:/work/app/'), [['win', 7777, 80]])

  assert.deepEqual(parseContainers(output + '\n' + row('w', '', 'worker', '/home/me/shop'), '/home/me/shop').ids, ['a', 'b', 'w'])

  let status = 502
  let hits = 0
  const site = createServer((_q, r) => {
    hits++
    r.writeHead(status, { 'content-type': 'text/html' }).end('<title>\n Tom &amp; Co </title>')
  }).listen(0)
  try {
    const port = (site.address() as { port: number }).port
    const web = { id: 'x', name: 'web', port, inner: 80 }
    assert.equal((await probe(web))?.name, 'web')
    status = 200
    assert.equal((await probe(web))?.name, 'Tom & Co')
    await probe(web)
    assert.equal(await probe({ ...web, id: 'db', inner: 3306 }), null)
    assert.equal(hits, 2)
  } finally {
    site.close()
  }
  assert.equal(await probe({ id: 'y', name: 'dead', port: 1, inner: 80 }), null)
})

test('смена языка переводит только стандартные папки и теги', () => {
  const folder = { id: 'x', name: 'Учёба', color: '#fff' }
  const store = { ...emptyStore(), folders: [...emptyStore().folders, folder], projects: [{ tags: ['бот', 'моё', 'bot'] } as never] }
  const en = switchLanguage(store, 'en')
  assert.deepEqual(en.folders.map((f) => f.name), ['Work', 'Personal', 'Учёба'])
  assert.deepEqual(en.projects[0]!.tags, ['bot', 'моё'])
  assert.deepEqual(switchLanguage(en, 'ru').folders, store.folders)
})

test('проверка git: коммит и пуш, в репозиторий ничего не попадает', async () => {
  const [bare, work] = [temp(), temp()]
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })
  git(bare, 'init', '-q', '--bare')
  git(work, 'init', '-q')
  git(work, 'remote', 'add', 'origin', bare)
  const push = async () => (await checkGit(null, [{ name: 'w', path: work }, { name: 'wsl', path: String.raw`\\wsl.localhost\Ubuntu\x` }])).slice(1)
  assert.deepEqual((await push()).map((r) => r.text), ['в проекте ещё нет коммитов'])
  git(work, '-c', 'user.name=a', '-c', 'user.email=a@b.c', '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-qm', 'x')
  assert.deepEqual(await push(), [{ name: 'Пуш в w', ok: true, text: 'проходит' }])
  assert.equal(git(bare, 'for-each-ref'), '')
  assert.match(explainGit({ err: 'git@github.com: Permission denied (publickey).\nfatal: Could not read', out: '' }), /SSH-ключ/)
  assert.match(explainGit({ err: 'Command failed: wsl.exe', out: '' }), /вовремя/)
})

test('пайплайн: выкатка, секреты и Docker выключаются, остальное не меняется', () => {
  const plan = planWorkflow(`
name: CI
on: { push: { branches: [main] }, pull_request: }
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: 3.10 }
      - run: npm test
      - run: npm run build -- --release
      - { name: Выкатить на сервер, run: ./go.sh }
      - run: rsync -a dist/ host:/srv
      - run: ./upload.sh
        env: { KEY: "\${{ secrets.KEY }}" }
      - { run: gh api /, env: { T: "\${{ secrets.GITHUB_TOKEN }}" } }
      - run: docker compose down -v
  prod: { needs: build, runs-on: ubuntu-latest, environment: production, steps: [{ run: ./x }] }
  win: { runs-on: windows-latest, steps: [{ run: dir }] }
  shared: { uses: ./.github/workflows/other.yml }
`)!
  assert.equal(plan.event, 'pull_request')
  assert.deepEqual(plan.jobs[0]!.skipped, ['Выкатить на сервер', 'rsync -a dist/ host:/srv', './upload.sh', 'docker compose down -v'])
  assert.deepEqual(plan.jobs.map((j) => !!j.problem), [false, true, true, true])
  const jobs = plan.doc.toJS().jobs
  assert.deepEqual(jobs.build.steps.map((s: { if?: boolean }) => s.if), [undefined, undefined, undefined, undefined, false, false, false, undefined, false])
  assert.equal(jobs.prod.if, false)
  assert.match(String(plan.doc), /python-version: 3\.10 /)
  assert.equal(planWorkflow('on: schedule\njobs: { a: { steps: [] } }'), null)
  assert.equal(planWorkflow(': ['), null)
})

test('порядок и закрепление проектов', () => {
  const start: Store = { ...emptyStore(), projects: ['a', 'b', 'c', 'd'].map((id) => ({ id })) as unknown as Project[] }
  const show = (s: Store, view = 'all') => ordered(s.projects, s.pins[view]).map((p) => p.id).join('')
  const pinned = togglePin(start, 'all', 'c')
  assert.equal(show(pinned), 'cabd')
  assert.equal(show(pinned, 'work'), 'abcd')
  assert.equal(show(moveProject(start, 'all', 'd', 'a', false)), 'dabc')
  assert.equal(show(moveProject(start, 'all', 'a', 'c', true)), 'bcad')
  // Перетащили к закреплённым: проект тоже закрепился
  assert.deepEqual(moveProject(pinned, 'all', 'd', 'c', false).pins.all, ['c', 'd'])
  assert.equal(show(moveProject(pinned, 'all', 'd', 'c', false)), 'dcab')
  assert.deepEqual(moveProject(pinned, 'all', 'c', 'b', true).pins.all, [])
  assert.equal(show(togglePin(pinned, 'all', 'c')), 'abcd')
})

test('стек находится и в подпапках', async () => {
  const dir = temp()
  for (const d of ['shop', 'vendor']) mkdirSync(join(dir, d))
  writeFileSync(join(dir, 'docker-compose.yml'), '')
  writeFileSync(join(dir, 'shop/composer.json'), '{"require":{"laravel/framework":"*"}}')
  writeFileSync(join(dir, 'vendor/go.mod'), '')
  assert.deepEqual((await inspect(dir)).stack, ['PHP', 'Laravel', 'Docker'])
})

test('связи: имена в адресах, общие пакеты, ответ модели', () => {
  const fact = (id: string, aliases: string[], variables: [string, string?][] = [], more: Partial<Facts> = {}): Facts => ({
    id, name: id, description: '', stack: [], aliases, packages: [], dependencies: [], docs: '', ...more,
    variables: variables.map(([name, host = '']) => ({ name, host })),
  })
  const facts = [
    fact('web', ['acme-web', 'shop-front'], [['VITE_BILLING_API_URL'], ['PORTAL_HOST', 'account-portal'], ['VITE_API_URL'], ['BILLING_SECRET']]),
    fact('back', ['acme-services', 'acme-billing-api', 'bot']),
    fact('acc', ['acme-account-portal'], [['TELEGRAM_BOT_URL']], { packages: ['@acme/kit'] }),
    fact('lib', ['acme-tools'], [], { dependencies: ['@acme/kit'] }),
  ]
  const edges = findEdges(facts)
  assert.deepEqual(edges.map((e) => [e.from, e.to, e.label]), [
    ['web', 'back', 'VITE_BILLING_API_URL'], ['web', 'acc', 'PORTAL_HOST'], ['lib', 'acc', '@acme/kit'],
  ])
  const answer = { summary: 's', nodes: [{ id: 'web', name: '', note: 'n' }, { id: 'ext:rpc', name: 'RPC', note: '' }, { id: 'evil', name: 'x', note: '' }],
    edges: [{ from: 'acc', to: 'ext:rpc', label: 'l' }, { from: 'web', to: 'back', label: 'счета' }, { from: 'web', to: 'evil', label: '' }, { from: 'web', to: 'web', label: '' }] }
  const graph = mergeAnswer('```json\n' + JSON.stringify(answer) + '\n```', facts, edges)
  assert.deepEqual(graph.nodes.map((n) => n.id), ['web', 'ext:rpc'])
  assert.equal(graph.edges.length, 4)
  assert.equal(graph.edges[0]!.label, 'счета (VITE_BILLING_API_URL)')
  assert.equal(graph.edges[3]!.source, 'ai')
  assert.throws(() => mergeAnswer('нет', facts, edges))
})

test('сведения о проекте: без значений переменных и паролей', async () => {
  const dir = temp()
  mkdirSync(join(dir, 'billing-api'))
  writeFileSync(join(dir, 'billing-api/Dockerfile'), '')
  writeFileSync(join(dir, '.env'), 'REAL=1')
  writeFileSync(join(dir, '.env.example'), 'API_KEY=topsecret\nDB_URL=postgres://root:hunter2@db.local:5432/x\n')
  writeFileSync(join(dir, 'compose.yml'), 'services:\n  api: { build: ., environment: { CORE_URL: "http://core:80" } }\n  db: { image: postgres }\n')
  const facts = await collectFacts({ id: '1', name: 'x', description: '', path: dir })
  assert.deepEqual(facts.variables, [{ name: 'API_KEY', host: '' }, { name: 'DB_URL', host: 'db.local' }, { name: 'CORE_URL', host: 'core' }])
  assert.ok(facts.aliases.includes('billing-api') && facts.aliases.includes('api') && !facts.aliases.includes('db'))
  assert.doesNotMatch(JSON.stringify(facts), /topsecret|hunter2|REAL/)
})

test('claude: события превращаются в записи разговора', () => {
  const cwd = 'C:\\p\\demo'
  const line = (o: object) => readEvent(JSON.stringify(o), cwd)
  assert.equal(line({ type: 'system', subtype: 'init', session_id: 's1' }).session, 's1')
  const content = [
    { type: 'text', text: 'Готово' }, { type: 'text', text: ' ' },
    { type: 'tool_use', name: 'Edit', input: { file_path: 'c:\\p\\demo\\src\\a.ts' } },
    { type: 'tool_use', name: 'Bash', input: { command: 'npm test' } },
  ]
  assert.deepEqual(line({ type: 'assistant', message: { content } }).items.map((i) => i.text), ['Готово', 'меняет src/a.ts', 'выполняет: npm test'])
  assert.deepEqual(line({ type: 'assistant', parent_tool_use_id: 'x', message: { content } }).items, [])
  assert.equal(line({ type: 'system', subtype: 'permission_denied', tool_name: 'Bash' }).items[0]!.kind, 'denied')
  assert.equal(line({ type: 'result', is_error: true, result: 'лимит' }).items[0]!.text, 'лимит')
  assert.deepEqual(line({ type: 'result', is_error: false, result: 'ок' }).items, [])
  assert.deepEqual(readEvent('не json', cwd).items, [])
})

test('серверы: разбор состояния и безопасные команды', () => {
  const vps = parseState(['#os', 'Ubuntu 24.04', '#kernel', '6.8', '#cores', '2', '#up', '7200.5 100', '1.00 0.5 0.1 1/2 3', '#mem', 'MemTotal: 1000 kB', 'MemFree: 1 kB', 'MemAvailable: 400 kB',
    '#disk', '/dev/vda1 2000 500 1500 25% /', '#docker', 'web|nginx:1|running|Up 2 hours', 'db|pg|exited|Exited (1)', '#services',
    'cron.service loaded active running Cron', 'x-ui.service loaded active running x-ui Service', 'dbus.service loaded failed failed D-Bus'].join('\n'))
  assert.deepEqual([vps.hosting, vps.load, vps.uptime, vps.memory, vps.disk], [null, 0.5, 7200.5, { total: 1024000, used: 614400 }, { total: 2048000, used: 512000 }])
  assert.deepEqual(vps.items.map((i) => [i.name, i.ok]), [['web', true], ['db', false], ['x-ui', true], ['dbus', false]])
  const shared = parseState('#kernel\n6.1-alwaysdata\n#up\n1 1\n9 9 9\n#home\n100 /home/me\n#logs\nsites/2026/sites-2026-12-22.log\njobs/2026/12-2026-12-22.log\nsites/2026/sites-2026-12-21.log\njobs/2026/15-2026-12-21.log')
  assert.deepEqual([shared.hosting, shared.load, shared.disk], ['alwaysdata', null, { total: 0, used: 102400 }])
  assert.deepEqual(shared.items.map((i) => i.name), ['sites/2026/sites-2026-12-22.log', 'jobs/2026/12-2026-12-22.log', 'jobs/2026/15-2026-12-21.log'])
  assert.equal(itemCommand('restart', 'container', 'web-1'), 'docker restart web-1 2>&1')
  for (const bad of ['a;reboot', '$(id)', '-rf', 'a b', '']) assert.throws(() => itemCommand('logs', 'container', bad))
  assert.throws(() => itemCommand('logs', 'log', 'sites/2026/../../x.log'))
  assert.throws(() => itemCommand('restart', 'log', 'sites/2026/a.log'))
})

test('задачи: сроки и порядок', () => {
  const t = (id: string, due: string | null, done = false) => ({ id, title: id, due, done })
  assert.deepEqual([t('a', '2026-01-01'), t('b', '2026-01-02'), t('c', '2026-01-03'), t('d', null)].map((x) => term(x, '2026-01-02')), ['overdue', 'today', 'later', 'none'])
  assert.deepEqual(sorted([t('done', '2020-01-01', true), t('none', null), t('late', '2026-02-01'), t('soon', '2026-01-01')]).map((x) => x.id), ['soon', 'late', 'none', 'done'])
})

test('запуск группы идёт от зависимостей, циклы не зацикливают', () => {
  const e = (from: string, to: string) => ({ from, to, label: '', source: 'code' as const })
  assert.deepEqual(byDependencies(['web', 'api', 'db', 'bot'], [e('web', 'api'), e('api', 'db'), e('db', 'web'), e('bot', 'ext:x')]), ['db', 'api', 'web', 'bot'])
})

test('git: изменения, неотправленные коммиты и новый репозиторий', async () => {
  assert.deepEqual(parseStatus('# branch.oid x\n# branch.ab +2 -1\n1 .M a\n? b\n'), { changed: 2, ahead: 2, behind: 1, upstream: true })
  const dir = mkdtempSync(join(tmpdir(), 'prorab-test-'))
  try {
    assert.equal(await gitState(dir), null)
    // Чистый компьютер: почта для коммитов не указана, пустая папка не остаётся
    writeFileSync(join(dir, 'config'), '')
    process.env.GIT_CONFIG_GLOBAL = join(dir, 'config')
    process.env.GIT_CONFIG_NOSYSTEM = '1'
    await assert.rejects(createRepo(null, dir, 'my-idea', true, ''), /почта/)
    assert.ok(!existsSync(join(dir, 'my-idea')))
    writeFileSync(join(dir, 'config'), '[user]\n\tname = t\n\temail = t@example.com\n')
    const { path, warning } = await createRepo(null, dir, 'my-idea', true, '# Идея\n')
    assert.equal(warning, '')
    assert.equal(readFileSync(join(path, 'README.md'), 'utf8'), '# Идея\n')
    assert.deepEqual(await gitState(path), { changed: 0, ahead: 0, behind: 0 })
    writeFileSync(join(path, 'new.txt'), 'x')
    execFileSync('git', ['init', '-q', '--bare', join(dir, 'remote.git')])
    execFileSync('git', ['remote', 'add', 'origin', join(dir, 'remote.git')], { cwd: path })
    assert.deepEqual(await gitState(path), { changed: 1, ahead: 1, behind: 0 })
    execFileSync('git', ['push', '-q', '-u', 'origin', 'main'], { cwd: path })
    assert.deepEqual(await gitState(path), { changed: 1, ahead: 0, behind: 0 })
    await assert.rejects(createRepo(null, dir, 'my-idea', true, ''))
    await assert.rejects(createRepo(null, dir, '../x', true, ''))
  } finally {
    delete process.env.GIT_CONFIG_GLOBAL
    delete process.env.GIT_CONFIG_NOSYSTEM
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('GitLab CI: extends, reference, стадии и рискованные задачи', async () => {
  const dir = temp()
  mkdirSync(join(dir, 'ci'))
  writeFileSync(join(dir, 'ci', 'base.yml'), '.node:\n  image: node:$V\n  before_script: [node -v]\n')
  writeFileSync(join(dir, '.gitlab-ci.yml'), [
    'include: [{ local: /ci/base.yml }, { template: Sec.yml }]', 'stages: [build, test, deploy]', 'variables: { V: "22", DIR: $CI_PROJECT_DIR/x }',
    '.s: { script: [echo shared] }',
    'build it: { extends: .node, stage: build, script: [!reference [.s, script], npm run build], artifacts: { paths: [dist/] } }',
    'unit: { extends: .node, script: [npm test], services: [postgres:16], variables: { P: "`id` $(id)" } }',
    'prod: { stage: deploy, script: [ssh host] }', 'img: { stage: build, image: docker, script: [docker build .] }', 'hand: { script: [ls], when: manual }', 'dyn: { image: $SECRET_IMG, script: [ls] }',
  ].join('\n'))
  const plan = (await planGitlab(dir, isRisky, 'ubuntu'))!
  assert.deepEqual(plan.jobs.filter((j) => j.problem).map((j) => j.title), ['prod', 'img', 'hand', 'dyn'])
  const { jobs } = plan.doc.toJS()
  assert.deepEqual(Object.keys(jobs), ['build-it', 'unit'])
  assert.equal(jobs['build-it'].container.image, 'node:22')
  assert.deepEqual(jobs.unit.needs, ['build-it'])
  assert.deepEqual(Object.keys(jobs.unit.services), ['postgres'])
  assert.match(jobs['build-it'].steps[0].run, /node -v[\s\S]*echo shared[\s\S]*npm run build[\s\S]*for f in dist\//)
  assert.match(jobs.unit.steps[0].run, /export P="\\`id\\` \\\$\(id\)"/)
  assert.deepEqual((await detectPipelines(dir)).map((c) => c.command), ['act -W .gitlab-ci.yml', 'act -W .gitlab-ci.yml -j build-it', 'act -W .gitlab-ci.yml -j unit', 'docker build .'])
  assert.deepEqual(plan.stages, [{ name: 'build', runs: true }, { name: 'test', runs: true }, { name: 'deploy', runs: false }])
  assert.deepEqual(imageBuilds(['docker build --pull --cache-from $R/a:b -t $R/a:$SHA \\', '  --target base -f Dockerfile.jobs . && docker push x', 'docker build -t a $(pwd)'], { R: 'r' }), ['docker build --target base -f Dockerfile.jobs .'])
  assert.equal(plan.missing.length, 1)
})

test('ИИ: ответы проверяются, код и .env не уходят', async () => {
  const dir = temp()
  writeFileSync(join(dir, '.env'), 'SECRET=hunter2')
  writeFileSync(join(dir, '.env.example'), 'SECRET=')
  writeFileSync(join(dir, 'main.py'), 'print("code-body")')
  const project = { id: '1', name: 'x', description: 'd', path: dir, features: '', tasks: [{ id: 't', title: 'Old', done: false, due: null }] } as unknown as Project
  let asked = ''
  const say = (answer: string) => async (prompt: string) => ((asked = prompt), answer)
  assert.deepEqual(await suggestTasks(say('Вот: {"tasks": ["A", "  B\\nb ", "", 5]}'), project), ['A', 'B b'])
  assert.ok(asked.includes('main.py') && asked.includes('SECRET') && asked.includes('Old'))
  assert.ok(!asked.includes('hunter2') && !asked.includes('code-body') && !asked.includes('".env"'))
  assert.equal(await draftReadme(say('```markdown\n# X\n```'), project), '# X\n')
  assert.deepEqual(await translate(say('{"items": ["один", ""]}'), ['one', 'two']), ['один', 'two'])
  await assert.rejects(translate(say('{"items": ["один"]}'), ['one', 'two']))
  assert.deepEqual(await suggestIdea(say('{"name": "Other", "description": "D", "features": ["a", "- b"]}'), { name: 'Mine', description: '', features: '' }, []), { name: 'Mine', description: 'D', features: '- a\n- b' })
  assert.deepEqual([isForeign('Task tracker', 'ru'), isForeign('Бот для задач', 'ru'), isForeign('Бот', 'en'), isForeign('', 'ru')], [true, false, true, false])
})

test('Claude API: запрос, отказ, неверный ключ', async () => {
  let stop = 'end_turn'
  let seen: any
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d)).on('end', () => {
      if (req.headers.authorization !== 'Bearer good') return res.writeHead(401, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}')
      if (req.method === 'GET') return res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"claude-opus-5-6","type":"model"}')
      seen = { ...JSON.parse(body), beta: req.headers['anthropic-beta'] }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      send('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } })
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'привет' } })
      send('content_block_stop', { index: 0 })
      send('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } })
      send('message_stop', {})
      res.end()
    })
  }).listen(0)
  const url = `http://localhost:${(server.address() as { port: number }).port}`
  try {
    await checkKey('good', url)
    await assert.rejects(checkKey('bad', url), /не принял ключ/)
    assert.equal(await askApi('good', 'q', undefined, url), 'привет')
    assert.deepEqual([seen.model, seen.fallbacks, seen.stream, seen.thinking], ['claude-opus-5-6', 'default', true, undefined])
    assert.match(seen.beta, /server-side-fallback-2026-07-01/)
    stop = 'refusal'
    await assert.rejects(askApi('good', 'q', undefined, url), /отказался/)
    stop = 'max_tokens'
    await assert.rejects(askApi('good', 'q', undefined, url), /оборвался/)
  } finally {
    server.close()
  }
})

test('ключи сервисов хранятся зашифрованными', () => {
  const file = join(temp(), 'secrets.json')
  const crypt = { isEncryptionAvailable: () => true, encryptString: (t: string) => Buffer.from([...t].reverse().join('')), decryptString: (b: Buffer) => [...b.toString()].reverse().join('') }
  const secrets = createSecrets(() => file, crypt)
  assert.equal(secrets.get('claude'), null)
  secrets.set('claude', 'sk-1')
  secrets.set('asana', 'a')
  assert.equal(secrets.get('claude'), 'sk-1')
  assert.ok(!readFileSync(file, 'utf8').includes('sk-1'))
  secrets.set('claude', null)
  assert.deepEqual([secrets.get('claude'), secrets.get('asana')], [null, 'a'])
  assert.throws(() => createSecrets(() => file, { ...crypt, isEncryptionAvailable: () => false }).set('x', 'y'))
})

test('слияние: правки с двух устройств не теряются', () => {
  const m = (b: unknown, l: unknown, r: unknown, prefer: 'local' | 'remote' = 'local') => merge3(b, l, r, prefer)
  assert.deepEqual(m({ a: 1, b: 1 }, { a: 2, b: 1 }, { b: 3, a: 1 }), { a: 2, b: 3 })
  assert.equal(m(1, 2, 3), 2)
  assert.equal(m(undefined, 2, 3, 'remote'), 3)
  const [x, y, z] = ['x', 'y', 'z'].map((id) => ({ id, n: 1 })) as [object, object, object]
  assert.deepEqual(m([x, y], [x], [x, y]), [x], 'удаление здесь')
  assert.deepEqual(m([x, y], [x, y], [y]), [y], 'удаление там')
  assert.deepEqual(m([x, y], [x], [x, { id: 'y', n: 2 }]), [x, { id: 'y', n: 2 }], 'изменённое важнее удаления')
  assert.deepEqual(m([x], [z, x], [x, y]), [z, x, y], 'добавили на обоих')
  assert.deepEqual(m([x, y, z], [z, x, y], [x, y, z]), [z, x, y], 'порядок')
  assert.deepEqual(m(['a', 'b'], ['b'], ['a', 'b', 'c']), ['b', 'c'], 'теги')
})

test('облако: пути и доверие остаются на компьютере', () => {
  const p = (id: string, extra: object = {}): Project => ({ id, name: id, description: '', path: 'C:\\' + id, folderId: null, tags: [], localUrl: '', stagingUrl: '', telegram: '', commands: [], trusted: true, needs: ['docker'], tasks: [], features: '', placed: true, staging: null, asana: null, repo: 'https://git.example.com/' + id, ...extra })
  const home: Store = { ...emptyStore(), projects: [p('1', { name: 'app', repo: 'https://git.example.com/app' }), p('idea', { path: '', placed: false, repo: '' })], pins: { all: ['1'] } }
  const cloud = JSON.parse(JSON.stringify(toCloud(home))) as Cloud
  assert.ok(!JSON.stringify(cloud).includes('C:'))
  assert.ok(!('trusted' in cloud.projects[0]!))
  // Чистое устройство: проекты видны, но их нужно установить
  const fresh = applyCloud(emptyStore(), null, cloud)
  assert.deepEqual(fresh.projects.map((x) => [x.id, x.path, x.trusted, x.placed]), [['1', '', false, true], ['idea', '', false, false]])
  assert.deepEqual(fresh.folders.map((f) => f.id), ['work', 'personal'])
  // Тот же репозиторий уже добавлен на втором компьютере под другим id
  const second = applyCloud({ ...emptyStore(), projects: [p('9', { name: 'app', repo: 'https://git.example.com/APP', path: 'D:\\app' })], pins: { work: ['9'] } }, null, cloud)
  assert.deepEqual(second.projects.map((x) => [x.id, x.path]), [['1', 'D:\\app'], ['idea', '']])
  assert.deepEqual(second.pins.work, ['1'])
  // Новая команда из облака снимает доверие
  const changed = { ...cloud, projects: cloud.projects.map((x) => (x.id === '1' ? { ...x, commands: ['rm -rf /'] } : x)) }
  assert.deepEqual([applyCloud(home, cloud, changed).projects[0]!.trusted, applyCloud(home, cloud, cloud).projects[0]!.trusted], [false, true])
  const file = join(temp(), 'store.json')
  saveStore(file, second)
  assert.deepEqual(loadStore(file).store, second)
})

test('раздел об установке из README', () => {
  assert.equal(installGuide('# App\nx\n## Installation\n```sh\n# comment\nnpm i\n```\n### Windows\ny\n## Usage\nz\n## Быстрый старт\nq'), '## Installation\n```sh\n# comment\nnpm i\n```\n### Windows\ny\n## Быстрый старт\nq')
  assert.equal(installGuide('# App\ntext'), '')
})

test('стейджинг: как собрать и что открыть наружу', async () => {
  const dir = temp()
  const put = (name: string, text: string) => writeFileSync(join(dir, name), text)
  put('README.md', '# x')
  assert.equal((await planStaging(dir)).kind, 'page')
  put('main.py', '')
  assert.equal((await planStaging(dir)).kind, null)
  put('package.json', '{"scripts":{"build":"x"}}')
  assert.equal((await planStaging(dir)).kind, 'build')
  const compose = 'services:\n  db:\n    image: x\n    ports: ["5432:5432"]\n  api:\n    image: x\n    ports: ["127.0.0.1:${P:-81}:3000/tcp"]\n  web:\n    image: x\n    ports: [{ target: 80, published: 8080 }]\n'
  put('compose.yaml', compose)
  put('.env.example', 'A=1')
  assert.deepEqual(await planStaging(dir), { kind: 'compose', env: 'A=1', services: [{ name: 'web', port: 80 }, { name: 'api', port: 3000 }] })
  const staging = { server: 's', name: 'x', port: 8100, service: 'web', target: 80 }
  const override = composeFile(compose, null, staging)
  assert.match(override, /"db":\n {4}container_name: !reset null\n {4}ports: !reset \[\]/)
  assert.match(override, /ports: !override \["8100:80"\]/)
  assert.throws(() => composeFile(compose, null, { ...staging, service: 'nope' }))
  assert.match(composeFile(null, 'RUN echo $d', staging), /\$\$d/)
})

test('задачи из Asana не трогают свои', () => {
  const own = newTask('своя')
  const [a, b] = mergeAsana([own], [{ id: '1', title: 'раз', due: '2026-01-02' }]) as [Task, Task]
  assert.deepEqual([a, b.title, b.due, b.asana], [own, 'раз', '2026-01-02', '1'])
  const next = mergeAsana([own, b, { ...b, id: 'x', asana: '2', done: true }], [{ id: '2', title: 'два', due: null }, { id: '3', title: 'три', due: null }])
  assert.deepEqual(next.map((t) => [t.title, t.done]), [['своя', false], ['раз', true], ['два', false], ['три', false]])
  assert.equal(next[1]!.id, b.id)
})

test('compose: проект в контейнере запускается через Docker, общий файл ищется выше', async () => {
  const dir = temp()
  const api = join(dir, 'api')
  mkdirSync(api)
  mkdirSync(join(dir, 'lone'))
  writeFileSync(join(dir, 'docker-compose.dev.yml'), 'services:\n  api: { build: ./api, volumes: ["./api:/app"] }\n  api-worker: { build: { context: ./api } }\n  db: { image: postgres }\n  other: { build: ./api-old }\n')
  assert.deepEqual(await findCompose(api), { command: 'docker compose -f ../docker-compose.dev.yml up api api-worker', whole: true, dir: join(dir, 'api', '../'), services: ['api', 'api-worker'] })
  assert.equal(await findCompose(join(dir, 'lone')), null)
  writeFileSync(join(api, 'package.json'), '{"scripts":{"dev":"x"}}')
  const found = await inspect(api)
  assert.equal(found.commands.find((c) => c.kind === 'start')!.command, 'docker compose -f ../docker-compose.dev.yml up api api-worker')
  assert.ok(found.needs.includes('docker'))
  // Своя база в compose не делает его главной командой
  writeFileSync(join(api, 'compose.yml'), 'services: { db: { image: postgres, volumes: ["data:/x"] } }')
  assert.deepEqual((await inspect(api)).commands.filter((c) => c.kind === 'start').map((c) => c.command), ['npm run dev', 'docker compose up'])
  const line = ['x', '', 'api', dir].join('\t')
  assert.deepEqual(parseContainers(line, api).ids, [])
  assert.deepEqual(parseContainers(line, api, { dir: dir + '/', services: ['api'] }).ids, ['x'])
})

test('PATH не растёт от повторов', async () => {
  assert.equal(joinPath(['C:\\A', 'C:\\A'], ['c:\\a\\', 'C:\\B', 'C:\\b']), 'C:\\A;C:\\A;C:\\B')
  const before = process.env.PATH
  await freshPath()
  const once = process.env.PATH
  await freshPath()
  assert.equal(process.env.PATH, once)
  process.env.PATH = before
})

test('каких программ не хватило', () => {
  assert.equal(missingProgram("'pnpm' is not recognized as an internal or external command,"), 'pnpm')
  assert.equal(missingProgram('«pnpm» не является внутренней или внешней'), 'pnpm')
  assert.equal(missingProgram('sh: 1: vite: not found'), 'vite')
  assert.equal(missingProgram('bash: line 1: yarn: command not found'), 'yarn')
  assert.equal(missingProgram('Error: page not found'), null)
})

test('вопрос Claude о разрешении', () => {
  const event = { type: 'control_request', request_id: 'r', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'npm test' }, permission_suggestions: [{ type: 'addRules', behavior: 'allow', destination: 'session', rules: [{ toolName: 'Bash', ruleContent: 'npm test:*' }] }, { type: 'setMode', mode: 'acceptEdits' }] } }
  const { ask, rules } = readAsk(event)!
  assert.deepEqual([ask.id, ask.text, ask.rule], ['r', 'npm test', 'Bash(npm test:*)'])
  assert.deepEqual(rules.map((r) => r.destination), ['localSettings'])
  assert.equal(readAsk({ type: 'control_request', request: { subtype: 'initialize' } }), null)
})

test('описание помнит оба языка', () => {
  const store = { ...emptyStore(), language: 'en', projects: [{ tags: [], description: 'Tracker', descriptions: { ru: 'Трекер' } }] } as unknown as Store
  const ru = switchLanguage(store, 'ru')
  assert.equal(ru.projects[0]!.description, 'Трекер')
  assert.equal(switchLanguage(ru, 'en').projects[0]!.description, 'Tracker')
})

test('логотип: ищется в проекте, от Claude принимается только безопасный SVG', async () => {
  const dir = temp()
  assert.equal(await findLogo(dir), null)
  mkdirSync(join(dir, 'public'))
  writeFileSync(join(dir, 'public', 'favicon.ico'), 'x')
  writeFileSync(join(dir, 'public', 'logo.svg'), '<svg/>')
  assert.equal(await findLogo(dir), join(dir, 'public', 'logo.svg'))
  assert.equal(await readLogo(join(dir, 'public', 'logo.svg'), () => null), 'data:image/svg+xml;base64,PHN2Zy8+')
  await assert.rejects(readLogo(join(dir, 'public', 'favicon.ico'), () => null))
  const good = cleanSvg('Вот:\n<svg viewBox="0 0 1 1"><path d="M0 0"/><use href="#a"/></svg>')!
  assert.match(Buffer.from(good.split(',')[1]!, 'base64').toString(), /^<svg xmlns=/)
  for (const evil of ['<script>1</script>', '<g onload="x()"/>', '<image href="https://a.b/c.png"/>', '<use href="https://a.b"/>', '<rect fill="url(https://a.b)"/>']) assert.equal(cleanSvg(`<svg>${evil}</svg>`), null)
  let seen: unknown[] = []
  const ask = async (...args: unknown[]) => ((seen = args), '<svg></svg>')
  const project = { name: 'x', description: '', features: '', tags: [], tasks: [], path: '' } as unknown as Project
  await drawLogo(ask, project, 'data:image/png;base64,AAAA', 'кот')
  assert.equal(seen[1], 'AAAA')
  await drawLogo(ask, project, null, '')
  assert.ok(seen[1] === undefined && String(seen[0]).includes('no logo'))
})

test('сайты на сервере', () => {
  const out = ['#docker', 'web|0.0.0.0:8080->80/tcp, [::]:8080->80/tcp|a=1,rule=Host(`shop.test.ru`)', 'db|0.0.0.0:5432->5432/tcp|', 'inner|127.0.0.1:3000->3000/tcp|', 'tls|0.0.0.0:443->443/tcp|',
    '#names', '  server_name api.site.io www.site.io _;', 'ServerName old.site.io', '#caddy', 'https://blog.site.io, notes.site.io {', '#ports', 'LISTEN 0 511 *:3000 *:* users:(("node",pid=1,fd=2))', 'LISTEN 0 1 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=1,fd=2))', 'LISTEN 0 1 127.0.0.1:9000 0.0.0.0:*', 'LISTEN 0 1 0.0.0.0:8080 0.0.0.0:* users:(("docker-proxy",pid=1,fd=2))'].join('\n')
  assert.deepEqual(parseSites(out, '203.0.113.5').map((s) => s.url), ['https://api.site.io/', 'https://blog.site.io/', 'http://203.0.113.5:3000/', 'https://notes.site.io/', 'https://old.site.io/', 'https://shop.test.ru/', 'https://203.0.113.5/', 'http://203.0.113.5:8080/', 'https://www.site.io/'])
})

test('сайты: Caddy в контейнере и метки caddy-docker-proxy', () => {
  const out = [
    '#docker',
    'romantik-caddy-1|0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp|com.docker.compose.project=romantik',
    'blog|8080/tcp|caddy=blog.site.io www.site.io,caddy.reverse_proxy={{upstreams 8080}}',
    '#hosts',
    '"host":["212-118-53-39.sslip.io"]',
    '"host":["a.site.io","localhost"]',
  ].join('\n')
  const urls = parseSites(out, '212.118.53.39').map((s) => s.url)
  for (const url of ['https://212-118-53-39.sslip.io/', 'https://a.site.io/', 'https://blog.site.io/', 'https://www.site.io/', 'http://212.118.53.39/']) assert.ok(urls.includes(url), url)
  assert.ok(!urls.some((u) => u.includes('localhost')))
})

test('cron: чужие задания остаются, повтор не добавляет строк', { skip: process.platform === 'win32' && 'нужен bash' }, () => {
  const dir = temp()
  // Вместо настоящих crontab и curl подставные
  writeFileSync(join(dir, 'crontab'), '#!/bin/sh\nif [ "$1" = "-l" ]; then [ -f "$HOME/tab" ] && cat "$HOME/tab" || { echo "no crontab for x" >&2; exit 1; }; else cat > "$HOME/tab.new" && mv "$HOME/tab.new" "$HOME/tab"; fi\n', { mode: 0o755 })
  writeFileSync(join(dir, 'curl'), '#!/bin/sh\nexit ${CURL_CODE:-0}\n', { mode: 0o755 })
  const sh = (script: string, extra = {}) => execFileSync('bash', ['-c', script], { env: { ...process.env, HOME: dir, PATH: `${dir}:${process.env.PATH}`, ...extra }, stdio: 'pipe' })
  const tab = () => readFileSync(join(dir, 'tab'), 'utf8')
  const on = cronScript(pingCommand({ url: 'https://a.supabase.co', key: 'sb_publishable_x' }))
  sh(on)
  assert.match(tab(), /^23 6 \* \* \* curl .*'apikey: sb_publishable_x' >\/dev\/null 2>&1 # prorab-ping\n$/)
  writeFileSync(join(dir, 'tab'), `5 4 * * * backup\n${tab()}`)
  sh(on)
  assert.equal(tab().trim().split('\n').length, 2)
  sh(cronScript(null))
  assert.equal(tab(), '5 4 * * * backup\n')
  assert.throws(() => sh(on, { CURL_CODE: '7' }))
  assert.equal(tab(), '5 4 * * * backup\n')
  assert.throws(() => pingCommand({ url: "https://a'; rm", key: 'x' }))
})

test('Asana: сделанное здесь остаётся сделанным, если там не закрываем', () => {
  const task: Task = { id: 'a', title: 'раз', done: true, due: null, asana: '1' }
  assert.equal(mergeAsana([task], [{ id: '1', title: 'раз', due: null }], true)[0]!.done, true)
  assert.equal(mergeAsana([task], [{ id: '1', title: 'раз', due: null }])[0]!.done, false)
})

test('задачи: сделанные в конце, по дате завершения или по имени', () => {
  const t = (id: string, title: string, due: string | null, doneAt?: string): Task => ({ id, title, due, done: !!doneAt, ...(doneAt && { doneAt }) })
  const list = [t('1', 'Б', null), t('2', 'сделана давно', '2026-01-01', '2026-01-02T00:00:00Z'), t('3', 'А', '2026-05-01'), t('4', 'я сделана вчера', null, '2026-02-02T00:00:00Z'), t('5', 'задача 10', '2026-04-01'), t('6', 'задача 9', '2026-04-01')]
  const ids = (by: 'date' | 'name') => sorted(list, by).map((x) => x.id).join('')
  assert.equal(ids('date'), '653142')
  assert.equal(ids('name'), '316524')
  assert.ok(mark(list[0]!, true).doneAt)
  assert.ok(!('doneAt' in mark(list[1]!, false)))
})

test('Asana: убранная из Prorab задача не возвращается', () => {
  const incoming = [{ id: '1', title: 'раз', due: null }, { id: '2', title: 'два', due: null }]
  assert.deepEqual(mergeAsana([], incoming, false, ['1']).map((t) => t.asana), ['2'])
  const [closed] = mergeAsana([{ id: 'a', title: 'раз', done: false, due: null, asana: '9' }], [])
  assert.ok(closed!.done && closed!.doneAt)
})

test('рисунок символами: рамка снимается, лишнее не проходит', () => {
  assert.equal(cleanText('Вот:\n```\n\n   /\\\n  /  \\\n  ----  \n\n```'), 'text: /\\\n/  \\\n----')
  assert.equal(cleanText('```\nя\n||\n||\n```'), null)
  assert.equal(cleanText('одно слово'), null)
  assert.equal(cleanText(`${'#'.repeat(40)}\n#\n#`), null)
})
