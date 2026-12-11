// Streaming voice pitch tracker for the Training Engine.
// Design goals (measured in voice-tracker.test.ts against synthetic signals):
// - cheap enough for phones: decimated YIN (~24 kHz) on a 43 ms window, fixed 10 ms hop on the audio clock;
// - frames are timestamped by sample position (window centre), never by animation-frame time;
// - voicing is a state machine (periodicity + adaptive noise floor + vocal frequency range) with no "hold" tail;
// - octave jumps are resolved by continuity only when the alternative period is almost as periodic;
// - output pitch is raw (no smoothing lag): smoothing for display lives in DisplaySmoother.

export type VoiceFrame = {
  t: number;              // seconds since the tracker started, at the centre of the analysed span
  available: number;      // seconds at which this frame could be produced (end of the window)
  midi: number | null;    // fractional MIDI when voiced
  hz: number | null;
  periodicity: number;    // 1 - YIN aperiodicity (0..1)
  rmsDb: number;          // window RMS in dBFS
  floorDb: number;        // current noise-floor estimate in dBFS
  voiced: boolean;
};

export type TrackerOptions = {
  minHz?: number; maxHz?: number;
  windowMs?: number; hopMs?: number;
  onsetPeriodicity?: number;   // periodicity needed to start a voiced run
  holdPeriodicity?: number;    // periodicity needed to continue it (hysteresis)
  minDb?: number;              // absolute level gate
  floorMarginDb?: number;      // level above the noise floor required to count as voice
  onsetFrames?: number;        // consecutive candidate frames before a run is reported voiced
};

const DEFAULTS: Required<TrackerOptions> = {
  minHz: 63, maxHz: 1400, windowMs: 43, hopMs: 10,
  onsetPeriodicity: 0.75, holdPeriodicity: 0.65, minDb: -60, floorMarginDb: 10, onsetFrames: 2,
};

const midiOfHz = (hz: number) => 69 + 12 * Math.log2(hz / 440);

export class VoiceTracker {
  readonly sampleRate: number;
  readonly opts: Required<TrackerOptions>;
  private readonly factor: number;
  private readonly rate: number;            // decimated rate
  private readonly win: number;             // window length (decimated samples)
  private readonly hop: number;
  private readonly tauMin: number;
  private readonly tauMax: number;
  private readonly ring: Float32Array;
  private readonly frame: Float32Array;
  private readonly diff: Float32Array;
  private writePos = 0; private filled = 0; private sinceHop = 0;
  private inputSamples = 0;                 // input samples consumed (for timestamps)
  private decimCarry: number[] = [];        // input samples not yet decimated
  private floorDb = -70;
  private run = 0;                          // consecutive candidate frames
  private runMidi: number | null = null;
  private voicedNow = false;
  private lastVoiced: { midi: number; t: number } | null = null;

  constructor(sampleRate: number, options: TrackerOptions = {}) {
    this.sampleRate = sampleRate;
    this.opts = { ...DEFAULTS, ...options };
    this.factor = Math.max(1, Math.floor(sampleRate / 20000));
    this.rate = sampleRate / this.factor;
    this.win = Math.round((this.opts.windowMs / 1000) * this.rate);
    this.hop = Math.max(1, Math.round((this.opts.hopMs / 1000) * this.rate));
    this.tauMin = Math.max(2, Math.floor(this.rate / this.opts.maxHz));
    this.tauMax = Math.min(Math.floor(this.win * 0.62), Math.ceil(this.rate / this.opts.minHz));
    this.ring = new Float32Array(this.win);
    this.frame = new Float32Array(this.win);
    this.diff = new Float32Array(this.tauMax + 2);
  }

  private localMin(lag: number) {
    const { diff, tauMin, tauMax } = this;
    let l = Math.max(tauMin, Math.min(tauMax - 1, lag));
    while (l > tauMin && diff[l - 1] < diff[l]) l--;
    while (l < tauMax - 1 && diff[l + 1] < diff[l]) l++;
    return l;
  }
  private refine(lag: number) {
    const { diff } = this, a = diff[lag - 1], b = diff[lag], c = diff[lag + 1], den = a - 2 * b + c;
    return lag + (den !== 0 ? Math.max(-1, Math.min(1, (0.5 * (a - c)) / den)) : 0);
  }

