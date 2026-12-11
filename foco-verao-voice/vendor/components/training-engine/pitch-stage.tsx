'use client';

// Training Engine exercise stage. One AudioContext drives both the guide piano and the microphone capture, so every
// pitch frame is stamped on the same clock as the notes it is judged against. Frames come from the VoiceTracker
// (AudioWorklet capture); the persisted score is still recomputed by the server from these frames.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { midiToBrazilianNoteName, noteNameToMidi } from '../../lib/audio/pitch';
import { coachChord, coachPhrases } from '../../lib/training-engine/coach';
import { playPianoSample, preloadPianoSamples, stopPianoSamples, setPianoBank, setPianoOutputGain, TRAINING_OUTPUT_DB } from '../../lib/audio/piano-sample-engine';
import type { TrainingExercise } from '../../lib/training-center';
import { assessBleed, bleedFilter, type BleedReport, type GuideNote } from '../../lib/training-engine/audio/bleed';
import { audioInfo, createAudioContext, openMicrophone, startCapture, type CaptureHandle, type ContextFrame } from '../../lib/training-engine/audio/capture';
import { LiveNoteJudge, type LiveState } from '../../lib/training-engine/audio/live-notes';
import { DisplaySmoother } from '../../lib/training-engine/audio/voice-tracker';
import { DEFAULT_CRITERIA, targetNotes, type Criteria } from '../../lib/training-engine/scoring';

export type StageAudioInfo = ReturnType<typeof audioInfo> & { captureMethod: 'worklet' | 'script'; bleed: BleedReport };
export type StageFrame = { beat: number; midi: number | null; confidence: number; rms: number };
type Phase = 'setup' | 'checking' | 'bleed' | 'count' | 'playing' | 'paused' | 'done' | 'error';
type TrailPoint = { beat: number; midi: number };

