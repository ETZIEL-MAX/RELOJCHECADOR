// Cuenta del dueño: registro, confirmación de correo, entrar, equipos y baja. Todo con textContent (sin innerHTML).
const app = document.getElementById('app');
const topActions = document.getElementById('top-actions');

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) if (child != null && child !== false) el.append(child);
  return el;
}

async function call(path, body) {
  const response = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json', 'x-relo': '1' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'Algo salió mal. Intenta de nuevo.'), { status: response.status });
  return data;
}

function render(...nodes) { app.replaceChildren(...nodes); }
function field(label, name, type = 'text', attrs = {}) {
  const id = `f-${name}`;
  return [h('label', { for: id }, label), h('input', { id, name, type, required: true, autocomplete: attrs.autocomplete, ...attrs })];
}
const message = () => h('div', { class: 'msg', hidden: true });
function show(box, text, ok = false) { box.hidden = false; box.className = `msg ${ok ? 'ok' : 'err'}`; box.textContent = text; }
function form(onSubmit, fields, button, box) {
  const submit = h('button', { class: 'btn orange', type: 'submit' }, button);
  const el = h('form', { novalidate: true }, ...fields, box, h('div', { class: 'form-actions' }, submit));
  el.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true; box.hidden = true;
    try { await onSubmit(Object.fromEntries(new FormData(el))); } catch (error) { show(box, error.message); } finally { submit.disabled = false; }
  });
  return el;
}
const link = (text, go) => h('button', { class: 'link', type: 'button', onclick: go }, text);

function setTop(loggedIn) {
  topActions.replaceChildren(loggedIn ? h('button', { class: 'btn ghost small', onclick: async () => { await call('/api/logout', {}); location.hash = ''; start(); } }, 'Salir') : h('a', { class: 'btn ghost small', href: '/' }, 'Inicio'));
}

// ---- Pantallas ----
function loginView(notice) {
  setTop(false);
  const box = message();
  if (notice) show(box, notice, true);
  render(
    h('h1', {}, 'Entrar'), h('p', {}, 'Con el correo con el que creaste tu empresa.'),
    form(async (v) => { await call('/api/login', v); await dashboard(); },
      [...field('Correo', 'email', 'email', { autocomplete: 'email' }), ...field('Contraseña', 'password', 'password', { autocomplete: 'current-password' })], 'Entrar', box),
    h('div', { class: 'form-actions' }, link('Olvidé mi contraseña', forgotView), link('Crear mi empresa', registerView)),
  );
}

function registerView() {
  setTop(false);
  const box = message();
  render(
    h('h1', {}, 'Crea tu empresa'), h('p', {}, 'Te mandamos un correo para confirmar. Al abrirlo, creamos tu empresa y te damos su contraseña.'),
    form(async (v) => {
      await call('/api/registro', { ...v, acepto: v.acepto === 'si' });
      render(h('h1', {}, 'Revisa tu correo'), h('p', {}, `Te mandamos un enlace a ${v.email}. Ábrelo para terminar (vale 24 horas). Si no llega, revisa la carpeta de spam.`), link('Volver', loginView));
    }, [...field('Nombre de tu empresa', 'empresa', 'text', { autocomplete: 'organization', maxlength: 80 }), ...field('Correo', 'email', 'email', { autocomplete: 'email' }), ...field('Contraseña (mínimo 10 caracteres)', 'password', 'password', { autocomplete: 'new-password', minlength: 10 }), h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'acepto', value: 'si' }), h('span', {}, 'Leí el ', h('a', { href: '/privacidad', target: '_blank', rel: 'noopener' }, 'aviso de privacidad'), ' y estoy de acuerdo.'))], 'Crear mi empresa', box),
    h('div', { class: 'form-actions' }, link('Ya tengo cuenta', loginView)),
  );
}

function forgotView() {
  setTop(false);
  const box = message();
  render(
    h('h1', {}, 'Cambiar contraseña'), h('p', {}, 'Escribe tu correo y te mandamos un enlace.'),
    form(async (v) => { await call('/api/olvide', v); show(box, 'Si ese correo tiene cuenta, te mandamos un enlace.', true); }, field('Correo', 'email', 'email', { autocomplete: 'email' }), 'Mandar enlace', box),
    h('div', { class: 'form-actions' }, link('Volver', loginView)),
  );
}

function resetView(token) {
  setTop(false);
  const box = message();
  render(
    h('h1', {}, 'Contraseña nueva'),
    form(async (v) => { await call('/api/restablecer', { token, password: v.password }); history.replaceState(null, '', '/cuenta'); loginView('Listo. Ya puedes entrar con tu contraseña nueva.'); },
      field('Contraseña nueva (mínimo 10 caracteres)', 'password', 'password', { autocomplete: 'new-password', minlength: 10 }), 'Guardar', box),
  );
}

