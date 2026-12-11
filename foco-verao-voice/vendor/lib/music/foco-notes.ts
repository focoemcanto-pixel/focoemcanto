// Single place where notes become text for students and teachers.
// Foco em Canto uses the Brazilian octave numbering: Dó3 / C3 = middle C = C4 in Scientific Pitch Notation (MIDI 60).
// The engine keeps working in Hz / MIDI / SPN internally; only this layer applies the one-octave display offset.
export const FOCO_OCTAVE_OFFSET = -1;
const SOLFEGE = ['Dó', 'Dó#', 'Ré', 'Ré#', 'Mi', 'Fá', 'Fá#', 'Sol', 'Sol#', 'Lá', 'Lá#', 'Si'];
const LETTER = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const pc = (m: number) => ((m % 12) + 12) % 12;

export const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
export const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
export const spnOctave = (midi: number) => Math.floor(Math.round(midi) / 12) - 1;
export const focoOctave = (midi: number) => spnOctave(midi) + FOCO_OCTAVE_OFFSET;

export type NoteStyle = 'solfege' | 'letter' | 'both';
/** "Dó3" (solfege, default), "C3" (letter) or "Dó3 · C3" (both) — always Foco octave numbering. */
export function focoNote(midi: number, style: NoteStyle = 'solfege') {
  const r = Math.round(midi), o = focoOctave(r);
  const s = `${SOLFEGE[pc(r)]}${o}`, l = `${LETTER[pc(r)]}${o}`;
  return style === 'letter' ? l : style === 'both' ? `${s} · ${l}` : s;
}
export const focoNoteFromHz = (hz: number, style: NoteStyle = 'solfege') => focoNote(hzToMidi(hz), style);
export const focoRange = (b: { lowMidi: number; highMidi: number }, style: NoteStyle = 'solfege') => `${focoNote(b.lowMidi, style)} → ${focoNote(b.highMidi, style)}`;
/** Scientific name for internal/debug use only (never shown to students). */
export const spnNote = (midi: number) => `${LETTER[pc(Math.round(midi))]}${spnOctave(midi)}`;

/** Cents from the nearest equal-tempered note. */
export function centsOff(midiFloat: number) { return (midiFloat - Math.round(midiFloat)) * 100; }

const SOLFEGE_IN: Record<string, number> = { DO: 0, RE: 2, MI: 4, FA: 5, SOL: 7, LA: 9, SI: 11 };
const LETTER_IN: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** Parses a Foco-numbered note ("Dó3", "C3", "Fá#2", "Bb2") into MIDI. */
export function focoNoteToMidi(text: string): number | null {
  const t = text.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  const m = t.match(/^(DO|RE|MI|FA|SOL|LA|SI|[A-G])(#|B)?(-?\d+)$/);
  if (!m) return null;
  const base = (SOLFEGE_IN[m[1]] ?? LETTER_IN[m[1]]);
  if (base == null) return null;
  const acc = m[2] === '#' ? 1 : m[2] === 'B' ? -1 : 0;
  return (Number(m[3]) - FOCO_OCTAVE_OFFSET + 1) * 12 + base + acc;
}
/** Converts an SPN name ("C4", "C#4", "Db4") to the Foco display ("Dó3"). */
export function spnToFoco(name: string, style: NoteStyle = 'solfege') {
  const m = name.trim().toUpperCase().match(/^([A-G])(#|B)?(-?\d+)$/);
  if (!m) return null;
  const acc = m[2] === '#' ? 1 : m[2] === 'B' ? -1 : 0;
  return focoNote((Number(m[3]) + 1) * 12 + LETTER_IN[m[1]] + acc, style);
}
