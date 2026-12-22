(() => {
  const { member, state, instrument, book, guide } = window.fvKeyboard;
  const root = document.querySelector('#teclado');
  const scope = 'fv-profile:' + member.id + ':';
  const date = () => new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Bahia' });
  const initial = key => JSON.parse(state[scope + key]?.value || 'null');
  let practice = initial('fv-keyboard-v1') || { songs: [], page: 1 };
  let practicedDate = date();
  let milliseconds = initial('fv-keyboard-time:' + practicedDate) || 0;
  let began = null, practicingTitle = '';
  let queue = Promise.resolve();
  const tasks = member.keyboard?.tasks || [];
  const chordNames = ['Dó maior', 'Ré menor', 'Mi menor', 'Fá maior', 'Sol maior', 'Lá menor', 'Si diminuto'];
  const triads = [[0,2,4],[1,3,5],[2,4,6],[3,5,7],[4,6,8],[5,7,9],[6,8,10]];
  const notes = ['Dó','Ré','Mi','Fá','Sol','Lá','Si'];
  const pitches = [0,2,4,5,7,9,11];
  const sampleNotes = [['C',0],['Ds',3],['Fs',6],['A',9]];
  const buffers = new Map();
  let audio, pulseTimer, referenceTimer, beat = 0, playing = false;
  let sources = [], stopBookAudio = null;

  function node(tag, label, className) {
    const result = document.createElement(tag);
    if (label !== undefined) result.textContent = label;
    if (className) result.className = className;
    return result;
  }
  function button(label, action) {
    const item = node('button', label);
    item.type = 'button';
    item.addEventListener('click', action);
    return item;
  }
  function link(label, href) {
    const item = node('a', label);
    item.href = href;
    return item;
  }
  async function request(path, body, contentType) {
    const res = await fetch('/verao/api/' + path, body === undefined ? {} : {
      method: 'POST', body, keepalive: typeof body === 'string' && body.length < 8000,
      headers: contentType ? { 'Content-Type': contentType } : undefined,
    });
    if (!res.ok) {
      const error = await res.json().catch(() => null);
      throw Error(error?.error || (res.status === 409 ? 'A prática foi atualizada em outro aparelho. Recarregue a página.' : 'Não foi possível concluir. Tente novamente.'));
    }
    return res.status === 204 ? null : res.json();
  }
  const sendJson = (path, payload) => request(path, JSON.stringify(payload), 'application/json');
  const status = node('p');
  status.setAttribute('role', 'status');
  function save(key, value) {
    const raw = JSON.stringify(value);
    const write = queue.then(async () => {
      const current = state[scope + key];
      if (current?.value === raw) return;
      const result = await sendJson('progresso', { scope: member.id, entries: {
        [key]: { revision: current?.revision || 0, value: raw },
      } });
      state[scope + key] = result.updated[key];
    });
    queue = write.catch(error => { status.textContent = error.message; });
    return write;
  }
  const css = node('style', `
    .keys-hero{background:radial-gradient(ellipse at top right,#2c6858,#102c29 66%);border:1px solid #cfa95c77;border-radius:21px;padding:20px;margin:16px 0}
    .keys-hero p,.keys-note{white-space:pre-line}
    .keys-grid,.keys-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(142px,1fr));gap:10px;align-items:end}
    .keys-actions button{min-height:44px}.keys-actions label{margin:0}
    .keys-small{padding:11px 13px}.keys-options{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
    .keys-options input{width:auto}.keys-options label{display:inline-flex;gap:7px;margin:6px 0}
    .keys-octaves{display:grid;grid-template-columns:1fr 1fr;gap:10px}.keys-octaves small{display:block;margin-bottom:5px}
    .keys-strip{display:grid;grid-template-columns:repeat(21,minmax(0,1fr));position:relative;border-radius:10px;overflow:hidden;background:#f5efd8}
    .keys-white{padding:0 0 9px;min-width:0;border-radius:0;border:1px solid #192c2b6b;background:#f7f2e7;color:#123530;height:98px;display:flex;justify-content:center;align-items:end;font-size:clamp(8px,2vw,14px)}
    .keys-black{position:absolute;top:0;width:2.8%;height:54px;background:#132b29;border:1px solid #061a19;padding:0;border-radius:0 0 4px 4px;transform:translateX(-50%)}
    .keys-left{background:#7ce0c0}.keys-right{background:#83bcf1}.keys-white:active,.keys-black:active{outline:3px solid #f1cd77;outline-offset:-4px}
    .keys-time{font:700 29px system-ui;color:#f4cd7a}.keys-stage{font-size:1.25em;font-weight:800;color:#f4cd7a}
    .keys-saved{display:grid;gap:8px;margin-top:10px}.keys-saved div{display:flex;gap:7px;flex-wrap:wrap;align-items:center}
    .keys-sheet{position:relative;overflow:auto;background:#f2e9d5;border-radius:9px;max-height:70dvh}.keys-page{position:relative;line-height:0}
    .keys-sheet img{display:block;width:100%;height:auto}.keys-sheet:fullscreen{width:100vw;height:100vh;max-height:none}
    .keys-guide span{position:absolute;font:700 clamp(8px,1.25vw,13px)/1 system-ui;color:#113933;background:#defaf0dd;border-radius:3px;padding:1px;transform:translate(-50%,-50%);white-space:nowrap}
    .keys-guide span[data-hand="right"]{background:#ddebff;color:#0b355f}
  `);
  document.head.append(css);
  const back = node('p');
  back.append(link('← Voltar ao meu estúdio', '/verao/'));
  const hero = node('section', undefined, 'keys-hero');
  hero.append(node('small', 'FOCO VERÃO · MINHA PRÁTICA'), node('h1', instrument),
    node('p', 'Olá, ' + member.name + '!'), node('p', member.keyboard?.note || member.focus));
  const work = node('section', undefined, 'item');
  const select = node('select');
  select.id = 'keys-piece';
  const selectedLabel = node('label', 'Música ou exercício');
  selectedLabel.htmlFor = select.id;
  const guidance = node('p', '', 'keys-note');
  const stopwatch = node('span', '00:00', 'keys-time');
  const start = button('Iniciar prática', async () => {
    if (began !== null) { stopPractice(); return; }
    if (date() !== practicedDate) {
      practicedDate = date();
      milliseconds = initial('fv-keyboard-time:' + practicedDate) || 0;
    }
    began = performance.now();
    practicingTitle = select.value === 'free' ? '' : selectedTask().title;
    start.textContent = 'Pausar prática';
  });
  function stopPractice() {
    if (began === null) return;
    milliseconds = Math.min(86_400_000, milliseconds + Math.floor(performance.now() - began));
    began = null;
    start.textContent = 'Retomar prática';
    void save('fv-keyboard-time:' + practicedDate, milliseconds).catch(() => {});
    if (practicingTitle) {
      const activity = initial('fv-keyboard-studied:' + practicedDate) || [];
      const name = practicingTitle;
      if (!activity.includes(name)) void save('fv-keyboard-studied:' + practicedDate, [...activity, name].slice(-24)).catch(() => {});
    }
  }
  window.addEventListener('pagehide', stopPractice);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopPractice(); });
  setInterval(() => {
    const seconds = Math.floor((milliseconds + (began === null ? 0 : performance.now() - began)) / 1000);
    stopwatch.textContent = String(Math.floor(seconds / 60)).padStart(2,'0') + ':' + String(seconds % 60).padStart(2,'0');
  }, 200);
  const bpm = node('input'); bpm.type = 'number'; bpm.min = 30; bpm.max = 240; bpm.value = 72; bpm.id = 'keys-bpm';
  const bpmLabel = node('label', 'Metrônomo (BPM)'); bpmLabel.htmlFor = bpm.id;
  const pulse = node('span', '1 – 2 – 3 – 4', 'keys-stage');
  const count = () => Math.min(240, Math.max(30, Number(bpm.value) || 72));
  async function context() {
    if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') await audio.resume();
    return audio;
  }
  function click() {
    const osc = audio.createOscillator(), gain = audio.createGain(), now = audio.currentTime;
    osc.frequency.value = beat === 0 ? 950 : 680;
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain).connect(audio.destination); osc.start(); osc.stop(now + .07);
    pulse.textContent = String(beat + 1) + ' / 4'; beat = (beat + 1) % 4;
  }
  const metronome = button('Ligar metrônomo', async () => {
    if (pulseTimer) {
      clearInterval(pulseTimer); pulseTimer = undefined;
      metronome.textContent = 'Ligar metrônomo'; pulse.textContent = '1 – 2 – 3 – 4';
      return;
    }
    try { await context(); beat = 0; click(); pulseTimer = setInterval(click, 60_000 / count()); metronome.textContent = 'Parar metrônomo'; }
    catch { status.textContent = 'Toque novamente para ativar o som.'; }
  });
  bpm.addEventListener('change', () => {
    bpm.value = count();
    if (pulseTimer) { clearInterval(pulseTimer); pulseTimer = setInterval(click, 60_000 / count()); }
  });
  function selectedTask() {
    if (select.value.startsWith('task:')) return tasks[Number(select.value.slice(5))];
    if (select.value.startsWith('mine:')) return { title: practice.songs[Number(select.value.slice(5))], note: 'Pratique por partes. Quando quiser, envie uma gravação ao professor.' };
    return { title: 'Prática livre', note: 'Use seu caderno ou escolha uma música para tocar.' };
  }
  function taskChanged() {
    const task = selectedTask();
    guidance.textContent = task.note;
    if (task.bpm) { bpm.value = task.bpm; bpm.dispatchEvent(new Event('change')); }
    uploadTitle.value = task.title;
  }
  function refreshTasks(target) {
    const option = (value, title) => { const x = node('option', title); x.value = value; return x; };
    select.replaceChildren(option('free','Prática livre'),
      ...tasks.map((task, i) => option('task:' + i, task.title)),
      ...practice.songs.map((name, i) => option('mine:' + i, name)));
    select.value = target || (tasks.length ? 'task:0' : 'free');
    if (!select.value) select.value = 'free';
    taskChanged();
  }
  select.addEventListener('change', () => { stopPractice(); taskChanged(); });
  const song = node('input'); song.id = 'keys-song'; song.maxLength = 150;
  const songLabel = node('label', 'Música do meu repertório'); songLabel.htmlFor = song.id;
  const songsArea = node('div', undefined, 'keys-saved');
  let editIndex = -1;
  const saveSong = button('Adicionar música', async () => {
    const title = song.value.trim();
    if (!title || (practice.songs.length >= 40 && editIndex < 0)) return;
    const next = practice.songs.slice(), index = editIndex < 0 ? next.length : editIndex;
    next[index] = title;
    try {
      await save('fv-keyboard-v1', { ...practice, songs: next });
      practice = { ...practice, songs: next };
      editIndex = -1; song.value = ''; saveSong.textContent = 'Adicionar música';
      refreshTasks('mine:' + index); renderSongs();
    } catch {}
  });
  function renderSongs() {
    songsArea.replaceChildren(...practice.songs.map((title, i) => {
      const row = node('div');
      row.append(node('strong', title), button('Editar', () => {
        editIndex = i; song.value = title; saveSong.textContent = 'Salvar alteração'; song.focus();
      }));
      return row;
    }));
  }
  const controls = node('div', undefined, 'keys-actions');
  const bpmBox = node('div'); bpmBox.append(bpmLabel, bpm);
  controls.append(start, stopwatch, bpmBox, metronome, pulse);
  work.append(node('h2', 'Minhas músicas'), selectedLabel, select, guidance, controls, songLabel, song, saveSong, songsArea);

  async function loadSample(midi) {
    const ctx = await context();
    let nearest, gap = 100;
    for (let octave = 2; octave <= 6; octave++) for (const [note, step] of sampleNotes) {
      const from = (octave + 1) * 12 + step;
      if (Math.abs(midi - from) < Math.abs(gap)) { nearest = note + octave; gap = midi - from; }
    }
    if (!buffers.has(nearest)) {
      const file = fetch('/verao/minha-voz/audio/salamander-v3/' + nearest + '.mp3')
        .then(res => { if (!res.ok) throw Error('Amostra indisponível'); return res.arrayBuffer(); })
        .then(bytes => ctx.decodeAudioData(bytes))
        .catch(error => { buffers.delete(nearest); throw error; });
      buffers.set(nearest, file);
    }
    return { ctx, buffer: await buffers.get(nearest), gap };
  }
  async function sample(midi, at, active = () => playing) {
    const { ctx, buffer, gap } = await loadSample(midi);
    if (at && !active()) return;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer; source.playbackRate.value = 2 ** (gap / 12); gain.gain.value = 0.20;
    source.connect(gain).connect(ctx.destination);
    source.start(Math.max(ctx.currentTime, at || 0)); sources.push(source);
    source.onended = () => { sources = sources.filter(item => item !== source); };
  }
  function safeSound(midi) { void sample(midi).catch(() => { status.textContent = 'O som do teclado está indisponível. Tente novamente.'; }); }
  const bank = node('section', undefined, 'item');
  const chordSelect = node('select');
  chordSelect.setAttribute('aria-label', 'Acorde de Dó maior');
  chordNames.forEach(name => chordSelect.append(node('option', name)));
  const diagram = node('p', '', 'keys-note');
  const strip = node('div', undefined, 'keys-strip');
  const whiteKeys = [];
  for (let i = 0; i < 21; i++) {
    const octave = 3 + Math.floor(i / 7), step = i % 7, pitch = (octave + 1) * 12 + pitches[step];
    const key = button(notes[step], () => safeSound(pitch));
    key.setAttribute('aria-label', notes[step] + ' ' + octave); key.className = 'keys-white';
    strip.append(key); whiteKeys.push(key);
    if ([0,1,3,4,5].includes(step)) {
      const black = button('', () => safeSound(pitch + 1));
      black.setAttribute('aria-label', notes[step] + ' sustenido ' + octave); black.className = 'keys-black';
      black.style.left = ((i + 1) * 100 / 21) + '%'; strip.append(black);
    }
  }
  const hand = node('select'); hand.setAttribute('aria-label', 'Mãos da referência');
  ['Duas mãos','Mão direita','Mão esquerda'].forEach(label => hand.append(node('option', label)));
  const speed = node('select'); speed.setAttribute('aria-label', 'Velocidade da referência');
  [0.5,0.75,1,1.25].forEach(value => { const o = node('option', value + '×'); o.value = value; speed.append(o); });
  speed.value = 1;
  const loop = node('input'); loop.type = 'checkbox'; const loopLabel = node('label'); loopLabel.append(loop, ' Repetir');
  const segment = node('select'); segment.setAttribute('aria-label','Trecho do acorde');
  ['Acorde inteiro','Uma nota por vez'].forEach(label => segment.append(node('option',label)));
  function midi(index, base) { return base + pitches[index % 7] + Math.floor(index / 7) * 12; }
  function drawChord() {
    const index = chordSelect.selectedIndex;
    const triad = triads[index];
    // O diagrama começa no Dó3; escolhas altas precisam da oitava seguinte na direita.
    const letterNames = triad.map(value => notes[value % 7]);
    diagram.textContent = chordNames[index] + '\n' + letterNames.join(' · ') +
      '\nMão esquerda 5–3–1 · mão direita 1–3–5. Toque com conforto.';
    whiteKeys.forEach((key, position) => {
      key.classList.toggle('keys-left', hand.selectedIndex !== 1 && triad.includes(position));
      key.classList.toggle('keys-right', hand.selectedIndex !== 2 && triad.map(value => value + 7).includes(position));
    });
  }
  function stopReference() {
    clearTimeout(referenceTimer); sources.forEach(source => { try { source.stop(); } catch {} });
    playing = false; reference.textContent = 'Ouvir referência';
  }
  async function playChord() {
    const ctx = await context();
    if (!playing) return;
    const triad = triads[chordSelect.selectedIndex];
    const left = hand.selectedIndex !== 1, right = hand.selectedIndex !== 2, split = segment.selectedIndex === 1;
    await Promise.all(triad.flatMap(index => [left ? loadSample(midi(index,48)) : null,
      right ? loadSample(midi(index,60)) : null].filter(Boolean)));
    if (!playing) return;
    const time = ctx.currentTime + .04;
    const gap = 60 / count() / Number(speed.value);
    await Promise.all(triad.flatMap((index, i) => {
      const instant = time + (split ? i * gap : 0);
      return [left ? sample(midi(index,48),instant) : null,right ? sample(midi(index,60),instant) : null].filter(Boolean);
    }));
    if (playing) referenceTimer = setTimeout(() => {
      if (loop.checked) void playChord().catch(stopReference); else stopReference();
    }, Math.max(1100, 4000 * gap));
  }
  const reference = button('Ouvir referência', async () => {
    if (playing) { stopReference();return; }
    stopBookAudio?.();
    try { playing = true; reference.textContent = 'Pausar referência'; await playChord(); }
    catch { stopReference();status.textContent = 'Não foi possível reproduzir o som.'; }
  });
  for (const input of [chordSelect,hand]) input.addEventListener('change', drawChord);
  const refOptions = node('div', undefined, 'keys-grid');
  refOptions.append(chordSelect, hand, segment, speed, reference, loopLabel);
  const octaveLabels = node('div', undefined, 'keys-octaves');
  octaveLabels.append(node('small','Mão esquerda · região grave'),node('small','Mão direita · região aguda'));
  bank.append(node('h2','Banco de acordes de Dó maior'), node('p','Veja as teclas coloridas e ouça cada acorde. Esta é uma referência de montagem.'),
    refOptions, diagram, octaveLabels, strip);

  const delivery = node('section', undefined, 'item');
  const uploadTitle = node('input'); uploadTitle.id = 'keys-upload-title'; uploadTitle.maxLength = 150;
  const uploadLabel = node('label','Título da música ou do exercício'); uploadLabel.htmlFor = uploadTitle.id;
  const file = node('input'); file.type = 'file'; file.accept = 'video/*,audio/*'; file.id = 'keys-file';
  const fileLabel = node('label','Escolher vídeo ou áudio'); fileLabel.htmlFor = file.id;
  const question = node('textarea'); question.id = 'keys-question'; question.maxLength = 1000;
  const questionLabel = node('label','Dúvida ou observação'); questionLabel.htmlFor = question.id;
  const submit = button('Enviar gravação', async () => {
    const selected = file.files[0], title = uploadTitle.value.trim(), note = question.value.trim();
    if (!selected || !title) { status.textContent = 'Escolha um arquivo e informe o título.'; return; }
    const video = selected.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(selected.name);
    submit.disabled = true;
    let id;
    try {
      status.textContent = 'Enviando…';
      if (selected.size > 20 * 1024 * 1024) {
        if (!video || selected.size > 160 * 1024 * 1024) throw Error('Use vídeo de até 160 MB ou áudio de até 20 MB.');
        const start = await sendJson('entregas/iniciar', { person: member.id, fileName: selected.name,type:selected.type,size:selected.size,title,note });
        id = start.id;
        const parts = [];
        for (let i = 0; i * start.partSize < selected.size; i++) {
          const part = selected.slice(i * start.partSize,(i + 1) * start.partSize);
          parts.push(await request('entregas/' + id + '/parte?numero=' + (i + 1),part,'application/octet-stream'));
        }
        await sendJson('entregas/' + id + '/concluir',parts);
      } else {
        const data = new FormData();
        for (const [key,value] of Object.entries({ person:member.id,kind:video?'video':'audio',song:title,note,file:selected })) data.append(key,value);
        await request('entregas',data);
      }
      status.textContent = 'Gravação recebida pelo professor.';
      file.value = ''; question.value = ''; await history();
    } catch(error) {
      if (id) void request('entregas/' + id + '/cancelar', '').catch(() => {});
      status.textContent = error.message;
    } finally { submit.disabled = false; }
  });
  const ask = button('Enviar dúvida', async () => {
    const note = question.value.trim(), song = uploadTitle.value.trim();
    if (!note || !song) { status.textContent = 'Escreva sua dúvida e o título.'; return; }
    ask.disabled = true;
    try {
      await sendJson('duvidas',{ note,song,inbox:true });
      question.value = '';status.textContent = 'Dúvida recebida pelo professor.';await history();
    } catch(error) {status.textContent = error.message;} finally {ask.disabled = false;}
  });
  const previous = node('div',undefined,'keys-saved');
  async function history() {
    try {
      const { items } = await request('entregas?person=' + encodeURIComponent(member.id));
      previous.replaceChildren(...items.map(item => {
        const row = node('p');
        row.append(link(item.song + (item.feedback ? ' · Feedback disponível' : ' · Recebido'),'/verao/gravacao/' + item.id));
        return row;
      }));
    } catch(error) {status.textContent = error.message;}
  }
  delivery.append(node('h2','Entregas e dúvidas'),uploadLabel,uploadTitle,fileLabel,file,questionLabel,question,submit,ask,status,previous);

  root.append(back,hero,work,bank,delivery);
  refreshTasks();renderSongs();drawChord();void history();
  if (book) {
    const room = node('section',undefined,'item'), viewport = node('div',undefined,'keys-sheet');
    const page = node('div',undefined,'keys-page'), picture = node('img'); picture.alt = 'Partitura original do livro';
    const overlay = node('div',undefined,'keys-guide');
    page.append(picture,overlay);viewport.append(page);
    let current = practice.page, zoom = 100, showGuide = false;
    const pageNumber = node('input'); pageNumber.type = 'number';pageNumber.min = 1;pageNumber.max = 76;pageNumber.setAttribute('aria-label','Página do PDF');
    const go = n => {
      current = Math.min(76,Math.max(1,Math.floor(Number(n)||1)));
      pageNumber.value = current;picture.src = '/verao/livro/p' + current + '.webp';
      picture.alt = 'Partitura original, página ' + current + ' do PDF';
      overlay.replaceChildren();
      if (current === 53 && showGuide && guide) {
        void fetch('/verao/livro/guia-53.json').then(res => res.json()).then(notes => {
          if (current !== 53 || !showGuide) return;
          overlay.replaceChildren(...notes.map(([x,y,name,hand]) => {
            const marker = node('span',name); marker.style.left=x+'%';marker.style.top=y+'%';marker.dataset.hand=hand;
            return marker;
          }));
        }).catch(() => {});
      }
    };
    const zoomBy = change => {zoom=Math.max(100,Math.min(270,zoom+change));page.style.width=zoom+'%';};
    const bookTools = node('div',undefined,'keys-grid');
    bookTools.append(button('Anterior',()=>go(current-1)),pageNumber,button('Próxima',()=>go(current+1)),
      button('Salvar página atual',async()=>{try{await save('fv-keyboard-v1',{...practice,page:current});practice={...practice,page:current};status.textContent='Página salva.';}catch{}}),
      button('Diminuir zoom',()=>zoomBy(-25)),button('Aumentar zoom',()=>zoomBy(25)),
      button('Tela cheia',()=>{if(viewport.requestFullscreen)void viewport.requestFullscreen().catch(()=>{location.assign(picture.src);});else location.assign(picture.src);}));
    pageNumber.addEventListener('change',()=>go(pageNumber.value));
    if (tasks.some(task=>task.title === 'O Tamborzinho')) bookTools.append(button('O Tamborzinho · página impressa 56',()=>go(53)));
    if (guide) {
      const toggle=button('Ativar nomes das notas',()=>{showGuide=!showGuide;toggle.textContent=showGuide?'Ocultar nomes das notas':'Ativar nomes das notas';go(current);});
      bookTools.append(toggle);
    }
    const pageAudio = node('section', undefined, 'item');
    pageAudio.hidden = true;
    if (guide) {
      const right = [
        [[0,76],[1,72]],[[0,76],[1,72]],[[0,76],[.5,76],[1,77],[1.5,76]],[[0,74]],
        [[0,77],[1,74]],[[0,77],[1,74]],[[0,79],[.5,77],[1,76],[1.5,74]],[[0,76]],
        [[0,76],[1,72]],[[0,76],[1,72]],[[0,72],[.5,72],[1,74],[1.5,76]],[[0,77]],
        [[0,77],[1,74]],[[0,76],[1,72]],[[0,79],[.5,77],[1,76],[1.5,74]],[[0,72]],
      ];
      const bass = first => [[0,first],[.5,55],[1,55],[1.5,55]];
      const left = [
        bass(48),bass(48),bass(48),bass(47),bass(47),bass(47),bass(47),bass(48),
        [[0,55],[0,48]],[[0,55],[0,48]],[[0,48],[.5,48],[1,50],[1.5,52]],[[0,53]],
        [[0,57],[0,48]],[[0,55],[0,48]],[[0,55],[.5,53],[1,52],[1.5,50]],[[0,48]],
      ];
      const ranges = [[0,16],[0,5],[5,10],[10,16],[0,2]];
      const part = node('select');part.setAttribute('aria-label','Trecho do Tamborzinho');
      ['Peça na página','Primeira linha','Segunda linha','Terceira linha','Compassos 1 e 2'].forEach(title => part.append(node('option',title)));
      const layer = node('select');layer.setAttribute('aria-label','Mãos do Tamborzinho');
      ['Duas mãos','Mão direita','Mão esquerda'].forEach(title => layer.append(node('option',title)));
      const rate = node('select');rate.setAttribute('aria-label','Velocidade do Tamborzinho');
      [[0.5,'Metade da velocidade'],[0.75,'Mais devagar'],[1,'Velocidade normal']].forEach(([value,title])=>{
        const choice=node('option',title);choice.value=value;rate.append(choice);
      });
      rate.value=.75;
      const repeat=node('input');repeat.type='checkbox';const repeatLabel=node('label');repeatLabel.append(repeat,' Repetir trecho');
      let run = 0, running = false, timer;
      const stop = () => {
        run++;
        running=false;
        clearTimeout(timer);
        for(const source of sources)try{source.stop();}catch{}
        play.textContent='Ouvir trecho';
      };
      stopBookAudio=()=>{if(running)stop();};
      async function playPart(ticket) {
        const ctx=await context();
        const [start,end]=ranges[part.selectedIndex];
        const beatSeconds=60/count()/Number(rate.value);
        const events=[];
        for(let bar=start;bar<end;bar++){
          const groups=[layer.selectedIndex===2?[]:right[bar],layer.selectedIndex===1?[]:left[bar]];
          for(const [offset,midi] of groups.flat())events.push([((bar-start)*2+offset)*beatSeconds,midi]);
        }
        await Promise.all([...new Set(events.map(([,midi])=>midi))].map(loadSample));
        if(!running||run!==ticket)return;
        const startAt=ctx.currentTime+.05;
        await Promise.all(events.map(([seconds,midi])=>sample(midi,startAt+seconds,()=>running&&run===ticket)));
        if(running&&run===ticket)timer=setTimeout(()=>{
          if(repeat.checked)void playPart(ticket).catch(stop);else stop();
        },((end-start)*2*beatSeconds+.5)*1000);
      }
      const play=button('Ouvir trecho',async()=>{
        if(running){stop();return;}
        if(playing)stopReference();
        running=true;const ticket=++run;play.textContent='Pausar trecho';
        try{await playPart(ticket);}catch{stop();status.textContent='O áudio da referência não pôde ser reproduzido.';}
      });
      [part,layer,rate].forEach(control=>control.addEventListener('change',()=>stopBookAudio()));
      const options=node('div',undefined,'keys-grid');options.append(part,layer,rate,play,repeatLabel);
      pageAudio.append(node('h3','O Tamborzinho'),node('p','Escolha um trecho e a mão que quer ouvir. A referência segue a partitura da página.'),options);
      const updateAudio=()=>{pageAudio.hidden=current!==53;if(current!==53)stopBookAudio();};
      pageNumber.addEventListener('change',updateAudio);
      const watch=new MutationObserver(updateAudio);watch.observe(picture,{attributes:true,attributeFilter:['src']});
    }
    room.append(node('h2','Meu Livro'),node('p','Duas Mãozinhas no Teclado · Mário Mascarenhas'),
      bookTools,viewport,pageAudio,link('Abrir PDF original','/verao/livro/original.pdf'));
    root.insertBefore(room,delivery);go(current);
  }
})();
