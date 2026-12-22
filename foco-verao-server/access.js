(() => {
  const form = document.getElementById('invite-form');
  const status = document.getElementById('invite-status');
  const login = document.getElementById('user');
  const secret = document.getElementById('invite-passwords');
  const password = document.getElementById('password');
  const confirmation = document.getElementById('again');
  const submit = document.getElementById('invite-submit');
  const token = new URLSearchParams(location.hash.slice(1)).get('convite');
  let authorized = null;
  if (!/^[a-f0-9]{64}$/.test(token || '')) {
    status.textContent = 'Abra o link individual enviado pelo professor. Se você já criou sua senha, entre pelo login.';
    return;
  }
  form.hidden = false;

  function reset() {
    authorized = null;
    secret.hidden = true;
    secret.disabled = true;
    password.value = '';
    confirmation.value = '';
    submit.textContent = 'Continuar';
    status.textContent = '';
  }
  login.addEventListener('input', reset);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const user = login.value.trim().toLowerCase();
    if (!user || submit.disabled) return;
    const save = authorized === user;
    if (save && password.value !== confirmation.value) {
      status.textContent = 'As duas senhas precisam ser iguais.';
      confirmation.focus();
      return;
    }
    submit.disabled = true;
    login.readOnly = true;
    status.textContent = '';
    try {
      const data = { user, token, type: form.dataset.type };
      if (save) data.password = password.value;
      const res = await fetch('/verao/convite/' + (save ? 'salvar' : 'validar'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error || 'Tente novamente.');
      if (save) {
        history.replaceState(null, '', location.pathname);
        location.replace('/verao/');
        return;
      }
      authorized = user;
      secret.disabled = false;
      secret.hidden = false;
      submit.textContent = 'Salvar senha e entrar';
      status.textContent = 'Login confirmado. Agora escolha e confirme sua senha.';
      password.focus();
    } catch (error) {
      let hint = 'Confira sua conexão e tente novamente.';
      if (error instanceof Error && error.name !== 'TypeError' && error.name !== 'SyntaxError') hint = error.message;
      status.textContent = hint;
    } finally {
      submit.disabled = false;
      login.readOnly = false;
    }
  });
})();
