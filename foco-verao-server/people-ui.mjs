import { MODULES, defaultPlan, validUser, hasPassword } from './accounts.mjs';

export function passwordForm(type) {
  const recovery = type === 'recovery';
  return '<section class="shell"><div class="hero"></div><div class="pad">' +
    '<small>MEU ESTÚDIO DE FÉRIAS</small><h1>' + (recovery ? 'Recuperar senha' : 'Primeiro acesso') +
    '</h1><p>Informe o login que você recebeu do professor.</p>' +
    '<form id="invite-form" data-type="' + type + '" hidden autocomplete="on">' +
    '<label for="user">Login</label><input required id="user" name="user" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="24">' +
    '<fieldset id="invite-passwords" hidden disabled><legend>Crie sua senha</legend>' +
    '<label for="password">Nova senha</label><input required id="password" name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password">' +
    '<small>Use pelo menos 8 caracteres.</small><label for="again">Confirme a senha</label>' +
    '<input required id="again" name="again" type="password" minlength="8" maxlength="128" autocomplete="new-password"></fieldset>' +
    '<button class="primary" id="invite-submit">Continuar</button></form>' +
    '<p id="invite-status" role="status" aria-live="polite">Abra o link individual do professor para continuar.</p>' +
    '<p><a href="/verao">Voltar ao login</a></p></div></section><script src="/verao/acesso.js" defer></script>';
}

function fields(escape, group, plan) {
  const options = Object.entries(MODULES).map(([id, label]) =>
    '<label class="choice"><input type="checkbox" name="module" value="' + id + '"' +
    (plan.modules.includes(id) ? ' checked' : '') + '> ' + label + '</label>').join('');
  return '<fieldset><legend>Módulos</legend>' + options + '</fieldset>' +
    '<div class="form-grid"><div><label for="minutes">Meta diária em minutos</label>' +
    '<input required id="minutes" name="minutes" type="number" min="1" max="180" value="' + plan.minutes +
    '"></div><div><label for="days">Meta de dias por semana</label><input required id="days" name="days" type="number" min="1" max="7" value="' +
    plan.days + '"></div></div>' +
    group.map((person, i) => '<fieldset><legend>' + escape(person.name || 'Aluno') + '</legend>' +
      '<label for="name' + i + '">Nome no painel</label><input required id="name' + i + '" name="name' + i + '" maxlength="80" value="' + escape(person.name) + '">' +
      '<label for="focus' + i + '">Foco do treino</label><input required id="focus' + i + '" name="focus' + i + '" maxlength="180" value="' + escape(person.focus) + '">' +
      '<label for="steps' + i + '">Orientações, uma por linha</label><textarea required id="steps' + i + '" name="steps' + i + '" maxlength="5610" rows="4">' +
      escape(person.steps?.join('\n')) + '</textarea>' +
      '<label for="vocalize' + i + '">Orientação para os vocalizes</label>' +
      '<textarea id="vocalize' + i + '" name="vocalize' + i + '" maxlength="700" rows="3">' +
      escape(person.vocalizeNote) + '</textarea>' +
      '<label for="artists' + i + '">Sugestões de artistas, um por linha</label>' +
      '<textarea id="artists' + i + '" name="artists' + i + '" maxlength="1220" rows="3">' +
      escape(person.artists?.join('\n')) + '</textarea>' +
      '<label for="keyboard' + i + '">Orientações de teclado ou piano</label><textarea id="keyboard' + i +
      '" name="keyboard' + i + '" maxlength="3000" rows="4">' + escape(person.keyboard?.note) + '</textarea>' +
      '<label for="tasks' + i + '">Tarefas de teclado, uma por linha</label><small>Formato: título | orientação | BPM opcional.</small>' +
      '<textarea id="tasks' + i + '" name="tasks' + i + '" maxlength="7000" rows="4">' +
      escape(person.keyboard?.tasks?.map(task => [task.title, task.note, task.bpm].filter(Boolean).join(' | ')).join('\n')) + '</textarea>' +
      '<label class="choice"><input type="checkbox" name="book' + i + '" value="yes"' +
      (person.keyboard?.book ? ' checked' : '') + '> Habilitar livro privado quando autorizado</label>' +
      '<label for="songs' + i + '">Repertório indicado, uma música por linha</label><small>Para incluir um vídeo, use Nome da música | link do YouTube.</small>' +
      '<textarea id="songs' + i + '" name="songs' + i + '" maxlength="6000" rows="4">' +
      escape(person.repertoire?.map(song => song.title + (song.url ? ' | ' + song.url : '')).join('\n')) +
      '</textarea><label class="choice"><input type="checkbox" name="priority' + i + '" value="yes"' +
      (person.prioritySong ? ' checked' : '') + '> Usar a primeira música indicada no repertório inicial do aluno</label></fieldset>').join('');
}

