'use strict';
const $ = (s, r = document) => r.querySelector(s);
const J = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } }
};
let csrf = '';
let currentUser = null;
async function api(action, options = {}) {
  const headers = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.method && options.method !== 'GET') headers['X-CSRF-Token'] = csrf;
  let response;
  try {
    response = await fetch(`api.php?action=${encodeURIComponent(action)}`, {
      method: options.method || 'GET',
      credentials: 'same-origin',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
  } catch {
    throw new Error('Unable to reach the server. Open TrustGuard through XAMPP or a PHP web server, not as a file.');
  }
  let data;
  try { data = await response.json(); } catch { throw new Error('The server returned an invalid response. Check the PHP error log.'); }
  if (!response.ok) {
    if (response.status === 401 && currentUser) {
      currentUser = null;
      S.deploys = [];
      render();
    }
    throw new Error(data.error || `Request failed (${response.status}).`);
  }
  return data;
}
// h(tag, attrs, ...children): builds DOM with textContent only, so user input can never inject HTML.
const h = (t, a, ...k) => {
  const e = document.createElement(t);
  for (const [n, v] of Object.entries(a || {})) {
    if (n.startsWith('on')) e.addEventListener(n.slice(2), v);
    else if (v === true) e.setAttribute(n, '');
    else if (v !== false && v != null) e.setAttribute(n, v);
  }
  e.append(...k.flat().filter(c => c != null && c !== false));
  return e;
};
const LOADED = Date.now(), PER = 5, ENVS = ['development', 'staging', 'production'];
const fmt = t => new Date(t).toLocaleString();
const S = { sample: J.get('tg-sample', false) === true, deploys: [], q: '', env: 'all', sort: 'at', dir: -1, page: 1, sev: 'all' };

const SAMPLE = [
  { sev: 'Critical', title: 'Storage bucket allows anonymous read', res: 'example-assets' },
  { sev: 'High', title: 'Admin user has no multi-factor sign-in', res: 'example-admin' },
  { sev: 'High', title: 'SSH port open to the whole internet', res: 'example-sg-1' },
  { sev: 'Medium', title: 'Audit log file validation is off', res: 'example-trail' },
  { sev: 'Medium', title: 'Container image uses an outdated base layer', res: 'example/api:1.4' },
  { sev: 'Low', title: 'Server has no ownership tag', res: 'example-vm-7' }
];
const SRC = { live: ['Live AWS data', 'ok'], cached: ['Cached data', 'info'], unavailable: ['Unavailable', 'warn'], sample: ['Sample data', 'sample'], local: ['Stored in this browser', 'info'], account: ['Your account', 'info'] };
const LEGEND = { live: 'Read from your AWS account just now.', cached: 'Fetched earlier and may be out of date.', unavailable: 'The source isn’t connected or didn’t respond.', sample: 'Made-up examples for previewing the layout.', local: 'Saved in this browser only.' };
const badge = (t, k) => h('span', { class: 'badge ' + k }, t);
const src = k => badge(...SRC[k]);

const ICON = {
  dashboard: 'M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z',
  deployments: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  security: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  integrations: 'M9 7H7a5 5 0 000 10h2M15 7h2a5 5 0 010 10h-2M8 12h8',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6'
};
const icon = n => {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', ICON[n]); s.append(p); return s;
};

function toast(msg, kind = 'info') {
  const t = h('div', { class: 'toast ' + kind }, h('span', {}, msg),
    h('button', { class: 'btn ghost sm', type: 'button', 'aria-label': 'Dismiss message', onclick: () => t.remove() }, '×'));
  $('#toasts').append(t); setTimeout(() => t.remove(), 6000);
}
function ask(title, body, ok) {
  return new Promise(res => {
    const d = $('#dlg'), y = $('#dlg-ok'), n = $('#dlg-no');
    $('#dlg-t').textContent = title; $('#dlg-b').textContent = body; y.textContent = ok;
    const done = v => { d.close(); y.onclick = n.onclick = d.oncancel = null; res(v); };
    y.onclick = () => done(true); n.onclick = () => done(false);
    d.oncancel = e => { e.preventDefault(); done(false); };
    d.showModal(); n.focus();
  });
}

/* ---------- pages ---------- */
function dashboard() {
  const stat = (l, v, s, n) => h('section', { class: 'card metric' }, h('h2', {}, l), h('p', { class: 'val' }, v), src(s), h('p', { class: 'muted' }, n));
  const recent = S.deploys.slice(-3).reverse();
  return h('div', { class: 'stack' },
    h('div', { class: 'grid' },
      stat('Open findings', S.sample ? String(SAMPLE.length) : '—', S.sample ? 'sample' : 'unavailable', S.sample ? 'Illustrative numbers, not from a real scan.' : 'No security scanner is connected.'),
      stat('Deployment requests', String(S.deploys.length), 'account', 'Saved to your account in the TrustGuard database.'),
      stat('Integrations connected', '0 of 3', 'local', 'AWS, Jenkins and a security scanner are not connected.')),
    h('p', { class: 'muted sm' }, 'Overview refreshed ' + fmt(LOADED) + '. Cloud integrations are not connected.'),
    h('section', { class: 'card' }, h('h2', {}, 'Recent deployment requests'),
      recent.length
        ? h('ul', { class: 'list' }, recent.map(d => h('li', {}, h('span', {}, `${d.svc} ${d.ver} to ${d.env}`), badge('Not started', 'warn'), h('time', { class: 'muted sm' }, fmt(d.at)))))
        : h('p', { class: 'muted' }, 'No requests yet. Create one on the Deployments page.')),
    h('section', { class: 'card' }, h('h2', {}, 'How data is labelled'),
      h('ul', { class: 'list' }, Object.keys(SRC).map(k => h('li', {}, src(k), h('span', { class: 'muted' }, LEGEND[k]))))));
}

const field = (id, label, help) => h('div', { class: 'fld' }, h('label', { for: id }, label),
  h('input', { id, name: id, type: 'text', autocomplete: 'off', 'aria-describedby': `${id}-h ${id}-e` }),
  h('p', { class: 'help', id: id + '-h' }, help), h('p', { class: 'err', id: id + '-e' }));

let busy = false;
async function submit(ev) {
  ev.preventDefault(); if (busy) return;
  const f = ev.target, svc = f.svc.value.trim(), ver = f.ver.value.trim(), env = f.env.value, bad = {};
  if (!/^[a-z0-9][a-z0-9-]{1,38}$/i.test(svc)) bad.svc = 'Use 2 to 39 letters, numbers or hyphens.';
  if (!/^[\w.+-]{1,32}$/.test(ver)) bad.ver = 'Enter a version such as 1.4.2.';
  for (const k of ['svc', 'ver']) { $('#' + k + '-e').textContent = bad[k] || ''; bad[k] ? f[k].setAttribute('aria-invalid', 'true') : f[k].removeAttribute('aria-invalid'); }
  const first = Object.keys(bad)[0];
  if (first) { f[first].focus(); return toast('Fix the highlighted fields and try again.', 'err'); } // values are kept
  if (S.deploys.some(d => d.svc === svc && d.ver === ver && d.env === env)) return toast('That request is already recorded.', 'warn');
  busy = true;
  try {
    await api('deployment', { method: 'POST', body: { svc, ver, env } });
    await loadDeployments();
    f.svc.value = f.ver.value = ''; table();
    toast('Request saved to your account. No cloud deployment was started.', 'ok'); f.svc.focus();
  } catch (error) {
    toast(error.message, 'err');
  } finally {
    busy = false;
  }
}
async function del(d) {
  if (await ask('Delete this request?', `“${d.svc} ${d.ver}” for ${d.env} will be removed from your account.`, 'Delete request')) {
    try {
      await api('deployment', { method: 'DELETE', body: { id: d.id } });
      await loadDeployments(); table(); toast('Request deleted.', 'ok');
    } catch (error) {
      toast(error.message, 'err');
    }
  }
}
function exportRequests() {
  const rows = [['Service', 'Environment', 'Version', 'Status', 'Requested at'], ...S.deploys.map(d => [d.svc, d.env, d.ver, 'Not started', fmt(d.at)])];
  const csv = rows.map(row => row.map(value => '"' + String(value ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const a = h('a', { href: url, download: 'trustguard-deployment-requests.csv' });
  document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  toast('Deployment requests exported to CSV.', 'ok');
}
function table() {
  const box = $('#tbl'); if (!box) return;
  const r = S.deploys.filter(d => (S.env === 'all' || d.env === S.env) && (d.svc + ' ' + d.ver).toLowerCase().includes(S.q.toLowerCase()));
  r.sort((a, b) => (a[S.sort] < b[S.sort] ? -1 : a[S.sort] > b[S.sort] ? 1 : 0) * S.dir);
  const pages = Math.max(1, Math.ceil(r.length / PER)); S.page = Math.min(S.page, pages);
  const rows = r.slice((S.page - 1) * PER, S.page * PER);
  const th = (k, l) => h('th', { scope: 'col', 'aria-sort': S.sort === k ? (S.dir > 0 ? 'ascending' : 'descending') : 'none' },
    h('button', { class: 'sort', type: 'button', onclick: () => { S.dir = S.sort === k ? -S.dir : 1; S.sort = k; table(); } }, l));
  box.replaceChildren(
    rows.length ? h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, th('svc', 'Service'), th('env', 'Environment'), h('th', { scope: 'col' }, 'Version'), h('th', { scope: 'col' }, 'Status'), th('at', 'Requested'), h('th', { scope: 'col' }, h('span', { class: 'sr' }, 'Actions')))),
      h('tbody', {}, rows.map(d => h('tr', {},
        h('td', {}, d.svc), h('td', {}, d.env), h('td', {}, d.ver),
        h('td', {}, badge('Not started', 'warn'), h('div', { class: 'muted sm' }, 'AWS is not connected')),
        h('td', {}, h('time', { datetime: new Date(d.at).toISOString() }, fmt(d.at))),
        h('td', {}, h('button', { class: 'btn danger sm', type: 'button', onclick: () => del(d) }, 'Delete', h('span', { class: 'sr' }, ' ' + d.svc))))))))
    : h('p', { class: 'empty' }, S.deploys.length ? 'No requests match these filters.' : 'No requests yet. Use the form above to record one.'),
    r.length > PER ? h('div', { class: 'row pager' },
      h('button', { class: 'btn outline sm', type: 'button', disabled: S.page <= 1, onclick: () => { S.page--; table(); } }, 'Previous'),
      h('span', { class: 'muted sm' }, `Page ${S.page} of ${pages}`),
      h('button', { class: 'btn outline sm', type: 'button', disabled: S.page >= pages, onclick: () => { S.page++; table(); } }, 'Next')) : null);
}
function deployments() {
  const form = h('form', { class: 'card form', novalidate: true, onsubmit: submit },
    h('h2', {}, 'Request a deployment'),
    field('svc', 'Service name', 'Letters, numbers and hyphens, for example billing-api.'),
    field('ver', 'Version', 'For example 1.4.2.'),
    h('div', { class: 'fld' }, h('label', { for: 'env' }, 'Environment'), h('select', { id: 'env', name: 'env' }, ENVS.map(e => h('option', { value: e }, e)))),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit' }, 'Request deployment')),
    h('p', { class: 'muted sm' }, 'Requests are saved to your account. AWS is not connected, so no deployment is started.'));
  const list = h('section', { class: 'card' }, h('div', { class: 'section-head' }, h('h2', {}, 'Requests'), h('div', { class: 'row wrap' }, h('button', { class: 'btn outline sm', type: 'button', onclick: exportRequests }, 'Export CSV'))),
    h('div', { class: 'row wrap' },
      h('div', { class: 'fld inline' }, h('label', { for: 'q' }, 'Search'), h('input', { id: 'q', type: 'search', value: S.q, oninput: e => { S.q = e.target.value; S.page = 1; table(); } })),
      h('div', { class: 'fld inline' }, h('label', { for: 'fe' }, 'Filter by environment'),
        h('select', { id: 'fe', onchange: e => { S.env = e.target.value; S.page = 1; table(); } },
          [['all', 'All'], ...ENVS.map(e => [e, e])].map(([v, l]) => h('option', { value: v, selected: v === S.env }, l))))),
    h('div', { id: 'tbl' }));
  queueMicrotask(table);
  return h('div', { class: 'stack' }, form, list);
}

