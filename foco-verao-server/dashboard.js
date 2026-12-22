(() => {
  const plan = window.focoVeraoPlan;
  const group = window.focoVeraoGroup;
  const byId = id => document.getElementById(id);
  const bell = document.querySelector('.premium-bell');
  const profile = byId('home-profile');
  const notices = byId('home-notices');
  const noticeList = byId('home-notice-list');
  let revision = '';
  let inbox = { items: [], unread: 0 };
  let refresh = null;

  function node(tag, text, className) {
    const result = document.createElement(tag);
    if (text !== undefined) result.textContent = text;
    if (className) result.className = className;
    return result;
  }

  async function api(endpoint, body) {
    const res = await fetch('/verao/api/' + endpoint, body === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status === 401) {
      location.assign('/verao');
      throw Error('Sessão encerrada.');
    }
    if (res.status === 304 || res.status === 204) return null;
    if (!res.ok) throw Error('Não foi possível atualizar. Tente novamente.');
    return res.json();
  }

  const duration = ms => {
    const seconds = Math.floor(ms / 1000);
    if (seconds < 60) return seconds + ' s';
    const minutes = Math.floor(seconds / 60);
    return minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + ' h ' + minutes % 60 + ' min';
  };

  function describe(item) {
    if (item.type === 'delivery') return (item.kind === 'video' ? 'Vídeo' : 'Áudio') + ' enviado · ' + item.song;
    if (item.type === 'question') return 'Dúvida enviada · ' + item.song;
    if (item.type === 'feedback') return 'Feedback do professor · ' + item.song;
    const topics = [
      item.body && (item.body + (item.body === 1 ? ' movimento' : ' movimentos')),
      item.breath && (item.breath + ' de respiração'),
      item.keyboard && 'Teclado',
      item.guitar && 'Violão',
      item.vocals && (item.vocals + (item.vocals === 1 ? ' vocalize' : ' vocalizes')),
    ].filter(Boolean);
    return [duration(item.ms) + ' de prática', ...topics, ...(item.songs || [])].join(' · ');
  }

  function activityLine(text, details, date, link) {
    const line = node(link ? 'a' : 'div', undefined, 'fv-activity');
    if (link) line.href = '/verao/gravacao/' + encodeURIComponent(link);
    line.append(node('strong', text), node('span', [details, date].filter(Boolean).join(' · ')));
    return line;
  }

  function applyGoals() {
    const daily = byId('homeprogress');
    if (daily) daily.textContent = daily.textContent.replace('/ 30 min', '/ ' + plan.minutes + ' min');
    const week = byId('home-week');
    if (week) week.textContent = week.textContent.replace('de 5 dias', 'de ' + plan.days + ' dias');
    const bar = byId('homebar');
    if (bar) bar.max = plan.minutes;
    const ring = byId('home-ring');
    if (ring && bar) ring.style.setProperty('--pct', Math.min(100, bar.value / plan.minutes * 100) + '%');
    if (group.length === 1) document.querySelector('.premium-daily small').textContent = 'Prática vocal';
  }

  function renderProfile(data, target) {
    target.replaceChildren();
    const metrics = node('div', undefined, 'fv-metrics');
    for (const [label, value] of [
      ['Tempo estudado', duration(data.totalMs)], ['Dias de prática', data.practiceDays],
      ['Exercícios concluídos', data.exerciseCount], ['Gravações enviadas', data.recordingCount],
      ['Músicas estudadas', data.songCount],
    ]) {
      const tile = node('div', undefined, 'fv-metric');
      tile.append(node('strong', String(value)), node('span', label));
      metrics.append(tile);
    }
    const goals = node('div', undefined, 'fv-profile-goals');
    goals.append(node('h3', 'Minhas metas'));
    for (const [label, value, max, text] of [
      ['Hoje', Math.floor(data.todayMs / 60_000), data.plan.minutes, duration(data.todayMs) + ' de ' + data.plan.minutes + ' min'],
      ['Nesta semana', data.weekDays, data.plan.days, data.weekDays + ' de ' + data.plan.days + ' dias'],
    ]) {
      const bar = node('progress');
      bar.max = max;
      bar.value = value;
      bar.setAttribute('aria-label', label);
      goals.append(node('p', label + ' · ' + text), bar);
    }
    const history = node('div', undefined, 'fv-profile-history');
    history.append(node('h3', 'Histórico de atividades'));
    if (!data.activity.length) history.append(node('p', 'Sua primeira prática vai aparecer aqui.'));
    for (const item of data.activity) {
      history.append(activityLine(describe(item), item.person,
        item.undated ? '' : new Date(item.at).toLocaleDateString('pt-BR', { timeZone: 'America/Bahia' }), item.id));
    }
    target.append(metrics, goals, history);
  }

  function badge() {
    const count = inbox.unread;
    bell.setAttribute('aria-label', count ? 'Avisos, ' + count + ' não lidos' : 'Avisos');
    let marker = bell.querySelector('.premium-notice-badge');
    if (!marker) {
      marker = node('span', '', 'premium-notice-badge');
      marker.setAttribute('aria-hidden', 'true');
      bell.append(marker);
    }
    marker.textContent = count > 99 ? '99+' : String(count);
    marker.hidden = !count;
  }

  function renderInbox() {
    noticeList.replaceChildren();
    if (!inbox.items.length) noticeList.append(node('p', 'Você ainda não tem avisos.'));
    for (const item of inbox.items) {
      const link = activityLine(item.title, [item.person, item.song].filter(Boolean).join(' · '),
        item.undated ? '' : new Date(item.at).toLocaleDateString('pt-BR', { timeZone: 'America/Bahia' }), item.recording);
      link.href += '?aviso=' + encodeURIComponent(item.key);
      if (!item.read) {
        link.classList.add('fv-unread');
        link.addEventListener('click', async event => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          try { await api('avisos/lidos', { keys: [item.key] }); } catch {}
          location.assign(link.href);
        });
      }
      noticeList.append(link);
    }
    if (inbox.unread) {
      const read = node('button', 'Marcar todos como lidos', 'secondary');
      read.type = 'button';
      read.addEventListener('click', async () => {
        read.disabled = true;
        try {
          await api('avisos/lidos', { keys: inbox.items.filter(item => !item.read).map(item => item.key) });
          revision = '';
          await refreshInbox();
        } catch (error) {
          noticeList.prepend(node('p', error.message));
          read.disabled = false;
        }
      });
      noticeList.prepend(read);
    }
  }

  function refreshInbox() {
    if (refresh) return refresh;
    refresh = api('avisos?versao=' + encodeURIComponent(revision)).then(data => {
      if (data) {
        inbox = data;
        revision = data.revision;
      }
      badge();
      if (notices.open) renderInbox();
    }).finally(() => { refresh = null; });
    return refresh;
  }

  window.openHomeProfile = async () => {
    const title = profile.querySelector('h2');
    title.textContent = 'Meu Perfil';
    let target = byId('fv-profile-content');
    if (!target) {
      target = node('div');
      target.id = 'fv-profile-content';
      target.setAttribute('aria-live', 'polite');
      profile.querySelectorAll('#profile-progress, #profile-week').forEach(item => { item.hidden = true; });
      title.after(node('p', group.map(person => person.name).join(' e ')), target);
    }
    if (!profile.open) profile.showModal();
    target.replaceChildren(node('p', 'Carregando seu progresso…'));
    try { renderProfile(await api('perfil'), target); }
    catch (error) { target.replaceChildren(node('p', error.message)); }
  };

  window.openNotices = async () => {
    if (!notices.open) notices.showModal();
    renderInbox();
    try { await refreshInbox(); }
    catch (error) { noticeList.prepend(node('p', error.message)); }
  };

  const hide = selector => document.querySelectorAll(selector).forEach(el => { el.hidden = true; });
  const guitar = plan.modules.includes('guitar');
  const keyboard = plan.modules.includes('keyboard');
  const voice = plan.modules.some(key => ['body', 'breath', 'vocals', 'songs'].includes(key));
  const keyboardHref = () => location.assign('/verao/meu-teclado');
  if (!guitar) {
    if (!plan.modules.some(key => ['body', 'breath', 'vocals'].includes(key))) hide('.card-lab, .premium-dock button:nth-child(3)');
    if (!plan.modules.includes('songs') && !keyboard) hide('.card-guitar, .card-notes, .premium-dock button:nth-child(2), .premium-dock button:nth-child(4)');
  }
  if (keyboard) {
    const cards = document.querySelector('.premium-cards');
    const existing = cards.querySelector('.card-guitar');
    const card = voice ? existing.cloneNode(true) : existing;
    if (voice) cards.append(card);
    card.classList.add('card-keyboard');
    card.querySelector('strong').textContent = voice ? 'Meu Piano' : 'Meu Teclado';
    card.querySelector('small').textContent = 'Piano, acordes e músicas';
    card.querySelector('svg').innerHTML = '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M7 6v12m5-12v12m5-12v12M5 7v5m5-5v5m5-5v5m5-5v5"/>';
    card.setAttribute('style','background:linear-gradient(120deg,#143a35,#275951);');
    card.onclick = keyboardHref;
    if (!voice) {
      hide('.card-voice,.card-notes,.premium-dock button:nth-child(3),.premium-dock button:nth-child(4)');
      const item = document.querySelector('.premium-dock button:nth-child(2)');
      if (item) { item.onclick = keyboardHref; item.lastChild.textContent = 'Teclado'; }
      document.querySelector('.premium-continue').onclick = keyboardHref;
    }
  }
  const css = document.createElement('style');
  css.textContent = `
    #home [hidden]{display:none!important}
    #home-profile,#home-notices{max-height:84dvh;overflow:auto}
    .fv-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:16px 0}
    .fv-metric,.fv-profile-goals{border:1px solid #f4cf7855;border-radius:14px;padding:12px;background:#ffffff0b}
    .fv-metric strong,.fv-metric span{display:block}
    .fv-metric strong{font-size:1.25rem;color:#f4cf78}
    .fv-metric span,.fv-activity span{font-size:.875rem}
    .fv-profile-goals h3,.fv-profile-history h3{margin:3px 0 10px}
    .fv-profile-goals p{margin:9px 0 4px}
    .fv-profile-history{margin:16px 0}
    .fv-activity{display:grid;gap:4px;padding:11px 0;border-bottom:1px solid #ffffff30;color:inherit;overflow-wrap:anywhere}
    a.fv-activity{color:#f4cf78}
    .fv-unread{border-inline-start:3px solid #f4cf78;padding-inline-start:9px}
    .premium-bell{position:relative}
    .premium-notice-badge{position:absolute;right:-4px;top:-5px;min-width:19px;height:19px;padding:1px 3px;background:#f4cf78;color:#143229;border-radius:12px;font:700 11px/17px system-ui}
    .premium-notice-badge[hidden]{display:none!important}
  `;
  document.head.append(css);
  const oldRefreshHome = window.refreshHome;
  window.refreshHome = () => { oldRefreshHome(); applyGoals(); badge(); };
  applyGoals();
  const refreshVisible = () => {
    if (!document.hidden) {
      applyGoals();
      void refreshInbox().catch(() => {});
    }
  };
  document.addEventListener('visibilitychange', refreshVisible);
  window.addEventListener('pageshow', refreshVisible);
  setInterval(refreshVisible, 120_000);
  if (new URLSearchParams(location.search).get('painel') === 'avisos') void window.openNotices();
  else refreshVisible();
})();
