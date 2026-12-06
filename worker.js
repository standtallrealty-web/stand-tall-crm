// STR CRM: serves the app (public/) and the AI call-notes API.
// /api/analyze-call: speech-to-text (any language) + AI reading of the call -> outcome, note,
// site visit / follow-up time, project, budget. Runs on Cloudflare Workers AI (free daily allowance).
const SB = 'https://cuopfgyyanqcoldvtmhv.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN1b3BmZ3l5YW5xY29sZHZ0bWh2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUwMDA5MDQsImV4cCI6MjExMDU3NjkwNH0.cAGNOd92zyGDiCzgjU7oKjn5l0Ylams8zGtbuPDOMBc';
const ASR = '@cf/openai/whisper-large-v3-turbo';
const LLMS = ['@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'];
const OUTCOMES = ['interested', 'call_back', 'site_visit', 'visit_done', 'negotiation', 'booked', 'no_answer', 'not_interested', 'wrong_number'];
const HEALTH_HASH = '0a6439d7a87cae4c55a9ac666d1dba6a381e4f9872a9f24e063cfdc00e4527e6';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/api/analyze-call' && req.method === 'POST') return analyzeCall(req, env, url);
    if (url.pathname === '/api/translate-call' && req.method === 'POST') return translateCall(req, env);
    if (url.pathname === '/api/ai-health') return health(req, env, url);
    return env.ASSETS.fetch(req);
  },
};

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function sb(path, token, init = {}) {
  const r = await fetch(SB + path, { ...init, headers: { apikey: ANON, Authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(init.headers || {}) } });
  const t = await r.text();
  if (!r.ok) { const e = new Error('supabase ' + r.status + ': ' + t.slice(0, 200)); e.status = r.status; throw e; }
  return t ? JSON.parse(t) : null;
}

async function analyzeCall(req, env, url) {
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'not signed in' }, 401);
    try { await sb('/auth/v1/user', token); } catch (_) { return json({ error: 'not signed in' }, 401); }
    const lead = Number(url.searchParams.get('lead')) || 0;
    const path = url.searchParams.get('path') || '';
    const audio = await req.text(); // base64 of the recording
    if (!audio || audio.length < 500) return json({ error: 'no audio' }, 400);
    if (audio.length > 30000000) return json({ error: 'recording too long' }, 413);
    const [leads, projects] = await Promise.all([
      lead ? sb('/rest/v1/leads?id=eq.' + lead + '&select=name,project,status,budget,last_note,place,visit_done_at', token).catch(() => []) : [],
      sb('/rest/v1/projects?active=eq.true&select=name,category,location', token).catch(() => []),
    ]);
    const res = await understand(env, audio, (leads || [])[0] || {}, projects || []);
    if (path && res.transcript) {
      try { await sb('/rest/v1/rpc/push_call_ai', token, { method: 'POST', body: JSON.stringify({ p_path: path, p_transcript: res.transcript, p_ai: res.ai }) }); } catch (_) {}
    }
    return json({ ok: true, ...res });
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, 500);
  }
}