function security() {
  if (!S.sample) return h('section', { class: 'card' }, h('h2', {}, 'No scan data'), src('unavailable'),
    h('p', { class: 'muted' }, 'No security scanner is connected, so there are no findings to show. Turn on sample data in Settings to preview this page.'),
    h('div', { class: 'row' }, h('a', { class: 'btn outline', href: '#settings' }, 'Open Settings')));
  const box = h('div'), K = { Critical: 'err', High: 'err', Medium: 'warn', Low: 'info' };
  const draw = () => {
    const r = SAMPLE.filter(f => S.sev === 'all' || f.sev === S.sev);
    box.replaceChildren(r.length ? h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Severity', 'Finding', 'Resource', 'Data'].map(c => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, r.map(f => h('tr', {}, h('td', {}, badge(f.sev, K[f.sev])), h('td', {}, f.title), h('td', {}, f.res), h('td', {}, src('sample')))))))
      : h('p', { class: 'empty' }, 'No findings at this severity.'));
  };
  draw();
  return h('div', { class: 'stack' },
    h('div', { class: 'banner' }, src('sample'), h('span', {}, 'These findings are made-up examples, not results from a real scan.')),
    h('section', { class: 'card' },
      h('div', { class: 'fld inline' }, h('label', { for: 'sv' }, 'Severity'),
        h('select', { id: 'sv', onchange: e => { S.sev = e.target.value; draw(); } }, ['all', 'Critical', 'High', 'Medium', 'Low'].map(v => h('option', { value: v, selected: v === S.sev }, v === 'all' ? 'All' : v)))), box));
}