const LOOKAHEAD_S = 1.2, HISTORY_BEATS = 4, AHEAD_BEATS = 6, HIT_X = 0.3;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const fmt = (s: number) => { const t = Math.max(0, Math.floor(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

// coach (opcional): camada didática + acompanhamento harmônico para exercícios guiados (iscas). Sem coach, nada muda.
export type StageVoice = 'upper' | 'student' | 'lower';
// voices: mixer de três vozes (exercício de divisão vocal) com nota de referência; prepare: dica da contagem.
export type StageCoach = { instruction: string; syllable: string; harmony?: boolean; hint?: string; prepare?: string; voices?: Record<StageVoice, string> };
const DEFAULT_MIX: Record<StageVoice, number> = { upper: 0.7, student: 1, lower: 0.7 }; // voz do aluno em destaque
const VOICE_COLOR: Record<StageVoice, string> = { upper: '#c4b5fd', student: '#f5c76b', lower: '#67e8f9' };
const voiceOf = (label?: string): StageVoice => (label === 'Melodia' ? 'upper' : label === 'Voz de baixo' ? 'lower' : 'student');
// Sequência do pack (iscas): exercício atual e links para os demais; back = destino do botão voltar.
export type StageSequence = { current: number; items: { n: number; title: string; href: string; bonus?: boolean }[] };
// Paleta do player guiado (direção hub-escola/aquecimento-pratica): marfim/ébano das teclas, ouro = o que o aluno canta, teal = acerto.
const PG = { ivory: '#ECE6DA', ebony: '#15131C', ink: '#1B1307', gold: '#F5C76B', teal: '#45E6CC', miss: '#FF8076', future: 'rgba(255,255,255,.16)' };
export function PitchStage({ exercise, criteria, band, tessitura, latencyMs, onFrame, onAudioInfo, onRestart, onFinished, coach, sequence, back, onPhase, onExit }: {
  coach?: StageCoach; sequence?: StageSequence; back?: { href: string; label: string } | null;
  exercise: TrainingExercise; criteria?: Criteria; band?: { lowMidi: number; highMidi: number }; tessitura: { lowMidi: number; highMidi: number };
  latencyMs: (info: ReturnType<typeof audioInfo>) => number;
  onFrame: (frame: StageFrame, bpm: number) => void; onAudioInfo: (info: StageAudioInfo) => void; onRestart: () => void; onFinished: (complete: boolean) => void; onPhase?: (phase: Phase) => void; onExit?: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('setup');
  useEffect(() => { onPhase?.(phase); }, [phase]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // Exercícios guiados (coach) usam o Salamander Grand V3 (CC BY 3.0); a Central sem coach mantém o banco atual.
  useEffect(() => { if (!coach) return; setPianoBank('salamander'); return () => setPianoBank('default'); }, [coach]);
  // Mais presença no palco (iPhone com fone ficava baixo); o barramento do motor limita a −1 dBFS. Sai do palco = 0 dB.
  useEffect(() => { setPianoOutputGain(TRAINING_OUTPUT_DB); return () => setPianoOutputGain(0); }, []);
  const [bpm, setBpm] = useState(exercise.bpm);
  const [count, setCount] = useState<number | null>(null);
  const [clock, setClock] = useState({ beat: 0, feedback: '' });
  const [error, setError] = useState('');
  const [bleed, setBleed] = useState<BleedReport | null>(null);

  const targets = useMemo(() => targetNotes(exercise), [exercise]);
  const allNotes = useMemo(() => exercise.notes.map((n) => ({ ...n, startBeat: n.start / (60 / exercise.bpm), endBeat: (n.start + n.duration) / (60 / exercise.bpm) })), [exercise]);
  const totalBeats = useMemo(() => Math.max(0, ...allNotes.map((n) => n.endBeat)), [allNotes]);
  // Everything the piano actually plays (melody and guide lines; muted harmony targets are silent).
  const guidePlayback = useMemo(() => allNotes.filter((n) => !('muted' in n && n.muted)).map((n) => ({ ...n, midi: noteNameToMidi(n.pitch) })).filter((n) => n.midi != null) as (typeof allNotes[number] & { midi: number })[], [allNotes]);
  const phrases = useMemo(() => coachPhrases(targets), [targets]);
  const chords = useMemo(() => (coach?.harmony ? phrases.flatMap((ph) => coachChord(ph.root).map((midi) => ({ midi, startBeat: ph.startBeat, endBeat: ph.endBeat }))) : []), [coach?.harmony, phrases]);
  const chordsDoneRef = useRef<Set<number>>(new Set());
  const voiceLines = useMemo(() => { const out: Record<StageVoice, { startBeat: number; endBeat: number; midi: number }[]> = { upper: [], student: targets.map((t) => ({ startBeat: t.startBeat, endBeat: t.endBeat, midi: t.midi })), lower: [] };
    for (const n of allNotes) { if (n.label === 'Acorde') continue; const v = voiceOf(n.label); if (v === 'student') continue; const m = noteNameToMidi(n.pitch); if (m != null) out[v].push({ startBeat: n.startBeat, endBeat: n.endBeat, midi: m }); }
    return out; }, [allNotes, targets]);
  const lanesRef = useRef<HTMLDivElement | null>(null);
  const laneRefs = useRef<Record<StageVoice, HTMLDivElement | null>>({ upper: null, student: null, lower: null });
  const laneY = useRef<Record<StageVoice, number>>({ upper: NaN, student: NaN, lower: NaN });
  const winRef = useRef<{ lo: number; hi: number } | null>(null);
  const [mix, setMix] = useState<Record<StageVoice, number>>(DEFAULT_MIX);
  const [muted, setMuted] = useState<Record<StageVoice, boolean>>({ upper: false, student: false, lower: false });
  // O motor lê o volume efetivo (mudo = 0); o slider guarda o volume para quando a voz voltar.
  const mixRef = useRef(mix); mixRef.current = { upper: muted.upper ? 0 : mix.upper, student: muted.student ? 0 : mix.student, lower: muted.lower ? 0 : mix.lower };
  const reduceMotionRef = useRef(false);
  useEffect(() => { if (!coach) return;
    const onKey = (e: KeyboardEvent) => { const k = keyRef.current, t = e.target as HTMLElement | null; if (e.code !== 'Space' || !k || (t && /^(BUTTON|INPUT|A|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (k.phase === 'playing') { e.preventDefault(); k.pause(); } else if (k.phase === 'paused') { e.preventDefault(); k.resume(); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [coach]);
  useEffect(() => { const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)'); reduceMotionRef.current = !!mq?.matches; }, []);
  async function playReference() {
    const first = targets[0]; if (!first) return;
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = ctxRef.current ?? new Ctor(); await ctx.resume().catch(() => null);
    await preloadPianoSamples(ctx, [first.midi]).catch(() => null);
    void playPianoSample(ctx, first.midi, ctx.currentTime + 0.05, ctx.currentTime + 1.6, 1);
  }
  const sounding: GuideNote[] = useMemo(() => guidePlayback.map((n) => ({ startBeat: n.startBeat, endBeat: n.endBeat, midi: n.midi })), [guidePlayback]);
  const view = useMemo(() => { const ms = targets.map((t) => t.midi);
    if (coach && ms.length) { const all = [...ms, ...guidePlayback.filter((n) => n.label !== 'Acorde').map((n) => n.midi)]; const lo = Math.min(...all) - 3, hi = Math.max(...all) + 3, span = Math.max(12, hi - lo), mid = (lo + hi) / 2; return { lo: Math.floor(mid - span / 2), hi: Math.ceil(mid + span / 2) }; }
    const lo = Math.min(tessitura.lowMidi, ...ms) - 2, hi = Math.max(tessitura.highMidi, ...ms) + 2; const span = Math.max(14, hi - lo); const mid = (lo + hi) / 2; return { lo: Math.floor(mid - span / 2), hi: Math.ceil(mid + span / 2) }; }, [targets, tessitura, coach, guidePlayback]);

  const ctxRef = useRef<AudioContext | null>(null);
  const captureRef = useRef<CaptureHandle | null>(null);
  const anchorRef = useRef<number | null>(null);        // context time of beat 0 at the current BPM
  const spbRef = useRef(60 / bpm);
  const outLatRef = useRef(0);                         // seconds: piano heard after scheduling
  const latSecRef = useRef(0);                         // round trip: the voice arrives this much after the heard note
  const phaseRef = useRef<Phase>('setup');
  const pausedBeatRef = useRef(0);
  const scheduledRef = useRef(new Set<number>());
  const schedTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const trailRef = useRef<TrailPoint[]>([]);
  const smootherRef = useRef(new DisplaySmoother());
  const judgeRef = useRef(new LiveNoteJudge(targets, criteria ?? DEFAULT_CRITERIA));
  const filterRef = useRef<(beat: number, midi: number | null, rmsDb?: number) => number | null>((_b, m) => m);
  const checkRef = useRef<{ frames: ContextFrame[]; from: number; to: number } | null>(null);
  const lastHeadRef = useRef<{ midi: number; at: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timersRef = useRef<number[]>([]);
  const onFrameRef = useRef(onFrame); onFrameRef.current = onFrame;
  const onFinishedRef = useRef(onFinished); onFinishedRef.current = onFinished;
  const bpmRef = useRef(bpm); bpmRef.current = bpm;
  phaseRef.current = phase;

  useEffect(() => { judgeRef.current = new LiveNoteJudge(targets, criteria ?? DEFAULT_CRITERIA); }, [targets, criteria]);
  useEffect(() => { loop(); return () => teardown(); }, []);

  function teardown() {
    timersRef.current.forEach(clearTimeout); timersRef.current = [];
    if (schedTimerRef.current) clearInterval(schedTimerRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    captureRef.current?.stop(); captureRef.current?.stream.getTracks().forEach((t) => t.stop()); captureRef.current = null;
    if (ctxRef.current) { stopPianoSamples(ctxRef.current); ctxRef.current.close().catch(() => null); ctxRef.current = null; }
  }

  // ---- microphone frames -------------------------------------------------------------------------------------
  function onFrames(frames: ContextFrame[]) {
    const check = checkRef.current;
    if (check) { for (const f of frames) if (f.contextTime >= check.from && f.contextTime <= check.to) check.frames.push(f); }
    const anchor = anchorRef.current;
    if (anchor == null || phaseRef.current !== 'playing') { lastHeadRef.current = null; return; }
    const spb = spbRef.current, lat = latSecRef.current / spb;
    for (const f of frames) {
      const beat = (f.contextTime - anchor) / spb;           // as stamped (server compensates the round trip)
      const heard = beat - lat;                               // the note the student was answering
      if (heard < -0.5 || heard > totalBeats + 0.5) continue;
      const midi = filterRef.current(heard, f.midi, f.rmsDb);
      onFrameRef.current({ beat, midi, confidence: midi == null ? 0 : f.periodicity, rms: 10 ** (f.rmsDb / 20) }, bpmRef.current);
      judgeRef.current.add(heard, midi);
      const shown = smootherRef.current.next(f.contextTime, midi);
      if (shown != null) { trailRef.current.push({ beat: heard, midi: shown }); lastHeadRef.current = { midi: shown, at: f.contextTime }; }
      else trailRef.current.push({ beat: heard, midi: NaN });
    }
    if (trailRef.current.length > 6000) trailRef.current.splice(0, trailRef.current.length - 6000);
  }

  // ---- start: mic + room/bleed check ---------------------------------------------------------------------------
  async function begin() {
    setError('');
    try {
      const ctx = ctxRef.current ?? createAudioContext(); ctxRef.current = ctx;
      await ctx.resume().catch(() => null);
      const stream = await openMicrophone();
      if (!alive.current) { stream.getTracks().forEach(t=>t.stop()); return; }
      const capture = await startCapture(ctx, stream, onFrames); if (!alive.current) { capture.stop(); stream.getTracks().forEach(t=>t.stop()); return; } captureRef.current = capture;
      const info = audioInfo(ctx, stream);
      outLatRef.current = info.outputLatencySec + info.baseLatencySec;
      latSecRef.current = latencyMs(info) / 1000;
      // The reference tone must start on time for the leak check, so wait for the samples (bounded).
      await Promise.race([preloadPianoSamples(ctx, Array.from(new Set([...guidePlayback.map((n) => n.midi), ...chords.map((c) => c.midi)]))).catch(() => null), new Promise((r) => setTimeout(r, 4000))]);
      if (!alive.current) return;
      const report = await runCheck(ctx);
      if (!alive.current) return;
      onAudioInfo({ ...info, captureMethod: capture.method, bleed: report });
      if (report.bleed) { setPhase('bleed'); return; }
      countIn(0);
    } catch { setError('Não conseguimos usar o microfone. Verifique a permissão do navegador e tente de novo.'); setPhase('error'); }
  }

  // 0.6 s of silence teaches the tracker the room's noise floor; then a reference tone checks whether the speaker leaks.
  function runCheck(ctx: AudioContext): Promise<BleedReport> {
    setPhase('checking');
    const tone = targets[0]?.midi ?? Math.round((tessitura.lowMidi + tessitura.highMidi) / 2);
    const at = ctx.currentTime + 0.7;
    void playPianoSample(ctx, tone, at, at + 1.1, 1);
    checkRef.current = { frames: [], from: at + 0.12, to: at + 1.1 };
    return new Promise((resolve) => {
      timersRef.current.push(window.setTimeout(() => {
        const frames = checkRef.current?.frames ?? []; checkRef.current = null;
        const report = assessBleed(frames, tone); setBleed(report);
        filterRef.current = bleedFilter(report, sounding);
        resolve(report);
      }, 2000));
    });
  }
  async function recheck() { const ctx = ctxRef.current; if (!ctx) return; const report = await runCheck(ctx); if (report.bleed) setPhase('bleed'); else countIn(0); }

  // ---- transport ---------------------------------------------------------------------------------------------
  function countIn(fromBeat: number) {
    const ctx = ctxRef.current; if (!ctx) return;
    const spb = 60 / bpmRef.current; spbRef.current = spb; // BPM may have changed while paused
    const startAt = ctx.currentTime + 0.15 + 4 * spb;
    anchorRef.current = startAt - fromBeat * spb;
    scheduledRef.current = new Set(guidePlayback.map((n, i) => (n.startBeat < fromBeat - 1e-6 ? i : -1)).filter((i) => i >= 0));
    chordsDoneRef.current = new Set(chords.map((c, i) => (c.startBeat < fromBeat - 1e-6 ? i : -1)).filter((i) => i >= 0));
    setPhase('count');
    for (let i = 0; i < 4; i++) { click(ctx, startAt - (4 - i) * spb, i === 0); timersRef.current.push(window.setTimeout(() => setCount(4 - i), Math.max(0, (startAt - (4 - i) * spb - ctx.currentTime) * 1000))); }
    timersRef.current.push(window.setTimeout(() => { setCount(null); setPhase('playing'); }, Math.max(0, (startAt - ctx.currentTime) * 1000)));
    if (schedTimerRef.current) clearInterval(schedTimerRef.current);
    schedTimerRef.current = window.setInterval(schedule, 60); schedule();
    loop();
  }
  function schedule() {
    const ctx = ctxRef.current, anchor = anchorRef.current; if (!ctx || anchor == null) return;
    const spb = spbRef.current, horizon = ctx.currentTime + LOOKAHEAD_S;
    guidePlayback.forEach((n, i) => {
      if (scheduledRef.current.has(i)) return;
      const at = anchor + n.startBeat * spb; if (at > horizon) return;
      scheduledRef.current.add(i);
      const end = anchor + n.endBeat * spb; if (end <= ctx.currentTime + 0.02) return;
      const vel = coach?.voices ? mixRef.current[voiceOf(n.label)] : n.mode === 'guide' ? 0.86 : 1;
      if (vel <= 0.01) return;
      void playPianoSample(ctx, n.midi, Math.max(ctx.currentTime + 0.01, at), Math.max(ctx.currentTime + 0.2, end), vel);
    });
    chords.forEach((c, i) => {
      if (chordsDoneRef.current.has(i)) return;
      const at = anchor + c.startBeat * spb; if (at > horizon) return;
      chordsDoneRef.current.add(i);
      const end = anchor + c.endBeat * spb + 0.35 * spb; if (end <= ctx.currentTime + 0.02) return;
      void playPianoSample(ctx, c.midi, Math.max(ctx.currentTime + 0.01, at), Math.max(ctx.currentTime + 0.2, end), 0.34);
    });
  }
  function click(ctx: AudioContext, at: number, strong: boolean) {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = strong ? 1320 : 880;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(strong ? 0.09 : 0.05, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
    o.connect(g); g.connect(ctx.destination); o.start(at); o.stop(at + 0.06);
  }
  function heardBeat() { const ctx = ctxRef.current, anchor = anchorRef.current; if (!ctx || anchor == null) return 0; return (ctx.currentTime - outLatRef.current - anchor) / spbRef.current; }
  function pause() {
    const ctx = ctxRef.current; if (!ctx || phaseRef.current !== 'playing') return;
    pausedBeatRef.current = clamp(heardBeat(), 0, totalBeats);
    if (schedTimerRef.current) clearInterval(schedTimerRef.current);
    stopPianoSamples(ctx); anchorRef.current = null; setPhase('paused');
  }
  useEffect(() => { const h = () => { if (document.hidden) { if (phaseRef.current === 'playing') pause(); else if (phaseRef.current === 'count' || phaseRef.current === 'checking' || phaseRef.current === 'bleed') { teardown(); onExit?.(); } } }; document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }, []);
  const keyRef = useRef<{ phase: string; pause: () => void; resume: () => void } | null>(null);
  function resume() { timersRef.current.forEach(clearTimeout); timersRef.current = []; countIn(pausedBeatRef.current); }
  function restart() {
    const ctx = ctxRef.current; if (!ctx) return;
    timersRef.current.forEach(clearTimeout); timersRef.current = [];
    if (schedTimerRef.current) clearInterval(schedTimerRef.current);
    stopPianoSamples(ctx); anchorRef.current = null; trailRef.current = []; judgeRef.current.reset(); onRestart(); countIn(0);
  }
  function finish(complete: boolean | unknown = false) {
    if (phaseRef.current === 'done') return;
    if (schedTimerRef.current) clearInterval(schedTimerRef.current);
    setPhase('done'); onFinishedRef.current(complete === true);
    // Keep the microphone a moment so the recorder can flush, then release it.
    timersRef.current.push(window.setTimeout(() => { captureRef.current?.stop(); captureRef.current?.stream.getTracks().forEach((t) => t.stop()); }, 1500));
  }

  // ---- render loop -------------------------------------------------------------------------------------------
  function loop() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    let lastUi = 0;
    const tick = (now: number) => {
      const p = phaseRef.current;
      const beat = p === 'paused' ? pausedBeatRef.current : p === 'count' ? Math.min(0, heardBeat()) : heardBeat();
      draw(beat);
      if (p === 'playing' && beat >= totalBeats + 0.4 + latSecRef.current / spbRef.current) { finish(true); return; }
      if (now - lastUi > 100) { lastUi = now; setClock({ beat, feedback: feedbackFor(beat) }); }
      if (p !== 'done' && p !== 'error') rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }
  function feedbackFor(beat: number) {
    const target = targets.find((t) => beat >= t.startBeat && beat < t.endBeat);
    const head = lastHeadRef.current, ctx = ctxRef.current;
    const live = head && ctx && ctx.currentTime - head.at < 0.15 ? head.midi : null;
    if (!target) return live == null ? '' : midiToBrazilianNoteName(Math.round(live));
    if (live == null) return 'Cante';
    const cents = (live - target.midi) * 100;
    return Math.abs(cents) <= (criteria ?? DEFAULT_CRITERIA).centeredCents ? 'No centro' : Math.abs(cents) <= (criteria ?? DEFAULT_CRITERIA).hitCents ? (cents > 0 ? 'Quase · um pouco acima' : 'Quase · um pouco abaixo') : cents > 0 ? 'Desça' : 'Suba';
  }
  function draw(beat: number) {
    const canvas = canvasRef.current; if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    const g = canvas.getContext('2d'); if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const gutter = coach?.voices ? (lanesRef.current?.offsetWidth ?? 0) : 0;
    const narrow = coach && w < 520, hx = narrow ? 0.2 : HIT_X;
    const left = coach ? (narrow ? (gutter ? 44 : 52) : 72) : 46, plotW = w - left - gutter, hitX = left + plotW * hx, pxBeat = (plotW * (1 - hx)) / AHEAD_BEATS;
    let vw = view;
    if (coach && targets.length) {
      // a pauta enquadra o que está na tela agora (±3 semitons), não o exercício inteiro: frase atual grande e legível
      let lo = Infinity, hi = -Infinity;
      for (const v of ['upper', 'student', 'lower'] as StageVoice[]) for (const n of voiceLines[v]) if (n.endBeat >= beat - 1 && n.startBeat <= beat + AHEAD_BEATS) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); }
      if (!Number.isFinite(lo)) { const n = targets.find((t) => beat < t.endBeat) ?? targets[targets.length - 1]; lo = hi = n.midi; }
      const span = Math.max(12, hi - lo + 6), mid = (lo + hi) / 2, want = { lo: mid - span / 2, hi: mid + span / 2 }, cur = winRef.current;
      winRef.current = !cur || reduceMotionRef.current ? want : { lo: cur.lo + (want.lo - cur.lo) * 0.06, hi: cur.hi + (want.hi - cur.hi) * 0.06 };
      vw = winRef.current;
    }
    const vk = { lo: Math.floor(vw.lo), hi: Math.ceil(vw.hi) };
    const y = (m: number) => h - ((m - vw.lo) / (vw.hi - vw.lo)) * h;
    const x = (b: number) => hitX + (b - beat) * pxBeat;
    const isBlack = (m: number) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
    g.textBaseline = 'middle';
    if (coach) {
      // Eixo de altura = teclado de piano vertical. A tecla acende quando o piano a toca (piano visível = piano audível).
      const lit = new Map<number, string>();
      for (const c of chords) if (beat >= c.startBeat && beat < c.endBeat) lit.set(c.midi, 'rgba(245,199,107,.55)');
      for (const n of guidePlayback) if (beat >= n.startBeat && beat < n.endBeat) lit.set(n.midi, coach.voices ? VOICE_COLOR[voiceOf(n.label)] : PG.gold);
      const row = h / (vw.hi - vw.lo);
      for (let m = vk.lo; m <= vk.hi; m++) {
        const top = y(m + 0.5), hh = Math.max(1, row - 1);
        if (isBlack(m)) continue;
        g.fillStyle = lit.get(m) ?? (m >= tessitura.lowMidi && m <= tessitura.highMidi ? PG.ivory : 'rgba(236,230,218,.55)'); g.fillRect(2, top + 0.5, left - 6, hh);
      }
      for (let m = vk.lo; m <= vk.hi; m++) {
        if (!isBlack(m)) continue;
        const top = y(m + 0.5);
        g.fillStyle = lit.get(m) ?? PG.ebony; roundRect(g, 2, top - row * 0.15, (left - 6) * 0.6, row * 1.3, 2); g.fill();
      }
      g.font = `800 ${w < 520 ? 9 : 10}px system-ui, sans-serif`; g.textAlign = 'right';
      const allNames = row >= 13; // teclas altas o bastante: nome em todas as brancas (Dó em destaque)
      for (let m = vk.lo; m <= vk.hi; m++) { const pc = ((m % 12) + 12) % 12; if (pc === 0 || (allNames && !isBlack(m))) { g.fillStyle = lit.has(m) ? PG.ink : pc === 0 ? PG.ebony : 'rgba(21,19,28,.62)'; g.fillText(midiToBrazilianNoteName(m), left - 8, y(m)); } }
      g.textAlign = 'start';
      // pauta: linhas só nas notas naturais, faixa confortável levemente iluminada
      if (band) { g.fillStyle = 'rgba(245,199,107,.035)'; g.fillRect(left, y(band.highMidi + 0.5), plotW, y(band.lowMidi - 0.5) - y(band.highMidi + 0.5)); }
      for (let m = vk.lo; m <= vk.hi; m++) { g.fillStyle = isBlack(m) ? 'rgba(255,255,255,.018)' : 'rgba(255,255,255,.045)'; g.fillRect(left, y(m) - 0.5, plotW, 1); }
      // luz quente atrás da linha de execução
      const glow = g.createLinearGradient(hitX - 80, 0, hitX + 80, 0); glow.addColorStop(0, 'rgba(245,199,107,0)'); glow.addColorStop(0.5, 'rgba(245,199,107,.07)'); glow.addColorStop(1, 'rgba(245,199,107,0)');
      g.fillStyle = glow; g.fillRect(hitX - 80, 0, 160, h);
    } else {
      // ruler + tessitura band
      g.fillStyle = 'rgba(69,230,204,.05)'; g.fillRect(left, y(tessitura.highMidi + 0.5), plotW, y(tessitura.lowMidi - 0.5) - y(tessitura.highMidi + 0.5));
      if (band) { g.fillStyle = 'rgba(245,199,107,.05)'; g.fillRect(left, y(band.highMidi + 0.5), plotW, y(band.lowMidi - 0.5) - y(band.highMidi + 0.5)); }
      g.font = '600 10px system-ui, sans-serif';
      for (let m = vk.lo; m <= vk.hi; m++) {
        const natural = !isBlack(m);
        g.fillStyle = natural ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,.02)'; g.fillRect(left, y(m) - 0.5, plotW, 1);
        if (natural) { g.fillStyle = m >= tessitura.lowMidi && m <= tessitura.highMidi ? 'rgba(255,255,255,.62)' : 'rgba(255,255,255,.3)'; g.fillText(midiToBrazilianNoteName(m), 6, y(m)); }
      }
    }
    // notes
    const states: LiveState[] = targets.map((_, i) => judgeRef.current.state(i, beat));
    const colour: Record<LiveState, string> = coach ? { future: PG.future, active: PG.gold, hit: PG.teal, miss: 'rgba(255,128,118,.42)', silent: 'rgba(255,255,255,.1)' } : { future: 'rgba(255,255,255,.2)', active: 'rgba(245,199,107,.9)', hit: 'rgba(69,230,204,.85)', miss: 'rgba(255,128,118,.55)', silent: 'rgba(255,255,255,.1)' };
    const rowH = Math.max(coach ? 12 : 6, (h / (vw.hi - vw.lo)) * (coach ? 0.9 : 0.72));
    if (coach) { g.save(); g.beginPath(); g.rect(left, 0, plotW, h); g.clip(); }
    if (coach) {
      // curva melódica ligando as sílabas de cada frase (a frase em execução em ouro, as demais discretas)
      for (const ph of phrases) {
        if (ph.endBeat < beat - HISTORY_BEATS - 1 || ph.startBeat > beat + AHEAD_BEATS + 1) continue;
        const pts = targets.filter((t) => t.startBeat >= ph.startBeat - 1e-6 && t.endBeat <= ph.endBeat + 1e-6).map((t) => [x(t.startBeat), x(t.endBeat) - 2, y(t.midi)] as const);
        if (pts.length < 2) continue;
        const on = beat >= ph.startBeat && beat < ph.endBeat;
        g.strokeStyle = on ? 'rgba(245,199,107,.55)' : 'rgba(255,255,255,.16)'; g.lineWidth = on ? 2 : 1.25; g.beginPath();
        for (let i = 1; i < pts.length; i++) { const [, ax, ay] = pts[i - 1], [bx, , by] = pts[i]; const mx = (ax + bx) / 2; g.moveTo(ax, ay); g.bezierCurveTo(mx, ay, mx, by, bx, by); }
        g.stroke();
      }
    }
    allNotes.forEach((n) => {
      if (n.endBeat < beat - HISTORY_BEATS - 1 || n.startBeat > beat + AHEAD_BEATS + 1) return;
      if (coach && n.label === 'Acorde') return; // cadência entre frases: aparece nas teclas acesas, não como nota a cantar
      // linhas-guia (voz de cima/baixo) têm o mesmo tempo da nota do aluno: nunca casar uma guia com o alvo
      const ti = coach && n.mode === 'guide' ? -1 : targets.findIndex((t) => Math.abs(t.startBeat - n.startBeat) < 1e-6 && Math.abs(t.endBeat - n.endBeat) < 1e-6);
      const midi = ti >= 0 ? targets[ti].midi : noteNameToMidi(n.pitch); if (midi == null) return;
      const x0 = x(n.startBeat), x1 = x(n.endBeat), top = y(midi) - rowH / 2;
      if (ti < 0) { const vc = coach?.voices ? VOICE_COLOR[voiceOf(n.label)] : null; g.strokeStyle = vc ? `${vc}${Math.round(40 + mixRef.current[voiceOf(n.label)] * 180).toString(16).padStart(2, '0')}` : 'rgba(255,255,255,.22)'; g.lineWidth = vc ? 2 : 1; roundRect(g, x0, top, Math.max(3, x1 - x0 - 2), rowH, rowH / 2); g.stroke(); return; }
      g.fillStyle = colour[states[ti]]; roundRect(g, x0, top, Math.max(3, x1 - x0 - 2), rowH, rowH / 2); g.fill();
      if (coach && x1 - x0 > 22) { g.fillStyle = states[ti] === 'active' || states[ti] === 'hit' ? PG.ink : 'rgba(255,255,255,.88)'; g.font = `800 ${Math.min(15, rowH * 0.78)}px system-ui, sans-serif`; g.textAlign = 'center'; g.fillText(targets[ti].label || coach.syllable, (x0 + x1) / 2, y(midi) + 0.5); g.textAlign = 'start'; }
    });
    if (coach && targets.length) {
      // bolinha: no cursor, sobre a nota-alvo atual; salta em arco da nota anterior para a seguinte no início de cada nota
      let i = targets.findIndex((t) => beat < t.endBeat); if (i < 0) i = targets.length - 1;
      const cur = targets[i], prev = targets[i - 1];
      const into = beat - cur.startBeat, hop = Math.min(0.5, (cur.endBeat - cur.startBeat) * 0.5);
      let by = y(cur.midi) - rowH / 2 - 9;
      const arc = reduceMotionRef.current ? 0 : 1;
      if (beat < cur.startBeat) { const k = prev ? Math.max(0, Math.min(1, (beat - prev.endBeat + hop) / hop)) : 0; const from = prev ? y(prev.midi) : y(cur.midi); by = from + (y(cur.midi) - from) * k - rowH / 2 - 9 - Math.sin(Math.PI * k) * 26 * arc; }
      else if (into < hop) { by -= Math.sin(Math.PI * (into / hop)) * 6 * arc; }
      g.shadowColor = 'rgba(245,199,107,.85)'; g.shadowBlur = 14; g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(hitX, by, 7, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    }
    // hit line
    g.fillStyle = 'rgba(245,199,107,.5)'; g.fillRect(hitX - 1, 0, 2, h);
    // trail (continuous, with gaps where the voice stopped)
    const pts = trailRef.current; const fromBeat = beat - HISTORY_BEATS;
    g.lineJoin = 'round'; g.lineCap = 'round'; g.lineWidth = 3; g.strokeStyle = '#ffe2a3'; g.shadowColor = 'rgba(245,199,107,.7)'; g.shadowBlur = 8;
    g.beginPath(); let pen = false, prev: TrailPoint | null = null;
    for (let i = Math.max(0, pts.length - 1200); i < pts.length; i++) {
      const p = pts[i]; if (p.beat < fromBeat || p.beat > beat + 0.2) { pen = false; prev = null; continue; }
      if (!Number.isFinite(p.midi) || (prev && p.beat - prev.beat > 0.25)) { pen = false; prev = Number.isFinite(p.midi) ? p : null; if (!Number.isFinite(p.midi)) continue; }
      const px = x(p.beat), py = y(p.midi); if (!pen) { g.moveTo(px, py); pen = true; } else g.lineTo(px, py); prev = p;
    }
    g.stroke(); g.shadowBlur = 0;
    if (coach && gutter > 0) { const fx = left + plotW, fg = g.createLinearGradient(fx - 28, 0, fx, 0); fg.addColorStop(0, 'rgba(8,8,18,0)'); fg.addColorStop(1, 'rgba(8,8,18,.95)'); g.fillStyle = fg; g.fillRect(fx - 28, 0, 28, h); }
    if (coach) g.restore();
    if (coach?.voices && gutter > 0) {
      // Cada controle de volume acompanha a raia da sua voz: fica na altura da nota que essa voz canta agora
      // (ou da próxima), ligado a ela por um fio na cor da voz. Ordem cima/meio/baixo preservada, sem sobrepor.
      const order: StageVoice[] = ['upper', 'student', 'lower'], gx = left + plotW;
      const reset = lanesRef.current?.querySelector<HTMLElement>('.pg-reset'), resetH = reset && reset.offsetParent ? reset.offsetHeight + 8 : 0;
      const laneH = laneRefs.current.student?.offsetHeight ?? 56, half = laneH / 2, space = laneH + 6;
      const want = order.map((v) => { const ls = voiceLines[v]; if (!ls.length) return y((vw.lo + vw.hi) / 2);
        const n = ls.find((l) => beat < l.endBeat) ?? ls[ls.length - 1]; return y(n.midi); });
      const pitchY = [...want];
      want[0] = Math.max(half, want[0]); for (let i = 1; i < 3; i++) want[i] = Math.max(want[i], want[i - 1] + space);
      want[2] = Math.min(want[2], h - resetH - half); for (let i = 1; i >= 0; i--) want[i] = Math.min(want[i], want[i + 1] - space);
      want[0] = Math.max(half, want[0]); for (let i = 1; i < 3; i++) want[i] = Math.max(want[i], want[i - 1] + space);
      order.forEach((v, i) => {
        const prev = laneY.current[v], next = !Number.isFinite(prev) || reduceMotionRef.current ? want[i] : prev + (want[i] - prev) * 0.2;
        laneY.current[v] = next; const el = laneRefs.current[v]; if (el) el.style.transform = `translateY(${Math.round(next - half)}px)`;
        const mixA = mixRef.current[v], col = VOICE_COLOR[v];
        g.strokeStyle = `${col}${Math.round(30 + mixA * 70).toString(16).padStart(2, '0')}`; g.lineWidth = v === 'student' ? 2 : 1.5;
        g.setLineDash(mixA ? [] : [3, 5]); g.beginPath(); g.moveTo(hitX + 10, pitchY[i]); g.lineTo(gx - 2, pitchY[i]);
        g.bezierCurveTo(gx + 8, pitchY[i], gx + 4, next, gx + 14, next); g.stroke(); g.setLineDash([]);
        g.fillStyle = col; g.beginPath(); g.arc(hitX + 10, pitchY[i], 2.5, 0, Math.PI * 2); g.fill();
      });
    }
    const head = lastHeadRef.current, ctx = ctxRef.current;
    if (head && ctx && ctx.currentTime - head.at < 0.15) { g.fillStyle = '#fff'; g.beginPath(); g.arc(hitX, y(head.midi), 6, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(245,199,107,.9)'; g.lineWidth = 2; g.stroke(); }
  }

  const seconds = Math.max(0, clock.beat) * spbRef.current, total = totalBeats * (60 / bpm);
  const progress = totalBeats ? clamp(clock.beat / totalBeats, 0, 1) * 100 : 0;
  keyRef.current = { phase, pause, resume };
  const canTempo = phase === 'setup' || phase === 'paused' || phase === 'bleed';
  void canTempo;
  if (coach) {
    const b = clock.beat, phIndex = phrases.findIndex((ph) => b < ph.endBeat), active = phrases.find((ph) => b >= ph.startBeat - 0.05 && b < ph.endBeat), next = phrases.find((ph) => ph.startBeat > b);
    const cue = phase === 'count' ? (coach.prepare ?? 'Prepare-se') : phase === 'paused' ? 'Pausado' : phase === 'setup' || phase === 'error' ? (coach.prepare ?? 'Prepare-se') : active ? (coach.hint ?? 'Cante junto com o piano') : next && next.startBeat - b <= 2 ? 'Respire · prepare a próxima' : '';
    const live = phase === 'playing' ? clock.feedback : '';
    const cur = Math.max(0, phIndex < 0 ? phrases.length - 1 : phIndex);
    const roots = phrases.map((p) => p.root), rlo = Math.min(...roots), rspan = Math.max(1, Math.max(...roots) - rlo);
    const dir = phrases[cur + 1] ? (phrases[cur + 1].root > phrases[cur].root ? 'subindo' : phrases[cur + 1].root < phrases[cur].root ? 'descendo' : '') : 'última frase';
    const exit = () => { if (onExit) { onExit(); return; } if (back?.href) location.assign(back.href); else history.back(); };
    const voicesPanel = coach.voices ? <div className="pg-lanes" ref={lanesRef} role="group" aria-label="Volume de cada voz">
      {(['upper', 'student', 'lower'] as StageVoice[]).map((v) => { const pct = muted[v] ? 0 : Math.round(mix[v] * 100);
        return <div key={v} ref={(el) => { laneRefs.current[v] = el; }} className={`pg-lane ${v === 'student' ? 'you' : ''} ${muted[v] ? 'off' : ''}`} style={{ ['--vc' as string]: VOICE_COLOR[v] }}>
          <button type="button" className="pg-mute" aria-pressed={muted[v]} aria-label={`${muted[v] ? 'Ligar' : 'Silenciar'} ${coach.voices![v]}`} onClick={() => setMuted((m) => ({ ...m, [v]: !m[v] }))}>{muted[v] ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>}</button>
          <div className="pg-lane-body"><span className="pg-vname"><span className="pg-vlong">{coach.voices![v]}{v === 'student' ? <em> · você</em> : null}</span><span className="pg-vshort" aria-hidden="true">{v === 'upper' ? 'Cima' : v === 'student' ? 'Você' : 'Baixo'}</span></span>
            <span className="pg-lane-vol"><input type="range" min={0} max={100} step={5} value={Math.round(mix[v] * 100)} disabled={muted[v]} aria-label={`Volume: ${coach.voices![v]}`} aria-valuetext={muted[v] ? 'mudo' : `${pct}%`} onChange={(e) => setMix((m) => ({ ...m, [v]: Number(e.target.value) / 100 }))} /><output>{muted[v] ? 'mudo' : `${pct}%`}</output></span></div>
        </div>; })}
      <button type="button" className="pg-reset" aria-label="Mixagem padrão" onClick={() => { setMix(DEFAULT_MIX); setMuted({ upper: false, student: false, lower: false }); }}><span className="pg-vlong">Mixagem padrão</span><span className="pg-vshort">Padrão</span></button>
    </div> : null;
    let transport: ReactNode;
    if (phase === 'setup' || phase === 'error') transport = <><p className="pg-note">{error ? <span className="pg-err">{error}</span> : 'Use fone de ouvido se puder. Antes de começar, medimos o silêncio da sala e se o microfone capta o piano.'}</p>
      <div className="pg-row"><Tempo bpm={bpm} setBpm={setBpm} base={exercise.bpm} />{coach.voices ? <button type="button" className="pg-btn" onClick={() => void playReference()}>♪ Nota de referência</button> : null}<button type="button" className="pg-play" onClick={() => void begin()}><PlayIcon />{error ? 'Tentar de novo' : 'Começar'}</button></div></>;
    else if (phase === 'checking') transport = <p className="pg-note" role="status"><b>Fique em silêncio um instante.</b> Medindo a sala e ouvindo se o piano vaza para o microfone…</p>;
    else if (phase === 'bleed') transport = <><p className="pg-note" role="status"><b>O microfone está captando o piano.</b> Com fone de ouvido o resultado fica fiel; sem fone, notas iguais às do piano não contam.</p>
      <div className="pg-row"><button type="button" className="pg-btn" onClick={() => countIn(0)}>Continuar sem fone</button><button type="button" className="pg-play" onClick={() => void recheck()}>Coloquei o fone</button></div></>;
    else if (phase === 'paused') transport = <div className="pg-row"><Tempo bpm={bpm} setBpm={setBpm} base={exercise.bpm} /><button type="button" className="pg-btn pg-restart" onClick={restart} aria-label="Recomeçar do início">↺<span> Recomeçar</span></button><button type="button" className="pg-btn" onClick={finish}>Encerrar</button><button type="button" className="pg-play" onClick={resume} autoFocus><PlayIcon />Continuar</button></div>;
    else if (phase === 'count' || phase === 'playing') transport = <><div className="pg-row"><button type="button" className="pg-btn" onClick={restart} aria-label="Recomeçar do início">↺ Recomeçar</button><button type="button" className="pg-play round" onClick={pause} disabled={phase !== 'playing'} aria-label="Pausar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg></button><span className="pg-bpm">{bpm} BPM</span></div>
      {bleed?.bleed ? <p className="pg-warn">Sem fone: notas iguais ao piano e no volume dele não contam.</p> : null}</>;
    return (
      <section className={`pg ${coach.voices ? 'has-voices' : ''}`} aria-label={`Exercício ${exercise.title}`}>
        <style>{guidedCss}</style>
        <header className="pg-top">
          <button type="button" className="pg-icon" aria-label={back ? `Voltar para ${back.label}` : 'Sair'} onClick={exit}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
          <div className="pg-title"><strong>{(sequence?.items.find((i) => i.n === sequence.current)?.title ?? exercise.title).replace(/^Bônus · /, '')}</strong>{sequence ? <span>{sequence.items.find((i) => i.n === sequence.current)?.bonus ? 'Bônus' : `Exercício ${sequence.current} de ${sequence.items.filter((i) => !i.bonus).length}`}</span> : null}</div>
          <span className="pg-time" aria-label="Tempo do exercício">{fmt(seconds)} <i>/ {fmt(total)}</i></span>
        </header>
        {sequence ? <nav className="pg-seq" aria-label="Exercícios do aquecimento">{sequence.items.map((it) => <a key={it.n} href={it.href} aria-current={it.n === sequence.current ? 'step' : undefined} aria-label={`Exercício ${it.n}: ${it.title}`} className={it.n === sequence.current ? 'on' : it.n < sequence.current ? 'past' : ''}>{it.bonus ? '★' : it.n}</a>)}</nav> : null}
        <div className="pg-progress" role="progressbar" aria-label="Progresso do exercício" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}><i style={{ width: `${progress}%` }} /></div>
        <div className="pg-cue">
          <b className="pg-syl" aria-label={count ? `Contagem ${count}` : `Sílaba ${coach.syllable}`} role="img">{count ?? coach.syllable}</b>
          <div className="pg-cue-txt"><strong>{phase === 'count' ? `Entra em ${count ?? ''}` : coach.instruction}</strong><em aria-live="polite">{cue || ' '}</em></div>
          <span className={`pg-fb ${live === 'No centro' ? 'good' : ''}`} aria-live="polite">{live}</span>
        </div>
        <div className="pg-main">
          <div className="pg-stagebox"><canvas ref={canvasRef} className="pg-canvas" role="img" aria-label={`Pauta: teclado de piano à esquerda, sílabas ${coach.syllable} na altura de cada nota e a linha da sua voz${coach.voices ? '; à direita, o volume de cada voz na altura da sua linha' : ''}`} />{voicesPanel}</div>
        </div>
        {phrases.length > 1 ? <div className="pg-ladder">
          <svg viewBox={`0 0 ${phrases.length * 16} 28`} preserveAspectRatio="none" role="img" aria-label={`Frase ${cur + 1} de ${phrases.length}, ${dir}`}>
            {phrases.map((p, i) => <circle key={i} cx={i * 16 + 8} cy={23 - ((p.root - rlo) / rspan) * 18} r={i === cur ? 5 : 3.4} fill={i === cur ? PG.gold : i < cur ? 'rgba(69,230,204,.8)' : 'rgba(255,255,255,.35)'} />)}
          </svg>
          <span>Frase <b>{cur + 1}</b> de {phrases.length}{dir ? ` · ${dir}` : ''}</span>
          <span className="pg-legend" aria-label="Cores das notas cantadas: verde no tom, rosa fora do tom"><i className="hit" aria-hidden="true" />no tom<i className="miss" aria-hidden="true" />fora</span>
        </div> : null}
        <div className="pg-transport">{transport}</div>
      </section>
    );
  }
  // Tela da Central (sem coach): inalterada. legacyCoach é sempre undefined aqui.
  const legacyCoach = undefined as StageCoach | undefined;
  return (
    <section className="ps-stage" aria-label={`Exercício ${exercise.title}`}>
      <style>{css}</style>
      <header className="ps-top"><button type="button" className="ps-icon" aria-label="Sair" onClick={() => history.back()}>←</button><div><strong>{exercise.title}</strong><span>{fmt(seconds)} / {fmt(total)}</span></div><span className="ps-bpm">{bpm} BPM</span></header>
      <div className="ps-progress"><i style={{ width: `${progress}%` }} /></div>
      {legacyCoach ? (() => { const b = clock.beat, active = phrases.find((ph) => b >= ph.startBeat - 0.05 && b < ph.endBeat), next = phrases.find((ph) => ph.startBeat > b);
        const tip = phase === 'count' ? (legacyCoach.prepare ?? 'Prepare-se') : active ? (legacyCoach.hint ?? 'Cante junto com o piano') : next && next.startBeat - b <= 2 ? 'Respire · prepare a próxima' : '';
        return <div className="ps-legacyCoach"><b className="ps-legacyCoach-syl" aria-hidden="true">{legacyCoach.syllable}</b><div className="ps-legacyCoach-txt"><strong>{legacyCoach.instruction}</strong><em aria-live="polite">{tip || '\u00a0'}</em></div><span className={`ps-legacyCoach-fb ${clock.feedback === 'No centro' ? 'good' : ''}`} aria-live="polite">{phase === 'playing' ? clock.feedback : ''}</span></div>; })() : null}
      <canvas ref={canvasRef} className="ps-canvas" role="img" aria-label="Notas-alvo e a linha da sua voz" />
      {!legacyCoach ? <div className={`ps-feedback ${clock.feedback === 'No centro' ? 'good' : ''}`} aria-live="polite">{phase === 'playing' ? clock.feedback : ''}</div> : null}
      {count ? <div className="ps-count"><b>{count}</b></div> : null}
      {bleed?.bleed && phase === 'playing' ? <div className="ps-warn">Sem fone: notas iguais ao piano e no volume dele não contam.</div> : null}
      {phase === 'setup' || phase === 'error' ? <div className="ps-sheet"><h2>Pronto para cantar?</h2><p>Use fone de ouvido se puder. Vamos medir o silêncio da sala e checar se o microfone capta o piano antes de começar.</p>{error ? <p className="ps-err">{error}</p> : null}<Tempo bpm={bpm} setBpm={setBpm} base={exercise.bpm} />{legacyCoach?.voices ? <button type="button" className="ps-ref" onClick={() => void playReference()}>♪ Ouvir a nota de referência</button> : null}<button type="button" className="ps-primary" onClick={() => void begin()}>Ligar microfone e começar</button></div> : null}
      {phase === 'checking' ? <div className="ps-sheet"><h2>Fique em silêncio</h2><p>Medindo o ambiente e ouvindo se o piano vaza para o microfone…</p></div> : null}
      {phase === 'bleed' ? <div className="ps-sheet"><h2>O microfone está captando o piano</h2><p>Sem fone, o som da guia pode parecer a sua voz. Com fone de ouvido o resultado fica fiel.</p><Tempo bpm={bpm} setBpm={setBpm} base={exercise.bpm} /><button type="button" className="ps-primary" onClick={() => void recheck()}>Coloquei o fone, testar de novo</button><button type="button" className="ps-secondary" onClick={() => countIn(0)}>Continuar sem fone</button><small>Sem fone, notas iguais às do piano e no volume dele são descartadas da pontuação.</small></div> : null}
      {phase === 'paused' ? <div className="ps-sheet"><h2>Pausado</h2><Tempo bpm={bpm} setBpm={setBpm} base={exercise.bpm} /><button type="button" className="ps-primary" onClick={resume}>Continuar daqui</button><button type="button" className="ps-secondary" onClick={restart}>Recomeçar do início</button><button type="button" className="ps-secondary" onClick={finish}>Encerrar e ver resultado</button></div> : null}
      {legacyCoach?.voices ? <div className="ps-voices" role="group" aria-label="Vozes e volumes">
        <div className="ps-voices-head"><button type="button" className="ps-ref" onClick={() => void playReference()}>♪ Nota de referência</button><button type="button" className="ps-mixreset" onClick={() => setMix(DEFAULT_MIX)}>Mixagem padrão</button></div>
        {(['upper', 'student', 'lower'] as StageVoice[]).map((v) => <label key={v} className={`ps-vrow ${v === 'student' ? 'you' : ''}`}><i style={{ background: VOICE_COLOR[v] }} aria-hidden="true" /><span>{legacyCoach.voices![v]}</span>
          <input type="range" min={0} max={100} step={5} value={Math.round(mix[v] * 100)} aria-label={`Volume: ${legacyCoach.voices![v]}`} aria-valuetext={`${Math.round(mix[v] * 100)}%`} onChange={(e) => setMix((m) => ({ ...m, [v]: Number(e.target.value) / 100 }))} /><output>{Math.round(mix[v] * 100)}%</output></label>)}
      </div> : null}
      {phase === 'playing' || phase === 'count' ? <div className="ps-controls"><button type="button" onClick={pause} disabled={phase !== 'playing'}>Ⅱ<span>Pausar</span></button><button type="button" onClick={restart}>↺<span>Recomeçar</span></button></div> : null}
    </section>
  );
}

function Tempo({ bpm, setBpm, base }: { bpm: number; setBpm: (fn: (b: number) => number) => void; base: number }) {
  const lo = Math.max(40, Math.round(base * 0.6)), hi = Math.round(base * 1.2);
  return <div className="ps-tempo" aria-label="Andamento"><button type="button" aria-label="Mais devagar" onClick={() => setBpm((b) => clamp(b - 4, lo, hi))}>−</button><span><b>{bpm}</b> BPM{bpm !== base ? ` (original ${base})` : ''}</span><button type="button" aria-label="Mais rápido" onClick={() => setBpm((b) => clamp(b + 4, lo, hi))}>+</button></div>;
}

function PlayIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>; }

// Player guiado (iscas): faixas no fluxo, nada cobre a pauta. Prefixo pg- para não herdar CSS legado.
export const guidedCss = `.pg{position:fixed;inset:0;z-index:2147482998;display:flex;flex-direction:column;color:#F8FAFC;background:radial-gradient(900px 420px at 30% 40%,rgba(245,199,107,.06),transparent 60%),#061e20;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);touch-action:manipulation;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;overflow-x:hidden;overflow-y:auto}
.pg .sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}.pg-cue-txt strong{position:relative}
.pg-top{display:flex;align-items:center;gap:12px;padding:10px 16px 6px}.pg .pg-icon{flex:none;width:44px;height:44px;display:grid;place-items:center;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:transparent;color:#F8FAFC;cursor:pointer}.pg .pg-icon svg{width:22px;height:22px}
.pg-title{flex:1;min-width:0;display:flex;flex-direction:column}.pg-title strong{font:400 20px/1.2 Georgia,'Times New Roman',serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pg-title span{font-size:12px;color:#C9C9D1;letter-spacing:.04em}
.pg-time{font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}.pg-time i{font-style:normal;color:#C9C9D1;font-weight:500}
.pg-seq{display:flex;gap:6px;padding:2px 16px 8px;justify-content:flex-start}.pg-seq a{flex:none;width:40px;height:40px;display:grid;place-items:center;border-radius:50%;font-size:13px;font-weight:800;color:#C9C9D1;border:1px solid rgba(255,255,255,.14);text-decoration:none}.pg-seq a.past{color:#45E6CC;border-color:rgba(69,230,204,.45)}.pg-seq a.on{background:#F5C76B;border-color:#F5C76B;color:#140D04}.pg-seq a:focus-visible,.pg button:focus-visible,.pg input:focus-visible{outline:2px solid #F5C76B;outline-offset:2px}
.pg-progress{height:3px;margin:0 16px;background:rgba(255,255,255,.08);border-radius:3px;overflow:hidden}.pg-progress i{display:block;height:100%;background:#F5C76B}
.pg-cue{display:flex;align-items:center;gap:14px;padding:12px 16px 10px;min-height:68px}.pg-syl{flex:none;min-width:64px;height:48px;padding:0 14px;display:grid;place-items:center;border-radius:12px;background:#F5C76B;color:#1B1307;font:900 26px/1 system-ui,sans-serif;letter-spacing:.04em;font-variant-numeric:tabular-nums}
.pg-cue-txt{flex:1;min-width:0;display:grid;gap:2px}.pg-cue-txt strong{font:400 22px/1.15 Georgia,'Times New Roman',serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pg-cue-txt em{font-style:normal;font-size:15px;color:#C9C9D1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pg-fb{flex:none;min-width:84px;text-align:right;font-weight:800;font-size:15px;color:#E4E4E7}.pg-fb.good{color:#45E6CC}
.pg-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}.has-voices .pg-main{min-height:228px}
.pg-stagebox{position:relative;min-width:0;min-height:0;border-top:1px solid rgba(255,255,255,.06);border-bottom:1px solid rgba(255,255,255,.06)}.pg-canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.pg-lanes{position:absolute;top:0;right:0;bottom:0;width:244px;padding-left:18px}.pg-lane{position:absolute;left:18px;right:12px;top:0;display:flex;align-items:center;gap:10px;height:56px;will-change:transform}
.pg-lane-body{flex:1;min-width:0;display:grid;gap:2px}.pg-vname{font-size:14px;font-weight:700;color:#F8FAFC;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-left:3px solid var(--vc);padding-left:7px;line-height:1.2}.pg-lane.you .pg-vname{border-left-width:5px}.pg-vname em{font-style:normal;color:#F5C76B}.pg-vshort{display:none}
.pg-lane-vol{display:flex;align-items:center;gap:6px}.pg-lane input{flex:1;min-width:0;height:44px;margin:-10px 0;padding:0;border:0;background:none;accent-color:var(--vc)}.pg-lane output{flex:none;width:38px;text-align:right;font-size:12px;font-variant-numeric:tabular-nums;color:#C9C9D1}
.pg .pg-mute{flex:none;width:44px;height:44px;display:grid;place-items:center;border-radius:50%;border:1px solid var(--vc);background:rgba(8,8,18,.6);color:#F8FAFC;cursor:pointer}.pg .pg-mute svg{width:20px;height:20px}.pg .pg-mute[aria-pressed=true]{background:rgba(255,128,118,.16);border-color:#FF8076;color:#FFB3AC}.pg-lane.off .pg-vname{color:#C9C9D1;text-decoration:line-through}
.pg .pg-reset{position:absolute;left:18px;right:12px;bottom:6px;min-height:44px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:rgba(8,8,18,.6);color:#E4E4E7;font-size:13px;font-weight:700;padding:6px 12px;cursor:pointer}

.pg-ladder{display:flex;align-items:center;gap:12px;padding:8px 16px 0}.pg-ladder svg{flex:1;min-width:0;max-width:480px;height:28px}.pg-ladder span{flex:none;font-size:13px;color:#C9C9D1;font-variant-numeric:tabular-nums}.pg-ladder b{color:#F8FAFC}.pg-ladder .pg-legend{margin-left:auto;display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#C9C9D1}.pg-legend i{width:10px;height:10px;border-radius:50%;display:inline-block}.pg-legend i.hit{background:#45E6CC}.pg-legend i.miss{background:rgba(255,128,118,.75);margin-left:6px}
.pg-transport{display:grid;gap:10px;padding:12px 16px calc(14px + env(safe-area-inset-bottom));min-height:84px;align-content:center}
.pg-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px 14px}.pg-note{margin:0;text-align:center;color:#C9C9D1;font-size:15px;line-height:1.45;max-width:640px;justify-self:center}.pg-note b{color:#F8FAFC}.pg-err{color:#FF9A9A}.pg-warn{margin:0;text-align:center;font-size:13px;color:#FFCF8A}
.pg .pg-btn{min-height:44px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:transparent;color:#F8FAFC;font-weight:800;font-size:15px;padding:10px 18px;cursor:pointer}
.pg .pg-play{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:52px;border:0;border-radius:999px;background:#F5C76B;color:#140D04;font-weight:900;font-size:17px;padding:12px 26px;cursor:pointer}.pg .pg-play svg{width:22px;height:22px}.pg .pg-play.round{width:64px;height:64px;padding:0}.pg .pg-play.round svg{width:28px;height:28px}.pg .pg-play:disabled{opacity:.55}
.pg-bpm{min-width:84px;text-align:center;font-size:14px;color:#C9C9D1;font-variant-numeric:tabular-nums}
.pg .ps-tempo{gap:10px}.pg .ps-tempo button{width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.18);background:transparent;color:#F8FAFC;font-size:18px;cursor:pointer}.pg .ps-tempo{display:flex;align-items:center}.pg .ps-tempo span{color:#C9C9D1;font-size:14px;min-width:92px;text-align:center;white-space:nowrap}.pg .ps-tempo b{font-size:20px;color:#F8FAFC}
@media(max-width:860px){.pg-lanes{width:176px;padding-left:14px}.pg-lane,.pg .pg-reset{left:14px;right:8px}.pg-lane{gap:6px;height:50px}.pg-vname em{display:none}.pg-lane output{display:none}.pg-vname{font-size:13px}}
@media(max-width:520px){.pg-top{padding:8px 12px 4px;gap:10px}.pg-title strong{font-size:17px;white-space:normal;line-height:1.15;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}.pg-seq{padding:2px 12px 6px;gap:5px}.pg-seq a{width:34px;height:34px}.pg-restart span{display:none}.pg-lanes{width:136px}.pg-lane{right:6px}.pg-vlong{display:none}.pg-vshort{display:inline}.pg .pg-reset{font-size:12px;padding:6px 8px}.pg-cue{padding:10px 12px 8px;gap:10px;min-height:60px}.pg-syl{min-width:54px;height:42px;font-size:22px}.pg-cue-txt strong{font-size:19px}.pg-cue-txt em{font-size:14px;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.25}.pg-fb{min-width:64px;font-size:13px}.pg-transport{padding:10px 12px calc(12px + env(safe-area-inset-bottom))}.pg-note{font-size:14px}.pg-vname{font-size:14px}.pg-ladder{padding:6px 12px 0}}
@media(max-width:520px){.pg-ladder svg{max-width:38%}.pg-ladder{gap:8px}}@media(max-width:360px){.pg-seq a{width:30px;height:30px}.pg-seq{gap:3px}.pg-cue-txt strong{white-space:normal;font-size:17px;line-height:1.15}.pg-cue-txt em{-webkit-line-clamp:3}.pg-fb{min-width:0}.pg-ladder>span:first-of-type{display:none}}@media(max-height:720px){.has-voices .pg-ladder{display:none}}@media(max-height:620px){.has-voices .pg-seq{display:none}.has-voices .pg-main{min-height:200px}}@media(max-height:560px){.pg-reset{display:none}}
@media(max-height:560px) and (orientation:landscape){.pg-seq,.pg-ladder{display:none}.pg-cue{min-height:52px;padding:6px 16px}.pg-transport{padding:8px 16px calc(8px + env(safe-area-inset-bottom));min-height:0}}
@media(prefers-reduced-motion:reduce){.pg *{transition:none!important;animation:none!important}}`;

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + rr, y); g.arcTo(x + w, y, x + w, y + h, rr); g.arcTo(x + w, y + h, x, y + h, rr); g.arcTo(x, y + h, x, y, rr); g.arcTo(x, y, x + w, y, rr); g.closePath();
}

const css = `.ps-stage{position:fixed;inset:0;z-index:2147482998;display:flex;flex-direction:column;color:#fff;background:radial-gradient(circle at 60% 30%,rgba(245,199,107,.1),transparent 36%),linear-gradient(180deg,#101317,#040506);padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);touch-action:manipulation;user-select:none}
.ps-top{display:flex;align-items:center;gap:12px;padding:12px 16px 8px}.ps-top div{flex:1;min-width:0;display:flex;flex-direction:column}.ps-top strong{font-family:Georgia,serif;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ps-top span{color:rgba(255,255,255,.6);font-size:12px;font-variant-numeric:tabular-nums}.ps-bpm{border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:5px 10px}
.ps-icon{width:40px;height:40px;border-radius:50%;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#fff;font-size:18px}
.ps-progress{height:3px;margin:0 16px;background:rgba(255,255,255,.08);border-radius:3px;overflow:hidden}.ps-progress i{display:block;height:100%;background:linear-gradient(90deg,#45e6cc,#f5c76b)}
.ps-canvas{flex:1;width:100%;min-height:0;display:block}
.ps-feedback{position:absolute;left:0;right:0;top:calc(84px + env(safe-area-inset-top));text-align:center;font-weight:900;letter-spacing:.02em;color:rgba(255,255,255,.82);font-size:16px;pointer-events:none}.ps-feedback.good{color:#45e6cc}
.ps-warn{position:absolute;left:16px;right:16px;bottom:calc(88px + env(safe-area-inset-bottom));text-align:center;font-size:12px;color:#ffcf8a}
.ps-coach{display:flex;align-items:center;gap:14px;margin:4px max(16px,env(safe-area-inset-right)) 0 max(16px,env(safe-area-inset-left));padding:10px 14px;border-radius:16px;background:#17130c;border:1px solid rgba(245,199,107,.28)}.ps-coach-txt{flex:1;min-width:0;display:grid;gap:2px}.ps-coach-txt strong{font-size:16px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ps-coach-txt em{font-style:normal;font-size:14px;color:#d4d4d8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ps-coach-fb{font-weight:900;font-size:14px;color:#d4d4d8;min-width:72px;text-align:right}.ps-coach-fb.good{color:#45e6cc}.ps-voices{display:grid;gap:6px;margin:0 max(16px,env(safe-area-inset-right)) 0 max(16px,env(safe-area-inset-left));padding:10px 14px;border-radius:16px;background:#0f1013;border:1px solid rgba(255,255,255,.08)}.ps-voices-head{display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap}.ps-vrow{display:grid;grid-template-columns:10px minmax(0,1fr) minmax(90px,2fr) 44px;align-items:center;gap:10px;min-height:36px;font-size:14px;font-weight:700;color:#d4d4d8}.ps-vrow i{width:10px;height:10px;border-radius:50%}.ps-vrow.you{color:#f5c76b}.ps-vrow.you span::after{content:' · você';font-weight:600;color:#d4d4d8}.ps-vrow input{width:100%;accent-color:#f5c76b;min-height:28px}.ps-vrow output{font-variant-numeric:tabular-nums;text-align:right;color:#d4d4d8}.ps-ref,.ps-mixreset{min-height:40px;border-radius:999px;border:1px solid rgba(245,199,107,.45);background:rgba(245,199,107,.1);color:#f5c76b;font-weight:900;padding:8px 14px;cursor:pointer}.ps-mixreset{border-color:rgba(255,255,255,.2);background:transparent;color:#e4e4e7}.ps-coach-k{font:900 10px system-ui;letter-spacing:.22em;text-transform:uppercase;color:#f5c76b}.ps-coach strong{font:600 clamp(17px,3.4vw,24px) Georgia,serif}.ps-coach-syl{font:900 clamp(18px,4vw,28px) system-ui;color:#1b1307;background:#f5c76b;border-radius:12px;padding:2px 12px;letter-spacing:.06em}.ps-coach em{flex-basis:100%;text-align:center;font:600 13px system-ui;font-style:normal;color:rgba(255,255,255,.78)}@media(prefers-reduced-motion:reduce){}
.ps-count{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}.ps-count b{font-family:Georgia,serif;font-size:120px;color:#f5c76b;text-shadow:0 0 40px rgba(245,199,107,.4)}
.ps-controls{display:flex;justify-content:center;gap:14px;padding:10px 16px 16px}.ps-controls button{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:92px;border:1px solid rgba(255,255,255,.14);border-radius:18px;background:rgba(255,255,255,.06);color:#fff;font-size:20px;padding:10px 14px}.ps-controls button span{font-size:11px;font-weight:800;color:rgba(255,255,255,.7)}.ps-controls button:disabled{opacity:.4}
.ps-sheet{position:absolute;left:0;right:0;bottom:0;display:grid;gap:10px;padding:22px 18px calc(24px + env(safe-area-inset-bottom));background:linear-gradient(180deg,rgba(8,9,11,.6),rgba(8,9,11,.97) 30%);border-top:1px solid rgba(245,199,107,.2);border-radius:26px 26px 0 0;max-width:640px;margin:0 auto}.ps-sheet h2{margin:0;font-family:Georgia,serif;font-size:26px}.ps-sheet p{margin:0;color:rgba(255,255,255,.72);line-height:1.5}.ps-sheet small{color:rgba(255,255,255,.55);line-height:1.4}
.ps-primary,.ps-secondary{border-radius:999px;padding:15px 18px;font-weight:950;font-size:16px;cursor:pointer}.ps-primary{border:0;background:#f5c76b;color:#140d04}.ps-secondary{border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.04);color:#fff}.ps-err{color:#ff9a9a!important}
.ps-tempo{display:flex;align-items:center;justify-content:center;gap:16px}.ps-tempo button{width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.05);color:#fff;font-size:22px}.ps-tempo span{color:rgba(255,255,255,.75);font-size:14px}.ps-tempo b{font-size:22px;color:#fff}`;
