// Camada didática (iscas): frases do exercício e acorde de apoio na tonalidade real da frase.
// Notas separadas por menos de 1 tempo (legato ou staccato) pertencem à mesma frase; entre frases há ≥ 2 tempos.
export type CoachPhrase = { startBeat: number; endBeat: number; root: number };
export function coachPhrases(targets: { startBeat: number; endBeat: number; midi: number }[]): CoachPhrase[] {
  const out: CoachPhrase[] = [];
  for (const t of targets) {
    const last = out[out.length - 1];
    if (last && t.startBeat - last.endBeat < 1.01) { last.endBeat = t.endBeat; last.root = Math.min(last.root, t.midi); }
    else out.push({ startBeat: t.startBeat, endBeat: t.endBeat, root: t.midi });
  }
  return out;
}
// Tríade maior da tônica (nota mais grave da frase) uma oitava abaixo: fundamental, terça e quinta.
export const coachChord = (root: number) => [root - 12, root - 8, root - 5];
