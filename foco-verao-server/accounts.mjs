export const MODULES = {
  body: 'Aquecimento corporal',
  breath: 'Respiração',
  vocals: 'Vocalizes',
  songs: 'Treino musical e gravações',
  keyboard: 'Teclado ou piano',
  guitar: 'Violão original da Valentina',
};

export const defaultPlan = () => ({ modules: ['body', 'breath', 'vocals', 'songs'], minutes: 30, days: 5 });
export const validUser = name => typeof name === 'string' && /^[a-z0-9][a-z0-9-]{2,23}$/.test(name) && name !== 'professor';

const PREFIX = 'accounts/v2/';
const LIMIT = 250;
// Account IDs and recording scopes remain stable when public logins change.
const PUBLIC_LOGIN = new Map([
  ['leticia-riseup', 'leticiavasconcelos'],
  ['leticia-transicoes', 'leticiafreitas'],
  ['gezer', 'jeser'],
]);
const STORED_LOGIN = new Map([...PUBLIC_LOGIN].map(([old, current]) => [current, old]));
const publicLogin = user => PUBLIC_LOGIN.get(user) || user;
export const hasPassword = row => Boolean(row?.credential || (row?.password && !row.setupRequired));

export function createAccounts({ enc, dec, seal, unseal, hex, fromHex, sign, same }) {
  const keyFor = user => PREFIX + (STORED_LOGIN.get(user) || user);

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
    const row = legacy ? { plan: defaultPlan(), generation: 'legacy', ...legacy, ...stored?.row } : stored?.row;
    if (!row) return null;
    const user = publicLogin(row.user);
    const group = user === 'jeser' ? row.group.map(person =>
      person.id === 'gezer' ? { ...person, name: 'Jeser' } : person) : row.group;
    const setupRequired = row.id === 'dani-nakane' && !row.credential;
    return { ...row, user, group, setupRequired, generation: setupRequired ? 'initial' : row.generation };
  }

  async function byUser(env, legacyRows, user) {
    if (!validUser(user) || PUBLIC_LOGIN.has(user)) return null;
    const legacy = legacyRows.find(row => row.user === user);
    const stored = await getStored(env, user);
    return merge(legacy, stored);
  }

  async function byId(env, legacyRows, id) {
    const legacy = legacyRows.find(row => row.id === id);
    const user = legacy?.user || (id?.startsWith('novo-') ? id.slice(5) : '');
    const row = user && await byUser(env, legacyRows, publicLogin(user));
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
    return [...new Set([...legacyRows.map(row => row.user), ...known].map(publicLogin))];
  }

  async function hashPassword(password, salt) {
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const hash = await crypto.subtle.deriveBits({
      name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: 100_000,
    }, key, 256);
    return hex(hash);
  }

  async function authenticate(env, row, password) {
    if (!hasPassword(row) || !password || password.length > 128) return false;
    if (!row.credential) return !!row.password && await same(password, row.password, env);
    const { salt, hash } = row.credential;
    return same(await hashPassword(password, salt), hash, env);
  }

  async function issue(env, row, type, etag) {
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    const expires = Date.now() + (type === 'activation' ? 7 * 24 * 60 : 30) * 60_000;
    const challenge = { scheme: 'link-v1', type, expires, digest: await sign(type + ':' + row.user + ':' + token, env) };
    const { password, ...safe } = row;
    if (!await write(env, { ...safe, challenge }, etag)) return null;
    return { token, expires, type };
  }

  async function enroll(env, legacyRows, row) {
    if (PUBLIC_LOGIN.has(row.user) || (await index(env, legacyRows)).length >= LIMIT || legacyRows.some(item => item.user === row.user)) {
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
    return issue(env, row, hasPassword(row) ? 'recovery' : 'activation', stored?.etag);
  }

  async function invitation(env, legacyRows, user, token, type) {
    if (!validUser(user) || PUBLIC_LOGIN.has(user) || typeof token !== 'string' ||
        !/^[a-f0-9]{64}$/.test(token) || !['activation', 'recovery'].includes(type)) return null;
    const stored = await getStored(env, user);
    const row = merge(legacyRows.find(item => item.user === user), stored);
    const challenge = row?.challenge;
    if (!challenge || challenge.scheme !== 'link-v1' || challenge.type !== type ||
        hasPassword(row) !== (type === 'recovery') || challenge.expires <= Date.now() ||
        !await same(await sign(type + ':' + user + ':' + token, env), challenge.digest, env)) return null;
    return { row, etag: stored.etag };
  }

  async function redeem(env, legacyRows, user, token, type, password) {
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) return null;
    const pending = await invitation(env, legacyRows, user, token, type);
    if (!pending) return null;
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const credential = { salt, hash: await hashPassword(password, salt) };
    const { challenge, password: legacyPassword, setupRequired, ...profile } = pending.row;
    const row = { ...profile, credential, generation: hex(crypto.getRandomValues(new Uint8Array(12))) };
    if (!await write(env, row, pending.etag)) return null;
    return row;
  }

  return { byUser, byId, index, authenticate, enroll, update, reissue, invitation, redeem };
}
