import { randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse, stringify } from 'yaml'
import { tr } from '../shared/i18n.ts'
import type { Project, Staging, StagingPlan, StagingServer } from '../shared/types'
import { NOT_WEB } from './docker.ts'
import { exec, systemTar } from './exec.ts'
import { explainGit } from './git.ts'
import { parseWslPath } from './runner.ts'
import { run, sshArgs } from './servers.ts'
import { listServers } from './ssh.ts'

type Json = Record<string, any>
const COMPOSE = ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml']

/** Порт внутри контейнера: "8080:80", "127.0.0.1:8080:80/tcp", "${PORT:-3000}:3000" или { target: 80 } */
function innerPort(value: unknown): number {
  if (value && typeof value === 'object') return Number((value as Json).target) || 0
  const plain = String(value).replace(/\$\{\w+:?-(\d+)\}/g, '$1').replace(/\/\w+$/, '')
  return Number(plain.split(':').pop()) || 0
}

const composeServices = (text: string): Json => {
  try {
    return parse(text, { merge: true })?.services ?? {}
  } catch {
    return {}
  }
}

/** Как поднять проект на сервере. kind = null, если Prorab сам не разберётся */
export async function planStaging(path: string): Promise<StagingPlan> {
  const files = await readdir(path)
  const read = (name: string) => readFile(join(path, name), 'utf8').catch(() => '')
  const env = await read(files.find((f) => /^\.env\.(example|sample|dist)$/.test(f)) ?? '.env.example')
  const plan = (kind: StagingPlan['kind'], services: StagingPlan['services'] = []): StagingPlan => ({ kind, services, env })

  const compose = COMPOSE.find((f) => files.includes(f))
  if (compose) {
    const services = Object.entries(composeServices(await read(compose))).flatMap(([name, s]: [string, Json]) =>
      [...(s?.ports ?? []), ...(s?.expose ?? [])].map((p) => ({ name, port: innerPort(p) })).filter((x) => x.port && !NOT_WEB.has(x.port)))
    const rank = (name: string) => (/web|site|nginx|front|app|proxy|caddy/i.test(name) ? 0 : 1)
    const unique = services.filter((s, i) => services.findIndex((x) => x.name === s.name && x.port === s.port) === i)
    return unique.length ? plan('compose', unique.sort((a, b) => rank(a.name) - rank(b.name))) : plan(null)
  }
  if (files.includes('Dockerfile')) {
    const port = Number((await read('Dockerfile')).match(/^\s*EXPOSE\s+(\d+)/im)?.[1]) || 3000
    return plan('dockerfile', [{ name: 'app', port }])
  }
  if (files.includes('package.json')) {
    let scripts: Json = {}
    try {
      scripts = JSON.parse(await read('package.json')).scripts ?? {}
    } catch {
      // Битый package.json: команд нет
    }
    if (scripts.start) return plan('node', [{ name: 'app', port: 3000 }])
    if (scripts.build) return plan('build', [{ name: 'app', port: 80 }])
  }
  if (files.includes('index.html')) return { ...plan('static', [{ name: 'app', port: 80 }]), env: '' }
  const empty = files.every((f) => /^\.|^(readme|license|changelog)(\.\w+)?$/i.test(f))
  return empty ? { ...plan('page', [{ name: 'app', port: 80 }]), env: '' } : plan(null)
}

const CADDY = ['FROM caddy:2-alpine', 'COPY . /srv', 'CMD ["caddy", "file-server", "--root", "/srv", "--listen", ":80"]']

function dockerfile(kind: 'node' | 'build' | 'static' | 'page', files: string[], hasBuild: boolean, port: number): string {
  if (kind === 'static' || kind === 'page') return CADDY.join('\n')
  const install = files.includes('pnpm-lock.yaml') ? 'corepack enable && pnpm install --frozen-lockfile'
    : files.includes('yarn.lock') ? 'corepack enable && yarn install'
    : files.includes('package-lock.json') ? 'npm ci' : 'npm install'
  const base = ['FROM node:24-slim AS app', 'ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0', 'WORKDIR /app', 'COPY . .', `RUN ${install}`, ...(hasBuild ? ['RUN npm run build'] : [])]
  if (kind === 'node') return [...base, `ENV NODE_ENV=production HOST=0.0.0.0 PORT=${port}`, 'CMD ["npm", "start"]'].join('\n')
  return [...base, 'RUN for d in dist build out; do if [ -f "$d/index.html" ]; then mv "$d" /site; break; fi; done; test -d /site', ...CADDY].join('\n').replace('COPY . /srv', 'COPY --from=app /site /srv')
}

