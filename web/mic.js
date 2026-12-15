// AudioWorklet runs only on the trusted play page. One mono 20 ms frame.
class Microphone extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Float32Array(960)
    this.offset = 0
    this.port.onmessage = ({ data }) => {
      this.epoch = data
      this.offset = 0
    }
  }
  process(inputs) {
    const samples = inputs[0]?.[0]
    if (samples && this.epoch)
      for (const value of samples) {
        this.block[this.offset++] = value
        if (this.offset === this.block.length) {
          this.port.postMessage({ samples: this.block, epoch: this.epoch, time: currentTime })
          this.offset = 0
        }
      }
    return true
  }
}
registerProcessor('nan-mic', Microphone)
