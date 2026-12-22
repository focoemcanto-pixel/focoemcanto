import test from 'node:test';
import assert from 'node:assert/strict';
import { profileSummary } from './profile.mjs';

const scope = 'fv-profile:grupo-dani-nakane:';
const packed = value => ({ value: JSON.stringify(value) });
const plan = { minutes: 25, days: 4, modules: ['body', 'breath', 'vocals', 'songs'] };

test('soma os dias e exercícios da dupla sem duplicar o resumo do dia', () => {
  const current = { date: '22/12/2026', ms: 60_000, bodySteps: [0, 1], breath: [0], vocal: [] };
  const state = {
    [scope + 'fv-voice-time:21/12/2026']: packed(120_000),
    [scope + 'fv-voice-time:22/12/2026']: packed(60_000),
    [scope + 'fv-voice-day:22/12/2026']: packed(current),
    [scope + 'fv-voice-v1']: packed(current),
    'fv-profile:dani:fv-voice-time:22/12/2026': packed(180_000),
    'fv-profile:nakane:fv-voice-time:22/12/2026': packed(90_000),
  };
  const result = profileSummary(state, [], plan, [], Date.parse('2026-12-22T17:00:00Z'));
  assert.equal(result.totalMs, 450_000);
  assert.equal(result.todayMs, 330_000);
  assert.equal(result.practiceDays, 2);
  assert.equal(result.weekDays, 2);
  assert.equal(result.exerciseCount, 3);
});

test('inclui entregas antigas e feedback no histórico com vínculo à gravação', () => {
  const records = [
    { id: 'um', person: 'dani', at: '2026-12-20T20:00:00Z', feedback: '', kind: 'video', song: 'Canção' },
    { id: 'dois', person: 'nakane', at: '2026-12-21T21:40:00Z', feedback: 'Suavize o início.',
      feedbackAt: '2026-12-22T13:40:00Z', kind: 'audio', song: 'Trecho' },
  ];
  const group = [{ id: 'dani', name: 'Dani' }, { id: 'nakane', name: 'Nakane' }];
  const result = profileSummary({}, records, plan, group, Date.parse('2026-12-22T17:00:00Z'));
  assert.equal(result.recordingCount, 2);
  assert.deepEqual(result.activity.map(item => [item.type, item.id, item.person]), [
    ['feedback', 'dois', 'Nakane'], ['delivery', 'dois', 'Nakane'], ['delivery', 'um', 'Dani'],
  ]);
});