export function teacherPeople(escape, row, names, notice = '', challenge = null) {
  const rows = names.map(user => '<option value="' + escape(user) + '"' + (row?.user === user ? ' selected' : '') +
    '>' + escape(user) + '</option>').join('');
  const select = '<form method="get" action="/verao/professor"><label for="student-select">Selecionar acesso</label><select id="student-select" name="aluno">' +
    rows + '</select> <button>Ver entregas</button></form>';
  const url = '/verao/professor/alunos';
  if (notice || challenge) {
    const activation = challenge?.type === 'activation';
    const title = activation ? 'Link de primeiro acesso' : 'Link de recuperação';
    const href = challenge ? 'https://escola.focoemcanto.com/verao/' + (activation ? 'ativar' : 'recuperar') +
      '#convite=' + challenge.token : '';
    const content = challenge ? '<h2>' + title + '</h2><p>Login <strong>' + escape(row.user) + '</strong></p>' +
      '<p><a class="cta" id="individual-link" href="' + escape(href) + '">Abrir link individual</a></p>' +
      '<p class="access-code">' + escape(href) + '</p><p>Válido até ' +
      escape(new Date(challenge.expires).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })) +
      ', horário da Bahia. Envie o link e o login em particular. O link serve para definir a senha uma vez.</p>' :
      '<p role="status">' + escape(notice) + '</p>';
    return '<section class="item">' + content + '<p><a href="/verao/professor' + (row ? '?aluno=' + encodeURIComponent(row.user) : '') + '">Voltar às entregas</a></p></section>';
  }
  const accessState = row ? '<p><strong>Situação do acesso</strong> · ' +
    (hasPassword(row) ? 'Ativado' : 'Aguardando primeiro acesso') + '</p>' : '';
  return '<section class="item"><h2>Alunos</h2>' + accessState + select + '<details><summary>Pré-cadastrar aluno</summary>' +
    '<form method="post" action="' + url + '/criar"><label for="new-user">Login do aluno</label>' +
    '<input id="new-user" name="user" required pattern="[a-z0-9](?:[a-z0-9]|-){2,23}" maxlength="24" autocapitalize="none">' +
    '<small>Use de 3 a 24 caracteres, entre letras minúsculas, números e hífen.</small>' +
    fields(escape, [{}], defaultPlan()).replace(/(id|for)="(minutes|days|name0|focus0|steps0|vocalize0|artists0|keyboard0|tasks0|songs0)"/g, '$1="new-$2"') +
    '<button class="primary">Cadastrar e gerar link</button></form></details>' +
    (row ? '<details><summary>Personalizar ' + escape(row.group.map(person => person.name).join(' e ')) + '</summary>' +
      '<form method="post" action="' + url + '/editar"><input type="hidden" name="user" value="' + escape(row.user) + '">' +
      fields(escape, row.group, row.plan || defaultPlan()) + '<button class="primary">Salvar personalização</button></form></details>' +
      '<form method="post" action="' + url + '/convite"><input type="hidden" name="user" value="' + escape(row.user) + '">' +
      '<button class="secondary">Gerar link de acesso ou recuperação</button></form>' : '') + '</section>';
}

