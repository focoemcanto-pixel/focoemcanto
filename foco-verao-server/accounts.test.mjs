import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac, randomBytes } from 'node:crypto';
import { createAccounts, hasPassword } from './accounts.mjs';

function fixture() {
  const entries = new Map();
  const secret = randomBytes(32);
  const enc = new TextEncoder(), dec = new TextDecoder();
  const sign = async value => createHmac('sha256', secret).update(value).digest('hex');
  const people = createAccounts({
    enc, dec, seal: async bytes => bytes, unseal: async data => data,
    hex: bytes => Buffer.from(bytes).toString('hex'), fromHex: value => Buffer.from(value, 'hex'),
    sign, same: async (a, b) => a === b,
  });
  function store(key, value) {
    const httpEtag = '"' + randomBytes(8).toString('hex') + '"';
    const bytes = value instanceof Uint8Array ? value : enc.encode(JSON.stringify(value));
    entries.set(key, { httpEtag, arrayBuffer: async () => bytes.slice().buffer });
    return entries.get(key);
  }
  const env = { MEDIA: {
    get: async key => entries.get(key),
    put: async (key, value, options) => {
      const prev = entries.get(key);
      if ((options.onlyIf.has('If-None-Match') && prev) ||
          (options.onlyIf.has('If-Match') && options.onlyIf.get('If-Match') !== prev?.httpEtag)) return null;
      return store(key, value);
    },
    list: async () => ({ objects: [...entries.keys()].map(key => ({ key })) }),
  } };
  const profile = { user: 'gezer', id: 'novo-gezer', generation: 'initial',
    group: [{ id: 'gezer', name: 'Gezer', steps: ['Grave sua composição.'] }] };
  store('accounts/v2/gezer', profile);
  const legacy = [{ user: 'daninakane', id: 'dani-nakane', password: 'previous-shared',
    group: [{ id: 'dani', name: 'Dani' }, { id: 'nakane', name: 'Nakane' }] }];
  return { people, env, legacy, store };
}

test('corrige login e nome sem trocar a conta ou os escopos de prática', async () => {
  const { people, env, legacy } = fixture();
  assert.equal(await people.byUser(env, legacy, 'gezer'), null);
  const row = await people.byUser(env, legacy, 'jeser');
  assert.equal(row.id, 'novo-gezer');
  assert.deepEqual(row.group, [{ id: 'gezer', name: 'Jeser', steps: ['Grave sua composição.'] }]);
  assert.deepEqual(await people.byId(env, legacy, 'novo-gezer'), row);
  assert.deepEqual(await people.index(env, legacy), ['daninakane', 'jeser']);
});

test('autoriza somente o login vinculado ao convite e consome o link uma única vez', async () => {
  const { people, env, legacy } = fixture();
  const invite = await people.reissue(env, legacy, 'jeser');
  assert.match(invite.token, /^[a-f0-9]{64}$/);
  assert.equal(await people.invitation(env, legacy, 'gezer', invite.token, 'activation'), null);
  assert.equal(await people.invitation(env, legacy, 'daninakane', invite.token, 'activation'), null);
  assert.equal(await people.invitation(env, legacy, 'jeser', invite.token, 'recovery'), null);
  assert.ok(await people.invitation(env, legacy, 'jeser', invite.token, 'activation'));
  const attempts = await Promise.all([
    people.redeem(env, legacy, 'jeser', invite.token, 'activation', 'secret-j1'),
    people.redeem(env, legacy, 'jeser', invite.token, 'activation', 'secret-j2'),
  ]);
  assert.equal(attempts.filter(Boolean).length, 1);
  assert.equal(await people.invitation(env, legacy, 'jeser', invite.token, 'activation'), null);
  const recovery = await people.reissue(env, legacy, 'jeser');
  assert.equal(recovery.type, 'recovery');
  const reset = await people.redeem(env, legacy, 'jeser', recovery.token, 'recovery', 'secret-j3');
  assert.notEqual(reset.generation, attempts.find(Boolean).generation);
});

test('mantém Dani e Nakane juntos e disponibiliza sua primeira senha própria', async () => {
  const { people, env, legacy } = fixture();
  const old = await people.byUser(env, legacy, 'daninakane');
  assert.equal(hasPassword(old), false);
  assert.equal(await people.authenticate(env, old, 'previous-shared'), false);
  const result = await people.reissue(env, legacy, 'daninakane');
  assert.equal(result.type, 'activation');
  const updated = await people.redeem(env, legacy, 'daninakane', result.token, 'activation', 'secret-dn');
  assert.equal(updated.id, 'dani-nakane');
  assert.deepEqual(updated.group, legacy[0].group);
  assert.ok(await people.authenticate(env, updated, 'secret-dn'));
});