// protected self-test (used to check the AI works after a deploy)
async function health(req, env, url) {
  const key = url.searchParams.get('key') || '';
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const hex = [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hex !== HEALTH_HASH) return json({ error: 'forbidden' }, 403);
  const testProjects = [{ name: 'Arv Regalia' }, { name: 'Divinity' }, { name: 'Raheja Sterling 2 BHK' }, { name: 'Code Name Superstar' }];
  const text = url.searchParams.get('text');
  if (text) return json({ ok: true, ai: await readCall(env, text, url.searchParams.get('lang') || '', { name: 'Test customer', project: 'Arv Regalia', status: url.searchParams.get('status') || 'site_visit', visit_done_at: url.searchParams.get('visited') || null }, testProjects.map((p) => p.name)) });
  const audioUrl = url.searchParams.get('audio_url');
  if (!audioUrl) {
    const r = await runLlm(env, 'Reply with the JSON {"ok": true}.', 'Test');
    return json({ ok: true, llm: r });
  }
  const buf = new Uint8Array(await (await fetch(audioUrl)).arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  const res = await understand(env, btoa(bin), { name: 'Test customer', project: 'Arv Regalia', status: 'new' },
    [{ name: 'Arv Regalia' }, { name: 'Divinity' }, { name: 'Raheja Sterling 2 BHK' }, { name: 'Code Name Superstar' }]);
  return json({ ok: true, ...res });
}

async function understand(env, audio, L, projects) {
  const names = projects.map((p) => p.name);
  // 1) speech to text in whatever language was spoken
  const asr = await env.AI.run(ASR, {
    audio,
    vad_filter: true,
    condition_on_previous_text: false,
    initial_prompt: 'Phone call between a Pune real estate agent and a customer about flats. ' + names.join(', ') + '. BHK, site visit, budget, lakh, crore, carpet area, NIBM, Kondhwa, Undri, Wanowrie.',
  });
  const transcript = String((asr && asr.text) || '').trim();
  const language = (asr && asr.transcription_info && asr.transcription_info.language) || '';
  if (!transcript) return { transcript: '', language, ai: null };
  // 2) read the call and fill the CRM
  return { transcript, language, ai: await readCall(env, transcript, language, L, names) };
}

async function readCall(env, transcript, language, L, names) {
  const now = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
  const days = [];
  for (let i = 0; i < 8; i++) days.push(new Date(Date.now() + i * 864e5).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }) + (i === 0 ? ' (today)' : i === 1 ? ' (tomorrow)' : i === 2 ? ' (day after tomorrow)' : ''));
  const past = [];
  for (let i = 1; i <= 7; i++) past.push(new Date(Date.now() - i * 864e5).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }) + (i === 1 ? ' (yesterday)' : ''));
  const sys = 'You fill in the CRM for Stand Tall Realty, a real estate consultancy in Pune, India, from the transcript of a phone call between our employee and a customer. ' +
    'The call can be in Marathi, Hindi, English, Hinglish or any other language. The transcript comes from speech recognition and has mistakes: Marathi is often written with Hindi spellings and words get split or misheard ' +
    '(for example "रविवारी/अविवारी" = on Sunday, "सकाळी/सकारी" = in the morning, "वाजता/वास्ता/बजे" = o\'clock, "येतो/येईन/आतो/लाये तो/आऊंगा" = I will come, "उद्या/कल" = tomorrow, "परवा/परसों" = day after tomorrow). Use common sense to understand what was really said. ' +
    'Numbers in Marathi / Hindi: एक 1, दोन/दो 2, तीन 3, चार 4, पाच/पांच 5, सहा/छह 6, सात 7, आठ 8, नऊ/नौ 9, दहा/दस 10, अकरा/ग्यारह 11, बारा/बारह 12, साडे/साढ़े = half past, दीड/डेढ़ = 1:30, अडीच/ढाई = 2:30. The same numbers can also come in Latin letters: ek 1, don/do 2, teen 3, char 4, pach/paanch 5, saha/chhe 6, saat 7, aath 8, nau 9, daha/das 10, akra/gyarah 11, bara/barah 12. Copy times exactly as said. ' +
    'Everything you write must be in English, so the whole team can read it. ' +
    'If the customer agrees to come for a site visit or to see the flat on some day or time in the future, outcome MUST be site_visit and site_visit_at MUST be set. ' +
    'If the customer says they have ALREADY visited the site or seen the flat (for example "aaye the", "dekha", "aalo hoto", "pahila", "visited"), always fill visit_done_at with when that visit happened. ' +
    'Return ONLY one JSON object with these keys: ' +
    '"outcome": one of interested, call_back, site_visit, visit_done, negotiation, booked, no_answer, not_interested, wrong_number ' +
    '(site_visit = a future visit was agreed or fixed; visit_done = the customer already visited the site and visit_recorded is null; call_back = busy, asked to call later, will think or discuss with family; interested = interested but no visit fixed; negotiation = discussing price or final terms; booked = booking confirmed; no_answer = no real conversation happened, voicemail, switched off; wrong_number = wrong person or never enquired; not_interested = clearly not interested). ' +
    '"temperature": hot (visit fixed, visited and liked it, negotiating, wants to buy soon), warm (interested or call back), or cold (not interested or no real conversation). ' +
    '"reason": only when outcome is not_interested or wrong_number, a short reason in English such as "Already purchased", "Budget too low", "Different location / area", "Not looking to buy now"; otherwise null. ' +
    '"note": 2 to 4 short lines in English with the main points: what the customer wants (BHK, budget, area, ready or under construction, timeline), what we promised (send details, call back) and any objection. No greetings. ' +
    '"site_visit_at": the date and time of an agreed future site visit as ISO 8601 with +05:30, otherwise null. ' +
    '"visit_done_at": if the customer already visited (a past visit, whatever the outcome), when that visit happened as ISO 8601 with +05:30 (a day without a time means 12:00 that day; "today" or "just now" without a time means now), otherwise null. ' +
    '"followup_at": when we should call or message next, as ISO 8601 with +05:30 (a callback time they gave; "tomorrow" means tomorrow 11:00; for a site visit use 1 hour before the visit), otherwise null. ' +
    '"project": the project discussed, copied exactly from the project list, otherwise null. "budget": like "70 lakh" or null. "bhk": like "2 BHK" or null. "language": the main language of the call in English (Marathi, Hindi, English, ...). ' +
    'Now it is ' + now + ' (India time). The next days are: ' + days.join('; ') + '. The past days were: ' + past.join('; ') + '. ' +
    'For a future visit or callback, a weekday name means the next such day from now (today, if that time today has not passed yet); for a visit that already happened, it means the most recent such day. Visits happen between 10 AM and 7:30 PM.';
  const user = 'Customer in CRM: ' + JSON.stringify({ name: L.name || null, enquired_for: L.project || null, status: L.status || null, budget: L.budget || null, area: L.place || null, previous_note: L.last_note || null, visit_recorded: L.visit_done_at || null }) +
    '\nProject list: ' + JSON.stringify(names) + '\nTranscript (' + (language || 'unknown language') + '):\n' + transcript.slice(0, 12000);
  const raw = await runLlm(env, sys, user, 600);
  const ai = clean(parseJson(raw), names, language);
  if (ai) {
    const now = Date.now();
    // a "past" visit time in the future is a misread future visit, not a visit done
    if (ai.visit_done_at && new Date(ai.visit_done_at).getTime() > now + 3600e3) ai.visit_done_at = null;
    const futureVisit = ai.outcome === 'site_visit' && ai.site_visit_at && new Date(ai.site_visit_at).getTime() > now;
    // a visit that already happened and is not yet in the CRM is saved as "Site visit done"
    if (ai.visit_done_at && !L.visit_done_at && !futureVisit && !['booked', 'not_interested', 'wrong_number'].includes(ai.outcome)) ai.outcome = 'visit_done';
    if (ai.outcome !== 'visit_done') ai.visit_done_at = null;
    else ai.site_visit_at = null;
  }
  return ai;
}

