// Display-only judgement of each target note while the student sings, using the same rule as the server score
// (attack excluded, coverage ≥ 0.5 and ≥ 60% of voiced frames within 50 cents). The persisted score is always the
// server's recomputation; this only colours the bars.
import { DEFAULT_CRITERIA, centsError, type Criteria, type TargetNote } from '../scoring';

export type LiveState = 'future' | 'active' | 'hit' | 'miss' | 'silent';
type Acc = { frames: number; voiced: number; inTune: number };

export class LiveNoteJudge {
  private readonly acc: Acc[];
  constructor(readonly targets: TargetNote[], readonly criteria: Criteria = DEFAULT_CRITERIA) { this.acc = targets.map(() => ({ frames: 0, voiced: 0, inTune: 0 })); }
  reset() { for (const a of this.acc) { a.frames = 0; a.voiced = 0; a.inTune = 0; } }
  add(beat: number, midi: number | null) {
    this.targets.forEach((t, i) => {
      const from = t.startBeat + (t.endBeat - t.startBeat) * 0.15;
      if (beat < from || beat >= t.endBeat) return;
      const a = this.acc[i]; a.frames++;
      if (midi == null) return;
      a.voiced++;
      if (Math.abs(centsError(midi, t.midi).cents) <= this.criteria.hitCents) a.inTune++;
    });
  }
  state(index: number, nowBeat: number): LiveState {
    const t = this.targets[index], a = this.acc[index];
    if (nowBeat < t.startBeat) return 'future';
    if (nowBeat < t.endBeat) return a.voiced && a.inTune / a.voiced >= this.criteria.minHitRatio ? 'hit' : 'active';
    if (!a.voiced) return 'silent';
    return a.voiced / Math.max(1, a.frames) >= this.criteria.minCoverage && a.inTune / a.voiced >= this.criteria.minHitRatio ? 'hit' : 'miss';
  }
}