async function verifyView(token) {
  setTop(false);
  render(h('h1', {}, 'Confirmando…'));
  try {
    const result = await call('/api/verificar', { token });
    history.replaceState(null, '', '/cuenta');
    render(
      h('h1', {}, '¡Listo!'),
      h('p', {}, 'Tu correo quedó confirmado y creamos tu empresa. Estos son los datos que piden las apps (Nóminas y Checador) la primera vez que las abres:'),
      keyBox('Empresa', result.empresa), result.clave ? keyBox('Contraseña de la empresa', result.clave) : null,
      h('div', { class: 'msg ok' }, 'Guarda la contraseña ahora. Si la pierdes puedes generar otra desde tu cuenta.'),
      h('div', { class: 'form-actions' }, h('button', { class: 'btn orange', onclick: () => loginView() }, 'Entrar a mi cuenta')),
    );
  } catch (error) {
    render(h('h1', {}, 'Enlace no válido'), h('p', {}, error.message), link('Ir a entrar', loginView));
  }
}
const keyBox = (label, value) => h('div', { class: 'keybox' }, h('span', { class: 'mono' }, label), h('b', {}, value));

async function dashboard() {
  setTop(true);
  app.classList.add('big');
  let me;
  try { me = await call('/api/yo'); } catch { app.classList.remove('big'); return loginView(); }
  const company = me.empresa;
  const box = message();
  if (!company) {
    app.classList.remove('big');
    return render(
      h('h1', {}, 'Sin empresa'), h('p', {}, `Sesión de ${me.email}. Tu cuenta no tiene una empresa activa. Crea una para recibir sus datos.`),
      form(async (v) => { const r = await call('/api/empresa', { nombre: v.nombre }); await dashboard(); const note = h('div', { class: 'msg ok' }, `Empresa creada: ${r.empresa}. Contraseña: ${r.clave}. Guárdala ahora.`); app.prepend(note); }, field('Nombre de tu empresa', 'nombre', 'text', { maxlength: 80 }), 'Crear empresa', box),
    );
  }
  const keyOut = h('div');
  const rows = company.equipos.length
    ? company.equipos.map((d) => h('tr', {}, h('td', {}, d.nombre), h('td', {}, { servidor: 'Nóminas (servidor)', rh: 'RH', telefono: 'Celular', tablet: 'Tablet' }[d.rol] ?? d.rol), h('td', {}, d.ip),
      h('td', {}, h('button', { class: 'link', onclick: async () => { if (confirm(`¿Dar de baja "${d.nombre}"? Dejará de tener acceso.`)) { await call('/api/revocar', { id: d.id }); await dashboard(); } } }, 'Dar de baja'))))
    : [h('tr', {}, h('td', { colspan: 4 }, 'Todavía no hay equipos. Abre la app Nóminas en una tablet o PC y registra la empresa.'))];
  const danger = message();
  render(
    h('h1', {}, company.nombre), h('p', {}, `Cuenta: ${me.email}`),
    keyBox('Empresa (la piden las apps)', company.empresa),
    h('p', {}, `Servidor de nóminas: ${company.servidor ? 'conectado' : 'aún sin registrar'}.`),
    h('div', { class: 'form-actions' }, h('button', { class: 'btn small', onclick: async () => { if (confirm('Esto cambia la contraseña que piden las apps al registrar equipos nuevos. ¿Continuar?')) { const r = await call('/api/clave', {}); keyOut.replaceChildren(keyBox('Contraseña nueva de la empresa', r.clave)); } } }, 'Generar contraseña de empresa nueva')),
    keyOut,
    h('h2', {}, 'Equipos'),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Nombre'), h('th', {}, 'Tipo'), h('th', {}, 'Dirección'), h('th', {}))), h('tbody', {}, ...rows)),
    h('div', { class: 'danger' }, h('h2', {}, 'Dar de baja la empresa'),
      h('p', {}, 'Quita a todos los equipos de la VPN y libera tu red. Los datos de nómina se quedan en tu tablet o PC hasta que decidas borrarlos. Esto no se puede deshacer.'),
      form(async (v) => { await call('/api/baja', v); await dashboard(); }, [...field(`Escribe el identificador: ${company.empresa}`, 'empresa', 'text', { autocomplete: 'off' }), ...field('Tu contraseña de la cuenta', 'password', 'password', { autocomplete: 'current-password' })], 'Dar de baja mi empresa', danger)),
  );
  document.querySelector('.danger .btn')?.classList.replace('orange', 'red');
}

async function start() {
  app.classList.remove('big');
  const hash = location.hash.replace(/^#/, '');
  const [kind, token] = hash.split('=');
  if (kind === 'verificar' && token) return verifyView(token);
  if (kind === 'restablecer' && token) return resetView(token);
  if (hash === 'registro') return registerView();
  try { await call('/api/yo'); return dashboard(); } catch { return loginView(); }
}
addEventListener('hashchange', start);
start();
