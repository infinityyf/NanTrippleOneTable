// Root-owned helper for sites with individual certificates. Never read a request's contents.
// Its filename is a signed, expiring tuple. No project inputs are passed to a shell.
import {
  readFileSync,
  readdirSync,
  writeFileSync,
  existsSync,
  renameSync,
  unlinkSync,
  statSync,
} from 'node:fs'
import { verify } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const queue = '/var/lib/nan-table-delivery/requests/'
const keys = [readFileSync('/etc/nan-table/delivery.pem')]
if (existsSync('/etc/nan-table/automatic.pem')) keys.push(readFileSync('/etc/nan-table/automatic.pem'))
const { NAN_ORIGIN, NAN_GAME_ORIGIN, GAME_PORT } = process.env
const domain = new URL(NAN_GAME_ORIGIN).hostname
assert(/^[a-z0-9.-]+$/.test(domain) && GAME_PORT === '4311')
const exec = (cmd, ...args) =>
  execFileSync(cmd, args, {
    stdio: 'inherit',
    env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LANG: 'C.UTF-8' },
  })
function reload() {
  exec('/usr/sbin/nginx', '-t')
  exec('/usr/bin/systemctl', 'reload', 'nginx')
}
// Installed independently from the runtime. Match server/catalog.js, preserving
// old certificate lineages and vhosts for already loaded clients.
const prefix = /(?:^|\.)(?:nip|sslip)\.io$/.test(domain) ? 'b-' : ''
function configure(id) {
  const label = prefix + id
  const name = 'nan-table-auto-' + label
  const path = '/etc/nginx/conf.d/zz-' + name + '.conf'
  const host = label + '.' + domain
  const serverName = '~^' + host.replaceAll('.', '\\.') + '$'
  const cert = '/etc/letsencrypt/live/' + name
  const stamp = '/var/lib/nan-table-delivery/' + label
  if (existsSync(stamp) && Date.now() - statSync(stamp).mtimeMs < 3600000) return
  writeFileSync(stamp, '')
  const webroot = '/var/www/nan-table-challenge'
  const http =
    'server { listen 80; server_name ' +
    serverName +
    '; location ^~ /.well-known/acme-challenge/ { root ' +
    webroot +
    '; try_files $uri =404; } location / { return 308 https://$host$request_uri; } }\n'
  const https =
    'server { listen 443 ssl http2; server_name ' +
    serverName +
    '; ssl_certificate ' +
    cert +
    '/fullchain.pem; ssl_certificate_key ' +
    cert +
    '/privkey.pem; location / { limit_except GET {deny all;} proxy_set_header Host $host; proxy_set_header Cookie ""; proxy_set_header Authorization ""; proxy_pass http://127.0.0.1:4311; } }\n'
  const previous = existsSync(path) ? readFileSync(path, 'utf8') : null
  function commit(config) {
    writeFileSync(path + '.next', config)
    renameSync(path + '.next', path)
    reload()
  }
  try {
    if (!existsSync(cert + '/fullchain.pem')) {
      if (previous === null) commit(http)
      exec(
        '/usr/bin/certbot',
        'certonly',
        '--non-interactive',
        '--webroot',
        '-w',
        webroot,
        '--cert-name',
        name,
        '-d',
        host,
        '--deploy-hook',
        'nginx -t && systemctl reload nginx',
      )
    }
    if (previous !== http + https) commit(http + https)
  } catch (e) {
    if (previous !== null) commit(previous)
    else if (existsSync(path)) {
      unlinkSync(path)
      reload()
    }
    throw e
  }
}
for (const filename of readdirSync(queue)) {
  const match = /^([a-f0-9]{32})\.(\d{13})\.([a-zA-Z0-9_-]{86})$/.exec(filename)
  try {
    unlinkSync(queue + filename)
  } catch {
    continue
  }
  if (!match) continue
  const [, id, expires, token] = match
  if (
    Date.now() >= Number(expires) ||
    !keys.some((pub) =>
      verify(
        null,
        Buffer.from(['nan-cert-v1', NAN_ORIGIN, id, expires].join('|')),
        pub,
        Buffer.from(token, 'base64url'),
      ),
    )
  )
    continue
  configure(id)
}
