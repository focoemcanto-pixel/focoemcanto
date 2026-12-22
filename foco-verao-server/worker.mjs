import accessSource from './access.txt';
import keyboardSource from './keyboard.txt';
import { createAccounts, defaultPlan, MODULES } from './accounts.mjs';
import { teacherPeople, readPeopleForm, passwordForm } from './people-ui.mjs';
import { createInbox, profileSummary } from './profile.mjs';
import dashboardSource from './dashboard.txt';
import { createMultipart } from './multipart.mjs';
import voiceSource from './voice.txt';
import { createTrainingState } from './state.mjs';
// O acesso legado fica nos segredos do Worker. Os cadastros novos ficam em armazenamento privado.
const ORIGIN='https://df9024b7.focoemcanto.pages.dev';
const HOST='escola.focoemcanto.com';
const BASE='/verao';
const COOKIE='__Secure-fv_session';
const PREFIX='foco-verao/private/v1/recording/';
const LIMIT=20*1024*1024;
const enc=new TextEncoder(),dec=new TextDecoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const fromHex=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'DENY','Permissions-Policy':'camera=(self), microphone=(self)'};
function response(body,status=200,h={}){return new Response(body,{status,headers:{...headers,...h}})}
const json=(x,status=200)=>response(JSON.stringify(x),status,{'Content-Type':'application/json; charset=utf-8'});
function redirect(path,cookie){return response(null,303,{Location:path,...(cookie?{'Set-Cookie':cookie}:{})})}
function accounts(env) {
  const rows = JSON.parse(env.ACCOUNTS_JSON);
  if (!Array.isArray(rows) || !rows.length) throw Error('Accounts missing');
  return rows;
}
function recordingPrefix(account) {
  return PREFIX + account + '/';
}
const STUDIO_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://images.unsplash.com https://images.pexels.com; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'";
async function sign(value,env){const key=await crypto.subtle.importKey('raw',fromHex(env.SESSION_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);return hex(await crypto.subtle.sign('HMAC',key,enc.encode(value)))}
async function same(a, b, env) {
  const key = await crypto.subtle.importKey('raw', fromHex(env.SESSION_KEY), {name:'HMAC',hash:'SHA-256'}, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, fromHex(await sign(String(b), env)), enc.encode(a));
}
async function session(req, env) {
  const raw = (req.headers.get('Cookie') || '').split(';').map(item => item.trim())
    .find(item => item.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  if (!raw || raw.length > 200) return null;
  const fields = raw.split('.');
  if (fields.length !== 4 && fields.length !== 5) return null;
  const signature = fields.pop();
  const [role, expiry, nonce, generation = 'legacy'] = fields;
  if (!/^[a-z0-9-]{1,36}$/.test(role) || !/^\d{13}$/.test(expiry) || +expiry < Date.now() ||
      +expiry > Date.now() + 8 * 86_400_000 || !/^[a-f0-9-]{36}$/.test(nonce) ||
      !/^(?:legacy|initial|[a-f0-9]{24})$/.test(generation) || !/^[a-f0-9]{64}$/.test(signature)) return null;
  const key = await crypto.subtle.importKey('raw', fromHex(env.SESSION_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const verified = await crypto.subtle.verify('HMAC', key, fromHex(signature), enc.encode(fields.join('.')));
  return verified ? { role, generation } : null;
}

async function cookie(role, env, generation = 'legacy') {
  const seconds = role === 'teacher' ? 43_200 : 604_800;
  const value = [role, Date.now() + seconds * 1000, crypto.randomUUID(), generation].join('.');
  return COOKIE + '=' + value + '.' + await sign(value, env) + '; Path=/verao; Max-Age=' + seconds +
    '; Secure; HttpOnly; SameSite=Lax';
}
const logoutCookie=COOKIE+'=; Path=/verao; Max-Age=0; Secure; HttpOnly; SameSite=Lax';
function shell(title,body){return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#092d2b"><title>'+escape(title)+' | Foco Verão</title><style>*{box-sizing:border-box}body{margin:0;background:#071f21;color:#f7edda;font:16px system-ui,sans-serif}main{max-width:720px;margin:auto;padding:24px 16px 40px}header{display:flex;align-items:center;justify-content:space-between;padding:12px 0 25px;color:#f4cd7a;font-weight:800;letter-spacing:.04em}.shell{border:1px solid #cfa95c77;border-radius:24px;overflow:hidden;background:linear-gradient(145deg,#103d37,#092b2d);box-shadow:0 18px 60px #0005}.hero{height:clamp(180px,31vh,290px);background:linear-gradient(0deg,#103d37,transparent 80%),url(/verao/login-art) center 35%/cover}.pad{padding:24px}h1{font:700 clamp(30px,6vw,45px) Georgia,serif;color:#f7d791;margin:8px 0 12px}h2{color:#f7d791}p{line-height:1.5}label{display:block;margin:16px 0 7px;font-weight:600}input,textarea,select{width:100%;border:1px solid #65928b;background:#092b2b;color:#fff;border-radius:12px;padding:14px;font:inherit}button,.cta{border:0;border-radius:14px;padding:15px 20px;background:#f4cd7a;color:#133c33;font:700 16px system-ui;text-decoration:none;display:inline-block;cursor:pointer}button.primary{width:100%;margin-top:20px;min-height:56px}a{color:#f4cd7a}small{color:#b9d3cb}.item{border:1px solid #65928b55;border-radius:16px;padding:18px;margin:12px 0;background:#123a37}.error{color:#ffd4c5}details{margin:14px 0}summary{cursor:pointer;color:#f4cd7a;padding:8px 0}fieldset{border:1px solid #65928b55;margin:14px 0;padding:12px;border-radius:10px;min-width:0}.choice input{width:auto}.form-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.access-code{letter-spacing:.08em;overflow-wrap:anywhere}.row{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}</style></head><body><main><header>☀ FOCO VERÃO <small>ESTÚDIO MUSICAL</small></header>'+body+'</main></body></html>'}
function login(err='',teacher=false){return response(shell('Entrar','<section class="shell"><div class="hero"></div><div class="pad"><small>MEU ESTÚDIO DE FÉRIAS</small><h1>'+ (teacher?'Área do professor':'Sua música, suas férias.')+'</h1><p>'+ (teacher?'Acompanhe as gravações e envie orientações.':'Entre com o acesso que seu professor preparou para você.')+'</p>'+(err?'<p class="error" role="alert">'+escape(err)+'</p>':'')+'<form method="post" action="/verao/login"><input type="hidden" name="area" value="'+(teacher?'teacher':'student')+'"><label for="user">Login</label><input id="user" name="user" autocomplete="username" required maxlength="80" autocapitalize="none"><label for="password">Senha</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="128"><button class="primary" type="submit">Entrar no meu estúdio →</button></form>'+ (teacher?'':'<p><a href="/verao/ativar">Primeiro acesso</a> · <a href="/verao/recuperar">Esqueci a senha</a></p>') +'</div></section>'),err?401:200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"})}
async function cryptKey(env){return crypto.subtle.importKey('raw',fromHex(env.STORAGE_KEY),'AES-GCM',false,['encrypt','decrypt'])}
async function seal(bytes,env,id){const iv=crypto.getRandomValues(new Uint8Array(12));const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id)},await cryptKey(env),bytes));const packed=new Uint8Array(iv.length+encrypted.length);packed.set(iv);packed.set(encrypted,iv.length);return packed}
async function unseal(buf,env,id){const a=new Uint8Array(buf);return crypto.subtle.decrypt({name:'AES-GCM',iv:a.slice(0,12),additionalData:enc.encode(id)},await cryptKey(env),a.slice(12))}
const people = createAccounts({ enc, dec, seal, unseal, hex, fromHex, sign, same });
const inbox = createInbox({ enc, dec, seal, unseal });
const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};
const training = createTrainingState({ response, json, seal, unseal, enc, dec });
const validId = id => /^[0-9a-f-]{36}$/.test(id || '');
async function readMeta(env, account, id) {
  if (!validId(id)) return null;
  const key = recordingPrefix(account) + id + '.meta';
  const obj = await env.MEDIA.get(key);
  if (!obj) return null;
  return JSON.parse(dec.decode(await unseal(await obj.arrayBuffer(), env, key)));
}
async function writeMeta(env, account, metadata) {
  const key = recordingPrefix(account) + metadata.id + '.meta';
  await env.MEDIA.put(key, await seal(enc.encode(JSON.stringify(metadata)), env, key));
}
async function metaObjects(env, account) {
  const prefix = recordingPrefix(account);
  let cursor;
  const items = [];
  do {
    const result = await env.MEDIA.list({ prefix, limit: 100, cursor });
    items.push(...result.objects.filter(obj => obj.key.endsWith('.meta')));
    cursor = result.truncated ? result.cursor : undefined;
  } while (cursor);
  return items;
}
async function allMeta(env, account, objects) {
  const prefix = recordingPrefix(account);
  const items = await Promise.all((objects || await metaObjects(env, account)).map(obj =>
    readMeta(env, account, obj.key.slice(prefix.length, -5))));
  return items.filter(Boolean).sort((a, b) => b.at.localeCompare(a.at));
}
const TYPES={video:{'video/mp4':'mp4','video/quicktime':'mov','video/webm':'webm','video/m4v':'m4v','video/x-m4v':'m4v'},audio:{'audio/mp4':'m4a','audio/x-m4a':'m4a','audio/mpeg':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/aac':'aac','audio/webm':'webm','audio/ogg':'ogg'}};
const multipart = createMultipart({
  response, json, enc, dec, seal, unseal, validId, readMeta, writeMeta, allMeta, recordingPrefix, types: TYPES,
});
async function deliver(req,env,account,group){const len=Number(req.headers.get('content-length')||0);if(len>LIMIT+65536)return json({error:'Arquivo maior que 20 MB.'},413);if(!req.headers.get('content-type')?.startsWith('multipart/form-data;'))return json({error:'Envio inválido.'},400);let f;try{f=await boundedForm(req,LIMIT+65536)}catch{return json({error:'Arquivo inválido.'},400)}const file=f.get('file'),person=String(f.get('person')||''),kind=String(f.get('kind')||''),song=String(f.get('song')||'').trim().slice(0,200),note=String(f.get('note')||'').trim().slice(0,1000);if(!group.some(p=>p.id===person)||!song||!(file instanceof File)||!file.size||file.size>LIMIT||!Object.hasOwn(TYPES,kind))return json({error:'Selecione uma música e um arquivo de até 20 MB.'},400);let mime=file.type.toLowerCase().split(';')[0];if(!TYPES[kind][mime]){const ext=file.name.split('.').pop()?.toLowerCase();mime=Object.keys(TYPES[kind]).find(k=>TYPES[kind][k]===ext)||''}if(!TYPES[kind][mime])return json({error:'Formato de gravação não aceito.'},415);const existing=await allMeta(env,account);if(existing.length>=80||existing.reduce((sum,item)=>sum+item.size,file.size)>1600*1024*1024)return json({error:'Limite de entregas atingido. Fale com o professor.'},429);const id=crypto.randomUUID(),m={id,person,kind,song,note,at:new Date().toISOString(),size:file.size,mime,ext:TYPES[kind][mime],feedback:''};const key=recordingPrefix(account)+id+'.bin';await env.MEDIA.put(key,await seal(await file.arrayBuffer(),env,key));try{await writeMeta(env,account,m)}catch(e){await env.MEDIA.delete(key);throw e}return json({id,received:true},201)}
async function teacherPage(env, selected, names) {
  const { id: account, group } = selected;
  const records = await allMeta(env, account);
  const accountQuery = '?turma=' + encodeURIComponent(account);
  const rows = records.map(record => {
    const name = group.find(person => person.id === record.person)?.name;
    const date = new Date(record.at).toLocaleString('pt-BR', { timeZone: 'America/Bahia' });
    return '<article class="item"><div class="row"><strong>' + escape(name) + ' · ' +
      escape(record.song) + '</strong><small>' + (record.kind === 'question' ? 'Dúvida' : record.kind === 'video' ? 'Vídeo' : 'Áudio') +
      ' · ' + escape(date) + '</small></div><p>' + escape(record.note || 'Sem observações') +
      '</p>' + (record.kind === 'question' ? '' : '<a class="cta" href="/verao/professor/gravar/' + escape(record.id) + accountQuery +
      '">Baixar gravação</a>') + '<form method="post" action="/verao/professor/feedback' + accountQuery +
      '"><input type="hidden" name="id" value="' + escape(record.id) +
      '"><label for="fb-' + escape(record.id) + '">Feedback do professor</label><textarea id="fb-' + escape(record.id) +
      '" name="feedback" rows="3" maxlength="4000" required>' + escape(record.feedback) +
      '</textarea><button type="submit">Salvar feedback</button></form></article>';
  }).join('');
  const body = '<div class="row"><h1>Minhas entregas</h1><form method="post" action="/verao/sair">' +
    '<button>Sair</button></form></div>' + teacherPeople(escape, selected, names) + '<p>' +
    escape(group.map(person => person.name).join(' e ')) + ' · ' + records.length + ' gravações</p>' +
    (rows || '<section class="item">Nenhuma gravação recebida ainda.</section>');
  return response(shell('Professor', body), 200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
  });
}
async function boundedForm(req, max) {
  if (!req.body) throw Error('Missing form');
  let received = 0;
  const stream = req.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      received += chunk.length;
      if (received > max) throw Error('Form too large');
      controller.enqueue(chunk);
    }
  }));
  return new Response(stream, { headers: { 'Content-Type': req.headers.get('Content-Type') } }).formData();
}

