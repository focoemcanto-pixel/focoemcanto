// Training Engine microphone capture: forwards mono input blocks with their exact sample position (currentFrame).
// Blocks are batched to ~1024 samples to keep message traffic low; analysis runs on the main thread.
class VoiceCaptureProcessor extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.len = 0; this.start = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      if (this.len === 0) this.start = currentFrame;
      if (this.len + ch.length > this.buf.length) this.flush();
      if (this.len === 0) this.start = currentFrame;
      this.buf.set(ch, this.len); this.len += ch.length;
      if (this.len >= this.buf.length) this.flush();
    }
    return true;
  }
  flush() {
    if (!this.len) return;
    const out = this.buf.slice(0, this.len);
    this.port.postMessage({ frame: this.start, samples: out }, [out.buffer]);
    this.len = 0;
  }
}
registerProcessor('voice-capture', VoiceCaptureProcessor);
