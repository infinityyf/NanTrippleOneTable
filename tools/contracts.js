import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { capabilityNames } from './delivery/trust.js'
import { coverPolicy } from '../sdk/cover.mjs'
import { z } from 'zod'
import { api, errorBody, manifest, view } from '../server/schema.js'
import { packet, resources } from '../server/packages.js'

const check = process.argv.includes('--check')
function output(path, content) {
  if (check) {
    if (readFileSync(path, 'utf8').replaceAll('\r\n', '\n') !== content) throw Error('过期契约 ' + path)
  } else writeFileSync(path, content)
}
function schema(type) {
  const { $schema, ...shape } = z.toJSONSchema(type, { target: 'draft-2020-12' })
  return shape
}
const schemas = { Error: errorBody, Manifest: manifest, GameView: view }
const paths = {}
const rows = [
  '# 平台 HTTP 接口索引',
  '',
  '由 npm run contracts 生成，请修改 server/schema.js 中的源契约。请求基址为 /api/v1/。参数必填，带 ? 的可选。完整类型见 [OpenAPI](openapi.json)，使用约定见 [接入手册](integration.md)。',
  '',
  '| 方法 | 路径 | 权限 | 说明 | 输入字段 | 成功返回 |',
  '|---|---|---|---|---|---|',
]
const names = (s) =>
  s.oneOf
    ? s.oneOf.map(names).join(' 或 ')
    : s.anyOf
      ? s.anyOf.map(names).join(' 或 ')
      : Object.keys(s.properties ?? {})
          .map((k) => k + (s.required?.includes(k) ? '' : '?'))
          .join(', ') || '无'
const content = (ref, media = 'application/json') => ({ [media]: { schema: { $ref: '#/components/schemas/' + ref } } })
for (const [op, { summary, input, output, access, method, media, prefer }] of Object.entries(api)) {
  const name = op.replaceAll('/', '_')
  schemas[name + 'Request'] = input
  schemas[name + 'Response'] = output
  paths['/api/v1/' + op] = {
    [method.toLowerCase()]: {
      operationId: name,
      summary,
      tags: [op.includes('/') ? op.split('/')[0] : 'account'],
      'x-access': access,
      ...(prefer ? { parameters: [
        { in: 'header', name: 'Prefer', required: false, schema: { type: 'string', enum: [prefer] } },
      ] } : {}),
      security: ['public', 'publisher', 'signed'].includes(access)
        ? []
        : access === 'optional'
          ? [{ session: [] }, {}]
          : [{ session: [] }],
      ...(method === 'POST' ? { requestBody: { required: true, content: content(name + 'Request', media) } } : {}),
      responses: {
        200: { description: '成功', content: content(name + 'Response') },
        default: { description: '请求失败，参见 error.code', content: content('Error') },
      },
    },
  }
  rows.push(
    '| ' + [method, op, access, summary, names(schema(input)), names(schema(output))].join(' | ') + ' |',
  )
}
const spec = {
  openapi: '3.1.0',
  info: {
    title: 'NanTrippleOne',
    version: '1.0.0',
    description:
      '浏览器平台宿主使用同源会话。游戏前端通过 sdk/client.js 请求宿主。POST 必须携带匹配的 Origin。',
  },
  paths,
  components: {
    securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'nan_session' } },
    schemas: Object.fromEntries(Object.entries(schemas).map(([key, type]) => [key, schema(type)])),
  },
}
mkdirSync('docs', { recursive: true })
output('docs/openapi.json', JSON.stringify(spec, null, 2) + '\n')
output('docs/api.md', rows.join('\n') + '\n')
output('docs/release.schema.json', JSON.stringify(z.toJSONSchema(packet), null, 2) + '\n')
output('docs/resources.schema.json', JSON.stringify(z.toJSONSchema(resources), null, 2) + '\n')
output('docs/game.schema.json', JSON.stringify(z.toJSONSchema(manifest), null, 2) + '\n')
output(
  'docs/discovery.json',
  JSON.stringify(
    {
      name: 'NanTrippleOne',
      protocol: 1,
      submissions: {
        method: 'github-pr',
        repository: 'https://github.com/infinityyf/NanTrippleOneTable',
        directory: 'projects/{gameId}/',
      },
      apiBase: '/api/v1/',
      openapi: '/openapi.json',
      sdk: '/sdk/client.js',
      types: '/sdk/client.d.ts',
      manifest: '/game.schema.json',
      guide: '/integration.md',
      transport: 'iframe+MessageChannel',
      notifications: '/api/v1/live',
      updates: {
        format: 1,
        guide: '/game-updates.md',
        sync: '/api/v1/games/sync',
        signature: 'nan-sync-v1',
        intervalHours: 24,
        policy: 'when-idle',
        automatic: false,
        trustedReview: {
          format: 2, scope: 'per-game', proof: 'sha256', privilegedChanges: 'trusted-ci-or-owner',
          repositoryReview: 'trusted-ci', platformDeployment: 'owner-only',
          capabilityGrants: { scope: 'per-author', requires: 'trusted-ci', capabilities: capabilityNames },
        },
        scheduled: {channel: 'nan-automatic', noticeSeconds: 0, activeMatches: 'keep-version', nextMatch: 'latest', window: 'Asia/Hong_Kong 06', scope: 'approved-game-only', platform: 'owner-only'},
        enabled: false,
        status: '/api/v1/games/status',
        events: 'catalog',
        modes: ['online', 'draining', 'maintenance', 'offline'],
      },
      people: {format:1, sdkMethods:['openPlayer','getAvatar'], avatarPixels:88, hostOnly:['friends/request','friends/accept','friends/remove','matches/people','matches/time','account/time']},
      voice: { format: 1, enabled: false, guide: '/voice.md', transport: 'wss', endpoint: '/api/v1/voice', codec: 'opus', frameMs: 20, bitrate: 24000 },
      realtime: { format: 1, operation: 'frame', sdkMethod: 'input', stepMs: 50, maxMessageBytes: 2048 },
      hostSeat: { format: 1, view: 'hostSeat', operations: ['setup', 'act', 'frame'], nullable: true },
      bots: { format: 1, endpoint: '/api/v1/rooms/bot', operation: 'bot' },
      logs: {
        format: 1,
        enabled: false,
        gamePull: false,
        query: '/api/v1/logs/query',
        client: '/api/v1/logs/client',
        signature: 'nan-log-v1',
        sdk: '/sdk/log.js',
        types: '/sdk/log.d.ts',
        sdkMethod: 'log',
        workerProtocol: 'NAN_LOG',
      },
      drivers: [],
      releaseSchema: '/release.schema.json',
      resources: {
        format: 1,
        schema: '/resources.schema.json',
        guide: '/resources.md',
        sdk: '/sdk/resources.js',
        types: '/sdk/resources.d.ts',
        builder: '/sdk/resource-pack.mjs',
        cover: {
          ...coverPolicy,
          format: 1,
          requiredFor: 'new-signed-releases',
          source: 'resources/' + coverPolicy.path,
          route: '/game-covers/{gameId}/{sha256}.webp',
          validator: '/sdk/cover.mjs',
          review: 'member-or-trusted-ci',
          crop: { fit: 'cover', position: 'center', ratio: 2.06, narrowRatio: 2.35, narrowMaxWidth: 740 },
        },
        route: '/assets/v1/{gameId}/{sha256}.{ext}',
      },
      boundaries: '/boundaries.md',
      ruleTypes: '/sdk/driver.d.ts',
      contract: '/contracts/{gameId}/{version}.json',
    },
    null,
    2,
  ) + '\n',
)
console.log(Object.keys(paths).length + ' endpoints')