function scriptJSON(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

async function proxy(req, env, account, group, plan) {
  const url = new URL(req.url);
  const sub = url.pathname.slice(BASE.length);
  const dashboard = sub === '/' || sub === '/index.html';
  const guitar = plan.modules.includes('guitar');
  const voice = sub === '/minha-voz/' || sub === '/minha-voz/index.html';
  if (sub === '/minha-voz') return redirect(BASE + '/minha-voz/' + url.search);
  if (sub === '/dashboard.js') return response(dashboardSource, 200, { 'Content-Type': 'application/javascript; charset=utf-8' });
  if (sub === '/minha-voz/voice.js') return response(voiceSource.replaceAll('/foco-verao/', '/verao/'),
    200, { 'Content-Type': 'application/javascript; charset=utf-8' });
  const allowedAsset = /^\/minha-voz\/(?:voice\.css|voice-capture-worklet\.js|[a-z-]+\.webp|alongamentos\/[a-z0-9-]+\.webp|audio\/[a-z0-9-]+\/[a-zA-Z0-9_.-]+)$/.test(sub);
  if (!dashboard && !voice && !allowedAsset) return response('Não encontrado',404);
  const upstream = new URL('/foco-verao' + sub.replace(/index\.html$/, ''), ORIGIN);
  const headersIn = new Headers();
  if (req.headers.has('Range')) headersIn.set('Range', req.headers.get('Range'));
  const result = await fetch(upstream, { headers: headersIn, redirect: 'error' });
  if (!result.ok) return response('Conteúdo indisponível', result.status);
  const mime = result.headers.get('Content-Type') || 'application/octet-stream';
  const headersOut = { 'Content-Type': mime };
  if (dashboard || voice) {
    if (!mime.includes('text/html')) return response('Estúdio indisponível', 503);
    if (req.method === 'HEAD') return response(null, 200, headersOut);
    const state = await training.load(env, account, group, plan.modules.includes('songs') ? url.searchParams.get('person') : null, dashboard);
    if (dashboard && guitar) Object.assign(state, await training.load(env, account, group, group[0].id, false));
    const inject = '<script>window.focoVeraoState=' + scriptJSON(state) + ';' +
      'window.focoVeraoGroup=' + scriptJSON(group) + ';window.focoVeraoPlan=' + scriptJSON(plan) + ';' +
      'addEventListener("pageshow",event=>{if(event.persisted)location.reload()});' +
      'const fvUrl=new URL(location.href);fvUrl.hash="";fvUrl.searchParams.delete("professor");' +
      'history.replaceState(null,"",fvUrl.pathname+fvUrl.search);</script>';
    let html = (await result.text()).replaceAll('/foco-verao/', '/verao/').replace('g.length>=2&&g.length<=6', 'g.length>=1&&g.length<=6');
    if (!/<script(?=[ >])/i.test(html)) return response('Estúdio indisponível', 503);
    html = html.replace(/<script(?=[ >])/i, () => inject + '<script');
    if (dashboard) {
      if (guitar) {
        const adapter = '<script>window.fvGuitarStorage=(()=>{const scope=window.focoVeraoGroup[0].id;' +
          'const state=window.focoVeraoState;const prefix="fv-profile:"+scope+":";let queue=Promise.resolve();const edits={};' +
          'const key=k=>k==="fvsongs"?"fv-guitar-songs":k==="fvnotes"?"fv-guitar-notes":k.startsWith("fvtime")?"fv-guitar-time:"+k.slice(6):"";' +
          'return {getItem(k){const name=key(k);return name?edits[name]??state[prefix+name]?.value??localStorage.getItem(k):localStorage.getItem(k)},' +
          'setItem(k,value){const name=key(k);if(!name){localStorage.setItem(k,value);return}const raw=String(value);edits[name]=raw;' +
          'queue=queue.then(async()=>{const previous=state[prefix+name];' +
          'const res=await fetch("/verao/api/progresso",{method:"POST",keepalive:true,headers:{"Content-Type":"application/json"},' +
          'body:JSON.stringify({scope,entries:{[name]:{revision:previous?.revision||0,value:raw}}})});' +
          'if(!res.ok)throw Error();state[prefix+name]=(await res.json()).updated[name]}).catch(()=>alert("A alteração ainda não foi sincronizada. Abra o estúdio novamente."));}}})();</script>';
        html = html.replace(/<script(?=[ >])[\s\S]*?<\/script>(?=<script)/i, original => original + adapter);
        const scriptEnd = html.lastIndexOf('</script>');
        const scriptStart = html.lastIndexOf('<script', scriptEnd);
        if (scriptStart >= 0 && scriptEnd > scriptStart) {
          html = html.slice(0,scriptStart) + html.slice(scriptStart,scriptEnd).replaceAll('localStorage.', 'window.fvGuitarStorage.') + html.slice(scriptEnd);
        }
      }
      if (!guitar) html = html.replace('function readPreviewProfile(){', 'function readPreviewProfile(){if(window.focoVeraoGroup)return window.focoVeraoGroup[0];')
        .replace('function readPreviewGroup(){', 'function readPreviewGroup(){if(window.focoVeraoGroup)return window.focoVeraoGroup;');
      else html = html.replace('function readPreviewProfile(){', 'function readPreviewProfile(){return null;')
        .replace('function readPreviewGroup(){', 'function readPreviewGroup(){return [];');
      html = html.replace('<div class="premium-actions">','<div class="premium-actions"><form method="post" action="/verao/sair"><button type="submit" aria-label="Sair" style="border-radius:12px;width:auto;padding:6px 10px">Sair</button></form>');
      html = html.replace(/function voiceTime\(date\)\{[^\n]+/, () =>
        'function voiceTime(date){const d=date.toLocaleDateString("pt-BR",{timeZone:"America/Bahia"});' +
        'return Object.entries(window.focoVeraoState).filter(([k])=>/:fv-(voice|keyboard|guitar)-time:/.test(k)&&k.endsWith(":"+d))' +
        '.reduce((n,[,entry])=>n+(Number(entry.value)||0),0)}');
      if (guitar) html = html.replace(/function totalTime\(date\)\{[^\n]+/, 'function totalTime(date){return voiceTime(date)}');
      html = html.replace("+'! 👋'", "+'!'");
      html = html.replace(/<\/html>/i, '<script src="/verao/dashboard.js"></script></html>');
    }
    return response(html, 200, { ...headersOut, 'Content-Security-Policy': STUDIO_CSP });
  }
  for (const name of ['Content-Range','Accept-Ranges','Content-Length']) {
    if (result.headers.has(name)) headersOut[name] = result.headers.get(name);
  }
  return response(req.method === 'HEAD' ? null : result.body, result.status, headersOut);
}

async function boundedJson(req, max) {
  let length = 0;
  const stream = req.body?.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      length += chunk.length;
      if (length > max) throw Error('Request too large');
      controller.enqueue(chunk);
    },
  }));
  if (!stream) throw Error('Missing request');
  return new Response(stream).json();
}

