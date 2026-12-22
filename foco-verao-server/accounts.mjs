export const MODULES = {
  body: 'Aquecimento corporal',
  breath: 'Respiração',
  vocals: 'Vocalizes',
  songs: 'Treino musical e gravações',
  keyboard: 'Teclado ou piano',
  guitar: 'Violão original da Valentina',
};

export const defaultPlan = () => ({ modules: ['body', 'breath', 'vocals', 'songs'], minutes: 30, days: 5 });
export const validUser = name => /^[a-z0-9][a-z0-9-]{2,23}$/.test(name) && name !== 'professor';

const PREFIX = 'accounts/v2/';
const LIMIT = 250;

export function createAccounts({ enc, dec, seal, unseal, hex, fromHex, sign, same }) {
  const keyFor = user => PREFIX + user;

  async function getStored(env, user) {
    if (!validUser(user)) return null;
    const key = keyFor(user);
    const object = await env.MEDIA.get(key);
    if (!object) return null;
    return {
      row: JSON.parse(dec.decode(await unseal(await object.arrayBuffer(), env, key))),
      etag: object.httpEtag,
    };
  }

  async function write(env, row, etag) {
    const key = keyFor(row.user);
    return env.MEDIA.put(key, await seal(enc.encode(JSON.stringify(row)), env, key), {
      onlyIf: new Headers(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }),
    });
  }

  function merge(legacy, stored) {
    if (!legacy) return stored?.row ?? null;
    return { plan: defaultPlan(), generation: 'legacy', ...legacy, ...stored?.row };
  }

  async function byUser(env, legacyRows, user) {
    if (!validUser(user)) return null;
    const legacy = legacyRows.find(row => row.user === user);
    const stored = await getStored(env, user);
    return merge(legacy, stored);
  }

  async function byId(env, legacyRows, id) {
    const legacy = legacyRows.find(row => row.id === id);
    const user = legacy?.user || (id?.startsWith('novo-') ? id.slice(5) : '');
    const row = user && await byUser(env, legacyRows, user);
    return row?.id === id ? row : null;
  }

  async function index(env, legacyRows) {
    const objects = [];
    let cursor;
    do {
      const page = await env.MEDIA.list({ prefix: PREFIX, limit: 100, cursor });
      objects.push(...page.objects);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor && objects.length < LIMIT);
    const known = new Set(objects.map(object => object.key.slice(PREFIX.length)));
    return [
      ...legacyRows.map(row => row.user),
      ...[...known].filter(user => !legacyRows.some(row => row.user === user)),
    ];
  }

  async function hashPassword(password, salt) {
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const hash = await crypto.subtle.deriveBits({
      name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: 100_000,
    }, key, 256);
    return hex(hash);
  }

  async function authenticate(env, row, password) {
    if (!row || !password || password.length > 128) return false;
    if (!row.credential) return !!row.password && await same(password, row.password, env);
    const { salt, hash } = row.credential;
    return same(await hashPassword(password, salt), hash, env);
  }

  async function issue(env, row, type, etag) {
    const code = hex(crypto.getRandomValues(new Uint8Array(8))).toUpperCase();
    const expires = Date.now() + (type === 'activation' ? 24 * 60 : 30) * 60_000;
    const challenge = { type, expires, digest: await sign(type + ':' + row.user + ':' + code, env) };
    const { password, ...safe } = row;
    if (!await write(env, { ...safe, challenge }, etag)) return null;
    return { code: code.match(/.{4}/g).join('-'), expires, type };
  }

  async function enroll(env, legacyRows, row) {
    if ((await index(env, legacyRows)).length >= LIMIT || legacyRows.some(item => item.user === row.user)) {
      return null;
    }
    return issue(env, { ...row, id: 'novo-' + row.user, generation: 'initial' }, 'activation', null);
  }

  async function update(env, legacyRows, user, profile) {
    const stored = await getStored(env, user);
    const current = merge(legacyRows.find(row => row.user === user), stored);
    if (!current) return false;
    const { password, ...safe } = current;
    return !!await write(env, { ...safe, ...profile }, stored?.etag);
  }

  async function reissue(env, legacyRows, user) {
    const stored = await getStored(env, user);
    const row = merge(legacyRows.find(item => item.user === user), stored);
    if (!row) return null;
    return issue(env, row, row.password || row.credential ? 'recovery' : 'activation', stored?.etag);
  }

  async function redeem(env, user, rawCode, password) {
    const code = rawCode.trim().toUpperCase().replace(/[ -]/g, '');
    if (!validUser(user) || !/^[0-9A-F]{16}$/.test(code) || password.length < 8 || password.length > 128) {
      return null;
    }
    const stored = await getStored(env, user);
    const challenge = stored?.row.challenge;
    if (!challenge || challenge.expires < Date.now() ||
        !await same(await sign(challenge.type + ':' + user + ':' + code, env), challenge.digest, env)) {
      return null;
    }
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const credential = { salt, hash: await hashPassword(password, salt) };
    const row = { ...stored.row, credential, generation: hex(crypto.getRandomValues(new Uint8Array(12))) };
    delete row.challenge;
    if (!await write(env, row, stored.etag)) return null;
    return row;
  }

  return { byUser, byId, index, authenticate, enroll, update, reissue, redeem };
}
