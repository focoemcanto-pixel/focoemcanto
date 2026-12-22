const DAY = /^\d{2}\/\d{2}\/\d{4}$/;
const stamp = date => date.split('/').reverse().join('-');
const localDate = date => new Date(date).toLocaleDateString('pt-BR', { timeZone: 'America/Bahia' });

export function profileSummary(state, records, plan, group, now = Date.now()) {
  const scopes = new Map();
  for (const [key, entry] of Object.entries(state)) {
    const [, scope, name] = /^fv-profile:([^:]+):(.+)$/.exec(key) || [];
    if (!scope) continue;
    const days = scopes.get(scope) || new Map();
    let value;
    try { value = JSON.parse(entry.value); } catch { continue; }
    const date = name === 'fv-voice-v1' ? value?.date : name.slice(name.indexOf(':') + 1);
    if (!DAY.test(date || '')) continue;
    const previous = days.get(date) || { ms: 0, keyboard: 0, guitar: 0, body: 0, breath: 0, vocals: 0, songs: [] };
    if (name.startsWith('fv-keyboard-time:')) previous.keyboard = Number(value) || 0;
    if (name.startsWith('fv-guitar-time:')) previous.guitar = Number(value) || 0;
    if (name.startsWith('fv-voice-time:')) previous.ms = Math.max(previous.ms, Number(value) || 0);
    if (/-studied:/.test(name) && Array.isArray(value)) previous.songs = [...new Set([...previous.songs, ...value])];
    if (name.startsWith('fv-voice-day:') || name === 'fv-voice-v1') {
      previous.ms = Math.max(previous.ms, Number(value?.ms) || 0);
      previous.body = Math.max(previous.body, Array.isArray(value?.bodySteps) ? value.bodySteps.length : 0);
      previous.breath = Math.max(previous.breath, Array.isArray(value?.breath) ? value.breath.length : 0);
      previous.vocals = Math.max(previous.vocals, Array.isArray(value?.vocal) ? value.vocal.length : 0);
    }
    days.set(date, previous);
    scopes.set(scope, days);
  }
  const days = new Map();
  for (const scope of scopes.values()) {
    for (const [date, summary] of scope) {
      const day = days.get(date) || { date, ms: 0, keyboard: 0, guitar: 0, body: 0, breath: 0, vocals: 0, songs: [] };
      for (const key of ['ms', 'keyboard', 'guitar', 'body', 'breath', 'vocals']) day[key] += summary[key];
      day.ms += summary.keyboard + summary.guitar;
      day.songs = [...new Set([...day.songs, ...summary.songs])];
      days.set(date, day);
    }
  }
  const practiced = [...days.values()].filter(day => day.ms || day.body || day.breath || day.vocals || day.songs.length);
  const weekDays = new Set();
  const today = localDate(now);
  const weekday = new Date(stamp(today) + 'T12:00:00-03:00').getUTCDay();
  for (let offset = 0; offset < (weekday + 6) % 7 + 1; offset++) {
    weekDays.add(localDate(now - offset * 86_400_000));
  }
  const activity = practiced.map(day => ({ ...day, at: stamp(day.date) + 'T03:00:00Z', type: 'practice' }));
  for (const record of records) {
    const person = group.find(member => member.id === record.person)?.name || '';
    const delivery = { id: record.id, song: record.song, person, kind: record.kind };
    activity.push({ ...delivery, at: record.at, type: record.kind === 'question' ? 'question' : 'delivery' });
    if (record.feedback) activity.push({ ...delivery, at: record.feedbackAt || record.at, undated: !record.feedbackAt, type: 'feedback' });
  }
  return {
    totalMs: practiced.reduce((sum, day) => sum + day.ms, 0),
    practiceDays: practiced.length,
    exerciseCount: practiced.reduce((sum, day) => sum + day.body + day.breath + day.vocals, 0),
    songCount: new Set(practiced.flatMap(day => day.songs)).size,
    recordingCount: records.filter(record => record.kind !== 'question').length,
    todayMs: days.get(today)?.ms || 0,
    weekDays: practiced.filter(day => weekDays.has(day.date)).length,
    plan,
    activity: activity.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40),
  };
}

export function createInbox({ enc, dec, seal, unseal }) {
  const keyFor = account => 'inbox/v1/' + account;
  async function read(env, account) {
    const key = keyFor(account);
    const object = await env.MEDIA.get(key);
    const seen = object ? JSON.parse(dec.decode(await unseal(await object.arrayBuffer(), env, key))) : [];
    return { seen, etag: object?.httpEtag };
  }
  async function get(env, account, records, group, marker) {
    const seen = new Set((marker || await read(env, account)).seen);
    const items = records.flatMap(record => {
      const common = { recording: record.id, song: record.song, person: group.find(member => member.id === record.person)?.name };
      const make = (key, title, at) => ({ ...common, key, title, at, read: seen.has(key) });
      const notices = [make(record.id + ':received', record.kind === 'question' ? 'Dúvida recebida' : 'Gravação recebida', record.at)];
      if (record.feedback) {
        notices.push({
          ...make(record.id + ':' + (record.feedbackRevision || 'feedback'), 'Feedback do professor', record.feedbackAt || record.at),
          undated: !record.feedbackAt,
        });
      }
      return notices;
    }).sort((a, b) => b.at.localeCompare(a.at));
    return { items, unread: items.filter(item => !item.read).length };
  }
  async function mark(env, account, keys) {
    const key = keyFor(account);
    for (let attempt = 0; attempt < 4; attempt++) {
      const { seen, etag } = await read(env, account);
      const next = [...new Set([...seen, ...keys])].slice(-480);
      const onlyIf = new Headers(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' });
      if (await env.MEDIA.put(key, await seal(enc.encode(JSON.stringify(next)), env, key), { onlyIf })) return true;
    }
    return false;
  }
  return { get, mark, read };
}