function parseRepertoire(raw) {
  const lines = raw.trim().split(/\r?\n/).filter(line => line.trim());
  if (lines.length > 25) throw Error('Use até 25 músicas por aluno.');
  return lines.map(line => {
    const [title, link, extra] = line.split('|').map(value => value.trim());
    if (!title || title.length > 200 || extra !== undefined) throw Error('Verifique o nome de cada música.');
    let url = '';
    if (link) {
      let parsed;
      try { parsed = new URL(link); } catch { throw Error('Verifique o link do YouTube.'); }
      const host = parsed.hostname.toLowerCase();
      const video = host === 'youtu.be' ? parsed.pathname.slice(1) :
        ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host) ?
          parsed.searchParams.get('v') || parsed.pathname.match(/^\/(?:shorts|embed)\/([\w-]+)$/)?.[1] : '';
      if (parsed.protocol !== 'https:' || !/^[\w-]{11}$/.test(video || '')) throw Error('Use um link válido do YouTube.');
      url = 'https://www.youtube.com/watch?v=' + video;
    }
    return { title, url };
  });
}

export function readPeopleForm(form, current) {
  const user = String(form.get('user') || '').trim().toLowerCase();
  if (!validUser(user)) throw Error('Use de 3 a 24 caracteres no login.');
  const modules = [...new Set(form.getAll('module').filter(key => Object.hasOwn(MODULES, key)))];
  const minutes = Number(form.get('minutes'));
  const days = Number(form.get('days'));
  if (!modules.length || !Number.isInteger(minutes) || minutes < 1 || minutes > 180 ||
      !Number.isInteger(days) || days < 1 || days > 7) throw Error('Escolha os módulos e verifique as metas.');
  const group = (current?.group || [{ id: user }]).map((person, i) => {
    const name = String(form.get('name' + i) || '').trim();
    const focus = String(form.get('focus' + i) || '').trim();
    const steps = String(form.get('steps' + i) || '').trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!name || name.length > 80 || !focus || focus.length > 180 || !steps.length ||
        steps.length > 8 || steps.some(step => step.length > 700)) throw Error('Preencha o nome, o foco e até oito orientações por aluno.');
    const vocalizeNote = String(form.get('vocalize' + i) || '').trim();
    const artists = [...new Set(String(form.get('artists' + i) || '').split(/\r?\n/)
      .map(artist => artist.trim()).filter(Boolean))];
    if (vocalizeNote.length > 700 || artists.length > 12 || artists.some(artist => artist.length > 100)) {
      throw Error('Revise a orientação de vocalizes e as sugestões de artistas.');
    }
    const note = String(form.get('keyboard' + i) || '').trim();
    const taskLines = String(form.get('tasks' + i) || '').trim().split(/\r?\n/).filter(line => line.trim());
    if (note.length > 3000 || taskLines.length > 24) throw Error('Revise as tarefas de teclado.');
    const tasks = taskLines.map(line => {
      const [title, guidance = '', pulse = '', extra] = line.split('|').map(field => field.trim());
      const bpm = pulse ? Number(pulse) : null;
      if (!title || title.length > 150 || guidance.length > 700 || extra !== undefined ||
          (bpm !== null && (!Number.isInteger(bpm) || bpm < 30 || bpm > 240))) throw Error('Revise o título, a orientação ou o BPM das tarefas.');
      return { title, note: guidance, bpm };
    });
    const keyboard = { note, tasks, book: form.get('book' + i) === 'yes' };
    return { ...person, name, focus, steps, vocalizeNote, artists, keyboard, prioritySong: form.get('priority' + i) === 'yes',
      repertoire: parseRepertoire(String(form.get('songs' + i) || '')) };
  });
  return { user, group, plan: { modules, minutes, days } };
}
