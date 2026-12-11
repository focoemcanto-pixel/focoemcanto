import type { TrainingExercise } from '../../lib/training-center';
import { noteNameToMidi } from '../../lib/audio/pitch';

// Compact frame captured by the client: [beat, midiFloat | null, confidence 0..1, rms 0..1 (optional)].
export type PitchFrame = [number, number | null, number] | [number, number | null, number, number];
export type TargetNote = { index: number; midi: number; startBeat: number; endBeat: number; label?: string };
export type NoteResult = {
  index: number; midi: number; startBeat: number; endBeat: number;
  frames: number; voicedFrames: number; coverage: number; hitRatio: number; centeredRatio: number;
  meanAbsCents: number | null; meanSignedCents: number | null; stabilityCents: number | null; octaveFrames: number; breaks: number;
  hit: boolean; score: number;
};
export type SessionStatus = 'completed' | 'partial' | 'no_voice';
export type SessionScore = {
  score: number; status: SessionStatus; completion: number; totalNotes: number; notesHit: number;
  voicedFrames: number; frameCount: number; meanAbsCents: number | null; meanSignedCents: number | null;
  stabilityCents: number | null; octaveFrames: number; breaks: number; tendency: 'afinado' | 'acima' | 'abaixo' | 'sem_dados';
  notes: NoteResult[];
};

export const HIT_CENTS = 50;
export const CENTERED_CENTS = 25;
export const MIN_CONFIDENCE = 0.5;
const ATTACK_FRACTION = 0.15;
const BREAK_JUMP_SEMITONES = 1.5;
export const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
export const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
export function stdDev(values: number[]) { const m = mean(values); return m == null || values.length < 2 ? null : Math.sqrt(values.reduce((sum, v) => sum + (v - m) ** 2, 0) / values.length); }

export function targetNotes(exercise: TrainingExercise): TargetNote[] {
  const beatSeconds = 60 / exercise.bpm;
  return exercise.notes.flatMap((note, index) => {
    const midi = note.mode === 'guide' ? null : noteNameToMidi(note.pitch);
    if (midi == null) return [];
    // Seconds→beats conversion is rounded so adjacent notes share an exact boundary.
    const startBeat = round(note.start / beatSeconds, 6);
    return [{ index, midi, startBeat, endBeat: round(startBeat + note.duration / beatSeconds, 6), label: note.label }];
  });
}

// Octave displacement is folded to the nearest octave and counted, never silently hidden.
export function centsError(sungMidi: number, targetMidi: number) {
  const raw = (sungMidi - targetMidi) * 100;
  if (Math.abs(raw) <= 600) return { cents: raw, octave: false };
  return { cents: raw - Math.round(raw / 1200) * 1200, octave: true };
}

