/* Stand Tall CRM - single-file front end (no build step) */
const CFG = window.CONFIG;
const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
const H = window.Helpers;

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const STATUS = {
  new: 'New', interested: 'Interested', call_back: 'Call back', site_visit: 'Site visit booked', visit_done: 'Site visit done', negotiation: 'Negotiation', booked: 'Booked',
  no_answer: 'No answer', not_interested: 'Not interested', wrong_number: 'Wrong number',
};
const OUTCOMES = [
  { k: 'interested', l: 'Interested', t: 'warm', fu: true },
  { k: 'call_back', l: 'Call back later', t: null, fu: true },
  { k: 'site_visit', l: 'Site visit booked', t: 'hot', fu: true },
  { k: 'visit_done', l: '🏠 Site visit done', t: 'hot', fu: true },
  { k: 'negotiation', l: 'Negotiation', t: 'hot', fu: true },
  { k: 'booked', l: 'Booked / Closed', t: 'hot', fu: false },
  { k: 'no_answer', l: 'No answer / busy', t: null, fu: true },
  { k: 'not_interested', l: 'Not interested', t: 'cold', fu: false },
  { k: 'wrong_number', l: 'Wrong number', t: null, fu: false },
];
const TARGET_CONN = 100;
const REASONS = {
  not_interested: ['Already purchased', 'Not looking to buy now', 'Budget too low', 'Different location / area', 'Already dealing with another agent', 'Only wants ready-to-move', 'Rude / asked not to call again', 'Other'],
  wrong_number: ['Number does not exist', 'Wrong person / not the owner', 'Switched off / not reachable', 'Other'],
};
const BRAND = { name: 'Stand Tall Realty', slogan: 'Where Your Dreams Stand Tall', site: 'standtallrealty.com', phone: '9920079048', addr: 'Unity Splendour, Salunke Vihar Rd, Borade Nagar, Wanowrie, Pune 411040' };
const logoSvg = (px) => `<img src="mark.png" width="${px}" height="${px}" alt="" style="border-radius:10px;display:block">`;
const footerHtml = () => `<div class="brandfoot"><b>${BRAND.name}</b><div>${BRAND.slogan}</div><div><a href="https://${BRAND.site}" target="_blank" rel="noopener">${BRAND.site}</a> · <a href="tel:+91${BRAND.phone}">${BRAND.phone}</a></div></div>`;
const PAGE = 40;
const VAPID_PUBLIC = 'BGb-jtCT80H63eaN-hVGASKii464_ibb-olUv_lq1LgUwvCife_dE6p4mCl9mvfJBtMxlnY7wZJgePVeKnjqKmA';

const S = { profile: null, tab: null, agents: [], dueCount: 0, projects: [] };

// ---------- helpers ----------
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2500);
}
const fmt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const isAdmin = () => S.profile && S.profile.role === 'admin';
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d; };
function localInput(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function tomorrow11() { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(11, 0, 0, 0); return d; }
const isAgent = (a) => a.role === 'agent' && a.active;
const agentName = (id) => { const a = S.agents.find((x) => x.id === id); return a ? a.full_name || a.email : 'Unassigned'; };

function closeSheet() { $('#sheet-root').innerHTML = ''; }
function openSheet(html) {
  $('#sheet-root').innerHTML = `<div class="back"><div class="sheet">${html}</div></div>`;
  $('#sheet-root .back').addEventListener('click', (e) => { if (e.target.classList.contains('back')) closeSheet(); });
}

// ---------- auth ----------
async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  const { data } = await sb.auth.getSession();
  if (!data.session) return showLogin();
  await afterLogin();
}

function showLogin(err) {
  $('#app').innerHTML = `
  <div class="login">
    <div class="lg"><img src="logo.jpg" alt="Stand Tall Realty - Where Your Dreams Stand Tall"></div>
    <div class="card lcard"><p>Sign in with your email and password</p>
    <label>Email</label><input id="em" type="email" autocomplete="username" autocapitalize="none">
    <label>Password</label><input id="pw" type="password" autocomplete="current-password">
    <p class="over" id="lerr">${esc(err || '')}</p>
    <button class="btn block gold" id="go">Sign in</button></div>
    ${footerHtml()}
  </div>`;
  const submit = async () => {
    const email = $('#em').value.trim(), password = $('#pw').value;
    $('#go').disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) { $('#go').disabled = false; $('#lerr').textContent = error.message; return; }
    afterLogin();
  };
  $('#go').onclick = submit;
  $('#pw').onkeydown = (e) => { if (e.key === 'Enter') submit(); };
}

async function afterLogin() {
  const { data: u } = await sb.auth.getUser();
  const { data: prof, error } = await sb.from('profiles').select('*').eq('id', u.user.id).single();
  if (error || !prof) { await sb.auth.signOut(); return showLogin('Profile not found. Ask admin to set up your account.'); }
  if (!prof.active) { await sb.auth.signOut(); return showLogin('Your account is not active. Ask the admin.'); }
  S.profile = prof;
  const { data: ags } = await sb.from('profiles').select('*').order('full_name');
  S.agents = ags || [];
  await loadProjects();
  S.tab = isAdmin() ? 'dash' : 'today';
  renderShell();
  if (pushSupported() && Notification.permission === 'granted') subscribePush().catch(() => {});
  setTimeout(checkOnlineLeads, 800);
  setTimeout(() => { syncAlarms(); openLeadFromUrl(); }, 1200);
  // if the page was reloaded after dialing, ask what happened on that call
  const p = pending();
  if (p) openDisposition(p.lead);
}

async function logout() {
  await sb.auth.signOut();
  sessionStorage.clear();
  location.reload();
}

// ---------- shell ----------
function renderShell() {
  const tabs = isAdmin()
    ? [['dash', '📊', 'Dashboard'], ['import', '⬆️', 'Import'], ['dist', '🔀', 'Distribute'], ['leads', '👥', 'All leads'], ['disp', '🗂️', 'Disposed'], ['team', '🧑‍💼', 'Team'], ['proj', '🏢', 'Projects']]
    : [['today', '📞', 'Today'], ['leads', '👥', 'My leads'], ['stats', '📊', 'Stats']];
  $('#app').innerHTML = `
  <header class="top"><div class="hb">${logoSvg(40)}<div><b>STAND TALL <em>REALTY</em></b><small>${isAdmin() ? 'Admin' : esc(S.profile.full_name || S.profile.email) + (S.profile.agent_code ? ' · ' + esc(S.profile.agent_code) : '')}</small></div></div>
  <div style="display:flex;gap:8px"><button id="bell" title="Reminders">🔔</button><button id="pw" title="Change password">🔑</button><button id="lo">Logout</button></div></header>
  <div id="clock" style="text-align:center;font-size:13px;font-weight:600;padding:4px 0;color:#555"></div>
  <div id="pushbar"></div>
  <main id="view"></main>
  ${footerHtml()}
  <nav class="bottom">${tabs.map(([k, ic, l]) => `<button data-t="${k}" class="${S.tab === k ? 'on' : ''}"><span>${ic}</span>${l}${k === 'today' && S.dueCount ? `<i class="badge">${S.dueCount}</i>` : ''}</button>`).join('')}</nav>`;
  const tick = () => { const c = $('#clock'); if (c) c.textContent = '🕒 ' + new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) + ' IST'; };
  tick(); clearInterval(window._clk); window._clk = setInterval(tick, 15000);
  $('#lo').onclick = logout;
  $('#bell').onclick = onBell;
  $('#pw').onclick = openChangePassword;
  renderPushBar();
  document.querySelectorAll('nav.bottom button').forEach((b) => (b.onclick = () => { S.tab = b.dataset.t; renderShell(); }));
  const v = { today: viewToday, leads: viewLeads, stats: viewDash, dash: viewDash, import: viewImport, dist: viewDist, team: viewTeam, disp: viewDisposed, appr: viewApprovals, proj: viewProjects }[S.tab];
  v($('#view'));
}
const refresh = () => renderShell();

// ---------- follow-up reminders (push notifications) ----------
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64ToU8 = (b) => { const p = '='.repeat((4 - (b.length % 4)) % 4); const r = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

async function subscribePush() {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID_PUBLIC) });
  const j = sub.toJSON();
  const { error } = await sb.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) throw error;
}

async function enablePush() {
  if (!pushSupported()) return toast('Install the app to the Home Screen first to get reminders');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { renderPushBar(); return toast('Notifications are blocked in your phone settings'); }
  try { await subscribePush(); toast('Reminders are ON'); } catch (e) { toast('Could not turn on reminders: ' + (e.message || e)); }
  renderPushBar();
}

async function onBell() {
  // Android app: follow-ups ring as phone alarms; the bell just refreshes them
  if (inApp()) { await syncAlarms(); return toast('✅ Follow-up alarms are on in this app. They ring at each follow-up time.'); }
  if (!pushSupported() || Notification.permission !== 'granted') return enablePush();
  toast('Sending a test notification…');
  try { await subscribePush(); } catch (_) {}
  const { data, error } = await sb.functions.invoke('send-reminders', { body: { test: true } });
  if (error) return toast('Test failed: ' + error.message);
  toast(data && data.sent ? 'Test sent. Check your notifications.' : 'No device registered yet. Try again.');
}

function renderPushBar() {
  const el = $('#pushbar'); if (!el) return;
  let msg = '', btn = '';
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (inApp()) msg = ''; // Android app: reminders are native ringing alarms, nothing to set up here
  else if (!pushSupported()) msg = ios
    ? 'On iPhone: add this app to your Home Screen (Share → Add to Home Screen), open it from there, then tap 🔔 to get reminders.'
    : 'For follow-up alarms on Android, install the STR CRM app: stand-tall-crm.standtallrealty.workers.dev/app';
  else if (Notification.permission === 'default') { msg = 'Turn on follow-up reminders so you never miss a call.'; btn = '<button class="btn gold sm" id="pb">Turn on</button>'; }
  else if (Notification.permission === 'denied') msg = 'Reminders are blocked. Allow notifications for this app in your phone settings.';
  el.innerHTML = msg ? `<div class="card" style="margin:10px 12px 0;display:flex;gap:10px;align-items:center"><div style="flex:1;font-size:13px">${msg}</div>${btn}</div>` : '';
  const b = $('#pb'); if (b) b.onclick = enablePush;
}

// ---------- account: change own password ----------
function openChangePassword() {
  openSheet(`<h3>Change my password</h3>
    <label>New password (min 8 characters)</label><input id="np1" type="password" autocomplete="new-password">
    <label>Repeat new password</label><input id="np2" type="password" autocomplete="new-password">
    <div class="row" style="margin-top:14px"><button class="btn ghost" id="npc">Cancel</button><button class="btn gold" id="nps">Change password</button></div>`);
  $('#npc').onclick = closeSheet;
  $('#nps').onclick = async () => {
    const a = $('#np1').value, b = $('#np2').value;
    if (a.length < 8) return toast('Use at least 8 characters');
    if (a !== b) return toast('The two passwords do not match');
    $('#nps').disabled = true;
    const { error } = await sb.auth.updateUser({ password: a });
    if (error) { $('#nps').disabled = false; return toast(error.message); }
    sb.functions.invoke('notify-admins', { body: { event: 'password_changed' } }).catch(() => {});
    closeSheet(); toast('Password changed');
  };
}
const goBooked = () => { S.preset = 'booked'; S.tab = 'leads'; renderShell(); };