/** Дополнение к compose проекта или весь compose, если своего у проекта нет. Наружу открыт только один порт */
export function composeFile(text: string | null, build: string | null, staging: Staging): string {
  const port = `${staging.port}:${staging.target}`
  if (text === null) {
    // Знак $ compose принял бы за свою переменную
    return stringify({ services: { app: { build: build ? { context: '.', dockerfile_inline: `${build.replaceAll('$', '$$$$')}\n` } : '.', ports: [port], restart: 'unless-stopped', environment: { PORT: String(staging.target) }, env_file: [{ path: '.env', required: false }] } } })
  }
  const services = composeServices(text)
  if (!Object.hasOwn(services, staging.service)) throw new Error(tr('В compose нет сервиса {name}', { name: staging.service }))
  const lines = Object.keys(services).flatMap((name) => [
    `  ${JSON.stringify(name)}:`,
    // Имя контейнера могло быть занято другим проектом
    '    container_name: !reset null',
    ...(name === staging.service ? [`    ports: !override ["${port}"]`, '    restart: unless-stopped'] : ['    ports: !reset []']),
  ])
  return `services:\n${lines.join('\n')}\n`
}

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`
const DOCKER = `D=docker; docker info >/dev/null 2>&1 || D="sudo -n docker"`

function checked(staging: Staging): Staging {
  const { name, server, port, target } = staging
  const isPort = (n: number) => Number.isInteger(n) && n > 0 && n < 65536
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(name) || !isPort(port) || !isPort(target) || !/^[\w.-]+$/.test(staging.service)) throw new Error(tr('Неверный формат данных'))
  if (!listServers().some((s) => s.alias === server)) throw new Error(tr('Такого сервера нет в ~/.ssh/config'))
  return staging
}

/** Папку на сервере трогаем, только если её создал Prorab для этого же проекта */
const guard = (name: string, id: string) => `base="$HOME/prorab/${name}"
if [ -d "$base" ] && [ "$(cat "$base/.id" 2>/dev/null)" != ${quote(id)} ] && [ "$(ls -A "$base" | grep -vx .incoming)" ]; then echo ${quote(tr('На сервере уже есть папка ~/prorab/{name} другого проекта. Выберите другое имя', { name }))}; exit 3; fi`

export function deployScript(staging: Staging, id: string, compose: string | null): string {
  const { name, port, service } = staging
  return `set -eu
export LC_ALL=C
in="$HOME/prorab/${name}/.incoming"
trap 'rm -rf "$in"' EXIT
${guard(name, id)}
${DOCKER}
cd "$base"
printf %s ${quote(id)} > .id
mkdir -p app
tar --quoting-style=literal -tf .incoming/app.tar | grep -v '/$' | sort > .incoming/files
if [ -f files ]; then comm -23 files .incoming/files | while IFS= read -r f; do rm -f -- "app/$f"; done; fi
tar -xf .incoming/app.tar -C app --no-same-owner
mv .incoming/files files
mv .incoming/prorab.yml prorab.yml
if [ -f .incoming/env ]; then install -m 600 .incoming/env env; fi
if [ -f env ]; then install -m 600 env app/.env; fi
C="$D compose -p prorab-${name} --project-directory app ${compose ? `-f app/${compose} ` : ''}-f prorab.yml"
$C config --format json > .incoming/config.json || { echo ${quote(tr('Docker Compose не принял настройки. Нужна версия 2.24 или новее'))}; exit 4; }
open=$(grep -o '"published": *"[^"]*"' .incoming/config.json | grep -o '[0-9][0-9-]*' | sort -u | tr '\\n' ' ')
if [ "$open" != "${port} " ] || grep -q '"network_mode": *"host"' .incoming/config.json; then echo ${quote(tr('Проект открыл бы наружу лишние порты, поэтому выкатка остановлена:'))} "$open"; exit 5; fi
$C up -d --build --remove-orphans
$D image prune -f --filter label=com.docker.compose.project=prorab-${name} >/dev/null 2>&1 || true
if command -v curl >/dev/null; then
  i=0
  until curl -s -o /dev/null -m 3 http://127.0.0.1:${port}/; do
    i=$((i+1))
    if [ $i -ge 30 ]; then $C logs --tail 60 ${service}; echo ${quote(tr('Контейнеры запущены, но сайт не отвечает. Последние строки его лога выше'))}; exit 6; fi
    sleep 1
  done
