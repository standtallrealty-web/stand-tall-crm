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
// line icons (Feather, MIT licence) so the app looks the same on every phone
const ICON = {
  home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  back: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  chev: '<polyline points="9 18 15 12 9 6"/>',
  redo: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  userplus: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  shuffle: '<polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/>',
  archive: '<polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/>',
  building: '<rect x="4" y="2" width="16" height="20" rx="2"/><line x1="9" y1="22" x2="9" y2="18"/><line x1="15" y1="22" x2="15" y2="18"/><line x1="8" y1="6" x2="8.01" y2="6"/><line x1="16" y1="6" x2="16.01" y2="6"/><line x1="12" y1="6" x2="12.01" y2="6"/><line x1="8" y1="10" x2="8.01" y2="10"/><line x1="16" y1="10" x2="16.01" y2="10"/><line x1="12" y1="10" x2="12.01" y2="10"/><line x1="8" y1="14" x2="8.01" y2="14"/><line x1="16" y1="14" x2="16.01" y2="14"/><line x1="12" y1="14" x2="12.01" y2="14"/>',
  key: '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  clip: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
};
const ic = (n, style = '') => `<svg class="i" viewBox="0 0 24 24"${style ? ` style="${style}"` : ''}>${ICON[n] || ''}</svg>`;
const initials = (n) => { const p = String(n || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean); return p.length ? (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() : '?'; };
const nowIST = () => new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const greet = () => { const h = Number(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' })); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const firstName = () => ((S.profile.full_name || '').trim().split(/\s+/)[0]) || 'there';
// "Today · 6:00 PM", "Tomorrow · 11:00 AM", "Sat 12 Dec · 4:30 PM" (India time)
function whenTxt(d) {
  const t = new Date(d), day = (x) => new Date(x).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const diff = Math.round((new Date(day(t)) - new Date(day(new Date()))) / 864e5);
  const w = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : t.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
  return `${w} · ${t.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase()}`;
}

const TABS_AGENT = [['today', 'home', 'Today'], ['leads', 'users', 'Leads'], ['visits', 'cal', 'Visits'], ['stats', 'chart', 'Stats'], ['more', 'grid', 'More']];
const TABS_ADMIN = [['dash', 'chart', 'Dashboard'], ['leads', 'users', 'Leads'], ['visits', 'cal', 'Visits'], ['team', 'users', 'Team'], ['more', 'grid', 'More']];
const TITLES = { visits: 'Site visits', stats: 'My stats', dash: 'Dashboard', team: 'Team', more: 'More', import: 'Import leads', dist: 'Distribute leads', disp: 'Disposed leads', appr: 'Approvals', proj: 'Projects', props: 'Properties', deals: 'Deals & brokerage', reports: 'Reports' };

function renderShell() {
  const tabs = isAdmin() ? TABS_ADMIN : TABS_AGENT;
  const navTab = tabs.some(([k]) => k === S.tab) ? S.tab : 'more';
  const title = S.tab === 'today' ? `${greet()}, ${esc(firstName())}` : S.tab === 'leads' ? (isAdmin() ? 'All leads' : 'My leads') : S.tab === 'reports' && !isAdmin() ? 'My report' : S.tab === 'deals' && !isAdmin() ? 'My deals' : (TITLES[S.tab] || 'STR CRM');
  const sub = navTab === 'more' && S.tab !== 'more'; // a page opened from More gets a back arrow
  $('#app').innerHTML = `
  <header class="top"><div class="hb">${sub ? `<button class="hbtn" id="hback" title="Back">${ic('back')}</button>` : logoSvg(38)}<div style="min-width:0"><b>${title}</b><small id="clock"></small></div></div>
    <button class="hbtn" id="bell" title="Reminders">${ic('bell')}</button></header>
  <div id="pushbar"></div>
  <main id="view"></main>
  <nav class="bottom">${tabs.map(([k, icn, l]) => `<button data-t="${k}" class="${navTab === k ? 'on' : ''}">${ic(icn)}${l}${k === 'today' && S.dueCount ? `<i class="badge">${S.dueCount}</i>` : ''}${k === 'more' && isAdmin() && S.pendCount ? `<i class="badge">${S.pendCount}</i>` : ''}</button>`).join('')}</nav>`;
  const tick = () => { const c = $('#clock'); if (c) c.textContent = nowIST() + (isAdmin() ? ' · Admin' : (S.profile.agent_code ? ' · ' + S.profile.agent_code : '')); };
  tick(); clearInterval(window._clk); window._clk = setInterval(tick, 15000);
  $('#bell').onclick = onBell;
  if ($('#hback')) $('#hback').onclick = () => { S.tab = 'more'; window.scrollTo(0, 0); renderShell(); };
  if (['today', 'dash', 'more'].includes(S.tab)) renderPushBar();
  document.querySelectorAll('nav.bottom button').forEach((b) => (b.onclick = () => { S.tab = b.dataset.t; window.scrollTo(0, 0); renderShell(); }));
  const v = { today: viewToday, leads: viewLeads, visits: viewVisits, stats: viewDash, dash: viewDash, more: viewMore, import: viewImport, dist: viewDist, team: viewTeam, disp: viewDisposed, appr: viewApprovals, proj: viewProjects, props: viewProperties, deals: viewDeals, reports: viewReports }[S.tab] || viewMore;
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
    .replace(/\{project\}/g, custProject(l) || 'our projects in Pune').replace(/\{phone\}/g, l.phone || '');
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
const srcTag = (l) => {
  const s = String(l.source || '');
  if (/meta|facebook|instagram/i.test(s)) return '<span class="src meta">Meta</span>';
  if (/whatsapp/i.test(s)) return '<span class="src wa">WhatsApp</span>';
  if (/website/i.test(s)) return '<span class="src meta">Website</span>';
  if (/referral|walk|olx/i.test(s)) return `<span class="src">${esc(s)}</span>`;
  return l.batch === 'auto' ? '<span class="src meta">Online</span>' : '';
};
const CLOSED = ['booked', 'not_interested', 'wrong_number'];
function leadCard(l) {
  const t = l.next_followup ? new Date(l.next_followup) : null;
  const late = t && t < new Date() && !CLOSED.includes(l.status);
  const when = t && !CLOSED.includes(l.status) ? `<span class="${late ? 'due' : ''}">${late ? 'Overdue · ' : ''}${l.status === 'site_visit' ? 'Visit ' : ''}${whenTxt(l.next_followup)}</span>` : '';
  const where = [l.project, l.place && '📍 ' + l.place].filter(Boolean).map(esc).join(' · ');
  return `<div class="card lead" data-id="${l.id}">
    <div class="av ${esc(l.temperature || '')}">${esc(initials(l.name || l.phone))}</div>
    <div class="mid"><div class="nm">${esc(l.name || 'No name')} ${srcTag(l)}</div>
      <div class="ph">${esc(l.phone)}${where ? ' · ' + where : ''}</div>
      <div class="sub"><span class="pill ${esc(l.status)}">${STATUS[l.status] || esc(l.status)}</span>${when}</div>
      ${l.visit_done_at ? `<div class="sub" style="color:#0f766e;font-weight:650">🏠 Site visit done ${fmt(l.visit_done_at)}</div>` : ''}
      ${isAdmin() ? `<div class="sub">👤 ${esc(l.agent ? l.agent.full_name : 'Unassigned')}</div>` : ''}
    </div>
    <div class="acts"><button class="rb ph" data-call="${l.id}" title="Call">${ic('phone')}</button><button class="rb ch wa-btn" data-id="${l.id}" title="WhatsApp">${ic('chat')}</button></div></div>`;
}
function bindLeadCards(root, leads) {
  const find = (id) => leads.find((x) => String(x.id) === String(id));
  root.querySelectorAll('.lead[data-id]').forEach((el) => (el.onclick = () => openLead(find(el.dataset.id))));
  root.querySelectorAll('.wa-btn').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); openWhatsApp(find(b.dataset.id)); }));
  root.querySelectorAll('[data-call]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const l = find(b.dataset.call); if (l) showCallCard(l, false); }));
}
// project name that is safe to send to a customer (some societies are never named to customers)
function findProject(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  return S.projects.find((p) => p.name && p.name.trim().toLowerCase() === n) || S.projects.find((p) => p.name && p.name.length > 3 && (n.includes(p.name.trim().toLowerCase()) || p.name.trim().toLowerCase().includes(n)));
}
function custProject(l) {
  const parts = String(l.project || '').split('/').map((x) => x.trim()).filter(Boolean);
  return parts.map((n) => { const p = findProject(n); return /divinity/i.test(n) || (p && (p.hide_name || /divinity/i.test(p.name))) ? ((p && p.property_type) || 'the property') : n; }).join(' / ');
}
function visitReminder(l) {
  const first = ((l.name || '').trim().split(/\s+/)[0]) || '';
  const agent = (isAdmin() ? '' : S.profile.full_name || '') || 'Stand Tall Realty';
  const t = new Date(l.next_followup);
  const day = t.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' });
  const time = t.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
  const proj = custProject(l);
  const p = findProject(String(l.project || '').split('/')[0]);
  const loc = p && !p.hide_name && !/divinity/i.test(p.name) && p.location ? p.location : '';
  return [`Hello${first ? ' ' + first : ''}, this is ${agent} from Stand Tall Realty.`, '',
    `A quick reminder of your site visit${proj ? ' to *' + proj + '*' : ''} on *${day}* at *${time}*.`, loc && `📍 ${loc}`, '',
    `If the time doesn't suit you, just reply here or call ${BRAND.phone}. See you there!`].filter((x) => x !== undefined && x !== false && x !== null).join('\n').replace(/\n{3,}/g, '\n\n');
}
const LEAD_SELECT = '*, agent:profiles!assigned_to(full_name,agent_code)';

// ---------- Today (agent) ----------
async function viewToday(el) {
  el.innerHTML = '<div class="empty">Loading…</div>';
  const me = S.profile.id;
  const [due, fresh, online, files, ds] = await Promise.all([
    sb.from('leads').select(LEAD_SELECT).eq('assigned_to', me).lte('next_followup', endOfToday().toISOString()).order('next_followup').limit(300),
    sb.from('leads').select('id', { count: 'exact', head: true }).eq('assigned_to', me).eq('status', 'new'),
    sb.from('leads').select(LEAD_SELECT).eq('assigned_to', me).eq('batch', 'auto').eq('status', 'new').eq('call_count', 0).order('assigned_at', { ascending: false }).limit(50),
    sb.rpc('my_files'),
    sb.rpc('day_stats', { p_since: startOfToday().toISOString() }),
  ]);
  const mine = (ds.data || []).find((x) => x.agent_id === me) || {};
  const dialed = Number(mine.dialed || 0), conn = Number(mine.connected || 0);
  const dueL = due.data || [], onl = online.data || [], newN = fresh.count || 0;
  const fl = (files.data || []).filter((x) => Number(x.total) > 0).slice(0, 4);
  S.dueCount = dueL.length;
  const nb = $('nav.bottom button[data-t="today"]');
  if (nb) { const old = nb.querySelector('.badge'); if (old) old.remove(); if (dueL.length) nb.insertAdjacentHTML('beforeend', `<i class="badge">${dueL.length}</i>`); }
  const now = Date.now(), sod = startOfToday().getTime();
  const by = (st) => dueL.filter((l) => l.status === st);
  const lateN = (arr) => arr.filter((l) => new Date(l.next_followup).getTime() < now).length;
  const cb = by('call_back'), intr = by('interested'), na = by('no_answer'), neg = by('negotiation');
  const visT = by('site_visit').filter((l) => new Date(l.next_followup).getTime() >= sod);
  const visL = by('site_visit').filter((l) => new Date(l.next_followup).getTime() < sod);
  const tm = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
  const row = (id, icn, cls, title, sub, n, red) => `<button class="trow" id="${id}"><span class="ic ${cls}">${ic(icn)}</span><span class="tx"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="n ${red ? 'red' : ''}">${n}</span><span class="chev">${ic('chev')}</span></button>`;
  const rows = [];
  if (onl.length) rows.push(row('r-onl', 'zap', 'blue', 'New ad leads · call first', 'They just enquired. Call within 5 minutes', onl.length, true));
  if (cb.length) rows.push(row('r-cb', 'redo', 'red', 'Call backs due', lateN(cb) ? `${lateN(cb)} overdue` : 'Due today', cb.length, lateN(cb) > 0));
  if (visT.length) rows.push(row('r-vt', 'pin', 'green', `Site visit${visT.length > 1 ? 's' : ''} today`, visT.slice(0, 2).map((l) => `${esc(l.name || l.phone)} · ${tm(l.next_followup)}`).join(', '), visT.length));
  if (visL.length) rows.push(row('r-vl', 'pin', 'amber', 'Visits to update', 'Did they happen? Mark done or reschedule', visL.length, true));
  if (neg.length) rows.push(row('r-neg', 'zap', 'violet', 'Negotiation follow-ups', lateN(neg) ? `${lateN(neg)} overdue` : 'Due today', neg.length));
  if (intr.length) rows.push(row('r-int', 'star', 'green', 'Interested · follow up', lateN(intr) ? `${lateN(intr)} overdue` : 'Due today', intr.length));
  if (na.length) rows.push(row('r-na', 'phone', 'amber', "Didn't pick up · try again", 'Best between 11 AM and 1 PM', na.length));
  if (newN) rows.push(row('r-new', 'userplus', 'blue', 'New leads to call', 'Not called even once', newN));
  // next lead to call: overdue call-backs, fresh ad leads, deals in progress, then the rest that is due
  const order = [...cb.filter((l) => new Date(l.next_followup).getTime() < now), ...onl, ...neg, ...intr, ...cb.filter((l) => new Date(l.next_followup).getTime() >= now), ...na];
  const seen = new Set(), queue = order.filter((l) => (seen.has(l.id) ? false : seen.add(l.id)));
  let qi = 0;
  el.innerHTML = `
  <button class="target" id="tgt"><div class="t1"><span class="muted" style="font-size:13px;font-weight:650">Today's target · ${TARGET_CONN} connected calls</span><span class="muted" style="font-size:12.5px">${dialed} dialed</span></div>
    <div class="big">${Math.max(0, TARGET_CONN - conn)}<span>${conn >= TARGET_CONN ? 'target done! 🎉' : 'connected calls left'}</span></div>
    <div class="pbar ${conn >= TARGET_CONN ? 'done' : ''}"><i style="width:${Math.min(100, (conn / TARGET_CONN) * 100)}%"></i></div>
    <div class="muted" style="font-size:12.5px">Connected ${conn} of ${TARGET_CONN} · tap to see today's calls</div></button>
  <div class="sec"><h2>Do these now</h2>${dueL.length ? `<button class="link" id="r-all">All due (${dueL.length})</button>` : ''}</div>
  ${rows.length ? `<div class="todo-list">${rows.join('')}</div>` : '<div class="card" style="text-align:center"><b>All caught up 🎉</b><div class="note">No follow-ups due and no new leads waiting.</div></div>'}
  <div id="nextwrap"></div>
  <button class="cta" id="next">${ic('play', 'fill:#fff;stroke:#fff')} Start calling new leads</button>
  ${fl.length ? `<div class="sec"><h2>My calling files</h2></div>${fl.map((x) => { const t = Number(x.total), c = Number(x.called), pct = t ? Math.round((c / t) * 100) : 0; return `<div class="card"><b>${esc(x.batch)}</b><div class="note">${c} called · ${t - c} left of ${t}</div><div class="pbar" style="margin:6px 0 0"><i style="width:${pct}%"></i></div></div>`; }).join('')}` : ''}`;
  const drawNext = () => {
    const w = $('#nextwrap'); if (!w) return;
    const l = queue[qi];
    if (!l) { w.innerHTML = ''; return; }
    const t = l.next_followup ? new Date(l.next_followup) : null;
    w.innerHTML = `<div class="sec"><h2>Call next</h2>${queue.length > 1 ? `<button class="link" id="nskip">Skip (${qi + 1}/${queue.length})</button>` : ''}</div>
    <div class="nextcard"><div class="who" id="nopen" style="cursor:pointer"><div class="av ${esc(l.temperature || '')}">${esc(initials(l.name || l.phone))}</div><div class="nmx"><b>${esc(l.name || 'No name')}</b><small>${esc([l.project, l.place].filter(Boolean).join(' · ') || l.phone)}</small></div><span class="pill ${esc(l.status)}">${STATUS[l.status]}</span></div>
      ${t ? `<div class="note" style="margin:8px 0 0">${t.getTime() < now ? '<span class="over">Overdue</span> · ' : ''}${whenTxt(l.next_followup)}</div>` : ''}
      ${l.last_note ? `<div class="ainote"><b>Last note:</b> ${esc(l.last_note)}</div>` : ''}
      <div class="btns"><button class="btn" id="ncall">${ic('phone')} Call</button><button class="btn wa" id="nwa">${ic('chat')} WhatsApp</button></div></div>`;
    $('#ncall').onclick = () => showCallCard(l, false);
    $('#nwa').onclick = () => openWhatsApp(l);
    $('#nopen').onclick = () => openLead(l);
    if ($('#nskip')) $('#nskip').onclick = () => { qi = (qi + 1) % queue.length; drawNext(); };
  };
  drawNext();
  const go = (id, p) => { const b = $('#' + id); if (b) b.onclick = () => goLeads(p); };
  go('r-onl', { status: 'new', batch: 'auto', sort: 'new', title: 'New ad leads · call first' });
  go('r-cb', { status: 'call_back', fu: 'due', sort: 'fu', title: 'Call backs due' });
  go('r-neg', { status: 'negotiation', fu: 'due', sort: 'fu', title: 'Negotiation follow-ups' });
  go('r-int', { status: 'interested', fu: 'due', sort: 'fu', title: 'Interested · follow up' });
  go('r-na', { status: 'no_answer', fu: 'due', sort: 'fu', title: "Didn't pick up · try again" });
  go('r-new', { status: 'new', sort: 'old', title: 'New leads to call' });
  go('r-all', { status: 'all', fu: 'due', sort: 'fu', title: 'All follow-ups due' });
  ['r-vt', 'r-vl'].forEach((id) => { const b = $('#' + id); if (b) b.onclick = () => { S.visSeg = id === 'r-vl' ? 'late' : 'up'; S.tab = 'visits'; window.scrollTo(0, 0); renderShell(); }; });
  $('#tgt').onclick = () => openCalls(me, '');
  $('#next').onclick = callNext;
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
  // a number on Today / Stats / Dashboard can open this list already filtered (S.preset = 'booked' or { status, temp, fu, agent, batch, sort, title })
  const pre = typeof S.preset === 'string' ? { status: S.preset } : (S.preset || {});
  S.preset = null;
  const f = { q: '', status: pre.status || defStatus, temp: pre.temp || '', agent: pre.agent || '', batch: pre.batch || '', project: '', fu: pre.fu || '', added: '', sort: LEAD_SORTS[pre.sort] ? pre.sort : (LEAD_SORTS[sortPref] ? sortPref : 'new') };
  let ptitle = pre.title || '', firstLoad = true;
  const TABS = [['active', 'Active'], ['all', 'All'], ['new', 'New'], ['call_back', 'Call back'], ['interested', 'Interested'], ['no_answer', 'No answer'], ['site_visit', 'Visit booked'], ['visit_done', 'Visit done'], ['negotiation', 'Negotiation'], ['booked', 'Booked'], ['not_interested', 'Not interested'], ['wrong_number', 'Wrong number']];
  el.innerHTML = `
  <div class="lhead">
    <div class="search"><div class="f">${ic('search')}<input id="q" type="search" placeholder="Search name, phone or society" autocomplete="off"></div><button class="fb" id="fbtn" title="Filters">${ic('filter')}<i id="fcnt" style="display:none"></i></button></div>
    <div class="tabs" id="qc">${TABS.map(([k, v]) => `<button class="tab" data-k="${k}">${v}<i></i></button>`).join('')}</div>
    <div class="qf" id="qf"><button class="qc" data-q="due">${ic('clock', 'width:14px;height:14px')} Due now</button><button class="qc hot" data-q="hot">🔥 Hot</button><button class="qc" data-q="warm">Warm</button><button class="qc" data-q="cold">Cold</button><button class="qc" data-q="auto">📣 Ad leads</button>${isAdmin() ? '<button class="qc" data-q="none">Unassigned</button>' : ''}</div>
  </div>
  <div class="sortrow"><div id="cnt"></div><button id="sortb"></button></div>
  <div id="list"></div><button class="btn ghost block" id="more" style="display:none;margin-top:4px">Load more</button>
  <button class="fab" id="addl" title="Add a lead">${ic('plus')}</button>`;
  let page = 0, all = [], statRows = null, projNames = [], batchNames = [];
  const extraFilters = () => [f.temp, f.project, f.fu, f.added, f.agent, f.batch].filter(Boolean).length;
  const filtered = () => Boolean(f.q || f.status !== defStatus || extraFilters());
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
  // counts on the stage tabs (shown when only stage / temperature / agent filters are used, so they always match the list)
  const paintCounts = () => {
    const plain = statRows && !f.q && !f.project && !f.fu && !f.added && !f.batch;
    const rows = plain ? statRows.filter((r) => (!f.agent || (f.agent === 'none' ? r.assigned_to === null : r.assigned_to === f.agent)) && (!f.temp || r.temperature === f.temp)) : [];
    const sum = (fn) => rows.filter(fn).reduce((s, r) => s + Number(r.n), 0);
    document.querySelectorAll('#qc .tab').forEach((t) => {
      const k = t.dataset.k;
      t.querySelector('i').textContent = plain ? (k === 'all' ? sum(() => true) : k === 'active' ? sum((r) => ACTIVE_STATUSES.includes(r.status)) : sum((r) => r.status === k)) : '';
    });
  };
  const syncUi = () => {
    document.querySelectorAll('#qc .tab').forEach((c) => c.classList.toggle('on', c.dataset.k === f.status));
    const on = { due: f.fu === 'due', hot: f.temp === 'hot', warm: f.temp === 'warm', cold: f.temp === 'cold', auto: f.batch === 'auto', none: f.agent === 'none' };
    document.querySelectorAll('#qf .qc').forEach((c) => c.classList.toggle('on', !!on[c.dataset.q]));
    const n = extraFilters(); $('#fcnt').textContent = n; $('#fcnt').style.display = n ? 'grid' : 'none';
    $('#sortb').innerHTML = `Sort: <b>${LEAD_SORTS[f.sort][0]}</b> ▾`;
    const act = $('#qc .tab.on'); if (act && act.scrollIntoView) act.scrollIntoView({ block: 'nearest', inline: 'center' });
    paintCounts();
  };
  const load = async (reset) => {
    if (reset) { page = 0; all = []; $('#list').innerHTML = '<div class="empty">Loading…</div>'; if (!firstLoad) ptitle = ''; }
    const jump = firstLoad && ptitle; firstLoad = false;
    const { data, error, count } = await query(page * PAGE, page * PAGE + PAGE - 1);
    if (error) return toast(error.message);
    all = all.concat(data);
    $('#list').innerHTML = all.length ? all.map(leadCard).join('') : `<div class="empty">No leads here${filtered() ? '. <a href="#" id="clr2" style="color:var(--blue);font-weight:650">Clear filters</a>' : ''}</div>`;
    bindLeadCards($('#list'), all);
    if ($('#clr2')) $('#clr2').onclick = (e) => { e.preventDefault(); clearAll(); };
    $('#more').style.display = data.length === PAGE ? 'flex' : 'none';
    if (typeof count === 'number') $('#cnt').innerHTML = `${ptitle ? `<span class="ptitle">${esc(ptitle)}</span>` : ''}<b>${count}</b> lead${count === 1 ? '' : 's'}${filtered() ? ' · <a href="#" id="clr" style="color:var(--blue);font-weight:650">Clear filters</a>' : ''}`;
    if ($('#clr')) $('#clr').onclick = (e) => { e.preventDefault(); clearAll(); };
    if (jump) window.scrollTo({ top: 0 });
    page++;
  };
  const clearAll = () => { Object.assign(f, { q: '', status: defStatus, temp: '', agent: '', batch: '', project: '', fu: '', added: '' }); $('#q').value = ''; syncUi(); load(true); };
  const rememberView = () => { if (['active', 'all'].includes(f.status)) setPref('leadView', f.status); };
  $('#more').onclick = () => load(false);
  let t;
  $('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value.trim(); syncUi(); load(true); }, 350); };
  document.querySelectorAll('#qc .tab').forEach((c) => (c.onclick = () => { f.status = c.dataset.k; rememberView(); syncUi(); load(true); }));
  document.querySelectorAll('#qf .qc').forEach((c) => (c.onclick = () => {
    const k = c.dataset.q;
    if (k === 'due') f.fu = f.fu === 'due' ? '' : 'due';
    else if (k === 'auto') f.batch = f.batch === 'auto' ? '' : 'auto';
    else if (k === 'none') f.agent = f.agent === 'none' ? '' : 'none';
    else f.temp = f.temp === k ? '' : k;
    syncUi(); load(true);
  }));
  $('#sortb').onclick = () => {
    openSheet(`<h3>Sort leads</h3><div class="menu" style="margin-top:10px">${Object.entries(LEAD_SORTS).map(([k, [l]]) => `<button class="trow" data-s="${k}"><span class="tx"><b>${l}</b></span>${f.sort === k ? `<span style="color:var(--blue)">${ic('check')}</span>` : ''}</button>`).join('')}</div>`);
    document.querySelectorAll('#sheet-root [data-s]').forEach((b) => (b.onclick = () => { f.sort = b.dataset.s; setPref('leadSort', f.sort); closeSheet(); syncUi(); load(true); }));
  };
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`;
  $('#fbtn').onclick = () => {
    openSheet(`<h3>Filters</h3>
      <label>Stage</label><select id="fs">${opt('active', 'Active leads', f.status)}${opt('all', 'All leads', f.status)}${Object.entries(STATUS).map(([k, v]) => opt(k, v, f.status)).join('')}</select>
      <div class="row"><div><label>Temperature</label><select id="ft">${opt('', 'Any', f.temp)}${opt('hot', 'Hot', f.temp)}${opt('warm', 'Warm', f.temp)}${opt('cold', 'Cold', f.temp)}</select></div>
        <div><label>Added</label><select id="fd">${opt('', 'Any time', f.added)}${opt('today', 'Today', f.added)}${opt('7', 'Last 7 days', f.added)}${opt('30', 'Last 30 days', f.added)}</select></div></div>
      <label>Project</label><select id="fp">${opt('', 'All projects', f.project)}${projNames.map((n) => opt(n, n, f.project)).join('')}</select>
      <label>Follow-up</label><select id="ff">${opt('', 'Any time', f.fu)}${opt('due', 'Due now (overdue + today)', f.fu)}${opt('overdue', 'Overdue', f.fu)}${opt('today', 'Today', f.fu)}${opt('week', 'Next 7 days', f.fu)}${opt('none', 'No follow-up set', f.fu)}</select>
      ${isAdmin() ? `<label>Agent</label><select id="fa">${opt('', 'All agents', f.agent)}${opt('none', 'Unassigned', f.agent)}${S.agents.filter(isAgent).map((a) => opt(a.id, a.full_name || a.email, f.agent)).join('')}</select>
        <label>Upload batch</label><select id="fb">${opt('', 'All batches', f.batch)}${batchNames.map((b) => opt(b, b === 'auto' ? 'Online ad leads (auto)' : b, f.batch)).join('')}</select>`
        : `<label>Source</label><select id="fb">${opt('', 'All leads', f.batch)}${opt('auto', 'Online ad leads', f.batch)}</select>`}
      <label>Sort by</label><select id="fo">${Object.entries(LEAD_SORTS).map(([k, [l]]) => opt(k, l, f.sort)).join('')}</select>
      <div class="row" style="margin-top:16px"><button class="btn ghost" id="fclr">Clear all</button><button class="btn gold" id="fapply">Show leads</button></div>
      ${isAdmin() ? `<div class="row" style="margin-top:10px"><button class="btn ghost sm" id="exp">${ic('download', 'width:16px;height:16px')} Export to Excel</button><button class="btn red sm" id="delall">${ic('trash', 'width:16px;height:16px')} Delete listed</button></div>` : ''}`);
    $('#fapply').onclick = () => {
      Object.assign(f, { status: $('#fs').value, temp: $('#ft').value, added: $('#fd').value, project: $('#fp').value, fu: $('#ff').value, batch: $('#fb').value, sort: $('#fo').value });
      if (isAdmin()) f.agent = $('#fa').value;
      setPref('leadSort', f.sort); rememberView(); closeSheet(); syncUi(); load(true);
    };
    $('#fclr').onclick = () => { closeSheet(); clearAll(); };
    if (isAdmin()) {
      $('#exp').onclick = () => { closeSheet(); openExport(); };
      $('#delall').onclick = async () => {
        const { count, error: ce } = await filt(sb.from('leads').select('id', { count: 'exact', head: true }));
        if (ce) return toast(ce.message);
        if (!count) return toast('No leads to delete');
        const hasFilter = f.q || (f.status && f.status !== 'all') || f.temp || f.agent || f.batch || f.project || f.fu || f.added;
        const word = window.prompt(`This will permanently delete ${count} lead(s)${hasFilter ? ' matching your current filters' : ' (ALL leads in the CRM!)'} together with their call history.\n\nType DELETE to confirm.`);
        if (word !== 'DELETE') return toast('Cancelled');
        const { error } = await filt(sb.from('leads').delete());
        if (error) return toast(error.message);
        closeSheet(); toast(count + ' leads deleted'); statRows = null; sb.rpc('lead_stats').then(({ data }) => { statRows = data || []; paintCounts(); }); load(true);
      };
    }
  };
  $('#addl').onclick = () => openAddLead(() => load(true));
  syncUi();
  load(true);
  sb.rpc('lead_stats').then(({ data }) => { statRows = data || []; paintCounts(); });
  // project names found on the leads ("ARV / Divinity" counts for both), batches for the admin filter
  sb.from('leads').select('project').not('project', 'is', null).limit(5000).then(({ data }) => {
    projNames = [...new Set((data || []).flatMap((x) => String(x.project).split('/').map((n) => n.trim())).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  });
  if (isAdmin()) sb.from('leads').select('batch').not('batch', 'is', null).limit(5000).then(({ data }) => { batchNames = [...new Set((data || []).map((x) => x.batch))].sort(); });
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
// full-screen page (lead details); closeSheet() closes it like a sheet
function openPage(html) {
  $('#sheet-root').innerHTML = `<div class="pagewrap"><div class="page">${html}</div></div>`;
}
const STAGES = [['new', 'New'], ['talk', 'Interested'], ['site_visit', 'Visit booked'], ['visit_done', 'Visit done'], ['negotiation', 'Negotiation'], ['booked', 'Booked']];
const stageIdx = (l) => { const m = { new: 0, no_answer: 0, call_back: 1, interested: 1, site_visit: 2, visit_done: 3, negotiation: 4, booked: 5 }; let i = m[l.status] ?? 0; if (l.visit_done_at && i < 3 && l.status !== 'site_visit') i = 3; return i; };
const NEXT_LBL = { site_visit: 'Site visit', call_back: 'Call back', interested: 'Follow-up call', no_answer: 'Call again', negotiation: 'Negotiation follow-up', visit_done: 'Follow-up after the visit', new: 'First call' };
function histItem(c, l) {
  const conn = c.duration_sec != null ? c.duration_sec > 0 : !['no_answer', 'wrong_number'].includes(c.outcome);
  return `<div class="hist ${['booked', 'visit_done', 'site_visit'].includes(c.outcome) ? 'ok' : conn ? '' : 'no'}"><b>${STATUS[c.outcome] || esc(c.outcome)}</b>${c.temperature ? ` <span class="pill ${esc(c.temperature)}">${esc(c.temperature)}</span>` : ''}
    <small>${fmt(c.called_at)} · ${esc(c.by ? c.by.full_name : (c.agent_name || 'Former agent'))}${c.duration_sec != null ? (c.duration_sec > 0 ? ' · 📞 ' + fmtDur(c.duration_sec) : ' · not connected') : ''}${c.followup_at ? ' · next ' + fmt(c.followup_at) : ''}</small>
    ${c.note ? `<div style="margin-top:4px">${esc(c.note)}</div>` : ''}
    ${c.visit_done_at ? `<div style="margin-top:3px"><b>🏠 Site visit done: ${fmt(c.visit_done_at)}</b></div>` : ''}
    ${c.ai_summary && c.ai_summary.note ? `<div class="note">🤖 ${esc(c.ai_summary.note)}</div>` : ''}
    ${c.transcript ? `<details style="margin-top:4px"><summary class="note">📝 Full call in English${c.ai_summary && c.ai_summary.language ? ' (spoken in ' + esc(c.ai_summary.language) + ')' : ''}</summary><div class="note" style="white-space:pre-wrap">${esc((c.ai_summary && c.ai_summary.transcript_en) || c.transcript)}</div></details>` : ''}
    ${c.recording_path ? `<div style="margin-top:6px"><button class="btn ghost sm" data-play="${esc(c.recording_path)}">▶ Play recording</button></div>` : ((c.agent_id === S.profile.id || isAdmin()) && Date.now() - new Date(c.called_at).getTime() < 3 * 864e5 && c.duration_sec !== 0 ? `<div style="margin-top:6px"><button class="btn ghost sm" data-attach="${c.id}" data-lead="${l.id}">🎙 Add recording</button></div>` : '')}
  </div>`;
}
async function openLead(l) {
  if (!l) return;
  openPage('<div class="empty" style="padding-top:90px">Loading…</div>');
  const [{ data: hist }, svR, dlR] = await Promise.all([
    sb.from('calls').select('*, by:profiles!agent_id(full_name)').eq('lead_id', l.id).order('called_at', { ascending: false }),
    sb.from('site_visits').select('*').eq('lead_id', l.id).order('created_at', { ascending: false }),
    sb.from('deals').select('*').eq('lead_id', l.id).order('created_at', { ascending: false }),
  ]);
  const H = hist || [], SV = svR.data || [], DL = dlR.data || [];
  // check-in at the site: for a visit booked for today (or one that is overdue)
  const eod = new Date(startOfToday().getTime() + 864e5);
  const canCheckIn = l.status === 'site_visit' && l.next_followup && new Date(l.next_followup) < eod;
  const ciToday = SV.find((v) => v.checkin_at && dkeyIST(v.checkin_at) === dkeyIST(new Date()));
  const reopen = async () => { const { data } = await sb.from('leads').select(LEAD_SELECT).eq('id', l.id).maybeSingle(); if (data) openLead(data); else closeSheet(); };
  const extra = Object.entries(l.extra || {}).filter(([, v]) => v !== null && v !== '');
  const closed = ['not_interested', 'wrong_number'].includes(l.status), si = stageIdx(l);
  const lastAi = H.find((c) => c.ai_summary && c.ai_summary.note);
  const t = l.next_followup && !CLOSED.includes(l.status) ? new Date(l.next_followup) : null;
  const late = t && t < new Date();
  const tcls = { hot: 'h', warm: 'w', cold: 'c' }[l.temperature] || '';
  openPage(`
  <div class="ptop">
    <div class="pbar2"><button class="iconb" id="cl" title="Back">${ic('back')}</button><span class="t">Lead</span>${isAdmin() ? `<button class="iconb" id="dl" title="Delete this lead" style="color:var(--red)">${ic('trash')}</button>` : '<span style="width:40px"></span>'}</div>
    <div class="prof"><div class="av ${esc(l.temperature || '')}">${esc(initials(l.name || l.phone))}</div><div style="min-width:0"><h1>${esc(l.name || 'No name')}</h1><div class="phn">${esc(l.phone)}${l.place ? ' · 📍 ' + esc(l.place) : ''}</div></div></div>
    <div class="pchips">${l.project ? `<span class="pchip m">${esc(l.project)}</span>` : ''}${l.temperature ? `<span class="pchip ${tcls}">${esc(l.temperature[0].toUpperCase() + l.temperature.slice(1))}</span>` : ''}<span class="pill ${esc(l.status)}" style="border-radius:8px;padding:4px 9px;font-size:12px">${STATUS[l.status] || esc(l.status)}</span>${l.source ? `<span class="pchip">${esc(l.source)}</span>` : ''}${l.budget ? `<span class="pchip">💰 ${esc(l.budget)}</span>` : ''}</div>
    ${closed ? `<div class="closed">Closed · ${STATUS[l.status]}</div>` : `<div class="stages">${STAGES.map(([, n], i) => `<div class="stg ${i < si ? 'done' : i === si ? 'cur' : ''}"><div class="d">${i < si ? ic('check') : ''}</div>${n}</div>`).join('')}</div>`}
  </div>
  <div class="grid4">
    <button class="g4" id="dial"><span class="ic blue">${ic('phone')}</span>Call</button>
    <button class="g4" id="wa"><span class="ic green">${ic('chat')}</span>WhatsApp</button>
    <button class="g4" id="logm"><span class="ic amber">${ic('edit')}</span>Update</button>
    <button class="g4" id="shp"><span class="ic blue">${ic('send')}</span>Send project</button>
  </div>
  <div class="grid4 g3">
    <button class="g4" id="prop"><span class="ic violet">${ic('home')}</span>Send property</button>
    <button class="g4" id="vdone"><span class="ic green">${ic('pin')}</span>Visit done</button>
    <button class="g4" id="deal"><span class="ic amber">${ic('star')}</span>${DL.length ? 'Deal' : 'Add deal'}</button>
  </div>
  ${t ? `<div class="pcard"><h3>Next step</h3><div class="nstep"><span class="ic ${late ? 'red' : l.status === 'site_visit' ? 'green' : 'blue'}">${ic(l.status === 'site_visit' ? 'pin' : 'clock')}</span><div style="flex:1;min-width:0"><b>${NEXT_LBL[l.status] || 'Follow-up'}</b><small>${late ? '<span class="over">Overdue · </span>' : ''}${whenTxt(l.next_followup)}</small></div></div>
    ${l.status === 'site_visit' ? `<button class="btn wa block sm" id="vrem" style="margin-top:10px">${ic('chat', 'width:16px;height:16px')} Send visit reminder on WhatsApp</button>` : ''}
    ${canCheckIn ? (ciToday ? `<div class="note" style="color:var(--green);font-weight:650;margin-top:8px">📍 Checked in at the site at ${hmIST(ciToday.checkin_at)}</div>` : `<button class="btn o block sm" id="cin" style="margin-top:8px">${ic('pin', 'width:16px;height:16px')} I've reached the site</button>`) : ''}</div>` : ''}
  ${lastAi || l.last_note ? `<div class="pcard"><h3>${ic('zap', 'width:15px;height:15px;color:var(--blue)')} ${lastAi ? 'AI note from the last call' : 'Last note'}</h3><div style="font-size:14px;line-height:1.5">${esc(lastAi ? lastAi.ai_summary.note : l.last_note)}</div>${lastAi ? `<div class="note">${lastAi.ai_summary.language ? 'Spoken in ' + esc(lastAi.ai_summary.language) + ' · ' : ''}${fmt(lastAi.called_at)}</div>` : ''}</div>` : ''}
  ${leadDealsCard(DL)}${visitFeedbackCard(SV)}
  <div class="pcard"><h3>Details</h3><div class="kv">
    <span>Phone</span><span>${esc(l.phone)}</span>
    ${l.place ? `<span>📍 From</span><span><b>${esc(l.place)}</b></span>` : ''}
    ${l.project ? `<span>Project</span><span>${esc(l.project)}</span>` : ''}${l.source ? `<span>Source</span><span>${esc(l.source)}</span>` : ''}${l.budget ? `<span>Budget</span><span>${esc(l.budget)}</span>` : ''}
    ${l.next_followup ? `<span>Follow-up</span><span>${fmt(l.next_followup)}</span>` : ''}
    ${l.visit_done_at ? `<span>🏠 Site visit done</span><span><b>${fmt(l.visit_done_at)}</b></span>` : ''}
    <span>Calls</span><span>${l.call_count || 0}${l.last_called_at ? ' · last ' + fmt(l.last_called_at) : ''}</span>
    ${isAdmin() ? `<span>Agent</span><span>${esc(l.agent ? l.agent.full_name : 'Unassigned')}</span><span>Added</span><span>${fmt(l.created_at)}${l.batch ? ' · ' + esc(l.batch) : ''}</span>` : ''}
    ${extra.map(([k, v]) => `<span>${esc(k)}</span><span>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</span>`).join('')}</div>
    ${isAdmin() ? `<label>Reassign to</label><select id="reas"><option value="">Unassigned</option>${S.agents.filter(isAgent).map((a) => `<option value="${a.id}" ${a.id === l.assigned_to ? 'selected' : ''}>${esc(a.full_name || a.email)}</option>`).join('')}</select>` : ''}
  </div>
  <div class="pcard"><h3>History · ${H.length} entr${H.length === 1 ? 'y' : 'ies'}</h3>${H.length ? `<div class="tl">${H.map((c) => histItem(c, l)).join('')}</div>` : '<div class="note">No calls yet</div>'}</div>`);
  $('#cl').onclick = closeSheet;
  if (isAdmin()) $('#dl').onclick = async () => {
    if (!window.confirm(`Delete ${l.name || l.phone} permanently? Their call history will be deleted too.`)) return;
    const { error } = await sb.from('leads').delete().eq('id', l.id);
    if (error) return toast(error.message);
    closeSheet(); toast('Lead deleted'); renderShell();
  };
  $('#dial').onclick = () => { closeSheet(); showCallCard(l, false); };
  $('#logm').onclick = () => openDisposition(l);
  $('#vdone').onclick = () => openVisitFeedback(l, reopen);
  $('#prop').onclick = () => pickProperty(l, () => openLead(l));
  $('#deal').onclick = () => openDealForm(DL.length ? { deal: DL[0], lead: l } : { lead: l }, reopen);
  document.querySelectorAll('.page [data-did]').forEach((b) => (b.onclick = () => openDealForm({ deal: DL.find((x) => String(x.id) === b.dataset.did), lead: l }, reopen)));
  if ($('#cin')) $('#cin').onclick = () => checkIn(l, reopen);
  $('#shp').onclick = () => shareProject(l);
  $('#wa').onclick = () => openWhatsApp(l);
  if ($('#vrem')) $('#vrem').onclick = () => sendWhatsApp(l, visitReminder(l));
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
    if (st.outcome === 'booked') return openDealForm({ lead: { ...lead, status: 'booked' } }, after);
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
const goLeads = (p) => { S.preset = p; S.tab = 'leads'; window.scrollTo(0, 0); renderShell(); };
const goAttr = (p) => `data-go="${esc(JSON.stringify(p))}"`;
function bindGo(el) {
  // the list opens with the tile's name on top (e.g. "Call backs left"), or "Agent · Column" for the admin table
  const titleOf = (x) => {
    if (x.dataset.title) return x.dataset.title;
    if (x.tagName === 'TD') { const tr = x.parentElement, th = x.closest('table').rows[0].cells[x.cellIndex]; return tr.cells[0].innerText.trim() + ' · ' + (x.cellIndex ? th.innerText.trim() : 'All leads'); }
    const sm = x.querySelector('small, .l'); return sm ? sm.innerText.trim() : '';
  };
  el.querySelectorAll('[data-go]').forEach((x) => (x.onclick = () => goLeads({ ...JSON.parse(x.dataset.go), title: titleOf(x) })));
  el.querySelectorAll('[data-calls]').forEach((x) => (x.onclick = () => openCalls(x.dataset.calls, x.dataset.who || '', x.dataset.since ? new Date(x.dataset.since) : null)));
}
const tile = (n, label, go, sub = '', cls = '') => `<button class="stat tap ${cls}" ${go}><small>${label}</small><b>${n}</b>${sub ? `<em>${sub}</em>` : ''}</button>`;
const isConnected = (c) => (c.duration_sec != null ? c.duration_sec > 0 : !['no_answer', 'wrong_number', 'visit_done'].includes(c.outcome));
const isRealCall = (c) => !(c.outcome === 'visit_done' && c.duration_sec == null);
const fmtTalk = (s) => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };

// calls of one agent from a date (default: today); a site-visit entry without a call is not a call
async function openCalls(agentId, who, since) {
  const from = since || startOfToday();
  const today = from.getTime() === startOfToday().getTime();
  openSheet('<div class="empty">Loading…</div>');
  const { data, error } = await sb.from('calls').select('id, called_at, outcome, duration_sec, note, lead:leads(*, agent:profiles!assigned_to(full_name,agent_code))')
    .eq('agent_id', agentId).gte('called_at', from.toISOString()).order('called_at', { ascending: false }).limit(1000);
  if (error) { closeSheet(); return toast(error.message); }
  const rows = (data || []).filter(isRealCall);
  const conn = rows.filter(isConnected).length, talk = rows.reduce((s, c) => s + (c.duration_sec > 0 ? c.duration_sec : 0), 0);
  const tm = (d) => (today ? '' : new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) + ', ') + new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });
  openSheet(`<h3>${who ? esc(who) + ' · ' : ''}${today ? 'Calls today' : 'Calls since ' + from.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} (${rows.length})</h3><div class="note">${conn} connected${talk ? ' · ' + fmtTalk(talk) + ' talk time' : ''} · tap a call to open the lead</div>
    ${rows.length ? rows.map((c, i) => `<div class="card callrow" data-i="${i}" style="padding:10px 12px;margin-bottom:8px"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(c.lead ? c.lead.name || c.lead.phone : 'Lead not in this list any more')}</b><span class="pill ${esc(c.outcome)}">${esc(STATUS[c.outcome] || c.outcome)}</span></div><div class="note" style="margin:3px 0 0">${tm(c.called_at)}${c.lead ? ' · ' + esc(c.lead.phone) : ''}${c.duration_sec != null ? (c.duration_sec > 0 ? ' · 📞 ' + fmtDur(c.duration_sec) : ' · not connected') : ''}</div></div>`).join('') : '<div class="empty">No calls yet</div>'}
    <button class="btn ghost block" style="margin-top:8px" id="cl">Close</button>`);
  $('#cl').onclick = closeSheet;
  document.querySelectorAll('#sheet-root .callrow').forEach((x) => (x.onclick = () => { const c = rows[Number(x.dataset.i)]; if (c && c.lead) openLead(c.lead); }));
}
// counts per agent from lead_stats rows
function aggLeads(rows, id) {
  const r = id === undefined ? rows : rows.filter((x) => x.assigned_to === id);
  const ACT = new Set(ACTIVE_STATUSES);
  const by = (f) => r.filter(f).reduce((s, x) => s + Number(x.n), 0);
  const st = (k) => by((x) => x.status === k);
  return {
    total: by(() => true), new: st('new'), interested: st('interested'), call_back: st('call_back'), no_answer: st('no_answer'),
    site_visit: st('site_visit'), visit_done: st('visit_done'), negotiation: st('negotiation'), booked: st('booked'), not_interested: st('not_interested'), wrong_number: st('wrong_number'),
    // hot / warm / cold = leads still in play (same rule as the Active list), so the number and the list always match
    hot: by((x) => x.temperature === 'hot' && ACT.has(x.status)), warm: by((x) => x.temperature === 'warm' && ACT.has(x.status)), cold: by((x) => x.temperature === 'cold' && ACT.has(x.status)),
  };
}
function pipelineCard(a, base, title, hint) {
  const steps = [['new', 'New'], ['interested', 'Interested'], ['call_back', 'Call back'], ['no_answer', 'No answer'], ['site_visit', 'Visit booked'], ['visit_done', 'Visit done'], ['negotiation', 'Negotiation'], ['booked', 'Booked'], ['not_interested', 'Not interested']];
  const max = Math.max(1, ...steps.map(([k]) => a[k]));
  return `<div class="fun"><h3>${title} <span>${hint}</span></h3>${steps.map(([k, l]) => `<button class="fr" ${goAttr({ ...base, status: k, sort: ['new', 'visit_done', 'booked', 'not_interested'].includes(k) ? 'new' : 'fu' })} data-title="${esc(l)}"><span class="l">${l}</span><span class="b"><i style="width:${Math.round((a[k] / max) * 100)}%"></i></span><span class="n">${a[k]}</span></button>`).join('')}</div>`;
}
function tempRow(a, base) {
  return `<div class="temps"><button class="temp h" ${goAttr({ ...base, status: 'active', temp: 'hot', sort: 'fu' })} data-title="Hot leads"><b>${a.hot}</b><small>🔥 Hot</small></button><button class="temp w" ${goAttr({ ...base, status: 'active', temp: 'warm', sort: 'fu' })} data-title="Warm leads"><b>${a.warm}</b><small>Warm</small></button><button class="temp c" ${goAttr({ ...base, status: 'active', temp: 'cold', sort: 'fu' })} data-title="Cold leads"><b>${a.cold}</b><small>Cold</small></button></div>`;
}

async function viewDash(el) {
  el.innerHTML = '<div class="empty">Loading…</div>';
  if (isAdmin()) return viewAdminDash(el);
  const me = S.profile.id, eot = endOfToday().toISOString();
  const rng = S.statRange || 'today';
  const since = rng === 'today' ? startOfToday() : new Date(startOfToday().getTime() - (rng === 'week' ? 6 : 29) * 864e5);
  const wk = new Date(startOfToday().getTime() - 6 * 864e5);
  const callsFrom = since < wk ? since : wk;
  // call-backs / no-answer retries that are due by tonight (what is still left to do)
  const due = (st) => sb.from('leads').select('id', { count: 'exact', head: true }).eq('assigned_to', me).eq('status', st).lte('next_followup', eot);
  const [ls, cr, cbd, nad] = await Promise.all([sb.rpc('lead_stats'), sb.from('calls').select('called_at,outcome,duration_sec').eq('agent_id', me).gte('called_at', callsFrom.toISOString()).limit(10000), due('call_back'), due('no_answer')]);
  if (ls.error) return (el.innerHTML = `<div class="empty">${esc(ls.error.message)}</div>`);
  const a = aggLeads(ls.data || [], me);
  const calls = (cr.data || []).filter(isRealCall);
  const inR = calls.filter((c) => new Date(c.called_at) >= since);
  const conn = inR.filter(isConnected).length, talk = inR.reduce((s, c) => s + (c.duration_sec > 0 ? c.duration_sec : 0), 0);
  const cbNow = cbd.count || 0, naNow = nad.count || 0;
  const later = (n) => (n > 0 ? `+${n} later` : 'none later');
  const days = [...Array(7)].map((_, i) => { const d = new Date(wk.getTime() + i * 864e5); return { d, n: calls.filter((c) => { const t = new Date(c.called_at).getTime(); return t >= d.getTime() && t < d.getTime() + 864e5 && isConnected(c); }).length }; });
  const mx = Math.max(1, ...days.map((x) => x.n));
  const rl = { today: 'Today', week: 'Last 7 days', month: 'Last 30 days' }[rng];
  el.innerHTML = `
  <div class="seg">${[['today', 'Today'], ['week', 'This week'], ['month', 'This month']].map(([k, l]) => `<button data-r="${k}" class="${rng === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  <div class="grid">
    ${tile(inR.length, `Calls · ${rl}`, `data-calls="${esc(me)}" data-since="${since.toISOString()}"`, `${conn} connected${talk ? ' · ' + fmtTalk(talk) : ''}`)}
    ${tile(a.total, 'My leads', goAttr({ status: 'all' }), `${a.new} not called yet`)}
    ${tile(cbNow, 'Call backs left', goAttr(cbNow ? { status: 'call_back', fu: 'due', sort: 'fu' } : { status: 'call_back', sort: 'fu' }), later(a.call_back - cbNow), cbNow ? 'todo' : '')}
    ${tile(naNow, 'No answer · call again', goAttr(naNow ? { status: 'no_answer', fu: 'due', sort: 'fu' } : { status: 'no_answer', sort: 'fu' }), later(a.no_answer - naNow), naNow ? 'todo' : '')}
  </div>
  ${pipelineCard(a, {}, 'My pipeline', 'tap a step to see the leads')}
  ${tempRow(a, {})}
  <div class="fun"><h3>Connected calls · last 7 days <span>best: ${Math.max(...days.map((x) => x.n))}</span></h3>
    <div class="bars">${days.map((x, i) => `<div class="${i === 6 ? 't' : ''}"><span>${x.n}</span><i style="height:${Math.round((x.n / mx) * 62) + 3}px"></i>${i === 6 ? 'Today' : x.d.toLocaleDateString('en-IN', { weekday: 'short' })}</div>`).join('')}</div></div>
  <div class="grid">${tile(a.booked, '✅ Booked clients', goAttr({ status: 'booked' }), '', 'gold full')}</div>
  <div id="moneyrow"></div>`;
  el.querySelectorAll('.seg [data-r]').forEach((b) => (b.onclick = () => { S.statRange = b.dataset.r; viewDash(el); }));
  bindGo(el); moneyRow(el);
}

async function viewAdminDash(el) {
  const [ls, dsr, pendR] = await Promise.all([sb.rpc('lead_stats'), sb.rpc('day_stats', { p_since: startOfToday().toISOString() }), sb.from('lead_submissions').select('id', { count: 'exact', head: true }).eq('status', 'pending')]);
  if (ls.error) return (el.innerHTML = `<div class="empty">${esc(ls.error.message)}</div>`);
  const rows = ls.data || [], dsx = dsr.data || [], pend = pendR.count || 0;
  S.pendCount = pend;
  const mb = $('nav.bottom button[data-t="more"]');
  if (mb) { const o = mb.querySelector('.badge'); if (o) o.remove(); if (pend) mb.insertAdjacentHTML('beforeend', `<i class="badge">${pend}</i>`); }
  const all = aggLeads(rows), unassigned = aggLeads(rows, null).total;
  const ag = S.agents.filter(isAgent);
  const cell = (n, p) => `<td class="go" ${goAttr(p)}>${n}</td>`;
  const dialedAll = dsx.reduce((s, d) => s + Number(d.dialed || 0), 0), connAll = dsx.reduce((s, d) => s + Number(d.connected || 0), 0);
  el.innerHTML = `${pend ? `<button class="trow card" id="pap" style="border:1px solid #e9cf98;margin-bottom:10px"><span class="ic amber">${ic('clip')}</span><span class="tx"><b>${pend} lead${pend > 1 ? 's' : ''} waiting for your approval</b><small>Referral leads from employees · tap to review</small></span><span class="chev">${ic('chev')}</span></button>` : ''}
  <div class="grid">
    ${tile(all.total, 'Total leads', goAttr({ status: 'all' }), `${all.new} not called yet`)}
    ${tile(unassigned, 'Unassigned', goAttr({ status: 'all', agent: 'none' }), unassigned ? 'give them out from More' : 'all leads are given out', unassigned ? 'todo' : '')}
    ${tile(connAll, 'Connected calls today', 'data-title="Calls today"', `${dialedAll} dialed by the team`)}
    ${tile(all.site_visit, 'Site visits booked', goAttr({ status: 'site_visit', sort: 'fu' }), `${all.visit_done} done so far`)}
    ${tile(all.booked, '✅ Booked clients', goAttr({ status: 'booked' }), '', 'gold full')}
  </div>
  <div id="moneyrow"></div>
  <div class="sec"><h2>Team today</h2><span class="note" style="margin:0">tap any number</span></div>
  <div class="tablewrap"><table><tr><th>Agent</th><th>Leads</th><th>New</th><th>Connected (target ${TARGET_CONN})</th><th>Interested</th><th>Call back</th><th>No answer</th><th>Visit booked</th><th>Visit done</th><th>Negotiation</th><th>Booked</th><th>Not int.</th><th>Hot</th><th>Warm</th></tr>
  ${ag.map((u) => { const x = aggLeads(rows, u.id), A = { agent: u.id }, d = dsx.find((r) => r.agent_id === u.id) || {}; return `<tr><td class="go" ${goAttr({ ...A, status: 'all' })}>${esc(u.full_name || u.email)}</td>${cell(x.total, { ...A, status: 'all' })}${cell(x.new, { ...A, status: 'new', sort: 'old' })}<td class="go" data-calls="${esc(u.id)}" data-who="${esc(u.full_name || u.email)}"><b>${Number(d.connected || 0)}</b> <small>of ${Number(d.dialed || 0)} dialed</small></td>${cell(x.interested, { ...A, status: 'interested', sort: 'fu' })}${cell(x.call_back, { ...A, status: 'call_back', sort: 'fu' })}${cell(x.no_answer, { ...A, status: 'no_answer', sort: 'fu' })}${cell(x.site_visit, { ...A, status: 'site_visit', sort: 'fu' })}${cell(x.visit_done, { ...A, status: 'visit_done' })}${cell(x.negotiation, { ...A, status: 'negotiation', sort: 'fu' })}${cell(x.booked, { ...A, status: 'booked' })}${cell(x.not_interested, { ...A, status: 'not_interested' })}${cell(x.hot, { ...A, status: 'active', temp: 'hot', sort: 'fu' })}${cell(x.warm, { ...A, status: 'active', temp: 'warm', sort: 'fu' })}</tr>`; }).join('')}</table></div>
  <div style="height:12px"></div>
  ${pipelineCard(all, {}, 'Team pipeline', 'all leads')}
  ${tempRow(all, {})}`;
  // "Connected calls today" opens a chooser of agents
  const ct = [...el.querySelectorAll('.stat')].find((x) => x.dataset.title === 'Calls today');
  if (ct) ct.onclick = () => { openSheet(`<h3>Calls today</h3><div class="menu" style="margin-top:10px">${ag.map((u) => { const d = dsx.find((r) => r.agent_id === u.id) || {}; return `<button class="trow" data-ag="${esc(u.id)}" data-who="${esc(u.full_name || u.email)}"><span class="tx"><b>${esc(u.full_name || u.email)}</b><small>${Number(d.connected || 0)} connected of ${Number(d.dialed || 0)} dialed</small></span><span class="chev">${ic('chev')}</span></button>`; }).join('')}</div>`); document.querySelectorAll('#sheet-root [data-ag]').forEach((b) => (b.onclick = () => openCalls(b.dataset.ag, b.dataset.who))); };
  bindGo(el); moneyRow(el);
  if ($('#pap')) $('#pap').onclick = () => { S.tab = 'appr'; renderShell(); };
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


// ---------- Site visits ----------
async function viewVisits(el) {
  el.innerHTML = '<div class="empty">Loading…</div>';
  const mine = (q) => (isAdmin() ? q : q.eq('assigned_to', S.profile.id));
  const [upR, doneR, ciR] = await Promise.all([
    mine(sb.from('leads').select(LEAD_SELECT).eq('status', 'site_visit')).order('next_followup', { ascending: true, nullsFirst: false }).limit(300),
    mine(sb.from('leads').select(LEAD_SELECT).not('visit_done_at', 'is', null)).order('visit_done_at', { ascending: false }).limit(200),
    sb.from('site_visits').select('lead_id,checkin_at').gte('checkin_at', startOfToday().toISOString()),
  ]);
  const ciAt = {}; (ciR.data || []).forEach((v) => (ciAt[v.lead_id] = v.checkin_at));
  if (upR.error) return (el.innerHTML = `<div class="empty">${esc(upR.error.message)}</div>`);
  const sod = startOfToday().getTime();
  const booked = upR.data || [], done = doneR.data || [];
  const late = booked.filter((l) => !l.next_followup || new Date(l.next_followup).getTime() < sod);
  const up = booked.filter((l) => l.next_followup && new Date(l.next_followup).getTime() >= sod);
  const seg = S.visSeg && ['up', 'late', 'done'].includes(S.visSeg) ? S.visSeg : (late.length && !up.length ? 'late' : 'up');
  const dkey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const dayName = (d) => { const w = whenTxt(d).split(' · ')[0]; return w; };
  const hm = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
  // next 7 days strip with the number of visits each day
  const strip = [...Array(7)].map((_, i) => { const d = new Date(sod + i * 864e5); const k = dkey(d); return { k, d, n: up.filter((l) => dkey(l.next_followup) === k).length }; });
  const pick = S.visDay && strip.some((x) => x.k === S.visDay) ? S.visDay : '';
  const card = (l, kind) => {
    const at = kind === 'done' ? l.visit_done_at : l.next_followup;
    const tb = at ? `<div class="vtime ${kind === 'late' ? 'late' : kind === 'done' ? 'done' : ''}">${hm(at).replace(' ', '<small>') + '</small>'}</div>` : '<div class="vtime late">?<small>no time</small></div>';
    return `<div class="card" data-lid="${l.id}" style="cursor:pointer"><div class="vcard">${tb}<div style="flex:1;min-width:0"><div style="font-weight:700;font-size:15px">${esc(l.name || 'No name')} ${srcTag(l)}</div>
      <div class="note" style="margin:2px 0 0">${esc([l.project, l.place].filter(Boolean).join(' · ') || l.phone)}${isAdmin() ? ' · 👤 ' + esc(l.agent ? l.agent.full_name : 'Unassigned') : ''}</div>
      ${kind === 'done' ? `<div class="sub" style="margin-top:6px"><span class="pill ${esc(l.status)}">${STATUS[l.status]}</span> <span class="note">visited ${dayName(at)}</span></div>` : ''}
      ${kind === 'late' ? `<div class="note over" style="margin:4px 0 0">Visit was ${at ? whenTxt(at) : 'booked'}. Did it happen?</div>` : ''}</div></div>
      ${kind === 'up' ? `<div class="btns" style="margin-top:10px"><button class="btn sm" data-a="call" data-id="${l.id}">${ic('phone', 'width:16px;height:16px')} Call</button><button class="btn wa sm" data-a="rem" data-id="${l.id}">${ic('chat', 'width:16px;height:16px')} Remind</button><button class="btn o sm" data-a="done" data-id="${l.id}">✓ Done</button></div>
        ${dkey(at) === dkey(new Date()) ? (ciAt[l.id] ? `<div class="note" style="color:var(--green);font-weight:650;margin:8px 0 0">📍 Checked in at the site at ${hm(ciAt[l.id])}</div>` : `<button class="btn ghost block sm" style="margin-top:8px" data-a="cin" data-id="${l.id}">${ic('pin', 'width:16px;height:16px')} I've reached the site</button>`) : ''}` : ''}
      ${kind === 'late' ? `<div class="btns" style="margin-top:10px"><button class="btn sm" data-a="done" data-id="${l.id}">✓ Yes, visit done</button><button class="btn o sm" data-a="upd" data-id="${l.id}">Reschedule / update</button></div>` : ''}</div>`;
  };
  let body = '';
  if (seg === 'up') {
    const list = pick ? up.filter((l) => dkey(l.next_followup) === pick) : up;
    const groups = {}; list.forEach((l) => { (groups[dkey(l.next_followup)] = groups[dkey(l.next_followup)] || []).push(l); });
    body = `<div class="tabs" style="margin:0 -14px 4px">${strip.map((x, i) => `<button class="tab ${pick === x.k ? 'on' : ''}" data-day="${x.k}">${i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : x.d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' })}<i>${x.n || ''}</i></button>`).join('')}</div>
      ${Object.keys(groups).length ? Object.entries(groups).map(([k, ls]) => `<div class="dayh">${dayName(ls[0].next_followup)} · ${ls.length} visit${ls.length > 1 ? 's' : ''}</div>${ls.map((l) => card(l, 'up')).join('')}`).join('') : `<div class="empty">No site visits booked${pick ? ' on this day' : ''}.<div class="note">When a customer agrees to visit, choose “Site visit booked” after the call and set the date and time.</div></div>`}`;
  } else if (seg === 'late') {
    body = late.length ? `<div class="note" style="margin:0 2px 10px">These visits were booked for an earlier day. Mark them done, or set a new date.</div>${late.map((l) => card(l, 'late')).join('')}` : '<div class="empty">Nothing to update 🎉</div>';
  } else {
    const groups = {}; done.forEach((l) => { (groups[dkey(l.visit_done_at)] = groups[dkey(l.visit_done_at)] || []).push(l); });
    body = done.length ? Object.values(groups).map((ls) => `<div class="dayh">${dayName(ls[0].visit_done_at)} · ${ls.length} visit${ls.length > 1 ? 's' : ''}</div>${ls.map((l) => card(l, 'done')).join('')}`).join('') : '<div class="empty">No site visits done yet.</div>';
  }
  el.innerHTML = `<div class="seg">${[['up', `Upcoming (${up.length})`], ['late', `To update (${late.length})`], ['done', `Done (${done.length})`]].map(([k, l]) => `<button data-s="${k}" class="${seg === k ? 'on' : ''}">${l}</button>`).join('')}</div>${body}`;
  const all = booked.concat(done), find = (id) => all.find((x) => String(x.id) === String(id));
  el.querySelectorAll('.seg [data-s]').forEach((b) => (b.onclick = () => { S.visSeg = b.dataset.s; viewVisits(el); }));
  el.querySelectorAll('[data-day]').forEach((b) => (b.onclick = () => { S.visDay = S.visDay === b.dataset.day ? '' : b.dataset.day; viewVisits(el); }));
  el.querySelectorAll('[data-lid]').forEach((c) => (c.onclick = () => openLead(find(c.dataset.lid))));
  el.querySelectorAll('[data-a]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const l = find(b.dataset.id); if (!l) return;
    const a = b.dataset.a;
    if (a === 'call') showCallCard(l, false);
    else if (a === 'rem') sendWhatsApp(l, visitReminder(l));
    else if (a === 'done') openVisitFeedback(l, () => viewVisits(el));
    else if (a === 'cin') checkIn(l, () => viewVisits(el));
    else openDisposition(l);
  }));
}

// ---------- More ----------
function viewMore(el) {
  const p = S.profile;
  const item = (id, icn, cls, title, sub, badge) => `<button class="trow" id="${id}"><span class="ic ${cls}">${ic(icn)}</span><span class="tx"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${badge ? `<span class="n red" style="font-size:15px">${badge}</span>` : ''}<span class="chev">${ic('chev')}</span></button>`;
  el.innerHTML = `<div class="card mprof"><div class="av">${esc(initials(isAdmin() ? 'Admin' : p.full_name || p.email))}</div><div style="min-width:0"><b style="font-size:16px">${esc(isAdmin() ? 'Admin' : (p.full_name || p.email))}</b><div class="note" style="margin:2px 0 0">${esc(p.email || '')}${p.agent_code ? ' · ' + esc(p.agent_code) : ''}</div></div></div>
  <div class="menu">
    ${item('m-props', 'home', 'blue', 'Properties', 'Flats for rent and resale, ready to send')}
    ${item('m-deals', 'star', 'green', isAdmin() ? 'Deals & brokerage' : 'My deals', 'Bookings, brokerage received and pending')}
    ${item('m-rep', 'chart', 'violet', isAdmin() ? 'Reports' : 'My report', 'Where leads come from, visits, bookings, leaderboard')}
  </div>
  ${isAdmin() ? `<div class="menu">
    ${item('m-appr', 'clip', 'amber', 'Approvals', 'Referral leads sent by employees', S.pendCount || '')}
    ${item('m-import', 'upload', 'blue', 'Import leads', 'Upload an Excel file of numbers')}
    ${item('m-dist', 'shuffle', 'violet', 'Distribute leads', 'Give leads to employees turn by turn')}
    ${item('m-disp', 'archive', 'grey', 'Disposed leads', 'Not interested and wrong numbers, with reasons')}
    ${item('m-proj', 'building', 'blue', 'Projects', 'Projects, prices, videos and WhatsApp templates')}
    ${item('m-exp', 'download', 'green', 'Export to Excel', 'All leads with calls and notes')}
  </div>` : `<div class="menu">
    ${item('m-add', 'userplus', 'blue', 'Add my own lead', 'A referral or a lead from elsewhere')}
    ${item('m-refs', 'clip', 'amber', 'My referral leads', 'Waiting for approval or approved')}
  </div>`}
  <div class="menu">
    ${isAdmin() ? item('m-tpl', 'chat', 'green', 'WhatsApp message templates', 'The ready messages employees send') : ''}
    ${item('m-bell', 'bell', 'blue', 'Follow-up reminders', inApp() ? 'Alarms ring at every follow-up time' : 'Get a notification at every follow-up')}
    ${item('m-pw', 'key', 'grey', 'Change my password', '')}
  </div>
  <div id="catwrap"></div>
  <div class="menu">${item('m-lo', 'logout', 'red', 'Log out', '')}</div>
  ${footerHtml()}`;
  const on = (id, fn) => { const b = $('#' + id); if (b) b.onclick = fn; };
  const tab = (t) => () => { S.tab = t; window.scrollTo(0, 0); renderShell(); };
  on('m-props', tab('props')); on('m-deals', tab('deals')); on('m-rep', tab('reports'));
  on('m-appr', tab('appr')); on('m-import', tab('import')); on('m-dist', tab('dist')); on('m-disp', tab('disp')); on('m-proj', tab('proj'));
  on('m-exp', openExport); on('m-tpl', manageTemplates);
  on('m-add', () => openAddLead(() => { S.tab = 'leads'; renderShell(); }));
  on('m-refs', async () => {
    openSheet('<div class="empty">Loading…</div>');
    const { data } = await sb.from('lead_submissions').select('*').eq('agent_id', p.id).order('created_at', { ascending: false }).limit(30);
    openSheet(`<h3>My referral leads</h3><div class="note">Leads you added yourself. Admin approves them, then they come to your list.</div>
      ${(data || []).map((x) => `<div class="card"><b>${esc(x.name || x.phone)}</b> · ${esc(x.phone)}<div class="note">${x.status === 'pending' ? '⏳ Waiting for admin approval' : x.status === 'approved' ? '✅ Approved. It is in your list' : '❌ Rejected' + (x.reject_reason ? ': ' + esc(x.reject_reason) : '')} · ${fmt(x.created_at)}</div></div>`).join('') || '<div class="empty">No referral leads yet.</div>'}
      <button class="btn gold block" id="ra">＋ Add my own lead</button><button class="btn ghost block" style="margin-top:8px" id="rc">Close</button>`);
    $('#rc').onclick = closeSheet;
    $('#ra').onclick = () => openAddLead(() => { S.tab = 'more'; renderShell(); });
  });
  on('m-bell', onBell); on('m-pw', openChangePassword); on('m-lo', logout);
  addCatcherCard($('#catwrap'));
}

// ---------- money helpers ----------
const inr = (n) => (n === null || n === undefined || n === '' || isNaN(Number(n)) ? '' : '₹' + Math.round(Number(n)).toLocaleString('en-IN'));
const money = (n) => { n = Number(n); if (!n) return ''; if (n >= 1e7) return '₹' + +(n / 1e7).toFixed(2) + ' Cr'; if (n >= 1e5) return '₹' + +(n / 1e5).toFixed(2) + ' L'; return inr(n); };
const numIn = (id) => { const v = String(($('#' + id) || {}).value || '').replace(/[,₹\s]/g, ''); return v === '' || isNaN(Number(v)) ? null : Number(v); };
const chipPick = (box, multi, onChange) => document.querySelectorAll(`#${box} .chip`).forEach((c) => (c.onclick = () => {
  if (multi) c.classList.toggle('on'); else { const was = c.classList.contains('on'); document.querySelectorAll(`#${box} .chip`).forEach((x) => x.classList.remove('on')); if (!was) c.classList.add('on'); }
  if (onChange) onChange();
}));
const chipVals = (box) => [...document.querySelectorAll(`#${box} .chip.on`)].map((c) => c.dataset.v);

// ---------- site visit: check-in at the site and feedback after the visit ----------
const V_LIKES = ['Location', 'Price', 'Layout', 'Amenities', 'View', 'Builder', 'Possession date', 'Society'];
const V_CONCERNS = ['Budget / price', 'Location', 'Size', 'Possession date', 'Parking', 'Vastu', 'Family to decide', 'Comparing other projects'];
const V_NEXT = ['Thinking / family discussion', 'Wants a second visit', 'Ready to negotiate', 'Wants to book', 'Not interested'];
async function checkIn(l, after) {
  toast('Getting your location…');
  const pos = await new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    setTimeout(() => res(null), 10000); // never wait more than 10 seconds
    navigator.geolocation.getCurrentPosition((p) => res(p), () => res(null), { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 });
  });
  const row = { lead_id: l.id, project: l.project || null, scheduled_at: l.next_followup || null, checkin_at: new Date().toISOString() };
  if (pos) Object.assign(row, { checkin_lat: pos.coords.latitude, checkin_lng: pos.coords.longitude, checkin_acc: Math.round(pos.coords.accuracy) });
  const { error } = await sb.from('site_visits').insert(row);
  if (error) return toast(error.message);
  toast(pos ? '📍 Checked in at the site. Location saved.' : '✅ Checked in. (Location was not available.)');
  if (after) after();
}
function openVisitFeedback(l, after) {
  openSheet(`<h3>🏠 Site visit done</h3><div class="note">${esc(l.name || '')} · ${esc(l.phone)}${l.project ? ' · ' + esc(l.project) : ''}</div>
    <label>When did the visit happen?</label><input id="vfd" type="datetime-local">
    <label>How much did they like it?</label><div class="chips" id="vfr">${[1, 2, 3, 4, 5].map((n) => `<button class="chip" data-v="${n}">${n} ★</button>`).join('')}</div>
    <label>What they liked</label><div class="chips" id="vfl">${V_LIKES.map((x) => `<button class="chip" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <label>Their concerns</label><div class="chips" id="vfc">${V_CONCERNS.map((x) => `<button class="chip" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <label>Next step</label><div class="chips" id="vfn">${V_NEXT.map((x) => `<button class="chip" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <div id="vffw"><label>Next follow-up</label><input id="vff" type="datetime-local"></div>
    <label>Anything else they said (optional)</label><textarea id="vfnote"></textarea>
    <div class="row" style="margin-top:14px"><button class="btn ghost" id="vfx">Cancel</button><button class="btn gold" id="vfs">Save visit</button></div>`);
  $('#vfd').value = localInput(new Date()); $('#vfd').max = localInput(new Date(Date.now() + 10 * 60e3));
  $('#vff').value = localInput(tomorrow11());
  chipPick('vfr', false); chipPick('vfl', true); chipPick('vfc', true);
  chipPick('vfn', false, () => { $('#vffw').style.display = chipVals('vfn')[0] === 'Not interested' ? 'none' : 'block'; });
  $('#vfx').onclick = () => { closeSheet(); if (after) after(); };
  $('#vfs').onclick = async () => {
    const v = new Date($('#vfd').value);
    if (!$('#vfd').value || isNaN(v.getTime())) return toast('Please enter when the site visit happened');
    if (v.getTime() > Date.now() + 10 * 60e3) return toast('The site visit time cannot be in the future');
    const rating = Number(chipVals('vfr')[0] || 0), liked = chipVals('vfl'), concerns = chipVals('vfc'), next = chipVals('vfn')[0] || '', extra = $('#vfnote').value.trim();
    const noFu = next === 'Not interested';
    const fu = !noFu && $('#vff').value ? new Date($('#vff').value).toISOString() : null;
    const note = [rating ? `Liked it ${rating}/5` : '', liked.length ? 'Liked: ' + liked.join(', ') : '', concerns.length ? 'Concerns: ' + concerns.join(', ') : '', next ? 'Next: ' + next : '', extra].filter(Boolean).join(' · ');
    // how warm the lead is now: what they want next counts more than the stars
    const temp = noFu ? 'cold' : ['Wants to book', 'Ready to negotiate'].includes(next) ? 'hot' : rating >= 4 ? 'hot' : rating === 3 ? 'warm' : rating ? 'cold' : null;
    $('#vfs').disabled = true;
    const { error } = await sb.from('calls').insert({ lead_id: l.id, agent_id: S.profile.id, outcome: 'visit_done', temperature: temp, note: note || null, followup_at: fu, visit_done_at: v.toISOString() });
    if (error) { $('#vfs').disabled = false; return toast(error.message); }
    // keep the feedback with the check-in made at the site that day if there is one, otherwise as a new visit record
    const fb = { visited_at: v.toISOString(), rating: rating || null, liked: liked.join(', ') || null, concerns: concerns.join(', ') || null, next_step: next || null, note: extra || null };
    const day0 = new Date(v); day0.setHours(0, 0, 0, 0);
    const { data: ci } = await sb.from('site_visits').select('id').eq('lead_id', l.id).gte('checkin_at', day0.toISOString()).lt('checkin_at', new Date(day0.getTime() + 864e5).toISOString()).is('rating', null).order('checkin_at', { ascending: false }).limit(1);
    const r2 = ci && ci.length ? await sb.from('site_visits').update(fb).eq('id', ci[0].id) : await sb.from('site_visits').insert({ lead_id: l.id, project: l.project || null, scheduled_at: l.next_followup || null, ...fb });
    closeSheet(); toast(r2.error ? '🏠 Visit saved (the feedback card could not be saved: ' + r2.error.message + ')' : '🏠 Visit saved'); setTimeout(syncAlarms, 800);
    if (after) after(); else refresh();
  };
}
const stars = (n) => (n ? '<span style="letter-spacing:1px;white-space:nowrap"><span style="color:#f59e0b">' + '★'.repeat(n) + '</span><span style="color:#d5dbe6">' + '★'.repeat(5 - n) + '</span></span>' : '');
function visitFeedbackCard(rows) {
  if (!rows || !rows.length) return '';
  return `<div class="pcard"><h3>🏠 Site visits · ${rows.length}</h3>${rows.map((v) => `<div style="padding:6px 0;border-top:1px solid var(--line)">
    <div style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:13.5px">${fmt(v.visited_at || v.checkin_at || v.created_at)}</b>${stars(v.rating)}</div>
    ${v.liked ? `<div class="note" style="margin:2px 0 0">👍 ${esc(v.liked)}</div>` : ''}${v.concerns ? `<div class="note" style="margin:2px 0 0">⚠️ ${esc(v.concerns)}</div>` : ''}${v.next_step ? `<div class="note" style="margin:2px 0 0">➡️ ${esc(v.next_step)}</div>` : ''}${v.note ? `<div class="note" style="margin:2px 0 0">${esc(v.note)}</div>` : ''}
    ${v.checkin_at ? `<div class="note" style="margin:2px 0 0">📍 Checked in at ${new Date(v.checkin_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true })}${v.checkin_lat ? ` · <a href="https://maps.google.com/?q=${v.checkin_lat},${v.checkin_lng}" target="_blank" rel="noopener" style="color:var(--blue)">see on map</a>` : ''}</div>` : ''}</div>`).join('')}</div>`;
}

// ---------- properties: rentals, resale flats and project units ----------
const PKIND = { rent: 'For rent', resale: 'Resale', new: 'New project' };
const PSTAT = { available: 'Available', on_hold: 'On hold', closed: 'Rented / sold' };
const hiddenName = (p) => p.hide_name || /divinity/i.test(p.project || '');
const propName = (p) => p.title || [p.bhk ? `${+p.bhk} BHK` : '', p.project].filter(Boolean).join(' · ') || 'Property';
const propPrice = (p) => (p.kind === 'rent' ? (p.rent ? inr(p.rent) + '/month' : '') + (p.deposit ? ' · deposit ' + money(p.deposit) : '') : money(p.price));
function propText(p, l) {
  const first = l ? ((l.name || '').trim().split(/\s+/)[0]) || '' : '';
  const agent = (isAdmin() ? '' : S.profile.full_name || '') || 'Stand Tall Realty';
  const what = `${p.bhk ? +p.bhk + ' BHK ' : ''}${p.kind === 'rent' ? 'flat for rent' : p.kind === 'new' ? 'flat in a new project' : 'flat for sale'}`;
  const where = [hiddenName(p) ? '' : p.project, p.area].filter(Boolean).join(', ');
  const BR = '\u2063';
  return [l ? `Hello${first ? ' ' + first : ''}, this is ${agent} from Stand Tall Realty, Pune.` : 'Stand Tall Realty, Pune', BR,
    `*${what[0].toUpperCase() + what.slice(1)}*${where ? '\n📍 ' + where : ''}`,
    p.kind === 'rent' ? (p.rent ? `💰 Rent ${inr(p.rent)} a month${p.deposit ? ', deposit ' + inr(p.deposit) : ''}` : '') : (p.price ? `💰 Price ${money(p.price)}` : ''),
    p.carpet_sqft ? `📐 ${p.carpet_sqft} sq.ft carpet` : '', p.furnishing ? `🛋 ${p.furnishing}` : '', p.floor ? `🏢 Floor ${p.floor}` : '', p.parking ? `🚗 Parking: ${p.parking}` : '',
    p.available_from ? `📅 Available from ${new Date(p.available_from).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : '',
    p.details ? '\n' + p.details.split('\n').filter((x) => !/INTERNAL/i.test(x)).join('\n') : '',
    p.photos ? '\n📷 Photos:\n' + p.photos.split(/\s+/).filter((x) => /^https?:\/\//.test(x)).join('\n') : '', p.video_url ? `🎥 Video: ${p.video_url}` : '', BR,
    `For a visit, call or WhatsApp ${BRAND.phone}.`, BRAND.site].filter(Boolean).map((x) => (x === BR ? '' : x)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
function propCard(p) {
  return `<div class="card lead" data-pid="${p.id}"><div class="av" style="background:linear-gradient(135deg,#2457c5,#0e1e3a);border-radius:12px">${p.bhk ? +p.bhk : '🏠'}</div>
    <div class="mid"><div class="nm">${esc(propName(p))} ${hiddenName(p) ? '<span class="src">name hidden</span>' : ''}</div>
      <div class="ph">${esc([PKIND[p.kind], p.area, p.furnishing].filter(Boolean).join(' · '))}</div>
      <div class="sub"><b style="color:var(--text)">${esc(propPrice(p))}</b><span class="pill ${p.status === 'available' ? 'interested' : p.status === 'on_hold' ? 'call_back' : 'not_interested'}">${PSTAT[p.status]}</span></div></div>
    <div class="acts"><button class="rb ch" data-share="${p.id}" title="Share on WhatsApp">${ic('send')}</button></div></div>`;
}
async function viewProperties(el) {
  el.innerHTML = '<div class="empty">Loading…</div>';
  const { data, error } = await sb.from('properties').select('*').order('created_at', { ascending: false }).limit(1000);
  if (error) return (el.innerHTML = `<div class="empty">${esc(error.message)}</div>`);
  const all = data || [];
  const f = S.propF || (S.propF = { kind: '', bhk: '', q: '', status: 'available' });
  const draw = () => {
    const q = f.q.toLowerCase();
    const list = all.filter((p) => (!f.kind || p.kind === f.kind) && (!f.status || p.status === f.status) && (!f.bhk || (f.bhk === '4' ? Number(p.bhk) >= 4 : Math.floor(Number(p.bhk)) === Number(f.bhk)))
      && (!q || [p.title, p.project, p.area, p.details, p.owner_name].filter(Boolean).join(' ').toLowerCase().includes(q)));
    $('#plist').innerHTML = list.length ? list.map(propCard).join('') : `<div class="empty">No properties here yet.<div class="note">Tap + to add a flat for rent or sale.</div></div>`;
    $('#pcnt').textContent = `${list.length} propert${list.length === 1 ? 'y' : 'ies'}`;
    document.querySelectorAll('#ptabs .tab').forEach((t) => t.classList.toggle('on', t.dataset.k === f.kind));
    document.querySelectorAll('#pbhk .qc').forEach((t) => t.classList.toggle('on', t.dataset.b === f.bhk));
    $('#pst').classList.toggle('on', f.status === 'available');
    document.querySelectorAll('#plist [data-pid]').forEach((c) => (c.onclick = () => editProperty(all.find((x) => String(x.id) === c.dataset.pid), () => viewProperties(el))));
    document.querySelectorAll('#plist [data-share]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const p = all.find((x) => String(x.id) === b.dataset.share); window.open('https://wa.me/?text=' + encodeURIComponent(propText(p, null)), '_blank'); }));
  };
  el.innerHTML = `<div class="search"><div class="f">${ic('search')}<input id="pq" type="search" placeholder="Search society, area or owner" value="${esc(f.q)}"></div></div>
    <div class="tabs" id="ptabs">${[['', 'All'], ['rent', 'For rent'], ['resale', 'Resale'], ['new', 'New project']].map(([k, v]) => `<button class="tab" data-k="${k}">${v}</button>`).join('')}</div>
    <div class="qf" id="pbhk">${['1', '2', '3', '4'].map((b) => `<button class="qc" data-b="${b}">${b === '4' ? '4+' : b} BHK</button>`).join('')}<button class="qc" id="pst">Available</button></div>
    <div class="sortrow"><div id="pcnt"></div></div><div id="plist"></div>
    <button class="fab" id="padd" title="Add a property">${ic('plus')}</button>`;
  let t; $('#pq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value.trim(); draw(); }, 250); };
  document.querySelectorAll('#ptabs .tab').forEach((b) => (b.onclick = () => { f.kind = b.dataset.k; draw(); }));
  document.querySelectorAll('#pbhk [data-b]').forEach((b) => (b.onclick = () => { f.bhk = f.bhk === b.dataset.b ? '' : b.dataset.b; draw(); }));
  $('#pst').onclick = () => { f.status = f.status ? '' : 'available'; draw(); };
  $('#padd').onclick = () => editProperty(null, () => viewProperties(el));
  draw();
}
function editProperty(p, after) {
  const x = p || { kind: 'rent', status: 'available' };
  const canEdit = !p || isAdmin() || p.added_by === S.profile.id;
  const v = (k) => esc(x[k] === null || x[k] === undefined ? '' : x[k]);
  openSheet(`<h3>${p ? 'Property' : 'Add a property'}</h3>${p && !canEdit ? '<div class="note">Only the person who added it or the admin can change it.</div>' : ''}
    <label>Type</label><div class="chips" id="pk">${Object.entries(PKIND).map(([k, n]) => `<button class="chip ${x.kind === k ? 'on' : ''}" data-v="${k}">${n}</button>`).join('')}</div>
    <div class="row"><div><label>BHK</label><input id="pf_bhk" type="number" step="0.5" min="0" value="${v('bhk')}" placeholder="2"></div><div><label>Carpet (sq.ft)</label><input id="pf_sq" type="number" min="0" value="${v('carpet_sqft')}"></div></div>
    <label>Society / project</label><input id="pf_proj" type="text" value="${v('project')}" placeholder="e.g. Capricorn Green">
    <label><input type="checkbox" id="pf_hide" ${x.hide_name ? 'checked' : ''}> Don't show the society name to customers</label>
    <label>Area</label><input id="pf_area" type="text" value="${v('area')}" placeholder="e.g. Kondhwa, behind D-Mart">
    <div id="pf_rentw" class="row"><div><label>Rent a month (₹)</label><input id="pf_rent" type="text" inputmode="numeric" value="${v('rent')}"></div><div><label>Deposit (₹)</label><input id="pf_dep" type="text" inputmode="numeric" value="${v('deposit')}"></div></div>
    <div id="pf_pricew"><label>Price (₹)</label><input id="pf_price" type="text" inputmode="numeric" value="${v('price')}" placeholder="e.g. 9500000"></div>
    <div class="row"><div><label>Furnishing</label><select id="pf_furn">${['', 'Unfurnished', 'Semi-furnished', 'Fully furnished'].map((o) => `<option ${x.furnishing === o ? 'selected' : ''} value="${o}">${o || 'Not set'}</option>`).join('')}</select></div><div><label>Floor</label><input id="pf_floor" type="text" value="${v('floor')}"></div></div>
    <div class="row"><div><label>Parking</label><input id="pf_park" type="text" value="${v('parking')}" placeholder="1 covered"></div><div><label>Available from</label><input id="pf_from" type="date" value="${v('available_from')}"></div></div>
    <div class="row"><div><label>Owner name</label><input id="pf_on" type="text" value="${v('owner_name')}"></div><div><label>Owner phone</label><input id="pf_op" type="tel" value="${v('owner_phone')}"></div></div>
    <div class="note">Owner details stay inside the CRM. They are never sent to customers.</div>
    <label>Photo links (one per line)</label><textarea id="pf_ph" style="min-height:60px">${v('photos')}</textarea>
    <label>Video link</label><input id="pf_vid" type="text" value="${v('video_url')}">
    <label>Details for customers</label><textarea id="pf_det" placeholder="Amenities, rules (family / bachelors), maintenance… Lines with INTERNAL are not sent">${v('details')}</textarea>
    <label>Status</label><select id="pf_st">${Object.entries(PSTAT).map(([k, n]) => `<option value="${k}" ${x.status === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
    ${canEdit ? `<div class="row" style="margin-top:14px"><button class="btn ghost" id="pfx">Close</button><button class="btn gold" id="pfs">Save</button></div>` : '<button class="btn ghost block" style="margin-top:14px" id="pfx">Close</button>'}
    ${p ? `<button class="btn wa block" style="margin-top:8px" id="pfsh">${ic('send', 'width:16px;height:16px')} Share on WhatsApp</button>` : ''}
    ${p && isAdmin() ? '<button class="btn red block sm" style="margin-top:8px" id="pfd">Delete property</button>' : ''}`);
  const showKind = () => { const k = chipVals('pk')[0] || 'rent'; $('#pf_rentw').style.display = k === 'rent' ? 'flex' : 'none'; $('#pf_pricew').style.display = k === 'rent' ? 'none' : 'block'; };
  chipPick('pk', false, showKind); showKind();
  $('#pfx').onclick = closeSheet;
  if ($('#pfsh')) $('#pfsh').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(propText(p, null)), '_blank');
  if ($('#pfd')) $('#pfd').onclick = async () => { if (!window.confirm('Delete this property?')) return; const { error } = await sb.from('properties').delete().eq('id', p.id); if (error) return toast(error.message); closeSheet(); toast('Deleted'); if (after) after(); };
  if ($('#pfs')) $('#pfs').onclick = async () => {
    const kind = chipVals('pk')[0] || 'rent';
    const row = { kind, bhk: numIn('pf_bhk'), carpet_sqft: numIn('pf_sq'), project: $('#pf_proj').value.trim() || null, hide_name: $('#pf_hide').checked, area: $('#pf_area').value.trim() || null,
      rent: kind === 'rent' ? numIn('pf_rent') : null, deposit: kind === 'rent' ? numIn('pf_dep') : null, price: kind === 'rent' ? null : numIn('pf_price'),
      furnishing: $('#pf_furn').value || null, floor: $('#pf_floor').value.trim() || null, parking: $('#pf_park').value.trim() || null, available_from: $('#pf_from').value || null,
      owner_name: $('#pf_on').value.trim() || null, owner_phone: $('#pf_op').value.trim() || null, photos: $('#pf_ph').value.trim() || null, video_url: $('#pf_vid').value.trim() || null,
      details: $('#pf_det').value.trim() || null, status: $('#pf_st').value };
    if (!row.project && !row.area) return toast('Enter the society or the area');
    const { error } = p ? await sb.from('properties').update(row).eq('id', p.id) : await sb.from('properties').insert(row);
    if (error) return toast(error.message);
    closeSheet(); toast('Saved'); if (after) after();
  };
}
// choose a property and send it to this lead on WhatsApp (best matches first)
async function pickProperty(l, after) {
  openSheet('<div class="empty">Loading…</div>');
  const { data } = await sb.from('properties').select('*').eq('status', 'available').limit(500);
  const words = (String(l.project || '') + ' ' + String(l.place || '') + ' ' + String(l.budget || '')).toLowerCase();
  const wantsRent = /rent/.test(words) || /rent/i.test(l.source || '');
  const score = (p) => (wantsRent === (p.kind === 'rent') ? 2 : 0) + ([p.project, p.area].filter(Boolean).some((w) => w.toLowerCase().split(/[,\s]+/).some((t) => t.length > 3 && words.includes(t))) ? 3 : 0);
  const list = (data || []).sort((a, b) => score(b) - score(a));
  openSheet(`<h3>🏘 Send a property</h3><div class="note">Best matches for ${esc(l.name || l.phone)} are on top. WhatsApp opens with the details ready.</div>
    ${list.map((p) => `<button class="card tpl" data-p="${p.id}" style="width:100%;text-align:left;border:1px solid var(--line)"><b>${esc(propName(p))}</b>${score(p) >= 3 ? ' <span class="src meta">match</span>' : ''}<div class="sub">${esc([PKIND[p.kind], p.area, propPrice(p)].filter(Boolean).join(' · '))}</div></button>`).join('') || '<div class="empty">No available properties yet. Add them from More → Properties.</div>'}
    <button class="btn ghost block" style="margin-top:8px" id="ppc">Close</button>`);
  const back = () => { closeSheet(); if (after) after(); };
  $('#ppc').onclick = back;
  document.querySelectorAll('#sheet-root [data-p]').forEach((b) => (b.onclick = () => { sendWhatsApp(l, propText(list.find((x) => String(x.id) === b.dataset.p), l)); back(); }));
}

// ---------- deals and brokerage ----------
const DSTAT = { booked: 'Booked', agreement: 'Agreement done', registered: 'Registered', cancelled: 'Cancelled' };
function openDealForm(o, after) {
  const d = o.deal || {}, l = o.lead || null;
  const x = { kind: d.kind || (l && /rent/i.test(String(l.project || '')) ? 'rent' : 'sale'), customer_name: d.customer_name || (l && l.name) || '', project: d.project || (l && l.project) || '',
    deal_value: d.deal_value ?? '', brokerage_pct: d.brokerage_pct ?? '', brokerage_amount: d.brokerage_amount ?? '', received: d.received ?? '', booking_date: d.booking_date || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), status: d.status || 'booked', notes: d.notes || '' };
  // the admin can say which agent closed it (it counts in that agent's numbers)
  const agentId = d.agent_id || (l && l.assigned_to) || S.profile.id;
  const agentOpts = [[S.profile.id, 'Admin']].concat((S.agents || []).filter((a) => a.role === 'agent' && (a.active || a.id === agentId)).map((a) => [a.id, a.full_name || a.email]));
  const askBook = !d.id && l && l.status !== 'booked';
  openSheet(`<h3>💼 ${d.id ? 'Deal' : 'Add deal details'}</h3><div class="note">${l ? esc(l.name || l.phone) + ' · ' : ''}Brokerage is worked out from the % if you leave the amount empty.</div>
    ${isAdmin() ? `<label>Agent who closed it</label><select id="df_ag">${agentOpts.map(([id, n]) => `<option value="${id}" ${id === agentId ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : ''}
    <label>Type</label><div class="chips" id="dk">${[['sale', 'Sale'], ['rent', 'Rent']].map(([k, n]) => `<button class="chip ${x.kind === k ? 'on' : ''}" data-v="${k}">${n}</button>`).join('')}</div>
    <label>Customer</label><input id="df_c" type="text" value="${esc(x.customer_name)}">
    <label>Project / society</label><input id="df_p" type="text" value="${esc(x.project)}">
    <label id="df_vl">Deal value (₹)</label><input id="df_v" type="text" inputmode="numeric" value="${esc(x.deal_value)}">
    <div class="row"><div><label>Brokerage %</label><input id="df_pct" type="text" inputmode="decimal" value="${esc(x.brokerage_pct)}" placeholder="1"></div><div><label>Brokerage (₹)</label><input id="df_amt" type="text" inputmode="numeric" value="${esc(x.brokerage_amount)}"></div></div>
    <div class="row"><div><label>Received so far (₹)</label><input id="df_r" type="text" inputmode="numeric" value="${esc(x.received)}"></div><div><label>Booking date</label><input id="df_d" type="date" value="${esc(x.booking_date)}"></div></div>
    <label>Status</label><select id="df_s">${Object.entries(DSTAT).map(([k, n]) => `<option value="${k}" ${x.status === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <label>Notes</label><textarea id="df_n" placeholder="Payment dates, cheque details, who pays the brokerage…">${esc(x.notes)}</textarea>
    ${askBook ? '<label><input type="checkbox" id="df_bk" checked> Also move this lead to “Booked”</label>' : ''}
    <div class="note" id="df_calc"></div>
    <div class="row" style="margin-top:12px"><button class="btn ghost" id="dfx">${d.id ? 'Close' : 'Later'}</button><button class="btn gold" id="dfs">Save deal</button></div>
    ${d.id && isAdmin() ? '<button class="btn red block sm" style="margin-top:8px" id="dfd">Delete deal</button>' : ''}`);
  const calc = () => {
    const k = chipVals('dk')[0] || 'sale', v = numIn('df_v'), pct = numIn('df_pct'), amt = numIn('df_amt');
    $('#df_vl').textContent = k === 'rent' ? 'Monthly rent (₹)' : 'Deal value (₹)';
    const auto = v && pct ? (v * pct) / 100 : null;
    $('#df_calc').innerHTML = amt ? `Brokerage ${inr(amt)} · pending ${inr(Math.max(0, amt - (numIn('df_r') || 0)))}` : auto ? `Brokerage at ${pct}% = <b>${inr(auto)}</b>` : k === 'rent' && v ? 'Tip: rental brokerage is often one month\'s rent. Enter the amount.' : '';
  };
  chipPick('dk', false, calc); ['df_v', 'df_pct', 'df_amt', 'df_r'].forEach((id) => ($('#' + id).oninput = calc)); calc();
  $('#dfx').onclick = () => { closeSheet(); if (after) after(); };
  if ($('#dfd')) $('#dfd').onclick = async () => { if (!window.confirm('Delete this deal?')) return; const { error } = await sb.from('deals').delete().eq('id', d.id); if (error) return toast(error.message); closeSheet(); toast('Deleted'); if (after) after(); };
  $('#dfs').onclick = async () => {
    const v = numIn('df_v'), pct = numIn('df_pct');
    const row = { kind: chipVals('dk')[0] || 'sale', customer_name: $('#df_c').value.trim() || null, project: $('#df_p').value.trim() || null, deal_value: v, brokerage_pct: pct,
      brokerage_amount: numIn('df_amt') ?? (v && pct ? Math.round((v * pct) / 100) : null), received: numIn('df_r') || 0, booking_date: $('#df_d').value || null, status: $('#df_s').value, notes: $('#df_n').value.trim() || null };
    if (!row.customer_name) return toast('Enter the customer name');
    if (!d.id && l) row.lead_id = l.id;
    if (isAdmin() && $('#df_ag')) row.agent_id = $('#df_ag').value;
    $('#dfs').disabled = true;
    const { error } = d.id ? await sb.from('deals').update(row).eq('id', d.id) : await sb.from('deals').insert(row);
    if (error) { $('#dfs').disabled = false; return toast(error.message); }
    // a new deal on a lead that is not booked yet: move the lead to Booked (it is logged like any other update)
    if (askBook && $('#df_bk') && $('#df_bk').checked && row.status !== 'cancelled') {
      const r = await sb.from('calls').insert({ lead_id: l.id, agent_id: S.profile.id, outcome: 'booked', temperature: 'hot', note: 'Booked' + (row.brokerage_amount ? ' · brokerage ' + inr(row.brokerage_amount) : '') + (row.project ? ' · ' + row.project : '') });
      if (r.error) toast(r.error.message);
    }
    closeSheet(); toast('💼 Deal saved'); if (after) after();
  };
}
function dealCard(d) {
  const pend = Math.max(0, Number(d.brokerage_amount || 0) - Number(d.received || 0));
  return `<div class="card lead" data-did="${d.id}"><div class="av" style="background:linear-gradient(135deg,#16a34a,#0d7a3e);border-radius:12px">₹</div>
    <div class="mid"><div class="nm">${esc(d.customer_name || 'Customer')}</div><div class="ph">${esc([d.project, d.kind === 'rent' ? 'Rent' : 'Sale', d.booking_date && new Date(d.booking_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · '))}${isAdmin() && d.agent ? ' · 👤 ' + esc(d.agent.full_name) : ''}</div>
      <div class="sub"><b style="color:var(--text)">${d.brokerage_amount ? inr(d.brokerage_amount) + ' brokerage' : money(d.deal_value)}</b><span class="pill ${d.status === 'cancelled' ? 'not_interested' : pend ? 'call_back' : 'booked'}">${d.status === 'cancelled' ? 'Cancelled' : pend ? inr(pend) + ' pending' : 'Fully received'}</span></div></div></div>`;
}
async function viewDeals(el) {
  el.innerHTML = '<div class="empty">Loading…</div>';
  const { data, error } = await sb.from('deals').select('*, agent:profiles!agent_id(full_name)').order('booking_date', { ascending: false }).limit(1000);
  if (error) return (el.innerHTML = `<div class="empty">${esc(error.message)}</div>`);
  const all = data || [];
  const rng = S.dealRange || 'month';
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const from = { month: new Date(y, m, 1), last: new Date(y, m - 1, 1), year: new Date(now.getMonth() >= 3 ? y : y - 1, 3, 1), all: new Date(2000, 0, 1) }[rng];
  const to = rng === 'last' ? new Date(y, m, 1) : new Date(2100, 0, 1);
  const list = all.filter((d) => { const t = new Date(d.booking_date || d.created_at); return t >= from && t < to; });
  const live = list.filter((d) => d.status !== 'cancelled');
  const exp = live.reduce((s, d) => s + Number(d.brokerage_amount || 0), 0), rec = live.reduce((s, d) => s + Number(d.received || 0), 0);
  el.innerHTML = `<div class="seg">${[['month', 'This month'], ['last', 'Last month'], ['year', 'This year'], ['all', 'All']].map(([k, l]) => `<button data-r="${k}" class="${rng === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="grid"><div class="stat"><small>Deals</small><b>${live.length}</b><em>${list.length - live.length ? list.length - live.length + ' cancelled' : ''}</em></div><div class="stat"><small>Brokerage</small><b>${money(exp) || '₹0'}</b><em>expected</em></div>
      <div class="stat"><small>Received</small><b style="color:var(--green)">${money(rec) || '₹0'}</b></div><div class="stat"><small>Pending</small><b style="color:${exp - rec > 0 ? 'var(--red)' : 'inherit'}">${money(Math.max(0, exp - rec)) || '₹0'}</b></div></div>
    <div class="note" style="margin:0 2px 8px">“This year” starts on 1 April.</div>
    <div id="dlist">${list.length ? list.map(dealCard).join('') : '<div class="empty">No deals in this period.<div class="note">When a lead is booked, the app asks for the deal details. You can also add one with +.</div></div>'}</div>
    <button class="fab" id="dadd" title="Add a deal">${ic('plus')}</button>`;
  el.querySelectorAll('.seg [data-r]').forEach((b) => (b.onclick = () => { S.dealRange = b.dataset.r; viewDeals(el); }));
  el.querySelectorAll('[data-did]').forEach((c) => (c.onclick = () => openDealForm({ deal: all.find((x) => String(x.id) === c.dataset.did) }, () => viewDeals(el))));
  $('#dadd').onclick = () => openDealForm({}, () => viewDeals(el));
}

// ---------- reports ----------
async function viewReports(el) {
  el.innerHTML = '<div class="empty">Loading…</div>';
  const rng = S.repRange || 'month';
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const from = { month: new Date(y, m, 1), last: new Date(y, m - 1, 1), d90: new Date(now.getTime() - 90 * 864e5), year: new Date(m >= 3 ? y : y - 1, 3, 1) }[rng];
  const to = rng === 'last' ? new Date(y, m, 1) : new Date(now.getTime() + 864e5);
  const iso = (d) => d.toISOString();
  // counted in the database, so months with thousands of leads and calls are counted in full
  const [sr, br, dr, ar] = await Promise.all([
    sb.rpc('report_sources', { p_from: iso(from), p_to: iso(to) }),
    sb.rpc('report_board', { p_from: iso(from), p_to: iso(to) }),
    sb.from('deals').select('agent_id,brokerage_amount,received,status,booking_date').gte('booking_date', from.toLocaleDateString('en-CA')).lt('booking_date', to.toLocaleDateString('en-CA')).limit(2000),
    isAdmin() ? sb.from('ad_spend').select('*').gte('month', new Date(from.getFullYear(), from.getMonth(), 1).toLocaleDateString('en-CA')).lt('month', to.toLocaleDateString('en-CA')).order('month', { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  const err = sr.error || br.error;
  if (err) return (el.innerHTML = `<div class="empty">${esc(err.message)}</div>`);
  const deals = (dr.data || []).filter((d) => d.status !== 'cancelled'), spend = ar.data || [];
  const rows = (sr.data || []).map((r) => [r.grp, { n: +r.n, called: +r.called, int: +r.interested, vis: +r.visits, book: +r.booked }]);
  const spendBy = {}; spend.forEach((s) => { spendBy[s.source] = (spendBy[s.source] || 0) + Number(s.amount || 0); });
  const per = (amt, n) => (amt && n ? inr(amt / n) : '–');
  const bmap = {}; (br.data || []).forEach((b) => (bmap[b.agent_id] = b));
  const sum = (k) => (br.data || []).reduce((s, b) => s + Number(b[k] || 0), 0);
  // agents (and the admin, when the admin logged visits or bookings) with their numbers
  const people = isAdmin() ? S.agents.filter((a) => isAgent(a) || (bmap[a.id] && (Number(bmap[a.id].visits) || Number(bmap[a.id].bookings)))) : [S.profile];
  const board = people.map((u) => { const b = bmap[u.id] || {}; const dl = deals.filter((d) => d.agent_id === u.id); return { u, dialed: +b.dialed || 0, conn: +b.connected || 0, talk: +b.talk || 0, vis: +b.visits || 0, book: +b.bookings || 0, brok: dl.reduce((s, d) => s + Number(d.brokerage_amount || 0), 0) }; })
    .sort((a, b) => (a.u.role === 'admin') - (b.u.role === 'admin') || b.book - a.book || b.brok - a.brok || b.vis - a.vis || b.conn - a.conn);
  const totSpend = Object.values(spendBy).reduce((s, x) => s + x, 0);
  const nLeads = rows.reduce((s, [, r]) => s + r.n, 0);
  el.innerHTML = `<div class="seg">${[['month', 'This month'], ['last', 'Last month'], ['d90', '90 days'], ['year', 'This year']].map(([k, l]) => `<button data-r="${k}" class="${rng === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="grid"><div class="stat"><small>New leads</small><b>${nLeads}</b></div><div class="stat"><small>Site visits done</small><b>${sum('visits')}</b></div>
      <div class="stat"><small>Bookings</small><b>${sum('bookings')}</b></div><div class="stat"><small>Brokerage booked</small><b>${money(deals.reduce((s, d) => s + Number(d.brokerage_amount || 0), 0)) || '₹0'}</b></div></div>
    <div class="sec"><h2>Where the leads came from</h2></div>
    ${rows.length ? `<div class="menu">${rows.map(([g, r]) => `<div class="rrow"><div class="rt"><b>${esc(g)}</b><span>${r.n} lead${r.n === 1 ? '' : 's'}</span></div>
      <div class="fbar"><i style="width:${Math.max(2, Math.round((r.n / Math.max(1, rows[0][1].n)) * 100))}%"></i></div>
      <div class="nums"><span>${r.called} called</span><span class="b">${r.int} interested</span><span class="g">${r.vis} visit${r.vis === 1 ? '' : 's'}</span><span class="g">${r.book} booked</span>${r.n ? `<span>${+((r.vis / r.n) * 100).toFixed(1)}% came for a visit</span>` : ''}</div>
      ${isAdmin() && spendBy[g] ? `<div class="nums"><span class="m">${inr(spendBy[g])} spent</span><span class="m">${per(spendBy[g], r.n)} a lead</span><span class="m">${per(spendBy[g], r.vis)} a visit</span><span class="m">${per(spendBy[g], r.book)} a booking</span></div>` : ''}</div>`).join('')}</div>` : '<div class="card note">No leads came in during this period.</div>'}
    <div class="note">“Interested” counts leads now at interested, visit booked or done, negotiation or booked. Visits and bookings here are counted on the leads that came in during this period.</div>
    <div class="sec"><h2>${isAdmin() ? 'Team leaderboard' : 'My numbers'}</h2></div>
    <div class="menu">${board.map((b, i) => `<div class="rrow"><div class="rt"><b>${isAdmin() && board.length > 1 && b.u.role !== 'admin' && (b.book || b.vis || b.conn) ? ['🥇 ', '🥈 ', '🥉 '][i] || '' : ''}${esc(b.u.full_name || b.u.email || 'Admin')}</b><span>${b.brok ? inr(b.brok) + ' brokerage' : b.book ? b.book + ' booking' + (b.book === 1 ? '' : 's') : ''}</span></div>
      <div class="nums"><span>${b.dialed} dialed</span><span class="b">${b.conn} connected</span><span>${fmtTalk(b.talk)} talk</span><span class="g">${b.vis} visit${b.vis === 1 ? '' : 's'} done</span><span class="g">${b.book} booking${b.book === 1 ? '' : 's'}</span></div></div>`).join('')}</div>
    ${isAdmin() ? `<div class="sec"><h2>Ad money spent</h2><button class="link" id="asadd">＋ Add</button></div>
      ${spend.length ? `<div class="menu">${spend.map((s) => `<div class="trow" style="cursor:default"><span class="tx"><b>${esc(s.source)}${s.project ? ' · ' + esc(s.project) : ''}</b><small>${new Date(s.month).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}${s.notes ? ' · ' + esc(s.notes) : ''}</small></span><b>${inr(s.amount)}</b><button class="iconb" data-asdel="${s.id}" style="color:var(--red);width:32px;height:32px">${ic('trash', 'width:16px;height:16px')}</button></div>`).join('')}</div><div class="note">Total ${inr(totSpend)} in this period.</div>` : '<div class="card note">Add what you spend on Meta, OLX or portals each month to see the cost of every lead, visit and booking.</div>'}` : ''}`;
  el.querySelectorAll('.seg [data-r]').forEach((b) => (b.onclick = () => { S.repRange = b.dataset.r; viewReports(el); }));
  if ($('#asadd')) $('#asadd').onclick = () => {
    const ym = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
    openSheet(`<h3>Add ad money</h3><label>Month</label><input id="as_m" type="month" value="${ym}">
      <label>Source</label><select id="as_s">${['Meta ads', 'WhatsApp', 'Website', 'OLX', 'Online', 'Cold calling', 'Referral', 'Walk-in'].map((x) => `<option>${x}</option>`).join('')}</select>
      <label>Amount (₹)</label><input id="as_a" type="text" inputmode="numeric"><label>Project (optional)</label><input id="as_p" type="text"><label>Note (optional)</label><input id="as_n" type="text">
      <div class="row" style="margin-top:14px"><button class="btn ghost" id="asx">Cancel</button><button class="btn gold" id="ass">Save</button></div>`);
    $('#asx').onclick = closeSheet;
    $('#ass').onclick = async () => {
      const amount = numIn('as_a'); if (!amount) return toast('Enter the amount');
      const { error } = await sb.from('ad_spend').insert({ month: $('#as_m').value + '-01', source: $('#as_s').value, amount, project: $('#as_p').value.trim() || null, notes: $('#as_n').value.trim() || null });
      if (error) return toast(error.message); closeSheet(); toast('Saved'); viewReports(el);
    };
  };
  el.querySelectorAll('[data-asdel]').forEach((b) => (b.onclick = async () => { if (!window.confirm('Delete this entry?')) return; await sb.from('ad_spend').delete().eq('id', b.dataset.asdel); viewReports(el); }));
}

// brokerage this month, shown on the dashboards (tap to open Deals)
function moneyRow(el) {
  const box = el.querySelector('#moneyrow'); if (!box) return;
  const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
  sb.from('deals').select('brokerage_amount,received,status').gte('booking_date', m0.toLocaleDateString('en-CA')).then(({ data, error }) => {
    if (error || !box.isConnected) return;
    const live = (data || []).filter((d) => d.status !== 'cancelled');
    const exp = live.reduce((s, d) => s + Number(d.brokerage_amount || 0), 0), rec = live.reduce((s, d) => s + Number(d.received || 0), 0);
    box.innerHTML = `<button class="trow card" id="mny" style="margin-bottom:10px"><span class="ic green">${ic('star')}</span><span class="tx"><b>${live.length ? `${live.length} deal${live.length > 1 ? 's' : ''} this month · ${money(exp) || '₹0'} brokerage` : 'No deals yet this month'}</b><small>${live.length ? `${money(rec) || '₹0'} received · ${money(Math.max(0, exp - rec)) || '₹0'} pending` : 'When a lead is booked, add the deal to track the brokerage'}</small></span><span class="chev">${ic('chev')}</span></button>`;
    box.querySelector('#mny').onclick = () => { S.tab = 'deals'; S.dealRange = 'month'; window.scrollTo(0, 0); renderShell(); };
  });
}

// ---------- lead page extras ----------
const dkeyIST = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const hmIST = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
function leadDealsCard(dls) {
  if (!dls || !dls.length) return '';
  return `<div class="pcard"><h3>💼 Deal${dls.length > 1 ? 's' : ''}</h3>${dls.map((d) => {
    const pend = Math.max(0, Number(d.brokerage_amount || 0) - Number(d.received || 0));
    return `<button class="trow" data-did="${d.id}" style="padding:10px 0;border-bottom:0;border-top:1px solid var(--line)"><span class="tx"><b>${d.brokerage_amount ? inr(d.brokerage_amount) + ' brokerage' : money(d.deal_value) || 'Deal'}</b><small>${esc([DSTAT[d.status], d.kind === 'rent' ? 'Rent' : 'Sale', d.project].filter(Boolean).join(' · '))}${d.status !== 'cancelled' && d.brokerage_amount ? ' · ' + (pend ? inr(pend) + ' pending' : 'fully received') : ''}</small></span><span class="chev">${ic('chev')}</span></button>`;
  }).join('')}</div>`;
}

boot();