// ---------- WhatsApp templates ----------
async function loadTemplates() {
  const { data } = await sb.from('wa_templates').select('*').order('sort').order('id');
  S.tpls = data || [];
  return S.tpls;
}
function fillTpl(t, l) {
  const first = ((l.name || '').trim().split(/\s+/)[0]) || 'Sir/Madam';
  return t.replace(/\{name\}/g, first).replace(/\{agent\}/g, (isAdmin() ? '' : (S.profile.full_name || '')) || 'Stand Tall Realty')
    .replace(/\{project\}/g, l.project || 'our projects in Pune').replace(/\{phone\}/g, l.phone || '');
}
// ---------- Android app bridge (STApp is injected by the Stand Tall Android app) ----------
const inApp = () => typeof window.STApp !== 'undefined';
function saveWorkbook(wb, name) {
  if (inApp()) { STApp.saveFile(name, XLSX.write(wb, { bookType: 'xlsx', type: 'base64' }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); return; }
  XLSX.writeFile(wb, name);
}
// schedule a ringing phone alarm for every upcoming follow-up of this user's leads
async function syncAlarms() {
  if (!inApp() || !S.profile) return;
  try {
    let q = sb.from('leads').select('id,name,phone,project,place,status,next_followup,agent:profiles!assigned_to(full_name)')
      .gte('next_followup', new Date(Date.now() - 60000).toISOString()).lte('next_followup', new Date(Date.now() + 21 * 864e5).toISOString())
      .not('status', 'in', '(not_interested,wrong_number,booked)').order('next_followup').limit(300);
    if (!isAdmin()) q = q.eq('assigned_to', S.profile.id);
    const { data } = await q;
    const list = (data || []).map((l) => ({ id: l.id, at: new Date(l.next_followup).getTime(),
      title: `📞 Follow-up: ${l.name || l.phone}`,
      body: [l.phone, l.project, l.place, isAdmin() && l.agent ? 'Agent: ' + l.agent.full_name : ''].filter(Boolean).join(' · ') }));
    STApp.syncAlarms(JSON.stringify(list));
  } catch (_) {}
}
// opened from an alarm: show that lead
async function openLeadFromUrl() {
  const id = new URLSearchParams(location.search).get('lead');
  if (!id) return;
  history.replaceState(null, '', location.pathname);
  const { data } = await sb.from('leads').select(LEAD_SELECT).eq('id', id).maybeSingle();
  if (data) openLead(data);
}
window.stOpenLead = async (id) => { const { data } = await sb.from('leads').select(LEAD_SELECT).eq('id', id).maybeSingle(); if (data) openLead(data); };

// Indian numbers are stored as 10 digits; foreign numbers keep their country code
const fullNum = (l) => (String(l.phone_norm).length > 10 ? '+' + l.phone_norm : CFG.COUNTRY_CODE + l.phone_norm);
function sendWhatsApp(l, text) {
  const num = fullNum(l).replace('+', '');
  window.open(`https://wa.me/${num}${text ? '?text=' + encodeURIComponent(text) : ''}`, '_blank');
}
async function openWhatsApp(l, onDone) {
  if (!l) return;
  openSheet('<div class="empty">Loading…</div>');
  const tpls = (await loadTemplates()).filter((t) => t.active);
  openSheet(`<h3>💬 WhatsApp ${esc(l.name || l.phone)}</h3><div class="note">Choose a message. WhatsApp opens with it ready; just tap Send.</div>
    ${tpls.map((t) => `<button class="card tpl" data-id="${t.id}" style="width:100%;text-align:left;border:1px solid var(--line)"><b>${esc(t.title)}</b><div class="sub" style="white-space:pre-line">${esc(fillTpl(t.body, l)).slice(0, 140)}${t.body.length > 140 ? '…' : ''}</div></button>`).join('') || '<div class="empty">No templates yet.</div>'}
    <button class="btn ghost block sm" id="wb">Open chat without a message</button>
    <button class="btn ghost block" style="margin-top:8px" id="wc">${onDone ? 'Skip' : 'Close'}</button>`);
  const done = () => { closeSheet(); if (onDone) onDone(); };
  document.querySelectorAll('.tpl').forEach((b) => (b.onclick = () => { sendWhatsApp(l, fillTpl(tpls.find((t) => String(t.id) === b.dataset.id).body, l)); done(); }));
  $('#wb').onclick = () => { sendWhatsApp(l, ''); done(); };
  $('#wc').onclick = done;
}
function shareProject(l) {
  const act = S.projects.filter((p) => p.active);
  openSheet(`<h3>📤 Share project details</h3><div class="note">Pick a project. WhatsApp opens with the details ready; just tap Send.</div>
    ${act.map((p) => `<button class="card tpl" data-id="${p.id}" style="width:100%;text-align:left;border:1px solid var(--line)"><b>${esc(p.name)}</b><div class="sub">${esc([pcatName(p.category), p.location, p.price_range].filter(Boolean).join(' · '))}${p.video_url ? ' · 🎥' : ''}</div></button>`).join('') || '<div class="empty">No projects yet.</div>'}
    <button class="btn ghost block" style="margin-top:8px" id="spc">Close</button>`);
  $('#spc').onclick = closeSheet;
  document.querySelectorAll('.tpl').forEach((b) => (b.onclick = () => {
    const p = act.find((x) => String(x.id) === b.dataset.id);
    const first = (l.name || '').trim().split(/\s+/)[0];
    const agent = (isAdmin() ? '' : S.profile.full_name || '') || 'Stand Tall Realty';
    const msg = [`Hello${first ? ' ' + first : ''}, this is ${agent} from Stand Tall Realty, Pune.`, '',
      `*${p.hide_name ? (p.property_type || 'Flat') : p.name}*`, p.location && `📍 ${p.location}`, p.property_type && `🏠 ${p.property_type}`, p.price_range && `💰 ${p.price_range}`,
      p.details && '\n' + p.details.split('\n').filter((x) => !/INTERNAL/i.test(x)).join('\n'), p.video_url && `\n🎥 Watch: ${p.video_url}`, '',
      `For a site visit or more details, call or WhatsApp ${BRAND.phone}.`, `${BRAND.site}`].filter((x) => x !== '' ? x : true).filter((x) => x !== undefined && x !== null && x !== false).join('\n');
    sendWhatsApp(l, msg); closeSheet();
  }));
}
function manageTemplates() {
  const draw = async () => {
    const tpls = await loadTemplates();
    openSheet(`<h3>💬 WhatsApp message templates</h3>
      <div class="note">Use {name} for the customer's first name, {agent} for the employee's name and {project} for the project.</div>
      <button class="btn gold block sm" id="tn">＋ New template</button>
      ${tpls.map((t) => `<div class="card lead" data-id="${t.id}"><div><div class="nm">${esc(t.title)}</div><div class="sub">${t.active ? 'Active' : '<span class="over">Hidden</span>'}</div></div><span style="color:var(--muted)">Edit ›</span></div>`).join('')}
      <button class="btn ghost block" style="margin-top:8px" id="tc">Close</button>`);
    $('#tc').onclick = closeSheet;
    $('#tn').onclick = () => edit(null);
    document.querySelectorAll('.lead[data-id]').forEach((c) => (c.onclick = () => edit(S.tpls.find((t) => String(t.id) === c.dataset.id))));
  };
  const edit = (t) => {
    openSheet(`<h3>${t ? 'Edit' : 'New'} template</h3><label>Title</label><input id="tt" type="text" value="${esc(t ? t.title : '')}">
      <label>Message</label><textarea id="tb" style="min-height:160px">${esc(t ? t.body : '')}</textarea>
      <label><input type="checkbox" id="ta" ${!t || t.active ? 'checked' : ''}> Show to employees</label>
      <div class="row" style="margin-top:12px"><button class="btn ghost" id="tx">Back</button><button class="btn gold" id="ts">Save</button></div>
      ${t ? '<button class="btn red block sm" style="margin-top:8px" id="td">Delete template</button>' : ''}`);
    $('#tx').onclick = draw;
    $('#ts').onclick = async () => {
      const row = { title: $('#tt').value.trim(), body: $('#tb').value.trim(), active: $('#ta').checked };
      if (!row.title || !row.body) return toast('Enter a title and a message');
      const { error } = t ? await sb.from('wa_templates').update(row).eq('id', t.id) : await sb.from('wa_templates').insert(row);
      if (error) return toast(error.message); draw();
    };
    if (t) $('#td').onclick = async () => { if (!window.confirm('Delete this template?')) return; await sb.from('wa_templates').delete().eq('id', t.id); draw(); };
  };
  draw();
}

// ---------- lead card ----------
function leadCard(l) {
  const when = l.next_followup ? `<span class="${new Date(l.next_followup) < new Date() ? 'over' : ''}">⏰ ${fmt(l.next_followup)}</span>` : '';
  return `<div class="card lead" data-id="${l.id}">
    <div><div class="nm">${esc(l.name || 'No name')}${l.batch === 'auto' ? ` <span class="pill online">📣 ${esc(l.source === 'Meta Ads' ? 'Meta lead' : (l.source || 'Online lead'))}</span>` : ''}</div><div class="ph">${esc(l.phone)}${l.project ? ' · ' + esc(l.project) : ''}</div>
    ${l.place ? `<div class="ph" style="color:#14213a;font-weight:600">📍 ${esc(l.place)}</div>` : ''}
    ${l.visit_done_at ? `<div class="ph" style="color:#0f766e;font-weight:600">🏠 Site visit done ${fmt(l.visit_done_at)}</div>` : ''}
    <div class="sub">${l.call_count ? l.call_count + ' calls · ' : ''}${when} ${isAdmin() && l.agent ? '· ' + esc(l.agent.full_name || '') : isAdmin() ? '· Unassigned' : ''}</div></div>
    <div style="text-align:right"><span class="pill ${l.status}">${STATUS[l.status]}</span><br><span class="pill ${l.temperature}" style="margin-top:4px">${l.temperature}</span><br><button class="wa-btn" data-id="${l.id}" title="WhatsApp">💬 WhatsApp</button></div></div>`;
}
function bindLeadCards(root, leads) {
  root.querySelectorAll('.lead').forEach((el) => (el.onclick = () => openLead(leads.find((x) => String(x.id) === el.dataset.id))));
  root.querySelectorAll('.wa-btn').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); openWhatsApp(leads.find((x) => String(x.id) === b.dataset.id)); }));
}
const LEAD_SELECT = '*, agent:profiles!assigned_to(full_name,agent_code)';

// ---------- Today (agent) ----------
async function viewToday(el) {
  el.innerHTML = '<div class="empty">Loading…</div>';
  const me = S.profile.id;
  const [due, fresh, today, online, files, ds, subs] = await Promise.all([
    sb.from('leads').select(LEAD_SELECT).eq('assigned_to', me).lte('next_followup', endOfToday().toISOString()).order('next_followup').limit(200),
    sb.from('leads').select('id', { count: 'exact', head: true }).eq('assigned_to', me).eq('status', 'new'),
    sb.from('calls').select('id', { count: 'exact', head: true }).eq('agent_id', me).gte('called_at', startOfToday().toISOString()),
    sb.from('leads').select(LEAD_SELECT).eq('assigned_to', me).eq('batch', 'auto').eq('status', 'new').eq('call_count', 0).order('assigned_at', { ascending: false }).limit(50),
    sb.rpc('my_files'),
    sb.rpc('day_stats', { p_since: startOfToday().toISOString() }),
    sb.from('lead_submissions').select('*').eq('agent_id', me).order('created_at', { ascending: false }).limit(8),
  ]);
  const mine = (ds.data || []).find((x) => x.agent_id === me) || {};
  const dialed = Number(mine.dialed || 0), conn = Number(mine.connected || 0);
  const onl = online.data || [];
  const fl = (files.data || []).filter((x) => Number(x.total) > 0).slice(0, 4);
  const leads = due.data || [];
  S.dueCount = leads.length;
  const badge = $('nav.bottom button[data-t="today"]');
  if (badge && !badge.querySelector('.badge') && leads.length) badge.insertAdjacentHTML('beforeend', `<i class="badge">${leads.length}</i>`);
  el.innerHTML = `
  <div class="card" style="text-align:center"><div class="note">Today's target: ${TARGET_CONN} connected calls</div>
    <div style="font-size:44px;font-weight:800;line-height:1.1">${Math.max(0, TARGET_CONN - conn)}</div><div class="note">${conn >= TARGET_CONN ? '🎉 Target done! Keep going' : 'connected calls left'}</div>
    <div style="height:8px;background:#e8edf3;border-radius:6px;margin:8px 0;overflow:hidden"><div style="height:8px;width:${Math.min(100, conn)}%;background:#2e9e63"></div></div>
    <div class="note">Connected ${conn} of ${TARGET_CONN}</div></div>
  <div class="grid">${tile(dialed, 'Calls dialed today', `data-calls="${esc(me)}"`, dialed ? conn + ' connected' : '')}${tile(fresh.count || 0, 'New leads left', goAttr({ status: 'new', sort: 'old' }))}</div>
  ${fl.length ? `<h2>📁 My calling files</h2>${fl.map((x) => { const t = Number(x.total), c = Number(x.called), pct = t ? Math.round((c / t) * 100) : 0; return `<div class="card"><b>${esc(x.batch)}</b><div class="note">${c} called · ${t - c} left of ${t}</div><div style="height:8px;background:#e8edf3;border-radius:6px;margin-top:6px;overflow:hidden"><div style="height:8px;width:${pct}%;background:var(--green,#2e9e63)"></div></div></div>`; }).join('')}` : ''}
  ${onl.length ? `<h2>📣 New online leads (${onl.length}) · call these first</h2>${onl.map(leadCard).join('')}` : ''}
  <button class="btn ghost block sm" id="refl" style="margin-bottom:8px">＋ Add my own lead (referral)</button>
  ${(subs.data || []).filter((x) => x.status !== 'approved' || Date.now() - new Date(x.decided_at) < 864e5 * 2).length ? `<h2>📝 My referral leads</h2>${(subs.data || []).filter((x) => x.status !== 'approved' || Date.now() - new Date(x.decided_at) < 864e5 * 2).map((x) => `<div class="card"><b>${esc(x.name || x.phone)}</b> · ${esc(x.phone)}<div class="note">${x.status === 'pending' ? '⏳ Waiting for admin approval' : x.status === 'approved' ? '✅ Approved. It is in your list now' : '❌ Rejected' + (x.reject_reason ? ': ' + esc(x.reject_reason) : '')}</div></div>`).join('')}` : ''}
  <button class="btn gold block" id="next">▶ Call next new lead</button>
  <h2>Follow-ups due (${leads.length})</h2>
  ${leads.length ? leads.map(leadCard).join('') : '<div class="empty">No follow-ups due. Good job! 🎉</div>'}`;
  bindLeadCards(el, leads.concat(onl));
  bindGo(el);
  $('#next').onclick = callNext;
  $('#refl').onclick = () => openAddLead(() => viewToday(el));
}

const skipped = [];
async function callNext() {
  let q = sb.from('leads').select('*').eq('assigned_to', S.profile.id).eq('status', 'new').order('assigned_at').order('id').limit(1);
  if (skipped.length) q = q.not('id', 'in', `(${skipped.join(',')})`);
  const { data } = await q;
  if (!data || !data.length) { skipped.length = 0; return toast('No new leads left'); }
  showCallCard(data[0], true);
}
// shows who is about to be called (name, number, society, details) before dialing
function showCallCard(l, fromQueue) {
  const ex = l.extra && typeof l.extra === 'object' ? Object.entries(l.extra).filter(([, v]) => v !== null && v !== '') : [];
  openSheet(`<div class="note" style="text-align:center">${fromQueue ? 'Next customer to call' : 'Call this customer'}</div>
    <div style="text-align:center;margin:6px 0 2px;font-size:24px;font-weight:800">${esc(l.name || 'No name')}</div>
    <div style="text-align:center;font-size:22px;font-weight:700;letter-spacing:.5px">${esc(l.phone)}</div>
    ${l.place ? `<div style="text-align:center;margin-top:6px">📍 <b>${esc(l.place)}</b></div>` : ''}
    ${l.project ? `<div class="note" style="text-align:center">Project: ${esc(l.project)}</div>` : ''}
    ${ex.length ? `<div class="card" style="margin-top:10px">${ex.map(([k, v]) => `<div class="note"><b>${esc(k)}:</b> ${esc(String(v))}</div>`).join('')}</div>` : ''}
    ${l.last_note ? `<div class="note" style="margin-top:6px">Note: ${esc(l.last_note)}</div>` : ''}
    <button class="btn gold block" style="margin-top:12px;font-size:18px" id="cc-dial">📞 Dial now</button>
    ${fromQueue ? '<button class="btn ghost block sm" style="margin-top:8px" id="cc-skip">Skip this one</button>' : ''}
    <button class="btn ghost block sm" style="margin-top:8px" id="cc-x">Close</button>`);
  $('#cc-dial').onclick = () => { closeSheet(); startCall(l); };
  if (fromQueue) $('#cc-skip').onclick = () => { skipped.push(l.id); closeSheet(); callNext(); };
  $('#cc-x').onclick = closeSheet;
}

