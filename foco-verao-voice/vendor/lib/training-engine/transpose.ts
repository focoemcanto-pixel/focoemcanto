import { focoNote } from '../../lib/music/foco-notes';
import type { TrainingExercise, TrainingNote } from '../../lib/training-center';
import type { EngineExerciseSpec, ExerciseLimit, HarmonyParams, PitchParams, ScoringCriteriaInput, VocalRegion } from './exercises';
import { DEFAULT_CRITERIA, type Criteria } from './scoring';

export const MAX_LEVEL = 4;
const MAX_PHRASES = 12;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];

export type Tessitura = { lowMidi: number; highMidi: number };
export type VoiceRange = { tessitura: Tessitura; lowestMidi: number | null; highestMidi: number | null };
export type GeneratedExercise = { exercise: TrainingExercise; level: number; bpm: number; roots: number[]; band: Tessitura; region: VocalRegion; criteria: Criteria };

export function midiToPitch(midi: number) {
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export function clampLevel(level: number) {
  return Math.max(0, Math.min(MAX_LEVEL, Math.round(Number.isFinite(level) ? level : 0)));
}

export function validTessitura(value: Partial<Tessitura> | null | undefined): Tessitura | null {
  const low = Number(value?.lowMidi), high = Number(value?.highMidi);
  if (!Number.isInteger(low) || !Number.isInteger(high) || low < 24 || high > 96 || low >= high) return null;
  return { lowMidi: low, highMidi: high };
}

const toRange = (v: Tessitura | VoiceRange): VoiceRange => ('tessitura' in v ? v : { tessitura: v, lowestMidi: null, highestMidi: null });

// Band grows with level from 60% to 100% of the measured tessitura, always wide enough for the pattern.
export function bandForLevel(tessitura: Tessitura, patternSpan: number, level: number): Tessitura {
  const span = tessitura.highMidi - tessitura.lowMidi;
  const center = (tessitura.lowMidi + tessitura.highMidi) / 2;
  const half = Math.max(patternSpan / 2, (span / 2) * (0.6 + 0.1 * clampLevel(level)));
  let low = Math.round(center - half), high = Math.round(center + half);
  low = Math.max(tessitura.lowMidi, low);
  high = Math.min(tessitura.highMidi, high);
  if (high - low < patternSpan) { low = tessitura.lowMidi; high = Math.max(tessitura.highMidi, low + patternSpan); }
  return { lowMidi: low, highMidi: high };
}

// Regions outside the comfortable tessitura never exceed the measured extension. "passaggio" is an estimate placed at
// the top of the tessitura until the range test measures register transitions; screens label it as an estimate.
export function bandForRegion(voice: Tessitura | VoiceRange, region: VocalRegion, patternSpan: number, level: number): Tessitura {
  const { tessitura: t, lowestMidi, highestMidi } = toRange(voice);
  const L = clampLevel(level);
  const extLow = lowestMidi ?? t.lowMidi, extHigh = highestMidi ?? t.highMidi;
  const fit = (low: number, high: number, floor: number, ceil: number): Tessitura => {
    low = Math.max(floor, Math.round(low)); high = Math.min(ceil, Math.round(high));
    if (high - low < patternSpan) {
      high = Math.min(ceil, low + patternSpan); low = Math.max(floor, high - patternSpan);
      if (high - low < patternSpan) return bandForLevel(t, patternSpan, L);
    }
    return { lowMidi: low, highMidi: high };
  };
  switch (region) {
    case 'upper': return fit(t.highMidi - patternSpan - 2, Math.min(extHigh, t.highMidi + 1 + L), extLow, extHigh);
    case 'lower': return fit(Math.max(extLow, t.lowMidi - 1 - L), t.lowMidi + patternSpan + 2, extLow, extHigh);
    case 'passaggio': { const c = t.highMidi - 1; const half = Math.max(patternSpan / 2, 3 + L / 2); return fit(c - half, c + half, extLow, extHigh); }
    case 'full': { const c = (extLow + extHigh) / 2, half = Math.max(patternSpan / 2, ((extHigh - extLow) / 2) * (0.6 + 0.1 * L)); return fit(c - half, c + half, extLow, extHigh); }
    // Warm-up: the comfortable core of the tessitura (60% → 80% with level), never its edges.
    case 'warmup': { const c = (t.lowMidi + t.highMidi) / 2, half = Math.max(patternSpan / 2, ((t.highMidi - t.lowMidi) / 2) * (0.6 + 0.05 * L)); return fit(c - half, c + half, t.lowMidi, t.highMidi); }
    // Agility: a short band in the middle of the tessitura (pattern + 2..4 semitones).
    case 'agility': { const c = (t.lowMidi + t.highMidi) / 2, half = (patternSpan + 2 + Math.min(2, Math.floor(L / 2))) / 2; return fit(c - half, c + half, t.lowMidi, t.highMidi); }
    // Extension: starts at the tessitura and moves a quarter of the remaining distance to each measured limit per level.
    case 'extension': return fit(t.lowMidi - Math.round(((t.lowMidi - extLow) * L) / 4), t.highMidi + Math.round(((extHigh - t.highMidi) * L) / 4), extLow, extHigh);
    default: return bandForLevel(t, patternSpan, L);
  }
}

// Template limits pin one or both edges to a point of the profile (e.g. "up to tessitura top + 2"); the measured
// extension still bounds everything, and the band keeps room for the pattern.
export function applyLimits(voice: Tessitura | VoiceRange, band: Tessitura, limits: { low?: ExerciseLimit; high?: ExerciseLimit } | undefined, patternSpan: number): Tessitura {
  if (!limits?.low && !limits?.high) return band;
  const { tessitura: t, lowestMidi, highestMidi } = toRange(voice);
  const extLow = lowestMidi ?? t.lowMidi, extHigh = highestMidi ?? t.highMidi;
  const at = (l: ExerciseLimit) => ({ extension_low: extLow, tessitura_low: t.lowMidi, tessitura_high: t.highMidi, extension_high: extHigh }[l.anchor] + (l.offset ?? 0));
  let low = Math.max(extLow, limits.low ? at(limits.low) : band.lowMidi), high = Math.min(extHigh, limits.high ? at(limits.high) : band.highMidi);
  if (high - low < patternSpan) { if (limits.high && !limits.low) low = Math.max(extLow, high - patternSpan); else high = Math.min(extHigh, low + patternSpan); }
  if (high - low < patternSpan) return band;
  return { lowMidi: low, highMidi: high };
}

// Difficulty sets the default tolerance; explicit template criteria win. No difficulty = the original 50/25 cents.
export function resolveCriteria(scoring?: ScoringCriteriaInput, difficulty?: number): Criteria {
  const byDifficulty = difficulty == null ? {} : [{ hitCents: 60, centeredCents: 30 }, { hitCents: 50, centeredCents: 25 }, { hitCents: 35, centeredCents: 18 }][difficulty] ?? {};
  return { ...DEFAULT_CRITERIA, ...byDifficulty, ...Object.fromEntries(Object.entries(scoring ?? {}).filter(([, v]) => v != null)) };
}

const PARAMETRIC_KEYS = ['direction', 'stepSemitones', 'repetitions', 'startAt', 'onLimit', 'maxSeconds', 'maxPhrases', 'phrases'] as const;
export const isParametric = (p: PitchParams) => PARAMETRIC_KEYS.some((k) => p[k] != null);

// Root sequence for parametric templates: start point, direction, step, behaviour at the band edge, repetitions.
export function parametricRoots(band: Tessitura, p: PitchParams, phraseBeats: number, bpm: number) {
  const pattern = p.pattern;
  const first = band.lowMidi - Math.min(...pattern), last = Math.max(first, band.highMidi - Math.max(...pattern));
  const step = p.stepSemitones ?? 1, direction = p.direction ?? 'up_down';
  if (p.phrases && (direction === 'up_down' || direction === 'down_up')) {
    // Exact count: ceil(n/2) keys one way, the rest back, centred in the comfortable band (never pushed to its edges).
    const k = Math.ceil((p.phrases + 1) / 2), span = (k - 1) * step;
    const lo = Math.max(first, Math.min(last - span, Math.round((first + last - span) / 2)));
    const ladder = Array.from({ length: k }, (_, i) => Math.min(last, lo + i * step));
    const up = direction === 'up_down' ? ladder : [...ladder].reverse();
    return [...up, ...up.slice(0, -1).reverse()].slice(0, p.phrases);
  }
  const goesUp = direction === 'up' || direction === 'up_down';
  const startAt = p.startAt ?? (goesUp ? 'low' : 'high');
  const grid = (v: number) => first + Math.round((v - first) / step) * step;
  let root = startAt === 'low' ? first : startAt === 'high' ? first + Math.floor((last - first) / step) * step : grid((first + last) / 2);
  root = Math.min(root, last);
  const onLimit = p.onLimit ?? (direction === 'up_down' || direction === 'down_up' ? 'reverse' : 'stop');
  const byTime = p.maxSeconds ? Math.max(1, Math.floor(p.maxSeconds / (phraseBeats * (60 / bpm)))) : Infinity;
  const cap = Math.min(p.maxPhrases ?? 16, byTime);
  const reps = p.repetitions ?? 1;
  const roots: number[] = [];
  let dir = goesUp ? 1 : -1, reversed = false;
  const push = (r: number) => { for (let i = 0; i < reps && roots.length < cap; i++) roots.push(r); };
  push(root);
  while (roots.length < cap) {
    const next = root + dir * step;
    if (next > last || next < first) {
      if (onLimit === 'stop' || (onLimit === 'reverse' && reversed)) break;
      if (onLimit === 'reverse') { dir = -dir; reversed = true; const back = root + dir * step; if (back > last || back < first) break; root = back; push(root); continue; }
      root = goesUp ? first : first + Math.floor((last - first) / step) * step; push(root); continue; // restart
    }
    root = next; push(root);
  }
  return roots;
}

export function phraseRoots(band: Tessitura, pattern: number[]) {
  const minInterval = Math.min(...pattern), maxInterval = Math.max(...pattern);
  const first = band.lowMidi - minInterval, last = band.highMidi - maxInterval;
  const ascending: number[] = [];
  for (let root = first; root <= last; root += 1) ascending.push(root);
  if (!ascending.length) ascending.push(first);
  const upCount = Math.min(ascending.length, Math.ceil(MAX_PHRASES / 2));
  const step = ascending.length > upCount ? (ascending.length - 1) / (upCount - 1 || 1) : 1;
  const up = Array.from({ length: upCount }, (_, i) => ascending[Math.round(i * step)]).filter((v, i, list) => list.indexOf(v) === i);
  const down = up.slice(0, -1).reverse();
  return [...up, ...down].slice(0, MAX_PHRASES);
}

function finish(spec: EngineExerciseSpec, notes: TrainingNote[], bpm: number, beat: number, level: number, band: Tessitura, region: VocalRegion, roots: number[], focus: string[], criteria: Criteria): GeneratedExercise {
  const totalSeconds = Math.ceil(beat * (60 / bpm));
  const exercise: TrainingExercise = {
    slug: spec.key, title: spec.title, categorySlug: spec.categorySlug, objective: spec.objective,
    description: `Gerado para sua voz: ${focoNote(band.lowMidi)} a ${focoNote(band.highMidi)} · nível ${level}.`,
    level: level >= 3 ? 'Avançado' : level >= 1 ? 'Intermediário' : 'Iniciante',
    durationLabel: `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`,
    bpm, focus: [...focus, `Nível ${level}`], notes,
  };
  return { exercise, level, bpm, roots, band, region, criteria };
}

function cadence(notes: TrainingNote[], root: number, beat: number, beatSeconds: number) {
  [0, 4, 7].forEach((interval) => notes.push({ pitch: midiToPitch(root + interval), label: 'Acorde', start: beat * beatSeconds, duration: 1.2 * beatSeconds, mode: 'guide' }));
}

function generatePattern(spec: EngineExerciseSpec, p: PitchParams, voice: Tessitura | VoiceRange, level: number, bandOverride?: Tessitura): GeneratedExercise {
  const span = Math.max(...p.pattern) - Math.min(...p.pattern);
  const band = bandOverride ?? applyLimits(voice, bandForRegion(voice, p.region, span, level), p.limits, span);
  const bpm = Math.round(p.baseBpm * (1 + 0.05 * level));
  const bs = 60 / bpm;
  const len = (i: number) => p.noteBeats?.[i] ?? p.beatsPerNote, rest = p.restBeats ?? 0, art = p.articulation ?? 1;
  const label = (i: number) => p.noteLabels?.[i] ?? p.syllable;
  const phraseBeats = p.pattern.reduce((sum, _, i) => sum + len(i), 0) + 2 + rest;
  const roots = isParametric(p) ? parametricRoots(band, p, phraseBeats, bpm) : phraseRoots(band, p.pattern);
  const notes: TrainingNote[] = [];
  let beat = 0;
  roots.forEach((root, index) => {
    p.pattern.forEach((interval, i) => { notes.push({ pitch: midiToPitch(root + interval), label: label(i), start: beat * bs, duration: len(i) * art * bs }); beat += len(i); });
    const next = roots[index + 1];
    if (next != null) { beat += 0.5 + rest; cadence(notes, next, beat, bs); beat += 1.5; }
  });
  return finish(spec, notes, bpm, beat, level, band, p.region, roots, [p.syllable], resolveCriteria(p.scoring, p.difficulty));
}

export function degreeToSemitone(degree: number) {
  const octave = Math.floor(degree / 7), idx = ((degree % 7) + 7) % 7;
  return octave * 12 + MAJOR[idx];
}

export function harmonyDegrees(p: HarmonyParams) {
  if (p.studentDegrees) return p.studentDegrees;
  const step = (p.interval === 'third' ? 2 : 5) * (p.direction === 'below' ? -1 : 1);
  return p.melodyDegrees.map((d) => d + step);
}

// The melody is played as a guide; the student's targets are the diatonic harmony line, kept inside the chosen region.
function generateHarmony(spec: EngineExerciseSpec, p: HarmonyParams, voice: Tessitura | VoiceRange, level: number): GeneratedExercise {
  const melody = p.melodyDegrees.map(degreeToSemitone);
  const harmony = harmonyDegrees(p).map(degreeToSemitone);
  const lower = p.lowerVoice ? harmonyDegrees(p).map((d) => degreeToSemitone(d - 2)) : null;
  // Com linha explícita do aluno a melodia tocada também precisa caber na faixa; sem ela, o cálculo é o de sempre.
  const fit = p.studentDegrees ? [...harmony, ...melody] : harmony;
  const span = Math.max(...fit) - Math.min(...fit);
  const band = bandForRegion(voice, p.region, span, level);
  const roots = phraseRoots(band, fit).slice(0, p.phrases ?? Math.min(4, 2 + level));
  const len = (i: number) => p.noteBeats?.[i] ?? p.beatsPerNote;
  const bpm = Math.round(p.baseBpm * (1 + 0.04 * level));
  const bs = 60 / bpm;
  const notes: TrainingNote[] = [];
  let beat = 0;
  roots.forEach((root, index) => {
    cadence(notes, root, beat, bs); beat += 2;
    melody.forEach((m, i) => {
      if (p.playMelody) notes.push({ pitch: midiToPitch(root + m), label: 'Melodia', start: beat * bs, duration: len(i) * bs, mode: 'guide' });
      notes.push({ pitch: midiToPitch(root + harmony[i]), label: p.syllable, start: beat * bs, duration: len(i) * bs, muted: !p.playHarmony });
      if (lower) notes.push({ pitch: midiToPitch(root + lower[i]), label: 'Voz de baixo', start: beat * bs, duration: len(i) * bs, mode: 'guide' });
      beat += len(i);
    });
    if (roots[index + 1] != null) beat += 1 + (p.restBeats ?? 0);
  });
  return finish(spec, notes, bpm, beat, level, band, p.region, roots, [p.syllable, p.interval === 'third' ? 'Terças' : 'Sextas'], resolveCriteria(p.scoring, p.difficulty));
}

export type CustomPitch = { pattern: number[]; syllable: string; baseBpm: number; beatsPerNote: number; lowMidi: number; highMidi: number };

// Student choices are clamped to the measured extension (tessitura when no extension is stored) and to the pattern span.
export function applyCustom(spec: EngineExerciseSpec, voice: Tessitura | VoiceRange, custom: CustomPitch): { params: PitchParams; band: Tessitura } | null {
  if ((spec.mode !== 'pitch_follow' && spec.mode !== 'sustain') || !spec.params.customizable) return null;
  const { tessitura: t, lowestMidi, highestMidi } = toRange(voice);
  const floor = lowestMidi ?? t.lowMidi, ceil = highestMidi ?? t.highMidi;
  const span = Math.max(...custom.pattern) - Math.min(...custom.pattern);
  const low = Math.max(floor, Math.round(Math.min(custom.lowMidi, custom.highMidi))), high = Math.min(ceil, Math.round(Math.max(custom.lowMidi, custom.highMidi)));
  if (high - low < span) return null;
  return { params: { ...spec.params, pattern: custom.pattern, syllable: custom.syllable, baseBpm: custom.baseBpm, beatsPerNote: Math.max(spec.mode === 'sustain' ? 2 : 0.25, custom.beatsPerNote) }, band: { lowMidi: low, highMidi: high } };
}

export function generateExercise(spec: EngineExerciseSpec, voice: Tessitura | VoiceRange, level: number, custom?: CustomPitch | null): GeneratedExercise {
  const L = clampLevel(level);
  if (custom) { const applied = applyCustom(spec, voice, custom); if (!applied) throw new Error('custom_not_allowed'); return generatePattern(spec, applied.params, voice, 0, applied.band); }
  if (spec.mode === 'pitch_follow' || spec.mode === 'sustain') return generatePattern(spec, spec.params, voice, L);
  if (spec.mode === 'harmony') return generateHarmony(spec, spec.params, voice, L);
  throw new Error(`mode_without_melodic_generator:${spec.mode}`);
}
