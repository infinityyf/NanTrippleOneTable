// This worker handles one local file. Its parent terminates it on success,
// failure or timeout, including all native image handles and WASM memory.
self.onmessage = ({ data }) => {
  try {
    const { HeifDecoder } = libheif()
    const images = new HeifDecoder().decode(new Uint8Array(data))
    const image = images.find((item) => item.is_primary()) || images[0]
    const width = image.get_width()
    const height = image.get_height()
    if (width <= 0 || height <= 0 || width * height > 25000000) return self.postMessage(null)
    const pixels = new ImageData(width, height)
    image.display(pixels, (result) => {
      if (!result) return self.postMessage(null)
      self.postMessage(pixels, [pixels.data.buffer])
    })
  } catch {
    self.postMessage(null)
  }
}