// ---------- Leads list ----------
const ACTIVE_STATUSES = ['interested', 'call_back', 'site_visit', 'visit_done', 'negotiation', 'booked', 'no_answer'];
const LEAD_SORTS = {
  new: ['Newest first', [['created_at', { ascending: false }], ['id', { ascending: false }]]],
  old: ['Oldest first', [['created_at', { ascending: true }], ['id', { ascending: true }]]],
  fu: ['Next follow-up', [['next_followup', { ascending: true, nullsFirst: false }], ['id', { ascending: true }]]],
  called: ['Recently called', [['last_called_at', { ascending: false, nullsFirst: false }], ['id', { ascending: false }]]],
  stale: ['Called long ago', [['last_called_at', { ascending: true, nullsFirst: true }], ['id', { ascending: true }]]],
  az: ['Name A–Z', [['name', { ascending: true }], ['id', { ascending: true }]]],
};
const getPref = (k, d) => { try { return localStorage.getItem(k) || d; } catch (_) { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
async function viewLeads(el) {
  const savedView = getPref('leadView', '');
  const defStatus = ['active', 'all'].includes(savedView) ? savedView : (isAdmin() ? 'all' : 'active');
  const sortPref = getPref('leadSort', 'new');
  // a Stats/Dashboard tile can open this list already filtered (S.preset = 'booked' or { status, temp, fu, agent, sort })
  const pre = typeof S.preset === 'string' ? { status: S.preset } : (S.preset || {});
  S.preset = null;
  const f = { q: '', status: pre.status || defStatus, temp: pre.temp || '', agent: pre.agent || '', batch: '', project: '', fu: pre.fu || '', added: '', sort: LEAD_SORTS[pre.sort] ? pre.sort : (LEAD_SORTS[sortPref] ? sortPref : 'new') };
  let ptitle = pre.title || '', firstLoad = true;
  const chips = [['active', 'Active'], ['all', 'All'], ['new', 'Not called yet'], ['interested', 'Interested'], ['call_back', 'Call back'], ['no_answer', 'No answer'], ['site_visit', 'Visit booked'], ['visit_done', '🏠 Visit done'], ['negotiation', 'Negotiation'], ['booked', '✅ Booked']];
  el.innerHTML = `
  <button class="btn gold block sm" id="addl" style="margin-bottom:8px">＋ Add lead</button>
  <input id="q" type="text" placeholder="Search name, phone or society">
  <div class="chips" id="qc" style="margin-top:8px">${chips.map(([k, v]) => `<button class="chip" data-k="${k}">${v}</button>`).join('')}</div>
  <div class="row" style="margin-top:8px">
    <select id="fs"><option value="active">Active leads</option><option value="all">All leads</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    <select id="ft"><option value="">All temperatures</option><option value="hot">Hot</option><option value="warm">Warm</option><option value="cold">Cold</option></select>
  </div>
  <div class="row" style="margin-top:8px">
    <select id="fo">${Object.entries(LEAD_SORTS).map(([k, [l]]) => `<option value="${k}">↕ ${l}</option>`).join('')}</select>
    <select id="fp"><option value="">All projects</option></select>
  </div>
  <div class="row" style="margin-top:8px">
    <select id="ff"><option value="">Any follow-up</option><option value="due">Due now (overdue + today)</option><option value="overdue">Follow-up overdue</option><option value="today">Follow-up today</option><option value="week">Follow-up next 7 days</option><option value="none">No follow-up set</option></select>
    <select id="fd"><option value="">Added any time</option><option value="today">Added today</option><option value="7">Added last 7 days</option><option value="30">Added last 30 days</option></select>
  </div>
  ${isAdmin() ? `<select id="fa" style="margin-top:8px"><option value="">All agents</option><option value="none">Unassigned</option>${S.agents.filter(isAgent).map((a) => `<option value="${a.id}">${esc(a.full_name || a.email)}</option>`).join('')}</select>
  <select id="fb" style="margin-top:8px"><option value="">All upload batches</option></select>
  <div class="row" style="margin-top:8px"><button class="btn ghost sm" id="exp">⬇ Export to Excel</button><button class="btn red sm" id="delall">🗑 Delete listed leads</button></div>` : ''}
  <div class="note" id="cnt" style="margin-top:10px"></div>
  <div id="list" style="margin-top:6px"></div><button class="btn ghost block" id="more" style="display:none">Load more</button>`;
  let page = 0, all = [];
  const filtered = () => Boolean(f.q || f.status !== defStatus || f.temp || f.agent || f.batch || f.project || f.fu || f.added);
  const filt = (q) => {
    if (f.batch) q = q.eq('batch', f.batch);
    if (f.q) { const t = f.q.replace(/[,()]/g, ' '); q = q.or(`name.ilike.%${t}%,place.ilike.%${t}%,phone_norm.ilike.%${t.replace(/\D/g, '') || t}%`); }
    if (f.status === 'active') q = q.in('status', ACTIVE_STATUSES);
    else if (f.status && f.status !== 'all') q = q.eq('status', f.status);
    if (f.temp) q = q.eq('temperature', f.temp);
    if (f.project) q = q.ilike('project', `%${f.project}%`);
    const now = new Date();
    if (f.fu === 'due') q = q.lte('next_followup', endOfToday().toISOString());
    else if (f.fu === 'overdue') q = q.lt('next_followup', now.toISOString());
    else if (f.fu === 'today') q = q.gte('next_followup', startOfToday().toISOString()).lte('next_followup', endOfToday().toISOString());
    else if (f.fu === 'week') q = q.gte('next_followup', now.toISOString()).lte('next_followup', new Date(now.getTime() + 7 * 864e5).toISOString());
    else if (f.fu === 'none') q = q.is('next_followup', null);
    if (f.added === 'today') q = q.gte('created_at', startOfToday().toISOString());
    else if (f.added) q = q.gte('created_at', new Date(now.getTime() - Number(f.added) * 864e5).toISOString());
    if (f.agent === 'none') q = q.is('assigned_to', null);
    else if (f.agent) q = q.eq('assigned_to', f.agent);
    return q;
  };
  const query = (from, to) => LEAD_SORTS[f.sort][1].reduce((q, [c, o]) => q.order(c, o), filt(sb.from('leads').select(LEAD_SELECT, { count: 'exact' }))).range(from, to);
  const load = async (reset) => {
    if (reset) { page = 0; all = []; $('#list').innerHTML = '<div class="empty">Loading…</div>'; if (!firstLoad) ptitle = ''; }
    const jump = firstLoad && ptitle; firstLoad = false;
    const { data, error, count } = await query(page * PAGE, page * PAGE + PAGE - 1);
    if (error) return toast(error.message);
    all = all.concat(data);
    $('#list').innerHTML = all.length ? all.map(leadCard).join('') : '<div class="empty">No leads found</div>';
    bindLeadCards($('#list'), all);
    $('#more').style.display = data.length === PAGE ? 'block' : 'none';
    if (typeof count === 'number') $('#cnt').innerHTML = `${ptitle ? `<span class="ptitle">${esc(ptitle)}</span>` : ''}<b>${count}</b> lead${count === 1 ? '' : 's'}${filtered() ? ' · <a href="#" id="clr" style="color:#0f766e;font-weight:600">Clear filters</a>' : ''}`;
    // opened from a number on Stats: go straight to the leads, the filters stay just above
    if (jump) window.scrollTo({ top: Math.max(0, $('#cnt').getBoundingClientRect().top + window.scrollY - 100) });
    if ($('#clr')) $('#clr').onclick = (e) => { e.preventDefault(); clearAll(); };
    page++;
  };
  const syncUi = () => {
    $('#fs').value = f.status; $('#ft').value = f.temp; $('#fo').value = f.sort; $('#fp').value = f.project; $('#ff').value = f.fu; $('#fd').value = f.added;
    if ($('#fa')) $('#fa').value = f.agent;
    if ($('#fb')) $('#fb').value = f.batch;
    document.querySelectorAll('#qc .chip').forEach((c) => c.classList.toggle('on', c.dataset.k === f.status));
  };
  const clearAll = () => { Object.assign(f, { q: '', status: defStatus, temp: '', agent: '', batch: '', project: '', fu: '', added: '' }); $('#q').value = ''; syncUi(); load(true); };
  $('#more').onclick = () => load(false);
  let t;
  $('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value.trim(); load(true); }, 350); };
  const bind = (id, key, after) => { $(id).onchange = (e) => { f[key] = e.target.value; if (after) after(); syncUi(); load(true); }; };
  const rememberView = () => { if (['active', 'all'].includes(f.status)) setPref('leadView', f.status); };
  bind('#fs', 'status', rememberView); bind('#ft', 'temp'); bind('#fp', 'project'); bind('#ff', 'fu'); bind('#fd', 'added');
  bind('#fo', 'sort', () => setPref('leadSort', f.sort));
  document.querySelectorAll('#qc .chip').forEach((c) => (c.onclick = () => { f.status = c.dataset.k; rememberView(); syncUi(); load(true); }));
  // project list: every project name found on these leads ("ARV / Divinity" counts for both)
  sb.from('leads').select('project').not('project', 'is', null).limit(5000).then(({ data }) => {
    const names = [...new Set((data || []).flatMap((x) => String(x.project).split('/').map((n) => n.trim())).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    $('#fp').insertAdjacentHTML('beforeend', names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join(''));
    $('#fp').value = f.project;
  });
  syncUi();
  if (isAdmin()) {
    bind('#fa', 'agent');
    $('#exp').onclick = openExport;
    bind('#fb', 'batch');
    sb.from('leads').select('batch').not('batch', 'is', null).limit(5000).then(({ data }) => {
      const names = [...new Set((data || []).map((x) => x.batch))].sort();
      $('#fb').insertAdjacentHTML('beforeend', names.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join(''));
      $('#fb').value = f.batch;
    });
    $('#delall').onclick = async () => {
      const { count, error: ce } = await filt(sb.from('leads').select('id', { count: 'exact', head: true }));
      if (ce) return toast(ce.message);
      if (!count) return toast('No leads to delete');
      const hasFilter = f.q || (f.status && f.status !== 'all') || f.temp || f.agent || f.batch || f.project || f.fu || f.added;
      const word = window.prompt(`This will permanently delete ${count} lead(s)${hasFilter ? ' matching your current filters' : ' (ALL leads in the CRM!)'} together with their call history.\n\nType DELETE to confirm.`);
      if (word !== 'DELETE') return toast('Cancelled');
      const { error } = await filt(sb.from('leads').delete());
      if (error) return toast(error.message);
      toast(count + ' leads deleted');
      load(true);
    };
  }
  $('#addl').onclick = () => openAddLead(() => load(true));
  load(true);
}

function openExport() {
  const ag = S.agents.filter(isAgent);
  openSheet(`<h3>⬇ Download Excel</h3><div class="note">Leads with their project, budget and call details. A second sheet has every call and what was discussed.</div>
    <label>Agent</label><select id="xa"><option value="">All agents</option>${ag.map((a) => `<option value="${a.id}">${esc(a.full_name || a.email)}</option>`).join('')}</select>
    <label>Status</label><select id="xs"><option value="">All</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    <label>Calls / leads from date (optional)</label><input id="xf" type="date">
    <label>To date (optional)</label><input id="xt" type="date">
    <label><input type="checkbox" id="xc" checked> Include call history sheet</label>
    <div class="row" style="margin-top:14px"><button class="btn ghost" id="xx">Cancel</button><button class="btn gold" id="xg">Download</button></div>`);
  $('#xx').onclick = closeSheet;
  $('#xg').onclick = () => { const o = { agent: $('#xa').value, status: $('#xs').value, from: $('#xf').value, to: $('#xt').value, calls: $('#xc').checked }; closeSheet(); exportAll(o); };
}
async function exportAll(o = {}) {
  toast('Preparing export…');
  const from = o.from ? new Date(o.from + 'T00:00:00').toISOString() : null;
  const to = o.to ? new Date(new Date(o.to + 'T00:00:00').getTime() + 864e5).toISOString() : null;
  const page = async (mk) => {
    let rows = [], i = 0;
    for (;;) {
      const { data, error } = await mk().range(i, i + 999);
      if (error) throw error;
      rows = rows.concat(data);
      if (data.length < 1000) break;
      i += 1000;
    }
    return rows;
  };
  try {
    const leads = await page(() => {
      let q = sb.from('leads').select(LEAD_SELECT).order('id');
      if (o.agent) q = q.eq('assigned_to', o.agent);
      if (o.status) q = q.eq('status', o.status);
      if (from) q = q.gte('created_at', from);
      if (to) q = q.lt('created_at', to);
      return q;
    });
    const dt = (x) => (x ? new Date(x).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '');
    const out = leads.map((l) => ({
      Name: l.name, Phone: l.phone, 'Project enquired': l.project || '', Budget: l.budget || '', Source: l.source || '', 'Society / Area': l.place || '',
      Agent: l.agent ? l.agent.full_name : '', Status: STATUS[l.status], Temperature: l.temperature, Calls: l.call_count,
      'Last called': dt(l.last_called_at), 'Next follow-up': dt(l.next_followup), 'Site visit done on': dt(l.visit_done_at), 'Last note': l.last_note || '',
      'Added on': dt(l.created_at), Batch: l.batch || '', ...l.extra,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(out), 'Leads');
    if (o.calls !== false) {
      const byId = Object.fromEntries(leads.map((l) => [l.id, l]));
      const calls = await page(() => {
        let q = sb.from('calls').select('*, by:profiles!agent_id(full_name)').order('called_at', { ascending: false });
        if (o.agent) q = q.eq('agent_id', o.agent);
        if (from) q = q.gte('called_at', from);
        if (to) q = q.lt('called_at', to);
        return q;
      });
      const rows = calls.filter((c) => byId[c.lead_id]).map((c) => { const l = byId[c.lead_id]; return {
        'Call date': dt(c.called_at), Name: l.name, Phone: l.phone, Agent: c.by ? c.by.full_name : c.agent_name || '', Outcome: STATUS[c.outcome] || c.outcome,
        Reason: c.reason || '', Temperature: c.temperature || '', 'Project discussed': c.project_other || (l.project || ''), 'What was discussed': c.note || '', 'Follow-up': dt(c.followup_at), 'Site visit done on': dt(c.visit_done_at),
        'AI notes': c.ai_summary && c.ai_summary.note ? c.ai_summary.note : '',
        'Call length': c.duration_sec != null ? (c.duration_sec > 0 ? fmtDur(c.duration_sec) : 'Not connected') : '', Recording: c.recording_path ? 'Yes' : '',
      }; });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Call history');
    }
    saveWorkbook(wb, `stand-tall-crm-leads-${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast(`${out.length} leads downloaded`);
  } catch (e) { toast(e.message || 'Export failed'); }
}

// ---------- lead detail ----------
async function openLead(l) {
  if (!l) return;
  openSheet('<div class="empty">Loading…</div>');
  const { data: hist } = await sb.from('calls').select('*, by:profiles!agent_id(full_name)').eq('lead_id', l.id).order('called_at', { ascending: false });
  const extra = Object.entries(l.extra || {});
  const waNum = fullNum(l).replace('+', '');
  openSheet(`
    <h3>${esc(l.name || 'No name')}</h3>
    <div><span class="pill ${l.status}">${STATUS[l.status]}</span> <span class="pill ${l.temperature}">${l.temperature}</span></div>
    <div class="kv"><span>Phone</span><span>${esc(l.phone)}</span>
      ${l.place ? `<span>📍 From</span><span><b>${esc(l.place)}</b></span>` : ''}
      ${l.project ? `<span>Project</span><span>${esc(l.project)}</span>` : ''}${l.source ? `<span>Source</span><span>${esc(l.source)}</span>` : ''}${l.budget ? `<span>Budget</span><span>${esc(l.budget)}</span>` : ''}
      ${l.next_followup ? `<span>Follow-up</span><span>${fmt(l.next_followup)}</span>` : ''}
      ${l.visit_done_at ? `<span>🏠 Site visit done</span><span><b>${fmt(l.visit_done_at)}</b></span>` : ''}
      ${isAdmin() ? `<span>Agent</span><span>${esc(l.agent ? l.agent.full_name : 'Unassigned')}</span>` : ''}
      ${extra.map(([k, v]) => `<span>${esc(k)}</span><span>${esc(v)}</span>`).join('')}</div>
    <div class="row" style="margin:12px 0"><button class="btn green" id="dial">📞 Call</button>
      <button class="btn ghost" id="wa">💬 WhatsApp</button></div>
    <button class="btn ghost block sm" id="shp" style="margin-bottom:6px">📤 Share project details on WhatsApp</button>
    <button class="btn ghost block sm" id="vdone" style="margin-bottom:6px">🏠 Site visit done</button>
    <button class="btn ghost block sm" id="logm">Log a call manually</button>
    ${isAdmin() ? `<label>Reassign to</label><select id="reas"><option value="">Unassigned</option>${S.agents.filter(isAgent).map((a) => `<option value="${a.id}" ${a.id === l.assigned_to ? 'selected' : ''}>${esc(a.full_name || a.email)}</option>`).join('')}</select>` : ''}
    <h2>History</h2>
    ${(hist || []).length ? hist.map((c) => `<div class="hist"><b>${STATUS[c.outcome]}</b> ${c.temperature ? `<span class="pill ${c.temperature}">${c.temperature}</span>` : ''}<br>${c.note ? esc(c.note) + '<br>' : ''}<small>${fmt(c.called_at)} · ${esc(c.by ? c.by.full_name : (c.agent_name || 'Former agent'))}${c.duration_sec != null ? (c.duration_sec > 0 ? ' · 📞 ' + fmtDur(c.duration_sec) : ' · not connected') : ''}${c.followup_at ? ' · follow-up ' + fmt(c.followup_at) : ''}</small>${c.visit_done_at ? `<div style="margin-top:3px"><b>🏠 Site visit done: ${fmt(c.visit_done_at)}</b></div>` : ''}${c.ai_summary && c.ai_summary.note ? `<div class="note" style="margin-top:4px">🤖 ${esc(c.ai_summary.note)}</div>` : ''}${c.transcript ? `<details style="margin-top:4px"><summary class="note">📝 Full call in English${c.ai_summary && c.ai_summary.language ? ' (spoken in ' + esc(c.ai_summary.language) + ')' : ''}</summary><div class="note" style="white-space:pre-wrap">${esc((c.ai_summary && c.ai_summary.transcript_en) || c.transcript)}</div></details>` : ''}${c.recording_path ? `<div style="margin-top:6px"><button class="btn ghost sm" data-play="${esc(c.recording_path)}">▶ Play recording</button></div>` : ((c.agent_id === S.profile.id || isAdmin()) && Date.now() - new Date(c.called_at).getTime() < 3 * 864e5 && c.duration_sec !== 0 ? `<div style="margin-top:6px"><button class="btn ghost sm" data-attach="${c.id}" data-lead="${l.id}">🎙 Add recording</button></div>` : '')}</div>`).join('') : '<div class="note">No calls yet</div>'}
    ${isAdmin() ? '<button class="btn red block sm" style="margin-top:12px" id="dl">🗑 Delete this lead</button>' : ''}
    <button class="btn ghost block" style="margin-top:12px" id="cl">Close</button>`);
  $('#cl').onclick = closeSheet;
  if (isAdmin()) $('#dl').onclick = async () => {
    if (!window.confirm(`Delete ${l.name || l.phone} permanently? Their call history will be deleted too.`)) return;
    const { error } = await sb.from('leads').delete().eq('id', l.id);
    if (error) return toast(error.message);
    closeSheet(); toast('Lead deleted'); renderShell();
  };
  $('#dial').onclick = () => { closeSheet(); showCallCard(l, false); };
  $('#logm').onclick = () => openDisposition(l);
  $('#vdone').onclick = () => openDisposition(l, 'visit_done');
  $('#shp').onclick = () => shareProject(l);
  $('#wa').onclick = () => openWhatsApp(l);
  if (isAdmin()) $('#reas').onchange = async (e) => {
    const v = e.target.value || null;
    const { error } = await sb.from('leads').update({ assigned_to: v, assigned_at: v ? new Date().toISOString() : null }).eq('id', l.id);
    toast(error ? error.message : 'Reassigned');
  };
}

// ---------- call recordings (Android app) ----------
const fmtDur = (x) => (x == null ? '' : `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`);
S.callRes = S.callRes || {};
// the Android app asks for a fresh login token before it uploads a recording
window.stSendToken = async () => {
  try {
    const { data } = await sb.auth.getSession();
    const s = data && data.session;
    if (s && inApp() && typeof STApp.setToken === 'function') STApp.setToken(s.access_token, CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, s.user.id);
  } catch (_) {}
};
// the Android app reports what happened on the call: stage call/looking/uploading/rec/norec/recfail/nocall/noperm
window.stCallResult = (r) => {
  if (!r || r.lead == null) return;
  const id = String(r.lead);
  const st = (S.callRes[id] = S.callRes[id] || {});
  if (r.aiNative) st.aiNative = true; // app 2.4+: the phone sends the recording to the AI itself, right after the call
  if (r.stage === 'ai_working') { if (st.aiState !== 'done') st.aiState = 'working'; }
  else if (r.stage === 'ai') { st.ai = r.ai || null; st.transcript = r.transcript || ''; st.aiState = r.ai ? 'done' : 'none'; }
  else if (r.stage === 'ai_fail') { if (st.aiState !== 'done') st.aiState = 'fail'; }
  else Object.assign(st, r);
  renderCallInfo(id);
  if (r.stage === 'ai') applyAi(id);
  // older apps: AI notes only for real conversations (15 seconds or more) to save the free daily AI allowance
  if (r.stage === 'rec' && r.path && !st.aiNative && (st.duration || 0) >= 15) runAi(id, r.path);
  maybeTranslate(id);
};
// messages the app sent while this page was busy or in the background
function replayNative() {
  if (!inApp() || typeof STApp.pendingResults !== 'function') return;
  try { JSON.parse(STApp.pendingResults() || '[]').forEach((r) => window.stCallResult(r)); } catch (_) {}
}
// after the notes are on screen: the whole call in English, saved to the history in the background
function maybeTranslate(id) {
  const st = S.callRes[id];
  if (!st || st.trStarted || !st.ai || !st.transcript || st.stage !== 'rec' || !st.path) return;
  st.trStarted = true;
  translateCall(st.path, st.transcript, st.ai).catch(() => {});
}
async function translateCall(path, transcript, ai) {
  const { data } = await sb.auth.getSession();
  const token = data && data.session && data.session.access_token;
  await fetch('/api/translate-call', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ path, transcript, ai }) });
}
function renderCallInfo(id) {
  const box = document.querySelector(`#cinfo[data-lead="${id}"]`);
  if (!box) return;
  const r = S.callRes[id];
  const p = pending();
  const tracking = inApp() && typeof STApp.callStarted === 'function' && p && String(p.lead.id) === id;
  let t = '';
  if (!r) t = tracking ? '⏳ Checking the call…' : '';
  else if (r.stage === 'noperm') t = 'Allow "Call logs" for STR CRM in phone settings to track calls automatically';
  else if (r.stage === 'nocall') t = 'This call was not found in the phone’s call log';
  else if (r.duration === 0) t = '❌ Call not connected';
  else if (r.duration > 0) {
    t = `✅ Connected · ${fmtDur(r.duration)}`;
    t += { looking: ' · 🎙 Looking for the recording…', uploading: ' · 🎙 Saving the recording…', rec: ' · 🎙 Recording saved', norec: ' · No recording found (is auto call recording on?)', recfail: ' · Recording could not be saved' }[r.stage] || '';
  }
  const ai = r && { working: '🤖 AI is listening to the call and filling this in…', done: '🤖 Filled in by AI from the call. Please check everything, then tap Save.', none: '🤖 AI could not hear any talking in the recording.', fail: '🤖 AI notes are not available for this call. Please fill it in yourself.' }[r.aiState];
  box.innerHTML = esc(t) + (ai ? `<div style="margin-top:4px;color:${r.aiState === 'done' ? '#1f7a4d' : 'inherit'}">${esc(ai)}</div>` : '');
  if (r && r.duration === 0 && !document.querySelector('#oc .chip.on')) { const c = document.querySelector('#oc .chip[data-k="no_answer"]'); if (c) c.click(); }
}
// ---------- AI call notes: recording -> text (any language) -> outcome, notes, visit/follow-up ----------
async function aiAnalyze(blob, leadId, path) {
  const b64 = await new Promise((ok, no) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(',')[1] || '');
    fr.onerror = () => no(fr.error);
    fr.readAsDataURL(blob);
  });
  const { data } = await sb.auth.getSession();
  const token = data && data.session && data.session.access_token;
  const r = await fetch(`/api/analyze-call?lead=${encodeURIComponent(leadId)}&path=${encodeURIComponent(path || '')}`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'text/plain' }, body: b64,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || 'AI error ' + r.status);
  return j;
}
async function runAi(id, path, blob) {
  const st = (S.callRes[id] = S.callRes[id] || {});
  if (st.aiState === 'working' || st.aiState === 'done') return;
  st.aiState = 'working';
  renderCallInfo(id);
  try {
    if (!blob) {
      const { data, error } = await sb.storage.from('call-recordings').download(path);
      if (error) throw error;
      blob = data;
    }
    const res = await aiAnalyze(blob, id, path);
    st.ai = res.ai; st.transcript = res.transcript;
    st.aiState = res.ai ? 'done' : 'none';
    maybeTranslate(id);
  } catch (e) {
    st.aiState = 'fail'; st.aiErr = e.message;
  }
  renderCallInfo(id);
  if (document.querySelector(`#cinfo[data-lead="${id}"]`)) applyAi(id);
  else if (st.aiState === 'done') toast('🤖 AI notes saved to the call history');
}
// fill the open outcome form with what the AI understood (only fields the employee hasn't filled)
function applyAi(id) {
  const st = S.callRes[id];
  const a = st && st.ai;
  if (!a || st.used || st.applied || !document.querySelector(`#cinfo[data-lead="${id}"]`)) return;
  st.applied = true;
  if (a.outcome && !document.querySelector('#oc .chip.on')) { const c = document.querySelector(`#oc .chip[data-k="${a.outcome}"]`); if (c) c.click(); }
  if (a.temperature) { const c = document.querySelector(`#tp .chip[data-k="${a.temperature}"]`); if (c) c.click(); }
  if (a.reason && $('#rs')) {
    const want = a.reason.toLowerCase();
    const chips = [...document.querySelectorAll('#rs .chip')];
    const hit = chips.find((c) => c.dataset.k !== 'Other' && (want.includes(c.dataset.k.toLowerCase()) || c.dataset.k.toLowerCase().includes(want)));
    if (hit) hit.click();
    else { const o = chips.find((c) => c.dataset.k === 'Other'); if (o) { o.click(); $('#rso').value = a.reason; } }
  }
  if (a.project) { const p = S.projects.find((x) => x.name === a.project); if (p && $('#dp-s') && !$('#dp-s').value) $('#dp-s').value = String(p.id); }
  if (a.visit_done_at && $('#vd') && new Date(a.visit_done_at).getTime() <= Date.now() + 10 * 60e3) $('#vd').value = localInput(new Date(a.visit_done_at));
  const fuAt = a.site_visit_at ? new Date(new Date(a.site_visit_at).getTime() - 3600e3).toISOString() : a.followup_at;
  if (fuAt && $('#fu')) $('#fu').value = localInput(new Date(fuAt));
  if ($('#nt') && !$('#nt').value.trim()) {
    const lines = [];
    if (a.site_visit_at) lines.push('🏠 Site visit booked for: ' + fmt(a.site_visit_at));
    if (a.visit_done_at && a.outcome === 'visit_done') lines.push('🏠 Site visit done: ' + fmt(a.visit_done_at));
    if (a.note) lines.push(a.note);
    const extra = [a.bhk, a.budget && 'Budget ' + a.budget].filter(Boolean).join(' · ');
    if (extra && !(a.note || '').toLowerCase().includes((a.budget || a.bhk || '').toLowerCase())) lines.push(extra);
    $('#nt').value = lines.join('\n');
  }
}
async function playRecording(btn, path) {
  btn.disabled = true;
  const { data, error } = await sb.storage.from('call-recordings').createSignedUrl(path, 3600);
  if (error) { btn.disabled = false; return toast(error.message); }
  const a = document.createElement('audio');
  a.controls = true; a.autoplay = true; a.src = data.signedUrl; a.style.width = '100%';
  btn.replaceWith(a);
}
function attachRecording(callId, leadId) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'audio/*';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    const ext = (f.name.split('.').pop() || 'm4a').toLowerCase().replace(/[^a-z0-9]/g, '') || 'm4a';
    const path = `${S.profile.id}/${leadId}/${callId}-${Date.now()}.${ext}`;
    toast('Uploading recording…');
    const { error } = await sb.storage.from('call-recordings').upload(path, f, { contentType: f.type || 'audio/mpeg', upsert: true });
    if (error) return toast(error.message);
    const { error: e2 } = await sb.rpc('set_call_recording', { p_call: Number(callId), p_path: path });
    if (e2) return toast(e2.message);
    toast('🎙 Recording saved. 🤖 AI is reading the call…');
    try {
      const res = await aiAnalyze(f, leadId, path);
      toast('🤖 AI notes added');
      if (res.ai && res.transcript) translateCall(path, res.transcript, res.ai).catch(() => {});
    } catch (e) { toast('AI notes not available: ' + e.message); }
    window.stOpenLead(leadId);
  };
  inp.click();
}
document.addEventListener('click', (e) => {
  const p = e.target.closest('[data-play]');
  if (p) return playRecording(p, p.dataset.play);
  const a = e.target.closest('[data-attach]');
  if (a) attachRecording(a.dataset.attach, a.dataset.lead);
});

// ---------- calling + outcome ----------
const pending = () => { try { return JSON.parse(sessionStorage.getItem('pendingCall')); } catch { return null; } };

function startCall(lead) {
  sessionStorage.setItem('pendingCall', JSON.stringify({ lead, at: Date.now() }));
  delete S.callRes[String(lead.id)];
  // Android app: track this call (duration from the call log, recording from the phone's recorder)
  if (inApp() && typeof STApp.callStarted === 'function') { try { STApp.callStarted(String(lead.id), fullNum(lead)); window.stSendToken(); } catch (_) {} }
  window.location.href = 'tel:' + fullNum(lead);
}

// when the agent comes back to the app after the call, ask what happened
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !S.profile) return;
  const p = pending();
  if (p && Date.now() - p.at > 2500 && !$('#sheet-root .sheet')) openDisposition(p.lead);
});

function openDisposition(lead, preset) {
  const st = { outcome: '', temp: lead.temperature || 'cold', tempTouched: false };
  openSheet(`
    <h3>${preset === 'visit_done' ? '🏠 Site visit done' : 'How did the call go?'}</h3><div class="note">${esc(lead.name || '')} · ${esc(lead.phone)}${lead.place ? ' · 📍 ' + esc(lead.place) : ''}</div>
    <div id="cinfo" class="note" data-lead="${lead.id}" style="margin-top:4px;font-weight:600"></div>
    <label>Outcome</label><div class="chips" id="oc">${OUTCOMES.map((o) => `<button class="chip" data-k="${o.k}">${o.l}</button>`).join('')}</div>
    <div id="vdw" style="display:none"><label>When did the site visit happen? (date &amp; time)</label><input id="vd" type="datetime-local"></div>
    <label>Project discussed</label>${projectPicker('dp', lead.project)}
    <label>Lead temperature</label><div class="chips" id="tp">${['cold', 'warm', 'hot'].map((t) => `<button class="chip ${t} ${t === st.temp ? 'on' : ''}" data-k="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>
    <div id="rsw" style="display:none"><label>Reason (required)</label><div class="chips" id="rs"></div><input id="rso" type="text" placeholder="Type the reason" style="display:none;margin-top:6px"></div>
    <div id="fuw" style="display:none"><label>Follow-up / reminder</label><input id="fu" type="datetime-local"></div>
    <label>What was discussed (optional)</label><textarea id="nt" placeholder="You can leave this blank"></textarea>
    <div class="row" style="margin-top:12px"><button class="btn" id="sv">Save</button><button class="btn gold" id="sn">Save &amp; call next</button></div>
    <button class="btn ghost block sm" style="margin-top:8px" id="sk">Skip (don't log)</button>`);
  $('#oc').onclick = (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    st.outcome = b.dataset.k;
    document.querySelectorAll('#oc .chip').forEach((c) => c.classList.toggle('on', c === b));
    const o = OUTCOMES.find((x) => x.k === st.outcome);
    if (!st.tempTouched && o.t) {
      st.temp = o.t;
      document.querySelectorAll('#tp .chip').forEach((c) => c.classList.toggle('on', c.dataset.k === st.temp));
    }
    st.reason = '';
    const rl = REASONS[st.outcome];
    $('#rsw').style.display = rl ? 'block' : 'none';
    $('#rso').style.display = 'none';
    if (rl) $('#rs').innerHTML = rl.map((r) => `<button class="chip" data-k="${esc(r)}">${esc(r)}</button>`).join('');
    $('#fuw').style.display = o.fu ? 'block' : 'none';
    if (o.fu && !$('#fu').value) $('#fu').value = localInput(tomorrow11());
    $('#vdw').style.display = st.outcome === 'visit_done' ? 'block' : 'none';
    if (st.outcome === 'visit_done') {
      $('#vd').max = localInput(new Date(Date.now() + 10 * 60e3));
      if (!$('#vd').value) $('#vd').value = localInput(new Date());
    }
  };
  $('#rs').onclick = (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    st.reason = b.dataset.k;
    document.querySelectorAll('#rs .chip').forEach((c) => c.classList.toggle('on', c === b));
    $('#rso').style.display = st.reason === 'Other' ? 'block' : 'none';
  };
  $('#tp').onclick = (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    st.temp = b.dataset.k; st.tempTouched = true;
    document.querySelectorAll('#tp .chip').forEach((c) => c.classList.toggle('on', c === b));
  };
  const save = async (next) => {
    if (!st.outcome) return toast('Please choose an outcome');
    const o = OUTCOMES.find((x) => x.k === st.outcome);
    let reason = null;
    if (REASONS[st.outcome]) {
      reason = st.reason === 'Other' ? $('#rso').value.trim() : st.reason;
      if (!reason) return toast('Please choose a reason');
    }
    const fu = o.fu && $('#fu').value ? new Date($('#fu').value).toISOString() : null;
    let visitAt = null;
    if (st.outcome === 'visit_done') {
      if (!$('#vd').value) return toast('Please enter when the site visit happened');
      const v = new Date($('#vd').value);
      if (isNaN(v.getTime())) return toast('Please enter when the site visit happened');
      if (v.getTime() > Date.now() + 10 * 60e3) return toast('The site visit time cannot be in the future');
      visitAt = v.toISOString();
    }
    const row = {
      lead_id: lead.id, agent_id: S.profile.id, outcome: st.outcome, temperature: st.temp, reason,
      note: $('#nt').value.trim() || null, followup_at: fu, ...readProject('dp'),
    };
    if (visitAt) row.visit_done_at = visitAt;
    const { error } = await sb.from('calls').insert(row);
    if (error) return toast(error.message);
    sessionStorage.removeItem('pendingCall');
    if (S.callRes[String(lead.id)]) S.callRes[String(lead.id)].used = true;
    closeSheet(); toast('Saved'); setTimeout(syncAlarms, 800);
    const after = () => (next ? callNext() : refresh());
    if (st.outcome === 'no_answer') return openWhatsApp(lead, after);
    after();
  };
  bindProjectPicker('dp');
  replayNative();
  renderCallInfo(String(lead.id));
  applyAi(String(lead.id));
  $('#sv').onclick = () => save(false);
  $('#sn').onclick = () => save(true);
  $('#sk').onclick = () => { sessionStorage.removeItem('pendingCall'); closeSheet(); };
  if (preset && !document.querySelector('#oc .chip.on')) { const c = document.querySelector(`#oc .chip[data-k="${preset}"]`); if (c) c.click(); }
}

// ---------- Dashboard / stats ----------
// every number opens the exact list of leads behind it
const goLeads = (p) => { S.preset = p; S.tab = 'leads'; renderShell(); };
const goAttr = (p) => `data-go="${esc(JSON.stringify(p))}"`;
function bindGo(el) {
  // the list opens with the tile's name on top (e.g. "Call backs left"), or "Agent · Column" for the admin table
  const titleOf = (x) => {
    if (x.tagName === 'TD') { const tr = x.parentElement, th = x.closest('table').rows[0].cells[x.cellIndex]; return tr.cells[0].innerText.trim() + ' · ' + (x.cellIndex ? th.innerText.trim() : 'All leads'); }
    const sm = x.querySelector('small'); return sm ? sm.innerText.trim() : '';
  };
  el.querySelectorAll('[data-go]').forEach((x) => (x.onclick = () => goLeads({ ...JSON.parse(x.dataset.go), title: titleOf(x) })));
  el.querySelectorAll('[data-calls]').forEach((x) => (x.onclick = () => openTodayCalls(x.dataset.calls, x.dataset.who || '')));
}
const tile = (n, label, go, sub = '', cls = '') => `<button class="stat tap ${cls}" ${go}><b>${n}</b><small>${label}</small>${sub ? `<em>${sub}</em>` : ''}</button>`;
const isConnected = (c) => (c.duration_sec != null ? c.duration_sec > 0 : !['no_answer', 'wrong_number', 'visit_done'].includes(c.outcome));

// today's calls of one agent (same rule as the "dialed" count: a site-visit entry without a call is not a call)
async function openTodayCalls(agentId, who) {
  openSheet('<div class="empty">Loading…</div>');
  const { data, error } = await sb.from('calls').select('id, called_at, outcome, duration_sec, note, lead:leads(*, agent:profiles!assigned_to(full_name,agent_code))')
    .eq('agent_id', agentId).gte('called_at', startOfToday().toISOString()).order('called_at', { ascending: false }).limit(1000);
  if (error) { closeSheet(); return toast(error.message); }
  const rows = (data || []).filter((c) => !(c.outcome === 'visit_done' && c.duration_sec == null));
  const conn = rows.filter(isConnected).length;
  const tm = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });
  openSheet(`<h3>${who ? esc(who) + ' · ' : ''}Calls today (${rows.length})</h3><div class="note">${conn} connected · tap a call to open the lead</div>
    ${rows.length ? rows.map((c, i) => `<div class="hist callrow" data-i="${i}"><b>${esc(c.lead ? c.lead.name || c.lead.phone : 'Lead not in this list any more')}</b> <span class="pill ${esc(c.outcome)}">${esc(STATUS[c.outcome] || c.outcome)}</span><br><small>${tm(c.called_at)}${c.lead ? ' · ' + esc(c.lead.phone) : ''}${c.duration_sec != null ? (c.duration_sec > 0 ? ' · 📞 ' + fmtDur(c.duration_sec) : ' · not connected') : ''}</small></div>`).join('') : '<div class="empty">No calls yet today</div>'}
    <button class="btn ghost block" style="margin-top:12px" id="cl">Close</button>`);
  $('#cl').onclick = closeSheet;
  document.querySelectorAll('#sheet-root .callrow').forEach((x) => (x.onclick = () => { const c = rows[Number(x.dataset.i)]; if (c && c.lead) openLead(c.lead); }));
}

async function viewDash(el) {
  el.innerHTML = '<div class="empty">Loading…</div>';
  const me = S.profile.id, eot = endOfToday().toISOString();
  // call-backs / no-answer retries that are due by tonight (what is still left to do)
  const due = (st) => (isAdmin() ? null : sb.from('leads').select('id', { count: 'exact', head: true }).eq('assigned_to', me).eq('status', st).lte('next_followup', eot));
  const [ls, dsr, cbd, nad] = await Promise.all([sb.rpc('lead_stats'), sb.rpc('day_stats', { p_since: startOfToday().toISOString() }), due('call_back'), due('no_answer')]);
  const dsx = dsr.data || [];
  if (ls.error) return (el.innerHTML = `<div class="empty">${esc(ls.error.message)}</div>`);
  const rows = ls.data || [];
  const ACT = new Set(ACTIVE_STATUSES);
  const agg = (id) => {
    const r = rows.filter((x) => x.assigned_to === id);
    const by = (f) => r.filter(f).reduce((s, x) => s + Number(x.n), 0);
    const st = (k) => by((x) => x.status === k);
    const d = dsx.find((x) => x.agent_id === id) || {};
    return {
      total: by(() => true), new: st('new'), interested: st('interested'), call_back: st('call_back'), no_answer: st('no_answer'),
      site_visit: st('site_visit'), visit_done: st('visit_done'), negotiation: st('negotiation'), booked: st('booked'), not_interested: st('not_interested'),
      // hot / warm = leads still in play (same rule as the Active list), so the tile and the list always match
      hot: by((x) => x.temperature === 'hot' && ACT.has(x.status)), warm: by((x) => x.temperature === 'warm' && ACT.has(x.status)),
      dialed: Number(d.dialed || 0), connected: Number(d.connected || 0),
    };
  };
  if (!isAdmin()) {
    const a = agg(me);
    const cbNow = (cbd && cbd.count) || 0, naNow = (nad && nad.count) || 0;
    const later = (n) => (n > 0 ? `+${n} later` : '');
    el.innerHTML = `<div class="note" style="text-align:center;margin:0 0 8px">Tap any number to see those leads</div><div class="grid">
      ${tile(a.total, 'My leads', goAttr({ status: 'all' }), '', 'full')}
      ${tile(a.dialed, 'Calls today', `data-calls="${esc(me)}"`, a.dialed ? a.connected + ' connected' : '')}
      ${tile(a.new, 'Not called yet', goAttr({ status: 'new', sort: 'old' }))}
      ${tile(naNow, 'No answer · call again', goAttr(naNow ? { status: 'no_answer', fu: 'due', sort: 'fu' } : { status: 'no_answer', sort: 'fu' }), later(a.no_answer - naNow), naNow ? 'todo' : '')}
      ${tile(cbNow, 'Call backs left', goAttr(cbNow ? { status: 'call_back', fu: 'due', sort: 'fu' } : { status: 'call_back', sort: 'fu' }), later(a.call_back - cbNow), cbNow ? 'todo' : '')}
      ${tile(a.hot, '🔥 Hot', goAttr({ status: 'active', temp: 'hot', sort: 'fu' }))}
      ${tile(a.warm, 'Warm', goAttr({ status: 'active', temp: 'warm', sort: 'fu' }))}
      ${tile(a.interested, 'Interested', goAttr({ status: 'interested', sort: 'fu' }))}
      ${tile(a.site_visit, 'Site visits booked', goAttr({ status: 'site_visit', sort: 'fu' }))}
      ${tile(a.visit_done, '🏠 Site visits done', goAttr({ status: 'visit_done' }))}
      ${tile(a.negotiation, 'Negotiation', goAttr({ status: 'negotiation', sort: 'fu' }))}
      ${tile(a.booked, '✅ Booked clients', goAttr({ status: 'booked' }), '', 'gold')}
      ${tile(a.not_interested, 'Not interested', goAttr({ status: 'not_interested' }))}</div>`;
    bindGo(el);
    addCatcherCard(el);
    return;
  }
  const pend = (await sb.from('lead_submissions').select('id', { count: 'exact', head: true }).eq('status', 'pending')).count || 0;
  const unassigned = agg(null).total, total = rows.reduce((s, x) => s + Number(x.n), 0);
  const booked = rows.filter((x) => x.status === 'booked').reduce((t, x) => t + Number(x.n), 0);
  const ag = S.agents.filter(isAgent);
  const cell = (n, p) => `<td class="go" ${goAttr(p)}>${n}</td>`;
  el.innerHTML = `${pend ? `<div class="card" id="pap" style="cursor:pointer;border:1px solid #e0bb73;text-align:center"><b>📝 ${pend} lead${pend > 1 ? 's' : ''} waiting for your approval</b><div class="note">Tap to review</div></div>` : ''}<div class="grid">${tile(total, 'Total leads', goAttr({ status: 'all' }))}${tile(unassigned, 'Unassigned', goAttr({ status: 'all', agent: 'none' }))}
  ${tile(booked, '✅ Booked clients', goAttr({ status: 'booked' }), '', 'gold full')}</div>
  <div class="note">Tap any number to see those leads. Connected = calls today that got through.</div>
  <div class="tablewrap"><table><tr><th>Agent</th><th>Leads</th><th>New</th><th>Connected (target ${TARGET_CONN})</th><th>Interested</th><th>Call back</th><th>No answer</th><th>Visit booked</th><th>Visit done</th><th>Negotiation</th><th>Booked</th><th>Not int.</th><th>Hot</th><th>Warm</th></tr>
  ${ag.map((a) => { const x = agg(a.id), A = { agent: a.id }; return `<tr><td class="go" ${goAttr({ ...A, status: 'all' })}>${esc(a.full_name || a.email)}</td>${cell(x.total, { ...A, status: 'all' })}${cell(x.new, { ...A, status: 'new', sort: 'old' })}<td class="go" data-calls="${esc(a.id)}" data-who="${esc(a.full_name || a.email)}"><b>${x.connected}</b> <small>of ${x.dialed} dialed</small></td>${cell(x.interested, { ...A, status: 'interested', sort: 'fu' })}${cell(x.call_back, { ...A, status: 'call_back', sort: 'fu' })}${cell(x.no_answer, { ...A, status: 'no_answer', sort: 'fu' })}${cell(x.site_visit, { ...A, status: 'site_visit', sort: 'fu' })}${cell(x.visit_done, { ...A, status: 'visit_done' })}${cell(x.negotiation, { ...A, status: 'negotiation', sort: 'fu' })}${cell(x.booked, { ...A, status: 'booked' })}${cell(x.not_interested, { ...A, status: 'not_interested' })}${cell(x.hot, { ...A, status: 'active', temp: 'hot', sort: 'fu' })}${cell(x.warm, { ...A, status: 'active', temp: 'warm', sort: 'fu' })}</tr>`; }).join('')}</table></div>`;
  bindGo(el);
  if ($('#pap')) $('#pap').onclick = () => { S.tab = 'appr'; renderShell(); };
  addCatcherCard(el);
  sb.rpc('recordings_usage').then(({ data }) => {
    const u = data && data[0];
    if (u) el.insertAdjacentHTML('beforeend', `<div class="note" style="margin-top:10px">🎙 Call recordings: ${u.files} saved · ${(Number(u.bytes) / 1048576).toFixed(0)} MB of the free 1 GB. Recordings older than 30 days are deleted automatically (leads with a site visit, negotiation or booking are kept).</div>`);
  });
}

// ---------- WhatsApp lead catcher (Android app, on the phone that gets the ad chats) ----------
const hasCatcher = () => inApp() && typeof STApp.catcherStatus === 'function';
function addCatcherCard(el) {
  if (!hasCatcher()) return;
  el.insertAdjacentHTML('beforeend', '<div class="card" id="catcher" style="margin-top:12px"></div>');
  renderCatcher();
}
async function renderCatcher() {
  const el = $('#catcher');
  if (!el || !hasCatcher()) return;
  let st = {};
  try { st = JSON.parse(STApp.catcherStatus() || '{}'); } catch (_) {}
  const live = st.on && st.access;
  const local = (st.log || []).slice(-6).reverse();
  el.innerHTML = `<b>📲 WhatsApp lead catcher</b>
    <div class="note">New chats on WhatsApp Business from numbers you haven't saved become leads automatically, given turn by turn, with the project read from the first message. Turn this on only on the phone that gets your ad chats.</div>
    <div style="margin:8px 0;font-weight:700">${live ? '🟢 On: catching new chats' : st.on ? '🟠 One more step: allow notification access' : '⚪ Off'}</div>
    ${st.wa === false ? '<div class="note" style="color:#b45309">WhatsApp Business is not installed on this phone.</div>' : ''}
    ${!st.on ? '<button class="btn gold block sm" id="cton">Turn on</button>' : ''}
    ${st.on && !st.access ? `<button class="btn gold block sm" id="ctacc">Allow notification access</button>
      <div class="note" style="margin-top:6px">Turn ON <b>STR CRM</b> in the list. If Android says "Restricted setting", tap <b>Open App info</b> below, then ⋮ (top right) → <b>Allow restricted settings</b>, and try again.</div>
      <button class="btn ghost block sm" id="ctinfo" style="margin-top:6px">Open App info</button>` : ''}
    ${st.on && !st.contacts ? '<button class="btn ghost block sm" id="ctcon" style="margin-top:6px">Allow contacts (so saved contacts are skipped)</button>' : ''}
    ${st.queued ? `<div class="note">⏳ ${st.queued} chat(s) waiting for internet</div>` : ''}
    <div id="ctrec" class="note" style="margin-top:8px"></div>
    ${local.length ? `<details style="margin-top:6px"><summary class="note">Phone log</summary><div class="note">${local.map((x) => `${esc(x.at)} · ${esc(x.st)}${x.who ? ' · ' + esc(x.who) : ''}${x.info ? ' · ' + esc(x.info) : ''}`).join('<br>')}</div></details>` : ''}
    ${st.on ? '<button class="btn ghost block sm" id="ctoff" style="margin-top:8px">Turn off</button>' : ''}`;
  const on = (id, f) => { if ($(id)) $(id).onclick = f; };
  on('#cton', async () => {
    const { data, error } = await sb.rpc('catcher_register', { p_label: 'Android phone' });
    if (error || !data) return toast((error && error.message) || 'Could not turn on');
    STApp.catcherSetup(String(data), CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
    if (!st.contacts) STApp.askContacts();
    else if (!st.access) STApp.openNotifAccess();
    renderCatcher();
  });
  on('#ctacc', () => STApp.openNotifAccess());
  on('#ctinfo', () => STApp.openAppInfo());
  on('#ctcon', () => STApp.askContacts());
  on('#ctoff', () => { STApp.catcherOff(); renderCatcher(); });
  if (st.on) {
    const { data } = await sb.rpc('catcher_recent');
    const rec = (data || []).slice(0, 5);
    if ($('#ctrec')) $('#ctrec').innerHTML = rec.length
      ? '<b>Last caught</b><br>' + rec.map((r) => `${fmt(r.at)} · ${esc(r.name || r.phone || '')}${r.status === 'created' ? ` → <b>${esc(r.owner || 'unassigned')}</b>${r.project ? ' · ' + esc(r.project) : ''}` : r.status === 'exists' ? ' · already in CRM' : ' · ' + esc(r.status)}`).join('<br>')
      : 'Nothing caught yet. Send a WhatsApp message from a number not saved on this phone to test.';
  }
}
window.stCatcherRefresh = () => renderCatcher();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') renderCatcher(); });

// ---------- Import (admin) ----------
function viewImport(el) {
  el.innerHTML = `<div class="card"><b>Upload Excel / CSV</b>
    <div class="note">Needs a name column and a phone column. Duplicate phone numbers (inside the file or already in the CRM) are skipped automatically.</div>
    <input type="file" id="file" accept=".xlsx,.xls,.csv" style="margin-top:8px"></div><div id="map"></div>`;
  $('#file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
    if (!rows.length) return toast('File is empty');
    const headers = Object.keys(rows[0]);
    const g = H.guessCols(headers);
    const opts = (sel) => `<option value="">— none —</option>${headers.map((h) => `<option ${h === sel ? 'selected' : ''}>${esc(h)}</option>`).join('')}`;
    $('#map').innerHTML = `<div class="card"><b>${rows.length} rows found</b>
      <label>Name column</label><select id="cn">${opts(g.name)}</select>
      <label>Phone column</label><select id="cp">${opts(g.phone)}</select>
      <label>Project column (optional)</label><select id="cj">${opts(g.project)}</select>
      <label>Source column (optional)</label><select id="cs">${opts(g.source)}</select>
      <label>Budget column (optional)</label><select id="cb">${opts(g.budget)}</select>
      <label>Society / building name column (where the data is from)</label><select id="cso">${opts(g.society)}</select>
      <label>Area / location column (optional)</label><select id="car">${opts(g.area)}</select>
      <label>Batch name</label><input id="bn" type="text" value="${esc(f.name.replace(/\.[^.]+$/, '') + ' ' + new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}">
      <div id="sum" class="note"></div><button class="btn gold block" id="imp" style="margin-top:10px">Import</button><div id="prog" class="note"></div></div>`;
    const calc = () => { const r = H.buildLeads(rows, $('#cn').value, $('#cp').value, { project: $('#cj').value, source: $('#cs').value, budget: $('#cb').value, society: $('#cso').value, area: $('#car').value }); $('#sum').innerHTML = `Valid unique numbers: <b>${r.leads.length}</b> · Invalid/blank: ${r.invalid} · Duplicates in file: ${r.dupInFile}`; return r; };
    ['#cn', '#cp', '#cj', '#cs', '#cb', '#cso', '#car'].forEach((i) => ($(i).onchange = calc)); calc();
    $('#imp').onclick = async () => {
      if (!$('#cp').value) return toast('Choose the phone column');
      const r = calc(); $('#imp').disabled = true;
      let added = 0;
      for (let i = 0; i < r.leads.length; i += 500) {
        $('#prog').textContent = `Importing… ${Math.min(i + 500, r.leads.length)} / ${r.leads.length}`;
        const { data, error } = await sb.rpc('import_leads', { p_rows: r.leads.slice(i, i + 500), p_batch: $('#bn').value.trim() || null });
        if (error) { $('#imp').disabled = false; return toast(error.message); }
        added += data;
      }
      S.distBatch = $('#bn').value.trim();
      $('#prog').innerHTML = `✅ <b>${added}</b> new leads added · <b>${r.leads.length - added}</b> already in CRM (skipped) · ${r.dupInFile} duplicates in file · ${r.invalid} invalid.<br><br><button class="btn gold block" id="gt">🔁 Give turn by turn now (one each)</button><button class="btn ghost block" style="margin-top:8px" id="gd">Give by number ranges instead ›</button>`;
      $('#gd').onclick = () => { S.tab = 'dist'; renderShell(); };
      $('#gt').onclick = async () => { $('#gt').disabled = true; const n = await giveTurnwise($('#bn').value.trim() || null); toast(`✅ ${n} leads given turn by turn`); S.tab = 'dist'; renderShell(); };
    };
  };
}

// hand out all unassigned leads of a batch one by one: Kafil, Shahzeb, Kafil, Shahzeb...
async function giveTurnwise(batch) {
  let total = 0;
  for (;;) {
    let q = sb.from('leads').select('id').is('assigned_to', null).order('created_at').order('id').limit(500);
    if (batch && batch !== 'ALL') q = q.eq('batch', batch);
    const { data, error } = await q;
    if (error) { toast(error.message); break; }
    if (!data.length) break;
    const { data: n, error: e2 } = await sb.rpc('assign_turnwise', { p_ids: data.map((x) => x.id) });
    if (e2) { toast(e2.message); break; }
    total += n;
    toast(`${total} leads given…`);
    if (data.length < 500) break;
  }
  return total;
}

// ---------- Distribute (admin) ----------
async function viewDist(el) {
  el.innerHTML = '<div class="empty">Loading…</div>';
  const [bs, st] = await Promise.all([sb.rpc('unassigned_batches'), sb.rpc('lead_stats')]);
  if (bs.error) return (el.innerHTML = `<div class="empty">${esc(bs.error.message)}</div>`);
  const batches = bs.data || [], data = st.data || [];
  const ag = S.agents.filter(isAgent);
  const sum = (f) => data.filter(f).reduce((s, x) => s + Number(x.n), 0);
  const allUn = batches.reduce((s, b) => s + Number(b.n), 0);
  const opts = [['ALL', `All unassigned leads (${allUn})`], ...batches.map((b) => [b.batch || '', `${b.batch || 'Added manually'} (${b.n})`])];
  let sel = S.distBatch && opts.find((o) => o[0] === S.distBatch) ? S.distBatch : opts[1] ? opts[1][0] : 'ALL';
  const total = () => (sel === 'ALL' ? allUn : Number((batches.find((b) => (b.batch || '') === sel) || {}).n || 0));

  el.innerHTML = `
  ${allUn ? `<div class="card"><b>Give leads by number</b>
    <div class="note">Leads are numbered 1, 2, 3… in the order they were uploaded. Example: Agent A gets 1 to 50, Agent B gets 51 to 100.</div>
    <label>Which upload?</label><select id="bsel">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    <div id="tot" class="note"></div>
    ${ag.map((a) => `<div class="row" style="margin-top:8px;align-items:end"><div style="flex:1.4"><b>${esc(a.full_name || a.email)}</b></div>
      <input type="number" min="1" class="rf" data-id="${a.id}" placeholder="From"><input type="number" min="1" class="rt" data-id="${a.id}" placeholder="To"></div>`).join('')}
    <div class="row" style="margin-top:12px"><button class="btn ghost" id="eq">Split equally</button><button class="btn gold" id="go">Distribute</button></div>
    <button class="btn block" style="margin-top:8px" id="tw">🔁 Give turn by turn (1 each, alternating)</button></div>`
  : '<div class="card empty">No unassigned leads. Upload a new Excel in the Import tab.</div>'}
  <h2>Current leads with each agent</h2>
  ${ag.map((a) => { const tot = sum((x) => x.assigned_to === a.id), nw = sum((x) => x.assigned_to === a.id && x.status === 'new');
    return `<div class="card"><b>${esc(a.full_name || a.email)}</b> <span class="note">${tot} leads · ${nw} not yet called</span>
    <div class="row" style="margin-top:8px"><input type="number" min="1" class="tb" data-id="${a.id}" placeholder="How many to take back?"><button class="btn ghost sm back-btn" data-id="${a.id}" data-n="${nw}" style="flex:none">Take back untouched</button></div></div>`; }).join('')}`;

  if (allUn) {
    const upd = () => { $('#tot').innerHTML = `This upload has <b>${total()}</b> leads (numbers 1 to ${total()}).`; };
    upd();
    $('#bsel').onchange = (e) => { sel = e.target.value; S.distBatch = sel; upd(); document.querySelectorAll('.rf,.rt').forEach((i) => (i.value = '')); };
    $('#tw').onclick = async () => { if (!confirm(`Give all ${total()} leads one by one in turn to the agents?`)) return; $('#tw').disabled = true; const n = await giveTurnwise(sel); toast(`✅ ${n} leads given turn by turn`); viewDist(el); };
    $('#eq').onclick = () => {
      const t = total(), per = Math.ceil(t / ag.length);
      ag.forEach((a, i) => {
        const f = i * per + 1, to = Math.min(t, (i + 1) * per);
        el.querySelector(`.rf[data-id="${a.id}"]`).value = f <= t ? f : '';
        el.querySelector(`.rt[data-id="${a.id}"]`).value = f <= t ? to : '';
      });
    };
    $('#go').onclick = async () => {
      const t = total(), plan = [];
      for (const a of ag) {
        const f = parseInt(el.querySelector(`.rf[data-id="${a.id}"]`).value, 10), to = parseInt(el.querySelector(`.rt[data-id="${a.id}"]`).value, 10);
        if (isNaN(f) && isNaN(to)) continue;
        if (isNaN(f) || isNaN(to) || f < 1 || to < f || to > t) return toast(`Check the numbers for ${a.full_name || a.email} (1 to ${t})`);
        plan.push({ agent: a.id, from: f, to });
      }
      if (!plan.length) return toast('Enter a From and To number for at least one agent');
      const sorted = [...plan].sort((x, y) => x.from - y.from);
      for (let i = 1; i < sorted.length; i++) if (sorted[i].from <= sorted[i - 1].to) return toast('Number ranges overlap. Please fix.');
      $('#go').disabled = true;
      const { data: n, error } = await sb.rpc('distribute_plan', { p_batch: sel === 'ALL' ? null : sel, p_plan: plan });
      if (error) { $('#go').disabled = false; return toast(error.message); }
      toast(`${n} leads given`); viewDist(el);
    };
  }
  el.querySelectorAll('.back-btn').forEach((b) => (b.onclick = async () => {
    const inp = el.querySelector(`.tb[data-id="${b.dataset.id}"]`);
    const n = parseInt(inp.value || '0', 10) || parseInt(b.dataset.n, 10);
    if (!n) return toast('Nothing to take back');
    const { data: back, error: e } = await sb.rpc('return_leads', { p_agent: b.dataset.id, p_count: n });
    toast(e ? e.message : `${back} leads taken back`); if (!e) viewDist(el);
  }));
}

// ---------- projects ----------
const PCATS = [['under_construction', 'Under Construction'], ['ready_to_move', 'Ready to Move'], ['resale', 'Resale'], ['rental', 'Rental'], ['commercial', 'Commercial']];
const pcatName = (k) => (PCATS.find((c) => c[0] === k) || ['', ''])[1];
let projCat = 'all';
async function loadProjects() {
  const { data } = await sb.from('projects').select('*').order('name');
  S.projects = data || [];
}
// dropdown of admin-defined projects + "Other" with a free-text box
function projectPicker(id, current) {
  const act = S.projects.filter((p) => p.active);
  const known = act.find((p) => p.name === current);
  return `<select id="${id}-s"><option value="">— Not discussed —</option>
    ${act.map((p) => `<option value="${p.id}" ${known && known.id === p.id ? 'selected' : ''}>${esc(p.name)}${p.location ? ' · ' + esc(p.location) : ''}${p.category && p.category !== 'under_construction' ? ' (' + esc(pcatName(p.category)) + ')' : ''}</option>`).join('')}
    <option value="other">Other / new project…</option></select>
    <input id="${id}-o" type="text" placeholder="Type the project name" style="display:none;margin-top:6px">`;
}
function bindProjectPicker(id) {
  $('#' + id + '-s').onchange = (e) => {
    const o = $('#' + id + '-o');
    o.style.display = e.target.value === 'other' ? 'block' : 'none';
    if (e.target.value === 'other') o.focus();
  };
}
function readProject(id) {
  const v = $('#' + id + '-s').value;
  if (v === 'other') return { project_other: $('#' + id + '-o').value.trim() || null };
  return v ? { project_id: Number(v) } : {};
}
function projectName(id) {
  const v = $('#' + id + '-s').value;
  if (v === 'other') return $('#' + id + '-o').value.trim() || null;
  const p = S.projects.find((x) => String(x.id) === v);
  return p ? p.name : null;
}

// ---------- Projects (admin) ----------
async function viewProjects(el) {
  await loadProjects();
  const { data: oth } = await sb.from('calls').select('project_other').not('project_other', 'is', null).limit(500);
  const names = new Set(S.projects.map((p) => p.name.toLowerCase()));
  const suggested = [...new Set((oth || []).map((r) => r.project_other.trim()))].filter((n) => n && !names.has(n.toLowerCase()));
  el.innerHTML = `<button class="btn gold block" id="np">＋ Add project</button><button class="btn ghost block" id="mt" style="margin-top:8px">💬 WhatsApp message templates</button>
  ${suggested.length ? `<h2>Mentioned by agents (not in your list)</h2>${suggested.map((n) => `<div class="card lead"><div class="nm">${esc(n)}</div><button class="btn sm" data-add="${esc(n)}" style="flex:none">Add to list</button></div>`).join('')}` : ''}
  <div class="chips" id="pcats" style="margin-top:14px">${[['all', 'All']].concat(PCATS).map(([k, n]) => `<button class="chip ${projCat === k ? 'on' : ''}" data-cat="${k}">${n} (${k === 'all' ? S.projects.length : S.projects.filter((p) => p.category === k).length})</button>`).join('')}</div>
  <h2>${projCat === 'all' ? 'Your projects' : pcatName(projCat)} (${S.projects.filter((p) => projCat === 'all' || p.category === projCat).length})</h2>
  ${S.projects.filter((p) => projCat === 'all' || p.category === projCat).map((p) => `<div class="card lead" data-id="${p.id}"><div><div class="nm">${esc(p.name)}</div>
    <div class="ph">${esc([pcatName(p.category), p.location, p.property_type, p.price_range].filter(Boolean).join(' · '))}</div>
    <div class="sub">${p.active ? 'Active' : '<span class="over">Hidden from agents</span>'}</div></div><span style="color:var(--muted)">Edit ›</span></div>`).join('') || '<div class="empty">No projects in this category yet.</div>'}`;
  el.querySelectorAll('[data-cat]').forEach((b) => (b.onclick = () => { projCat = b.dataset.cat; viewProjects(el); }));
  $('#np').onclick = () => editProject(null, el);
  $('#mt').onclick = manageTemplates;
  el.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => editProject({ name: b.dataset.add, active: true }, el)));
  el.querySelectorAll('.lead[data-id]').forEach((c) => (c.onclick = () => editProject(S.projects.find((p) => String(p.id) === c.dataset.id), el)));
}
function editProject(p, el) {
  const isNew = !p || !p.id;
  p = p || { active: true };
  openSheet(`<h3>${isNew ? 'Add project' : 'Edit project'}</h3>
    <label>Category</label><select id="pc2">${PCATS.map(([k, n]) => `<option value="${k}" ${(p.category || (projCat !== 'all' ? projCat : 'under_construction')) === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <label>Project / listing name</label><input id="pn" type="text" value="${esc(p.name || '')}">
    <label>Location / area</label><input id="pl" type="text" value="${esc(p.location || '')}" placeholder="e.g. Kondhwa, Pune">
    <label>Type</label><input id="pt" type="text" value="${esc(p.property_type || '')}" placeholder="e.g. 1/2/3 BHK flats">
    <label>Price range</label><input id="pr" type="text" value="${esc(p.price_range || '')}" placeholder="e.g. 45L - 85L">
    <label>Video / brochure link (sent to customers)</label><input id="pv" type="text" value="${esc(p.video_url || '')}" placeholder="Instagram reel, YouTube or brochure link">
    <label>Details (shown to the team)</label><textarea id="pd" placeholder="Possession date, amenities, RERA no., offers...">${esc(p.details || '')}</textarea>
    <label><input type="checkbox" id="pa" ${p.active ? 'checked' : ''}> Show to agents</label>
    <div class="row" style="margin-top:14px"><button class="btn ghost" id="pc">Cancel</button><button class="btn gold" id="ps">Save</button></div>`);
  $('#pc').onclick = closeSheet;
  $('#ps').onclick = async () => {
    const name = $('#pn').value.trim();
    if (!name) return toast('Enter the project name');
    const row = { name, category: $('#pc2').value, location: $('#pl').value.trim() || null, property_type: $('#pt').value.trim() || null,
      price_range: $('#pr').value.trim() || null, video_url: $('#pv').value.trim() || null, details: $('#pd').value.trim() || null, active: $('#pa').checked };
    const q = isNew ? sb.from('projects').insert(row) : sb.from('projects').update(row).eq('id', p.id);
    const { error } = await q;
    if (error) return toast(error.code === '23505' ? 'A project with this name already exists' : error.message);
    closeSheet(); toast('Saved'); viewProjects(el);
  };
}

// ---------- online lead alarm (Meta / website / portal leads) ----------
let ringCtx = null, ringTimer = null, ringing = false;
const seenKey = () => 'stcrm-ringed-' + (S.profile ? S.profile.id : '');
const ringedIds = () => { try { return JSON.parse(localStorage.getItem(seenKey()) || '[]'); } catch (_) { return []; } };
const markRinged = (id) => { try { localStorage.setItem(seenKey(), JSON.stringify(ringedIds().concat(id).slice(-200))); } catch (_) {} };
// phones only allow sound after a tap, so unlock the audio on the first touch
['click', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => {
  try { if (!ringCtx) ringCtx = new (window.AudioContext || window.webkitAudioContext)(); if (ringCtx.state === 'suspended') ringCtx.resume(); } catch (_) {}
}, { passive: true }));
function beep(freq, t0, dur) {
  const o = ringCtx.createOscillator(), g = ringCtx.createGain();
  o.type = 'triangle'; o.frequency.value = freq; o.connect(g); g.connect(ringCtx.destination);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.6, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.start(t0); o.stop(t0 + dur + 0.05);
}
function ringOnce() {
  try { if (navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 400]); } catch (_) {}
  if (!ringCtx || ringCtx.state !== 'running') return;
  const t = ringCtx.currentTime;
  [659, 784, 659, 1047].forEach((f, i) => beep(f, t + i * 0.22, 0.2));
  [659, 784, 659, 1047].forEach((f, i) => beep(f, t + 1 + i * 0.22, 0.2));
}
function stopRing() {
  ringing = false; clearInterval(ringTimer); ringTimer = null;
  try { if (navigator.vibrate) navigator.vibrate(0); } catch (_) {}
  const b = $('#ringbox'); if (b) b.remove();
}
function showRing(l) {
  if (ringing) return;
  ringing = true; markRinged(l.id);
  document.body.insertAdjacentHTML('beforeend', `<div id="ringbox" style="position:fixed;inset:0;z-index:9999;background:#0d1a2e;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center">
    <div style="font-size:56px">📣</div><div style="font-size:22px;font-weight:700;color:#e3b95a">New ${esc(l.source === 'Meta Ads' ? 'Meta' : (l.source || 'online'))} lead!</div>
    <div style="font-size:26px;font-weight:700">${esc(l.name || 'New enquiry')}</div><div style="font-size:20px">${esc(l.phone)}</div>
    ${l.project ? `<div style="opacity:.85">${esc(l.project)}</div>` : ''}
    <button class="btn gold block" id="rpick" style="margin-top:18px;font-size:20px;padding:16px">📞 Pick up &amp; call now</button>
    <button class="btn ghost block" id="rlater" style="color:#fff;border-color:#fff">Later</button></div>`);
  ringOnce(); ringTimer = setInterval(ringOnce, 2200);
  $('#rpick').onclick = () => { stopRing(); S.tab = 'today'; renderShell(); showCallCard(l, false); };
  $('#rlater').onclick = () => { stopRing(); if (S.tab === 'today') renderShell(); };
}
async function checkOnlineLeads() {
  if (!S.profile || isAdmin() || ringing || document.visibilityState !== 'visible') return;
  const since = new Date(Date.now() - 30 * 60000).toISOString();
  const { data } = await sb.from('leads').select('*').eq('assigned_to', S.profile.id).eq('batch', 'auto').eq('status', 'new').eq('call_count', 0).gte('assigned_at', since).order('assigned_at');
  const seen = ringedIds();
  const l = (data || []).find((x) => !seen.includes(x.id));
  if (l) showRing(l);
}
setInterval(checkOnlineLeads, 12000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkOnlineLeads(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'newlead') checkOnlineLeads(); });

// ---------- add lead ----------
const SOURCES = ['Cold call', 'Walk-in', 'Referral', 'Facebook', 'OLX', 'Website', 'Other'];
function openAddLead(done) {
  openSheet(`<h3>Add lead</h3>
    <label>Name</label><input id="an" type="text">
    <label>Phone</label><input id="ap" type="text" inputmode="tel">
    <label>Project (optional)</label>${projectPicker('aj')}
    <label>Budget (optional)</label><input id="ab" type="text">
    ${isAdmin() ? '' : '<label>Note (who is this person, how do you know them?)</label><textarea id="anote"></textarea><div class="note">Admin will check and approve this lead. Once approved it comes to your list.</div>'}
    <label>Source</label><select id="as">${SOURCES.map((x) => `<option>${x}</option>`).join('')}</select>
    ${isAdmin() ? `<label>Assign to</label><select id="aa"><option value="turn">🔁 Turn by turn (next in line)</option><option value="">Keep unassigned</option>${S.agents.filter(isAgent).map((a) => `<option value="${a.id}">${esc(a.full_name || a.email)}</option>`).join('')}</select>` : ''}
    <div class="row" style="margin-top:14px"><button class="btn ghost" id="ac">Cancel</button><button class="btn gold" id="asv">Save</button></div>`);
  bindProjectPicker('aj');
  $('#ac').onclick = closeSheet;
  $('#asv').onclick = async () => {
    const norm = H.normPhone($('#ap').value);
    if (!norm) return toast('Enter a valid 10-digit phone number');
    if (!isAdmin()) {
      const { error: se } = await sb.from('lead_submissions').insert({
        agent_id: S.profile.id, name: $('#an').value.trim(), phone: $('#ap').value.trim(), phone_norm: norm,
        project: projectName('aj'), budget: $('#ab').value.trim() || null, source: $('#as').value, note: $('#anote').value.trim() || null });
      if (se) return toast(se.message);
      closeSheet(); toast('Sent to admin for approval'); if (done) done();
      return;
    }
    const turn = $('#aa').value === 'turn';
    const to = turn ? null : ($('#aa').value || null);
    const { data: nl, error } = await sb.from('leads').insert({
      name: $('#an').value.trim(), phone: $('#ap').value.trim(), phone_norm: norm,
      project: projectName('aj'), budget: $('#ab').value.trim() || null, source: $('#as').value,
      assigned_to: to, assigned_at: to ? new Date().toISOString() : null,
    }).select('id').single();
    if (!error && turn) { const { error: te } = await sb.rpc('assign_turnwise', { p_ids: [nl.id] }); if (te) toast(te.message); }
    if (error) return toast(error.code === '23505' ? 'This number already exists in the CRM' : error.message);
    closeSheet(); toast('Lead added'); if (done) done();
  };
}

// ---------- Team (admin) ----------
async function viewApprovals(el) {
  el.innerHTML = '<div class="empty">Loading…</div>';
  const { data, error } = await sb.from('lead_submissions').select('*, by:profiles!agent_id(full_name)').eq('status', 'pending').order('created_at');
  if (error) return (el.innerHTML = `<div class="empty">${esc(error.message)}</div>`);
  const rows = data || [];
  el.innerHTML = `<button class="btn ghost sm" id="bk2">← Dashboard</button><h2>Leads waiting for approval (${rows.length})</h2>
  ${rows.length ? rows.map((r) => `<div class="card"><b>${esc(r.name || 'No name')}</b> · <a href="tel:${esc(r.phone)}">${esc(r.phone)}</a>
    <div class="note">Added by <b>${esc(r.by ? r.by.full_name : '')}</b> · ${fmt(r.created_at)}</div>
    <div class="note">${[r.project && 'Project: ' + esc(r.project), r.budget && 'Budget: ' + esc(r.budget), r.source && 'Source: ' + esc(r.source)].filter(Boolean).join(' · ')}</div>
    ${r.note ? `<div class="note">${esc(r.note)}</div>` : ''}
    <div class="row" style="margin-top:6px"><button class="btn gold sm" data-a="${r.id}">✅ Approve</button><button class="btn ghost sm" data-x="${r.id}">❌ Reject</button></div></div>`).join('') : '<div class="empty">Nothing waiting</div>'}`;
  $('#bk2').onclick = () => { S.tab = 'dash'; renderShell(); };
  el.querySelectorAll('[data-a]').forEach((b) => (b.onclick = async () => { b.disabled = true; const { error: e } = await sb.rpc('approve_submission', { p_id: Number(b.dataset.a) }); if (e) { b.disabled = false; return toast(e.message); } toast('Approved and given to the agent'); viewApprovals(el); }));
  el.querySelectorAll('[data-x]').forEach((b) => (b.onclick = async () => { const why = window.prompt('Reason for rejecting (optional):'); if (why === null) return; const { error: e } = await sb.rpc('reject_submission', { p_id: Number(b.dataset.x), p_reason: why.trim() }); if (e) return toast(e.message); toast('Rejected'); viewApprovals(el); }));
}

async function viewDisposed(el) {
  const f = { agent: '', range: 'today', outcome: '', from: '', to: '' };
  const ag = S.agents.filter(isAgent);
  el.innerHTML = `<h2>Disposed leads</h2><div class="note">Leads your agents closed as not interested or wrong number, with their reasons.</div>
  <select id="da" style="margin-top:8px"><option value="">All agents</option>${ag.map((a) => `<option value="${a.id}">${esc(a.full_name || a.email)}</option>`).join('')}</select>
  <div class="chips" id="dr" style="margin-top:8px">${[['today', 'Today'], ['yest', 'Yesterday'], ['week', 'Last 7 days'], ['month', 'Last 30 days'], ['custom', 'Custom dates'], ['all', 'All time']].map(([k, v]) => `<button class="chip" data-k="${k}">${v}</button>`).join('')}</div>
  <div id="cw" class="row" style="display:none;margin-top:8px"><div style="flex:1"><label>From</label><input id="cf" type="date"></div><div style="flex:1"><label>To</label><input id="ct" type="date"></div></div>
  <div class="chips" id="do" style="margin-top:8px">${[['', 'Both'], ['not_interested', 'Not interested'], ['wrong_number', 'Wrong number']].map(([k, v]) => `<button class="chip" data-k="${k}">${v}</button>`).join('')}</div>
  <div id="dsum" class="note" style="margin:8px 0"></div><div id="dl"></div>`;
  const range = () => {
    const t = startOfToday(), d = (n) => new Date(t.getTime() + n * 864e5);
    if (f.range === 'custom') {
      const a = f.from ? new Date(f.from + 'T00:00:00') : new Date(2020, 0, 1);
      const b = f.to ? new Date(new Date(f.to + 'T00:00:00').getTime() + 864e5) : d(1);
      return [a, b];
    }
    return { today: [t, d(1)], yest: [d(-1), t], week: [d(-6), d(1)], month: [d(-29), d(1)], all: [new Date(2020, 0, 1), d(1)] }[f.range];
  };
  const load = async () => {
    document.querySelectorAll('#dr .chip').forEach((c) => c.classList.toggle('on', c.dataset.k === f.range));
    document.querySelectorAll('#do .chip').forEach((c) => c.classList.toggle('on', c.dataset.k === f.outcome));
    $('#cw').style.display = f.range === 'custom' ? 'flex' : 'none';
    $('#dl').innerHTML = '<div class="empty">Loading…</div>';
    const [a, b] = range();
    const { data, error } = await sb.rpc('disposed_calls', { p_agent: f.agent || null, p_from: a.toISOString(), p_to: b.toISOString() });
    if (error) return ($('#dl').innerHTML = `<div class="empty">${esc(error.message)}</div>`);
    const rows = (data || []).filter((r) => !f.outcome || r.outcome === f.outcome);
    const cnt = {}; rows.forEach((r) => { const k = r.reason || 'No reason'; cnt[k] = (cnt[k] || 0) + 1; });
    $('#dsum').innerHTML = `<b>${rows.length}</b> disposed` + (rows.length ? ' · ' + Object.entries(cnt).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${esc(k)}: ${v}`).join(' · ') : '');
    $('#dl').innerHTML = rows.length ? rows.map((r) => `<div class="card"><b>${esc(r.name || 'No name')}</b> · <a href="tel:${esc(r.phone)}">${esc(r.phone)}</a>${r.place ? `<div class="note">📍 ${esc(r.place)}</div>` : ''}
      <div style="margin-top:4px"><span class="pill cold">${STATUS[r.outcome]}</span> <b>${esc(r.reason || 'No reason given')}</b></div>
      ${r.note ? `<div class="note">${esc(r.note)}</div>` : ''}
      <div class="note">${esc(r.agent_name || '')} · ${fmt(r.called_at)}${r.verified_at ? ' · ✅ Verified' : ''}</div>
      ${r.recording_path ? `<div data-tr="${r.call_id}"></div><div style="margin-top:6px"><button class="btn ghost sm" data-play="${esc(r.recording_path)}">▶ Play recording${r.duration_sec ? ' (' + fmtDur(r.duration_sec) + ')' : ''}</button></div>` : (r.duration_sec != null ? `<div class="note">${r.duration_sec > 0 ? '📞 Call length ' + fmtDur(r.duration_sec) : '❌ Call not connected'}</div>` : '')}
      <div class="row" style="margin-top:6px">${r.verified_at ? '' : `<button class="btn ghost sm" data-v="${r.call_id}">✅ Mark verified</button>`}${r.lead_status === 'new' ? '' : `<button class="btn ghost sm" data-r="${r.lead_id}">↩ Re-open lead</button>`}</div></div>`).join('') : '<div class="empty">No disposed leads for this selection</div>';
    const trIds = rows.filter((r) => r.recording_path).map((r) => r.call_id);
    if (trIds.length) sb.from('calls').select('id,transcript,ai_summary').in('id', trIds).then(({ data: tr }) => (tr || []).forEach((c) => {
      const box = el.querySelector(`[data-tr="${c.id}"]`);
      if (box && (c.transcript || c.ai_summary)) box.innerHTML = `${c.ai_summary && c.ai_summary.note ? `<div class="note">🤖 ${esc(c.ai_summary.note)}</div>` : ''}${c.transcript ? `<details><summary class="note">📝 Full call in English</summary><div class="note" style="white-space:pre-wrap">${esc((c.ai_summary && c.ai_summary.transcript_en) || c.transcript)}</div></details>` : ''}`;
    }));
    el.querySelectorAll('[data-v]').forEach((b) => (b.onclick = async () => { const { error: e } = await sb.rpc('verify_call', { p_id: Number(b.dataset.v) }); if (e) return toast(e.message); toast('Verified'); load(); }));
    el.querySelectorAll('[data-r]').forEach((b) => (b.onclick = async () => { if (!confirm('Put this lead back in the agent’s new queue?')) return; const { error: e } = await sb.rpc('reopen_lead', { p_lead: Number(b.dataset.r) }); if (e) return toast(e.message); toast('Lead re-opened'); load(); }));
  };
  $('#cf').onchange = (e) => { f.from = e.target.value; load(); };
  $('#ct').onchange = (e) => { f.to = e.target.value; load(); };
  $('#da').onchange = (e) => { f.agent = e.target.value; load(); };
  document.querySelectorAll('#dr .chip').forEach((c) => (c.onclick = () => { f.range = c.dataset.k; load(); }));
  document.querySelectorAll('#do .chip').forEach((c) => (c.onclick = () => { f.outcome = c.dataset.k; load(); }));
  load();
}