async function downloadRecording(req, env, account, metadata) {
  if (!metadata || metadata.kind === 'question') return response('Não encontrado', 404);
  const key = recordingPrefix(account) + metadata.id + '.bin';
  let body = null;
  if (req.method !== 'HEAD') {
    if (metadata.partSize) body = multipart.download(env, account, metadata);
    else {
      const object = await env.MEDIA.get(key);
      if (!object) return response('Não encontrado', 404);
      body = await unseal(await object.arrayBuffer(), env, key);
    }
  }
  return response(body, 200, {
    'Content-Type': metadata.mime,
    'Content-Length': String(metadata.size),
    'Content-Disposition': 'attachment; filename="treino-' + metadata.id + '.' + metadata.ext + '"',
  });
}

async function recordingPage(env, row, id, url) {
  const metadata = await readMeta(env, row.id, id);
  if (!metadata) return response('Não encontrado', 404);
  const member = row.group.find(person => person.id === metadata.person);
  const notice = url.searchParams.get('aviso');
  const keys = [id + ':received'];
  if (metadata.feedback) keys.push(id + ':' + (metadata.feedbackRevision || 'feedback'));
  const body = '<p><a href="/verao/?painel=avisos">Voltar aos avisos</a> · <a href="/verao/">Início</a></p>' +
    '<section class="shell"><div class="pad"><small>' + escape(member?.name) + ' · ' +
    (metadata.kind === 'question' ? 'Dúvida' : metadata.kind === 'video' ? 'Vídeo' : 'Áudio') + ' · ' +
    escape(new Date(metadata.at).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })) +
    '</small><h1>' + escape(metadata.song) + '</h1><p>' + escape(metadata.note) + '</p>' +
    (metadata.kind === 'question' ? '' : '<p><a class="cta" href="/verao/gravacao/' + id + '/baixar">Baixar minha gravação</a></p>') +
    '<h2>Feedback do professor</h2><p style="white-space:pre-wrap">' +
    escape(metadata.feedback || 'Seu professor recebeu seu envio. O retorno vai aparecer aqui.') + '</p>' +
    (notice && keys.includes(notice) ? '<form method="post" action="/verao/gravacao/' + id +
      '/ler"><input type="hidden" name="aviso" value="' + escape(notice) + '"><button>Marcar aviso como lido</button></form>' : '') +
    '</div></section>';
  return response(shell('Minha gravação', body), 200, PAGE_HEADERS);
}