fi
$C ps
echo ${quote(tr('Стейджинг обновлён'))}
`
}

/** Пакет с Compose v2: в Ubuntu и в репозитории самого Docker он называется по-разному */
const FIND_COMPOSE = `P=; for p in docker-compose-plugin docker-compose-v2; do [ -z "$P" ] && apt-cache policy $p 2>/dev/null | grep -q 'Candidate: [0-9]' && P=$p; done`
const ROOT = `R=; [ "$(id -u)" = 0 ] || R='sudo -n'`

export async function installCompose(alias: string) {
  await run(alias, `export LC_ALL=C DEBIAN_FRONTEND=noninteractive; ${ROOT}; ${FIND_COMPOSE}; [ -n "$P" ] && $R apt-get install -y --no-remove --no-upgrade --no-install-recommends $P >&2 </dev/null && docker compose version`, 240_000)
}

/** Свободные ресурсы и порт. Ничего не меняет */
export async function checkStagingServer(alias: string, name: string): Promise<StagingServer> {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(tr('Неверный формат данных'))
  const out = await run(alias, `export LC_ALL=C; ${DOCKER}
echo "#docker $(command -v docker >/dev/null && { $D info >/dev/null 2>&1 && echo ok || echo closed; })"
echo "#compose $(command -v docker >/dev/null && $D compose version --short 2>/dev/null)"
${ROOT}; ${FIND_COMPOSE}
echo "#install $([ -n "$P" ] && $R true 2>/dev/null && echo 1)"
echo "#mem $(awk '/^MemAvailable/{print $2}' /proc/meminfo)"
echo "#disk $(df -Pk "$HOME" | awk 'NR==2{print $4}')"
echo "#env $(test -f "$HOME/prorab/${name}/env" && echo 1)"
echo "#ports" $(ss -ltnH 2>/dev/null | awk '{print $4}' | sed 's/.*://' | sort -un)
exit 0`)
  const get = (key: string) => out.match(new RegExp(`^#${key} *(.*)$`, 'm'))?.[1]?.trim() ?? ''
  const [major = 0, minor = 0] = get('compose').replace(/^v/, '').split('.').map(Number)
  const old = major < 2 || (major === 2 && minor < 24)
  const text =
    !get('docker') ? tr('На этом сервере не установлен Docker. Стейджинг работает только с ним')
    : get('docker') !== 'ok' ? tr('Docker на сервере есть, но он остановлен или пользователь не в группе docker')
    : !get('compose') ? tr('Docker на сервере есть, но в нём нет команды docker compose. Старая программа docker-compose не подходит')
    : old ? tr('На сервере Docker Compose {version}, а нужен 2.24 или новее', { version: get('compose') }) : ''
  const used = new Set(get('ports').split(' ').map(Number))
  let port = 8100
  while (used.has(port)) port++
  return { memory: Number(get('mem')) * 1024, disk: Number(get('disk')) * 1024, port, env: get('env') === '1', ...(text && { problem: { text, install: !get('compose') && get('docker') === 'ok' && get('install') === '1' } }) }
}

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** Страница для идеи, у которой ещё нет кода */
const ideaPage = ({ name, description, features }: Project) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(name)}</title>
<style>body{max-width:40rem;margin:15vh auto;padding:0 1.5rem;font:18px/1.6 system-ui;color:#e6e9eb;background:#23272b}h1{color:#1793d1}p{white-space:pre-line}</style>
<h1>${escapeHtml(name)}</h1><p>${escapeHtml(description)}</p><p>${escapeHtml(features)}</p>
`

/** Собирает посылку для сервера и команду, которая её отправит. env = null оставляет прежний .env */
export async function prepareStaging(dir: string, project: Project, env: string | null): Promise<{ shell: string; clean(): Promise<void> }> {
  if (!project.staging) throw new Error(tr('У проекта нет стейджинга'))
  const staging = checked(project.staging)
  const { kind } = await planStaging(project.path)
  if (!kind) throw new Error(tr('Prorab не понял, как собрать проект. Добавьте в него Dockerfile'))
  const files = await readdir(project.path)
  const compose = COMPOSE.find((f) => files.includes(f)) ?? null
  const work = join(dir, randomBytes(4).toString('hex'))
  const clean = () => rm(work, { recursive: true, force: true, maxRetries: 3 })
  const tar = async (target: string, from: string) => {
    const { code, err } = await exec(systemTar, ['-cf', target, '-C', from, '.'], { timeout: 120_000 })
    if (code !== 0) throw new Error(err.trim() || tr('Не удалось собрать архив'))
  }
  try {
    await mkdir(join(work, 'send'), { recursive: true })
    const archive = join(work, 'send', 'app.tar')
    if (kind === 'page') {
      await mkdir(join(work, 'page'))
      await writeFile(join(work, 'page', 'index.html'), ideaPage(project))
      await tar(archive, join(work, 'page'))
    } else {
      // Только закоммиченное, поэтому .env и мусор не уедут. Окончания строк нужны как в Linux
      // ponytail: подмодули и файлы Git LFS в архив не попадают, добавить, если понадобятся
      const args = ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'archive', '--format=tar', '-o']
      const wsl = parseWslPath(project.path)
      const result = wsl
        ? await exec('wsl.exe', ['-d', wsl.distro, '--cd', wsl.path, '--exec', 'git', ...args, (await exec('wsl.exe', ['-d', wsl.distro, '--exec', 'wslpath', '-u', archive.replaceAll('\\', '/')])).out.trim(), 'HEAD'], { timeout: 120_000 })
        : await exec('git', [...args, archive, 'HEAD'], { cwd: project.path, timeout: 120_000 })
      if (result.code !== 0) throw new Error(tr('Стейджинг берёт код из последнего коммита, но git его не отдал: {error}', { error: explainGit(result) }))
    }
    const read = (name: string) => readFile(join(project.path, name), 'utf8')
    const hasBuild = kind === 'build' || kind === 'node' && !!JSON.parse(await read('package.json')).scripts?.build
    const build = kind === 'compose' || kind === 'dockerfile' ? null : dockerfile(kind, files, hasBuild, staging.target)
    const put = (name: string, text: string) => writeFile(join(work, 'send', name), text.replaceAll('\r\n', '\n'), { mode: 0o600 })
    await put('prorab.yml', composeFile(kind === 'compose' ? await read(compose!) : null, build, staging))
    await put('deploy.sh', deployScript(staging, project.id, kind === 'compose' ? compose : null))
    if (env !== null && kind !== 'static' && kind !== 'page') await put('env', env.endsWith('\n') ? env : `${env}\n`)
    const payload = join(work, 'payload.tar')
    await tar(payload, join(work, 'send'))
    const folder = `prorab/${staging.name}/.incoming`
    const remote = `umask 022; mkdir -p ${folder} && chmod 700 prorab && tar -xf - -C ${folder} --no-same-owner && bash ${folder}/deploy.sh 2>&1`
    return { shell: `ssh ${sshArgs(staging.server).join(' ')} "${remote}" < "${payload}"`, clean }
  } catch (e) {
    await clean()
    throw e
  }
}

/** Удаляет контейнеры, данные и папку стейджинга */
export async function removeStaging(project: Project): Promise<void> {
  if (!project.staging) return
  const { server, name } = checked(project.staging)
  await run(server, `export LC_ALL=C
${guard(name, project.id)} >&2
${DOCKER}
set -e
$D compose -p prorab-${name} down -v --remove-orphans --rmi local 2>&1
rm -rf "$base" 2>/dev/null || sudo -n rm -rf "$base"`, 180_000)
}