async function viewTeam(el) {
  const { data } = await sb.from('profiles').select('*').order('created_at');
  S.agents = data || [];
  el.innerHTML = `<button class="btn gold block" id="nu">＋ Add new user</button><h2>Team (${S.agents.length})</h2>
  ${S.agents.map((u) => `<div class="card lead"><div><div class="nm">${esc(u.full_name || u.email)}</div><div class="ph">${esc(u.email)}${u.phone ? ' · ' + esc(u.phone) : ''}</div>
    <div class="sub">${u.role === 'admin' ? 'Admin' : 'Agent'}${u.agent_code ? ' · ' + esc(u.agent_code) : ''} · ${u.active ? 'Active' : '<span class="over">Inactive</span>'}</div></div>
    <button class="btn ghost sm" data-m="${u.id}" style="flex:none">Manage</button></div>`).join('')}
  <div class="note">Blocked users cannot log in; their leads stay safe and can be taken back in Distribute.</div>`;
  el.querySelectorAll('button[data-m]').forEach((b) => (b.onclick = () => manageUser(S.agents.find((x) => x.id === b.dataset.m), el)));
  $('#nu').onclick = () => {
    openSheet(`<h3>Add new user</h3>
      <label>Full name</label><input id="un" type="text">
      <label>Email (used to log in)</label><input id="ue" type="email" autocapitalize="none">
      <label>Password (min 8 characters)</label><input id="up" type="text" autocapitalize="none">
      <label>Phone (optional)</label><input id="uph" type="text" inputmode="tel">
      <label>Role</label><select id="ur"><option value="agent">Agent</option><option value="admin">Admin</option></select>
      <label>Agent code (optional, e.g. SI)</label><input id="uc" type="text">
      <div class="row" style="margin-top:14px"><button class="btn ghost" id="uc2">Cancel</button><button class="btn gold" id="us">Create user</button></div>`);
    $('#uc2').onclick = closeSheet;
    $('#us').onclick = async () => {
      const email = $('#ue').value.trim(), password = $('#up').value, name = $('#un').value.trim();
      if (!name || !email || password.length < 8) return toast('Enter name, email and an 8+ character password');
      $('#us').disabled = true;
      // separate client so the admin stays logged in
      const { data: r, error } = await sb.functions.invoke('admin-users', { body: {
        action: 'create', email, password, full_name: name, role: $('#ur').value, phone: $('#uph').value.trim() || null, agent_code: $('#uc').value.trim() || null } });
      if (error || !r || r.error) { $('#us').disabled = false; return toast((r && r.error) || (error && error.message) || 'Could not create user'); }
      closeSheet(); toast('User created. Share the email and password with them.'); viewTeam(el);
    };
  };
}