async function teacherAction(req, env, rows, path) {
  const form = await boundedForm(req, 58_000);
  const user = String(form.get('user') || '').trim().toLowerCase();
  let row = await people.byUser(env, rows, user);
  let notice = '';
  let challenge = null;
  try {
    if (path.endsWith('/criar')) {
      if (row) throw Error('Este login já existe.');
      const input = readPeopleForm(form);
      challenge = await people.enroll(env, rows, input);
      if (!challenge) throw Error('Não foi possível cadastrar este login. Atualize e tente novamente.');
      row = input;
    } else if (path.endsWith('/editar') && row) {
      const input = readPeopleForm(form, row);
      if (!await people.update(env, rows, user, input)) throw Error('O cadastro foi atualizado. Abra novamente para editar.');
      return redirect(BASE + '/professor?aluno=' + encodeURIComponent(user));
    } else if (path.endsWith('/convite') && row) {
      challenge = await people.reissue(env, rows, user);
      if (!challenge) throw Error('Não foi possível gerar o link. Tente novamente.');
    } else {
      throw Error('Acesso não encontrado.');
    }
  } catch (error) {
    notice = error.message;
  }
  return response(shell('Alunos', teacherPeople(escape, row, [], notice, challenge)), notice ? 400 : 200, PAGE_HEADERS);
}