export function sanitizeFrames(frames: unknown, totalBeats: number, maxFrames = 20000): PitchFrame[] {
  if (!Array.isArray(frames)) return [];
  const out: PitchFrame[] = [];
  for (const raw of frames.slice(0, maxFrames)) {
    if (!Array.isArray(raw) || raw.length < 3) continue;
    const beat = Number(raw[0]), confidence = Number(raw[2]);
    const midi = raw[1] == null ? null : Number(raw[1]);
    if (!Number.isFinite(beat) || beat < 0 || beat > totalBeats + 1 || !Number.isFinite(confidence)) continue;
    if (midi != null && (!Number.isFinite(midi) || midi < 20 || midi > 110)) continue;
    const rms = raw.length > 3 ? Number(raw[3]) : null;
    const conf = Math.max(0, Math.min(1, confidence));
    out.push(rms != null && Number.isFinite(rms) ? [beat, midi, conf, Math.max(0, Math.min(1, rms))] : [beat, midi, conf]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

export type Criteria = { hitCents: number; centeredCents: number; minCoverage: number; minHitRatio: number };
export const DEFAULT_CRITERIA: Criteria = { hitCents: HIT_CENTS, centeredCents: CENTERED_CENTS, minCoverage: 0.5, minHitRatio: 0.6 };

export function scoreSession(exercise: TrainingExercise, frames: PitchFrame[], criteria: Criteria = DEFAULT_CRITERIA): SessionScore {
  const targets = targetNotes(exercise);
  const totalBeats = Math.max(0, ...exercise.notes.map((note) => (note.start + note.duration) / (60 / exercise.bpm)));
  const reached = frames.length ? Math.max(...frames.map((f) => f[0])) : 0;
  const allErrors: number[] = [];
  let voicedTotal = 0, octaveTotal = 0, breaksTotal = 0;

  const notes: NoteResult[] = targets.map((target) => {
    const from = target.startBeat + (target.endBeat - target.startBeat) * ATTACK_FRACTION;
    const window = frames.filter((f) => f[0] >= from && f[0] < target.endBeat);
    const errors: number[] = [];
    let octaveFrames = 0, breaks = 0, lastVoiced: number | null = null, gap = false;
    for (const [, midi, confidence] of window) {
      if (midi == null || confidence < MIN_CONFIDENCE) { if (lastVoiced != null) gap = true; continue; }
      // A break is the voice dropping out and returning inside one note, or an abrupt jump between consecutive readings.
      if (lastVoiced != null && (gap || Math.abs(midi - lastVoiced) > BREAK_JUMP_SEMITONES)) breaks += 1;
      lastVoiced = midi; gap = false;
      const { cents, octave } = centsError(midi, target.midi);
      if (octave) octaveFrames += 1;
      errors.push(cents);
    }
    const abs = errors.map(Math.abs);
    const coverage = window.length ? errors.length / window.length : 0;
    const hitRatio = errors.length ? abs.filter((v) => v <= criteria.hitCents).length / errors.length : 0;
    const centeredRatio = errors.length ? abs.filter((v) => v <= criteria.centeredCents).length / errors.length : 0;
    const meanAbs = mean(abs);
    const score = coverage * (0.7 * hitRatio + 0.3 * Math.max(0, 1 - (meanAbs ?? 100) / 100)) * 100;
    voicedTotal += errors.length; octaveTotal += octaveFrames; breaksTotal += breaks; allErrors.push(...errors);
    const signed = mean(errors), stability = stdDev(errors);
    return {
      index: target.index, midi: target.midi, startBeat: round(target.startBeat, 3), endBeat: round(target.endBeat, 3),
      frames: window.length, voicedFrames: errors.length, coverage: round(coverage, 3), hitRatio: round(hitRatio, 3), centeredRatio: round(centeredRatio, 3),
      meanAbsCents: meanAbs == null ? null : round(meanAbs, 1), meanSignedCents: signed == null ? null : round(signed, 1), stabilityCents: stability == null ? null : round(stability, 1),
      octaveFrames, breaks, hit: coverage >= criteria.minCoverage && hitRatio >= criteria.minHitRatio, score: round(score, 1),
    };
  });

  const weight = (n: NoteResult) => n.endBeat - n.startBeat;
  const totalWeight = notes.reduce((sum, n) => sum + weight(n), 0);
  const score = totalWeight ? notes.reduce((sum, n) => sum + n.score * weight(n), 0) / totalWeight : 0;
  const completion = totalBeats ? Math.min(1, reached / totalBeats) : 0;
  const signed = mean(allErrors);
  const status: SessionStatus = voicedTotal === 0 ? 'no_voice' : completion >= 0.9 ? 'completed' : 'partial';
  const tendency = signed == null ? 'sem_dados' : Math.abs(signed) <= 15 ? 'afinado' : signed > 0 ? 'acima' : 'abaixo';
  const absMean = mean(allErrors.map(Math.abs)), stability = stdDev(allErrors);
  return {
    score: round(score, 1), status, completion: round(completion, 3), totalNotes: notes.length, notesHit: notes.filter((n) => n.hit).length,
    voicedFrames: voicedTotal, frameCount: frames.length, meanAbsCents: absMean == null ? null : round(absMean, 1),
    meanSignedCents: signed == null ? null : round(signed, 1), stabilityCents: stability == null ? null : round(stability, 1),
    octaveFrames: octaveTotal, breaks: breaksTotal, tendency, notes,
  };
}

// A pitch frame is stamped when analysed, but the voice it measures answered audio played output-latency earlier
// and reached the analyser input-latency later. Shifting by the reported round trip aligns voice and target.
export const MAX_LATENCY_MS = 280;
export function compensateLatency(frames: PitchFrame[], latencyMs: number | null | undefined, bpm: number): PitchFrame[] {
  const ms = Number.isFinite(latencyMs) ? Math.max(0, Math.min(MAX_LATENCY_MS, Number(latencyMs))) : 0;
  if (!ms || !(bpm > 0)) return frames;
  const shift = (ms / 1000) * (bpm / 60);
  return frames.map((f) => [round(f[0] - shift, 4), ...f.slice(1)] as PitchFrame).filter((f) => f[0] >= 0);
}
