/* global AudioWorkletProcessor, registerProcessor */
// Converts microphone audio to 16 kHz, 16-bit PCM in 40 ms (live) or 100 ms chunks for
// speech-to-text. When the browser captures at another rate (Firefox, or a
// browser that ignores the requested 16 kHz), each output sample is the
// average of the input samples it covers, which also damps content above the
// speech band before it can alias.
const SILENCE = new Float32Array(128);

class VoicePcmProcessor extends AudioWorkletProcessor {
  offset = 0;

  constructor(options) {
    super();
    const rate = Number(options?.processorOptions?.inputRate);
    // Keep the legacy 100 ms framing unless the low-latency client opts in.
    this.frameSamples = options?.processorOptions?.frameMs === 40 ? 640 : 1600;
    this.buffer = new Int16Array(this.frameSamples);
    this.ratio = Number.isFinite(rate) && rate > 16000 ? rate / 16000 : 1;
    this.sum = 0;
    this.count = 0;
    this.position = 0;
    // Preload on the same resampling clock as the first live input, so
    // partial PCM frames and fractional sample positions survive the join.
    for (const samples of options?.processorOptions?.prefix ?? []) this.ingest(samples);
  }

  push(sample) {
    const clamped = Math.max(-1, Math.min(1, sample));
    this.buffer[this.offset++] = clamped < 0 ? clamped * 32768 : clamped * 32767;
    if (this.offset === this.buffer.length) {
      this.port.postMessage(this.buffer.buffer, [this.buffer.buffer]);
      this.buffer = new Int16Array(this.frameSamples);
      this.offset = 0;
    }
  }

  ingest(channel) {
    if (this.ratio === 1) {
      for (const sample of channel) this.push(sample);
      return;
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
  }

  process(inputs) {
    // Firefox hands an input with no channels for silent audio. Send it as
    // silence so speech-to-text keeps time and can hear the pause end a turn.
    this.ingest(inputs[0]?.[0] ?? SILENCE);
    return true;
  }
}

registerProcessor("kova-voice-pcm", VoicePcmProcessor);
