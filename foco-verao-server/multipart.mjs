const PART_SIZE = 8 * 1024 * 1024;
const MAX_SIZE = 160 * 1024 * 1024;
const ACCOUNT_BYTES = 1600 * 1024 * 1024;
const OVERHEAD = 28;

export function createMultipart({ response, json, enc, dec, seal, unseal, validId, readMeta, writeMeta, allMeta, recordingPrefix, types }) {
  const pendingKey = (account, id) => 'pending/v1/' + account + '/' + id;
  const fileKey = (account, id) => recordingPrefix(account) + id + '.bin';

  async function readPending(env, account, id) {
    if (!validId(id)) return null;
    const key = pendingKey(account, id);
    const obj = await env.MEDIA.get(key);
    return obj && JSON.parse(dec.decode(await unseal(await obj.arrayBuffer(), env, key)));
  }

  async function start(req, env, account, group) {
    const { person, fileName, type, size, title, note } = await req.json();
    if (!group.some(member => member.id === person) || !Number.isSafeInteger(size) ||
        size <= PART_SIZE || size > MAX_SIZE || typeof title !== 'string' || !title.trim()) {
      return json({ error: 'Escolha um vídeo de até 160 MB.' }, 400);
    }
    const extension = String(fileName || '').split('.').pop()?.toLowerCase();
    const requested = String(type || '').toLowerCase().split(';')[0];
    const mime = Object.hasOwn(types.video, requested) ? requested :
      Object.keys(types.video).find(key => types.video[key] === extension);
    if (!mime) return json({ error: 'Formato de vídeo não aceito.' }, 415);
    const existing = await allMeta(env, account);
    if (existing.length >= 80 || existing.reduce((sum, item) => sum + item.size, size) > ACCOUNT_BYTES) {
      return json({ error: 'Limite de entregas atingido. Fale com o professor.' }, 429);
    }
    const id = crypto.randomUUID();
    const key = pendingKey(account, id);
    const upload = await env.MEDIA.createMultipartUpload(fileKey(account, id));
    const metadata = {
      id, person, kind: 'video', size, mime, ext: types.video[mime], uploadId: upload.uploadId, partSize: PART_SIZE,
      song: title.trim().slice(0, 200), note: String(note || '').trim().slice(0, 1000),
      at: new Date().toISOString(), feedback: '',
    };
    try {
      await env.MEDIA.put(key, await seal(enc.encode(JSON.stringify(metadata)), env, key));
    } catch (error) {
      await upload.abort();
      throw error;
    }
    return json({ id, partSize: PART_SIZE }, 201);
  }

  async function parts(req, env, account, id, action, url) {
    const key = fileKey(account, id);
    const metadata = await readPending(env, account, id);
    if (!metadata && action === 'concluir' && await readMeta(env, account, id)) {
      return json({ id, received: true });
    }
    if (!metadata) return response(null, 404);
    const upload = env.MEDIA.resumeMultipartUpload(key, metadata.uploadId);
    const total = Math.ceil(metadata.size / PART_SIZE);

    if (action === 'parte') {
      const number = Number(url.searchParams.get('numero'));
      if (!Number.isInteger(number) || number < 1 || number > total || !req.body) return response(null, 400);
      const expected = Math.min(PART_SIZE, metadata.size - (number - 1) * PART_SIZE);
      const bytes = new Uint8Array(expected);
      const reader = req.body.getReader();
      let used = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (used + value.length > expected) {
          await reader.cancel();
          return response(null, 413);
        }
        bytes.set(value, used);
        used += value.length;
      }
      if (used !== expected) return response(null, 400);
      return json(await upload.uploadPart(number, await seal(bytes, env, key + '/' + number)));
    }

    if (action === 'cancelar') {
      await upload.abort();
      await env.MEDIA.delete(pendingKey(account, id));
      return response(null, 204);
    }

    const receipts = await req.json();
    if (!Array.isArray(receipts) || receipts.length !== total ||
        receipts.some((part, index) => part?.partNumber !== index + 1 ||
          typeof part.etag !== 'string' || part.etag.length > 100)) return response(null, 400);
    const ready = await env.MEDIA.head(key) || await upload.complete(receipts);
    if (ready.size !== metadata.size + total * OVERHEAD) {
      await env.MEDIA.delete(key);
      await env.MEDIA.delete(pendingKey(account, id));
      return response(null, 400);
    }
    const { uploadId, ...record } = metadata;
    await writeMeta(env, account, record);
    await env.MEDIA.delete(pendingKey(account, id));
    return json({ id, received: true }, 201);
  }

  function download(env, account, metadata) {
    const key = fileKey(account, metadata.id);
    let offset = 0;
    return new ReadableStream({
      async pull(controller) {
        const length = Math.min(PART_SIZE, metadata.size - offset);
        const index = Math.floor(offset / PART_SIZE);
        const object = await env.MEDIA.get(key, {
          range: { offset: offset + index * OVERHEAD, length: length + OVERHEAD }
        });
        if (!object) throw Error('Recording not available');
        const part = await unseal(await object.arrayBuffer(), env, key + '/' + (index + 1));
        controller.enqueue(new Uint8Array(part));
        offset += length;
        if (offset === metadata.size) controller.close();
      },
    });
  }

  return { start, parts, download };
}
