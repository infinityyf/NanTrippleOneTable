// Older mobile browsers have fetch but lack AbortSignal.any and timeout.
// Race the body read too, since an interrupted response can stall after the headers.
export async function fetchData(url, read, { timeout = 6000, cancel, ...init } = {}) {
  const transport = typeof AbortController === 'function' ? new AbortController() : null
  if (transport) init.signal = transport.signal
  let timer
  const stopped = new Promise((_, reject) => {
    const stop = (reason) => {
      reject(new Error(reason))
      transport?.abort()
    }
    if (cancel) cancel.abort = () => stop('请求已取消')
    timer = setTimeout(() => stop('请求超时，请重试'), timeout)
  })
  try {
    return await Promise.race([fetch(url, init).then(read), stopped])
  } finally {
    clearTimeout(timer)
    if (cancel) cancel.abort = null
  }
}

export async function readJSON(res) {
  const value = await res.json()
  if (!res.ok) throw Object.assign(new Error(value.error.message), value.error)
  return value
}

export async function call(op, body, options = {}) {
  return fetchData('/api/v1/' + op, readJSON, {
    ...(body === undefined
      ? {}
      : {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(options.representation ? { Prefer: 'return=representation' } : {}),
            ...(options.claimIfFree ? { Prefer: 'nan-claim-if-free' } : {}),
          },
          body: JSON.stringify(body),
        }),
    keepalive: options.keepalive ?? false,
    timeout: 8000,
    cancel: options.cancel,
  })
}
