// Browser microphone capture for the Training Engine: AudioWorklet (exact sample positions) with a ScriptProcessor
// fallback, feeding a VoiceTracker. Frames carry the AudioContext time of the analysed sound, so they share the clock
// used to schedule the guide piano.
import { VoiceTracker, type TrackerOptions, type VoiceFrame } from './voice-tracker';

export type ContextFrame = VoiceFrame & { contextTime: number };
export type CaptureHandle = { stop: () => void; method: 'worklet' | 'script'; tracker: VoiceTracker; stream: MediaStream };

type WinAudio = Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext };
export function createAudioContext() {
  const Ctor = (window as WinAudio).AudioContext || (window as WinAudio).webkitAudioContext;
  if (!Ctor) throw new Error('audio_unsupported');
  return new Ctor({ latencyHint: 'interactive' });
}

export async function openMicrophone() {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
}

const WORKLET_URL = '/foco-verao/minha-voz/voice-capture-worklet.js';
const loaded = new WeakSet<BaseAudioContext>();

// Maps tracker time to context time. A gap in sample positions (device change, dropped blocks) restarts the tracker.
class Clock {
  base: number | null = null; expected = 0;
  constructor(private readonly tracker: VoiceTracker, private readonly rate: number) {}
  accept(frame: number, samples: Float32Array) {
    if (this.base == null || Math.abs(frame - this.expected) > 2) { this.tracker.reset(); this.base = frame / this.rate; }
    this.expected = frame + samples.length;
    return this.base;
  }
}

export async function startCapture(context: AudioContext, stream: MediaStream, onFrames: (frames: ContextFrame[]) => void, options?: TrackerOptions): Promise<CaptureHandle> {
  const source = context.createMediaStreamSource(stream);
  const tracker = new VoiceTracker(context.sampleRate, options);
  const clock = new Clock(tracker, context.sampleRate);
  const handle = (frame: number, samples: Float32Array) => {
    const base = clock.accept(frame, samples);
    const frames = tracker.push(samples);
    if (frames.length) onFrames(frames.map((f) => ({ ...f, contextTime: base + f.t })));
  };
  const sink = context.createGain(); sink.gain.value = 0; sink.connect(context.destination);
  if (context.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
    try {
      if (!loaded.has(context)) { await context.audioWorklet.addModule(WORKLET_URL); loaded.add(context); }
      const node = new AudioWorkletNode(context, 'voice-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
      node.port.onmessage = (event: MessageEvent<{ frame: number; samples: Float32Array }>) => handle(event.data.frame, event.data.samples);
      source.connect(node); node.connect(sink);
      return { method: 'worklet', tracker, stream, stop: () => { node.port.onmessage = null; try { source.disconnect(); node.disconnect(); sink.disconnect(); } catch {} } };
    } catch { /* fall through to ScriptProcessor */ }
  }
  // Fallback: ScriptProcessor blocks are contiguous; their position is counted from the first block's context time.
  const proc = context.createScriptProcessor(1024, 1, 1);
  let position: number | null = null;
  proc.onaudioprocess = (event) => {
    if (position == null) position = Math.round(event.playbackTime * context.sampleRate) - 1024;
    const samples = new Float32Array(event.inputBuffer.getChannelData(0));
    handle(position, samples); position += samples.length;
  };
  source.connect(proc); proc.connect(sink);
  return { method: 'script', tracker, stream, stop: () => { proc.onaudioprocess = null; try { source.disconnect(); proc.disconnect(); sink.disconnect(); } catch {} } };
}

export function audioInfo(context: AudioContext, stream: MediaStream) {
  const track = stream.getAudioTracks()[0];
  const settings = (track?.getSettings?.() || {}) as MediaTrackSettings & { latency?: number };
  const ctx = context as AudioContext & { outputLatency?: number };
  return { stream, inputLabel: track?.label || '', sampleRate: context.sampleRate, outputLatencySec: Number(ctx.outputLatency) || 0, baseLatencySec: Number(ctx.baseLatency) || 0, inputLatencySec: Number(settings.latency) || 0 };
}