  /** Hop length in seconds (frame period). */
  get hopSeconds() { return (this.hop * this.factor) / this.sampleRate; }
  /** Delay between a sound happening and its frame being available (half window + one hop + onset confirmation). */
  get algorithmicLatencyMs() { return ((this.win / 2 + this.hop * this.opts.onsetFrames) / this.rate) * 1000; }

  reset() {
    this.ring.fill(0); this.writePos = 0; this.filled = 0; this.sinceHop = 0; this.inputSamples = 0; this.decimCarry = [];
    this.floorDb = -70; this.run = 0; this.runMidi = null; this.voicedNow = false; this.lastVoiced = null;
  }

  push(chunk: Float32Array): VoiceFrame[] {
    const out: VoiceFrame[] = [];
    const f = this.factor;
    let i = 0;
    // Decimate with a short triangular low-pass; keep leftover input samples between calls.
    const src = this.decimCarry.length ? Float32Array.from([...this.decimCarry, ...chunk]) : chunk;
    for (; i + f <= src.length; i += f) {
      let v: number;
      if (f === 1) v = src[i];
      else { let s = 0; for (let k = 0; k < f; k++) s += src[i + k] * (k === 0 || k === f - 1 ? 0.5 : 1); v = s / (f - 1); }
      this.ring[this.writePos] = v; this.writePos = (this.writePos + 1) % this.win;
      if (this.filled < this.win) this.filled++;
      this.inputSamples += f;
      if (++this.sinceHop >= this.hop && this.filled === this.win) { this.sinceHop = 0; out.push(this.analyze()); }
    }
    this.decimCarry = Array.from(src.subarray(i));
    return out;
  }

