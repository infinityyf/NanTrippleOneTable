import * as config from '/config.js'
const urls = Reflect.get(config, 'resources') ?? {}
export function hasAsset(path) {
  return Object.hasOwn(urls, path)
}
export function asset(path) {
  if (!hasAsset(path)) throw Error('未声明的资源 ' + path)
  return urls[path]
}