function integrations() {
  const items = [['AWS account', 'Reads resources and starts deployments in your AWS account.'], ['Jenkins CI/CD', 'Runs pipelines and reports build results.'], ['Security scanner', 'Supplies vulnerability and misconfiguration findings.']];
  return h('div', { class: 'stack' },
    h('div', { class: 'banner' }, 'TrustGuard stores account and request data on its PHP/MySQL backend. Cloud integrations are not configured; requests do not trigger deployments or scans.'),
    h('div', { class: 'grid' }, items.map(([n, d]) => h('section', { class: 'card' }, h('h2', {}, n), badge('Not configured', 'warn'), h('p', { class: 'muted' }, d), h('p', { class: 'muted sm' }, 'Status as of ' + fmt(LOADED))))));
}

async function wipe() {
  if (await ask('Clear your deployment requests?', 'This deletes all deployment requests belonging to your account and turns sample data off. Your theme is kept.', 'Clear requests')) {
    try {
      await api('clear-deployments', { method: 'POST', body: {} });
      S.deploys = []; S.sample = false; J.set('tg-sample', false); render(); toast('Your deployment requests were cleared.', 'ok');
    } catch (error) {
      toast(error.message, 'err');
    }
  }
}
function settings() {
  return h('div', { class: 'stack' },
    h('section', { class: 'card' }, h('h2', {}, 'Sample data'),
      h('p', { class: 'muted' }, 'Show made-up findings so you can preview the Security page. Sample data is always labelled.'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: S.sample, onchange: e => { S.sample = e.target.checked; J.set('tg-sample', S.sample); toast(S.sample ? 'Sample data is on.' : 'Sample data is off.', 'ok'); } }), 'Show sample data')),
    h('section', { class: 'card' }, h('h2', {}, 'Account data'),
      h('p', { class: 'muted' }, 'Deployment requests are stored in MySQL and are visible only to your account. Theme and sample-data preferences stay in this browser.'),
      h('div', { class: 'row' }, h('button', { class: 'btn danger', type: 'button', onclick: wipe }, 'Clear my deployment requests'))));
}
const notFound = () => h('section', { class: 'card' }, h('h2', {}, 'This page doesn’t exist'), h('p', { class: 'muted' }, 'Check the address or go back to the dashboard.'),
  h('div', { class: 'row' }, h('a', { class: 'btn outline', href: '#dashboard' }, 'Go to dashboard')));