async function runLlm(env, sys, user, maxTokens = 600, wantJson = true) {
  let last = '';
  for (const m of LLMS) {
    try {
      const r = await env.AI.run(m, { messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], max_tokens: maxTokens, temperature: 0.1 });
      let t = typeof r === 'string' ? r : (r && (r.response ?? (r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content)));
      if (t && typeof t !== 'string') t = JSON.stringify(t);
      if (t && (!wantJson || parseJson(t))) return t;
      last = t || last;
    } catch (e) { last = String(e); }
  }
  return last;
}

// second step, after the notes are already on screen: the whole call in English for the history
async function translateCall(req, env) {
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'not signed in' }, 401);
    try { await sb('/auth/v1/user', token); } catch (_) { return json({ error: 'not signed in' }, 401); }
    const b = await req.json();
    const transcript = String(b.transcript || '').slice(0, 12000);
    if (!transcript) return json({ error: 'no transcript' }, 400);
    const sys = 'Translate this phone call between a Pune real estate agent and a customer into clear, simple English, one line per sentence. ' +
      'It comes from speech recognition and may be Marathi, Hindi, Hinglish or another language, often with Marathi written in Hindi spellings and misheard words: write what was really meant. ' +
      'Return only the English lines, nothing else.';
    const en = String(await runLlm(env, sys, transcript, 1800, false) || '').trim().slice(0, 8000);
    const ai = Object.assign({}, b.ai || {}, { transcript_en: en || null });
    if (b.path) {
      try { await sb('/rest/v1/rpc/push_call_ai', token, { method: 'POST', body: JSON.stringify({ p_path: b.path, p_transcript: transcript, p_ai: ai }) }); } catch (_) {}
    }
    return json({ ok: true, transcript_en: en });
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, 500);
  }
}

function parseJson(t) {
  if (!t) return null;
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch (_) { return null; }
}

function isoOrNull(v) {
  if (!v || typeof v !== 'string') return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function clean(o, names, language) {
  if (!o || typeof o !== 'object') return null;
  const s = (v, n) => (v == null ? null : String(v).trim().slice(0, n) || null);
  const outcome = OUTCOMES.includes(o.outcome) ? o.outcome : null;
  const p = s(o.project, 200);
  const project = p ? names.find((n) => n.toLowerCase() === p.toLowerCase()) || names.find((n) => n.toLowerCase().includes(p.toLowerCase()) || p.toLowerCase().includes(n.toLowerCase())) || null : null;
  return {
    outcome,
    temperature: ['hot', 'warm', 'cold'].includes(o.temperature) ? o.temperature : null,
    reason: outcome === 'not_interested' || outcome === 'wrong_number' ? s(o.reason, 120) : null,
    note: s(Array.isArray(o.note) ? o.note.join('\n') : o.note, 800),
    site_visit_at: isoOrNull(o.site_visit_at),
    visit_done_at: isoOrNull(o.visit_done_at),
    followup_at: isoOrNull(o.followup_at),
    project,
    budget: s(o.budget, 60),
    bhk: s(o.bhk, 40),
    language: s(o.language, 40) || language || null,
    transcript_en: s(Array.isArray(o.transcript_en) ? o.transcript_en.join('\n') : o.transcript_en, 8000),
  };
}
