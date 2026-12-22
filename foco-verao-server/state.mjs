const MAX_PATCH = 24_000;
const MAX_STATE = 180_000;
const DATE = /^\d{2}\/\d{2}\/\d{4}$/;

function allowedKey(key, personal) {
  if (/^fv-(voice|keyboard|guitar)-time:/.test(key)) return DATE.test(key.split(':')[1]);
  if (['fv-voice-v1', 'fv-notices-v1'].includes(key)) return true;
  if (key.startsWith('fv-keyboard-studied:') || key.startsWith('fv-voice-studied:')) return personal && DATE.test(key.split(':')[1]);
  return personal && ['fv-voice-songs-v1', 'fvnotes', 'fv-keyboard-v1', 'fv-guitar-songs', 'fv-guitar-notes'].includes(key);
}

function validateValue(key, raw) {
  if (typeof raw !== 'string' || raw.length > MAX_PATCH) return false;
  const value = JSON.parse(raw);
  if (/^fv-(voice|keyboard|guitar)-time:/.test(key)) {
    return Number.isFinite(value) && value >= 0 && value <= 86_400_000;
  }
  if (key === 'fv-voice-v1') {
    return !!value && DATE.test(value.date) && Number.isFinite(value.ms) &&
      value.ms >= 0 && value.ms <= 86_400_000;
  }
  if (/^fv-(voice|keyboard)-studied:/.test(key)) return Array.isArray(value) && value.length <= 24 && value.every(title => typeof title === 'string' && title.length <= 200);
  if (key === 'fv-keyboard-v1') {
    return value && typeof value === 'object' && Array.isArray(value.songs) && value.songs.length <= 40 &&
      value.songs.every(song => typeof song === 'string' && song.length <= 150) &&
      Number.isInteger(value.page) && value.page >= 1 && value.page <= 76;
  }
  if (key === 'fv-voice-songs-v1') {
    return Array.isArray(value) && value.length <= 50 && value.every(song =>
      typeof song?.title === 'string' && song.title.trim().length > 0 &&
      song.title.length <= 200 && typeof song.url === 'string' &&
      (!song.url || /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(song.url)));
  }
  return Array.isArray(value) && value.length <= 50;
}

export function groupScope(group) {
  return 'grupo-' + group.map(person => person.id).sort().join('-');
}

export function createTrainingState({ response, json, seal, unseal, enc, dec }) {
  const objectKey = (account, scope) => 'training/v1/' + account + '/' + scope;

  async function read(env, account, scope) {
    const key = objectKey(account, scope);
    const object = await env.MEDIA.get(key);
    if (!object) return { entries: {}, etag: null };
    const entries = JSON.parse(dec.decode(await unseal(await object.arrayBuffer(), env, key)));
    return { entries, etag: object.httpEtag };
  }

  async function load(env, account, group, person, dashboard, profile = false) {
    const scopes = dashboard ? [groupScope(group), ...group.map(member => member.id)]
      : [group.some(member => member.id === person) ? person : groupScope(group)];
    const state = {};
    await Promise.all(scopes.map(async scope => {
      const { entries } = await read(env, account, scope);
      for (const [key, entry] of Object.entries(entries)) {
        if (dashboard && !/^fv-(voice|keyboard|guitar)-time:/.test(key) && !(profile && (key.startsWith('fv-voice-day:') || /-studied:/.test(key) || key === 'fv-voice-v1'))) continue;
        state['fv-profile:' + scope + ':' + key] = entry;
      }
    }));
    return state;
  }

  async function save(req, env, account, group) {
    if (!req.headers.get('Content-Type')?.startsWith('application/json')) return response(null, 415);
    let patch, scope;
    try {
      const reader = req.body?.getReader();
      if (!reader) return response(null, 400);
      let source = '', size = 0;
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_PATCH) {
          await reader.cancel();
          return response(null, 413);
        }
        source += decoder.decode(value, { stream: true });
      }
      const payload = JSON.parse(source + decoder.decode());
      scope = payload.scope;
      patch = payload.entries;
      const personal = group.some(member => member.id === scope);
      if ((!personal && scope !== groupScope(group)) || !patch || Object.keys(patch).length > 5 ||
          Object.entries(patch).some(([key, entry]) => !allowedKey(key, personal) ||
            !Number.isSafeInteger(entry?.revision) || entry.revision < 0 || !validateValue(key, entry.value))) {
        return response(null, 400);
      }
    } catch {
      return response(null, 400);
    }

    const key = objectKey(account, scope);
    for (let attempt = 0; attempt < 4; attempt++) {
      const { entries, etag } = await read(env, account, scope);
      const updated = {};
      for (const [name, entry] of Object.entries(patch)) {
        const current = entries[name];
        if (current && current.value === entry.value) {
          updated[name] = current;
          continue;
        }
        if ((current?.revision || 0) !== entry.revision) {
          return json({ conflict: name }, 409);
        }
        updated[name] = { revision: entry.revision + 1, value: entry.value };
      }
      const next = { ...entries, ...updated };
      if (updated['fv-voice-v1']) {
        const current = JSON.parse(updated['fv-voice-v1'].value);
        const dailyKey = 'fv-voice-day:' + current.date;
        const previous = next[dailyKey] ? JSON.parse(next[dailyKey].value) : {};
        const combined = { ms: Math.max(Number(previous.ms) || 0, current.ms) };
        for (const field of ['bodySteps', 'breath', 'vocal']) {
          combined[field] = [...new Set([
            ...(Array.isArray(previous[field]) ? previous[field] : []),
            ...(Array.isArray(current[field]) ? current[field].slice(0, 30) : []),
          ])].slice(0, 30);
        }
        next[dailyKey] = { value: JSON.stringify(combined) };
      }
      const bytes = enc.encode(JSON.stringify(next));
      if (bytes.length > MAX_STATE) return response(null, 413);
      const onlyIf = new Headers(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' });
      if (await env.MEDIA.put(key, await seal(bytes, env, key), { onlyIf })) {
        return json({ updated });
      }
    }
    return response(null, 503);
  }

  return { load, save };
}