  private analyze(): VoiceFrame {
    const { win, frame, diff, tauMin, tauMax } = this;
    for (let k = 0; k < win; k++) frame[k] = this.ring[(this.writePos + k) % win];
    let mean = 0; for (let k = 0; k < win; k++) mean += frame[k]; mean /= win;
    let energy = 0; for (let k = 0; k < win; k++) { frame[k] -= mean; energy += frame[k] * frame[k]; }
    const rms = Math.sqrt(energy / win), rmsDb = rms > 0 ? 20 * Math.log10(rms) : -120;
    const available = this.inputSamples / this.sampleRate;

    let tau = -1, aper = 1;
    if (rmsDb > this.opts.minDb - 6) {
      // YIN difference function with a fixed integration length, then cumulative-mean normalisation.
      const L = win - tauMax;
      diff[0] = 1; let running = 0;
      for (let lag = 1; lag <= tauMax; lag++) {
        let s = 0;
        for (let j = 0; j < L; j++) { const d = frame[j] - frame[j + lag]; s += d * d; }
        running += s; diff[lag] = running > 0 ? (s * lag) / running : 1;
      }
      const threshold = 0.15;
      for (let lag = tauMin; lag <= tauMax; lag++) {
        if (diff[lag] < threshold) { while (lag + 1 <= tauMax && diff[lag + 1] < diff[lag]) lag++; tau = lag; break; }
      }
      if (tau < 0) {
        // No clear dip (breathy or noisy voice): take the shortest local minimum that is almost as good as the best.
        // Plain global-minimum picking drifts to long lags under noise and reports notes octaves below the voice.
        let best = 1; for (let lag = tauMin; lag <= tauMax; lag++) if (diff[lag] < best) best = diff[lag];
        for (let lag = tauMin + 1; lag < tauMax; lag++) if (diff[lag] <= diff[lag - 1] && diff[lag] <= diff[lag + 1] && diff[lag] <= best + 0.1) { tau = lag; break; }
        if (tau < 0) for (let lag = tauMin; lag <= tauMax; lag++) if (diff[lag] === best) { tau = lag; break; }
      }
      // No "prefer the shorter period" rule: a sung vowel whose 2nd harmonic sits on the first formant looks exactly
      // like a perfect two-tone mixture, and the voice must win. Guide-tone leaks are handled by the session (timing,
      // leak check, filter), not by guessing here.
      if (tau > 0) aper = diff[tau];
    }

    // YIN integrates frame[0 .. L+tau): the estimate describes the centre of that span, not of the window.
    const span = (win - tauMax) + (tau > 0 ? tau : tauMax);
    const t = available - ((win - span / 2) * this.factor) / this.sampleRate;
    let hz: number | null = null;
    if (tau > 0 && tau < tauMax) {
      hz = this.rate / this.refine(tau);
      // Octave continuity against a note voiced just before. Any signal periodic at T is also periodic at 2T, so a
      // longer period is taken only when clearly better; a shorter one when nearly as good (classic sub-octave error).
      if (this.lastVoiced && t - this.lastVoiced.t < 0.15) {
        const jump = midiOfHz(hz) - this.lastVoiced.midi, oct = Math.round(jump / 12);
        if (oct !== 0 && Math.abs(jump - 12 * oct) < 0.6) {
          const alt = this.localMin(Math.round(tau * 2 ** oct));
          const better = oct > 0 ? diff[alt] < aper - 0.1 : diff[alt] <= aper + 0.12;
          if (alt > tauMin && alt < tauMax && better) { hz = this.rate / this.refine(alt); aper = diff[alt]; }
        }
      }
    }
    const periodicity = Math.max(0, Math.min(1, 1 - aper));
    const inRange = hz != null && hz >= this.opts.minHz && hz <= this.opts.maxHz;
    const loud = rmsDb >= Math.max(this.opts.minDb, this.floorDb + this.opts.floorMarginDb);
    const need = this.voicedNow ? this.opts.holdPeriodicity : this.opts.onsetPeriodicity;
    const candidate = inRange && loud && periodicity >= need;
    const midi = candidate && hz != null ? midiOfHz(hz) : null;

    // A pitch must repeat on `onsetFrames` consecutive frames (within a semitone) before it is reported, both at the
    // start of a run and after a jump inside one: single-frame transition glitches never reach the student.
    let confirmed = false;
    if (candidate && midi != null) {
      this.run = this.runMidi != null && Math.abs(midi - this.runMidi) < 1 ? this.run + 1 : 1;
      this.runMidi = midi;
      confirmed = this.run >= this.opts.onsetFrames;
      if (confirmed) this.voicedNow = true;
    } else {
      this.run = 0; this.runMidi = null; this.voicedNow = false;
      // Background level ("minimum statistics"): falls at once; rises only on frames that clearly are not voice —
      // fast (30 dB/s) on plain noise, slowly (6 dB/s) on hum outside the vocal range. Legato transitions never raise it.
      if (rmsDb < this.floorDb) this.floorDb = rmsDb;
      else if (periodicity < 0.4) this.floorDb = Math.min(rmsDb, this.floorDb + 30 * this.hopSeconds);
      else if (hz != null && !inRange) this.floorDb = Math.min(rmsDb, this.floorDb + 6 * this.hopSeconds);
    }
    const voiced = confirmed && midi != null;
    if (voiced) this.lastVoiced = { midi: midi!, t };
    return { t, available, midi: voiced ? midi : null, hz: voiced ? hz : null, periodicity, rmsDb, floorDb: this.floorDb, voiced };
  }
}

/** Runs a tracker over a whole buffer in chunks of `chunk` samples (offline analysis and tests). */
export function trackBuffer(signal: Float32Array, sampleRate: number, options?: TrackerOptions, chunk = 128) {
  const tracker = new VoiceTracker(sampleRate, options), frames: VoiceFrame[] = [];
  for (let i = 0; i < signal.length; i += chunk) frames.push(...tracker.push(signal.subarray(i, Math.min(signal.length, i + chunk))));
  return { frames, tracker };
}

/** One-euro style smoother for the on-screen pitch line only (never for scoring). */
export class DisplaySmoother {
  private value: number | null = null; private lastT = 0;
  constructor(private readonly minCutoff = 3, private readonly beta = 0.6) {}
  next(t: number, midi: number | null) {
    if (midi == null) { this.value = null; return null; }
    if (this.value == null || t - this.lastT > 0.08 || Math.abs(midi - this.value) > 1.5) { this.value = midi; this.lastT = t; return midi; }
    const dt = Math.max(1e-3, t - this.lastT), speed = Math.abs(midi - this.value) / dt;
    const cutoff = this.minCutoff + this.beta * speed, tau = 1 / (2 * Math.PI * cutoff), alpha = 1 / (1 + tau / dt);
    this.value += alpha * (midi - this.value); this.lastT = t;
    return this.value;
  }
}