/* ---------- shell ---------- */
const PAGES = { dashboard: ['Dashboard', dashboard], deployments: ['Deployments', deployments], security: ['Security findings', security], integrations: ['Integrations', integrations], settings: ['Settings', settings] };
async function loadDeployments() {
  const data = await api('deployments');
  S.deploys = data.deployments.map(d => ({ ...d, id: String(d.id), at: Number(d.at) }));
}
function authPage(error = '') {
  const signup = { value: false };
  const card = h('section', { class: 'card auth-card' });
  const draw = () => {
    const name = signup.value ? h('div', { class: 'fld' },
      h('label', { for: 'auth-name' }, 'Name'),
      h('input', { id: 'auth-name', name: 'name', type: 'text', autocomplete: 'name', minlength: '2', maxlength: '80', required: true })) : null;
    const form = h('form', { class: 'stack', onsubmit: async event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const action = signup.value ? 'register' : 'login';
      const payload = { email: data.get('email'), password: data.get('password') };
      if (signup.value) payload.name = data.get('name');
      const submitButton = $('button[type="submit"]', event.currentTarget);
      submitButton.disabled = true;
      try {
        const result = await api(action, { method: 'POST', body: payload });
        csrf = result.csrf;
        currentUser = result.user;
        $('#auth-actions').hidden = false;
        $('#auth-user').textContent = result.user.name;
        await loadDeployments();
        render();
        toast(signup.value ? 'Your account is ready.' : 'Signed in successfully.', 'ok');
      } catch (err) {
        $('#auth-error').textContent = err.message;
        $('#auth-error').hidden = false;
      } finally {
        submitButton.disabled = false;
      }
    } },
      name,
      h('div', { class: 'fld' }, h('label', { for: 'auth-email' }, 'Email address'),
        h('input', { id: 'auth-email', name: 'email', type: 'email', autocomplete: 'email', maxlength: '254', required: true })),
      h('div', { class: 'fld' }, h('label', { for: 'auth-password' }, 'Password'),
        h('input', { id: 'auth-password', name: 'password', type: 'password', autocomplete: signup.value ? 'new-password' : 'current-password', minlength: signup.value ? '12' : '1', required: true }),
        signup.value ? h('p', { class: 'help' }, 'Use at least 12 characters.') : null),
      h('p', { class: 'err auth-error', id: 'auth-error', role: 'alert', hidden: !error }, error),
      h('button', { class: 'btn primary', type: 'submit' }, signup.value ? 'Create account' : 'Sign in'));
    card.replaceChildren(h('div', { class: 'auth-brand' }, h('span', { class: 'logo', 'aria-hidden': 'true' }, 'TG'),
        h('div', {}, h('h2', {}, signup.value ? 'Create your TrustGuard account' : 'Welcome to TrustGuard'),
          h('p', { class: 'muted' }, signup.value ? 'Your deployment requests will be private to your account.' : 'Sign in to manage your deployment requests.'))),
      form,
      h('p', { class: 'auth-switch' }, signup.value ? 'Already have an account? ' : 'New to TrustGuard? ',
        h('button', { class: 'link-button', type: 'button', onclick: () => { signup.value = !signup.value; draw(); } }, signup.value ? 'Sign in' : 'Create an account')));
  };
  draw();
  return card;
}
function render() {
  if (!currentUser) {
    document.body.classList.add('auth-required');
    $('#auth-actions').hidden = true;
    $('#title').textContent = 'Account access'; $('#crumbs').textContent = 'TrustGuard';
    document.title = 'Sign in - TrustGuard';
    $('#main').replaceChildren(authPage());
    return;
  }
  document.body.classList.remove('auth-required');
  $('#auth-actions').hidden = false;
  $('#auth-user').textContent = currentUser.name;
  const k = location.hash.slice(1) || 'dashboard', [title, fn] = PAGES[k] || ['Page not found', notFound];
  document.title = title + ' - TrustGuard'; $('#title').textContent = title; $('#crumbs').textContent = 'TrustGuard / ' + title;
  document.querySelectorAll('#nav a').forEach(a => a.dataset.k === k ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('#main').replaceChildren(fn()); document.body.classList.remove('nav-open'); $('#main').focus();
}
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('tg-theme', t); } catch { /* storage unavailable */ }
  $('#theme').textContent = t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
}
function setCol(c) {
  $('#app').classList.toggle('collapsed', c); const b = $('#collapse');
  b.textContent = c ? '»' : '«'; b.setAttribute('aria-expanded', String(!c)); b.setAttribute('aria-label', c ? 'Expand sidebar' : 'Collapse sidebar'); J.set('tg-col', c);
}
Object.entries(PAGES).forEach(([k, [t]]) => $('#nav').append(h('a', { href: '#' + k, 'data-k': k, title: t }, icon(k), h('span', { class: 'lbl' }, t))));
$('#theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
$('#collapse').onclick = () => setCol(!$('#app').classList.contains('collapsed'));
const closeMobileNav = () => { document.body.classList.remove('nav-open'); $('#menu').setAttribute('aria-expanded', 'false'); };
$('#menu').onclick = () => { const open = document.body.classList.toggle('nav-open'); $('#menu').setAttribute('aria-expanded', String(open)); };
$('#scrim').onclick = closeMobileNav;
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMobileNav(); });
addEventListener('hashchange', render);
$('#logout').onclick = async () => {
  try {
    await api('logout', { method: 'POST', body: {} });
    currentUser = null; csrf = ''; S.deploys = []; render(); toast('You have signed out.', 'ok');
  } catch (error) {
    toast(error.message, 'err');
  }
};
setTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'); setCol(J.get('tg-col', false));
api('session').then(async session => {
  csrf = session.csrf;
  currentUser = session.user;
  if (currentUser) await loadDeployments();
  render();
}).catch(error => {
  document.body.classList.add('auth-required');
  $('#title').textContent = 'Server unavailable'; $('#crumbs').textContent = 'TrustGuard';
  document.title = 'Server unavailable - TrustGuard';
  $('#main').replaceChildren(h('section', { class: 'card auth-card' },
    h('h2', {}, 'Can’t connect to TrustGuard'),
    h('p', { class: 'muted' }, error.message),
    h('p', { class: 'muted' }, 'Start Apache and MySQL in XAMPP, import database.sql, then reload this page.'),
    h('button', { class: 'btn primary', type: 'button', onclick: () => location.reload() }, 'Try again')));
});