// ---------- admin: manage one team member ----------
async function adminCall(body) {
  const { data, error } = await sb.functions.invoke('admin-users', { body });
  if (error || !data || data.error) { toast((data && data.error) || (error && error.message) || 'Failed'); return false; }
  return true;
}
function manageUser(u, el) {
  if (!u) return;
  const me = u.id === S.profile.id;
  openSheet(`<h3>${esc(u.full_name || u.email)}</h3><div class="ph">${esc(u.email)} · ${u.role === 'admin' ? 'Admin' : 'Agent'} · ${u.active ? 'Active' : 'Blocked'}</div>
    <label>Set a new password for this user (min 8 characters)</label><input id="mp" type="text" autocapitalize="none">
    <button class="btn gold block sm" id="mpb" style="margin-top:8px">Set new password</button>
    ${me ? '<div class="note">This is your own account. Use 🔑 at the top to change your password.</div>' : `
    <button class="btn ${u.active ? 'ghost' : 'green'} block" style="margin-top:14px" id="mb">${u.active ? '⛔ Block this user (cannot log in)' : '✅ Unblock this user'}</button>
    <button class="btn red block" style="margin-top:8px" id="md">🗑 Delete this user permanently</button>
    <div class="note">Their leads become Unassigned and stay safe. Their call history stays too.</div>`}
    <button class="btn ghost block" style="margin-top:12px" id="mc">Close</button>`);
  $('#mc').onclick = closeSheet;
  $('#mpb').onclick = async () => {
    const p = $('#mp').value;
    if (p.length < 8) return toast('Use at least 8 characters');
    if (await adminCall({ action: 'set_password', user_id: u.id, password: p })) { closeSheet(); toast('Password changed. Share it with them privately.'); }
  };
  if (!me) {
    $('#mb').onclick = async () => { if (await adminCall({ action: 'set_active', user_id: u.id, active: !u.active })) { closeSheet(); toast(u.active ? 'User blocked' : 'User unblocked'); viewTeam(el); } };
    $('#md').onclick = async () => {
      if (window.prompt(`Delete ${u.full_name || u.email} permanently?\n\nType DELETE to confirm.`) !== 'DELETE') return toast('Cancelled');
      if (await adminCall({ action: 'delete_user', user_id: u.id })) { closeSheet(); toast('User deleted'); viewTeam(el); }
    };
  }
}

boot();
