// Guide-tone bleed: when the piano comes out of a speaker, the microphone hears it and any tracker reports it as voice.
// The session measures this once (reference tone while the student is silent) and, if present, discards frames that
// match a sounding guide note at no more than the measured bleed level.
import type { VoiceFrame } from './voice-tracker';

export type BleedReport = { bleed: boolean; ratio: number; levelDb: number | null };
const median = (v: number[]) => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };

export function assessBleed(frames: VoiceFrame[], toneMidi: number): BleedReport {
  if (!frames.length) return { bleed: false, ratio: 0, levelDb: null };
  const matched = frames.filter((f) => f.midi != null && Math.abs(f.midi - toneMidi) <= 0.5);
  const ratio = matched.length / frames.length;
  return { bleed: ratio >= 0.2, ratio, levelDb: median(matched.map((f) => f.rmsDb)) };
}

export type GuideNote = { startBeat: number; endBeat: number; midi: number };
// Piano notes ring past their written end; a quarter beat of release is treated as still sounding.
export function bleedFilter(report: BleedReport, guide: GuideNote[], marginDb = 6) {
  if (!report.bleed || report.levelDb == null) return (_beat: number, midi: number | null) => midi;
  const ceiling = report.levelDb + marginDb;
  return (beat: number, midi: number | null, rmsDb = -Infinity) => {
    if (midi == null || rmsDb > ceiling) return midi;
    const sounding = guide.some((n) => beat >= n.startBeat && beat <= n.endBeat + 0.25 && Math.abs(midi - n.midi) <= 0.4);
    return sounding ? null : midi;
  };
}
