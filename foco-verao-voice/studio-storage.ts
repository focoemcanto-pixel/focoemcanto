type Entry = { revision: number; value: string };
type StudioWindow = Window & { focoVeraoState?: Record<string, Entry> };
const online = location.hostname === 'escola.focoemcanto.com' && location.pathname.startsWith('/verao/');
const entries = (window as StudioWindow).focoVeraoState ?? {};
const pending = new Map<string, string>();
let saving = false;
let failed = false;

function setStatus(message: string) {
  window.dispatchEvent(new CustomEvent('foco-verao-save', { detail: message }));
}

export async function flushStudio() {
  if (saving || !pending.size || failed) return;
  saving = true;
  try {
    while (pending.size) {
      const first = pending.keys().next().value!;
      const [, scope] = /^fv-profile:([^:]+):/.exec(first)!;
      const prefix = 'fv-profile:' + scope + ':';
      const submitted = [...pending].filter(([key]) => key.startsWith(prefix)).slice(0, 5);
      const patch = Object.fromEntries(submitted.map(([key, value]) =>
        [key.slice(prefix.length), { revision: entries[key]?.revision ?? 0, value }]));
      const res = await fetch('/verao/api/progresso', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ scope, entries: patch }),
      });
      if (res.status === 409) {
        failed = true;
        setStatus('Este treino foi atualizado em outra aba ou aparelho. Reabra a página para carregar a versão salva.');
        return;
      }
      if (!res.ok) throw Error();
      const { updated } = await res.json();
      for (const [key, value] of submitted) {
        entries[key] = updated[key.slice(prefix.length)];
        if (pending.get(key) === value) pending.delete(key);
      }
    }
    setStatus('');
  } catch {
    setStatus('Alterações aguardando sincronização. Volte a esta página com conexão para tentar de novo.');
  } finally {
    saving = false;
  }
}

if (online) {
  window.addEventListener('online', flushStudio);
  window.addEventListener('pageshow', flushStudio);
}

export const studioStorage = {
  getItem(key: string) {
    if (!online) return localStorage.getItem(key);
    return pending.get(key) ?? entries[key]?.value ?? null;
  },
  setItem(key: string, value: string) {
    if (!online) {
      localStorage.setItem(key, value);
      return;
    }
    if (failed) throw Error('O treino foi atualizado em outro aparelho.');
    if (!pending.has(key) && entries[key]?.value === value) return;
    pending.set(key, value);
    queueMicrotask(flushStudio);
  },
};