function credentialPage(recovery) {
  return response(shell(recovery ? 'Recuperar senha' : 'Primeiro acesso',
    passwordForm(recovery ? 'recovery' : 'activation')), 200, {
    ...PAGE_HEADERS,
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  });
}

async function credentialAction(req, env, rows, save) {
  const { success } = await env.LOGIN_LIMIT.limit({
    key: 'invite:' + (req.headers.get('CF-Connecting-IP') || 'local'),
  });
  if (!success) return json({ error: 'Aguarde um minuto e tente novamente.' }, 429);
  if (!req.headers.get('Content-Type')?.startsWith('application/json')) return response(null, 415);
  let input;
  try { input = await boundedJson(req, 4096); } catch { return json({ error: 'Confira os dados e tente novamente.' }, 400); }
  if (!input || typeof input.user !== 'string') return json({ error: 'Confira o login e tente novamente.' }, 400);
  const user = input.user.trim().toLowerCase();
  const invalid = 'Confira o login e o link individual. Se já definiu a senha, entre pelo login.';
  if (!save) {
    return await people.invitation(env, rows, user, input.token, input.type) ?
      json({ verified: true }) : json({ error: invalid }, 400);
  }
  if (typeof input.password !== 'string' || input.password.length < 8 || input.password.length > 128) {
    return json({ error: 'Escolha uma senha de 8 a 128 caracteres.' }, 400);
  }
  const row = await people.redeem(env, rows, user, input.token, input.type, input.password);
  if (!row) return json({ error: invalid }, 400);
  return response(JSON.stringify({ saved: true }), 200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Set-Cookie': await cookie(row.id, env, row.generation),
  });
}
export default {
  async fetch(req, env) {
    try {
      const url = new URL(req.url), path = url.pathname;
      if (url.hostname !== HOST) return response('Não encontrado', 404);
      if (path !== BASE && !path.startsWith(BASE + '/')) {
        // The edge wildcard also matches siblings such as /verao-outra.
        // Continue to the School's custom-domain origin for those requests.
        return await fetch(req);
      }
      const post = req.method === 'POST';
      if (!post && req.method !== 'GET' && req.method !== 'HEAD') return response(null, 405);
      const publicAlias = path.match(/^\/verao\/(ativar|recuperar|professor)\/+$/);
      if (publicAlias) return response(null, 307, { Location: BASE + '/' + publicAlias[1] + url.search });
      if (post) {
        const origin = req.headers.get('Origin');
        const sameOriginNavigation = (!origin || origin === 'null') &&
          req.headers.get('Sec-Fetch-Site') === 'same-origin';
        if (origin !== 'https://' + HOST && !sameOriginNavigation) return response('Origem inválida', 403);
      }
      if (path === BASE + '/login-art' && !post) {
        const image = await fetch(ORIGIN + '/foco-verao/minha-voz/hero.webp');
        return response(req.method === 'HEAD' ? null : image.body, image.status, {'Content-Type':'image/webp'});
      }
      if (!post && path === BASE + '/acesso.js') {
        return response(accessSource, 200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      }
      const rows = accounts(env);
      if (path === BASE + '/ativar' || path === BASE + '/recuperar') {
        return post ? response(null, 405) : credentialPage(path.endsWith('/recuperar'));
      }
      if (post && /^\/verao\/convite\/(validar|salvar)$/.test(path)) {
        return await credentialAction(req, env, rows, path.endsWith('/salvar'));
      }
      if (path === BASE + '/login' && post) {
        const { success } = await env.LOGIN_LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'local' });
        if (!success) return response('Aguarde um minuto e tente novamente.', 429);
        let form;
        try { form = await boundedForm(req, 4096); } catch { return response('Dados inválidos',400); }
        const user = String(form.get('user') || '').trim().toLowerCase();
        const pass = String(form.get('password') || '');
        const teacher = form.get('area') === 'teacher';
        const row = teacher ? null : await people.byUser(env, rows, user);
        const valid = teacher ? user === 'professor' && pass.length <= 128 && await same(pass, env.TEACHER_PASSWORD, env)
          : await people.authenticate(env, row, pass);
        if (!valid) return login(teacher ? 'Login ou senha incorretos.' : 'Confira o login e a senha. Se for seu primeiro acesso, abra o link individual enviado pelo professor.', teacher);
        return redirect(teacher ? BASE + '/professor' : BASE + '/', await cookie(teacher ? 'teacher' : row.id, env, row?.generation));
      }
      const token = await session(req, env);
      const role = token?.role;
      const candidate = await people.byId(env, rows, role);
      const row = candidate && candidate.generation === token?.generation ? candidate : null;
      if (path === BASE + '/sair' && post) return redirect(BASE,logoutCookie);
      if (role !== 'teacher' && !row) {
        if (path.startsWith(BASE + '/api/') || path.startsWith(BASE + '/professor/') || path.startsWith(BASE + '/livro/')) {
          return json({error:'Faça login novamente.'},401);
        }
        return login('',path === BASE + '/professor');
      }
      if (role === 'teacher') {
        if (post && path === BASE + '/professor/material-livro') {
          const name = url.searchParams.get('arquivo') || '';
          const length = Number(req.headers.get('Content-Length'));
          const type = name === 'original.pdf' ? 'application/pdf' : name === 'guia-53.json' ? 'application/json' : 'image/webp';
          if (!/^(?:original\.pdf|guia-53\.json|p(?:[1-9]|[1-6][0-9]|7[0-6])\.webp)$/.test(name) ||
              !Number.isSafeInteger(length) || length < 1 || length > (name === 'original.pdf' ? 20_000_000 : 500_000) ||
              req.headers.get('Content-Type') !== type) return response(null, 400);
          await env.MEDIA.put('materials/duas-maozinhas/' + name, await req.arrayBuffer(), { httpMetadata: { contentType: type } });
          return response(null, 204);
        }
        if (post && /^\/verao\/professor\/alunos\/(criar|editar|convite)$/.test(path)) {
          return await teacherAction(req, env, rows, path);
        }
        const selection = url.searchParams.get('aluno');
        const idParam = url.searchParams.get('turma');
        const selected = selection ? await people.byUser(env, rows, selection) :
          await people.byId(env, rows, idParam || rows[0].id);
        if (!selected) return response('Acesso não encontrado', 404);
        const account = selected.id;
        if (!post && path === BASE + '/professor') {
          return await teacherPage(env, selected, await people.index(env, rows));
        }
        if (post && path === BASE + '/professor/feedback') {
          const form = await boundedForm(req,16_384);
          const metadata = await readMeta(env,account,String(form.get('id') || ''));
          const feedback = String(form.get('feedback') || '').trim();
          if (!metadata || !feedback || feedback.length > 4000) return response('Feedback inválido',400);
          if (metadata.feedback !== feedback) {
            await writeMeta(env, account, { ...metadata, feedback, feedbackAt: new Date().toISOString(), feedbackRevision: crypto.randomUUID() });
          }
          return redirect(BASE + '/professor?turma=' + account);
        }
        if (!post && path.startsWith(BASE + '/professor/gravar/')) {
          const id = path.split('/').pop(), metadata = await readMeta(env,account,id);
          return await downloadRecording(req, env, account, metadata);
        }
        return redirect(BASE + '/professor');
      }
      if (path === BASE) return redirect(BASE + '/');
      if (path.startsWith(BASE + '/professor')) return response('Acesso restrito',403);
      const { id: account, group, plan = defaultPlan() } = row;
      const member = group[0];
      if (!post && path.startsWith(BASE + '/livro/')) {
        if (!plan.modules.includes('keyboard') || !member.keyboard?.book) return response(null, 404);
        const name = path.slice((BASE + '/livro/').length);
        if (!/^(?:original\.pdf|guia-53\.json|p(?:[1-9]|[1-6][0-9]|7[0-6])\.webp)$/.test(name)) return response(null, 404);
        const file = await env.MEDIA.get('materials/duas-maozinhas/' + name);
        if (!file) return response(null, 404);
        return response(req.method === 'HEAD' ? null : file.body, 200, {
          'Content-Type': name.endsWith('.pdf') ? 'application/pdf' : name.endsWith('.json') ? 'application/json' : 'image/webp',
        });
      }
      if (!post && (path === BASE + '/meu-teclado' || path === BASE + '/teclado.js')) {
        if (!plan.modules.includes('keyboard')) return response('Acesso restrito', 403);
        if (path.endsWith('.js')) return response(keyboardSource, 200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        const [state, material] = await Promise.all([
          training.load(env, account, group, member.id, false),
          member.keyboard?.book ? env.MEDIA.head('materials/duas-maozinhas/original.pdf') : null,
        ]);
        const bootstrap = { member, state, instrument: plan.modules.includes('songs') ? 'Meu Piano' : 'Meu Teclado', book: !!material, guide: !!(material && await env.MEDIA.head('materials/duas-maozinhas/guia-53.json')) };
        return response(shell(bootstrap.instrument, '<div id="teclado"></div><script>window.fvKeyboard=' +
          scriptJSON(bootstrap) + '</script><script src="/verao/teclado.js"></script>'), 200, {
          'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': STUDIO_CSP,
        });
      }
      if (post && path === BASE + '/api/duvidas') {
        if (!plan.modules.includes('keyboard')) return response(null, 403);
        let data;
        try { data = await boundedJson(req, 4500); } catch { return response(null, 400); }
        if (typeof data?.note !== 'string' || !data.note.trim() || data.note.length > 1000 ||
            typeof data?.song !== 'string' || !data.song.trim() || data.song.length > 150) return response(null, 400);
        if (data.inbox !== true) return response(null, 400);
        const existing = await metaObjects(env, account);
        if (existing.length >= 80) return json({ error: 'Limite de entregas atingido. Fale com o professor.' }, 429);
        const id = crypto.randomUUID();
        await writeMeta(env, account, { id, person: member.id, song: data.song.trim(),
          note: data.note.trim(), kind: 'question', at: new Date().toISOString(), feedback: '', size: 0 });
        return json({ id, received: true }, 201);
      }
      if (!post && path === BASE + '/api/perfil') {
        const [state, records] = await Promise.all([
          training.load(env, account, group, null, true, true), allMeta(env, account),
        ]);
        return json(profileSummary(state, records, plan, group));
      }
      if (!post && path === BASE + '/api/avisos') {
        const [objects, marker] = await Promise.all([metaObjects(env, account), inbox.read(env, account)]);
        const revision = await sign(JSON.stringify([marker.etag, objects.map(object => [object.key, object.etag])]), env);
        if (url.searchParams.get('versao') === revision) return response(null, 304);
        const records = await allMeta(env, account, objects);
        const data = await inbox.get(env, account, records, group, marker);
        return json({ ...data, revision });
      }
      if (post && path === BASE + '/api/avisos/lidos') {
        let input;
        try { input = await boundedJson(req, 24_000); } catch { return response(null, 400); }
        if (!Array.isArray(input.keys) || input.keys.length > 160 || input.keys.some(key => typeof key !== 'string')) {
          return response(null, 400);
        }
        const data = await inbox.get(env, account, await allMeta(env, account), group);
        const allowed = new Set(data.items.map(item => item.key));
        return await inbox.mark(env, account, input.keys.filter(key => allowed.has(key))) ? response(null, 204) : response(null, 503);
      }
      const recording = path.match(/^\/verao\/gravacao\/([0-9a-f-]{36})(?:\/(baixar|ler))?$/);
      if (recording) {
        if (!post && recording[2] === 'baixar') return await downloadRecording(req, env, account, await readMeta(env, account, recording[1]));
        if (post && recording[2] === 'ler') {
          const form = await boundedForm(req, 4096);
          const item = await readMeta(env, account, recording[1]);
          if (!item) return response(null, 404);
          const key = form.get('aviso');
          if (![item.id + ':received', item.id + ':' + (item.feedbackRevision || 'feedback')].includes(key)) return response(null, 400);
          if (!await inbox.mark(env, account, [key])) return response(null, 503);
          return redirect(BASE + '/gravacao/' + item.id);
        }
        if (!post && !recording[2]) return await recordingPage(env, row, recording[1], url);
        return response(null, 405);
      }
      if (post && path.startsWith(BASE + '/api/entregas') && !plan.modules.some(module => ['songs', 'keyboard', 'guitar'].includes(module))) return response(null, 403);
      if (path === BASE + '/api/progresso' && post) return await training.save(req,env,account,group);
      if (post && path === BASE + '/api/entregas/iniciar') {
        const len = Number(req.headers.get('Content-Length'));
        if (!len || len > 4096) return response(null, 413);
        if (!(await env.LOGIN_LIMIT.limit({ key: 'upload:' + account })).success) return response(null, 429);
        return await multipart.start(req,env,account,group);
      }
      const uploadRoute = path.match(/^\/verao\/api\/entregas\/([0-9a-f-]{36})\/(parte|concluir|cancelar)$/);
      if (post && uploadRoute) {
        if (uploadRoute[2] === 'concluir') {
          const len = Number(req.headers.get('Content-Length'));
          if (!len || len > 4096) return response(null, 413);
        }
        return await multipart.parts(req,env,account,uploadRoute[1],uploadRoute[2],url);
      }
      if (path === BASE + '/api/entregas') {
        if (post) return await deliver(req,env,account,group);
        const person = url.searchParams.get('person');
        if (!group.some(member => member.id === person)) return json({error:'Área inválida'},400);
        const items = (await allMeta(env,account)).filter(item => item.person === person)
          .map(({id,kind,song,at,feedback,feedbackAt}) => ({id,kind,song,at,feedback,feedbackAt}));
        return json({ items });
      }
      if (path.startsWith(BASE + '/api/')) return json({error:'Não encontrado'},404);
      if (post) return response(null,405);
      return await proxy(req,env,account,group,plan);
    } catch (error) {
      console.error('FOCO VERÃO request failed',error?.name || 'Error');
      return response('Não foi possível concluir. Tente novamente.',503);
    }
  },
};
