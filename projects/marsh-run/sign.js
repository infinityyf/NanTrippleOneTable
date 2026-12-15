import { generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
const path = process.env.NAN_SIGNING_KEY || 'private.pem'
if (process.argv[2] === 'keygen') {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  writeFileSync(path, privateKey.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx', mode: 0o600 })
  writeFileSync('public.pem', publicKey.export({ format: 'pem', type: 'spki' }), { flag: 'wx' })
} else if (process.argv[2] === 'sign') {
  const data = readFileSync('dist/release.json')
  writeFileSync('dist/release.sig', sign(null, data, readFileSync(path)).toString('base64'))
} else throw Error('keygen | sign')
