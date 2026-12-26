import { tr } from '../shared/i18n.ts'
import type { Site } from '../shared/types'
import { NOT_WEB } from './docker.ts'
import { run } from './servers.ts'
import { listServers } from './ssh.ts'

/** Только чтение: контейнеры и программы с открытыми портами, имена сайтов из настроек веб-серверов */
const SCRIPT = `export LC_ALL=C
D=docker; docker info >/dev/null 2>&1 || D="sudo -n docker"
echo '#docker'; command -v docker >/dev/null && $D ps --format '{{.Names}}|{{.Ports}}|{{.Labels}}' 2>/dev/null
echo '#names'; cat /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf 2>/dev/null | grep -E '^[[:space:]]*server_name[[:space:]]'
cat /etc/apache2/sites-enabled/* /etc/httpd/conf.d/*.conf 2>/dev/null | grep -iE '^[[:space:]]*Server(Name|Alias)[[:space:]]'
echo '#caddy'; cat /etc/caddy/Caddyfile 2>/dev/null | grep -E '^[^#[:space:]({].*[{]'
# Веб-серверы в контейнерах держат настройки у себя внутри. caddy adapt подставляет {$DOMAIN} и import, сам Caddy при этом не трогается
C=$(command -v docker >/dev/null && $D ps --format '{{.Names}} {{.Image}}' 2>/dev/null)
echo '#hosts'; command -v caddy >/dev/null && caddy adapt --config /etc/caddy/Caddyfile 2>/dev/null | grep -o '"host":\\[[^]]*\\]'
echo "$C" | awk '$2 ~ "(^|/)caddy[^/]*(:|$)" {print $1}' | while read -r c; do $D exec "$c" caddy adapt --config /etc/caddy/Caddyfile 2>/dev/null | grep -o '"host":\\[[^]]*\\]'; done
echo '#names'; echo "$C" | awk '$2 ~ "(^|/)(nginx|openresty)[^/]*(:|$)" {print $1}' | while read -r c; do $D exec "$c" sh -c 'cat /etc/nginx/conf.d/*.conf /etc/nginx/sites-enabled/* 2>/dev/null' | grep -E '^[[:space:]]*server_name[[:space:]]'; done
echo "$C" | awk '$2 ~ "(^|/)httpd[^/]*(:|$)" {print $1}' | while read -r c; do $D exec "$c" sh -c 'cat /usr/local/apache2/conf/httpd.conf /usr/local/apache2/conf/extra/*.conf 2>/dev/null' | grep -iE '^[[:space:]]*Server(Name|Alias)[[:space:]]'; done
echo '#ports'; ss -ltnpH 2>/dev/null
exit 0`

const isDomain = (name: string) => /^(?=.*[a-z])([\w-]+\.)+[a-z][\w-]*$/i.test(name) && !/^(localhost|example\.com)$|\.(local|internal)$/i.test(name)

export function parseSites(output: string, host: string): Site[] {
  const found = new Map<string, Site>()
  const add = (name: string, url: string) => found.has(url) || found.set(url, { name, url })
  const at = host.includes(':') ? `[${host}]` : host
  let part = ''
  for (const line of output.split(/\r?\n/)) {
    if (/^#[a-z]+$/.test(line)) part = line.slice(1)
    else if (part === 'docker') {
      const [name = '', ports = '', labels = ''] = line.split('|')
      for (const [, domain] of labels.matchAll(/Host\(`([^`]+)`/g)) if (isDomain(domain!)) add(domain!, `https://${domain}/`)
      // caddy-docker-proxy: адрес в метке caddy=example.com
      for (const [, list] of labels.matchAll(/(?:^|,)caddy(?:_\d+)?=([^,]+)/g)) for (const word of list!.split(/\s+/)) {
        const domain = word.replace(/^https?:\/\//, '').replace(/[:/].*$/, '')
        if (isDomain(domain)) add(domain, `https://${domain}/`)
      }
      for (const [, address, port, inner] of ports.matchAll(/(\S+):(\d+)->(\d+)\/tcp/g)) {
        // Открытое только самому серверу отсюда не увидеть
        if (/^(127\.|\[::1\])/.test(address!) || NOT_WEB.has(Number(inner))) continue
        add(name, Number(inner) === 443 ? `https://${at}${port === '443' ? '' : `:${port}`}/` : `http://${at}${port === '80' ? '' : `:${port}`}/`)
      }
    } else if (part === 'ports') {
      // Имя программы видно, только если она запущена от того же пользователя или вход от root
      const [, address, port] = line.match(/^\S+\s+\d+\s+\d+\s+(\S+):(\d+)\s/) ?? []
      const program = line.match(/\(\("([^"]+)"/)?.[1] ?? ''
      if (!port || /^(127\.|\[::1\])/.test(address!) || NOT_WEB.has(Number(port)) || port === '53' || /^(docker-proxy|sshd|systemd|named|dnsmasq|xray)/.test(program)) continue
      add(program || tr('порт {port}', { port }), port === '443' ? `https://${at}/` : `http://${at}${port === '80' ? '' : `:${port}`}/`)
    } else if (part === 'hosts') {
      // "host":["a.example.com","b.example.com"] из caddy adapt
      for (const [, domain] of line.matchAll(/"([^"]+)"/g)) if (domain !== 'host' && isDomain(domain!)) add(domain!, `https://${domain}/`)
    } else {
      const words = part === 'caddy' ? line.replace(/\{.*$/, '').split(/[\s,]+/) : line.trim().replace(/;.*$/, '').split(/\s+/).slice(1)
      for (const word of words) {
        const domain = word.replace(/^https?:\/\//, '').replace(/[:/].*$/, '')
        if (isDomain(domain)) add(domain, `https://${domain}/`)
      }
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export async function findSites(alias: string): Promise<Site[]> {
  return parseSites(await run(alias, SCRIPT), listServers().find((s) => s.alias === alias)!.host)
}
