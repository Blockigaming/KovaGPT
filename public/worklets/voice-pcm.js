/* global AudioWorkletProcessor, registerProcessor */
// Converts microphone audio to 16 kHz, 16-bit PCM in 100 ms chunks for live
// speech-to-text. When the browser captures at another rate (Firefox, or a
// browser that ignores the requested 16 kHz), each output sample is the
// average of the input samples it covers, which also damps content above the
// speech band before it can alias.
class VoicePcmProcessor extends AudioWorkletProcessor {
  buffer = new Int16Array(1600);
  offset = 0;

  constructor(options) {
    super();
    const rate = Number(options?.processorOptions?.inputRate);
    this.ratio = Number.isFinite(rate) && rate > 16000 ? rate / 16000 : 1;
    this.sum = 0;
    this.count = 0;
    this.position = 0;
  }

  push(sample) {
    const clamped = Math.max(-1, Math.min(1, sample));
    this.buffer[this.offset++] = clamped < 0 ? clamped * 32768 : clamped * 32767;
    if (this.offset === this.buffer.length) {
      this.port.postMessage(this.buffer.buffer, [this.buffer.buffer]);
      this.buffer = new Int16Array(1600);
      this.offset = 0;
    }
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    if (this.ratio === 1) {
      for (const sample of channel) this.push(sample);
      return true;
    }
    for (const sample of channel) {
      this.sum += sample;
      this.count++;
      this.position += 1;
      if (this.position >= this.ratio) {
        this.push(this.sum / this.count);
        this.sum = 0;
        this.count = 0;
        this.position -= this.ratio;
      }
    }
    return true;
  }
}

registerProcessor("kova-voice-pcm", VoicePcmProcessor);
