// TBZ PR Portal — phase 1: structure (events, plans, stories, looks, navigation).
import { renderFrame, LOOKS, FORMATS, TEMPLATES, FONT, MIN_ANIM_DUR } from './render.js';
import { hqSupported, hqAudioSupported, encodeClip } from './hq.js';
import { RW, RH, GRID, findMoments, buildTimeline, drawReelFrame, drawCover, trimAlpha, Sources, musicSlice, encodeReel, analyseBeats, mixAudio } from './reel.js';
import { drawCertificate, CERT_TYPES, pageSize, makePDF, canvasToJpeg } from './cert.js';

// ================= storage =================
const LS = 'tbz.portal.v1';
const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
let db = load(LS) || { events: [], looks: [], prefs: {} };
db.looks ||= []; db.events ||= []; db.lists ||= [];
db.prefs = Object.assign({ handle: '@tariqbinziad_qf', showHandle: false }, db.prefs);
// Privacy mode: people from linked lists are held only while the app is open (sessionStorage), never saved
// on the phone. They are fetched again from Drive each time the app opens, so they need a connection.
const LSP = LS + '.people';
if (db.prefs.noCopy) {
  let held = {}; try { held = JSON.parse(sessionStorage.getItem(LSP)) || {}; } catch { /* none */ }
  for (const l of db.lists) if (l.sourceUrl) { l.people = held[l.id] || []; if (!held[l.id]) l.synced = 0; }
}
// Everything needed to carry on on another device, minus what stays put for privacy.
function handoverData() {
  const d = JSON.parse(JSON.stringify(db));
  d.lists = (d.lists || []).map((l) => (l.sourceUrl ? { ...l, people: [], pending: null, change: null, synced: 0 } : l));
  for (const sh of d.shoots || []) for (const r of Object.values(sh.ro || {})) delete r.email;
  delete d.prefs.aiKey;
  d.batches = []; // photos stay on the device that sorted them
  return { app: 'tbz-portal', ver: APP_VERSION, at: Date.now(), db: d };
}
const save = () => {
  stSoon();
  if (!db.prefs.noCopy) { localStorage.setItem(LS, JSON.stringify(db)); sessionStorage.removeItem(LSP); return; }
  const linked = db.lists.filter((l) => l.sourceUrl);
  localStorage.setItem(LS, JSON.stringify({ ...db, lists: db.lists.map((l) => (l.sourceUrl ? { ...l, people: [], pending: null, change: null } : l)) }));
  try { sessionStorage.setItem(LSP, JSON.stringify(Object.fromEntries(linked.map((l) => [l.id, l.people])))); } catch { /* full: kept in memory only */ }
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uid = (p) => p + Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms); }
async function copyText(t) { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } }
const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

function newEvent(o = {}) {
  return {
    id: uid('e'), titleEN: '', titleAR: '', kickerEN: 'Live from TBZ', kickerAR: 'مباشر من مدرسة طارق بن زياد',
    subEN: '', subAR: '', date: '', description: '', lookId: 'tbz-classic', school: '', createdBy: '',
    captionEN: '', captionAR: '', hashtags: '#TBZ #QatarFoundation', speakers: [], stories: [], created: Date.now(), ...o,
  };
}
function newStory(o = {}) {
  return {
    id: uid('s'), time: '', label: '', kind: 'coverage', template: 'caption', format: 'story', lang: 'both', shot: '',
    titleEN: '', titleAR: '', kickerEN: '', kickerAR: '', subEN: '', subAR: '', textEN: '', textAR: '',
    captionEN: '', captionAR: '', hashtags: '', speakerId: null, people: [], status: 'todo', unplanned: false,
    view: { zoom: 1, x: 0, y: 0 }, ...o,
  };
}
const newSpeaker = (o = {}) => ({ id: uid('p'), nameEN: '', nameAR: '', roleEN: '', roleAR: '', verified: false, ...o });

// Old single "event pack" (first version of the app) -> event.
function eventFromPack(p) {
  const e = p.event || {};
  const ev = newEvent({ titleEN: e.titleEN || '', titleAR: e.titleAR || '', kickerEN: e.kickerEN || '', kickerAR: e.kickerAR || '', subEN: e.subEN || '', subAR: e.subAR || '' });
  ev.speakers = (p.speakers || []).map((s) => newSpeaker({ ...s, id: s.id || uid('p'), verified: false }));
  ev.stories = (p.moments || []).map((m, i) => newStory({
    label: m.label || '', template: m.template || 'caption', kind: m.template === 'speaker' ? 'speaker' : 'coverage',
    format: m.template === 'speaker' ? 'reel' : 'story', time: `09:${String(i * 10).padStart(2, '0')}`,
    speakerId: m.speaker || null, textEN: m.textEN || '', textAR: m.textAR || '', titleEN: m.titleEN || '', titleAR: m.titleAR || '',
  }));
  if (p.caption) { ev.captionEN = p.caption.en || ''; ev.captionAR = p.caption.ar || ''; ev.hashtags = (p.caption.hashtags || []).join(' '); }
  return ev;
}

const getEvent = (id) => db.events.find((e) => e.id === id);
const spById = (ev, id) => ev.speakers.find((s) => s.id === id);
const allLooks = () => [...LOOKS, ...db.looks];
const lookById = (id) => allLooks().find((l) => l.id === id) || LOOKS[0];
const isBuiltIn = (id) => LOOKS.some((l) => l.id === id);
function sortedStories(ev) {
  return ev.stories.map((s, i) => [s, i]).sort((a, b) => (a[0].time || '99') .localeCompare(b[0].time || '99') || a[1] - b[1]).map((x) => x[0]);
}

// ================= fonts & assets =================
const assets = {};
function loadImg(src) { return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
let fontOK = false;
const FONT_FILES = [['QF-Regular.woff2', 400], ['QF-Medium.woff2', 500], ['QF-Medium.woff2', 600], ['QF-Bold.woff2', 700]];
async function loadFonts() {
  let ok = 0;
  for (const [file, weight] of FONT_FILES) {
    try { const f = new FontFace('QF', `url(fonts/${file})`, { weight: String(weight) }); await f.load(); document.fonts.add(f); ok++; } catch { /* not bundled */ }
  }
  if (!ok) ok = await loadStoredFonts();
  fontOK = ok > 0;
}
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('tbz-story', 3);
    r.onupgradeneeded = () => { for (const n of ['fonts', 'sigs', 'media']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbAll() {
  const d = await idb();
  return new Promise((res) => {
    const out = []; const cur = d.transaction('fonts').objectStore('fonts').openCursor();
    cur.onsuccess = () => { const c = cur.result; if (c) { out.push(c.value); c.continue(); } else res(out); };
    cur.onerror = () => res(out);
  });
}
// Signature images stay on this phone only (never in the repo or Drive).
async function sigGet(id) { const d = await idb(); return new Promise((res) => { const q = d.transaction('sigs').objectStore('sigs').get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); }
async function sigPut(id, blob) { const d = await idb(); return new Promise((res) => { const tx = d.transaction('sigs', 'readwrite'); const st = tx.objectStore('sigs'); blob ? st.put(blob, id) : st.delete(id); tx.oncomplete = res; }); }
async function idbPut(key, val) { const d = await idb(); return new Promise((res) => { const tx = d.transaction('fonts', 'readwrite'); tx.objectStore('fonts').put(val, key); tx.oncomplete = res; }); }
function weightFromName(n) {
  n = n.toLowerCase();
  if (n.includes('semi') || n.includes('demi')) return 600;
  if (n.includes('bold') || n.includes('black') || n.includes('heavy')) return 700;
  if (n.includes('medium')) return 500;
  if (n.includes('light') || n.includes('thin')) return 300;
  return 400;
}
async function loadStoredFonts() {
  let ok = 0;
  try {
    const all = await idbAll();
    for (const { weight, buf } of all) {
      const f = new FontFace('QF', buf, { weight: String(weight) }); await f.load(); document.fonts.add(f); ok++;
      if (weight === 500 && !all.some((x) => x.weight === 600)) { const g = new FontFace('QF', buf, { weight: '600' }); await g.load(); document.fonts.add(g); }
    }
  } catch { /* none stored */ }
  return ok;
}

// ================= slides =================
// What the template shows when the story itself leaves a field empty.
function defaultsFor(ev, st) {
  const tpl = st.template;
  return {
    kickerEN: tpl === 'caption' ? ev.titleEN : tpl === 'card' ? '' : ev.kickerEN,
    kickerAR: tpl === 'caption' ? ev.titleAR : tpl === 'card' ? '' : ev.kickerAR,
    titleEN: ev.titleEN, titleAR: ev.titleAR, subEN: ev.subEN, subAR: ev.subAR,
    textEN: tpl === 'card' ? ev.subEN : '', textAR: tpl === 'card' ? ev.subAR : '',
  };
}
// Whose name is printed on the story (name card or quote attribution).
const shownSpeaker = (ev, st) => ((st.kind === 'speaker' || st.template === 'speaker' || st.template === 'quote') ? spById(ev, st.speakerId) : null);
function slideFor(ev, st) {
  const d = defaultsFor(ev, st);
  const sp = shownSpeaker(ev, st) || {};
  const s = {
    template: st.template, lang: st.lang || 'both', format: st.format || 'story', look: lookById(ev.lookId),
    handle: db.prefs.handle, showHandle: db.prefs.showHandle, view: st.view || { zoom: 1, x: 0, y: 0 },
    nameEN: sp.nameEN || '', nameAR: sp.nameAR || '', roleEN: sp.roleEN || '', roleAR: sp.roleAR || '',
  };
  for (const k of Object.keys(d)) s[k] = st[k] || d[k] || '';
  const o = ev.opts;
  if (o) {
    if (o.title === false) { s.kickerEN = ''; s.kickerAR = ''; }
    if (o.ar === false && o.en !== false) s.lang = 'en';
    else if (o.en === false && o.ar !== false) s.lang = 'ar';
  }
  s.noAnim = st.anim === false || (st.anim == null && o?.anim === false);
  return s;
}
// Settings that apply to every story of an event (set once on the event page).
function evOpts(ev) { return (ev.opts ||= { title: true, ar: true, en: true }); }
function evOptsHtml(ev) {
  const o = evOpts(ev), ig = /^ig-/.test(ev.lookId || '');
  const box = (k, on, label, sub) => `<label class="check"><input type="checkbox" data-o="${k}" ${on ? 'checked' : ''}><span>${label}${sub ? `<span class="hint" style="display:block;margin:0">${sub}</span>` : ''}</span></label>`;
  return `<div class="card" id="evOpts"><div class="label">For all stories in this event</div>
    ${box('ig', ig, 'Simple Instagram look', 'The team’s text in white boxes, iPhone font, Arabic first, bottom of the safe zone. No titles or design.')}
    ${box('title', o.title !== false, 'Title line on top (event name)', ig ? 'The simple look never shows it.' : '')}
    ${box('ar', o.ar !== false, 'Arabic text')}
    ${box('en', o.en !== false, 'English text')}
    ${box('anim', o.anim !== false, 'Animate text in videos', 'Clips of 5 s or more: text eases in for 1 s and out for 1 s. Untick to keep text still. Each story can change it.')}
    ${box('logo', ev.lookId === 'ig-tbz', 'TBZ logo (top right)', ig ? '' : 'Only with the simple look.')}</div>`;
}
function wireEvOpts(v, ev) {
  $$('#evOpts input', v).forEach((c) => (c.onchange = () => {
    const o = evOpts(ev), k = c.dataset.o, on = c.checked;
    if (k === 'ig') {
      if (on) { if (!/^ig-/.test(ev.lookId || '')) ev.brandLook = ev.lookId; ev.lookId = 'ig-plain'; }
      else ev.lookId = ev.brandLook || 'tbz-classic';
    } else if (k === 'logo') {
      if (!/^ig-/.test(ev.lookId || '')) { c.checked = false; return toast('Turn on the simple Instagram look first'); }
      ev.lookId = on ? 'ig-tbz' : 'ig-plain';
    } else {
      o[k] = on;
      if (!o.ar && !o.en) { o[k] = true; c.checked = true; return toast('Keep at least one language'); }
    }
    save(); eventView(ev.id);
  }));
}
// ---------- media consent ----------
// Codes from the consent tracker (via the people feed). Instagram is public, so only 'public' may appear in a post.
const CONSENT = {
  public: { en: 'Consent ✓', long: 'Public media allowed', cls: 'ok' },
  school: { en: 'School only', long: 'School platforms only (not public social media)', cls: 'warn' },
  class: { en: 'Class photos only', long: 'Class and group photos only, not published', cls: 'warn' },
  none: { en: 'No consent', long: 'Parents did not consent to photos', cls: 'bad' },
  pending: { en: 'No reply yet', long: 'Parents have not answered the consent form', cls: 'bad' },
  unknown: { en: 'Not in tracker', long: 'Not found in the consent tracker', cls: 'bad' },
};
function normConsent(v) {
  const t = String(v || '').trim().toLowerCase();
  if (!t) return '';
  if (CONSENT[t]) return t;
  if (/^(yes|y|received|consent|public|نعم)$/.test(t)) return 'public';
  if (/no reply|not received|pending|awaiting/.test(t)) return 'pending';
  if (/^(no|n|لا)$|do not|refus/.test(t)) return 'none';
  return 'unknown';
}
// A person on an event, back to their row in a list (so consent is always the latest download).
function listPerson(sp) {
  if (!sp?.listId) return null;
  for (const l of db.lists) { const p = l.people.find((x) => x.id === sp.listId); if (p) return p; }
  return null;
}
const consentOf = (sp) => (sp?.student ? (listPerson(sp)?.consent ?? sp.consent ?? '') : '');
const consentBadge = (code) => (code && CONSENT[code] ? `<span class="cons ${CONSENT[code].cls}">${CONSENT[code].en}</span>` : '');
// Students in this piece whose parents have not allowed public media.
function noConsentIn(ev, st) {
  return peopleToCheck(ev, st).filter((p) => p.student && consentOf(p) && consentOf(p) !== 'public');
}

// People whose name and title must be checked before this story can be made.
function peopleToCheck(ev, st) {
  const ids = new Set(st.people || []);
  const sp = shownSpeaker(ev, st); if (sp) ids.add(sp.id);
  return [...ids].map((id) => spById(ev, id)).filter(Boolean);
}
function blockReason(ev, st) {
  if (st.kind === 'speaker' && !spById(ev, st.speakerId)) return 'Choose the speaker first';
  const blocked = noConsentIn(ev, st);
  if (blocked.length) return `${blocked.map((p) => p.nameEN || p.nameAR).join(', ')}: no consent for public posts. Remove them first`;
  const open = peopleToCheck(ev, st).filter((p) => !p.verified);
  if (open.length) return `Confirm ${open.length === 1 ? 'the name' : open.length + ' names'} first`;
  return '';
}

// Look thumbnails (rendered once per look).
const thumbCache = new Map();
function lookThumb(look, format = 'story') {
  const key = JSON.stringify(look) + format + fontOK;
  if (thumbCache.has(key)) return thumbCache.get(key);
  const big = document.createElement('canvas'); big.width = 1080; big.height = 1920;
  const s = {
    template: 'cover', lang: 'both', format, look, handle: '', showHandle: false, view: { zoom: 1, x: 0, y: 0 },
    kickerEN: 'Live from TBZ', kickerAR: 'مباشر من مدرسة طارق بن زياد', titleEN: 'Event title', titleAR: 'عنوان الفعالية',
    subEN: '18 December · Primary Campus', subAR: '١٨ ديسمبر · المبنى الابتدائي', textEN: '', textAR: '', nameEN: '', nameAR: '', roleEN: '', roleAR: '',
  };
  renderFrame(big.getContext('2d'), s, null, assets, null);
  const sm = document.createElement('canvas'); sm.width = 270; sm.height = Math.round(big.height / 4);
  sm.getContext('2d').drawImage(big, 0, 0, sm.width, sm.height);
  const url = sm.toDataURL('image/jpeg', 0.8);
  thumbCache.set(key, url);
  return url;
}

// ================= ChatGPT / Claude copy-paste =================
function eventContext(ev) {
  const sp = ev.speakers.map((s) => `- ${s.nameEN || s.nameAR} (${s.roleEN || s.roleAR || 'no title yet'})${s.nameAR ? ' / ' + s.nameAR : ''}`).join('\n');
  return [
    `School: Tariq Bin Ziad School (TBZ), Qatar Foundation, Doha. Instagram ${db.prefs.handle}.`,
    `Event: ${ev.titleEN || '(no English title yet)'}${ev.titleAR ? ' / ' + ev.titleAR : ''}`,
    ev.date ? `Date: ${ev.date}` : '', ev.subEN ? `Date/place line: ${ev.subEN}` : '',
    `Look: ${lookById(ev.lookId).name}`,
    ev.description ? `What the team says about it:\n"""\n${ev.description}\n"""` : '',
    sp ? `Speakers known so far:\n${sp}` : '',
  ].filter(Boolean).join('\n');
}
const STYLE_RULES = `Style: warm, proud, professional school voice. Short on-screen text (max about 12 words per language, no emojis, no hashtags on screen). Arabic is natural Modern Standard Arabic written for Qatari readers, not a word-for-word translation. Instagram captions: 1–3 sentences per language, emojis allowed sparingly. Never invent names or titles of people: leave them empty if not given.`;
function planPrompt(ev) {
  return `You help the PR team of a school plan Instagram coverage of an event.

${eventContext(ev)}

Plan about 8–12 Instagram pieces in programme order.
- Most are "coverage": footage of the event with bilingual captions on screen.
- Use kind "speaker" only when a person speaks to camera (usually a Reel, format "reel").
- Layouts: "cover" = opening title card (titleEN/titleAR); "caption" = narration line over footage (textEN/textAR); "quote" = key phrase from a speaker (textEN/textAR + speaker); "card" = coloured card without footage (titleEN/titleAR + textEN/textAR); "speaker" = name card (kind speaker).
- "shot" tells the photographer what to film: subject, framing, length.
${STYLE_RULES}

Reply with ONLY one JSON code block, exactly this shape:
{
 "event": {"titleEN":"","titleAR":"","subEN":"date · place","subAR":"","captionEN":"","captionAR":"","hashtags":"#TBZ #QatarFoundation"},
 "speakers": [{"nameEN":"","nameAR":"","roleEN":"","roleAR":""}],
 "stories": [{"time":"09:00","label":"short name","kind":"coverage","layout":"caption","format":"story","shot":"","titleEN":"","titleAR":"","textEN":"","textAR":"","captionEN":"","captionAR":"","hashtags":"","speaker":"English name or empty","people":["English names of people seen speaking"]}]
}`;
}
function storyPrompt(ev, st, note) {
  const sp = shownSpeaker(ev, st);
  return `You write Instagram text for a school's event coverage.

${eventContext(ev)}

This piece: ${st.label || 'unplanned story'}${st.time ? ' at ' + st.time : ''}. Kind: ${st.kind}. Layout: ${st.template} (${TEMPLATES[st.template]?.hint || ''}). Format: ${FORMATS[st.format]?.label || 'Story'}.
${st.shot ? 'Planned shot: ' + st.shot + '\n' : ''}${sp ? `Speaker: ${sp.nameEN} (${sp.roleEN})\n` : ''}What was actually filmed: ${note || '(see planned shot)'}

${STYLE_RULES}

Reply with ONLY one JSON code block:
{"titleEN":"","titleAR":"","textEN":"","textAR":"","captionEN":"","captionAR":"","hashtags":""}
(Fill titleEN/titleAR only for cover or card layouts; textEN/textAR for caption, quote and card.)`;
}
const AI_APPS = { gemini: ['Gemini', 'https://gemini.google.com/app'], copilot: ['Copilot', 'https://m365.cloud.microsoft/chat'], chatgpt: ['ChatGPT', 'https://chatgpt.com/'] };
const aiApp = () => (AI_APPS[db.prefs.aiApp] ? db.prefs.aiApp : 'gemini');
const aiName = () => AI_APPS[aiApp()][0];
function openAI(prompt) {
  copyText(prompt);
  const [name, base] = AI_APPS[aiApp()];
  const url = aiApp() === 'chatgpt' && prompt.length < 3500 ? `${base}?q=${encodeURIComponent(prompt)}` : base;
  window.open(url, '_blank');
  toast(aiApp() === 'chatgpt' ? 'Prompt copied. If the chat box is empty, paste it there.' : `Prompt copied. In ${name}, long-press the message box → Paste → send.`, 4500);
}
function parseAnswer(text) {
  const t = String(text || '').replace(/[“”]/g, '"');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  const a2 = t.indexOf('['), b2 = t.lastIndexOf(']');
  if (a2 >= 0 && (a < 0 || a2 < a)) return { stories: JSON.parse(t.slice(a2, b2 + 1)) };
  if (a < 0 || b < a) throw new Error('No JSON found. Copy the whole answer, including the { } part.');
  return JSON.parse(t.slice(a, b + 1));
}
const tags = (h) => (Array.isArray(h) ? h.join(' ') : String(h || ''));
const TEXT_KEYS = ['titleEN', 'titleAR', 'textEN', 'textAR', 'subEN', 'subAR', 'kickerEN', 'kickerAR', 'captionEN', 'captionAR'];
function findOrAddSpeaker(ev, name) {
  if (!name) return null;
  const n = String(name).trim().toLowerCase();
  let s = ev.speakers.find((x) => x.nameEN.trim().toLowerCase() === n || x.nameAR.trim() === String(name).trim());
  if (!s) { s = newSpeaker({ nameEN: String(name).trim() }); ev.speakers.push(s); }
  return s.id;
}
function applyPlan(ev, obj, replace) {
  const e = obj.event || {};
  for (const k of ['titleEN', 'titleAR', 'subEN', 'subAR', 'captionEN', 'captionAR']) if (e[k] && !ev[k]) ev[k] = e[k];
  if (e.hashtags && (!ev.hashtags || ev.hashtags === '#TBZ #QatarFoundation')) ev.hashtags = tags(e.hashtags);
  for (const s of obj.speakers || []) {
    if (!s.nameEN && !s.nameAR) continue;
    const id = findOrAddSpeaker(ev, s.nameEN || s.nameAR); const sp = spById(ev, id);
    for (const k of ['nameEN', 'nameAR', 'roleEN', 'roleAR']) if (s[k] && !sp[k]) { sp[k] = s[k]; sp.verified = false; }
  }
  if (replace) ev.stories = ev.stories.filter((s) => s.status === 'done');
  let n = 0;
  for (const p of obj.stories || []) {
    const kind = p.kind === 'speaker' ? 'speaker' : 'coverage';
    const template = TEMPLATES[p.layout] ? p.layout : kind === 'speaker' ? 'speaker' : 'caption';
    const st = newStory({
      time: p.time || '', label: p.label || '', kind, template, format: FORMATS[p.format] ? p.format : kind === 'speaker' ? 'reel' : 'story',
      shot: p.shot || '', hashtags: tags(p.hashtags),
    });
    for (const k of TEXT_KEYS) if (p[k]) st[k] = p[k];
    if (p.speaker) st.speakerId = findOrAddSpeaker(ev, p.speaker);
    st.people = (p.people || []).map((x) => findOrAddSpeaker(ev, x)).filter(Boolean);
    ev.stories.push(st); n++;
  }
  save();
  return n;
}

// ================= router =================
let parentHash = '#/';
let leave = null; // cleanup for the current screen
function show(title, parent, html) {
  $('#barTitle').textContent = title;
  parentHash = parent;
  $('#backBtn').disabled = !parent;
  const v = $('#view'); v.innerHTML = detourBanner() + html; wireDetour(v); rfDot();
  window.scrollTo(0, 0);
  return v;
}
// Inputs with data-k write straight into obj.
function bind(root, obj, after) {
  $$('[data-k]', root).forEach((el) => {
    const k = el.dataset.k;
    if (el.type === 'checkbox') el.checked = !!obj[k]; else el.value = obj[k] ?? '';
    el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
      obj[k] = el.type === 'checkbox' ? el.checked : el.value;
      save(); after?.(k, el);
    });
  });
}
const go = (h) => { location.hash = h; };
$('#backBtn').addEventListener('click', () => parentHash && go(parentHash));
$('#homeBtn').addEventListener('click', () => go('#/'));

const ROUTES = [
  [/^#\/?$/, homeView],
  [/^#\/decide(?:\?.*)?$/, decideView],
  [/^#\/rt\/([\w-]+)$/, rtView],
  [/^#\/draft\/([\w-]+)$/, draftView],
  [/^#\/playbooks$/, playbooksView],
  [/^#\/asks$/, asksView],
  [/^#\/flow$/, flowView],
  [/^#\/in\/([\w-]+)$/, mailOneView],
  [/^#\/social$/, socialView],
  [/^#\/events$/, eventsView],
  [/^#\/event\/(\w+)$/, eventView],
  [/^#\/event\/(\w+)\/plan$/, planView],
  [/^#\/event\/(\w+)\/speakers(?:\/(\w+))?$/, speakersView],
  [/^#\/event\/(\w+)\/details$/, detailsView],
  [/^#\/event\/(\w+)\/story\/(\w+)$/, storyView],
  [/^#\/event\/(\w+)\/carousel\/(\w+)$/, carouselView],
  [/^#\/people$/, peopleView],
  [/^#\/consent$/, consentView],
  [/^#\/consent\/([\w-]+)$/, consentClassView],
  [/^#\/people\/(\w+)$/, listView],
  [/^#\/looks$/, looksView],
  [/^#\/look\/([\w-]+)$/, lookView],
  [/^#\/sizes$/, sizesView],
  [/^#\/settings$/, settingsView],
  [/^#\/tasks$/, tasksView],
  [/^#\/plan$/, dayPlanView],
  [/^#\/pickup$/, pickupView],
  [/^#\/tasks\/done$/, doneTasksView],
  [/^#\/task\/(\w+)$/, taskView],
  [/^#\/engage$/, engageListView],
  [/^#\/engage\/(\w+)$/, engageView],
  [/^#\/certs$/, certsView],
  [/^#\/certs\/tpl\/([\w-]+)$/, tplView],
  [/^#\/track(?:\?.*)?$/, trackView],
  [/^#\/newreq(?:\?.*)?$/, newReqView],
  [/^#\/req\/(\w+)$/, reqView],
  [/^#\/roles$/, rolesView],
  [/^#\/stock(?:\?c=(\w+))?$/, stockView],
  [/^#\/inbox(?:\?.*)?$/, inboxView],
  [/^#\/sub\/(\w+)$/, subView],
  [/^#\/edunation$/, edunationView],
  [/^#\/hub\/(\w+)(?:\/(\w+))?$/, hubView],
  [/^#\/certs\/register$/, registerView],
  [/^#\/certs\/signers$/, signersView],
  [/^#\/cert\/(\w+)$/, certView],
  [/^#\/relations$/, relationsView],
  [/^#\/entities(?:\?.*)?$/, entitiesView],
  [/^#\/entity\/([\w-]+)$/, entityView],
  [/^#\/versions$/, versionsView],
  [/^#\/photos$/, photosView],
  [/^#\/shoot\/(\w+)$/, shootView],
  [/^#\/shoot\/(\w+)\/c\/([^/]+)$/, shootClassView],
  [/^#\/shoot\/(\w+)\/desk$/, deskView],
  [/^#\/comms$/, commsView],
  [/^#\/today$/, todayView],
  [/^#\/in(?:\?.*)?$/, mailView],
  [/^#\/sorter(?:\?.*)?$/, sorterView],
  [/^#\/triage(?:\/(\w+))?$/, triageView],
  [/^#\/sort\/(\w+)$/, sortView],
  [/^#\/reel\/(\w+)$/, reelView],
  [/^#\/log(?:\?.*)?$/, logView],
  [/^#\/calendar(?:\?.*)?$/, calendarView],
  [/^#\/planner(?:\?.*)?$/, plannerView],
  [/^#\/post\/(\w+)$/, postView],
  [/^#\/community(?:\/(\w+))?(?:\?.*)?$/, communityView],
  [/^#\/talent\/(\w+)$/, talentView],
  [/^#\/occasion\/(\w+)$/, occasionView],
  [/^#\/projects$/, projectsView],
  [/^#\/project\/(\w+)(?:\?all)?$/, projectView],
  [/^#\/reviews$/, reviewsView],
  [/^#\/review\/(\w+)$/, reviewView],
];
function route() {
  if (leave) { leave(); leave = null; }
  const h = location.hash || '#/';
  for (const [re, fn] of ROUTES) { const m = h.match(re); if (m) { const out = fn(...m.slice(1)); regSoon(); return out; } }
  location.replace('#/');
}
window.addEventListener('hashchange', route);

// ================= screens =================
function homeView() {
  syncFocalTasks();
  const sub = {
    work: (() => { const o = (db.requests || []).filter((r) => !r.closed); const me = o.filter((r) => reqWho(r) === 'me').length; const t = db.tasks.filter((x) => x.status !== 'done').length; return `${t} tasks · ${me} requests with me · ${o.length - me} waiting`; })(),
    events: (() => { const n = realEvents().filter((e) => e.date && daysTo(e.date) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0]; const w = realEvents().filter((e) => e.date && daysTo(e.date) >= 0 && daysTo(e.date) <= 7).length; return n ? `Next: ${esc(t2(n))} in ${daysTo(n.date)} d${w ? ' · ' + w + ' this week' : ''}` : 'Calendar, events, approvals, food'; })(),
    content: (() => { const late = db.posts.filter(postLate).length, wk = db.posts.filter((p) => p.date && daysTo(p.date) >= 0 && daysTo(p.date) <= 7 && p.status !== 'posted').length, ns = db.subs.filter((x) => x.status === 'new').length; return `${wk} posts this week${late ? ' · ' + late + ' not ready' : ''}${ns ? ' · ' + ns + ' new stories' : ''} · projects`; })(),
    rel: (() => { const o = (db.engagements || []).filter((g) => !['done', 'declined'].includes(g.status)).length; return `${o} opportunities · ${db.talents.length} talents · ${db.occasions.filter((x) => x.status !== 'done').length} occasions`; })(),
    proc: `${db.requests.filter((r) => !r.closed && ['procurement', 'imprest', 'food'].includes(r.type)).length} open · ${db.stock.length} stock items`,
    serv: 'Photos, certificates, people & consent',
  };
  const v = show('TBZ PR Portal', null, `
    <div class="hero"><img src="icons/icon-192.png" alt="" style="border-radius:12px"><div><h1>PR Portal</h1><div class="hint">Tariq Bin Ziad School</div></div>${verBadge()}</div>
    ${rfCardHtml()}
    ${whatsNew()}
    ${postsDueHtml()}
    ${decideHtml()}
    ${capBoxHtml()}
    ${todayHtml()}
    ${offlineNote()}
    <h3>Areas</h3>
    <div class="tiles">
      <a class="tile" href="#/track"><span class="ic">⏳</span><b>My work</b><span>${sub.work}</span></a>
      <a class="tile" href="#/hub/events"><span class="ic">📅</span><b>Calendar &amp; events</b><span>${sub.events}</span></a>
      <a class="tile" href="#/hub/content"><span class="ic">📰</span><b>Content &amp; publications</b><span>${sub.content}</span></a>
      <a class="tile" href="#/relations"><span class="ic">🤝</span><b>Relations &amp; community</b><span>${sub.rel}</span></a>
      <a class="tile" href="#/hub/procurement"><span class="ic">🛒</span><b>Procurement &amp; stock</b><span>${sub.proc}</span></a>
      <a class="tile" href="#/hub/services"><span class="ic">🏫</span><b>School services</b><span>${sub.serv}</span></a>
    </div>
    <div class="list" style="margin-top:14px">
      <a class="item" href="#/in"><span style="font-size:20px">📥</span><div class="main"><div class="t">Inbox</div><div class="s">${mailNew().length ? `<b>${mailNew().length} to sort</b> · ` : ''}Gmail, Outlook, Teams, Drive and what you share</div></div><span class="chev">›</span></a>
      <a class="item" href="#/triage"><span style="font-size:20px">📸</span><div class="main"><div class="t">Photo triage</div><div class="s">${(() => { const t = triPending(); return t.length ? `${t.length} set${t.length > 1 ? 's' : ''} waiting · ${t.reduce((n, b) => n + b.items.length, 0)} photos` : 'Bring in today’s photos → Drive → content'; })()}</div></div><span class="chev">›</span></a>
      <a class="item" href="#/log"><span style="font-size:20px">🧾</span><div class="main"><div class="t">Capture log</div><div class="s">${db.log.length} captured · ${db.log.filter((l) => !logClosed(l)).length} still open${db.prefs.logUrl ? ' · in your Drive' : ''}</div></div><span class="chev">›</span></a>
      <a class="item" href="#/settings"><span style="font-size:20px">⚙︎</span><div class="main"><div class="t">Settings</div><div class="s">Font, handle, people lists, data</div></div><span class="chev">›</span></a>
    </div>`);
  wireCapBox(v);
  wireOfflineNote(v);
  wireRfCard(v);
  if ($('#seenVer')) $('#seenVer').onclick = () => { db.prefs.seenVersion = APP_VERSION; save(); $('#whatsNew').remove(); };
}

// Pieces made without an event live in one hidden "quick" event (keeps one code path).
function quickEvent() {
  let q = db.events.find((e) => e.quick);
  if (!q) { q = newEvent({ quick: true, titleEN: '', kickerEN: '', kickerAR: '' }); db.events.push(q); save(); }
  return q;
}
const realEvents = () => db.events.filter((e) => !e.quick);
const storyHref = (ev, st) => `#/event/${ev.id}/${st.kind === 'carousel' ? 'carousel' : 'story'}/${st.id}`;
function createPiece(ev, type) {
  const st = type === 'carousel'
    ? newStory({ kind: 'carousel', format: 'post', template: 'cover', label: 'Carousel', slides: [newSlide('cover'), newSlide('caption'), newSlide('caption')] })
    : newStory({ format: type, label: FORMATS[type].label, template: type === 'post' ? 'caption' : 'caption' });
  if (ev.quick) st.time = nowHHMM();
  ev.stories.push(st); save(); go(storyHref(ev, st));
}
const newSlide = (template = 'caption') => ({ id: uid('c'), template, titleEN: '', titleAR: '', textEN: '', textAR: '', kickerEN: '', kickerAR: '', view: { zoom: 1, x: 0, y: 0 } });

function socialView() {
  const evs = realEvents();
  const latest = [...evs].sort((a, b) => (b.opened || b.created) - (a.opened || a.created))[0];
  const q = db.events.find((e) => e.quick);
  const drafts = q ? [...q.stories].reverse().slice(0, 8) : [];
  const v = show('Social content', '#/hub/content', `
    <h3>Create</h3>
    <div class="tiles" id="create">
      <button class="tile" data-t="story"><span class="ic">⬚</span><b>Story</b><span>9:16, 24 h</span></button>
      <button class="tile" data-t="reel"><span class="ic">▶︎</span><b>Reel</b><span>9:16 video</span></button>
      <button class="tile" data-t="post"><span class="ic">▢</span><b>Post</b><span>4:5 photo or video</span></button>
      <button class="tile" data-t="carousel"><span class="ic">❐</span><b>Carousel</b><span>Several 4:5 slides</span></button>
    </div>
    <button class="btn primary big" id="describe" style="margin-top:12px">🎤 ✨ Describe it → several pieces</button>
    <div class="hint">For a planned event, open it under Events instead: its pieces get the event's name, look and people.</div>
    ${drafts.length ? `<h3>Recent without an event</h3><div class="list">${drafts.map((st) => storyItem(q, st)).join('')}</div>` : ''}
    <h3>Events</h3>
    <div class="list">
      ${latest ? `<a class="item" href="#/event/${latest.id}"><div class="main"><div class="t">${esc(latest.titleEN || latest.titleAR || 'Untitled event')}</div><div class="s">Continue</div></div><span class="chev">›</span></a>` : ''}
      <a class="item" href="#/events"><div class="main"><div class="t">All events</div><div class="s">${evs.length} event${evs.length === 1 ? '' : 's'}</div></div><span class="chev">›</span></a>
    </div>
    <h3>Settings</h3>
    <div class="list">
      <a class="item" href="#/looks"><div class="main"><div class="t">Looks</div><div class="s">Colour sets</div></div><span class="chev">›</span></a>
      ${q ? `<a class="item" href="#/event/${q.id}/details"><div class="main"><div class="t">Defaults without an event</div><div class="s">Look, caption, hashtags</div></div><span class="chev">›</span></a>` : ''}
      <a class="item" href="#/sizes"><div class="main"><div class="t">Platform sizes</div><div class="s">Story, post, reel</div></div><span class="chev">›</span></a>
    </div>`);
  $$('#create .tile', v).forEach((b) => (b.onclick = () => createPiece(quickEvent(), b.dataset.t)));
  $('#describe', v).onclick = () => go(`#/event/${quickEvent().id}/plan`);
}

function eventsView() {
  const today = new Date().toISOString().slice(0, 10);
  const up = realEvents().filter((e) => !e.date || e.date >= today).sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const past = realEvents().filter((e) => e.date && e.date < today).sort((a, b) => b.date.localeCompare(a.date));
  const item = (e) => {
    const done = e.stories.filter((s) => s.status === 'done').length, look = lookById(e.lookId);
    return `<a class="item" href="#/event/${e.id}"><div class="swatch" style="background:${look.bg};border-color:${look.accent}"></div>
      <div class="main"><div class="t">${esc(e.titleEN || e.titleAR || 'Untitled event')}</div><div class="s">${esc(e.date || 'No date')}${e.owner || e.focalName ? ' · ' + esc(OWNERS[evOwner(e)]) + (e.focalName ? ' · focal ' + esc(e.focalName) : ' · <span style="color:var(--red)">no focal</span>') : ''} · ${done}/${e.stories.length} done</div></div><span class="chev">›</span></a>`;
  };
  const v = show('Events', '#/hub/events', `
    <div class="row"><a class="btn" href="#/calendar">🗓 Calendar</a><a class="btn" href="#/planner">🗒 Content planner</a></div>
    <button class="btn primary big" id="newEvent">+ New event</button>
    <h3>Upcoming</h3><div class="list">${up.map(item).join('') || '<div class="hint">No upcoming events.</div>'}</div>
    ${past.length ? `<h3>Past</h3><div class="list">${past.map(item).join('')}</div>` : ''}
    <div class="row"><label class="btn">Import event file<input type="file" id="importFile" accept=".json,application/json" hidden></label></div>`);
  $('#newEvent', v).onclick = () => { const e = newEvent(); db.events.push(e); save(); go(`#/event/${e.id}/details`); };
  $('#importFile', v).onchange = async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    try {
      const o = JSON.parse(await f.text());
      let e = o.tbzEvent ? o.event : o.moments ? eventFromPack(o) : o;
      if (!e || !Array.isArray(e.stories)) throw new Error('not an event');
      e = { ...newEvent(), ...e }; if (getEvent(e.id)) e.id = uid('e');
      db.events.push(e); save(); toast('Event imported'); go(`#/event/${e.id}`);
    } catch { toast('This file is not a TBZ event file'); }
  };
}

function storyItem(ev, st) {
  const kind = st.kind === 'speaker' ? '<span class="badge speaker">Speaker</span>' : st.kind === 'carousel' ? `<span class="badge">${(st.slides || []).length} slides</span>` : '<span class="badge">Coverage</span>';
  const fmt = FORMATS[st.format]?.label || 'Story';
  return `<a class="item ${st.status === 'done' ? 'done' : ''}" href="${storyHref(ev, st)}">
    <div class="tm">${esc(st.time || '—')}</div>
    <div class="main"><div class="t">${esc(st.label || TEMPLATES[st.template]?.label || 'Story')}${st.unplanned ? ' <span class="badge">unplanned</span>' : ''}</div>
      <div class="s">${fmt} · ${TEMPLATES[st.template]?.label || ''}${st.shot ? ' · ' + esc(st.shot.slice(0, 60)) : ''}</div></div>${kind}</a>`;
}

function eventView(id) {
  const ev = getEvent(id); if (!ev) return location.replace('#/events');
  ev.opened = Date.now(); save();
  const look = lookById(ev.lookId), sts = sortedStories(ev);
  const done = sts.filter((s) => s.status === 'done').length;
  const unchecked = ev.speakers.filter((s) => !s.verified).length;
  const v = show(ev.titleEN || ev.titleAR || 'Event', '#/events', `
    <div class="item"><div class="swatch" style="background:${look.bg};border-color:${look.accent}"></div>
      <div class="main"><div class="t">${esc(ev.titleEN || 'Untitled event')}</div><div class="s" dir="rtl">${esc(ev.titleAR)}</div><div class="s">${esc(ev.date || 'No date')} · ${esc(look.name)}</div></div></div>
    <div class="hint">${done} of ${sts.length} stories done</div>
    <div class="progressline"><div style="width:${sts.length ? Math.round(done / sts.length * 100) : 0}%"></div></div>
    ${evOptsHtml(ev)}
    <div class="row"><a class="btn primary" href="#/event/${id}/plan">🎤 ✨ Describe it → stories</a><button class="btn" id="unplanned">+ Unplanned story</button></div>
    <h3>Stories</h3>
    ${sts.length ? `<button class="btn" id="allOverlays" style="width:100%;margin-bottom:8px">Text overlays for all stories (PNG, best quality)</button>` : ''}
    <div class="list">${sts.map((s) => storyItem(ev, s)).join('') || '<div class="hint">No stories yet. Tap “Describe it → stories” and just say what happens.</div>'}</div>
    <div class="row"><button class="btn" id="addPlanned">+ Story</button><button class="btn" id="addReel">+ Reel</button><button class="btn" id="addPost">+ Post</button><button class="btn" id="addCarousel">+ Carousel</button></div>
    <h3>Event</h3>
    <div class="list">
      <a class="item" href="${(() => { const b = (db.batches || []).find((x) => x.eventId === id); return b ? '#/sort/' + b.id : '#/sorter?event=' + id; })()}"><div class="main"><div class="t">📸 Photos received</div><div class="s">${(() => { const b = (db.batches || []).filter((x) => x.eventId === id); const n = b.reduce((a, x) => a + x.items.length, 0); return n ? n + ' photos and videos · sorted on this phone' : 'From WhatsApp or parents: group, pick, make'; })()}</div></div><span class="chev">›</span></a>
      <a class="item" href="#/event/${id}/speakers"><div class="main"><div class="t">Speakers &amp; people</div><div class="s">${ev.speakers.length} listed${unchecked ? ` · ${unchecked} not checked yet` : ''}</div></div><span class="chev">›</span></a>
      <a class="item" href="#/event/${id}/details"><div class="main"><div class="t">Details &amp; look</div><div class="s">Name, date, look, caption, export</div></div><span class="chev">›</span></a>
    </div>
    ${ownerFocalHtml(ev)}
    <h3>All requests</h3>
    <div class="list">${(db.requests || []).filter((r) => r.eventId === id).map(reqRow).join('') || '<div class="hint">No purchases, approvals or follow-ups yet.</div>'}</div>
    <a class="btn" href="#/newreq?event=${id}" style="display:block;text-align:center;margin-top:8px">+ Request (purchase, food, imprest, approval)</a>`);
  wireOwnerFocal(v, ev);
  wireEvOpts(v, ev); if ($('#allOverlays', v)) $('#allOverlays', v).onclick = () => makeOverlaysAll(ev);
  $('#unplanned', v).onclick = () => { const s = newStory({ unplanned: true, time: nowHHMM(), label: 'Unplanned' }); ev.stories.push(s); save(); go(`#/event/${id}/story/${s.id}`); };
  $('#addPlanned', v).onclick = () => createPiece(ev, 'story');
  $('#addReel', v).onclick = () => createPiece(ev, 'reel');
  $('#addPost', v).onclick = () => createPiece(ev, 'post');
  $('#addCarousel', v).onclick = () => createPiece(ev, 'carousel');
}

function planView(id) {
  const ev = getEvent(id); if (!ev) return location.replace('#/events');
  const back = ev.quick ? '#/social' : `#/event/${id}`;
  ev.aiMode ||= ev.date && daysTo(ev.date) < 0 ? 'done' : 'plan';
  const o = { id: 'say', obj: ev, key: 'description', title: '🎤 Tell me about it', rows: 6, counts: [1, 3, 5, 8, 10, 15], count: ev.aiCount || 5,
    hint: 'Speak or type in plain words: what happens (or happened), the programme and times, guests and speakers with their titles, the message. No need to fill any field.',
    placeholder: 'e.g. National Day, primary campus, 18 Dec 8:30 to 11. Anthem, Ardha by Grade 5, speech by the principal, exhibition by Grade 3, parents invited…',
    go: 'Make the stories', onCount: (n) => { ev.aiCount = +n; save(); },
    extra: `<div class="label" style="margin-top:10px">This is</div><div class="seg" id="mode"><button data-v="plan">Coming up: plan it</button><button data-v="done">Already happened: write it</button></div>
      <input type="text" id="focus" value="${esc(ev.aiFocus || '')}" placeholder="Only about… (optional, e.g. the Grade 5 Ardha, or the guests)" style="margin-top:8px">
      <label class="check"><input type="checkbox" id="replace" ${ev.stories.some((x) => x.status !== 'done') ? '' : 'checked'}> Replace the stories that are not done yet (otherwise they are added)</label>` };
  const v = show(ev.quick ? 'Describe it' : 'Stories from your words', back, `${aiCardHtml(o)}
    <div class="hint">The stories come back with the text on screen in Arabic and English, the caption, and what to film. You can still change anything after.</div>`);
  $$('#mode button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === ev.aiMode); b.onclick = () => { ev.aiMode = b.dataset.v; save(); $$('#mode button', v).forEach((x) => x.classList.toggle('on', x === b)); }; });
  $('#focus', v).oninput = (e) => { ev.aiFocus = e.target.value; save(); };
  o.after = () => go(back);
  wireAI(v, o, (text, n) => planPrompt2(ev, text, n, ev.aiMode, ev.aiFocus), (a) => { const n = applyPlan(ev, a, $('#replace', v).checked); if (!n) throw new Error('No stories in that answer'); return `${n} stor${n > 1 ? 'ies' : 'y'} added ✓`; });
}

function speakersView(id, fromStory) {
  const ev = getEvent(id); if (!ev) return location.replace('#/events');
  const fs = fromStory && ev.stories.find((x) => x.id === fromStory);
  const back = fs ? storyHref(ev, fs) : `#/event/${id}`;
  const card = (s) => `<div class="card" data-id="${s.id}">
      <div class="pair"><input type="text" dir="rtl" data-k="nameAR" placeholder="الاسم"><input type="text" data-k="nameEN" placeholder="Name"></div>
      <div class="pair"><input type="text" dir="rtl" data-k="roleAR" placeholder="المنصب"><input type="text" data-k="roleEN" placeholder="Position / title"></div>
      ${s.from ? `<div class="hint" style="margin:6px 0">From ${esc(s.from)}</div>` : ''}
      <label class="check"><input type="checkbox" data-k="verified"> Name and position checked in Arabic and English</label>
      <button class="btn ghost" data-del>Remove</button></div>`;
  const v = show('Speakers & people', back, `
    <div class="hint">Everyone whose name may appear or who speaks on camera. Each one must be checked in both languages before a story with them can be made. Changing a name un-checks it.</div>
    <div class="row"><button class="btn primary" id="fromList">+ From people lists</button><button class="btn" id="add">+ Type a person</button></div>
    <div id="picker"></div>
    <div id="list">${ev.speakers.map(card).join('') || '<div class="hint">Nobody yet.</div>'}</div>
    ${fromStory ? `<a class="btn big" href="${back}">Back to the story</a>` : ''}`);
  $$('.card', v).forEach((c) => {
    const sp = spById(ev, c.dataset.id);
    bind(c, sp, (k) => { if (k !== 'verified' && sp.verified) { sp.verified = false; $('[data-k=verified]', c).checked = false; save(); } });
    $('[data-k=verified]', c).addEventListener('change', (e) => {
      if (e.target.checked && !(sp.nameAR && sp.nameEN && sp.roleAR && sp.roleEN)) { e.target.checked = false; sp.verified = false; save(); toast('Fill in name and position in both languages first'); }
    });
    $('[data-del]', c).onclick = () => {
      if (!confirm('Remove this person?')) return;
      ev.speakers = ev.speakers.filter((x) => x.id !== sp.id);
      ev.stories.forEach((st) => { st.people = (st.people || []).filter((p) => p !== sp.id); if (st.speakerId === sp.id) st.speakerId = null; });
      save(); route();
    };
  });
  $('#add', v).onclick = () => { ev.speakers.unshift(newSpeaker()); save(); route(); };
  $('#fromList', v).onclick = () => personPicker($('#picker', v), (p, list) => {
    if (ev.speakers.some((x) => x.listId === p.id)) return toast('Already added');
    const sp = personFromList(ev, p, list);
    toast(`Added ${p.nameEN || p.nameAR}${sp.verified ? '' : ' (check the missing language)'}`); route();
  }, { isPicked: (p) => ev.speakers.some((x) => x.listId === p.id) });
}

function detailsView(id) {
  const ev = getEvent(id); if (!ev) return location.replace('#/events');
  const v = show(ev.quick ? 'Defaults' : 'Details & look', ev.quick ? '#/social' : `#/event/${id}`, `
    <div class="field"><div class="label">Event name</div><div class="pair"><input type="text" dir="rtl" data-k="titleAR" placeholder="اسم الفعالية"><input type="text" data-k="titleEN" placeholder="Event name"></div></div>
    <div class="field"><div class="label">Date</div><input type="date" data-k="date">
      ${ev.quick ? '' : `<div class="pair" style="margin-top:8px"><select data-k="school"><option value="">Whole school</option><option>Early Years</option><option>Primary</option><option>Middle</option></select><input type="text" data-k="createdBy" placeholder="Created by (owner)"></div>`}</div>
    <div class="field"><div class="label">Date · place line (shown on covers)</div><div class="pair"><input type="text" dir="rtl" data-k="subAR" placeholder="١٨ ديسمبر · المبنى الابتدائي"><input type="text" data-k="subEN" placeholder="18 December · Primary Campus"></div></div>
    <div class="field"><div class="label">Small line above titles</div><div class="pair"><input type="text" dir="rtl" data-k="kickerAR"><input type="text" data-k="kickerEN"></div></div>
    <h3>Look</h3>
    <div class="looks" id="looks"></div>
    <div class="hint"><a href="#/looks" style="color:var(--gold)">Manage looks</a> to make a new one.</div>
    <h3>Default Instagram caption</h3>
    <textarea class="prose" dir="rtl" data-k="captionAR" rows="3" placeholder="التعليق بالعربية"></textarea>
    <textarea class="prose" data-k="captionEN" rows="3" placeholder="Caption in English" style="margin-top:8px"></textarea>
    <input type="text" data-k="hashtags" placeholder="#TBZ #QatarFoundation" style="margin-top:8px">
    <h3>File</h3>
    <div class="row"><button class="btn" id="export">Export event file</button></div>
    <div class="hint">Saves the plan, speakers and texts (not the photos/videos) as a file you can keep or open on another phone.</div>
    ${detours().at(-1)?.evId === id ? `<button class="btn primary big" id="doneBack">Save and go back to the request</button>` : `<a class="btn primary big" href="${ev.quick ? '#/social' : '#/event/' + id}">Done</a>`}
    <button class="btn danger" id="del" style="margin-top:24px;width:100%">Delete event</button>`);
  bind(v, ev);
  const looks = () => {
    $('#looks', v).innerHTML = allLooks().map((l) => `<button class="look ${l.id === ev.lookId ? 'on' : ''}" data-id="${l.id}"><img src="${lookThumb(l)}" alt="" style="width:100%;border-radius:12px;display:block;margin-bottom:4px">${esc(l.name)}</button>`).join('');
    $$('.look', v).forEach((b) => (b.onclick = () => { ev.lookId = b.dataset.id; save(); looks(); }));
  };
  looks();
  $('#export', v).onclick = () => exportEvent(ev);
  if ($('#doneBack', v)) $('#doneBack', v).onclick = () => { if (!ev.titleEN && !ev.titleAR) return toast('Give the event a name first'); finishDetour(); };
  $('#del', v).onclick = () => { if (confirm('Delete this event and its plan from this phone?')) { db.events = db.events.filter((e) => e.id !== id); save(); go('#/events'); } };
}

async function exportEvent(ev) {
  const name = (ev.titleEN || 'tbz-event').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.json';
  const file = new File([JSON.stringify({ tbzEvent: 1, event: ev }, null, 2)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
}

function looksView() {
  const v = show('Looks', '#/social', `
    <div class="hint">A look is the colour set a whole event uses. Pick one per event in its Details. Tap a look to see it or make your own copy.</div>
    <div class="tiles" id="g">${allLooks().map((l) => `<a class="tile" href="#/look/${l.id}" style="padding:8px;min-height:0"><img src="${lookThumb(l)}" alt="" style="width:100%;border-radius:10px"><b>${esc(l.name)}</b><span>${esc(l.note || (isBuiltIn(l.id) ? '' : 'Your look'))}</span></a>`).join('')}</div>`);
}

function lookView(id) {
  const look = lookById(id);
  const builtIn = isBuiltIn(look.id);
  const COLS = [['bg', 'Background'], ['accent', 'Accent (lines, small text)'], ['title', 'Titles'], ['nameColor', 'Names, quotes'], ['scrim', 'Shade over photos']];
  const v = show(look.name, '#/looks', `
    <div style="display:flex;gap:10px"><img id="th" style="width:50%;border-radius:12px"><img id="th2" style="width:50%;align-self:flex-start;border-radius:12px"></div>
    ${builtIn ? `<div class="hint">${esc(look.note || '')}</div><div class="hint">Built-in look. Make a copy to change its colours.</div>`
      : `<div class="field"><div class="label">Name</div><input type="text" data-k="name"></div>
         <div class="field"><div class="label">Note</div><input type="text" data-k="note"></div>
         <label class="check"><input type="checkbox" data-k="dark"> Dark look (light text, logo with white letters)</label>
         <div class="colors">${COLS.map(([k, l]) => `<label><input type="color" data-k="${k}">${l}</label>`).join('')}</div>`}
    <div class="row"><button class="btn" id="copy">Make a copy</button>${builtIn ? '' : '<button class="btn danger" id="del">Delete</button>'}</div>`);
  const thumbs = () => { if (!$('#th', v)) return; $('#th', v).src = lookThumb(look); $('#th2', v).src = lookThumb(look, 'post'); };
  thumbs();
  if (!builtIn) bind(v, look, async () => { await ensureElements(); thumbs(); });
  $('#copy', v).onclick = () => { const c = { ...look, id: uid('look'), name: look.name + ' copy', note: '' }; db.looks.push(c); save(); go(`#/look/${c.id}`); };
  $('#del', v)?.addEventListener('click', () => {
    if (!confirm('Delete this look? Events using it go back to TBZ Classic.')) return;
    db.looks = db.looks.filter((l) => l.id !== look.id);
    db.events.forEach((e) => { if (e.lookId === look.id) e.lookId = 'tbz-classic'; });
    save(); go('#/looks');
  });
}

function sizesView() {
  show('Platform sizes', '#/social', `
    <div class="hint">Sizes the app makes now. Instagram covers the top and bottom of stories and reels with buttons, so text stays inside the safe area.</div>
    <div class="list">${Object.entries(FORMATS).map(([k, f]) => `<div class="item"><div class="main"><div class="t">Instagram ${f.label} · ${f.ratio}</div>
      <div class="s">1080 × ${f.h} px · keep text ${f.top}px from the top and ${f.bottom}px from the bottom${k !== 'post' ? ' · video up to 60 s per clip' : ''}</div></div></div>`).join('')}</div>
    <div class="hint">Later: TikTok, YouTube Shorts, X. They will be added to this list.</div>`);
}

function settingsView() {
  const v = show('Settings', '#/', `
    <h3>Brand font</h3>
    <div class="hint" id="fontStatus">${fontOK ? 'QF brand font is loaded. ✓' : 'QF font not found. Stories use the phone’s font until you load the QF files.'}</div>
    <label class="btn">Load QF font files<input type="file" id="fontFiles" accept=".woff2,.woff,.ttf,.otf,font/*" multiple hidden></label>
    <h3>Leadership (for routing engagements)</h3>
    <div class="field"><div class="label">Primary leadership email(s)</div><input type="text" data-k="primaryLead" inputmode="email" placeholder="name@school.qa, other@school.qa">
      <div class="label" style="margin-top:10px">Middle leadership email(s)</div><input type="text" data-k="middleLead" inputmode="email"></div>
    <h3>Instagram</h3>
    <div class="field"><div class="label">Handle</div><input type="text" data-k="handle"></div>
    <label class="check"><input type="checkbox" data-k="showHandle"> Show the handle on stories</label>
    <h3>Data on this phone</h3>
    <div class="hint">${db.events.length} events · ${db.looks.length} custom looks. Export events from each event's Details.</div>
    <label class="check"><input type="checkbox" id="noCopy" ${db.prefs.noCopy ? 'checked' : ''}> Don’t keep linked people lists on this phone</label>
    <div class="hint">On: names and consent are fetched from Drive each time you open the app and are gone when you close it. Nothing is stored on the phone, but the lists need a connection. Off: a copy is kept so they also work offline. People you add to an event are kept either way.</div>
    <h3>AI assistant</h3>
    <div class="seg" id="aiApp">${Object.entries(AI_APPS).map(([k, [n]]) => `<button data-v="${k}" class="${aiApp() === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="hint">“✨” buttons copy the prompt and open the assistant; you tap “Paste the answer” when you come back. Use <b>Gemini</b> (school Google account) or <b>Copilot</b> (QF account) for school work: both are approved. ChatGPT is not approved for school data.</div>
    ${aiApp() === 'chatgpt' ? `<div class="hint">Optional, personal use only: an OpenAI API key makes the answer come straight back. It stays on this device.</div><div class="pair"><input type="password" id="aiKey" placeholder="OpenAI API key (optional)" value="${esc(db.prefs.aiKey || '')}" autocomplete="off"><input type="text" id="aiModel" placeholder="Model" value="${esc(db.prefs.aiModel || 'gpt-4o-mini')}"></div>` : ''}
    <h3>Drive folders for photos</h3>
    <div class="hint">Where photo batches are uploaded. Each batch gets its own folder inside, named like 2026.11.07_TBZP_Event name. Empty: a folder “TBZ PR – Event photos” is made in your Drive.</div>
    <div class="pair"><input type="url" id="mpP" placeholder="Primary photos folder (Drive link)" value="${esc(db.prefs.mediaParent?.Primary || '')}"><input type="url" id="mpM" placeholder="Middle photos folder (Drive link)" value="${esc(db.prefs.mediaParent?.Middle || '')}"></div>
    <h3>Same on all your devices</h3>
    <div class="hint"><b>${esc(stLine())}</b></div>
    <div class="hint">With the people feed linked (v11), the portal saves to one file in your Drive and every device (the home-screen app, Safari, your laptop) loads it. On a new device, paste the feed link once (My work → Drive card). The file below is only for a device without the feed.</div>
    <h3>Move to another device (file)</h3>
    <div class="hint">Without the feed, your work is kept in this browser only. To continue on your laptop (or a new phone): save everything to a file here, put it in your Drive, then on the other device open the portal and load that file. It replaces what is there, so always continue on the device you loaded last.</div>
    <div class="row"><button class="btn primary" id="hoSave">Save everything to a file</button><label class="btn">Load from a file<input type="file" id="hoLoad" accept=".json,application/json" hidden></label></div>
    <div class="hint">Not in the file, for privacy: people from the linked lists (they reload from your Drive), photos in the photo sorter, parent emails from photo rosters (import the roster again there), signatures and the QF font files.${db.prefs.handoverAt ? ' Last saved here ' + fmtWhen(db.prefs.handoverAt) + '.' : ''}${db.prefs.loadedAt ? ' Loaded from a file ' + fmtWhen(db.prefs.loadedAt) + '.' : ''}</div>
    <h3>Linked folders &amp; sheets</h3>
    <div class="hint">Paste or pick a file from Drive: the links file (“TBZ PR portal links”) adds links to the hubs; a requests file (e.g. “QND 2026 requests”) adds requests to My work. They stay on this phone.</div>
    <textarea id="linksIn" rows="3" placeholder='{"events":[{"name":"…","url":"https://…"}]}'></textarea>
    <div class="row"><button class="btn" id="linksGo">Import</button><label class="btn">From a file<input type="file" id="linksFile" accept=".json,.txt,application/json,text/plain" hidden></label></div>
    <div class="field" style="margin-top:10px"><div class="label">Master SOW (Google Doc link)</div><input type="url" id="mSow" value="${esc(db.prefs.masters?.sow || '')}">
      <div class="label" style="margin-top:8px">Master PRF (Google Sheet link)</div><input type="url" id="mPrf" value="${esc(db.prefs.masters?.prf || '')}">
      <div class="label" style="margin-top:8px">My name (requester on PRFs, signs reminders)</div><input type="text" data-k="myName"></div>
    <div class="field" style="margin-top:10px"><div class="label">Working days between reminders</div><input type="number" min="1" max="10" data-k="nudgeGap"></div>
    <button class="btn danger" id="reset">Clear everything</button>`);
  bind(v, db.prefs);
  ['#mSow', '#mPrf'].forEach((sel) => ($(sel, v).onchange = () => { db.prefs.masters = { sow: $('#mSow', v).value.trim(), prf: $('#mPrf', v).value.trim() }; save(); }));
  const imp = (t) => { try { const n = importLinks(t); if (n >= 0) toast(n ? `Added ${n} link${n > 1 ? 's' : ''}` : 'No new links in that text'); $('#linksIn', v).value = ''; } catch { toast('That is not a links or requests file'); } };
  $('#linksGo', v).onclick = () => imp($('#linksIn', v).value);
  $('#linksFile', v).onchange = async (e) => { const f = e.target.files[0]; if (f) imp(await f.text()); e.target.value = ''; };
  $('#fontFiles', v).onchange = async (e) => {
    let n = 0;
    for (const f of e.target.files) {
      try { const buf = await f.arrayBuffer(); const w = weightFromName(f.name); const ff = new FontFace('QF', buf, { weight: String(w) }); await ff.load(); document.fonts.add(ff); await idbPut('w' + w, { weight: w, buf }); n++; } catch { toast('Could not read ' + f.name); }
    }
    if (n) { fontOK = true; thumbCache.clear(); $('#fontStatus', v).textContent = `Loaded ${n} font file${n > 1 ? 's' : ''}. ✓`; }
  };
  $('#noCopy', v).onchange = async (e) => {
    db.prefs.noCopy = e.target.checked; save();
    toast(e.target.checked ? 'Linked lists are no longer stored on this phone' : 'A copy will be kept for offline use');
    if (!e.target.checked) await syncAll(true);
  };
  [['#mpP', 'Primary'], ['#mpM', 'Middle']].forEach(([sel, k]) => ($(sel, v).onchange = (e) => { db.prefs.mediaParent ||= {}; db.prefs.mediaParent[k] = e.target.value.trim(); save(); toast('Saved'); }));
  $$('#aiApp button', v).forEach((b) => (b.onclick = () => { db.prefs.aiApp = b.dataset.v; save(); route(); }));
  if ($('#aiKey', v)) $('#aiKey', v).onchange = (e) => { db.prefs.aiKey = e.target.value.trim(); save(); toast(db.prefs.aiKey ? 'Key saved on this device' : 'Key removed'); };
  if ($('#aiModel', v)) $('#aiModel', v).onchange = (e) => { db.prefs.aiModel = e.target.value.trim() || 'gpt-4o-mini'; save(); };
  $('#hoSave', v).onclick = () => { db.prefs.handoverAt = Date.now(); save(); shareFiles([new File([JSON.stringify(handoverData())], `TBZ PR handover ${today()}.json`, { type: 'application/json' })]); };
  $('#hoLoad', v).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const o = JSON.parse(await f.text()); if (o.app !== 'tbz-portal' || !o.db?.events) throw new Error('This is not a portal handover file');
      if (!confirm(`Replace everything on this device with the file saved ${new Date(o.at).toLocaleString('en-GB')}?`)) return;
      const keep = Object.fromEntries((db.shoots || []).map((x) => [x.id, x.ro || {}]));
      const n = o.db; n.prefs = { ...n.prefs, loadedAt: Date.now(), aiKey: db.prefs.aiKey || '' }; n.batches = db.batches || [];
      for (const sh of n.shoots || []) for (const [pid, r] of Object.entries(sh.ro || {})) if (keep[sh.id]?.[pid]?.email) r.email = keep[sh.id][pid].email;
      for (const k of Object.keys(db)) delete db[k]; Object.assign(db, n); save(); toast('Loaded ✓'); setTimeout(() => { location.hash = '#/'; location.reload(); }, 600);
    } catch (err) { toast('Could not load: ' + err.message, 5000); }
  };
  $('#reset', v).onclick = () => { if (confirm('Delete all events, looks and settings on this phone?')) { localStorage.removeItem(LS); location.hash = '#/'; location.reload(); } };
}

// ================= external engagement + tasks & notes =================
// Engagements: opportunities from outside entities. Tasks: one registry for everything to do,
// prioritised by a method you pick (Eisenhower matrix, 1-3-5, due date).
const STATUSES = [['new', 'Logged'], ['routed', 'Sent to leadership'], ['focal', 'Focal assigned'], ['active', 'In progress'], ['done', 'Done'], ['declined', 'Declined']];
const statusName = (k) => (STATUSES.find((x) => x[0] === k) || STATUSES[0])[1];
const SOURCES = [['verbal', 'In person'], ['call', 'Phone call'], ['whatsapp', 'WhatsApp'], ['email', 'Email'], ['meeting', 'Meeting'], ['note', 'My own note']];
const today = () => new Date().toISOString().slice(0, 10);
const newEngagement = (o = {}) => ({ id: uid('g'), title: '', org: '', status: 'new', due: '', description: '', links: '', route: '', external: [], focals: [], log: [], created: Date.now(), ...o });
const newContact = (o = {}) => ({ id: uid('k'), name: '', role: '', area: '', email: '', phone: '', ...o });
const newTask = (o = {}) => ({ id: uid('t'), title: '', notes: '', engagementId: '', requestedBy: '', source: 'note', urgent: false, important: true, due: '', size: 'medium', status: 'todo', forOthers: false, draftSubject: '', draftBody: '', emailTo: '', created: Date.now(), ...o });
db.engagements ||= []; db.tasks ||= []; db.inbox ||= [];
db.prefs.method ||= 'eisenhower';
const engById = (id) => db.engagements.find((g) => g.id === id);

// Clickable contact links.
const digits = (p) => String(p || '').replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{8})$/, '974$1');
const telHref = (p) => 'tel:+' + digits(p);
const waHref = (p, text = '') => `https://wa.me/${digits(p)}${text ? '?text=' + encodeURIComponent(text) : ''}`;
// Gmail: on the iPhone, open the Gmail app (it has no link to one email, so the subject is copied first: paste it
// in the app's search). On a computer, open the email itself in Gmail on the web.
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const gmailBtn = (link, subject, label = 'Open in Gmail', cls = 'btn') => (link ? `<a class="${cls}" data-gm="${esc(link)}" data-gs="${esc(subject || '')}" href="${esc(link)}" target="_blank">${IS_IOS ? '📱 ' : ''}${label}${IS_IOS ? '' : ' ↗'}</a>` : '');
function wireGmail(root) {
  $$('[data-gm]', root).forEach((a) => a.addEventListener('click', async (e) => {
    if (!IS_IOS) return; // a computer follows the web link
    e.preventDefault();
    const subj = a.dataset.gs.replace(/^(re|fw|fwd)\s*:\s*/gi, '').trim();
    if (subj) await copyText(subj);
    location.href = 'googlegmail://';
    setTimeout(() => { if (document.visibilityState === 'visible') location.href = a.dataset.gm; }, 1500); // no Gmail app: the web
    if (subj) toast('Subject copied. In Gmail, tap Search and paste.', 5000);
  }));
}
const mailHref = (to, subject = '', body = '') => `mailto:${encodeURIComponent(to || '').replace(/%2C/g, ',').replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
function contactLinks(c) {
  return [
    c.phone ? `<a class="btn" href="${telHref(c.phone)}">Call</a><a class="btn" href="${waHref(c.phone)}" target="_blank">WhatsApp</a>` : '',
    c.email ? `<a class="btn" href="${mailHref(c.email)}">Email</a>` : '',
  ].join('');
}
const linkify = (text) => esc(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank">$1</a>');

function isOverdue(t) { return t.status !== 'done' && t.due && t.due < today(); }
function quadrant(t) { return t.urgent && t.important ? 'do' : t.important ? 'plan' : t.urgent ? 'quick' : 'later'; }
const QUADS = [['do', 'Do now', 'Urgent and important'], ['plan', 'Schedule', 'Important, not urgent'], ['quick', 'Quick or hand over', 'Urgent, less important'], ['later', 'Later or drop', 'Neither']];
// Urgency rises automatically as the due date gets close.
function effectiveUrgent(t) { if (t.urgent) return true; if (!t.due) return false; return (new Date(t.due) - new Date(today())) / 86400000 <= 2; }

function taskRow(t) {
  const g = engById(t.engagementId);
  const bits = [t.due && (isOverdue(t) ? `<span style="color:var(--red)">overdue ${esc(t.due)}</span>` : esc(t.due)), g && esc(g.title), t.forOthers && t.requestedBy && 'for ' + esc(t.requestedBy)].filter(Boolean).join(' · ');
  return `<div class="item ${t.status === 'done' ? 'done' : ''}"><input type="checkbox" data-done="${t.id}" ${t.status === 'done' ? 'checked' : ''} style="width:24px;height:24px;accent-color:var(--green);flex:0 0 auto">
    <a href="#/task/${t.id}" class="main" style="color:inherit;text-decoration:none"><div class="t">${esc(t.title || 'Untitled task')}</div>${bits ? `<div class="s">${bits}</div>` : ''}</a>
    ${t.forOthers ? '<span class="badge speaker">support</span>' : ''}</div>`;
}
function bindTaskRows(root) {
  $$('[data-done]', root).forEach((c) => (c.onchange = () => { const t = db.tasks.find((x) => x.id === c.dataset.done); t.status = c.checked ? 'done' : 'todo'; t.doneAt = c.checked ? Date.now() : 0; save(); route(); }));
}

// ---------- AI prompts (copy to ChatGPT, paste back) ----------
function sortPrompt(text) {
  const engs = db.engagements.filter((g) => g.status !== 'done').map((g) => `- ${g.title}${g.org ? ' (' + g.org + ')' : ''}`).join('\n');
  return `I am the communications/PR focal of a school. Turn my notes below into a clear task list. Today is ${today()}.
${engs ? 'My open engagements:\n' + engs + '\n' : ''}
Notes (spoken, may be messy):
"""
${text}
"""

Rules: one task per action I must take. If someone asked me to do something for them, set "forOthers": true and "requestedBy" to their name. Mark "urgent" if it has a near deadline, "important" if it matters for the school or the engagement. size: "big" (half a day+), "medium" (an hour), "small" (minutes). If a task needs an email or message, write a short, polite, professional draft in the language the person would expect (English or Arabic).
Reply with ONLY one JSON code block:
{"tasks":[{"title":"","notes":"","engagement":"exact title from my list or empty","requestedBy":"","forOthers":false,"source":"verbal|call|whatsapp|email|meeting|note","urgent":false,"important":true,"due":"YYYY-MM-DD or empty","size":"medium","emailTo":"","draftSubject":"","draftBody":""}]}`;
}
function draftPrompt(t) {
  const g = engById(t.engagementId);
  return `Draft a short, warm, professional message for me (school communications focal) to send.
${g ? `Engagement: ${g.title}${g.org ? ' with ' + g.org : ''}. ${g.description || ''}\nSchool focals: ${g.focals.map((f) => `${f.name} (${f.area || f.role})`).join(', ') || 'none yet'}\n` : ''}Task: ${t.title}
${t.notes ? 'Details: ' + t.notes + '\n' : ''}${t.requestedBy ? 'Requested by / about: ' + t.requestedBy + '\n' : ''}Write in the language the recipient expects (English, or Arabic for Arabic-speaking staff and families).
Reply with ONLY one JSON code block: {"subject":"","body":""}`;
}
function updatePrompt(g) {
  return `Draft an update email from me (school communications focal) to the school focals of this engagement.
Engagement: ${g.title}${g.org ? ' with ' + g.org : ''}. Status: ${statusName(g.status)}. ${g.due ? 'Date: ' + g.due + '.' : ''}
${g.description || ''}
Focals: ${g.focals.map((f) => `${f.name} (${f.area || f.role})`).join(', ') || 'none yet'}
Recent notes:
${g.log.slice(-6).map((l) => '- ' + new Date(l.at).toLocaleDateString('en-GB') + ': ' + l.text).join('\n') || '- none'}
Open tasks:
${db.tasks.filter((t) => t.engagementId === g.id && t.status !== 'done').map((t) => '- ' + t.title + (t.due ? ' (by ' + t.due + ')' : '')).join('\n') || '- none'}
Clear, friendly, with next steps and who does what. Reply with ONLY one JSON code block: {"subject":"","body":""}`;
}
function routePrompt(g) {
  return `Draft a short email from me (school communications focal) to the ${g.route === 'middle' ? 'Middle School' : g.route === 'both' ? 'Primary and Middle School' : 'Primary School'} leadership, asking them to nominate the teacher(s) or activity lead(s) for this external opportunity.
Opportunity: ${g.title}${g.org ? ' from ' + g.org : ''}. ${g.due ? 'Date/deadline: ' + g.due + '.' : ''}
${g.description || ''}
${g.links ? 'Links: ' + g.links : ''}
Reply with ONLY one JSON code block: {"subject":"","body":""}`;
}

// ---------- Tasks & notes ----------
function tasksView() {
  const open = db.tasks.filter((t) => t.status !== 'done');
  const m = db.prefs.method;
  let body = '';
  if (m === 'eisenhower') {
    body = `<div class="quads">${QUADS.map(([q, name, hint]) => {
      const ts = open.filter((t) => quadrant({ ...t, urgent: effectiveUrgent(t) }) === q).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
      return `<div class="quad q-${q}"><div class="label">${name} <span class="badge">${ts.length}</span></div><div class="hint" style="margin:0 0 6px">${hint}</div><div class="list">${ts.map(taskRow).join('') || '<div class="hint">Nothing here.</div>'}</div></div>`;
    }).join('')}</div>`;
  } else if (m === '135') {
    const pick = (size, n) => open.filter((t) => t.size === size).sort((a, b) => (effectiveUrgent(b) - effectiveUrgent(a)) || (b.important - a.important) || (a.due || '9').localeCompare(b.due || '9')).slice(0, n);
    body = [['big', 1, '1 big thing'], ['medium', 3, '3 medium'], ['small', 5, '5 small']].map(([s, n, label]) => `<h3>${label}</h3><div class="list">${pick(s, n).map(taskRow).join('') || '<div class="hint">Nothing.</div>'}</div>`).join('');
  } else {
    const ts = [...open].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    body = `<div class="list">${ts.map(taskRow).join('') || '<div class="hint">Nothing to do.</div>'}</div>`;
  }
  const support = {};
  for (const t of db.tasks.filter((x) => x.forOthers)) { const k = t.requestedBy || 'Someone'; (support[k] ||= { open: 0, done: 0 }); support[k][t.status === 'done' ? 'done' : 'open']++; }
  const doneToday = db.tasks.filter((t) => t.status === 'done' && t.doneAt && new Date(t.doneAt).toISOString().slice(0, 10) === today());
  const v = show('Tasks & notes', '#/track', `
    ${(() => { const n = planToSort().length; return `<a class="btn${n ? ' primary' : ''}" href="#/plan" style="width:100%;display:block;text-align:center">☀️ Plan today${n ? ` · ${n} to sort` : ' · all sorted'}</a>`; })()}
    ${capBoxHtml()}
    <h3>Today · ${open.length} open${doneToday.length ? ` · ${doneToday.length} done today` : ''}</h3>
    <div class="seg" id="method"><button data-v="eisenhower">Eisenhower</button><button data-v="135">1-3-5</button><button data-v="due">By date</button></div>
    <div style="margin-top:12px">${body}</div>
    ${Object.keys(support).length ? `<h3>Support given to others</h3><div class="list">${Object.entries(support).map(([who, c]) => `<div class="item"><div class="main"><div class="t">${esc(who)}</div><div class="s">${c.done} done · ${c.open} open</div></div></div>`).join('')}</div>` : ''}
    <button class="btn" id="newTask" style="width:100%;margin-top:16px">+ Type a task</button>
    ${db.tasks.some((t) => t.status === 'done') ? '<a class="btn ghost" href="#/tasks/done" style="width:100%">Done tasks</a>' : ''}`);
  $$('#method button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === m); b.onclick = () => { db.prefs.method = b.dataset.v; save(); route(); }; });
  bindTaskRows(v);
  wireCapBox(v);
  $('#newTask', v).onclick = () => { const t = newTask(); db.tasks.push(t); save(); go('#/task/' + t.id); };
}

// ---------- Plan today: one card per open task, sorted on the Eisenhower matrix (v1.28) ----------
// Swipe right = Do (today), left = Schedule (another day), up = Delegate (someone else does it), down = Skip (drop it).
// A task moved to a later day a second time asks why: on me → it becomes a Do for today; on someone else → a chase message.
const PLAN_SWIPES = { do: ['→', 'Do', 'Today'], schedule: ['←', 'Schedule', 'Not today'], delegate: ['↑', 'Delegate', 'Someone else'], skip: ['↓', 'Skip', 'Drop it'] };
const SKIP_WHY = ['Not needed any more', 'Done by someone else', 'Not my role', 'Duplicate'];
const planOpen = () => db.tasks.filter((t) => t.status !== 'done');
const planToSort = () => planOpen().filter((t) => t.planDay !== today() && !(t.due && t.due > today() && t.planDay)).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (b.pushes?.length || 0) - (a.pushes?.length || 0));
const nextWorkday = () => new Date(addWorkdays(Date.now(), 1)).toISOString().slice(0, 10);
function planPeople() {
  const out = new Map();
  for (const [k, n] of ROLES) { const p = db.prefs.roles?.[k]; if (p?.name) out.set(p.name, { name: p.name, to: p.email || p.phone || '', role: n }); }
  for (const l of db.lists || []) for (const p of l.people || []) if (p.email && out.size < 400) out.set(p.name, { name: p.name, to: p.email, role: p.position || '' });
  return [...out.values()];
}
function planPushLine(t) {
  const n = t.pushes?.length || 0; if (!n) return '';
  const last = t.pushes[n - 1];
  return `Moved ${n}× · last: ${last.on === 'me' ? 'on me' : last.on === 'other' ? 'waiting on ' + (last.who || 'someone') : 'no reason asked'}${last.why ? ' – ' + last.why : ''}`;
}
function dayPlanView() {
  const queue = planToSort(), t = queue[0], doneToday = planOpen().filter((x) => x.planDay === today() && x.plan === 'do');
  if (!t) {
    const v = show('Plan today', '#/tasks', `<div class="card"><div class="label">All sorted for ${esc(fmtDay(Date.now()))}</div>
      <div class="hint">${doneToday.length} to do today. Delegated and scheduled items come back on their date.</div></div>
      <h3>Today</h3><div class="list">${doneToday.map(taskRow).join('') || '<div class="hint">Nothing marked Do.</div>'}</div>
      <button class="btn" id="again" style="width:100%;margin-top:12px">Sort again from the start</button>`);
    bindTaskRows(v);
    $('#again', v).onclick = () => { planOpen().forEach((x) => { if (x.planDay === today()) x.planDay = ''; }); save(); route(); };
    return;
  }
  const pl = planPushLine(t);
  const v = show('Plan today', '#/tasks', `
    <div class="hint">${queue.length} to sort · swipe or tap. → Do · ← Schedule · ↑ Delegate · ↓ Skip</div>
    <div class="card" id="pcard" style="touch-action:none;user-select:none;min-height:180px;transition:transform .2s">
      <div class="label">${t.due ? (t.due < today() ? `<span style="color:var(--red)">Was due ${esc(t.due)}</span>` : 'Due ' + esc(t.due)) : 'No date'}${t.delegatedTo ? ' · with ' + esc(t.delegatedTo) : ''}</div>
      <div style="font-size:19px;font-weight:600;margin:6px 0">${esc(t.title || 'Untitled')}</div>
      ${t.notes ? `<div class="hint" style="margin:0">${esc(t.notes.slice(0, 280))}</div>` : ''}
      ${pl ? `<div class="hint" style="color:var(--orange);margin-top:8px"><b>${esc(pl)}</b></div>` : ''}
    </div>
    <div class="quads" id="pbtns" style="margin-top:10px">${Object.entries(PLAN_SWIPES).map(([k, [ar, n, s]]) => `<button class="btn${k === 'do' ? ' primary' : ''}" data-pa="${k}">${ar} ${n}<br><small>${s}</small></button>`).join('')}</div>
    <div id="pask"></div>
    <a class="btn ghost" href="#/task/${t.id}" style="width:100%;margin-top:8px">Open the task</a>`);
  const ask = $('#pask', v);
  const act = (k) => {
    if (k === 'do') { Object.assign(t, { urgent: true, important: true, plan: 'do', planDay: today() }); if (!t.due || t.due < today()) t.due = today(); save(); return route(); }
    if (k === 'skip') {
      ask.innerHTML = `<div class="card"><div class="label">Why drop it?</div>${SKIP_WHY.map((w, i) => `<button class="btn" data-sk="${i}" style="width:100%;margin-top:6px">${esc(w)}</button>`).join('')}</div>`;
      return $$('[data-sk]', ask).forEach((b) => (b.onclick = () => { Object.assign(t, { status: 'done', doneAt: Date.now(), skipped: SKIP_WHY[+b.dataset.sk], plan: 'skip', planDay: today() }); save(); route(); }));
    }
    if (k === 'delegate') {
      const ppl = planPeople();
      ask.innerHTML = `<div class="card"><div class="label">Who does it?</div>
        <input type="text" id="dWho" list="dPpl" placeholder="Name"><datalist id="dPpl">${ppl.map((p) => `<option value="${esc(p.name)}">${esc(p.role)}</option>`).join('')}</datalist>
        <input type="text" id="dTo" placeholder="Their email or phone" style="margin-top:6px">
        <div class="label" style="margin-top:8px">Check back on</div><input type="date" id="dWhen" value="${nextWorkday()}">
        <button class="btn primary" id="dGo" style="width:100%;margin-top:8px">Hand it over</button></div>`;
      $('#dWho', ask).onchange = (e) => { const p = ppl.find((x) => x.name === e.target.value); if (p) $('#dTo', ask).value = p.to; };
      return ($('#dGo', ask).onclick = () => {
        const who = $('#dWho', ask).value.trim(), to = $('#dTo', ask).value.trim(); if (!who) return toast('Who does it?');
        const body = `Dear ${who.split(' ')[0]},\n\nCould you please take care of the following: ${t.title}.${t.notes ? '\n\n' + t.notes : ''}${t.due ? `\n\nIt is needed by ${t.due}.` : ''}\n\nThank you,\n${db.prefs.myName || ''}`;
        Object.assign(t, { delegatedTo: who, emailTo: to, urgent: true, important: false, due: $('#dWhen', ask).value || nextWorkday(), plan: 'delegate', planDay: today(), draftSubject: 'Request: ' + t.title, draftBody: body });
        (t.log ||= []).push({ at: Date.now(), text: 'Delegated to ' + who }); save();
        if (to) location.href = to.includes('@') ? mailHref(to, t.draftSubject, body) : waHref(to, body);
        setTimeout(route, 300);
      });
    }
    // schedule
    const pushed = t.due && t.due <= today(), n = (t.pushes?.length || 0) + (pushed ? 1 : 0);
    ask.innerHTML = `<div class="card"><div class="label">Which day?</div><input type="date" id="sWhen" value="${nextWorkday()}">
      ${pushed && n >= 2 ? `<div class="label" style="margin-top:10px">This is move ${n}. What is holding it?</div>
        <div class="seg" id="sOn"><button data-v="me">On me</button><button data-v="other">On someone else</button></div>
        <input type="text" id="sWho" list="sPpl" placeholder="Who (if someone else)" style="margin-top:6px" hidden><datalist id="sPpl">${planPeople().map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>
        <input type="text" id="sWhy" placeholder="Why (one line)" style="margin-top:6px">` : ''}
      <button class="btn primary" id="sGo" style="width:100%;margin-top:8px">Schedule</button></div>`;
    let on = '';
    $$('#sOn button', ask).forEach((b) => (b.onclick = () => { on = b.dataset.v; $$('#sOn button', ask).forEach((x) => x.classList.toggle('on', x === b)); $('#sWho', ask).hidden = on !== 'other'; $('#sGo', ask).textContent = on === 'me' ? 'Then do it today' : on === 'other' ? 'Schedule and chase them' : 'Schedule'; }));
    $('#sGo', ask).onclick = () => {
      const when = $('#sWhen', ask).value || nextWorkday(), why = $('#sWhy', ask)?.value.trim() || '', who = $('#sWho', ask)?.value.trim() || '';
      if (pushed && n >= 2 && !on) return toast('On you or on someone else?');
      if (on === 'other' && !who) return toast('Who is it waiting on?');
      if (pushed) (t.pushes ||= []).push({ at: Date.now(), from: t.due, to: on === 'me' ? today() : when, on: on || '', who, why });
      if (on === 'me') { Object.assign(t, { urgent: true, important: true, plan: 'do', planDay: today(), due: today() }); save(); toast('It is on you: it is in today’s Do list'); return route(); }
      Object.assign(t, { urgent: false, important: true, due: when, plan: 'schedule', planDay: today() });
      if (on === 'other') {
        const p = planPeople().find((x) => x.name === who), to = p?.to || '';
        const body = `Dear ${who.split(' ')[0]},\n\nI am following up on: ${t.title}. Could you let me know where it stands and when I can expect it?${why ? '\n\n' + why : ''}\n\nThank you,\n${db.prefs.myName || ''}`;
        Object.assign(t, { waitingOn: who, emailTo: to || t.emailTo, draftSubject: 'Follow-up: ' + t.title, draftBody: body });
        (t.log ||= []).push({ at: Date.now(), text: `Chased ${who}` }); save();
        location.href = (to || '').includes('@') || !to ? mailHref(to, 'Follow-up: ' + t.title, body) : waHref(to, body);
        return setTimeout(route, 300);
      }
      save(); route();
    };
  };
  $$('[data-pa]', v).forEach((b) => (b.onclick = () => act(b.dataset.pa)));
  // swipe
  const c = $('#pcard', v); let x0 = 0, y0 = 0, on = false;
  c.addEventListener('pointerdown', (e) => { on = true; x0 = e.clientX; y0 = e.clientY; c.setPointerCapture(e.pointerId); c.style.transition = 'none'; });
  c.addEventListener('pointermove', (e) => { if (on) c.style.transform = `translate(${e.clientX - x0}px,${e.clientY - y0}px) rotate(${(e.clientX - x0) / 25}deg)`; });
  c.addEventListener('pointerup', (e) => {
    if (!on) return; on = false; c.style.transition = ''; c.style.transform = '';
    const dx = e.clientX - x0, dy = e.clientY - y0, ax = Math.abs(dx), ay = Math.abs(dy);
    if (Math.max(ax, ay) < 70) return;
    act(ax > ay ? (dx > 0 ? 'do' : 'schedule') : dy < 0 ? 'delegate' : 'skip');
  });
}

function doneTasksView() {
  const done = db.tasks.filter((t) => t.status === 'done').sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const v = show('Done tasks', '#/tasks', `<div class="list">${done.map(taskRow).join('')}</div>`);
  bindTaskRows(v);
}

function taskView(id) {
  const t = db.tasks.find((x) => x.id === id); if (!t) return location.replace('#/tasks');
  const g = engById(t.engagementId);
  const back = g ? `#/engage/${g.id}` : '#/tasks';
  const people = g ? [...g.external, ...g.focals] : [];
  const v = show('Task', back, `
    <div class="field"><textarea class="prose" data-k="title" rows="2" placeholder="What needs doing"></textarea>
      <textarea data-k="notes" rows="3" placeholder="Details" style="margin-top:8px"></textarea></div>
    <div class="field">
      <label class="check"><input type="checkbox" data-k="important"> Important</label>
      <label class="check"><input type="checkbox" data-k="urgent"> Urgent</label>
      <div class="hint" style="margin:0 0 8px">→ ${QUADS.find((q) => q[0] === quadrant({ ...t, urgent: effectiveUrgent(t) }))[1]}${!t.urgent && effectiveUrgent(t) ? ' (due within 2 days)' : ''}</div>
      <div class="label">Due</div><input type="date" data-k="due">
      <div class="label" style="margin-top:10px">Size</div>
      <div class="seg" id="size"><button data-v="small">Minutes</button><button data-v="medium">About an hour</button><button data-v="big">Half a day +</button></div>
    </div>
    <div class="field">
      <div class="label">Engagement</div>
      <select data-k="engagementId"><option value="">None</option>${db.engagements.map((x) => `<option value="${x.id}">${esc(x.title || 'Untitled')}</option>`).join('')}</select>
      <label class="check"><input type="checkbox" data-k="forOthers"> Support I'm giving someone else (counts as their request)</label>
      <input type="text" data-k="requestedBy" placeholder="Requested by" list="ppl">
      <datalist id="ppl">${people.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>
      <div class="label" style="margin-top:10px">Came from</div>
      <select data-k="source">${SOURCES.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>
    </div>
    <h3>Message</h3>
    <div class="field">
      <input type="text" data-k="emailTo" placeholder="To (email or phone)" list="to">
      <datalist id="to">${people.flatMap((p) => [p.email, p.phone]).filter(Boolean).map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <input type="text" data-k="draftSubject" placeholder="Subject" style="margin-top:8px">
      <textarea class="prose" data-k="draftBody" rows="6" placeholder="Message" style="margin-top:8px"></textarea>
      <div class="row"><button class="btn" id="aiDraft">Draft with ${aiName()}</button><a class="btn primary" id="send">Open in Mail</a></div>
      <textarea id="aiAns" rows="3" placeholder="Paste the draft answer here" hidden></textarea>
      <button class="btn" id="aiUse" hidden style="width:100%">Use this draft</button>
    </div>
    ${t.pushes?.length ? `<h3>Moved ${t.pushes.length}×</h3><div class="list">${t.pushes.map((x) => `<div class="item"><div class="main"><div class="t">${esc(x.from || '')} → ${esc(x.to || '')}</div><div class="s">${x.on === 'me' ? 'On me' : x.on === 'other' ? 'Waiting on ' + esc(x.who) : 'First move'}${x.why ? ' · ' + esc(x.why) : ''}</div></div></div>`).join('')}</div>` : ''}
    ${t.skipped ? `<div class="hint">Dropped: ${esc(t.skipped)}</div>` : ''}
    <label class="check" style="margin:16px"><input type="checkbox" id="done" ${t.status === 'done' ? 'checked' : ''}> Done</label>
    <button class="btn danger" id="del" style="width:100%">Delete task</button>`);
  const upd = () => {
    const to = t.emailTo.trim(); const isPhone = to && !to.includes('@');
    const a = $('#send', v);
    a.textContent = isPhone ? 'Open in WhatsApp' : 'Open in Mail';
    a.href = isPhone ? waHref(to, (t.draftSubject ? t.draftSubject + '\n\n' : '') + t.draftBody) : mailHref(to, t.draftSubject, t.draftBody);
    a.target = isPhone ? '_blank' : '';
  };
  bind(v, t, (k) => { if (k === 'urgent' || k === 'important' || k === 'due') route(); upd(); });
  upd();
  $$('#size button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === t.size); b.onclick = () => { t.size = b.dataset.v; save(); route(); }; });
  $('#aiDraft', v).onclick = () => { openAI(draftPrompt(t), 'chatgpt'); $('#aiAns', v).hidden = $('#aiUse', v).hidden = false; };
  $('#aiUse', v).onclick = () => { try { const o = parseAnswer($('#aiAns', v).value); t.draftSubject = o.subject || t.draftSubject; t.draftBody = o.body || t.draftBody; save(); route(); } catch (e) { toast('Could not read that: ' + e.message); } };
  $('#done', v).onchange = (e) => { t.status = e.target.checked ? 'done' : 'todo'; t.doneAt = e.target.checked ? Date.now() : 0; save(); };
  $('#del', v).onclick = () => { if (confirm('Delete this task?')) { db.tasks = db.tasks.filter((x) => x.id !== t.id); save(); go(back); } };
}

// ---------- External engagement ----------
function engageListView() {
  const order = ['new', 'routed', 'focal', 'active', 'done', 'declined'];
  const gs = [...db.engagements].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || (a.due || '9').localeCompare(b.due || '9'));
  const v = show('Opportunities', '#/relations', `
    <button class="btn primary big" id="new">+ Log an opportunity</button>
    ${order.map((s) => { const xs = gs.filter((g) => g.status === s); return xs.length ? `<h3>${statusName(s)}</h3><div class="list">${xs.map((g) => {
      const open = db.tasks.filter((t) => t.engagementId === g.id && t.status !== 'done').length;
      return `<a class="item" href="#/engage/${g.id}"><div class="main"><div class="t">${esc(g.title || 'Untitled')}</div><div class="s">${esc([g.org, g.due, g.focals.length && g.focals.length + ' focal' + (g.focals.length > 1 ? 's' : ''), open && open + ' open task' + (open > 1 ? 's' : '')].filter(Boolean).join(' · '))}</div></div><span class="chev">›</span></a>`;
    }).join('')}</div>` : ''; }).join('') || '<div class="hint">Nothing logged yet.</div>'}`);
  $('#new', v).onclick = () => { const g = newEngagement(); db.engagements.push(g); save(); go('#/engage/' + g.id); };
}

function engageView(id) {
  const g = engById(id); if (!g) return location.replace('#/engage');
  const tasks = db.tasks.filter((t) => t.engagementId === g.id);
  const support = tasks.filter((t) => t.forOthers);
  const lead = g.route === 'middle' ? db.prefs.middleLead : g.route === 'both' ? [db.prefs.primaryLead, db.prefs.middleLead].filter(Boolean).join(',') : db.prefs.primaryLead;
  const contactCard = (c, kind) => `<div class="card" data-c="${c.id}" data-kind="${kind}">
      <div class="pair"><input type="text" data-k="name" placeholder="Name"><input type="text" data-k="${kind === 'focals' ? 'area' : 'role'}" placeholder="${kind === 'focals' ? 'Responsible for (e.g. Ardha, choir)' : 'Position'}">
      <input type="text" data-k="email" placeholder="Email" inputmode="email"><input type="text" data-k="phone" placeholder="Mobile / WhatsApp" inputmode="tel"></div>
      <div class="row" style="margin-bottom:0">${contactLinks(c)}<button class="btn ghost" data-rm style="flex:0 0 auto">Remove</button></div></div>`;
  const v = show(g.title || 'Engagement', '#/engage', `
    <div class="field">
      <input type="text" data-k="title" placeholder="Opportunity, e.g. National Day operetta">
      <input type="text" data-k="org" placeholder="External entity" style="margin-top:8px">
      <textarea class="prose" data-k="description" rows="3" placeholder="What is it, what do they need" style="margin-top:8px"></textarea>
      <div class="label" style="margin-top:10px">Date or deadline</div><input type="date" data-k="due">
      <textarea data-k="links" rows="2" placeholder="Links (one per line)" style="margin-top:8px"></textarea>
      ${g.links ? `<div class="hint" style="margin:6px 0 0;white-space:pre-line">${linkify(g.links)}</div>` : ''}
    </div>
    <div class="label" style="margin:12px 0 6px">Status</div>
    <select id="status">${STATUSES.map(([k, n]) => `<option value="${k}" ${k === g.status ? 'selected' : ''}>${n}</option>`).join('')}</select>

    <h3>External focal</h3>
    <div id="ext">${g.external.map((c) => contactCard(c, 'external')).join('')}</div>
    <button class="btn" id="addExt" style="width:100%">+ External contact</button>

    <h3>1 · Send to leadership</h3>
    <div class="field">
      <div class="seg" id="route"><button data-v="primary">Primary</button><button data-v="middle">Middle</button><button data-v="both">Both</button></div>
      ${lead ? '' : '<div class="hint" style="margin:8px 0 0">Add the leadership emails in Settings to fill the “To”.</div>'}
      <div class="row" style="margin-bottom:0"><button class="btn" id="routeAI">Draft with ${aiName()}</button><a class="btn primary" id="routeSend" href="${mailHref(lead || '', 'Nomination needed: ' + (g.title || ''), '')}">Email leadership</a></div>
      <textarea id="routeAns" rows="3" placeholder="Paste the draft here" hidden></textarea>
    </div>

    <h3>2 · School focals</h3>
    <div id="foc">${g.focals.map((c) => contactCard(c, 'focals')).join('')}</div>
    <div class="row"><button class="btn primary" id="focList">+ From people lists</button><button class="btn" id="addFoc">+ Type one</button></div>
    <div id="picker"></div>
    ${g.focals.length ? `<div class="row"><a class="btn" id="mailFocals" href="${mailHref(g.focals.map((f) => f.email).filter(Boolean).join(','), 'Update: ' + (g.title || ''), '')}">Email all focals</a><button class="btn" id="updAI">Draft update with ${aiName()}</button></div>
      <textarea id="updAns" rows="3" placeholder="Paste the draft here" hidden></textarea>` : ''}

    <h3>Tasks${support.length ? ` · support given: ${support.filter((t) => t.status === 'done').length} done, ${support.filter((t) => t.status !== 'done').length} open` : ''}</h3>
    <div class="list">${tasks.map(taskRow).join('') || '<div class="hint">No tasks yet.</div>'}</div>
    <div class="row"><button class="btn" id="addTask">+ My task</button><button class="btn" id="addSupport">+ Support for a focal</button></div>

    <h3>Communication log</h3>
    <div class="field"><textarea id="logText" rows="2" placeholder="What was said, by whom (🎤 works here)"></textarea>
      <div class="row" style="margin-bottom:0"><select id="logSrc" style="flex:1">${SOURCES.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select><button class="btn primary" id="logAdd" style="flex:0 0 auto">Add</button></div></div>
    <div class="list">${[...g.log].reverse().map((l) => `<div class="item"><div class="main"><div class="s">${new Date(l.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${esc((SOURCES.find((s) => s[0] === l.source) || ['', ''])[1])}</div><div class="t" style="font-size:15px;white-space:pre-line">${linkify(l.text)}</div></div></div>`).join('')}</div>
    <button class="btn danger" id="del" style="width:100%;margin-top:20px">Delete engagement</button>`);
  bind($('.field', v), g, (k) => { if (k === 'title') $('#barTitle').textContent = g.title || 'Engagement'; });
  $('#status', v).onchange = (e) => { g.status = e.target.value; save(); };
  $$('#route button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === g.route); b.onclick = () => { g.route = b.dataset.v; save(); route(); }; });
  bindTaskRows(v);
  for (const kind of ['external', 'focals']) {
    $$(`[data-kind=${kind}]`, v).forEach((c) => {
      const ct = g[kind].find((x) => x.id === c.dataset.c);
      bind(c, ct);
      $('[data-rm]', c).onclick = () => { if (confirm('Remove?')) { g[kind] = g[kind].filter((x) => x !== ct); save(); route(); } };
    });
  }
  $('#addExt', v).onclick = () => { g.external.push(newContact()); save(); route(); };
  $('#addFoc', v).onclick = () => { g.focals.push(newContact()); if (g.status === 'new' || g.status === 'routed') g.status = 'focal'; save(); route(); };
  $('#focList', v).onclick = () => personPicker($('#picker', v), (p) => {
    g.focals.push(newContact({ name: p.nameEN || p.nameAR, role: p.roleEN, email: p.email || '', phone: p.phone || '', listId: p.id }));
    if (g.status === 'new' || g.status === 'routed') g.status = 'focal';
    save(); toast('Added ' + (p.nameEN || p.nameAR)); route();
  });
  // Pasting the draft fills the mail link; tapping the link opens Mail with it.
  const draftInto = (btn, ans, link, prompt, linkFor) => {
    $(btn, v).onclick = () => { openAI(prompt(), 'chatgpt'); $(ans, v).hidden = false; };
    $(ans, v).oninput = () => { try { const o = parseAnswer($(ans, v).value); $(link, v).href = linkFor(o); $(link, v).textContent += ' ✓'; toast('Draft ready. Tap ' + $(link, v).textContent.replace(' ✓', '')); } catch { /* wait for the full paste */ } };
  };
  draftInto('#routeAI', '#routeAns', '#routeSend', () => routePrompt(g), (o) => mailHref(lead || '', o.subject, o.body));
  if ($('#updAI', v)) draftInto('#updAI', '#updAns', '#mailFocals', () => updatePrompt(g), (o) => mailHref(g.focals.map((f) => f.email).filter(Boolean).join(','), o.subject, o.body));
  $('#routeSend', v).addEventListener('click', () => { if (g.status === 'new') { g.status = 'routed'; save(); } });
  $('#addTask', v).onclick = () => { const t = newTask({ engagementId: g.id }); db.tasks.push(t); save(); go('#/task/' + t.id); };
  $('#addSupport', v).onclick = () => { const t = newTask({ engagementId: g.id, forOthers: true, requestedBy: g.focals[0]?.name || '' }); db.tasks.push(t); save(); go('#/task/' + t.id); };
  $('#logAdd', v).onclick = () => { const text = $('#logText', v).value.trim(); if (!text) return; g.log.push({ at: Date.now(), text, source: $('#logSrc', v).value }); save(); route(); };
  $('#del', v).onclick = () => { if (confirm('Delete this engagement? Its tasks stay in Tasks.')) { db.engagements = db.engagements.filter((x) => x.id !== g.id); db.tasks.forEach((t) => { if (t.engagementId === g.id) t.engagementId = ''; }); save(); go('#/engage'); } };
}

// ================= people lists (staff, students) =================
// Imported from a file or pasted from a spreadsheet; kept on the phone so it works offline.
function listsAge() {
  if (!db.lists.length) return 'none yet';
  const oldest = Math.min(...db.lists.map((l) => l.updated || 0));
  const days = Math.floor((Date.now() - oldest) / 86400000);
  return days <= 0 ? 'updated today' : `oldest update ${days} day${days === 1 ? '' : 's'} ago`;
}
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtWhen = (ms) => (ms ? new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
const STALE_DAYS = 30;

// Column names we recognise (English or Arabic headers, any case).
const COLS = {
  nameEN: ['name', 'name en', 'english name', 'full name', 'name (english)', 'staff name', 'student name'],
  nameAR: ['name ar', 'arabic name', 'name (arabic)', 'الاسم', 'الاسم بالعربية', 'اسم'],
  roleEN: ['position', 'title', 'role', 'job title', 'position en', 'designation'],
  roleAR: ['position ar', 'arabic position', 'title ar', 'المنصب', 'الوظيفة', 'المسمى الوظيفي'],
  grade: ['grade', 'class', 'year', 'الصف'],
  section: ['section', 'homeroom', 'group', 'الشعبة'],
  dept: ['department', 'dept', 'school', 'phase', 'القسم'],
  email: ['email', 'e-mail', 'email address', 'البريد', 'البريد الإلكتروني'],
  phone: ['phone', 'mobile', 'whatsapp', 'mobile number', 'phone number', 'الجوال', 'الهاتف'],
  consent: ['consent', 'media consent', 'photo consent', 'الموافقة'],
  ext: ['external media', 'external media interest'],
};
function parseRows(rows) {
  rows = rows.filter((r) => r.some((c) => String(c ?? '').trim()));
  if (rows.length < 2) throw new Error('Need a header row and at least one person');
  const head = rows[0].map((h) => String(h ?? '').trim().toLowerCase());
  const idx = {};
  for (const [k, names] of Object.entries(COLS)) idx[k] = head.findIndex((h) => names.includes(h));
  // Fallback: an Arabic-looking unnamed column is the Arabic name.
  if (idx.nameEN < 0 && idx.nameAR < 0) throw new Error('No “Name” column found. Headers seen: ' + rows[0].join(', '));
  const get = (r, k) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');
  const all = rows.slice(1).map((r) => ({
    id: uid('m'), nameEN: get(r, 'nameEN'), nameAR: get(r, 'nameAR'), roleEN: get(r, 'roleEN'), roleAR: get(r, 'roleAR'),
    grade: get(r, 'grade'), section: get(r, 'section'), dept: get(r, 'dept'), email: get(r, 'email'), phone: get(r, 'phone'),
    ...(idx.consent >= 0 ? { consent: normConsent(get(r, 'consent')) } : {}),
    ...(idx.ext >= 0 ? { ext: /^(yes|y|نعم)/i.test(get(r, 'ext')) } : {}),
  }));
  const people = all.filter((p) => p.nameEN || p.nameAR);
  people.skipped = all.length - people.length; // rows with other data but no name
  return people;
}
function parseDelimited(text) {
  const delim = text.includes('\t') ? '\t' : text.split('\n')[0].includes(';') && !text.split('\n')[0].includes(',') ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell); rows.push(row);
  return parseRows(rows);
}
let xlsxLoading = null;
function loadXLSX() {
  xlsxLoading ||= new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'vendor/xlsx.mini.min.js'; sc.onload = () => res(window.XLSX); sc.onerror = () => rej(new Error('Excel reader not available offline yet')); document.head.appendChild(sc); });
  return xlsxLoading;
}
async function parseFile(file) {
  if (/\.(xlsx|xls|xlsm|numbers)$/i.test(file.name)) {
    if (/\.numbers$/i.test(file.name)) throw new Error('Numbers files can’t be read. In Numbers: Share › Export › Excel or CSV');
    const X = await loadXLSX();
    const wb = X.read(await file.arrayBuffer(), { type: 'array' });
    return parseRows(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false }));
  }
  return parseDelimited(await file.text());
}
function importInto(list, people, sourceName) {
  // Keep ids of people already known (by English or Arabic name), so events that use them stay linked.
  const key = (p) => (p.nameEN || p.nameAR).trim().toLowerCase();
  const old = new Map(list.people.map((p) => [key(p), p.id]));
  const now = new Set(people.map(key));
  const removed = list.people.filter((p) => !now.has(key(p))).map((p) => p.nameEN || p.nameAR);
  const added = people.filter((p) => !old.has(key(p))).length;
  if (list.people.length) list.change = { at: Date.now(), added, removed: removed.length, removedNames: removed.slice(0, 12) };
  list.people = people.map((p) => ({ ...p, id: old.get(key(p)) || p.id }));
  list.skipped = people.skipped || 0;
  list.hasConsent = people.some((p) => p.consent);
  list.updated = Date.now(); list.source = sourceName; list.error = ''; list.pending = null;
  save();
}

// ---------- linked source: one place the lists come from, copy kept on the phone ----------
const SYNC_EVERY = 24 * 3600000;
const SYNC_TIMEOUT = 20000;
const syncing = new Set();
const isScript = (u) => /script\.google(usercontent)?\.com/.test(u || '');
function sourceHref(l) {
  const u = new URL(l.sourceUrl.trim());
  if (isScript(l.sourceUrl)) {
    if (db.prefs.sheetKey && !u.searchParams.has('key')) u.searchParams.set('key', db.prefs.sheetKey);
    if (l.sheet) u.searchParams.set('sheet', l.sheet);
  }
  u.searchParams.set('_', Date.now()); // never a stale copy from a cache on the way
  return u.href;
}
function rowsFromObjects(arr) {
  const keys = [...new Set(arr.flatMap((o) => Object.keys(o || {})))];
  return [keys, ...arr.map((o) => keys.map((k) => o?.[k] ?? ''))];
}
function parseSource(text) {
  const t = text.trim();
  if (!t) throw new Error('The source sent back nothing');
  if (/^<(!doctype|html)/i.test(t)) throw new Error('Got a web page instead of the list. The link may need sign-in: set the script’s access to “Anyone” and use the link ending in /exec');
  if (t[0] === '{' || t[0] === '[') {
    let j; try { j = JSON.parse(t); } catch { throw new Error('The download was cut off or is not valid data'); }
    if (j && j.error) throw new Error('The sheet says: ' + j.error);
    const body = Array.isArray(j) ? j : j.rows || j.people || j.values || j.data;
    if (!Array.isArray(body)) throw new Error(j && j.sheets ? 'Choose a tab. This sheet has: ' + j.sheets.join(', ') : 'No list found in the download');
    const people = parseRows(Array.isArray(body[0]) ? body : rowsFromObjects(body));
    if (j && typeof j.skipped === 'number') people.skipped = (people.skipped || 0) + j.skipped;
    return people;
  }
  return parseDelimited(text);
}
// ---------- copies in the Files app ----------
const CSV_HEAD = ['Name', 'Arabic name', 'Position', 'Arabic position', 'Grade', 'Section', 'Department', 'Email', 'Phone'];
function listCSV(l) {
  const q = (v) => (/[",\n]/.test(String(v ?? '')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? ''));
  const rows = l.people.map((p) => [p.nameEN, p.nameAR, p.roleEN, p.roleAR, p.grade, p.section, p.dept, p.email, p.phone]);
  return '\ufeff' + [CSV_HEAD, ...rows].map((r) => r.map(q).join(',')).join('\r\n'); // BOM so Excel shows Arabic
}
async function saveListsToFiles(lists) {
  const day = new Date().toISOString().slice(0, 10);
  const files = lists.map((l) => new File([listCSV(l)], `${l.name.replace(/[^\w\- ]+/g, '').trim() || 'list'} ${day}.csv`, { type: 'text/csv' }));
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  for (const f of files) { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  return true;
}
function whyFailed(err) {
  if (!navigator.onLine) return 'No internet connection';
  if (err.name === 'AbortError') return 'No reply in time (weak signal, or the source is slow)';
  if (err.name === 'TypeError') return 'Could not reach the source (no internet, or the link is wrong or blocked)';
  return err.message;
}
// Fetch, check, then replace. Never swaps a good list for an empty or much smaller one.
async function syncList(l, { force = false } = {}) {
  if (!l.sourceUrl || syncing.has(l.id)) return;
  if (!force && Date.now() - (l.synced || 0) < SYNC_EVERY) return;
  if (!force && l.error && l.lastTry && Date.now() - l.lastTry < 10 * 60000) return; // failed a moment ago
  syncing.add(l.id); l.lastTry = Date.now();
  // Google scripts can take a while the first time (they convert Excel files), so they get longer.
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), isScript(l.sourceUrl) ? SYNC_TIMEOUT * 3 : SYNC_TIMEOUT);
  try {
    const r = await fetch(sourceHref(l), { signal: ctl.signal, cache: 'no-store', redirect: 'follow' });
    if (!r.ok) throw new Error(`The source answered “${r.status} ${r.statusText || 'error'}”`);
    const people = parseSource(await r.text());
    const before = l.people.length;
    if (before >= 10 && people.length < before * 0.5) {
      l.pending = { people, skipped: people.skipped || 0, at: Date.now() };
      throw new Error(`The new download has only ${people.length} people; the list had ${before}. The old list is kept in case the sheet was half-edited`);
    }
    importInto(l, people, 'linked source');
    l.synced = Date.now();
  } catch (err) {
    l.error = whyFailed(err);
  } finally {
    clearTimeout(timer); syncing.delete(l.id); save();
  }
}
// Script for the user's own Google Sheet: hands the tabs to the app, only with the right key.
function sheetScript(key) {
  return `// TBZ PR Portal: people lists link.
// Paste into the Google Sheet: Extensions > Apps Script. Then Deploy > New deployment > Web app.
// The key below must match the one in the app. Anyone with the full link (including the key) can read the lists.
const KEY = '${key}';

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.key !== KEY) return out({ error: 'Wrong key' });
  const ss = SpreadsheetApp.getActive();
  if (!p.sheet) return out({ sheets: ss.getSheets().map(function (s) { return s.getName(); }) });
  const sh = ss.getSheetByName(p.sheet);
  if (!sh) return out({ error: 'No tab called ' + p.sheet });
  return out({ sheet: p.sheet, at: new Date().toISOString(), rows: sh.getDataRange().getDisplayValues() });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
`;
}
function sheetKey() {
  if (!db.prefs.sheetKey) {
    const a = crypto.getRandomValues(new Uint8Array(18));
    db.prefs.sheetKey = btoa(String.fromCharCode(...a)).replace(/[+/=]/g, (c) => ({ '+': 'x', '/': 'y', '=': '' })[c]);
    save();
  }
  return db.prefs.sheetKey;
}
// Keep the key inside each list's link, so the link alone is enough (e.g. after reinstalling).
function withKey(url) {
  try { const u = new URL(url.trim()); if (isScript(url) && !u.searchParams.has('key')) u.searchParams.set('key', sheetKey()); return u.href; } catch { return url.trim(); }
}
async function fetchJSON(url) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), SYNC_TIMEOUT * 3);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error(`The link answered “${r.status}”`);
    return await r.text();
  } finally { clearTimeout(timer); }
}
async function syncAll(force = false) {
  const linked = db.lists.filter((l) => l.sourceUrl);
  if (!linked.length) return;
  await Promise.all(linked.map((l) => syncList(l, { force })));
  // Refresh the screen only where it shows list status, and not while typing.
  const h = location.hash || '#/';
  if ((h === '#/' || h.startsWith('#/people')) && !document.activeElement?.matches?.('input,textarea')) route();
}
// Shown wherever lists are used, so an old copy is never used without knowing.
function offlineNote(lists = db.lists) {
  const bad = lists.filter((l) => l.sourceUrl && l.error);
  if (db.prefs.noCopy && bad.some((l) => !l.people.length)) return `<div class="verify offline"><div class="label">Lists not loaded</div><div class="hint" style="margin:4px 0 0">Linked lists aren’t kept on this phone (Settings). Connect to the internet to load them.</div><button class="btn" data-sync-all style="margin-top:8px">Try again</button></div>`;
  if (!bad.length) return '';
  return `<div class="verify offline"><div class="label">Using the offline copy</div>${bad.map((l) =>
    `<div class="hint" style="margin:4px 0 0"><b>${esc(l.name)}</b> from ${fmtWhen(l.synced || l.updated)}: ${esc(l.error)}.</div>`).join('')}
    <button class="btn" data-sync-all style="margin-top:8px">Try again</button></div>`;
}
function wireOfflineNote(root) {
  $$('[data-sync-all]', root).forEach((b) => (b.onclick = async () => {
    b.disabled = true; b.textContent = 'Checking…';
    await syncAll(true);
    toast(db.lists.some((l) => l.sourceUrl && l.error) ? 'Still failing: using the copy on this phone' : 'Lists are up to date ✓');
  }));
}

function peopleView() {
  const v = show('People lists', '#/hub/services', `
    ${offlineNote()}
    <div class="hint">Staff and student lists, kept on this phone so they work without Wi-Fi. Pick people from them when you film.</div>
    <div class="list">${db.lists.map((l) => {
      const stale = l.updated && Date.now() - l.updated > STALE_DAYS * 86400000;
      const state = l.sourceUrl
        ? (l.error ? '<span style="color:var(--red)">offline copy · update failed</span>' : `linked · checked ${fmtWhen(l.synced)}`)
        : `updated ${fmtDate(l.updated)}${stale ? ' · <span style="color:var(--orange)">over a month old</span>' : ''}${l.error ? ' · <span style="color:var(--red)">last update failed</span>' : ''}`;
      return `<a class="item" href="#/people/${l.id}"><div class="main"><div class="t">${esc(l.name)}</div>
        <div class="s">${l.people.length} people · ${state}</div></div><span class="chev">›</span></a>`;
    }).join('') || '<div class="hint">No lists yet.</div>'}</div>
    ${db.lists.some((l) => l.sourceUrl) ? '<button class="btn" id="syncNow" style="width:100%">Check for updates now</button>' : ''}
    ${db.lists.length ? `<button class="btn" id="saveAll" style="width:100%;margin-top:8px">Save a copy to Files</button>
      <div class="hint">The lists are already kept inside the app for offline use. This adds a backup in the Files app (choose “Save to Files”). To restore, open a list and use “Update from file”.</div>` : ''}

    <h3>Link to one source (recommended)</h3>
    <div class="field">
      <div class="hint" style="margin:0 0 8px">Keep all lists in one Google Sheet, one tab per list. The app downloads them, keeps a copy on this phone, and checks again once a day when you open it.</div>
      <input type="url" id="srcUrl" placeholder="Paste the web app link (ends in /exec)" value="${esc(db.prefs.sheetUrl || '')}">
      <button class="btn primary" id="connect" style="width:100%;margin-top:8px">Connect</button>
      <div id="tabs"></div>
      <details class="more" style="margin-top:10px"><summary>How to set up the Google Sheet (once)</summary><div class="in">
        <ol class="steps">
          <li>Put each list on its own tab (e.g. “Primary staff”, “Middle staff”, “Students G4”) with a header row: Name, Arabic name, Position, Arabic position; for students also Grade, Section.</li>
          <li><button class="btn" id="copyScript">Copy script</button> It has a private key made for this phone.</li>
          <li>In the Sheet: <b>Extensions › Apps Script</b>. Delete what’s there, paste, tap Save.</li>
          <li><b>Deploy › New deployment</b> › type <b>Web app</b>. Execute as: <b>Me</b>. Who has access: <b>Anyone</b>. Deploy, then allow access.</li>
          <li>Copy the <b>Web app URL</b>, paste it above, tap Connect, and tick the tabs to use.</li>
        </ol>
        <div class="hint">Only someone with the full link and key can read the lists; it isn’t listed anywhere. Keep the link private. If it ever leaks, change the key in the script and deploy again.</div>
        <div class="hint">Other sources: any link that returns CSV or JSON also works (it is added as one list).</div>
      </div></details>
    </div>

    <h3>Or add a list from a file</h3>
    <div class="field">
      <input type="text" id="lname" placeholder="List name, e.g. Primary staff">
      <div class="row"><label class="btn">Choose file<input type="file" id="lfile" accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv,text/plain" hidden></label><button class="btn" id="lpaste">Paste</button></div>
      <textarea id="ltext" rows="4" placeholder="Or copy the cells in Google Sheets / Excel (with the header row) and paste here" hidden></textarea>
      <button class="btn" id="lpasteGo" hidden style="width:100%;margin-top:8px">Add pasted list</button>
      <div class="hint" style="margin:8px 0 0">Excel or CSV files from Files, Google Drive or OneDrive. File lists don’t update by themselves.</div>
    </div>
    <div class="hint">Student names: post them only where the school's consent rules allow.${consentLists().length ? ' <a href="#/consent">Media consent by class</a>' : ''}</div>`);
  wireOfflineNote(v);
  const add = (people, src) => {
    const name = $('#lname', v).value.trim() || src.replace(/\.[a-z]+$/i, '') || 'List';
    const l = { id: uid('l'), name, people: [], updated: 0 };
    importInto(l, people, src); db.lists.push(l); save();
    toast(`${people.length} people added`); go(`#/people/${l.id}`);
  };
  $('#lfile', v).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { add(await parseFile(f), f.name); } catch (err) { toast(err.message, 6000); } };
  $('#lpaste', v).onclick = () => { $('#ltext', v).hidden = $('#lpasteGo', v).hidden = false; $('#ltext', v).focus(); };
  $('#lpasteGo', v).onclick = () => { try { add(parseDelimited($('#ltext', v).value), 'pasted'); } catch (err) { toast(err.message, 6000); } };
  if ($('#saveAll', v)) $('#saveAll', v).onclick = async () => { if (await saveListsToFiles(db.lists)) { db.prefs.filesCopy = Date.now(); save(); } };
  if ($('#syncNow', v)) $('#syncNow', v).onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Checking…'; await syncAll(true); toast(db.lists.some((l) => l.sourceUrl && l.error) ? 'Some lists failed: using the offline copy' : 'All lists up to date ✓'); route(); };
  $('#copyScript', v).onclick = async (e) => {
    const text = sheetScript(sheetKey());
    try { await navigator.clipboard.writeText(text); toast('Script copied. Paste it in Apps Script.'); }
    catch { // show it so it can be copied by hand
      const ta = document.createElement('textarea'); ta.rows = 8; ta.readOnly = true; ta.value = text;
      e.target.closest('li').append(ta); ta.select(); toast('Select all and copy the script below.');
    }
  };
  $('#connect', v).onclick = async (e) => {
    const raw = $('#srcUrl', v).value.trim();
    if (!/^https:\/\//.test(raw)) return toast('Paste the full link, starting with https://');
    const url = withKey(raw);
    e.target.disabled = true; e.target.textContent = 'Connecting…';
    let text;
    try { text = await fetchJSON(url); } catch (err) { e.target.disabled = false; e.target.textContent = 'Connect'; return toast('Could not connect: ' + whyFailed(err), 7000); }
    e.target.disabled = false; e.target.textContent = 'Connect';
    let j = null; try { j = JSON.parse(text); } catch { /* CSV */ }
    if (j?.error) return toast('The sheet says: ' + j.error + (j.error === 'Wrong key' ? '. Copy the script again and deploy it as a new version.' : ''), 8000);
    if (j?.sheets) {
      db.prefs.sheetUrl = raw; save();
      const linked = new Set(db.lists.filter((l) => l.sourceUrl === url).map((l) => l.sheet));
      $('#tabs', v).innerHTML = `<div class="card" style="margin-top:10px"><div class="label">Tabs in this sheet</div>
        ${j.sheets.map((t, i) => `<label class="check"><input type="checkbox" data-t="${i}" ${linked.has(t) ? 'disabled' : 'checked'}> ${esc(t)}${linked.has(t) ? ' (already linked)' : ''}</label>`).join('')}
        <button class="btn primary" id="addTabs" style="width:100%;margin-top:8px">Add ticked tabs</button></div>`;
      $('#addTabs', v).onclick = async (b) => {
        const tabs = $$('#tabs input:checked', v).map((c) => j.sheets[+c.dataset.t]);
        if (!tabs.length) return toast('Tick at least one tab');
        b.target.disabled = true; b.target.textContent = 'Downloading…';
        const made = tabs.map((t) => ({ id: uid('l'), name: t, people: [], updated: 0, sourceUrl: url, sheet: t }));
        db.lists.push(...made); save();
        await Promise.all(made.map((l) => syncList(l, { force: true })));
        const bad = made.filter((l) => l.error);
        toast(bad.length ? `${bad.length} tab(s) failed: ${bad[0].name}: ${bad[0].error}` : `Linked ${made.length} list(s): ${made.reduce((n, l) => n + l.people.length, 0)} people`, 7000);
        route();
      };
      return;
    }
    // Any other CSV/JSON link: one list.
    try {
      const people = parseSource(text);
      const l = { id: uid('l'), name: $('#lname', v).value.trim() || 'Linked list', people: [], updated: 0, sourceUrl: url };
      importInto(l, people, 'linked source'); l.synced = Date.now(); db.lists.push(l); save();
      toast(`Linked: ${people.length} people`); go(`#/people/${l.id}`);
    } catch (err) { toast(err.message, 7000); }
  };
}

function listView(id) {
  const l = db.lists.find((x) => x.id === id); if (!l) return location.replace('#/people');
  const v = show(l.name, '#/people', `
    <div class="field"><div class="label">Name</div><input type="text" data-k="name"></div>
    ${l.sourceUrl ? `
      <div class="card">
        <div class="label">${l.error ? '<span style="color:var(--red)">Using the offline copy</span>' : 'Linked ✓'}</div>
        <div class="hint" style="margin:4px 0">${l.people.length} people · ${l.sheet ? 'tab “' + esc(l.sheet) + '” · ' : ''}last download ${fmtWhen(l.synced)} · last try ${fmtWhen(l.lastTry)}</div>
        ${l.error ? `<div class="hint" style="margin:4px 0;color:var(--red)">${esc(l.error)}.</div><div class="hint" style="margin:4px 0">The copy on this phone (from ${fmtWhen(l.synced || l.updated)}) is still used.</div>` : `<div class="hint" style="margin:4px 0">Checks again after ${fmtWhen((l.synced || 0) + SYNC_EVERY)}, the next time you open the app.</div>`}
        ${l.pending ? `<button class="btn" id="usePending" style="width:100%">Use the new download anyway (${l.pending.people.length} people)</button>` : ''}
        <button class="btn primary" id="refresh" style="width:100%;margin-top:8px">Refresh now</button>
      </div>` : `
    <div class="hint">${l.people.length} people · updated ${fmtDate(l.updated)} from ${esc(l.source || '—')}</div>
    ${l.error ? `<div class="verify"><div class="label">Last update failed</div><div class="hint" style="margin:0">${esc(l.error)}. The list from ${fmtDate(l.updated)} is still used.</div></div>` : ''}`}
    ${l.skipped ? `<div class="verify"><div class="hint" style="margin:0">${l.skipped} row(s) in the source were left out: no name, or not a person (e.g. a room or extension). If someone is missing, check their Name cell.</div></div>` : ''}
    ${l.change && (l.change.added || l.change.removed) ? `<div class="hint">Last change (${fmtWhen(l.change.at)}): ${l.change.added} added, ${l.change.removed} removed${l.change.removedNames?.length ? ': ' + esc(l.change.removedNames.join(', ')) + (l.change.removed > l.change.removedNames.length ? '…' : '') : ''}.</div>` : ''}
    <details class="more"><summary>${l.sourceUrl ? 'Source and manual update' : 'Update or link'}</summary><div class="in">
    <div class="field"><div class="label">Link (CSV, JSON or Google Sheet script)</div><input type="url" id="srcEdit" value="${esc(l.sourceUrl || '')}" placeholder="https://…">
      <div class="label" style="margin-top:10px">Sheet tab</div><input type="text" data-k="sheet" placeholder="Tab name (Google Sheet script only)">
      <button class="btn" id="saveSrc" style="width:100%;margin-top:8px">${l.sourceUrl ? 'Save link' : 'Link and download'}</button>
      ${l.sourceUrl ? '<button class="btn" id="unlink" style="width:100%;margin-top:8px">Unlink (keep this copy)</button>' : ''}</div>
    <div class="row"><label class="btn">Update from file<input type="file" id="ufile" accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv,text/plain" hidden></label><button class="btn" id="upaste">Update by paste</button></div>
    <textarea id="utext" rows="4" hidden placeholder="Paste the whole list again, with the header row"></textarea>
    <button class="btn" id="upasteGo" hidden style="width:100%">Replace with pasted list</button>
    </div></details>
    <h3>People</h3>
    <input type="text" id="q" placeholder="Search">
    <div class="list" id="ppl" style="margin-top:8px"></div>
    <button class="btn" id="saveOne" style="width:100%;margin-top:20px">Save a copy to Files</button>
    <button class="btn danger" id="del" style="width:100%;margin-top:10px">Delete this list</button>`);
  bind(v, l);
  const render = () => {
    const q = $('#q', v).value.trim().toLowerCase();
    const rows = l.people.filter((p) => !q || [p.nameEN, p.nameAR, p.roleEN, p.grade].join(' ').toLowerCase().includes(q)).slice(0, 200);
    $('#ppl', v).innerHTML = rows.map((p) => `<div class="item"><div class="main"><div class="t">${esc(p.nameEN || p.nameAR)}</div><div class="s"><span dir="rtl">${esc(p.nameAR)}</span> · ${esc([p.roleEN, p.grade && 'Grade ' + p.grade, p.section].filter(Boolean).join(' · '))}</div></div></div>`).join('') || '<div class="hint">Nobody found.</div>';
  };
  $('#q', v).oninput = render; render();
  const update = (fn, src) => {
    try { const people = fn(); importInto(l, people, src); toast(`Updated: ${people.length} people`); route(); }
    catch (err) { l.error = err.message; save(); toast('Update failed: ' + err.message, 6000); route(); }
  };
  $('#ufile', v).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; let people; try { people = await parseFile(f); } catch (err) { return update(() => { throw err; }, f.name); } update(() => people, f.name); };
  $('#upaste', v).onclick = () => { $('#utext', v).hidden = $('#upasteGo', v).hidden = false; };
  $('#upasteGo', v).onclick = () => update(() => parseDelimited($('#utext', v).value), 'pasted');
  if ($('#refresh', v)) $('#refresh', v).onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Downloading…';
    await syncList(l, { force: true });
    toast(l.error ? 'Update failed: using the offline copy' : `Up to date: ${l.people.length} people ✓`, 5000); route();
  };
  if ($('#usePending', v)) $('#usePending', v).onclick = () => {
    if (!confirm(`Replace ${l.people.length} people with the ${l.pending.people.length} just downloaded?`)) return;
    const ppl = Object.assign(l.pending.people, { skipped: l.pending.skipped }); importInto(l, ppl, 'linked source'); l.synced = Date.now(); save(); toast('List replaced'); route();
  };
  $('#saveSrc', v).onclick = async (e) => {
    const raw = $('#srcEdit', v).value.trim();
    if (!/^https:\/\//.test(raw)) return toast('Paste the full link, starting with https://');
    l.sourceUrl = withKey(raw); save();
    e.target.disabled = true; e.target.textContent = 'Downloading…';
    await syncList(l, { force: true });
    toast(l.error ? 'Linked, but the download failed: ' + l.error : `Linked: ${l.people.length} people ✓`, 6000); route();
  };
  if ($('#unlink', v)) $('#unlink', v).onclick = () => { l.sourceUrl = ''; l.error = ''; l.pending = null; save(); toast('Unlinked. The copy stays on this phone.'); route(); };
  $('#saveOne', v).onclick = () => saveListsToFiles([l]);
  $('#del', v).onclick = () => { if (confirm('Delete this list from the phone?')) { db.lists = db.lists.filter((x) => x.id !== id); save(); go('#/people'); } };
}

// Students or staff: list -> grade -> class -> name, or search. onPick(person, list). Stays open for several picks.
const listKind = (l) => (l.kind || (/student|pupil|طلاب|طالب/i.test(l.name) ? 'students' : 'staff'));
const gradeSort = (a, b) => {
  const rank = (g) => (g === 'PS3' ? -3 : g === 'PS4' ? -2 : g === 'KG' ? -1 : parseInt(g, 10) || 99);
  return rank(a) - rank(b) || a.localeCompare(b);
};
const gradeLabel = (g) => (/^\d+$/.test(g) ? 'Grade ' + g : g);
// Position line for a student, from the list's grade and class.
const SECTION_AR = { A: 'أ', B: 'ب', C: 'ج', D: 'د', E: 'هـ', F: 'و' };
function studentRole(p) {
  const g = p.grade || '', sec = (p.section || '').toUpperCase();
  const en = g ? `${/^\d+$/.test(g) ? 'Grade ' + g + sec : g + (sec ? ' ' + sec : '')} student` : 'Student';
  const gAR = g === 'KG' ? 'الروضة' : /^PS\d$/.test(g) ? 'التمهيدي ' + g.slice(2) : g ? 'الصف ' + g : '';
  const ar = gAR ? `${gAR}${sec.length === 1 && SECTION_AR[sec] ? ' - ' + SECTION_AR[sec] : ''}` : '';
  return { roleEN: en, roleAR: ar };
}
// Add someone from a list to the event's people (once), and return them.
function personFromList(ev, p, list) {
  const had = ev.speakers.find((x) => x.listId === p.id);
  if (had) return had;
  const student = listKind(list) === 'students';
  const role = student ? studentRole(p) : { roleEN: p.roleEN, roleAR: p.roleAR };
  const o = { nameEN: p.nameEN, nameAR: p.nameAR, roleEN: role.roleEN || '', roleAR: role.roleAR || '', listId: p.id, from: list.name, student, ...(student && p.consent ? { consent: p.consent } : {}) };
  // Names from an imported list count as checked when complete in both languages.
  const sp = newSpeaker({ ...o, verified: !!(o.nameAR && o.nameEN && o.roleAR && o.roleEN) });
  ev.speakers.unshift(sp); save();
  return sp;
}
function personPicker(box, onPick, { kind = '', isPicked = () => false } = {}) {
  const lists = db.lists.filter((l) => !kind || listKind(l) === kind);
  if (!lists.length) {
    box.innerHTML = `<div class="verify"><div class="hint" style="margin:0">No ${kind === 'students' ? 'student' : kind === 'staff' ? 'staff' : ''} lists yet. <a href="#/people">Add or link one</a> first.</div></div>`;
    return;
  }
  let listId = lists.length === 1 ? lists[0].id : '', grade = '', section = '';
  box.innerHTML = `${offlineNote(lists)}<div class="card picker">
    <input type="text" enterkeyhint="search" autocomplete="off" id="pq" placeholder="Search ${kind === 'students' ? 'student' : kind === 'staff' ? 'staff' : ''} name (English or Arabic)">
    <div class="chips" id="pl" style="margin-top:8px"></div>
    <div class="chips" id="pg" style="margin-top:6px"></div>
    <div class="chips" id="ps" style="margin-top:6px"></div>
    <div class="list" id="pr" style="margin-top:8px"></div></div>`;
  const chipRow = (sel, items, curV, set) => {
    $(sel, box).innerHTML = items.length > 1 ? items.map(([v, n]) => `<button data-v="${esc(v)}" class="${v === curV ? 'on' : ''}">${esc(n)}</button>`).join('') : '';
    $$(sel + ' button', box).forEach((b) => (b.onclick = () => { set(b.dataset.v); render(); }));
  };
  const render = () => {
    chipRow('#pl', [['', 'All'], ...lists.map((l) => [l.id, l.name])], listId, (v) => { listId = v; grade = section = ''; });
    const inList = lists.filter((l) => !listId || l.id === listId);
    const grades = [...new Set(inList.flatMap((l) => l.people.map((p) => p.grade)).filter(Boolean))].sort(gradeSort);
    chipRow('#pg', grades.length ? [['', 'All grades'], ...grades.map((g) => [g, gradeLabel(g)])] : [], grade, (v) => { grade = v; section = ''; });
    const sections = grade ? [...new Set(inList.flatMap((l) => l.people.filter((p) => p.grade === grade).map((p) => p.section)).filter(Boolean))].sort() : [];
    chipRow('#ps', sections.length ? [['', 'All classes'], ...sections.map((x) => [x, `${gradeLabel(grade)} ${x}`])] : [], section, (v) => { section = v; });
    const q = $('#pq', box).value.trim().toLowerCase();
    const all = inList.flatMap((l) => l.people.map((p) => [p, l]))
      .filter(([p]) => (!grade || p.grade === grade) && (!section || p.section === section) && (!q || [p.nameEN, p.nameAR, p.roleEN].join(' ').toLowerCase().includes(q)));
    // Long lists: ask to narrow down rather than show hundreds.
    const narrow = !q && !grade && all.length > 80;
    const rows = narrow ? [] : all.sort((a, b) => (a[0].nameEN || a[0].nameAR).localeCompare(b[0].nameEN || b[0].nameAR)).slice(0, 150);
    $('#pr', box).innerHTML = narrow ? `<div class="hint">${all.length} people. Choose a grade or type a name.</div>`
      : rows.map(([p, l], i) => { const on = isPicked(p); return `<button class="item${on ? ' picked' : ''}" data-i="${i}"><div class="main"><div class="t">${esc(p.nameEN || p.nameAR)}${p.nameAR && p.nameEN ? ` <span dir="rtl" class="ar">${esc(p.nameAR)}</span>` : ''}</div><div class="s">${esc([p.roleEN, p.grade && gradeLabel(p.grade) + (p.section ? ' ' + p.section : ''), lists.length > 1 && !listId ? l.name : ''].filter(Boolean).join(' · '))}${p.nameAR ? '' : ' · <span style="color:var(--orange)">no Arabic name</span>'} ${consentBadge(p.consent)}</div></div><span style="color:var(--tint)">${on ? '✓' : 'Add'}</span></button>`; }).join('') || '<div class="hint">Nobody found.</div>';
    $$('#pr .item', box).forEach((b) => (b.onclick = () => { onPick(...rows[+b.dataset.i]); render(); }));
  };
  wireOfflineNote(box);
  $('#pq', box).oninput = render; render();
}

// ================= media consent =================
const consentLists = () => db.lists.filter((l) => listKind(l) === 'students' && (l.hasConsent || l.people.some((p) => p.consent)));
const consentStudents = () => consentLists().flatMap((l) => l.people.map((p) => ({ p, l })));
function consentStats(rows) {
  const s = { total: rows.length, public: 0, school: 0, class: 0, none: 0, pending: 0, unknown: 0 };
  rows.forEach(({ p }) => { s[p.consent || 'unknown']++; });
  return s;
}
const classKey = (p) => `${p.grade || '—'}_${(p.section || '').toUpperCase()}`;
function consentBar(s) {
  const seg = (n, c) => (n ? `<span style="flex:${n};background:var(${c})"></span>` : '');
  return `<div class="cbar">${seg(s.public, '--green')}${seg(s.school + s.class, '--orange')}${seg(s.none, '--red')}${seg(s.pending + s.unknown, '--sep')}</div>`;
}
function consentView() {
  const lists = consentLists();
  if (!lists.length) return show('Media consent', '#/people', `<div class="hint">No student list with consent yet. Link the student lists from the people feed (v3) in People lists.</div>`);
  const rows = consentStudents(), all = consentStats(rows);
  const classes = new Map();
  rows.forEach((r) => { const k = classKey(r.p); if (!classes.has(k)) classes.set(k, []); classes.get(k).push(r); });
  const keys = [...classes.keys()].sort((a, b) => gradeSort(a.split('_')[0], b.split('_')[0]) || a.localeCompare(b));
  const v = show('Media consent', '#/hub/services', `
    ${offlineNote(lists)}
    <div class="card"><div class="label">All students</div>${consentBar(all)}
      <div class="hint" style="margin:6px 0 0"><b>${all.public}</b> can appear in public posts · <b>${all.school + all.class}</b> limited · <b>${all.none}</b> declined · <b>${all.pending + all.unknown}</b> no reply</div>
      <div class="hint" style="margin:4px 0 0">From the consent tracker in Drive, checked ${fmtWhen(Math.min(...lists.map((l) => l.synced || l.updated || 0)))}.</div></div>
    <div class="seg" id="cf"><button data-v="pending">No reply</button><button data-v="limited">Limited or declined</button><button data-v="all">All classes</button></div>
    <div class="list" id="cl"></div>
    <div class="hint">Instagram is public: only students marked “Consent ✓” can be tagged in a post. The app blocks the others.</div>`);
  let f = 'pending';
  const render = () => {
    $$('#cf button', v).forEach((b) => b.classList.toggle('on', b.dataset.v === f));
    $('#cl', v).innerHTML = keys.map((k) => {
      const s = consentStats(classes.get(k));
      const n = f === 'pending' ? s.pending + s.unknown : f === 'limited' ? s.school + s.class + s.none : s.total;
      if (!n && f !== 'all') return '';
      const [g, sec] = k.split('_');
      return `<a class="item" href="#/consent/${encodeURIComponent(k)}"><div class="main"><div class="t">${esc(gradeLabel(g))}${sec ? ' ' + esc(sec) : ''}</div>
        <div class="s">${s.public}/${s.total} ready${s.pending + s.unknown ? ` · <span style="color:var(--red)">${s.pending + s.unknown} no reply</span>` : ''}${s.school + s.class + s.none ? ` · ${s.school + s.class + s.none} limited/declined` : ''}</div>${consentBar(s)}</div><span class="chev">›</span></a>`;
    }).join('') || '<div class="hint">Nothing here. ✓</div>';
  };
  $$('#cf button', v).forEach((b) => (b.onclick = () => { f = b.dataset.v; render(); }));
  render(); wireOfflineNote(v);
}
function consentClassView(key) {
  key = decodeURIComponent(key);
  const [g, sec] = key.split('_');
  const rows = consentStudents().filter((r) => classKey(r.p) === key)
    .sort((a, b) => (a.p.nameEN || a.p.nameAR).localeCompare(b.p.nameEN || b.p.nameAR));
  if (!rows.length) return location.replace('#/consent');
  const s = consentStats(rows);
  const order = ['pending', 'unknown', 'none', 'class', 'school', 'public'];
  const groups = order.map((c) => [c, rows.filter((r) => (r.p.consent || 'unknown') === c)]).filter(([, r]) => r.length);
  const src = rows[0].l.sourceUrl && isScript(rows[0].l.sourceUrl) ? rows[0].l.sourceUrl : '';
  const title = `${gradeLabel(g)}${sec ? ' ' + sec : ''}`;
  const v = show(title, '#/consent', `
    <div class="card">${consentBar(s)}<div class="hint" style="margin:6px 0 0">${s.public} of ${s.total} can appear in public posts.</div></div>
    ${s.pending ? `<div class="card"><div class="label">Remind parents who haven’t answered</div>
      <div class="hint" style="margin:0 0 8px">An email goes from your school account to each family with the form link, in Arabic and English. Parent emails stay in Drive; this phone never sees them.</div>
      ${src ? `<button class="btn primary" id="remind" style="width:100%">Check who would get a reminder</button><div id="remBox"></div>` : `<div class="hint" style="margin:0">Needs the linked people feed (v3).</div>`}</div>` : ''}
    ${groups.map(([c, r]) => `<h3>${CONSENT[c].long} (${r.length})</h3><div class="list">${r.map(({ p }) =>
      `<div class="item"><div class="main"><div class="t">${esc(p.nameEN || p.nameAR)}${p.nameAR && p.nameEN ? ` <span dir="rtl" class="ar">${esc(p.nameAR)}</span>` : ''}</div>
        <div class="s">${consentBadge(p.consent || 'unknown')}${p.ext ? ' · open to external media' : ''}</div></div></div>`).join('')}</div>`).join('')}`);
  if (!$('#remind', v)) return;
  const call = async (send) => {
    const u = new URL(src); u.searchParams.set('action', 'remind'); u.searchParams.set('grade', g); if (sec) u.searchParams.set('section', sec);
    if (send) u.searchParams.set('send', '1');
    u.searchParams.set('_', Date.now());
    const j = JSON.parse(await fetchJSON(u.href));
    if (j.error) throw new Error(j.error);
    return j;
  };
  $('#remind', v).onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Checking…';
    let j;
    try { j = await call(false); } catch (err) { e.target.disabled = false; e.target.textContent = 'Check who would get a reminder'; return toast('Could not check: ' + whyFailed(err), 7000); }
    e.target.hidden = true;
    $('#remBox', v).innerHTML = `<div class="hint" style="margin:0"><b>${j.families}</b> famil${j.families === 1 ? 'y' : 'ies'} will get an email.
      ${j.recentlyReminded ? ` ${j.recentlyReminded} already reminded in the last ${j.gapDays} days (skipped).` : ''}
      ${j.noEmail ? ` <span style="color:var(--orange)">${j.noEmail} have no parent email in the tracker</span>; contact them another way.` : ''}</div>
      <details class="more" style="margin-top:8px"><summary>See the email</summary><div class="in"><div class="hint" style="margin:0"><b>${esc(j.subject)}</b></div><pre class="mail">${esc(j.body)}</pre></div></details>
      ${j.families ? `<button class="btn primary" id="send" style="width:100%;margin-top:8px">Send ${j.families} email${j.families === 1 ? '' : 's'}</button>` : ''}`;
    if ($('#send', v)) $('#send', v).onclick = async (b) => {
      if (!confirm(`Send the consent reminder to ${j.families} famil${j.families === 1 ? 'y' : 'ies'} in ${title}?`)) return;
      b.target.disabled = true; b.target.textContent = 'Sending…';
      try {
        const r = await call(true);
        db.consentLog = [...(db.consentLog || []), { at: Date.now(), cls: key, sent: r.sent }].slice(-100); save();
        $('#remBox', v).innerHTML = `<div class="hint" style="margin:0">Sent ${r.sent} email${r.sent === 1 ? '' : 's'} ✓${r.failed ? ` · <span style="color:var(--red)">${r.failed} not sent: ${esc(r.failReason)}</span>` : ''}. Replies come to your inbox; the list updates when parents submit the form.</div>`;
      } catch (err) { b.target.disabled = false; b.target.textContent = 'Send'; toast('Not sent: ' + whyFailed(err), 7000); }
    };
  };
  const last = (db.consentLog || []).filter((x) => x.cls === key).pop();
  if (last) $('#remind', v).insertAdjacentHTML('beforebegin', `<div class="hint" style="margin:0 0 8px">Last reminder from this phone: ${fmtWhen(last.at)} (${last.sent} sent).</div>`);
}

// ================= carousel =================
const CAROUSEL_FIELDS = { cover: [['title', 'Title'], ['sub', 'Date · place']], caption: [['text', 'Text'], ['kicker', 'Heading']], card: [['title', 'Title'], ['text', 'Text']], quote: [['text', 'Quote']], plain: [] };
function carouselView(id, sid) {
  const ev = getEvent(id); const st = ev?.stories.find((s) => s.id === sid);
  if (!st) return location.replace(ev ? `#/event/${id}` : '#/social');
  st.slides ||= [newSlide('cover')];
  const back = ev.quick ? '#/social' : `#/event/${id}`;
  const slideOf = (sl) => ({ ...slideFor(ev, { ...st, ...sl, kind: 'coverage', format: 'post' }), view: sl.view });
  const v = show(st.label || 'Carousel', back, `
    <div class="field"><input type="text" data-k="label" placeholder="Carousel name"></div>
    ${aiCardHtml({ id: 'sayC', obj: st, key: 'aiNote', rows: 3, title: '🎤 Say what it is about', go: 'Write the slides for me', counts: [...new Set([3, 5, 7, 10, ...(st.slides.length > 1 ? [st.slides.length] : [])])].sort((a, b) => a - b), count: st.slides.length > 1 ? st.slides.length : 5, placeholder: 'e.g. Our Grade 8 team won the national robotics cup in Doha last week, 12 teams, they built a recycling robot…', hint: 'Photos you already added stay on their slides.' })}
    <div id="slides"></div>
    <button class="btn" id="addSlide" style="width:100%">+ Add slide</button>
    <button class="btn primary big" id="make">Make ${st.slides.length} slides</button>
    <details class="more"><summary>More options</summary><div class="in">
      <h3>Languages on screen</h3>
      <div class="seg" id="lang"><button data-v="both">Both</button><button data-v="ar">Arabic</button><button data-v="en">English</button></div>
      <h3>Instagram caption</h3>
      <div class="pair"><textarea dir="rtl" data-k="captionAR" rows="3" placeholder="${esc(ev.captionAR || 'التعليق بالعربية')}"></textarea><textarea data-k="captionEN" rows="3" placeholder="${esc(ev.captionEN || 'Caption in English')}"></textarea><input type="text" data-k="hashtags" placeholder="${esc(ev.hashtags || '#TBZ')}"></div>
      <button class="btn danger" id="delStory" style="width:100%;margin-top:16px">Delete this carousel</button>
    </div></details>`);
  bind($('.field', v), st, () => ($('#barTitle').textContent = st.label || 'Carousel'));
  wireAI(v, { id: 'sayC', obj: st, key: 'aiNote', count: st.slides.length > 1 ? st.slides.length : 5 }, (text, n) => carouselPrompt(ev, st, text, n), (o) => applyCarousel(st, o));
  bind($('.more', v), st);
  $$('#lang button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === (st.lang || 'both')); b.onclick = () => { st.lang = b.dataset.v; save(); route(); }; });
  const renderSlides = () => {
    $('#slides', v).innerHTML = st.slides.map((sl, i) => `<div class="card" data-id="${sl.id}">
      <div style="display:flex;gap:12px;align-items:flex-start">
        <canvas width="1080" height="1350" style="width:108px;border-radius:6px;flex:0 0 auto;background:#111"></canvas>
        <div style="flex:1;min-width:0">
          <div class="label">Slide ${i + 1}</div>
          <select data-tpl>${Object.keys(CAROUSEL_FIELDS).map((k) => `<option value="${k}" ${k === sl.template ? 'selected' : ''}>${TEMPLATES[k].label}</option>`).join('')}</select>
          <div class="row" style="margin:8px 0 0"><label class="btn" style="min-height:40px">Photo<input type="file" accept="image/*" hidden></label>
            <button class="btn ghost" data-up ${i ? '' : 'disabled'} style="flex:0 0 auto;min-height:40px">↑</button><button class="btn danger" data-rm style="flex:0 0 auto;min-height:40px">✕</button></div>
        </div></div>
      <div class="pair" style="margin-top:8px">${(CAROUSEL_FIELDS[sl.template] || []).map(([k, label]) => `<textarea dir="rtl" rows="2" data-k="${k}AR" placeholder="${esc(label)} بالعربية"></textarea><textarea rows="2" data-k="${k}EN" placeholder="${esc(label)} in English"></textarea>`).join('')}</div>
    </div>`).join('');
    $$('#slides .card', v).forEach((c) => {
      const sl = st.slides.find((x) => x.id === c.dataset.id); const cv = $('canvas', c);
      const draw = () => renderFrame(cv.getContext('2d'), slideOf(sl), mediaFor.get(sl.id)?.el || null, assets, null);
      bind($('.pair', c), sl, draw); draw();
      if (!mediaFor.get(sl.id) && sl.mediaRef) mediaGet('or_' + sl.mediaRef).then(async (bl) => { if (!bl) return; const url = URL.createObjectURL(bl); const img = await loadImg(url); if (img) { mediaFor.set(sl.id, { kind: 'image', el: img, url }); draw(); } });
      $('[data-tpl]', c).onchange = (e) => { sl.template = e.target.value; save(); renderSlides(); };
      $('input[type=file]', c).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const url = URL.createObjectURL(f); const img = await loadImg(url); if (!img) return toast('Could not open this photo'); mediaFor.set(sl.id, { kind: 'image', el: img, url }); if (sl.template === 'card') { sl.template = 'caption'; save(); renderSlides(); } else draw(); };
      $('[data-rm]', c).onclick = () => { if (st.slides.length > 1 && confirm('Remove this slide?')) { st.slides = st.slides.filter((x) => x !== sl); save(); route(); } };
      $('[data-up]', c).onclick = () => { const i = st.slides.indexOf(sl); [st.slides[i - 1], st.slides[i]] = [st.slides[i], st.slides[i - 1]]; save(); renderSlides(); };
    });
  };
  renderSlides();
  $('#addSlide', v).onclick = () => { if (st.slides.length >= 20) return toast('Instagram allows up to 20 slides'); st.slides.push(newSlide('caption')); save(); route(); };
  $('#make', v).onclick = async () => {
    const r = blockReason(ev, st); if (r) return toast(r);
    openSheet(); const files = [];
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
    for (const [i, sl] of st.slides.entries()) {
      setProgress(`Making slide ${i + 1} of ${st.slides.length}…`, i / st.slides.length, '');
      renderFrame(c.getContext('2d'), slideOf(sl), mediaFor.get(sl.id)?.el || null, assets, null);
      const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.93));
      files.push(new File([blob], `${fileBase(ev, st)}-${String(i + 1).padStart(2, '0')}.jpg`, { type: 'image/jpeg' }));
    }
    showResult(ev, st, files[0], false, files); $('#closeSheet').hidden = false;
  };
  $('#delStory', v).onclick = () => { if (confirm('Delete this carousel?')) { ev.stories = ev.stories.filter((s) => s.id !== st.id); save(); go(back); } };
}

// ================= story screen =================
const mediaFor = new Map(); // story id -> { kind, el, url, duration, trim }
let cur = null;             // { ev, st, canvas, ctx, playing, draw }
let exporting = false;
let lastResult = null;
let moreOpen = false;

const TEXT_FIELDS = {
  cover: [['title', 'Title'], ['sub', 'Date · place'], ['kicker', 'Small line above']],
  caption: [['text', 'Caption'], ['kicker', 'Small line above']],
  quote: [['text', 'Quote']],
  card: [['title', 'Title'], ['text', 'Text']],
  speaker: [],
  plain: [],
};

// Opening a video on iPhone: Safari loads a video only when it is in the page and visible,
// and play() can stay pending forever, so every step has a time limit, and a tap on the
// video (a real user gesture) is offered as a fallback. Each step is logged on screen.
function openVideo(url, box, log) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('video');
    el.muted = true; el.defaultMuted = true; el.playsInline = true; el.preload = 'auto';
    el.setAttribute('playsinline', ''); el.setAttribute('webkit-playsinline', ''); el.setAttribute('muted', '');
    el.style.cssText = 'width:140px;max-height:250px;border-radius:10px;display:block;margin:8px auto;background:#000';
    box.innerHTML = ''; box.appendChild(el);
    const t0 = performance.now();
    const note = (m) => log(`${((performance.now() - t0) / 1000).toFixed(1)}s ${m}`);
    let done = false;
    const finish = (err) => {
      if (done) return; done = true; clearInterval(poll); clearTimeout(giveUp);
      if (err) { el.remove(); reject(err); return; }
      el.pause();
      // Keep it in the page (iPhone stops decoding detached videos), out of sight.
      el.style.cssText = 'position:fixed;left:0;bottom:0;width:4px;height:4px;opacity:0.01;pointer-events:none;z-index:-1';
      document.body.appendChild(el);
      resolve(el);
    };
    ['loadstart', 'loadedmetadata', 'loadeddata', 'canplay', 'playing', 'stalled', 'suspend'].forEach((e) => el.addEventListener(e, () => note(e)));
    el.addEventListener('error', () => finish(new Error('This video format could not be opened (' + (el.error?.code || '?') + ')')));
    const tryPlay = (why) => {
      note('play (' + why + ')');
      try { const p = el.play(); p?.then(() => note('play ok'), (e) => note('play refused: ' + e.name)); } catch (e) { note('play error ' + e.name); }
    };
    // Tapping the video is a user gesture, which iPhone always allows.
    el.addEventListener('click', () => tryPlay('tap'));
    // Ready once a frame can be drawn.
    const poll = setInterval(() => {
      if (el.readyState >= 2 && el.videoWidth) { note(`ready ${el.videoWidth}x${el.videoHeight}, ${el.duration.toFixed(1)} s`); finish(); }
    }, 150);
    const giveUp = setTimeout(() => finish(new Error('The video did not open')), 60000);
    el.src = url; el.load();
    setTimeout(() => { if (!done && el.readyState < 2) tryPlay('auto'); }, 600);
    setTimeout(() => { if (!done) { log('Not open yet. Tap the small video above to open it.'); } }, 4000);
  });
}

// v2.6: Post later. A PWA can't wake itself up, so the reminder goes into your Calendar (an alert at the time),
// and the home screen lists what is due. Posting itself is always done by you in Instagram.
function postReminder(ev, st) {
  const at = st.postAt; if (!at) return;
  const d = new Date(at), pad = (n) => String(n).padStart(2, '0');
  const utc = (x) => `${x.getUTCFullYear()}${pad(x.getUTCMonth() + 1)}${pad(x.getUTCDate())}T${pad(x.getUTCHours())}${pad(x.getUTCMinutes())}00Z`;
  const end = new Date(d.getTime() + 10 * 60000);
  const url = location.origin + location.pathname + `#/event/${ev.id}/story/${st.id}`;
  const esc2 = (x) => String(x || '').replace(/[,;\\]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TBZ PR//Post later//EN', 'BEGIN:VEVENT', `UID:${st.id}-${d.getTime()}@tbz-pr`, `DTSTAMP:${utc(new Date())}`,
    `DTSTART:${utc(d)}`, `DTEND:${utc(end)}`, `SUMMARY:${esc2('Post: ' + (st.label || 'story') + ' – ' + (ev.titleEN || ''))}`,
    `DESCRIPTION:${esc2('Ready in your Photos. Open Instagram and post it, then mark it posted: ' + url)}`, `URL:${url}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc2('Post: ' + (st.label || 'story'))}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar' }), href = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = href; a.download = `post-${(st.label || 'story').replace(/[^\w-]+/g, '-').slice(0, 30)}.ics`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(href), 60000);
  toast('Tap “Add to Calendar” to get the alert at ' + at.slice(11, 16), 5000);
}
function postsDue() {
  const now = new Date(), out = [];
  for (const e of db.events) for (const st of e.stories || []) if (st.status === 'scheduled' && st.postAt) out.push({ e, st, due: new Date(st.postAt) <= now });
  return out.sort((a, b) => a.st.postAt.localeCompare(b.st.postAt));
}
function postsDueHtml() {
  const xs = postsDue(); if (!xs.length) return '';
  return `<h3>To post · ${xs.filter((x) => x.due).length} now</h3><div class="list">${xs.slice(0, 6).map(({ e, st, due }) => `<a class="item" href="#/event/${esc(e.id)}/story/${esc(st.id)}"><span style="font-size:22px">${due ? '📲' : '⏰'}</span><div class="main"><div class="t">${esc(st.label || 'Story')}</div><div class="s">${due ? 'Post it now' : 'At ' + esc(st.postAt.slice(11, 16))} · ${esc(e.titleEN || '')}</div></div><span class="chev">›</span></a>`).join('')}</div>`;
}
function storyView(id, sid) {
  const ev = getEvent(id); const st = ev?.stories.find((s) => s.id === sid);
  if (!st) return location.replace(ev ? `#/event/${id}` : '#/events');
  st.people ||= []; st.view ||= { zoom: 1, x: 0, y: 0 };
  if (Math.abs(st.view.x) > 1 || Math.abs(st.view.y) > 1) st.view = { zoom: st.view.zoom || 1, x: 0, y: 0 }; // old pixel values
  const fileInputs = `
      <div class="row">
        <label class="btn primary">Photo or video from Photos<input type="file" accept="image/*,video/*" hidden></label>
        <label class="btn primary">Video from Photos<input type="file" accept="video/*" hidden></label>
      </div>
      <div class="row">
        <label class="btn">Camera: photo or video<input type="file" accept="image/*,video/*" capture="environment" hidden data-capture></label>
      </div>`;
  const v = show(st.label || 'Story', ev.quick ? '#/social' : `#/event/${id}`, `
    ${st.shot ? `<div class="shot"><b>Film:</b> ${esc(st.shot)}</div>` : ''}
    ${st.status === 'done' ? '<div class="hint">✓ Posted. You can still change it and make it again.</div>' : ''}
    <div class="seg" id="igStyle" style="display:none;margin:4px 0 10px">${[['ig-tbz', 'Instagram + TBZ logo'], ['ig-plain', 'Instagram basic'], ['brand', 'TBZ design']].map(([k, l]) => `<button data-v="${k}">${l}</button>`).join('')}</div>
    ${aiCardHtml({ id: 'say', obj: st, key: 'aiNote', rows: 2, title: '🎤 Say what happened', go: 'Write the text for me', placeholder: 'e.g. Grade 5 performing the Ardha in the main hall, parents filming, very proud moment', hint: st.textEN || st.titleEN ? 'It rewrites the text below. Fine-tune by hand after if needed.' : '' })}
    <div id="pick">${fileInputs}<div class="hint">Best quality: film with the iPhone Camera app (it saves to Photos by itself), then tap a Photos button (“Video from Photos” shows only videos). The camera button is quicker but is not saved to Photos unless you tap Save. No photo at all? Skip this for a coloured card.</div></div>
    <div class="verify" id="saveOrig" hidden><div class="label">Not in your Photos yet</div><div class="hint" style="margin:0 0 8px">What you film here stays only in this app. Save the original so it isn't lost.</div><button class="btn primary" id="saveOrigBtn" style="width:100%">Save original to Photos</button></div>
    <div class="status" id="loading" hidden><span class="spinner"></span><span id="loadingText">Opening the video…</span><div id="vbox"></div><div class="hint" id="vlog" style="white-space:pre-line;text-align:left"></div></div>
    <div class="stage-wrap"><canvas id="stage" width="1080" height="1920"></canvas>
      <div class="stage-tools">
        <button class="btn" id="play" hidden style="flex:0 0 auto;min-height:40px">▶︎ Play</button>
        <button class="btn ghost" id="change" hidden style="flex:0 0 auto;min-height:40px">Replace</button>
      </div>
    </div>
    <div class="card" id="clipCard" hidden>
      <div id="clipVideo">
        <div class="label">Length</div>
        <div class="seg" id="clipLen"><button data-v="5">5 s</button><button data-v="10">10 s</button><button data-v="15">15 s</button><button data-v="30">30 s</button><button data-v="0">All</button></div>
        <div class="trim">
          <label>Start <input type="range" id="trimStart" min="0" step="0.1"></label>
          <label>End <input type="range" id="trimEnd" min="0" step="0.1"></label>
          <div class="hint" id="trimInfo" style="margin-left:0"></div>
        </div>
        <button class="btn" id="startHere" style="width:100%;margin-top:6px">Start from here (where the preview is)</button>
        <div class="label" style="margin-top:12px">Sound</div>
        <div class="seg" id="sound"><button data-v="on">Original</button><button data-v="low">Quieter</button><button data-v="off">No sound</button></div>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="animOn"><span>Animate text<span class="hint" id="animHint" style="display:block;margin:0"></span></span></label>
      </div>
      <div class="label" style="margin-top:12px">Framing</div>
      <div class="trim">
        <label>Move picture (left = lower, right = higher) <input type="range" id="posY" min="-1" max="1" step="0.01"></label>
        <label>Zoom <input type="range" id="zoom" min="1" max="3" step="0.01"></label>
      </div>
      <div class="row" style="margin:6px 0 0"><label class="check" style="flex:1;margin:0"><input type="checkbox" id="framing"><span>Drag the preview</span></label><button class="btn ghost" id="frameReset" style="flex:0 0 auto">Centre</button></div>
    </div>
    <div id="fields"></div>
    <div class="field" id="who"><div class="label">Who's in this?</div>
      <div class="chips" id="inClip"></div>
      <div class="seg" id="whoKind" style="margin-top:8px"><button data-v="students">Student</button><button data-v="staff">Staff</button><button data-v="">Search all</button></div>
      <div id="whoPicker" style="margin-top:8px"></div></div>
    <div id="people"></div>
    ${jobs.get(st.id)?.state === 'done' ? `<button class="btn primary" id="hqOpen" style="width:100%;margin:8px 0">✅ Your high-quality video is ready · open</button>` : ''}
    <div class="sticky-actions"><div class="row" style="margin:0"><button class="btn primary big" id="make">Make</button><button class="btn big" id="overlayMain" style="flex:0 0 auto">Text only (PNG)<small style="display:block;font-weight:400;font-size:11px">best quality</small></button></div><div class="hint center" id="blocked"></div></div>
    <div class="card" id="postLater" style="margin-top:10px"><div class="label">Post later</div>
      ${st.postAt && st.status !== 'done' ? `<div class="hint" style="margin:4px 0">⏰ Reminder set for ${esc(st.postAt.slice(11, 16))}${st.postAt.slice(0, 10) !== today() ? ' on ' + esc(fmtDay(st.postAt.slice(0, 10))) : ''}.</div>` : ''}
      <div class="row" style="margin:6px 0 0"><input type="time" id="postTime" value="${esc((st.postAt || '').slice(11, 16) || st.time || '')}"><button class="btn primary" id="postRemind">Remind me</button></div>
      <div class="row" style="margin:6px 0 0"><button class="btn" id="postNow">✅ Posted</button></div>
      <div class="hint" style="margin:6px 0 0">Make it and save it to Photos now; at the time you pick, your Calendar alerts you “Post: ${esc(st.label || 'story')}”. Tap the alert, open Instagram, post it from Photos, then tap ✅ Posted here. The app never posts for you.</div></div>

    <details class="more" id="more" ${moreOpen ? 'open' : ''}><summary>More options</summary><div class="in">
      <h3>Kind</h3>
      <div class="seg" id="kind"><button data-v="coverage">Coverage</button><button data-v="speaker">Speaker</button></div>
      <div class="hint" style="margin-left:0">${st.kind === 'speaker' ? 'Speaker talks to camera; name card shown. Usually a Reel.' : 'Coverage: footage with captions, no name card.'}</div>
      <h3>Size</h3>
      <div class="seg" id="fmt">${Object.entries(FORMATS).map(([k, f]) => `<button data-v="${k}">${f.label} <small>${f.ratio}</small></button>`).join('')}</div>
      <h3>Layout</h3>
      <div class="chips" id="layouts"></div>
      <h3>Languages on screen</h3>
      <div class="seg" id="lang"><button data-v="both">Both</button><button data-v="ar">Arabic</button><button data-v="en">English</button></div>
      <label class="check"><input type="checkbox" id="guides"> Show where Instagram's buttons cover the screen</label>
      <h3>People speaking in this clip</h3>
      <div class="hint" style="margin-left:0">Not shown on screen, but their names are checked before posting.</div>
      <div class="chips" id="tags"></div>
      <a class="btn" href="#/event/${ev.id}/speakers/${st.id}" style="width:100%;margin-top:8px">Add or edit people</a>
      <h3>Instagram caption</h3>
      <div class="pair">
        <textarea dir="rtl" data-k="captionAR" rows="3"></textarea>
        <textarea data-k="captionEN" rows="3"></textarea>
        <input type="text" data-k="hashtags">
      </div>
      <div class="hint" style="margin-left:0">Empty fields use the event's caption.</div>
      <h3>Story</h3>
      <div class="pair"><input type="time" data-k="time"><input type="text" data-k="label" placeholder="Story name">
        <textarea data-k="shot" rows="2" placeholder="What to film"></textarea></div>
      <h3>Video export</h3>
      <label class="check"><input type="checkbox" id="quickExport" ${db.prefs.quickExport ? 'checked' : ''}><span>Quick export (records in real time, lower quality)<span class="hint" style="display:block;margin:0">${!hqSupported() ? 'This phone can’t do the high-quality export, so quick export is used.' : 'Off: Make builds the video frame by frame in high quality, in the background.'}<span id="hqAudioNote"></span></span></span></label>
      <h3>Fast option</h3>
      <button class="btn" id="overlay" style="width:100%">Make text overlay only (PNG)</button>
      <div class="hint" style="margin-left:0">A see-through image of the text and design, no video inside. In Instagram, add your video, then paste the overlay on top as a sticker. Instant, but the text doesn't animate.</div>
      <button class="btn danger" id="delStory" style="width:100%;margin-top:16px">Delete this story</button>
    </div></details>`);

  const canvas = $('#stage', v);
  cur = { ev, st, canvas, ctx: canvas.getContext('2d'), playing: false };
  // v2.6: quick style for the whole event (Instagram basic is the fast, no-drama coverage look).
  const igMark = () => $$('#igStyle button', v).forEach((b) => b.classList.toggle('on', b.dataset.v === (/^ig-/.test(ev.lookId) ? ev.lookId : 'brand')));
  $$('#igStyle button', v).forEach((b) => (b.onclick = () => { if (!/^ig-/.test(ev.lookId || '')) ev.brandLook = ev.lookId; ev.lookId = b.dataset.v === 'brand' ? (ev.brandLook || 'tbz-classic') : b.dataset.v; save(); igMark(); cur.draw?.(); toast(b.dataset.v === 'brand' ? 'TBZ design for this event' : 'Instagram style for this event'); }));
  igMark();
  $('#postRemind', v).onclick = () => {
    const t = $('#postTime', v).value; if (!t) return toast('Pick a time');
    st.postAt = `${ev.date && ev.date >= today() ? ev.date : today()}T${t}`; if (st.status !== 'done') st.status = 'scheduled'; save();
    postReminder(ev, st); route();
  };
  $('#postNow', v).onclick = () => { st.status = 'done'; st.postedAt = Date.now(); save(); toast('Marked posted'); go(ev.quick ? '#/social' : `#/event/${id}`); };
  const draw = () => {
    if (!cur || exporting) return;
    renderFrame(cur.ctx, slideFor(ev, st), mediaFor.get(st.id)?.el || null, assets, null, { safeGuides: $('#guides', v).checked });
    canvas.style.aspectRatio = `1080/${canvas.height}`;
  };
  cur.draw = draw;
  $('#more', v).addEventListener('toggle', (e) => { moreOpen = e.target.open; });

  bind($('#more', v), st, (k) => { if (k === 'label') $('#barTitle').textContent = st.label || 'Story'; draw(); });
  $('[data-k=captionAR]', v).placeholder = ev.captionAR || 'التعليق بالعربية';
  $('[data-k=captionEN]', v).placeholder = ev.captionEN || 'Caption in English';
  $('[data-k=hashtags]', v).placeholder = ev.hashtags || '#TBZ';

  const seg = (sel, key, onSet) => {
    const box = $(sel, v);
    const mark = () => $$('button', box).forEach((b) => b.classList.toggle('on', b.dataset.v === st[key]));
    $$('button', box).forEach((b) => (b.onclick = () => { st[key] = b.dataset.v; onSet?.(b.dataset.v); save(); mark(); draw(); }));
    mark();
  };
  seg('#kind', 'kind', (k) => {
    if (k === 'speaker') { st.template = 'speaker'; if (st.format === 'story') st.format = 'reel'; }
    else if (st.template === 'speaker') st.template = 'caption';
    save(); route();
  });
  seg('#fmt', 'format', () => updateMake());
  seg('#lang', 'lang');

  const layouts = () => {
    $('#layouts', v).innerHTML = Object.entries(TEMPLATES).map(([k, t]) => `<button data-v="${k}" class="${k === st.template ? 'on' : ''}">${t.label}<small>${t.hint}</small></button>`).join('');
    $$('#layouts button', v).forEach((b) => (b.onclick = () => { st.template = b.dataset.v; save(); layouts(); fields(); people(); draw(); }));
  };
  const fields = () => {
    const d = defaultsFor(ev, st);
    const list = TEXT_FIELDS[st.template] || [];
    // Default view: only the main text. Secondary lines live under "Small line" etc. but stay short.
    $('#fields', v).innerHTML = list.map(([k, label], i) => `<div class="field" ${i > 0 ? 'data-secondary' : ''}><div class="label">${label}</div><div class="pair">
      <textarea dir="rtl" rows="2" data-k="${k}AR" placeholder="${esc(d[k + 'AR'] || 'بالعربية')}"></textarea>
      <textarea rows="2" data-k="${k}EN" placeholder="${esc(d[k + 'EN'] || 'In English')}"></textarea></div></div>`).join('')
      + (list.length ? '<div class="hint">Grey text comes from the event. Type to change it for this story only.</div>' : '');
    bind($('#fields', v), st, () => draw());
  };
  // Who's in this: picked people are added to the event and tagged on this story; for a name card, the first pick is the speaker.
  const inClip = () => {
    const ids = [...new Set([st.speakerId, ...st.people].filter(Boolean))];
    $('#inClip', v).innerHTML = ids.map((i) => spById(ev, i)).filter(Boolean).map((p) => `<button data-x="${p.id}" class="on${p.student && consentOf(p) && consentOf(p) !== 'public' ? ' nocons' : ''}">${esc(p.nameEN || p.nameAR || 'Unnamed')}${p.id === st.speakerId ? ' · speaker' : ''} ✕<small>${esc(p.roleEN || '')}${p.student && consentOf(p) ? ' · ' + CONSENT[consentOf(p)].en : ''}</small></button>`).join('')
      || '<span class="hint" style="margin:0">Nobody picked. Optional for coverage; needed for a speaker.</span>';
    $$('#inClip button', v).forEach((b) => (b.onclick = () => {
      const x = b.dataset.x; st.people = st.people.filter((i) => i !== x); if (st.speakerId === x) st.speakerId = null;
      save(); inClip(); people(); draw(); refreshPicker?.();
    }));
  };
  let refreshPicker = null;
  let whoKind = null;
  const whoSeg = () => {
    $$('#whoKind button', v).forEach((b) => b.classList.toggle('on', b.dataset.v === whoKind));
    $$('#whoKind button', v).forEach((b) => (b.onclick = () => {
      whoKind = whoKind === b.dataset.v ? null : b.dataset.v; whoSeg();
      const box = $('#whoPicker', v);
      if (whoKind === null) { box.innerHTML = ''; refreshPicker = null; return; }
      const tagged = (p) => { const sp = ev.speakers.find((x) => x.listId === p.id); return !!sp && (st.people.includes(sp.id) || st.speakerId === sp.id); };
      const open = () => personPicker(box, (p, list) => {
        const sp = personFromList(ev, p, list);
        if (tagged(p)) { st.people = st.people.filter((i) => i !== sp.id); if (st.speakerId === sp.id) st.speakerId = null; }
        else if (needsSpeaker() && !st.speakerId) st.speakerId = sp.id;
        else st.people = [...new Set([...st.people, sp.id])];
        save(); inClip(); people(); draw();
      }, { kind: whoKind, isPicked: tagged });
      refreshPicker = open; open();
    }));
  };
  const needsSpeaker = () => st.kind === 'speaker' || st.template === 'speaker' || st.template === 'quote';
  const people = () => {
    const showsName = needsSpeaker();
    const opts = ev.speakers.map((s) => `<option value="${s.id}" ${s.id === st.speakerId ? 'selected' : ''}>${esc(s.nameEN || s.nameAR || 'Unnamed')}${s.roleEN ? ' · ' + esc(s.roleEN) : ''}</option>`).join('');
    const check = peopleToCheck(ev, st);
    const nc = noConsentIn(ev, st);
    $('#people', v).innerHTML = `
      ${nc.length ? `<div class="verify offline"><div class="label">No consent for public posts</div>${nc.map((p) => `<div class="hint" style="margin:4px 0 0"><b>${esc(p.nameEN || p.nameAR)}</b>: ${CONSENT[consentOf(p)].long}.</div>`).join('')}
        <div class="hint" style="margin:6px 0 0">Remove them from this piece (✕ above), or film without them. <a href="#/consent">Consent by class</a></div></div>` : ''}
      ${showsName ? `<div class="field"><div class="label">${st.template === 'quote' && st.kind !== 'speaker' ? 'Quote by' : 'Speaker'}</div>
        <select id="spSel"><option value="">Choose…</option>${opts}</select>
        <a href="#/event/${ev.id}/speakers/${st.id}" style="display:block;margin-top:8px;font-size:15px">Add or edit people</a></div>` : ''}
      ${check.length ? `<div class="verify"><div class="label">Check before posting</div><div class="hint" style="margin:0">Name and position, in both languages.</div>
        ${check.map((p) => `<label><input type="checkbox" data-v="${p.id}" ${p.verified ? 'checked' : ''}><span><span dir="rtl">${esc(p.nameAR || '— الاسم ناقص')} · ${esc(p.roleAR || '— المنصب ناقص')}</span><br>${esc(p.nameEN || '— name missing')} · ${esc(p.roleEN || '— position missing')}</span></label>
          ${!(p.nameAR && p.nameEN && p.roleAR && p.roleEN) ? `<div class="pair fix" data-p="${p.id}">${[['nameAR', 'الاسم بالعربية', 'rtl'], ['roleAR', 'المنصب بالعربية', 'rtl'], ['nameEN', 'Name in English', 'ltr'], ['roleEN', 'Position in English', 'ltr']].filter(([k]) => !p[k]).map(([k, ph, d]) => `<input type="text" dir="${d}" data-f="${k}" placeholder="${ph}">`).join('')}</div>` : ''}`).join('')}</div>` : ''}`;
    $('#tags', v).innerHTML = ev.speakers.filter((s) => !(showsName && s.id === st.speakerId))
      .map((s) => `<button data-id="${s.id}" class="${st.people.includes(s.id) ? 'on' : ''}">${esc(s.nameEN || s.nameAR || 'Unnamed')}<small>${esc(s.roleEN || '')}</small></button>`).join('') || '<span class="hint" style="margin:0">Nobody listed yet.</span>';
    $('#spSel', v)?.addEventListener('change', (e) => { st.speakerId = e.target.value || null; st.people = st.people.filter((x) => x !== st.speakerId); save(); people(); inClip(); draw(); });
    $$('.fix', v).forEach((row) => {
      const p = spById(ev, row.dataset.p);
      $$('input', row).forEach((inp) => (inp.onchange = () => { p[inp.dataset.f] = inp.value.trim(); save(); draw(); if (p.nameAR && p.nameEN && p.roleAR && p.roleEN) people(); }));
    });
    $$('#tags button', v).forEach((b) => (b.onclick = () => { const i = b.dataset.id; st.people = st.people.includes(i) ? st.people.filter((x) => x !== i) : [...st.people, i]; save(); people(); inClip(); }));
    $$('.verify input[type=checkbox]', v).forEach((c) => (c.onchange = () => {
      const p = spById(ev, c.dataset.v);
      if (c.checked && !(p.nameAR && p.nameEN && p.roleAR && p.roleEN)) { c.checked = false; toast('Name or position is missing in one language. Tap “Add or edit people”.'); return; }
      p.verified = c.checked; save(); updateMake();
    }));
    updateMake();
  };
  const updateMake = () => {
    const r = blockReason(ev, st);
    const md = mediaFor.get(st.id);
    $('#make', v).textContent = `Make ${FORMATS[st.format]?.label.toLowerCase() || 'story'}${md?.kind === 'video' ? ' video' : ''}`;
    $('#make', v).disabled = $('#overlayMain', v).disabled = !!r; $('#blocked', v).textContent = r;
  };
  layouts(); fields(); people(); inClip(); whoSeg();

  // media
  const showSource = () => {
    const md = mediaFor.get(st.id);
    $('#pick', v).hidden = !!md; $('#change', v).hidden = !md;
    $('#saveOrig', v).hidden = !(md?.captured && !md.saved);
    $('#play', v).hidden = md?.kind !== 'video';
    $('#clipCard', v).hidden = !md; $('#clipVideo', v).hidden = md?.kind !== 'video';
    $('#zoom', v).value = st.view.zoom || 1; $('#posY', v).value = -(st.view.y || 0);
    if (md?.kind === 'video') setupTrim(md);
    updateMake();
  };
  const setupTrim = (md) => {
    const d = md.duration, s = $('#trimStart', v), e = $('#trimEnd', v);
    s.max = e.max = d.toFixed(1); s.value = md.trim.start; e.value = md.trim.end;
    const upd = (seek) => {
      let a = +s.value, b = +e.value;
      // Moving Start slides the whole part along, keeping its length; End changes the length.
      if (seek && document.activeElement === s) { const len = md.trim.end - md.trim.start; a = Math.min(a, Math.max(0, d - len)); b = a + len; }
      if (b - a < 1) { if (document.activeElement === s) a = Math.max(0, b - 1); else b = Math.min(d, a + 1); }
      if (b - a > 60) { if (document.activeElement === s) b = a + 60; else a = b - 60; }
      s.value = a; e.value = b; md.trim = { start: a, end: b };
      $('#trimInfo', v).textContent = `${a.toFixed(1)} s → ${b.toFixed(1)} s (${(b - a).toFixed(1)} s)${d > 60 ? ' · max 60 s per story' : ''}`;
      const len = b - a, all = Math.min(d, 60);
      $$('#clipLen button', v).forEach((x) => x.classList.toggle('on', +x.dataset.v ? Math.abs(+x.dataset.v - len) < 0.05 : Math.abs(len - all) < 0.05));
      animMark();
      if (seek && !cur.playing) { md.el.currentTime = a; md.el.addEventListener('seeked', draw, { once: true }); }
    };
    s.oninput = e.oninput = () => upd(true);
    // Length buttons keep the start and set the end; near the end of the clip they move the start back.
    $$('#clipLen button', v).forEach((x) => (x.onclick = () => {
      const want = +x.dataset.v ? Math.min(+x.dataset.v, d) : Math.min(d, 60);
      let a = +x.dataset.v ? +s.value : 0; if (a + want > d) a = Math.max(0, d - want);
      s.value = a; e.value = a + want; st.clipLen = +x.dataset.v; save(); upd(true);
    }));
    $('#startHere', v).onclick = () => {
      const len = +e.value - +s.value, a = Math.min(md.el.currentTime, Math.max(0, d - 1));
      stop(); s.value = a; e.value = Math.min(d, a + len); upd(true); toast(`Starts at ${a.toFixed(1)} s`);
    };
    upd(false);
  };
  const animMark = () => {
    const md = mediaFor.get(st.id), len = md?.kind === 'video' ? md.trim.end - md.trim.start : 0;
    const on = !slideFor(ev, st).noAnim;
    $('#animOn', v).checked = on;
    $('#animHint', v).textContent = !on ? 'Text stays still for the whole clip.' : len < MIN_ANIM_DUR ? `This clip is under ${MIN_ANIM_DUR} s, so the text stays still.` : '1 s in, stays on screen, 1 s out.';
  };
  $('#animOn', v).onchange = (e) => { st.anim = e.target.checked; save(); animMark(); if (!cur.playing) draw(); };
  const soundMark = () => $$('#sound button', v).forEach((b) => b.classList.toggle('on', b.dataset.v === (st.sound || 'on')));
  $$('#sound button', v).forEach((b) => (b.onclick = () => { st.sound = b.dataset.v; save(); soundMark(); const md = mediaFor.get(st.id); if (md && cur.playing) setLevel(md.el, true); }));
  soundMark();
  const loadFile = async (file, captured) => {
    stop();
    const old = mediaFor.get(st.id);
    if (old) { URL.revokeObjectURL(old.url); if (old.kind === 'video') old.el.remove(); mediaFor.delete(st.id); }
    const url = URL.createObjectURL(file);
    $('#pick', v).hidden = true; $('#loading', v).hidden = false; $('#loading .spinner', v).hidden = false; $('#vlog', v).textContent = '';
    $('#loadingText', v).textContent = file.type.startsWith('video/') ? `Opening the video (${(file.size / 1048576).toFixed(0)} MB)…` : 'Opening the photo…';
    try {
      if (file.type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(file.name)) {
        $('#vlog', v).textContent = `${file.type || 'no type'} · ${file.name}`;
        const el = await openVideo(url, $('#vbox', v), (m) => { const l = $('#vlog', v); if (l) l.textContent += '\n' + m; });
        mediaFor.set(st.id, { kind: 'video', el, url, file, captured, duration: el.duration, trim: { start: 0, end: Math.min(el.duration, st.clipLen || 60) } });
      } else {
        const img = await loadImg(url); if (!img) throw new Error('Could not open this photo');
        mediaFor.set(st.id, { kind: 'image', el: img, url, file, captured });
      }
    } catch (err) {
      URL.revokeObjectURL(url); showSource();
      // Keep the step log on screen so it can be reported.
      $('#loading .spinner', v).hidden = true;
      $('#loadingText', v).textContent = err.message + '. Try again, or use “Make text overlay only” under More options.'; return;
    }
    $('#loading', v).hidden = true;
    if (st.template === 'card') { st.template = st.kind === 'speaker' ? 'speaker' : 'caption'; layouts(); fields(); }
    st.view = { zoom: 1, x: 0, y: 0 }; save();
    showSource(); draw();
  };
  $$('input[type=file]', v).forEach((inp) => (inp.onchange = () => { const file = inp.files[0]; inp.value = ''; if (file) loadFile(file, inp.hasAttribute('data-capture')); }));
  if (!mediaFor.get(st.id) && st.mediaRef) mediaGet('or_' + st.mediaRef).then((bl) => { if (bl && !mediaFor.get(st.id) && cur?.st === st) loadFile(new File([bl], bl.name || 'media', { type: bl.type }), false); });
  $('#change', v).onclick = () => { if (jobs.get(st.id)?.state === 'run') return toast('Wait until the video is made'); stop(); $('#pick', v).hidden = false; $('#change', v).hidden = true; $('#pick', v).scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  $('#guides', v).onchange = draw;
  $('#saveOrigBtn', v).onclick = async () => {
    const md = mediaFor.get(st.id); if (!md?.file) return;
    try { await navigator.share({ files: [md.file] }); md.saved = true; showSource(); }
    catch (e) { if (e.name !== 'AbortError') toast('Could not open Save. Press and hold the preview later, or film with the Camera app.', 5000); }
  };
  // Dragging only in framing mode, so scrolling past the preview never moves the photo.
  const framingOn = () => $('#framing', v).checked;
  $('#framing', v).onchange = () => { canvas.style.touchAction = framingOn() ? 'none' : 'pan-y'; };
  canvas.style.touchAction = 'pan-y';
  $('#zoom', v).oninput = (e) => { st.view.zoom = +e.target.value; save(); if (!cur.playing) draw(); };
  // Slider right = picture moves up (shows more of the bottom), like dragging up.
  $('#posY', v).oninput = (e) => { st.view.y = -+e.target.value; save(); if (!cur.playing) draw(); };
  $('#frameReset', v).onclick = () => { st.view = { zoom: 1, x: 0, y: 0 }; save(); $('#zoom', v).value = 1; $('#posY', v).value = 0; if (!cur.playing) draw(); };

  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { if (!framingOn() || !mediaFor.get(st.id)) return; drag = { x: e.clientX, y: e.clientY, vx: st.view.x, vy: st.view.y }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return; const k = 1080 / canvas.getBoundingClientRect().width;
    // view.x / view.y run from -1 to 1 (edge to edge of the overflow).
    st.view.x = clamp(drag.vx + (e.clientX - drag.x) * k / 540, -1, 1); st.view.y = clamp(drag.vy + (e.clientY - drag.y) * k / 960, -1, 1);
    if (!cur.playing) draw();
  });
  const endDrag = () => { if (drag) { drag = null; save(); $('#posY', v).value = -(st.view.y || 0); } };
  canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);

  const loop = () => {
    const md = mediaFor.get(st.id);
    if (!cur?.playing || !md) return;
    if (md.el.currentTime >= md.trim.end) md.el.currentTime = md.trim.start;
    renderFrame(cur.ctx, { ...slideFor(ev, st), dur: md.trim.end - md.trim.start }, md.el, assets, md.el.currentTime - md.trim.start, { safeGuides: $('#guides', v).checked });
    requestAnimationFrame(loop);
  };
  // Preview plays the chosen sound level through the speaker.
  const setLevel = (el, hear) => {
    const g = audioGraphs.get(el), lv = SOUND_LEVEL[st.sound || 'on'];
    if (g) { g.gain.gain.value = lv; g.monitor.gain.value = hear ? 1 : 0; el.muted = !hear; }
    else el.muted = !hear || lv === 0;
  };
  const stop = () => { const md = mediaFor.get(st.id); if (md?.kind === 'video') { md.el.pause(); setLevel(md.el, false); } if (cur) cur.playing = false; $('#play', v).textContent = '▶︎ Play'; };
  $('#play', v).onclick = () => {
    const md = mediaFor.get(st.id); if (md?.kind !== 'video') return;
    if (jobs.get(st.id)?.state === 'run') return toast('The video is being made; preview after it finishes');
    if (cur.playing) { stop(); draw(); return; }
    audioFor(md.el)?.ac.resume(); setLevel(md.el, true);
    if (md.el.currentTime < md.trim.start || md.el.currentTime >= md.trim.end) md.el.currentTime = md.trim.start;
    md.el.play().then(() => { cur.playing = true; $('#play', v).textContent = '❚❚ Pause'; loop(); }).catch(() => toast('Tap again to play'));
  };

  wireAI(v, { id: 'say', obj: st, key: 'aiNote', optional: true }, (text) => storyPrompt(ev, st, text), (o) => {
    let n = 0; for (const k of TEXT_KEYS) if (o[k]) { st[k] = String(o[k]).trim(); n++; }
    if (o.hashtags) st.hashtags = tags(o.hashtags);
    if (!n) throw new Error('No text in that answer'); return 'Text written ✓';
  });

  $('#make', v).onclick = () => makeStory(ev, st);
  if (hqSupported() && !HQ_AUDIO) $('#hqAudioNote', v).textContent = ' This iPhone can’t add sound to it yet: with sound on, the quick export is used; with No sound, high quality.';
  $('#quickExport', v).onchange = (e) => { db.prefs.quickExport = e.target.checked; save(); };
  if ($('#hqOpen', v)) $('#hqOpen', v).onclick = () => { const j = jobs.get(st.id); j.seen = true; jobPill(); openJob(j); };
  $('#overlay', v).onclick = $('#overlayMain', v).onclick = () => makeOverlay(ev, st);
  $('#delStory', v).onclick = () => { if (confirm('Delete this story from the plan?')) { ev.stories = ev.stories.filter((s) => s.id !== st.id); mediaFor.delete(st.id); save(); go(`#/event/${ev.id}`); } };

  showSource(); draw();
  leave = () => { stop(); cur = null; };
}

// ================= making the file =================
function pickMime() {
  const opts = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  return opts.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}
function fileBase(ev, st) {
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
  const d = new Date();
  return [slug(ev.titleEN) || 'tbz', slug(st.label) || st.template, `${d.getHours()}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`].join('-');
}
const SOUND_LEVEL = { on: 1, low: 0.35, off: 0 };
const audioGraphs = new WeakMap(); // createMediaElementSource can run only once per element
let audioCtx = null;
function audioFor(video) {
  if (audioGraphs.has(video)) return audioGraphs.get(video);
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
  try {
    audioCtx ||= new AC();
    const src = audioCtx.createMediaElementSource(video), dest = audioCtx.createMediaStreamDestination();
    const gain = audioCtx.createGain(), monitor = audioCtx.createGain(); monitor.gain.value = 0;
    src.connect(gain); gain.connect(dest); gain.connect(monitor); monitor.connect(audioCtx.destination);
    const g = { ac: audioCtx, dest, gain, monitor }; audioGraphs.set(video, g); return g;
  } catch { return null; }
}
function openSheet() { $('#sheet').hidden = false; $('#progress').hidden = false; $('#result').hidden = true; $('#closeSheet').hidden = true; setProgress('Preparing…', 0, ''); }
function setProgress(label, f, hint) { $('#progressLabel').textContent = label; $('#progressBar').style.width = Math.round(clamp(f, 0, 1) * 100) + '%'; if (hint != null) $('#progressHint').textContent = hint; }

function makeStory(ev, st) {
  if (exporting || !cur) return;
  const r = blockReason(ev, st); if (r) return toast(r);
  const md = mediaFor.get(st.id);
  // High quality needs an audio encoder unless the sound is off; decided now, inside the tap.
  if (md?.kind === 'video' && hqSupported() && !db.prefs.quickExport && (HQ_AUDIO || SOUND_LEVEL[st.sound || 'on'] === 0)) return startHQ(ev, st, md);
  openSheet(); exporting = true;
  let started = null;
  if (md?.kind === 'video') {
    // Start playback right inside the tap: iPhone only plays sound that a tap started.
    const v = md.el; v.pause(); cur.playing = false;
    const graph = audioFor(v); graph?.ac.resume();
    if (graph) { graph.gain.gain.value = SOUND_LEVEL[st.sound || 'on']; graph.monitor.gain.value = 0; }
    v.currentTime = md.trim.start; v.muted = false;
    started = v.play();
  }
  (async () => {
    try {
      const slide = { ...slideFor(ev, st), dur: md?.kind === 'video' ? md.trim.end - md.trim.start : 0 };
      if (md?.kind === 'video') await exportVideo(ev, st, slide, md, started);
      else {
        setProgress('Making the image…', 0.5, '');
        renderFrame(cur.ctx, slide, md?.el || null, assets, null);
        const blob = await new Promise((res) => cur.canvas.toBlob(res, 'image/jpeg', 0.93));
        showResult(ev, st, new File([blob], fileBase(ev, st) + '.jpg', { type: 'image/jpeg' }));
      }
    } catch (err) {
      console.error(err);
      if (md?.kind === 'video') { md.el.pause(); md.el.muted = true; }
      setProgress('Could not make the video: ' + (err.message || err), 0, 'Close and try again. If it keeps failing, use “Make text overlay only (PNG)” under More options and add the video in Instagram.');
    } finally {
      exporting = false; $('#closeSheet').hidden = false; cur?.draw();
    }
  })();
}

async function exportVideo(ev, st, slide, md, started) {
  const mime = pickMime();
  if (!mime || !cur.canvas.captureStream) throw new Error('this browser cannot record video (update iOS)');
  const v = md.el, { start, end } = md.trim, total = end - start;
  setProgress('Starting…', 0, 'The video plays through once while it is recorded, so this takes as long as the clip.');
  try { await started; } catch (e) { throw new Error('the video would not play (' + e.name + ')'); }
  const graph = st.sound === 'off' ? null : audioGraphs.get(v);
  const vStream = cur.canvas.captureStream(30);
  const tracks = [...vStream.getVideoTracks(), ...(graph ? graph.dest.stream.getAudioTracks() : [])];
  const rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mime, videoBitsPerSecond: 16_000_000, audioBitsPerSecond: 192_000 });
  const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((res) => (rec.onstop = res));
  renderFrame(cur.ctx, slide, v, assets, Math.max(0, v.currentTime - start));
  rec.start(1000);
  await new Promise((res, rej) => {
    let lastT = -1, lastMove = performance.now();
    const tick = () => {
      const t = v.currentTime - start;
      renderFrame(cur.ctx, slide, v, assets, Math.max(0, t));
      setProgress(`Recording… ${clamp(t, 0, total).toFixed(0)} of ${total.toFixed(0)} s`, t / total, 'Keep this screen open and the phone unlocked until it finishes.');
      if (v.currentTime >= end || v.ended) return res();
      if (v.currentTime !== lastT) { lastT = v.currentTime; lastMove = performance.now(); }
      else if (performance.now() - lastMove > 8000) return rej(new Error('the video stopped playing'));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  v.pause(); v.muted = true;
  setProgress('Finishing the file…', 1, '');
  rec.stop(); await stopped;
  vStream.getTracks().forEach((t) => t.stop());
  const type = mime.split(';')[0];
  const blob = new Blob(chunks, { type });
  if (!blob.size) throw new Error('the recording came out empty');
  showResult(ev, st, new File([blob], fileBase(ev, st) + (type === 'video/mp4' ? '.mp4' : '.webm'), { type }));
}

// ---------- high-quality video in the background ----------
// One job per story. The video is made frame by frame while you keep using the app; a pill at
// the bottom shows progress and turns into “Video ready” (plus a notification if allowed).
let HQ_AUDIO = false; hqAudioSupported().then((ok) => (HQ_AUDIO = ok));
const jobs = new Map(); // story id -> { ev, st, state: 'run'|'done'|'fail', p, file, err }
function jobPill() {
  let el = $('#jobPill');
  if (!el) { el = document.createElement('button'); el.id = 'jobPill'; el.className = 'job-pill'; document.body.appendChild(el); el.onclick = jobPillTap; }
  const all = [...jobs.values()], run = all.filter((j) => j.state === 'run'), done = all.filter((j) => j.state === 'done' && !j.seen), fail = all.filter((j) => j.state === 'fail' && !j.seen);
  el.hidden = !run.length && !done.length && !fail.length;
  el.classList.toggle('ok', !run.length && !!done.length); el.classList.toggle('bad', !run.length && !done.length && !!fail.length);
  el.textContent = run.length ? `⏳ Making ${run.length > 1 ? run.length + ' videos' : 'video'} in high quality… ${Math.round(run[0].p * 100)}%`
    : done.length ? `✅ ${done.length > 1 ? done.length + ' videos' : 'Video'} ready · tap to open` : `⚠️ Video failed · tap for details`;
}
function jobPillTap() {
  const j = [...jobs.values()].find((x) => x.state === 'done' && !x.seen) || [...jobs.values()].find((x) => x.state === 'fail' && !x.seen) || [...jobs.values()].find((x) => x.state === 'run');
  if (!j) return;
  go(j.ev.quick ? '#/social' : `#/event/${j.ev.id}/story/${j.st.id}`);
  if (j.state === 'run') return;
  j.seen = true; jobPill();
  setTimeout(() => openJob(j), 300);
}
function openJob(j) {
  openSheet();
  if (j.state === 'done') showResult(j.ev, j.st, j.file);
  else setProgress('Could not make the video: ' + j.err, 0, 'Tap Make again. If it keeps failing, turn on “Quick export” under More options, or use Text only (PNG).');
  $('#closeSheet').hidden = false;
}
async function notifyReady(j) {
  if (document.visibilityState === 'visible' || !('Notification' in window) || Notification.permission !== 'granted') return;
  try { (await navigator.serviceWorker?.ready)?.showNotification('Video ready', { body: j.st.label || 'Your story', tag: 'job-' + j.st.id, icon: 'icons/icon-192.png', data: { url: `#/event/${j.ev.id}/story/${j.st.id}` } }); } catch {}
}
async function startHQ(ev, st, md) {
  if (jobs.get(st.id)?.state === 'run') return toast('Already making this video');
  // Ask once, inside the tap (iPhone: only for the app added to the Home Screen).
  if ('Notification' in window && Notification.permission === 'default') { try { Notification.requestPermission(); } catch {} }
  if (cur?.st === st) { md.el.pause(); cur.playing = false; }
  const level = SOUND_LEVEL[st.sound || 'on'];
  const j = { ev, st, state: 'run', p: 0 }; jobs.set(st.id, j); jobPill();
  toast('Making it in high quality. Keep using the app; you’ll see “Video ready” at the bottom.', 4000);
  const { start, end } = md.trim, slide = { ...slideFor(ev, st), dur: end - start };
  try {
    const blob = await encodeClip({
      video: md.el, file: md.file, start, end, level,
      draw: (ctx, video, t) => renderFrame(ctx, slide, video, assets, t),
      onProgress: (p) => { j.p = p; jobPill(); },
    });
    j.file = new File([blob], fileBase(ev, st) + '.mp4', { type: 'video/mp4' }); j.state = 'done';
    notifyReady(j);
    if (cur?.st === st && $('#sheet').hidden) { j.seen = true; openJob(j); }
  } catch (err) {
    console.error(err);
    j.state = 'fail'; j.err = err.message || String(err);
  } finally { jobPill(); cur?.draw?.(); }
}

// Text overlay: the text and design on a see-through background, no footage. The video is
// posted from Photos untouched (full quality) and the overlay goes on top in Instagram or Edits.
function overlayCanvas(ev, st) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
  renderFrame(c.getContext('2d'), slideFor(ev, st), null, assets, null, { transparent: true });
  return c;
}
// Crop to the visible text (plus a margin), so a pasted sticker is easy to place.
function trimCanvas(c, pad = 24) {
  const { width: w, height: h } = c, d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return c;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height); return o;
}
const pngOf = (c) => new Promise((res) => c.toBlob(res, 'image/png'));
async function makeOverlay(ev, st) {
  const r = blockReason(ev, st); if (r) return toast(r);
  openSheet(); setProgress('Making the overlay…', 0.5, '');
  const c = overlayCanvas(ev, st);
  const [full, sticker] = await Promise.all([pngOf(c), pngOf(trimCanvas(c))]);
  showResult(ev, st, new File([full], fileBase(ev, st) + '-overlay.png', { type: 'image/png' }), true);
  lastResult.sticker = sticker;
  $('#closeSheet').hidden = false;
}
// Event page: overlays for every story at once, saved to Photos in one go.
async function makeOverlaysAll(ev) {
  const sts = ev.stories.filter((s) => s.format !== 'carousel' && !blockReason(ev, s));
  if (!sts.length) return toast('No stories ready (check names and consent first)');
  openSheet(); const files = [];
  for (const [i, s] of sts.entries()) {
    setProgress(`Making overlay ${i + 1} of ${sts.length}…`, i / sts.length, '');
    files.push(new File([await pngOf(overlayCanvas(ev, s))], `${String(i + 1).padStart(2, '0')}-${fileBase(ev, s)}-overlay.png`, { type: 'image/png' }));
    await new Promise((res) => setTimeout(res, 0));
  }
  showResult(ev, sts[0], files[0], true, files);
  $('#copyImage').hidden = true; $('#markDone').hidden = true;
  $('#shareHint').innerHTML = `${files.length} overlays, numbered in story order. Tap <b>Save or share overlays</b>, then <b>Save ${files.length} Images</b>. In Instagram or Edits, add each video from Photos and put its overlay on top. To paste one as a sticker instead, open that story here and tap <b>Text only (PNG)</b>, then <b>Copy overlay</b>.`;
  $('#shareBtn').textContent = 'Save or share overlays';
  $('#closeSheet').hidden = false;
}

function captionFor(ev, st) {
  return [st.captionAR || ev.captionAR, st.captionEN || ev.captionEN, st.hashtags || ev.hashtags].filter(Boolean).join('\n\n');
}
function showResult(ev, st, file, overlay = false, files = null) {
  if (lastResult) URL.revokeObjectURL(lastResult.url);
  const url = URL.createObjectURL(file);
  lastResult = { file, files: files || [file], url, ev, st, overlay };
  const kind = FORMATS[st.format]?.label || 'Story';
  $('#shareErr').textContent = '';
  $('#shareBtn').textContent = overlay ? 'Save or share overlay' : 'Send to Instagram';
  $('#copyImage').hidden = !overlay; $('#markDone').hidden = false;
  $('#shareHint').innerHTML = overlay
    ? '<b>Instagram story:</b> 1. Start a story with your video from Photos (posted at full quality). 2. Come back, tap <b>Copy overlay</b>. 3. In Instagram, press and hold the screen, tap <b>Paste</b> (or the sticker pop-up), then drag the text into place.<br><b>Edits or a Reel:</b> tap <b>Save or share overlay</b>, <b>Save Image</b>, then add it in Edits as an overlay on the video; it is full-screen, so it lines up by itself.'
    : `In the list that opens, tap <b>Instagram</b>, then <b>${kind}</b>. If Instagram isn't listed, tap <b>${file.type.startsWith('video/') ? 'Save Video' : 'Save Image'}</b>, then open Instagram and pick it from your recents.${st.format !== 'story' ? ' Copy the caption first.' : ''}`;
  $('#progress').hidden = true; $('#result').hidden = false;
  if (files && files.length > 1) $('#shareHint').innerHTML = `${files.length} slides, in order. In the list that opens, tap <b>Instagram</b>, then <b>Feed</b>; or <b>Save ${files.length} Images</b> and pick them in Instagram. Copy the caption first.`;
  $('#resultMedia').innerHTML = files && files.length > 1
    ? `<div style="display:flex;gap:8px;overflow-x:auto">${files.map((f) => `<img src="${URL.createObjectURL(f)}" style="height:40vh">`).join('')}</div>`
    : file.type.startsWith('video/') ? `<video src="${url}" controls playsinline loop></video>` : `<img src="${url}" alt="Preview">`;
  $('#markDone').textContent = st.status === 'done' ? 'Posted ✓ (back to event)' : 'Mark as posted ✓';
}
$('#shareBtn').addEventListener('click', async () => {
  if (!lastResult) return;
  const data = { files: lastResult.files };
  if (navigator.canShare && navigator.canShare(data)) {
    try { await navigator.share(data); $('#shareErr').textContent = ''; }
    catch (e) { if (e.name !== 'AbortError') $('#shareErr').textContent = `Sharing failed (${e.name}: ${e.message}). Press and hold the preview and choose Save, then open Instagram.`; }
  } else $('#shareErr').textContent = 'This browser can’t share files. Press and hold the preview and choose Save, then open Instagram.';
});
$('#copyImage').addEventListener('click', async () => {
  if (!lastResult) return;
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': lastResult.sticker || lastResult.file })]); toast('Overlay copied. Now open Instagram and paste.'); }
  catch { toast('Could not copy. Press and hold the preview, then Copy.'); }
});
$('#copyCaption').addEventListener('click', async () => {
  if (!lastResult) return;
  const t = captionFor(lastResult.ev, lastResult.st); if (!t) return toast('No caption yet. Add one under More options or in the event details.');
  toast((await copyText(t)) ? 'Caption copied' : 'Could not copy');
});
$('#markDone').addEventListener('click', () => {
  if (!lastResult) return;
  lastResult.st.status = 'done'; save();
  $('#sheet').hidden = true; go(lastResult.ev.quick ? '#/social' : `#/event/${lastResult.ev.id}`);
});
$('#closeSheet').addEventListener('click', () => { if (!exporting) $('#sheet').hidden = true; });

// Brand element in each look's accent colour (official SVG from the brand guide).
let elementSvg = null;
async function ensureElements() {
  assets.elements ||= new Map();
  try { elementSvg ||= await (await fetch('assets/brand-element.svg')).text(); } catch { return; }
  const colours = [...new Set(allLooks().map((l) => l.accent))].filter((c) => !assets.elements.has(c));
  await Promise.all(colours.map(async (c) => {
    // Big render size so the thin line stays crisp when zoomed; stroke kept thin per the guide.
    const svg = elementSvg.replace('<svg ', '<svg width="1892" height="1625" ').replace(/#bc9a60/gi, c).replace(/stroke-width:\s*\.76px/, 'stroke-width: 1.3px');
    const img = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
    if (img) assets.elements.set(c, img);
  }));
}

// ================= certificates =================
// One locked design (cert.js), two frames: School (TBZ) and Official (QF). Campaigns hold the occasion and recipients;
// every certificate issued is logged to the Certificate Register in Drive (through the people feed) for reports.
db.certs ||= { campaigns: [], queue: [] };
db.prefs.signers ||= [];
const CERT_ASSETS = {};
async function certAssets() {
  if (!CERT_ASSETS.qf) [CERT_ASSETS.lockup, CERT_ASSETS.disc, CERT_ASSETS.qf] = await Promise.all([loadImg('assets/logo-color.png'), loadImg('assets/logo-disc.png'), loadImg('assets/qf-logo.png')]);
  CERT_ASSETS.sigs ||= new Map();
  for (const g of db.prefs.signers) if (!CERT_ASSETS.sigs.has(g.id)) { const b = await sigGet(g.id); CERT_ASSETS.sigs.set(g.id, b ? await loadImg(URL.createObjectURL(b)) : null); }
  return CERT_ASSETS;
}
const campById = (id) => db.certs.campaigns.find((c) => c.id === id);
function newCampaign(type) {
  const T = CERT_TYPES[type] || CERT_TYPES.custom;
  return {
    id: uid('c'), type, frame: T.frame, lang: 'both', created: Date.now(), date: new Date().toISOString().slice(0, 10),
    titleEN: T.titleEN, titleAR: T.titleAR, hero: !!T.hero, leadEN: T.leadEN, leadAR: T.leadAR, reasonLeadEN: T.reasonEN, reasonLeadAR: T.reasonAR,
    phraseEN: T.phraseEN || '', phraseAR: T.phraseAR || '', occasionEN: '', occasionAR: '', positionEN: '', positionAR: '', reasonEN: '', reasonAR: '',
    signerIds: db.prefs.signers.slice(0, 1).map((g) => g.id), recipients: [], issued: [],
  };
}
const fmtCertDate = (iso) => { const [y, m, d] = String(iso || '').split('-'); return d ? `${d}/${m}/${y}` : ''; };
const gradeLine = (p) => { const r = studentRole(p); return { lineEN: r.roleEN.replace(/ student$/, '').replace(/^Student$/, ''), lineAR: r.roleAR }; };
function recipientFrom(p, list, kind) {
  if (kind === 'parent') {
    const g = gradeLine(p);
    return { id: uid('r'), kind: 'parent', listId: p.id, childEN: p.nameEN, childAR: p.nameAR, nameEN: '', nameAR: '', lineEN: g.lineEN, lineAR: g.lineAR, grade: p.grade, section: p.section };
  }
  if (listKind(list) === 'students') return { id: uid('r'), kind: 'student', listId: p.id, nameEN: p.nameEN, nameAR: p.nameAR, ...gradeLine(p), grade: p.grade, section: p.section };
  return { id: uid('r'), kind: 'staff', listId: p.id, nameEN: p.nameEN, nameAR: p.nameAR, lineEN: p.roleEN, lineAR: p.roleAR, email: p.email };
}
// What is printed for one person: the campaign, then anything set for this person.
function certFor(c, r, serial = '') {
  const pick = (k) => (r[k] != null && r[k] !== '' ? r[k] : c[k]);
  let nameEN = r.nameEN, nameAR = r.nameAR, lineEN = r.lineEN, lineAR = r.lineAR;
  if (r.kind === 'parent') {
    if (!nameEN && !nameAR) { nameEN = r.childEN ? `Parent of ${r.childEN}` : ''; nameAR = r.childAR ? `ولي أمر ${r.childAR}` : ''; }
    else { lineEN = [r.childEN && `Parent of ${r.childEN}`, r.lineEN].filter(Boolean).join(' · '); lineAR = [r.childAR && `ولي أمر ${r.childAR}`, r.lineAR].filter(Boolean).join(' · '); }
  }
  const signers = c.signerIds.map((id) => db.prefs.signers.find((g) => g.id === id)).filter(Boolean).map((g) => ({ ...g, img: CERT_ASSETS.sigs?.get(g.id) || null }));
  return {
    frame: c.frame, lang: c.lang, hero: c.hero, titleEN: c.titleEN, titleAR: c.titleAR, leadEN: c.leadEN, leadAR: c.leadAR,
    occasionEN: c.occasionEN, occasionAR: c.occasionAR, nameEN, nameAR, lineEN, lineAR,
    positionEN: pick('positionEN'), positionAR: pick('positionAR'), reasonLeadEN: pick('reasonEN') ? c.reasonLeadEN : '', reasonLeadAR: pick('reasonAR') ? c.reasonLeadAR : '',
    reasonEN: pick('reasonEN'), reasonAR: pick('reasonAR'), phraseEN: c.phraseEN, phraseAR: c.phraseAR,
    date: fmtCertDate(c.date), serial, signers,
  };
}
const certSerial = (c) => `${String(new Date().getFullYear()).slice(2)}${String(new Date().getMonth() + 1).padStart(2, '0')}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase().slice(0, 5).padStart(5, '0')}`;
const recName = (r) => r.nameEN || r.nameAR || (r.kind === 'parent' ? `Parent of ${r.childEN || r.childAR}` : 'Unnamed');

// ---------- feed (the same Google script as the people lists) ----------
function feedBase() {
  const l = db.lists.find((x) => x.sourceUrl && isScript(x.sourceUrl));
  const raw = l?.sourceUrl || (db.prefs.sheetUrl ? withKey(db.prefs.sheetUrl) : '');
  if (!raw) return null;
  const u = new URL(raw); u.searchParams.delete('sheet'); u.searchParams.delete('_');
  return u;
}
async function feedGet(params) {
  const u = feedBase(); if (!u) throw new Error('Link the people feed first (People lists)');
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set('_', Date.now());
  const j = JSON.parse(await fetchJSON(u.href));
  if (j.error) throw new Error(j.error);
  return j;
}
// POST as text/plain: Google scripts accept it without a CORS preflight.
async function feedPost(body, ms = SYNC_TIMEOUT * 3) {
  const u = feedBase(); if (!u) throw new Error('Link the people feed first (People lists)');
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(u.href, { method: 'POST', body: JSON.stringify({ key: u.searchParams.get('key'), ...body }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctl.signal });
    const j = JSON.parse(await r.text());
    if (j.error) throw new Error(j.error);
    return j;
  } finally { clearTimeout(t); }
}
// ---------- Master Register (v1.26, feed v10) ----------
// One Google Sheet in Drive holds activities, requests, their files, open points and tasks. The phone keeps a copy
// for offline use; the register is the master. Claude reads and writes the same sheet.
// Merge rule per request: what changed since the last sync wins. If both changed, the phone wins for fields you
// edit here; file links always come from the register, and an empty value never wipes one there.
db.reg ||= { at: 0, url: '', sent: {}, err: '' };
db.reg.sent ||= {};
const SCHOOL_CODE = { Primary: 'TBZP', Middle: 'TBZM', 'Early Years': 'TBZP' };
const SCHOOL_NAME = { TBZP: 'Primary', TBZM: 'Middle' };
const REG_FIELDS = ['title', 'stage', 'needBy', 'amount', 'mr', 'po', 'status', 'activityId', 'school', 'type'];
const evRegId = (e) => (e ? e.regId || e.id : '');
const evByReg = (aid) => (aid ? db.events.find((e) => evRegId(e) === aid) : null);
function regReqRow(r) {
  const st = reqStage(r);
  return { id: r.id, activityId: evRegId(r.eventId ? getEvent(r.eventId) : null), school: SCHOOL_CODE[r.school] || '', type: r.type, title: r.title || '',
    stage: r.closed ? 'closed' : st[0], next: r.closed ? '' : st[1], nextOwner: reqWho(r), needBy: r.needBy || '',
    amount: String(r.amount || itemsTotal(r) || ''), folder: r.folder || '', prf: regLink(r, 'prf'), sow: regLink(r, 'sow'), form: regLink(r, 'form'),
    mr: r.mr || '', po: r.po || '', status: r.closed ? 'Closed' : 'Open' };
}
const REG_DOC = { prf: 'PRF', sow: 'Scope of Work (SOW)' };
const regLink = (r, k) => r.links?.[k] || r.docs?.[REG_DOC[k]]?.url || '';
const regKey = (row) => JSON.stringify(REG_FIELDS.map((k) => row[k] ?? ''));
const regPtRow = (r, p) => ({ id: p.id, reqId: r.id, question: ptLabel(p), who: p.who, status: p.status === 'resolved' ? 'resolved' : 'open', answer: p.answer || '' });
// Apply one register row to a request on the phone.
function regApply(r, row) {
  if (row.title) r.title = row.title;
  if (row.type && REQ_TYPES[row.type] && r.type !== row.type) r.type = row.type;
  const i = reqType(r).stages.findIndex((s) => s[0] === row.stage);
  if (row.stage === 'closed' || row.status === 'Closed') { if (!r.closed) r.closed = Date.now(); }
  else { r.closed = 0; if (i >= 0 && i !== r.stage) { r.stage = i; r.stageAt = Date.now(); } }
  ['needBy', 'mr', 'po'].forEach((k) => { if (row[k] != null && row[k] !== '') r[k] = row[k]; });
  if (row.amount) r.amount = row.amount;
  if (row.school && SCHOOL_NAME[row.school]) r.school = SCHOOL_NAME[row.school];
  const ev = evByReg(row.activityId); if (ev) r.eventId = ev.id;
}
let regBusy = null;
async function regSync({ quiet = true } = {}) {
  if (!feedBase()) { if (!quiet) toast('Link the people feed first (People lists)'); return false; }
  if (regBusy) return regBusy;
  regBusy = (async () => {
    const j = await feedGet({ action: 'register' });
    if (!j.tabs) throw new Error('The people feed needs the v10 update (see the setup doc)');
    const T = j.tabs, log = [];
    // Activities → events (matched by ID, else by same date and school, else made).
    for (const a of T.Activities || []) {
      if (evByReg(a.id)) continue;
      const d1 = (String(a.dates).match(/\d{4}-\d{2}-\d{2}/) || [''])[0], sch = SCHOOL_NAME[a.school] || '';
      const same = db.events.find((e) => !e.regId && e.date === d1 && d1 && (!sch || !e.school || e.school === sch));
      if (same) { same.regId = a.id; continue; }
      db.events.push(newEvent({ id: a.id, regId: a.id, titleEN: a.name, date: d1, school: sch, description: a.notes || '' })); log.push('event ' + a.name);
    }
    // Requests: three-way merge with what was last synced.
    const regReq = new Map((T.Requests || []).map((x) => [x.id, x]));
    for (const row of regReq.values()) {
      let r = reqById(row.id);
      if (!r) {
        r = newRequest(REQ_TYPES[row.type] ? row.type : 'general', { id: row.id });
        regApply(r, row); reqLog(r, 'From the Master Register'); db.requests.push(r); log.push('request ' + row.title);
      } else {
        const sent = db.reg.sent[r.id], mine = regKey(regReqRow(r)), theirs = regKey(row);
        const phoneChanged = sent && mine !== sent, regChanged = !sent || theirs !== sent;
        if (regChanged && !phoneChanged) regApply(r, row);
      }
      r.links = { ...(r.links || {}) };
      ['folder', 'prf', 'sow', 'form'].forEach((k) => { if (row[k]) r.links[k] = row[k]; });
      if (row.folder && !r.folder) r.folder = row.folder;
      r.outputs = (T.Outputs || []).filter((o) => o.reqId === r.id && o.link).map((o) => ({ kind: o.kind, title: o.title, link: o.link }));
    }
    // Points: new ones from the register are added; one resolved on either side is resolved on both.
    for (const p of T.Points || []) {
      const r = reqById(p.reqId); if (!r) continue;
      const mine = ptsOf(r).find((x) => x.id === p.id);
      if (!mine) ptsOf(r).push({ id: p.id, section: '', text: p.question, who: ROLES.some((x) => x[0] === p.who) ? p.who : 'other', status: p.status === 'resolved' ? 'resolved' : 'open', answer: p.answer || '', at: Date.now() });
      else if (p.status === 'resolved' && mine.status !== 'resolved') { mine.status = 'resolved'; mine.answer ||= p.answer || ''; }
    }
    // Tasks for me from the register (made by Claude or by hand in the sheet).
    for (const t of T.Tasks || []) {
      if (t.owner && t.owner !== 'me') continue;
      const mine = db.tasks.find((x) => x.id === t.id);
      if (!mine) { if (t.status !== 'done') db.tasks.push(newTask({ id: t.id, title: t.what, due: t.due || '', notes: 'From the Master Register', eventId: evByReg(t.activityId)?.id || '', fromReg: true })); }
      else if (t.status === 'done' && mine.status !== 'done') mine.status = 'done';
    }
    // Send back what changed on the phone.
    const rows = { Requests: [], Points: [], Tasks: [], Activities: [] }, acts = new Set();
    for (const r of db.requests) {
      const row = regReqRow(r), k = regKey(row);
      if (!regReq.has(r.id) || db.reg.sent[r.id] !== k) rows.Requests.push(row);
      db.reg.sent[r.id] = k;
      if (row.activityId && !(T.Activities || []).some((a) => a.id === row.activityId)) acts.add(r.eventId);
      const theirs = new Map((T.Points || []).filter((p) => p.reqId === r.id).map((p) => [p.id, p]));
      for (const p of ptsOf(r)) { const pr = regPtRow(r, p), o = theirs.get(p.id); if (!o || o.status !== pr.status || (pr.answer && o.answer !== pr.answer)) rows.Points.push(pr); }
    }
    for (const id of acts) { const e = getEvent(id); if (e) rows.Activities.push({ id: evRegId(e), name: e.titleEN || e.titleAR || '', school: SCHOOL_CODE[e.school] || '', dates: e.date || '', owner: 'PR', status: 'Active' }); }
    for (const t of T.Tasks || []) { const mine = db.tasks.find((x) => x.id === t.id); if (mine && mine.status === 'done' && t.status !== 'done') rows.Tasks.push({ id: t.id, status: 'done' }); }
    // v2.0: your decisions from Decide (task status and review, reply sent / change / not needed, playbook feedback).
    const pend = JSON.parse(JSON.stringify(db.reg.pend)), v12 = !!T.Drafts;
    for (const [id, p] of Object.entries(pend.Tasks)) { const i = rows.Tasks.findIndex((x) => x.id === id); i >= 0 ? Object.assign(rows.Tasks[i], p) : rows.Tasks.push({ id, ...p }); }
    if (v12) { rows.Drafts = Object.entries(pend.Drafts).map(([id, p]) => ({ id, ...p })); rows.Playbooks = Object.entries(pend.Playbooks).map(([id, p]) => ({ id, ...p })); }
    Object.keys(rows).forEach((k) => { if (!rows[k].length) delete rows[k]; });
    if (Object.keys(rows).length) await feedPost({ action: 'regSave', who: 'App', rows });
    // Sent: the register now holds them. Keep them on top of the fresh copy until the next read confirms.
    const sentNow = { Tasks: pend.Tasks, Drafts: v12 ? pend.Drafts : {}, Playbooks: v12 ? pend.Playbooks : {} };
    db.reg.board = { tasks: [...(T.Tasks || []).map((t) => ({ ...t, ...(sentNow.Tasks[t.id] || {}) })), ...(db.reg.board.tasks || []).filter((t) => t.local && !(T.Tasks || []).some((x) => x.id === t.id)).map((t) => ({ ...t, ...(sentNow.Tasks[t.id] || {}) }))], drafts: [...(T.Drafts || []).map((d) => ({ ...d, ...(sentNow.Drafts[d.id] || {}) })), ...(db.reg.board.drafts || []).filter((d) => d.local && !(T.Drafts || []).some((x) => x.id === d.id)).map((d) => ({ ...d, ...(sentNow.Drafts[d.id] || {}) }))], playbooks: T.Playbooks || [], v12 };
    // Clear what was sent, but keep any tap made while this sync was running.
    for (const tab of Object.keys(sentNow)) for (const [id, p] of Object.entries(sentNow[tab])) if (JSON.stringify(db.reg.pend[tab][id]) === JSON.stringify(p)) delete db.reg.pend[tab][id];
    Object.assign(db.reg, { at: Date.now(), url: j.url || db.reg.url, err: '' }); save();
    return { added: log, sent: Object.values(rows).reduce((s, x) => s + x.length, 0) };
  })();
  try { const j = await regBusy; if (db.reg.err) { db.reg.err = ''; save(); } return j; }
  catch (e) { db.reg.err = e.message; save(); if (!quiet) toast(e.message); return false; }
  finally { regBusy = null; }
}
// Sync quietly after you move between screens (at most once a minute), so changes reach Drive without a button.
let regTimer = 0;
function regSoon() {
  if (!db.reg.url || !feedBase() || !navigator.onLine) return;
  clearTimeout(regTimer);
  regTimer = setTimeout(() => { if (Date.now() - (db.reg.at || 0) > 60000) regSync(); }, 4000);
}
// ================= v2.0: Decide =================
// The phone is where you decide; Claude does the rest. The Master Register (Drive) holds three things for this:
//   Tasks      – scored by Claude's scans: why it matters, what breaks if not done, who, best time, channel.
//   Drafts     – replies and messages Claude has written for you, ready to copy into Outlook or Gmail.
//   Playbooks  – how each kind of request is answered (e.g. a filming request); your corrections make them better.
// Your taps are saved here first and sent to the register on the next sync, so it works offline too.
db.reg.board ||= { tasks: [], drafts: [], playbooks: [] };
db.reg.pend ||= { Tasks: {}, Drafts: {}, Playbooks: {} };
const DK = {
  status: { open: 'To decide', doing: 'You’re on it', claude: 'With Claude', waiting: 'Waiting on others', redirect: 'Redirected', done: 'Done', dropped: 'Dropped' },
  mode: { Do: '✋', Schedule: '🗓', Enable: '🤝', Redirect: '↪︎', Drop: '🗑', 'Automated (scans)': '🤖', Done: '✓' },
};
const dkNum = (x) => Number(String(x ?? '').replace(/[^\d.]/g, '')) || 0;
// The register rows with your not-yet-synced taps applied on top.
function dkTasks() {
  const p = db.reg.pend.Tasks;
  return (db.reg.board.tasks || []).map((t) => ({ ...t, ...(p[t.id] || {}) })).map((t) => ({ ...t, status: String(t.status || 'open').trim().toLowerCase() }));
}
function dkDrafts() {
  const p = db.reg.pend.Drafts;
  return (db.reg.board.drafts || []).map((d) => ({ ...d, ...(p[d.id] || {}) })).map((d) => ({ ...d, status: String(d.status || 'ready').trim().toLowerCase(), kind: String(d.kind || '').trim().toLowerCase() }));
}
const dkOpen = (t) => !['done', 'dropped', 'redirect'].includes(t.status) && t.mode !== 'Done' && t.mode !== 'Automated (scans)';
// Flow (emails, messages, quick checks and replies) is kept apart from key work (projects and deliverables):
// an email is a trigger, not a task. Flow is cleared in a few batches a day; key work gets the protected time.
const dkFlowT = (t) => /^flow/i.test(t.mode || '');
const dkToDecide = () => dkTasks().filter((t) => dkOpen(t) && !dkFlowT(t) && !['waiting', 'claude', 'doing'].includes(t.status)).sort((a, b) => dkNum(b.score) - dkNum(a.score));
const dkFlowOpen = () => dkTasks().filter((t) => dkOpen(t) && dkFlowT(t) && !['waiting', 'claude', 'doing'].includes(t.status)).sort((a, b) => dkNum(b.score) - dkNum(a.score));
const dkReady = () => dkDrafts().filter((d) => d.kind !== 'brief' && ['ready', 'redo'].includes(d.status || 'ready'));
const dkBrief = () => dkDrafts().filter((d) => d.kind === 'brief').sort((a, b) => String(b.updated).localeCompare(String(a.updated)))[0];
// Save a decision: shown at once on the phone, sent to the register on the next sync.
function dkSet(tab, id, patch) {
  db.reg.pend[tab][id] = { ...(db.reg.pend[tab][id] || {}), ...patch };
  save(); clearTimeout(dkSet._t); dkSet._t = setTimeout(() => regSync(), 1500);
}
// Instant replies, made on the phone the moment you choose: from the matching playbook and your note, or written by
// ChatGPT straight away if an OpenAI key is set (Settings). Nothing waits for a scan; Claude only steps in if you ask.
function dkPlaybookFor(text) {
  const t = String(text || '').toLowerCase();
  const words = (p) => `${p.name} ${p.when}`.toLowerCase().match(/[a-z]{5,}/g) || [];
  let best = null, top = 0;
  for (const p of db.reg.board.playbooks || []) { const n = words(p).filter((w) => t.includes(w)).length; if (n > top) { top = n; best = p; } }
  if (top < 2 && /\bfilm|filming|shoot|photograph|camera|\bmedia\b/.test(t)) best = (db.reg.board.playbooks || []).find((p) => /film|media/i.test(p.name)) || best;
  return top >= 2 || best ? best : null;
}
const dkFirst = (from) => { const n = String(from || '').replace(/<.*?>/g, '').replace(/"/g, '').trim().split(/[\s,]+/)[0]; return /^[A-Za-z؀-ۿ'-]{2,}$/.test(n) && !/@/.test(n) ? n : ''; };
function dkTemplate(kind, m, note, pb) {
  const hi = `Dear ${dkFirst(m.from) || '[name]'},`, me = db.prefs.myName ? '\n' + db.prefs.myName : '';
  if (kind === 'clarify') return `${hi}\n\nThank you for your email. So I can help, could you please let me know ${note || 'what exactly you need from PR, by when, and who else is involved'}?\n\nKind regards,${me}`;
  const said = note ? note.replace(/\s+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase()).replace(/([^.!?])$/, '$1.') : '[your answer]';
  return `${hi}\n\nThank you for your email.\n\n${said}${pb?.rule ? '\n\n[Playbook “' + pb.name + '”: ' + pb.rule.split('\n').slice(0, 3).join(' ') + ']' : ''}\n\nKind regards,${me}`;
}
async function dkWrite(kind, m, note, pb, current = '') {
  if (!db.prefs.aiKey || aiApp() !== 'chatgpt') return null;
  const prompt = `You write short, warm, professional emails for the PR coordinator of Tariq Bin Ziad School (Qatar Foundation). ${kind === 'clarify' ? 'Write a brief reply asking the sender what exactly they need.' : current ? 'Rewrite the draft below following the instruction.' : 'Write the reply.'}
Follow the instruction exactly. Do not invent names, dates, numbers or commitments; where something is unknown write [square brackets]. Keep it under 150 words. Same language as the email. Sign off "Kind regards," and the name "${db.prefs.myName || ''}".
${pb ? `House rule for this kind of request (${pb.name}): ${pb.rule}${pb.lessons ? '\nLessons: ' + pb.lessons : ''}` : ''}
Instruction from the coordinator: ${note || '(none: a polite, useful reply)'}
${current ? 'Current draft:\n' + current + '\n' : ''}Email from ${String(m.from || '').replace(/<.*?>/g, '')} — subject "${m.subject || ''}":
${String(m.text || m.snip || m.body || '').slice(0, 3000)}
Answer only with JSON: {"body":"..."}`;
  try { const a = await askAI(prompt); return a ? String(parseAnswer(a).body || '').trim() || null : null; } catch (e) { toast('ChatGPT: ' + e.message, 4000); return null; }
}
// Make the draft now, show it, and save it to the register (as ready: no scan needed).
async function dkDraftNow(kind, m, note) {
  const subj = (m.subject || '').replace(/^(re|fw|fwd)\s*:\s*/gi, '').trim() || '(no subject)';
  const pb = kind === 'reply' ? dkPlaybookFor(`${m.subject} ${m.text || m.snip || ''}`) : null;
  toast(db.prefs.aiKey && aiApp() === 'chatgpt' ? 'Writing the reply…' : 'Draft ready', 2000);
  const body = (await dkWrite(kind, m, note, pb)) || dkTemplate(kind, m, note, pb);
  const row = { id: 'd_' + m.id, taskId: '', kind, channel: 'Outlook (reply)', to: m.from || '', cc: '', subject: 'RE: ' + subj, body, threadLink: m.link || '', playbook: pb?.name || '', status: 'ready', decision: note || '', note: /\[[^\]]+\]/.test(body) ? 'Fill in what is in [square brackets] before sending.' : '', updated: new Date().toISOString().slice(0, 16).replace('T', ' ') };
  const b = db.reg.board.drafts; const i = b.findIndex((d) => d.id === row.id);
  i >= 0 ? (b[i] = { ...b[i], ...row, local: true }) : b.push({ ...row, local: true });
  dkSet('Drafts', row.id, row);
  return row.id;
}
const dkPri = (t) => { const s = dkNum(t.score); return s >= 75 ? 'p1' : s >= 50 ? 'p2' : s >= 25 ? 'p3' : 'p4'; };
const DK_PRI = { p1: ['P1', 'var(--red)'], p2: ['P2', 'var(--orange)'], p3: ['P3', 'var(--tint)'], p4: ['P4', 'var(--text2)'] };
const dkBadge = (t) => { const [l, c] = DK_PRI[dkPri(t)]; return `<span class="badge" style="color:#fff;background:${c}">${l}</span>`; };
const dkTaskRow = (t) => `<a class="item" href="#/rt/${esc(t.id)}">${dkBadge(t)}<div class="main"><div class="t">${esc(dkShort(t.what))}</div><div class="s">${(() => { const st = dkSteps(t.id); if (!st.length) return ''; const nx = st.find((d) => d.status !== 'done'); return `${dkAsks(t.id).length ? '❓ ' + dkAsks(t.id).length + ' to answer · ' : ''}${st.filter((d) => d.status === 'done').length}/${st.length} steps${nx ? ' · next: ' + esc(nx.subject.replace(/^\d+\.\s*/, '')) + ' (' + esc(dkOwn(nx.channel)) + ')' : ''} · `; })()}${esc(t.reason || t.why || '')}${t.whom ? ' · ' + esc(t.whom) : ''}</div></div><span class="chev">›</span></a>`;
const dkDraftRow = (d) => `<a class="item" href="#/draft/${esc(d.id)}"><span style="font-size:22px">${d.status === 'redo' ? '⏳' : '✉️'}</span><div class="main"><div class="t">${esc(d.subject || 'Message')}</div><div class="s">${d.status === 'redo' ? 'Claude is redrafting' : 'To ' + esc(dkWho(d.to))}${d.playbook ? ' · ' + esc(d.playbook) : ''}</div></div><span class="chev">›</span></a>`;
const dkShort = (s) => String(s || '').replace(/^\[[^\]]+\]\s*/, '').replace(/ — next:.*$/, '');
const dkWho = (s) => String(s || '').split(/[;,]/).map((x) => x.replace(/<.*?>/g, '').trim()).filter(Boolean).slice(0, 2).join(', ') || '—';

function decideHtml() {
  const ready = dkReady(), todo = dkToDecide(), waiting = dkTasks().filter((t) => dkOpen(t) && t.status === 'waiting'), withC = dkTasks().filter((t) => dkOpen(t) && t.status === 'claude');
  const b = dkBrief();
  if (!db.reg.at) return `<div class="card"><div class="label">Decide</div><div class="hint" style="margin:0">Sync with the Master Register to see the replies Claude has drafted and the tasks to decide. Settings → Drive.</div><a class="btn" href="#/hub/work" style="margin-top:8px">Open My work</a></div>`;
  const fl = dkFlowOpen().length, sort = mailNew().length;
  return `${b ? `<div class="card"><div class="label">${esc(b.subject || 'Brief')}</div><div class="hint" style="margin:0;white-space:pre-wrap">${esc(b.body || '')}</div></div>` : ''}
    ${dkAsks().length ? `<div class="list"><a class="item" href="#/asks"><span style="font-size:22px">❓</span><div class="main"><div class="t">Claude asks · ${dkAsks().length}</div><div class="s">${esc(dkAsks()[0].subject || '')}</div></div><span class="chev">›</span></a></div>` : ''}
    <h3>Key work${todo.length ? ' · ' + todo.length : ''}</h3>
    <div class="list">${todo.slice(0, 5).map(dkTaskRow).join('') || '<div class="hint" style="padding:10px 4px">No key work open.</div>'}
    <a class="item" href="#/decide"><div class="main"><div class="t">All projects and deliverables</div><div class="s">${waiting.length} waiting on others · ${withC.length} with Claude</div></div><span class="chev">›</span></a></div>
    <h3>Flow</h3>
    <div class="list"><a class="item" href="#/flow"><span style="font-size:22px">📥</span><div class="main"><div class="t">${ready.length} ${ready.length === 1 ? "reply" : "replies"} ready · ${sort} to sort · ${fl} quick ${fl === 1 ? 'check' : 'checks'}</div><div class="s">Emails and messages. Clear them in two or three sittings, not all day.</div></div><span class="chev">›</span></a></div>`;
}

function decideView() {
  const q = new URLSearchParams(location.hash.split('?')[1] || ''), tab = q.get('v') || 'tasks';
  const all = dkTasks().filter((t) => dkOpen(t) && !dkFlowT(t)), drafts = dkReady();
  const groups = [['To decide', dkToDecide()], ['You’re on it', all.filter((t) => t.status === 'doing')], ['Waiting on others', all.filter((t) => t.status === 'waiting')], ['With Claude', all.filter((t) => t.status === 'claude')]];
  const v = show('Key work', '#/', `
    <div class="seg" style="margin:4px 0 12px"><button data-v="tasks" class="${tab === 'tasks' ? 'on' : ''}">Open<small>${all.length}</small></button><button data-v="drafts" class="${tab === 'drafts' ? 'on' : ''}">Replies<small>${drafts.length}</small></button><button data-v="done" class="${tab === 'done' ? 'on' : ''}">Closed</button></div>
    ${tab === 'drafts' ? `<div class="list">${drafts.map(dkDraftRow).join('') || '<div class="hint">No replies waiting.</div>'}</div>`
      : tab === 'done' ? `<div class="list">${dkTasks().filter((t) => !dkOpen(t)).slice(-40).reverse().map((t) => `<a class="item done" href="#/rt/${esc(t.id)}"><div class="main"><div class="t">${esc(dkShort(t.what))}</div><div class="s">${esc(DK.status[t.status] || t.status || t.mode)}</div></div></a>`).join('') || '<div class="hint">Nothing closed yet.</div>'}</div>`
      : groups.filter((g) => g[1].length).map(([h, xs]) => `<h3>${h} · ${xs.length}</h3><div class="list">${xs.map(dkTaskRow).join('')}</div>`).join('') || '<div class="hint">No tasks. Sync with the register.</div>'}
    <div class="row"><button class="btn" id="dkSync">Sync now</button><a class="btn ghost" href="#/playbooks">Playbooks</a></div>
    <div class="hint">Scores: impact × urgency × fit with your role. P1 today, P2 this week, P3 schedule it, P4 later or drop. Change any score on the task; Claude learns from it.</div>`);
  $$('[data-v]', v).forEach((b) => (b.onclick = () => go('#/decide?v=' + b.dataset.v)));
  $('#dkSync', v).onclick = async () => { const j = await regSync({ quiet: false }); if (j) { toast('Synced'); route(); } };
}

// ================= v2.5: Claude asks =================
// When an email starts a play, Claude launches it itself (task, steps, drafts) and asks you only what it can't decide.
// Questions are Drafts rows of kind "ask": Subject = the question, Body = choices (lines starting "- ") and context.
// Your answer is saved at once (status answered, column L); Claude acts on it within the hour.
const dkAsks = (tid) => dkDrafts().filter((d) => d.kind === 'ask' && d.status === 'open' && (!tid || d.taskId === tid));
function dkAskHtml(d, i) {
  const lines = String(d.body || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const opts = lines.filter((x) => /^[-•]/.test(x)).map((x) => x.replace(/^[-•]\s*/, ''));
  const info = lines.filter((x) => !/^[-•]/.test(x)).join(' ');
  const task = dkTasks().find((t) => t.id === d.taskId);
  return `<div class="card" data-ask="${esc(d.id)}"><div class="label" style="font-size:16px">❓ ${esc(d.subject || '')}</div>
    ${task && !location.hash.startsWith('#/rt/') ? `<div class="hint" style="margin:2px 0"><a href="#/rt/${esc(task.id)}">${esc(dkShort(task.what))} ›</a></div>` : ''}
    ${info ? `<div class="hint" style="margin:4px 0">${esc(info)}</div>` : ''}
    ${opts.length ? `<div class="list" style="margin:8px 0">${opts.map((o, k) => `<button class="item" data-opt="${k}" style="width:100%;border:0;text-align:left"><div class="main"><div class="t">${esc(o)}</div></div><span class="chev">›</span></button>`).join('')}</div>` : ''}
    <textarea id="ask_${i}" data-ans rows="2" placeholder="${opts.length ? 'Or your own answer' : 'Your answer'} (speak or type)"></textarea>${micHtml('ask_' + i)}
    <button class="btn primary" data-send style="width:100%;margin-top:8px">Answer</button></div>`;
}
function dkAsksWire(v) {
  $$('[data-ask]', v).forEach((el) => {
    const id = el.dataset.ask, d = dkDrafts().find((x) => x.id === id); if (!d) return;
    const opts = String(d.body || '').split('\n').map((x) => x.trim()).filter((x) => /^[-•]/.test(x)).map((x) => x.replace(/^[-•]\s*/, ''));
    const answer = (a) => { if (!a) { $('[data-ans]', el).focus(); return toast('Choose or say your answer'); } dkSet('Drafts', id, { status: 'answered', decision: a, updated: dkStamp() }); toast('Answered. Claude acts on it within the hour'); route(); };
    $$('[data-opt]', el).forEach((b) => (b.onclick = () => { const extra = $('[data-ans]', el).value.trim(); answer(opts[+b.dataset.opt] + (extra ? ' – ' + extra : '')); }));
    $('[data-send]', el).onclick = () => answer($('[data-ans]', el).value.trim());
  });
}
function asksView() {
  const xs = dkAsks();
  const v = show('Claude asks', '#/', `<div class="hint">Claude has started these from your emails and needs your call on a few points. Answer in a tap; Claude does the rest within the hour.</div>
    ${xs.map(dkAskHtml).join('') || '<div class="hint">No questions waiting.</div>'}`);
  wireMic?.(v); dkAsksWire(v);
}

// ================= v2.4: Plans =================
// Some messages start work with several steps, each with an owner: me, Claude, or someone else (e.g. a QF data call:
// check it applies to us, Claude compiles what Drive has, leadership asks teachers, Claude merges, I submit).
// Steps are rows of kind "step" in the register's Drafts tab, linked to the task: Channel = owner, Subject = the step,
// Body = details, "Check before sending" = due date. Ticking a step is saved at once; Claude does the Claude steps.
const dkStamp = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
const dkSteps = (tid) => dkDrafts().filter((d) => d.kind === 'step' && d.taskId === tid).sort((a, b) => String(a.subject).localeCompare(String(b.subject), undefined, { numeric: true }) || String(a.id).localeCompare(String(b.id)));
const dkOwnKey = (o) => (/^(me|i)$/i.test(String(o || '').trim()) ? 'me' : /^claude$/i.test(String(o || '').trim()) ? 'claude' : 'other');
const dkOwn = (o) => ({ me: '✋ Me', claude: '🤖 Claude' })[dkOwnKey(o)] || '👥 ' + (o || 'Someone else');
function dkStepAdd(tid, what, owner, due = '', body = '') {
  const n = dkSteps(tid).length + 1;
  const row = { id: `s_${tid}_${String(n).padStart(2, '0')}${Math.random().toString(36).slice(2, 5)}`, taskId: tid, kind: 'step', channel: owner || 'me', to: '', cc: '', subject: `${n}. ${String(what).replace(/^\d+[.)]\s*/, '')}`, body, threadLink: '', playbook: '', status: 'open', decision: '', note: due, updated: dkStamp() };
  db.reg.board.drafts.push({ ...row, local: true }); dkSet('Drafts', row.id, row);
  return row;
}
// Steps from your note (one per line, ";" or "then"; start a step with "Claude:", "me:" or a name to set its owner),
// else from the matching playbook's numbered rule, else a standard plan you can edit.
function dkPlanSteps(m, note) {
  const own = (s) => {
    const x = s.match(/^(claude|me|i|[A-Za-z][\w .'/-]{1,24}?)\s*[:–]\s+(.+)$/i);
    if (x) return { what: x[2], own: /^(i|me)$/i.test(x[1]) ? 'me' : /^claude$/i.test(x[1]) ? 'claude' : x[1] };
    return { what: s, own: /^claude\b/i.test(s) ? 'claude' : 'me' };
  };
  const parts = String(note || '').split(/\n|;|\bthen\b/i).map((x) => x.trim().replace(/^[-•\d.)\s]+/, '')).filter((x) => x.length > 3);
  if (parts.length > 1) return parts.map(own);
  const pb = dkPlaybookFor(`${m.subject} ${m.text || m.snip || ''}`);
  if (pb?.rule && /\d\)/.test(pb.rule)) return pb.rule.split(/\s*\d+\)\s*/).map((x) => x.trim().replace(/\.$/, '')).filter(Boolean).map(own);
  return [
    { what: 'Reply to the sender: confirm what is needed and by when', own: 'me' },
    { what: 'Gather what Drive already has on this', own: 'claude' },
    { what: 'Ask the people who hold the rest', own: 'me' },
    { what: 'Put the answers together and flag gaps', own: 'claude' },
    { what: 'Check and submit', own: 'me' },
  ];
}
async function dkPlanAI(m, note, due) {
  if (!db.prefs.aiKey || aiApp() !== 'chatgpt') return null;
  const prompt = `You plan work for the PR coordinator of Tariq Bin Ziad School (Qatar Foundation). An email has started work with several steps.
Make a short plan: 3 to 7 steps, in order. Each step has an owner: "me" (the coordinator), "claude" (an assistant that can search the school's Google Drive, compile sheets and draft emails, but cannot send anything), or a role (e.g. "Principals", "Teachers", "IT"). Never invent people's names. Due dates as YYYY-MM-DD, before ${due || 'the deadline in the email'}; today is ${today()}.
Coordinator's note: ${note || '(none)'}
Email from ${String(m.from || '').replace(/<.*?>/g, '')} — subject "${m.subject || ''}":
${String(m.text || m.snip || '').slice(0, 3000)}
Answer only with JSON: {"what":"the work in one line","why":"what it enables, one line","steps":[{"what":"...","owner":"me|claude|role","due":"YYYY-MM-DD"}]}`;
  try { const a = await askAI(prompt); return a ? parseAnswer(a) : null; } catch (e) { toast('ChatGPT: ' + e.message, 4000); return null; }
}
// Make the plan now: a key-work item with its steps, shown at once and saved to the register.
async function dkPlanNow(m, note, due) {
  const subj = (m.subject || '').replace(/^(re|fw|fwd)\s*:\s*/gi, '').trim() || '(no subject)';
  if (db.prefs.aiKey && aiApp() === 'chatgpt') toast('Planning…', 2000);
  const ai = await dkPlanAI(m, note, due);
  const steps = Array.isArray(ai?.steps) && ai.steps.length ? ai.steps.map((x) => ({ what: String(x.what || ''), own: String(x.owner || 'me'), due: /^\d{4}-\d{2}-\d{2}$/.test(x.due || '') ? x.due : '' })).filter((x) => x.what) : dkPlanSteps(m, note);
  const id = 't_' + String(m.id).replace(/[^\w-]/g, '').slice(-24);
  const t = { id, activityId: '', reqId: '', what: String(ai?.what || subj), owner: 'me', due: due || '', status: 'doing', updated: dkStamp(), why: String(ai?.why || ''), ifNot: '', align: '', mode: 'Do', impact: '', urgency: '', score: '', priority: '', reason: 'A plan made from an email; Claude scores it at the next scan', whom: mailWho(m), when: '', campus: '', source: m.link || 'Inbox', review: note || '' };
  const b = db.reg.board.tasks; const i = b.findIndex((x) => x.id === id);
  i >= 0 ? (b[i] = { ...b[i], ...t, local: true }) : b.push({ ...t, local: true });
  dkSet('Tasks', id, t);
  if (!dkSteps(id).length) steps.forEach((x) => dkStepAdd(id, x.what, x.own, x.due || ''));
  return id;
}
const dkStepHtml = (d) => {
  const done = d.status === 'done', draft = String(d.body || '').match(/\bd_[\w-]+/);
  return `<div class="item${done ? ' done' : ''}" data-step="${esc(d.id)}" style="align-items:flex-start">
    <input type="checkbox" data-tick ${done ? 'checked' : ''} style="width:22px;height:22px;flex:none;margin-top:2px" aria-label="Done">
    <div class="main"><div class="t" style="${done ? 'text-decoration:line-through;opacity:.6' : ''}">${esc(d.subject || '')}</div>
      <div class="s">${esc(dkOwn(d.channel))}${d.note ? ' · by ' + esc(d.note) : ''}${d.body && !draft ? ' · ' + esc(String(d.body).slice(0, 120)) : ''}${draft && dkDrafts().some((x) => x.id === draft[0]) ? ` · <a href="#/draft/${esc(draft[0])}">open the draft ›</a>` : ''}${d.threadLink ? ` · <a href="${esc(d.threadLink)}" target="_blank">link</a>` : ''}</div></div>
    ${!done && dkOwnKey(d.channel) !== 'claude' ? '<button class="btn" data-hand style="flex:none;padding:6px 10px;font-size:14px" title="Hand to Claude">🤖</button>' : ''}</div>`;
};
function dkStepsCard(t) {
  const st = dkSteps(t.id), left = st.filter((d) => d.status !== 'done').length;
  return `<h3>Plan${st.length ? ` · ${st.length - left} of ${st.length} done` : ''}</h3>
    <div class="list" id="dkSteps">${st.map(dkStepHtml).join('') || '<div class="hint" style="padding:10px 4px">No steps yet. Add the first one below.</div>'}</div>
    <div class="card" style="margin-top:8px"><div class="label">Add a step</div><input type="text" id="stWhat" placeholder="What needs doing" style="width:100%">
      <div class="label" style="margin-top:8px">Who</div><select id="stOwn" style="width:100%"><option value="me">Me</option><option value="claude">Claude</option><option value="other">Someone else…</option></select>
      <input type="text" id="stWho" placeholder="Who (a role, e.g. Principals)" hidden style="width:100%;margin-top:6px">
      <div class="label" style="margin-top:8px">By (optional)</div><input type="date" id="stDue" style="width:100%">
      <button class="btn primary" id="stAdd" style="width:100%;margin-top:8px">Add the step</button>
      <div class="hint" style="margin:6px 0 0">🤖 hands a step to Claude (done within the hour). Tick a step when it’s done; it’s saved at once.</div></div>`;
}
function dkStepsWire(v, t) {
  $$('[data-step]', v).forEach((el) => {
    const id = el.dataset.step;
    $('[data-tick]', el).onchange = (e) => { dkSet('Drafts', id, { status: e.target.checked ? 'done' : 'open', updated: dkStamp() }); toast(e.target.checked ? 'Step done' : 'Step reopened'); route(); };
    const h = $('[data-hand]', el); if (h) h.onclick = () => { dkSet('Drafts', id, { channel: 'Claude', decision: 'handed to Claude', updated: dkStamp() }); toast('Claude does it within the hour'); route(); };
  });
  const own = $('#stOwn', v); if (!own) return;
  own.onchange = () => { $('#stWho', v).hidden = own.value !== 'other'; };
  $('#stAdd', v).onclick = () => {
    const w = $('#stWhat', v).value.trim(); if (!w) { $('#stWhat', v).focus(); return toast('What is the step?'); }
    const o = own.value === 'other' ? $('#stWho', v).value.trim() || 'Someone else' : own.value;
    dkStepAdd(t.id, w, o, $('#stDue', v).value); toast('Step added'); route();
  };
}

// One task: what it is, why, and four ways to decide.
function rtView(id) {
  const t = dkTasks().find((x) => x.id === id);
  if (!t) return show('Task', '#/decide', '<div class="hint">Not found. Sync with the register.</div>');
  const kv = (k, val) => (val ? `<div class="hint" style="margin:4px 0"><b>${k}</b> ${esc(val)}</div>` : '');
  const v = show('Task', '#/decide', `
    <div class="card"><div class="row" style="margin:0 0 6px;align-items:center">${dkBadge(t)}<span class="badge">${esc(DK.mode[t.mode] || '')} ${esc(t.mode || '')}</span><span class="badge">${esc(DK.status[t.status] || t.status || 'open')}</span>${t.due ? `<span class="badge">due ${esc(t.due)}</span>` : ''}</div>
      <div class="label" style="font-size:17px">${esc(t.what)}</div>
      ${kv('Why:', t.why)}${kv('If not done:', t.ifNot)}${kv('Reason:', t.reason)}${kv('With:', t.whom)}${kv('Best time / channel:', t.when)}${kv('Campus:', t.campus)}${kv('Source:', t.source)}
      ${!t.score ? '' : `<div class="hint" style="margin:4px 0">Score ${esc(t.score || '–')} = impact ${esc(t.impact || '–')} × urgency ${esc(t.urgency || '–')} × fit (${esc(t.align || '–')})</div>`}</div>
    ${dkAsks(t.id).length ? `<h3>Claude asks</h3>${dkAsks(t.id).map(dkAskHtml).join('')}` : ''}
    ${dkDrafts().filter((d) => d.kind === 'ask' && d.taskId === t.id && d.status === 'answered').map((d) => `<div class="hint" style="margin:6px 16px">✔︎ ${esc(d.subject)} <b>${esc(d.decision || '')}</b> · Claude acts on it within the hour</div>`).join('')}
    ${dkSteps(t.id).length || t.status === 'doing' ? dkStepsCard(t) : ''}
    ${dkDrafts().filter((d) => d.taskId === t.id && !['brief', 'update', 'step'].includes(d.kind)).map(dkDraftRow).join('') ? `<h3>Drafts</h3><div class="list">${dkDrafts().filter((d) => d.taskId === t.id && !['brief', 'update', 'step'].includes(d.kind)).map(dkDraftRow).join('')}</div>` : ''}
    ${dkDrafts().filter((d) => d.taskId === t.id && d.kind === 'update').map((d) => `<div class="hint" style="margin:6px 16px">📁 <b>${esc(d.updated || '')}</b> ${esc(d.subject || '')} · ${esc(dkWho(d.to))}${d.decision ? ' · ' + esc(d.decision) : ''}${d.threadLink ? ` · <a href="${esc(d.threadLink)}" target="_blank">email</a>` : ''}</div>`).join('')}
    <h3>Decide</h3>
    <div class="list">
      <button class="item" data-s="doing" style="width:100%;border:0;text-align:left"><span style="font-size:22px">✋</span><div class="main"><div class="t">I’ll do it</div><div class="s">Moves to “You’re on it”</div></div></button>
      <button class="item" data-s="claude" style="width:100%;border:0;text-align:left"><span style="font-size:22px">🤖</span><div class="main"><div class="t">Hand to Claude</div><div class="s">Claude drafts, prepares or finishes it within the hour; the result appears in Replies</div></div></button>
      <button class="item" data-s="waiting" style="width:100%;border:0;text-align:left"><span style="font-size:22px">👥</span><div class="main"><div class="t">Needs someone else</div><div class="s">Claude prepares what they need to see or approve</div></div></button>
      <button class="item" data-s="redirect" style="width:100%;border:0;text-align:left"><span style="font-size:22px">↪︎</span><div class="main"><div class="t">Not mine: redirect</div><div class="s">Claude drafts a short hand-off to the right owner</div></div></button>
      <button class="item" data-s="done" style="width:100%;border:0;text-align:left"><span style="font-size:22px">✅</span><div class="main"><div class="t">Done</div></div></button>
      <button class="item" data-s="dropped" style="width:100%;border:0;text-align:left"><span style="font-size:22px">🗑</span><div class="main"><div class="t">Drop it</div></div></button>
    </div>
    <div class="card" style="margin-top:12px"><div class="label">Note for Claude (optional)</div>
      <textarea id="dkNote" rows="3" placeholder="Speak or type: who, what to say, what you decided. e.g. “Yes they can film in their own slots, no TBZ logo, ask facilities to confirm the venue”">${esc(t.review || '')}</textarea>${micHtml('dkNote')}
      <div class="label" style="margin-top:10px">Priority is wrong?</div>
      <div class="seg">${['p1', 'p2', 'p3', 'p4'].map((p) => `<button data-p="${p}" class="${dkPri(t) === p ? 'on' : ''}">${DK_PRI[p][0]}</button>`).join('')}</div>
      <div class="hint" style="margin:6px 0 0">Your note and priority go in the register’s “Your review” column. Claude reads them at the next scan and adjusts how it scores similar tasks.</div></div>`);
  wireMic?.(v); dkStepsWire(v, t); dkAsksWire(v);
  let pri = '';
  const note = () => $('#dkNote', v).value.trim();
  const review = () => [pri && `Change to ${pri}`, note()].filter(Boolean).join(': ');
  $$('[data-s]', v).forEach((b) => (b.onclick = () => {
    const s = b.dataset.s;
    if (s === 'waiting' && !note()) { $('#dkNote', v).focus(); return toast('Say who it’s waiting on (and what they need)'); }
    dkSet('Tasks', t.id, { status: s, review: review() || t.review || '' });
    const mine = db.tasks.find((x) => x.id === t.id); if (mine && (s === 'done' || s === 'dropped')) mine.status = 'done';
    save(); toast(DK.status[s]); go('#/decide');
  }));
  $$('[data-p]', v).forEach((b) => (b.onclick = () => {
    const p = (pri = DK_PRI[b.dataset.p][0]);
    dkSet('Tasks', t.id, { review: review() });
    $$('[data-p]', v).forEach((x) => x.classList.toggle('on', x === b)); toast(`Noted: ${p}. Claude will re-score.`);
  }));
  $('#dkNote', v).addEventListener('change', () => dkSet('Tasks', t.id, { review: review() }));
}

// One drafted reply: check it, copy it, open Outlook or Gmail, paste, send. Then tell the app it went.
function draftView(id) {
  const d = dkDrafts().find((x) => x.id === id);
  if (!d) return show('Reply', '#/decide?v=drafts', '<div class="hint">Not found. Sync with the register.</div>');
  const body = () => $('#dkBody', v).value;
  const addr = (s) => String(s || '').split(/[;,]/).map((x) => (x.match(/[\w.+-]+@[\w.-]+/) || [''])[0]).filter(Boolean).join(',');
  const olCompose = () => `ms-outlook://compose?to=${encodeURIComponent(addr(d.to))}${d.cc ? '&cc=' + encodeURIComponent(addr(d.cc)) : ''}&subject=${encodeURIComponent(d.subject || '')}&body=${encodeURIComponent(body())}`;
  const v = show('Reply', '#/decide?v=drafts', `
    <div class="card">
      ${d.playbook ? `<span class="badge">Playbook: ${esc(d.playbook)}</span>` : ''}
      <div class="hint" style="margin:8px 0 2px"><b>To</b> ${esc(d.to || '—')}</div>
      ${d.cc ? `<div class="hint" style="margin:2px 0"><b>Cc</b> ${esc(d.cc)}</div>` : ''}
      <div class="hint" style="margin:2px 0 8px"><b>Subject</b> ${esc(d.subject || '')}</div>
      <textarea id="dkBody" rows="14" style="width:100%;font-size:15px">${esc(d.body || '')}</textarea>
      ${d.note ? `<div class="verify" style="margin:8px 0 0"><div class="hint" style="margin:0">${esc(d.note)}</div></div>` : ''}
    </div>
    <div class="row">
      <button class="btn primary" id="dkCopyOl">Copy &amp; open Outlook</button>
      <button class="btn" id="dkCopy">Copy</button>
    </div>
    <div class="row" style="margin-top:0">
      <a class="btn" id="dkNew" href="#">New email in Outlook (filled in)</a>
      ${gmailBtn(d.threadLink, d.subject, 'Original in Gmail', 'btn ghost')}
      <a class="btn ghost" id="dkMail" href="#">Mail app</a>
    </div>
    <div class="hint">To reply in the same thread: tap “Copy &amp; open Outlook”, open the email, Reply all, paste. Check the To and Cc above.</div>
    <h3>After sending</h3>
    <div class="list">
      <button class="item" id="dkSent" style="width:100%;border:0;text-align:left"><span style="font-size:22px">✅</span><div class="main"><div class="t">Sent</div><div class="s">Closes the reply; the task moves on</div></div></button>
      <button class="item" id="dkRedo" style="width:100%;border:0;text-align:left"><span style="font-size:22px">✏️</span><div class="main"><div class="t">Rewrite it</div><div class="s">${db.prefs.aiKey && aiApp() === 'chatgpt' ? 'Say what to change; it is rewritten now' : 'Edit the text above yourself, or say what to change and Claude rewrites it within the hour'}</div></div></button>
      <button class="item" id="dkNo" style="width:100%;border:0;text-align:left"><span style="font-size:22px">🚫</span><div class="main"><div class="t">Not needed</div><div class="s">Say why, so Claude doesn’t draft this kind again</div></div></button>
    </div>
    <div class="card" style="margin-top:10px"><textarea id="dkWhy" rows="2" placeholder="What to change, or why not (speak or type)"></textarea>${micHtml('dkWhy')}</div>`);
  wireMic?.(v); wireGmail(v);
  const edited = () => body() !== (d.body || '');
  const keep = () => { if (edited()) dkSet('Drafts', d.id, { body: body(), decision: 'edited by you' }); };
  $('#dkCopy', v).onclick = async () => { keep(); toast((await copyText(body())) ? 'Copied' : 'Select the text and copy'); };
  $('#dkCopyOl', v).onclick = async () => { keep(); await copyText(body()); location.href = 'ms-outlook://emails'; setTimeout(() => toast('Copied. Open the email, Reply all, paste.', 5000), 400); };
  $('#dkNew', v).onclick = (e) => { e.preventDefault(); keep(); location.href = olCompose(); };
  $('#dkMail', v).onclick = (e) => { e.preventDefault(); keep(); location.href = mailHref(addr(d.to), d.subject || '', body()); };
  const why = () => $('#dkWhy', v).value.trim();
  $('#dkSent', v).onclick = () => { dkSet('Drafts', d.id, { status: 'sent', decision: edited() ? 'sent after your edits' : 'sent as drafted', ...(edited() ? { body: body() } : {}) }); if (d.taskId) dkSet('Tasks', d.taskId, { status: 'waiting', review: (dkTasks().find((t) => t.id === d.taskId)?.review || '') }); toast('Marked sent'); go('#/'); };
  $('#dkRedo', v).onclick = async () => {
    if (!why()) { $('#dkWhy', v).focus(); return toast('Say what to change'); }
    if (db.prefs.aiKey && aiApp() === 'chatgpt') {
      toast('Rewriting…'); const nb = await dkWrite(d.kind === 'clarify' ? 'clarify' : 'reply', { from: d.to, subject: d.subject, body: '' }, why(), (db.reg.board.playbooks || []).find((p) => p.name === d.playbook), body());
      if (nb) { $('#dkBody', v).value = nb; dkSet('Drafts', d.id, { body: nb, decision: 'rewritten: ' + why() }); $('#dkWhy', v).value = ''; return toast('Rewritten'); }
    }
    dkSet('Drafts', d.id, { status: 'redo', decision: 'change: ' + why() }); toast('Claude rewrites it within the hour'); go('#/');
  };
  $('#dkNo', v).onclick = () => { if (!why()) { $('#dkWhy', v).focus(); return toast('Say why (one line)'); } dkSet('Drafts', d.id, { status: 'rejected', decision: 'not needed: ' + why() }); toast('Noted'); go('#/'); };
}

// Flow: everything that arrives (replies Claude drafted, messages to sort, quick checks). One place, cleared in batches.
function flowView() {
  const ready = dkReady(), quick = dkFlowOpen(), sort = mailNew();
  const v = show('Flow', '#/', `
    <div class="hint">Emails and messages are triggers, not tasks. Each one becomes a reply, an update on a project you already have, a new project, a reminder, a question, or nothing. Clear this two or three times a day.</div>
    <h3>Replies ready · ${ready.length}</h3>
    <div class="list">${ready.map(dkDraftRow).join('') || '<div class="hint" style="padding:10px 4px">None waiting.</div>'}</div>
    <h3>To sort · ${sort.length}</h3>
    <div class="list">${sort.slice(0, 5).map((m) => `<a class="item" href="#/in/${esc(m.id)}"><span style="font-size:20px">${MSRC[m.src]?.[0] || '•'}</span><div class="main"><div class="t">${esc(m.subject || '(no subject)')}</div><div class="s">${esc(mailWho(m))} · ${esc(mailWhen(m))}</div></div><span class="chev">›</span></a>`).join('') || '<div class="hint" style="padding:10px 4px">Nothing to sort.</div>'}
    <a class="item" href="#/in"><div class="main"><div class="t">Open the inbox</div></div><span class="chev">›</span></a></div>
    <h3>Quick checks and messages · ${quick.length}</h3>
    <div class="list">${quick.map((t) => `<div class="item" data-q="${esc(t.id)}">${dkBadge(t)}<div class="main"><a href="#/rt/${esc(t.id)}" style="color:inherit;text-decoration:none"><div class="t">${esc(dkShort(t.what))}</div><div class="s">${esc(t.whom || t.reason || '')}</div></a></div><button class="btn" data-qs="claude" style="flex:none;padding:6px 10px;font-size:14px">🤖</button><button class="btn" data-qs="done" style="flex:none;padding:6px 10px;font-size:14px">✓</button></div>`).join('') || '<div class="hint" style="padding:10px 4px">None.</div>'}</div>
    <div class="hint">🤖 = Claude does it within the hour (the result appears in Replies). ✓ = done.</div>`);
  $$('[data-qs]', v).forEach((b) => (b.onclick = () => { const id = b.closest('[data-q]').dataset.q; dkSet('Tasks', id, { status: b.dataset.qs }); toast(b.dataset.qs === 'done' ? 'Done' : 'Claude will draft it'); route(); }));
}

// How each kind of request is handled. Claude writes them; your corrections are added as lessons.
function playbooksView() {
  const pb = db.reg.board.playbooks || [];
  const v = show('Playbooks', '#/decide', `
    <div class="hint">How Claude answers each kind of request. When you change a draft or say a draft wasn’t needed, the lesson is added here, so the next draft is closer to what you would send.</div>
    ${pb.map((p) => `<div class="card"><div class="label">${esc(p.name)}</div>
      ${p.when ? `<div class="hint" style="margin:4px 0"><b>When:</b> ${esc(p.when)}</div>` : ''}
      <div class="hint" style="margin:4px 0;white-space:pre-wrap"><b>Rule:</b> ${esc(p.rule || '')}</div>
      ${p.approver ? `<div class="hint" style="margin:4px 0"><b>Who approves:</b> ${esc(p.approver)}</div>` : ''}
      ${p.lessons ? `<div class="hint" style="margin:4px 0;white-space:pre-wrap"><b>Lessons:</b> ${esc(p.lessons)}</div>` : ''}
      <textarea rows="2" data-pb="${esc(p.id)}" placeholder="Change this rule (speak or type)"></textarea></div>`).join('') || '<div class="hint">None yet. Sync with the register.</div>'}`);
  $$('[data-pb]', v).forEach((ta) => ta.addEventListener('change', () => { if (ta.value.trim()) { dkSet('Playbooks', ta.dataset.pb, { feedback: ta.value.trim() }); toast('Sent to Claude'); } }));
}
function regCardHtml() {
  const t = db.reg.at ? new Date(db.reg.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return `<div class="card" id="regCard"><div class="label">Drive: all devices and the Master Register</div>
    <div class="hint"><b>${esc(stLine())}</b></div>
    ${feedBase() ? '' : `<div class="hint">First link the feed: paste its web app link with the key at the end (…/exec?key=…). It is in the setup doc in Drive (step 6).</div>
      <input type="url" id="regFeed" placeholder="https://script.google.com/macros/s/…/exec?key=…">`}
    <div class="hint">${db.reg.err ? 'Last try: ' + esc(db.reg.err) : t ? 'Synced ' + esc(t) + '. Requests, files, open points and tasks are shared with Drive and Claude.' : 'Not synced yet. One tap brings in the requests and files already in Drive.'}</div>
    <div class="row" style="margin-bottom:0"><button class="btn primary" id="regGo">Sync now</button>${db.reg.url ? `<a class="btn" href="${esc(db.reg.url)}" target="_blank">Open the register</a>` : ''}</div></div>`;
}
function wireRegCard(v) {
  const b = $('#regGo', v); if (!b) return;
  b.onclick = async () => {
    const f = $('#regFeed', v);
    if (f) {
      const raw = f.value.trim();
      if (!/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec/.test(raw)) return toast('Paste the web app link (it ends in /exec?key=…)');
      if (!/[?&]key=/.test(raw)) return toast('Add ?key=… at the end (the key is in the setup doc, step 6)', 6000);
      db.prefs.sheetUrl = raw; save();
    }
    b.disabled = true; b.textContent = 'Syncing…';
    await stPull(); const j = await regSync({ quiet: false }); if (j) toast(`Synced${j.added.length ? ': ' + j.added.length + ' new from Drive' : ''}${j.sent ? ', ' + j.sent + ' sent' : ''}`); route(); };
}
// The request's files: from the register (made by the app or by Claude) and links you added.
function regFilesHtml(r) {
  const L = r.links || {}, seen = new Set(), items = [];
  const add = (label, url) => { if (url && !seen.has(url)) { seen.add(url); items.push(`<a class="btn" style="display:block;text-align:center;margin-top:6px" href="${esc(url)}" target="_blank">${esc(label)}</a>`); } };
  add('Open the folder', L.folder || r.folder); add('Open the PRF', regLink(r, 'prf')); add('Open the SOW', regLink(r, 'sow')); add('Open the form', L.form);
  (r.outputs || []).forEach((o) => add('Open: ' + (o.title || o.kind), o.link));
  return items.length ? `<div class="card"><div class="label">Files in Drive</div>${items.join('')}</div>` : '';
}

// ---------- the same portal on every device (v1.27, feed v11) ----------
// The app's data lives in one file in your Drive (through the feed). Each device loads it when it opens or comes back
// to the front, and saves its changes a few seconds after you make them. If two devices changed things at the same
// time, the second one merges (same item on both: this device's version wins) and saves again.
// Kept on each device only: the AI key, photos in the sorter, people from linked lists (they reload from Drive),
// parent emails from photo rosters, signatures and fonts.
const ST_DEVICE_ONLY = ['aiKey', 'aiModel', 'stRev', 'stDirty', 'stAt', 'stFrom', 'stErr', 'device', 'noCopy', 'handoverAt', 'loadedAt', 'stOk', 'rfAt', 'rfOpen'];
function stDevice() { return db.prefs.device ||= /iPhone|iPad/.test(navigator.userAgent) ? (navigator.standalone ? 'iPhone (home-screen app)' : 'iPhone (Safari)') : /Mac|Windows|Linux/.test(navigator.userAgent) ? 'Laptop' : 'Device'; }
function stPayload() {
  const d = handoverData().db;
  for (const k of ST_DEVICE_ONLY) delete d.prefs[k];
  return d;
}
// Union of two snapshots: lists of items are joined by ID (the local one wins on the same ID), other values: local if set.
function stMerge(remote, local) {
  const out = { ...remote };
  if (remote.events?.length) local = { ...local, events: (local.events || []).filter((e) => !/^Sample: /.test(e.titleEN || '')) };
  for (const [k, lv] of Object.entries(local)) {
    const rv = remote[k];
    if (k === 'prefs') { out.prefs = { ...(rv || {}), ...lv }; continue; }
    if (Array.isArray(lv) && Array.isArray(rv) && [...lv, ...rv].every((x) => x && typeof x === 'object' && x.id)) {
      const m = new Map(rv.map((x) => [x.id, x])); for (const x of lv) m.set(x.id, x); out[k] = [...m.values()];
    } else if (lv != null && !(Array.isArray(lv) && !lv.length && Array.isArray(rv) && rv.length)) out[k] = lv;
  }
  return out;
}
// Put a snapshot into this device, keeping what only this device has.
function stApply(n, rev, from) {
  const keepPrefs = Object.fromEntries(ST_DEVICE_ONLY.map((k) => [k, db.prefs[k]]).filter(([, v]) => v !== undefined));
  const people = Object.fromEntries((db.lists || []).filter((l) => l.sourceUrl).map((l) => [l.id, l]));
  const emails = Object.fromEntries((db.shoots || []).map((x) => [x.id, x.ro || {}]));
  n.prefs = { ...n.prefs, ...keepPrefs, stRev: rev, stAt: Date.now(), stFrom: from || '' };
  n.batches = db.batches || [];
  n.lists = (n.lists || []).map((l) => (l.sourceUrl && people[l.id] ? { ...l, people: people[l.id].people, synced: people[l.id].synced, updated: people[l.id].updated } : l));
  for (const sh of n.shoots || []) for (const [pid, r] of Object.entries(sh.ro || {})) if (emails[sh.id]?.[pid]?.email) r.email = emails[sh.id][pid].email;
  stSoon.applying = true;
  try { for (const k of Object.keys(db)) delete db[k]; Object.assign(db, n); save(); } finally { stSoon.applying = false; }
}
function stQuietSave(patch) { stSoon.applying = true; try { Object.assign(db.prefs, patch); save(); } finally { stSoon.applying = false; } }
// Called by save(): a change on this device is sent a few seconds later.
function stSoon() {
  if (stSoon.applying) return;
  db.prefs.stDirty = 1;
  if (db.prefs.stRev == null || !navigator.onLine) return;
  clearTimeout(stSoon.t); stSoon.t = setTimeout(() => stPush().catch((e) => stQuietSave({ stErr: e.message })), 3000);
}
async function stPull() {
  if (!feedBase() || !navigator.onLine || stPull.busy) return false;
  stPull.busy = true;
  try {
    const j = await feedGet({ action: 'state', rev: db.prefs.stRev ?? -1 });
    if (j.rev == null) throw new Error('The people feed needs the v11 update (see the setup doc)');
    if (!j.same) {
      if (!j.data) { stQuietSave({ stRev: j.rev || 0 }); }
      else if (db.prefs.stRev == null || db.prefs.stDirty) { const local = stPayload(); stApply(stMerge(j.data, local), j.rev, j.device); stQuietSave({ stDirty: 1 }); }
      else stApply(j.data, j.rev, j.device);
      if (!j.data || db.prefs.stDirty) await stPush();
      route();
    } else if (db.prefs.stDirty) await stPush();
    stQuietSave({ stErr: '', stOk: Date.now() });
    return true;
  } catch (e) { stQuietSave({ stErr: e.message }); return false; }
  finally { stPull.busy = false; }
}
async function stPush(again = true) {
  if (!feedBase() || db.prefs.stRev == null || !db.prefs.stDirty) return;
  if (stPush.busy) { stPush.more = true; return; }
  stPush.busy = true;
  try { await stPushNow(again); } finally { stPush.busy = false; }
  if (stPush.more) { stPush.more = false; if (db.prefs.stDirty) return stPush(); }
}
async function stPushNow(again) {
  const r = await feedPost({ action: 'stateSave', baseRev: db.prefs.stRev, device: stDevice(), data: stPayload() });
  if (r.ok) return stQuietSave({ stRev: r.rev, stDirty: 0, stAt: Date.now() });
  if (r.conflict && again) { stApply(stMerge(r.data || {}, stPayload()), r.rev, r.device); stQuietSave({ stDirty: 1 }); route(); return stPushNow(false); }
}
function stLine() {
  if (!feedBase()) return 'Not linked to Drive yet: what you do here stays on this device.';
  if (db.prefs.stErr) return 'Last try: ' + db.prefs.stErr;
  if (db.prefs.stRev == null) return 'Connecting to Drive…';
  return `Same on all your devices · saved to Drive${db.prefs.stAt ? ' ' + new Date(db.prefs.stAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}${db.prefs.stDirty ? ' · changes waiting' : ''}`;
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') stPull(); else if (db.prefs.stDirty) stPush().catch((e) => stQuietSave({ stErr: e.message })); });
window.addEventListener('online', () => stPull());

// ================= Refresh everything =================
// One button pulls the newest copy of every shared source; each source then shows its own line:
// ✓ up to date (when), ⚠ using the copy on this device (why, and what to do), ✗ not working.
// Status is read from what each sync left behind, so it is right whatever started the sync.
const rfWhen = (t) => t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
function rfFix(msg) {
  const m = String(msg || '');
  if (/v\d+ update|Update your Google script|Unknown action/i.test(m)) return 'Update the Google script to the newest version (setup doc in Drive).';
  if (/No internet/i.test(m)) return 'Connect to the internet, then Refresh.';
  if (/No reply in time/i.test(m)) return 'Drive was slow: Refresh again in a minute.';
  if (/Could not reach|wrong or blocked/i.test(m)) return 'Check the internet, then that the link still opens in the browser.';
  if (/\b(401|403)\b|key|denied|permission|access/i.test(m)) return 'Check the key at the end of the feed link, and that the sheet is shared with the feed’s account.';
  if (/only \d+ people/i.test(m)) return 'Open the list: check the sheet, then accept or keep the old copy.';
  return 'Refresh again; if it keeps failing, open the item to see more.';
}
function rfStatus() {
  const out = [], on = navigator.onLine;
  if (!on) out.push({ s: 'warn', name: 'Internet', msg: 'Offline: you are working on the copy on this device. Changes are kept and sent when you are back online.' });
  if (!feedBase()) {
    out.push({ s: 'bad', name: 'Drive link', msg: 'This device is not linked to your Drive, so nothing is shared with your other devices yet.', fix: 'Paste the feed link once (…/exec?key=…, from the setup doc in Drive, step 6).', href: '#/people', go: 'Link it' });
    return out;
  }
  const p = db.prefs;
  out.push(p.stErr ? { s: 'bad', name: 'App work (events, drafts, stories, settings)', msg: 'Last try failed: ' + p.stErr, fix: rfFix(p.stErr) }
    : p.stRev == null ? { s: 'warn', name: 'App work (events, drafts, stories, settings)', msg: 'Not fetched yet.' }
    : { s: p.stDirty ? 'warn' : 'ok', name: 'App work (events, drafts, stories, settings)', msg: `Checked ${rfWhen(p.stOk || p.stAt) || 'now'}${p.stDirty ? ' · changes on this device not sent yet' : ''}` });
  for (const l of db.lists.filter((x) => x.sourceUrl)) {
    out.push(l.error ? { s: 'warn', name: l.name, msg: `Using the copy from ${rfWhen(l.synced || l.updated) || 'before'} (${l.people.length} people): ${l.error}`, fix: rfFix(l.error), href: '#/people/' + l.id, go: 'Open list' }
      : !l.synced ? { s: 'warn', name: l.name, msg: 'Not loaded yet.' }
      : { s: 'ok', name: l.name, msg: `${l.people.length} people · updated ${rfWhen(l.synced)}` });
  }
  out.push(db.reg.err ? { s: 'bad', name: 'Master Register (requests, tasks, decisions)', msg: 'Last try failed: ' + db.reg.err, fix: rfFix(db.reg.err) }
    : db.reg.at ? { s: 'ok', name: 'Master Register (requests, tasks, decisions)', msg: 'Synced ' + rfWhen(db.reg.at) }
    : { s: 'warn', name: 'Master Register (requests, tasks, decisions)', msg: 'Not synced yet.' });
  out.push(p.mailErr ? { s: 'warn', name: 'Inbox', msg: p.mailErr, fix: rfFix(p.mailErr), href: '#/in', go: 'Open inbox' }
    : { s: p.mailAt ? 'ok' : 'warn', name: 'Inbox', msg: p.mailAt ? 'Checked ' + rfWhen(p.mailAt) : 'Not checked yet.' });
  const waits = [];
  if (db.certs.queue.length) waits.push(`${db.certs.queue.length} certificate(s) not in the register${db.certs.lastLogError ? ' (' + db.certs.lastLogError + ')' : ''}`);
  if (db.entities.queue.length) waits.push(`${db.entities.queue.length} contact(s) not saved to Drive${db.entities.error ? ' (' + db.entities.error + ')' : ''}`);
  if (p.logErr) waits.push('Capture log: ' + p.logErr);
  out.push(waits.length ? { s: 'warn', name: 'Waiting to send', msg: waits.join(' · '), fix: rfFix(db.certs.lastLogError || db.entities.error || p.logErr) }
    : { s: 'ok', name: 'Waiting to send', msg: 'Nothing waiting: certificates, contacts and the capture log are in Drive.' });
  return out;
}
const rfWorst = (st = rfStatus()) => st.some((x) => x.s === 'bad') ? 'bad' : st.some((x) => x.s === 'warn') ? 'warn' : 'ok';
function rfDot() {
  const b = $('#homeBtn'); if (!b) return;
  const w = rfWorst(); b.classList.toggle('rf-warn', w === 'warn'); b.classList.toggle('rf-bad', w === 'bad');
}
let rfBusy = null;
// auto: started by the app (no toast, lists only when a day old); the button forces everything.
function refreshAll({ auto = false, lists } = {}) {
  if (rfBusy) return rfBusy;
  rfBusy = (async () => {
    const force = !auto;
    try {
      if (feedBase() && navigator.onLine) {
        await stPull();
        await Promise.allSettled([
          syncAll(lists ?? force),
          regSync({ quiet: true }),
          pullInbox(force),
          flushCertQueue(),
          flushEntityQueue().catch((e) => { db.entities.error = whyFailed(e); save(); }).then(() => { if (!db.entities.queue.length && db.entities.error) { db.entities.error = ''; save(); } }),
          flushLog(force),
          loadYearCalendar(),
        ]);
      } else loadYearCalendar();
      if (feedBase() && navigator.onLine && db.prefs.stDirty) await stPush().catch((e) => stQuietSave({ stErr: e.message }));
      stQuietSave({ rfAt: Date.now() });
    } finally { rfBusy = null; }
    rfDot();
    const h = location.hash || '#/';
    if ((h === '#/' || h === '#') && !document.activeElement?.matches?.('input,textarea')) route();
    if (!auto) { const w = rfWorst(); toast(w === 'ok' ? 'Everything is up to date ✓' : w === 'warn' ? 'Refreshed · some items use the copy on this device (see the list)' : 'Some sources failed: see the list on Home', 4000); }
  })();
  return rfBusy;
}
function rfCardHtml() {
  const st = rfStatus(), w = rfWorst(st), open = w !== 'ok' || db.prefs.rfOpen;
  const head = w === 'ok' ? 'Everything up to date' : w === 'warn' ? 'Some items use the copy on this device' : 'Something needs you';
  const ic = { ok: '✓', warn: '⚠', bad: '✗' };
  return `<div class="card rf rf-${w}" id="rfCard">
    <div class="row" style="align-items:center;margin:0"><div style="flex:1"><div class="label" style="margin:0"><span class="rf-dot"></span>${head}</div>
      <div class="hint" style="margin:2px 0 0">${db.prefs.rfAt ? 'Last refresh ' + rfWhen(db.prefs.rfAt) : 'Not refreshed on this device yet'}</div></div>
      <button class="btn primary" id="rfGo">${rfBusy ? 'Refreshing…' : '⟳ Refresh everything'}</button></div>
    <button class="linkish" id="rfMore" style="margin-top:6px">${open ? 'Hide details' : 'Show details'}</button>
    ${open ? `<div class="rf-list">${st.map((x) => `<div class="rf-item rf-${x.s}"><b>${ic[x.s]} ${esc(x.name)}</b><div class="hint" style="margin:2px 0 0">${esc(x.msg)}</div>${x.s !== 'ok' && x.fix ? `<div class="hint rf-fix">What to do: ${esc(x.fix)}</div>` : ''}${x.href && x.s !== 'ok' ? `<a class="btn" href="${x.href}" style="margin-top:6px">${esc(x.go || 'Open')}</a>` : ''}</div>`).join('')}
      <div class="hint" style="margin:8px 0 0">Kept on this device only: photos and reel drafts (upload a batch to Drive to share it), the AI key, signatures and fonts.</div></div>` : ''}
  </div>`;
}
function wireRfCard(v) {
  const go_ = $('#rfGo', v); if (!go_) return;
  go_.onclick = async () => { go_.disabled = true; go_.textContent = 'Refreshing…'; await refreshAll(); route(); };
  $('#rfMore', v).onclick = () => { stQuietSave({ rfOpen: !db.prefs.rfOpen }); route(); };
}

// Issued certificates wait here until the register in Drive has them.
async function flushCertQueue() {
  const q = db.certs.queue; if (!q.length || !feedBase()) return;
  try { const j = await feedPost({ action: 'certlog', rows: q }); db.certs.queue = q.slice(j.logged ?? q.length); db.prefs.registerUrl = j.url || db.prefs.registerUrl; save(); }
  catch (e) { db.certs.lastLogError = whyFailed(e); save(); }
}

function certsView() {
  const camps = [...db.certs.campaigns].sort((a, b) => b.created - a.created);
  const v = show('Certificates', '#/hub/services', `
    <div class="hint">Every certificate uses the same locked design: <b>School</b> (TBZ) or <b>Official</b> (QF standard). Pick a kind to start.</div>
    <div class="tiles small">${Object.entries(CERT_TYPES).map(([k, t]) => `<button class="tile" data-t="${k}"><b>${esc(t.label)}</b><span>${t.frame === 'official' ? 'Official (QF)' : 'School (TBZ)'}</span></button>`).join('')}</div>
    ${db.certs.queue.length ? `<div class="verify offline"><div class="label">${db.certs.queue.length} certificate(s) not in the register yet</div><div class="hint" style="margin:4px 0 0">${esc(db.certs.lastLogError || 'They are sent when the app is online and the feed is linked.')}</div><button class="btn" id="flush" style="margin-top:8px">Send now</button></div>` : ''}
    ${tplListHtml()}
    <h3>Campaigns</h3>
    <div class="list">${camps.map((c) => `<a class="item" href="#/cert/${c.id}"><div class="main"><div class="t">${esc(c.occasionEN || c.occasionAR || CERT_TYPES[c.type]?.label || 'Certificate')}</div>
      <div class="s">${esc(CERT_TYPES[c.type]?.label || '')} · ${c.recipients.length} people · ${c.issued.length ? 'issued ' + fmtWhen(c.issued[c.issued.length - 1].at) : 'not issued'}</div></div><span class="chev">›</span></a>`).join('') || '<div class="hint">None yet.</div>'}</div>
    <div class="list" style="margin-top:14px">
      <a class="item" href="#/certs/register"><div class="main"><div class="t">Register &amp; reports</div><div class="s">Who received what, for award nominations</div></div><span class="chev">›</span></a>
      <a class="item" href="#/certs/signers"><div class="main"><div class="t">Signatures</div><div class="s">${db.prefs.signers.length ? db.prefs.signers.map((g) => esc(g.nameEN || g.nameAR)).join(', ') : 'Add who signs'}</div></div><span class="chev">›</span></a>
    </div>`);
  $$('[data-t]', v).forEach((b) => (b.onclick = () => { const c = newCampaign(b.dataset.t); db.certs.campaigns.push(c); save(); go('#/cert/' + c.id); }));
  $('#tplAdd', v).onclick = () => { const t = { ...db.prefs.certTemplates[0], id: uid('tpl'), name: 'New design', lang: 'both', hasImg: false, color: '#002554', accent: '#BD9A5F', nameY: 0.47, nameSize: 9, lineY: 0.55, reasonY: 0.63, reasonSize: 4.4, dateX: 0.18, dateY: 0.86, dateSize: 4, signY: 0.86 }; db.prefs.certTemplates.push(t); save(); go('#/certs/tpl/' + t.id); };
  if ($('#flush', v)) $('#flush', v).onclick = async () => { await flushCertQueue(); toast(db.certs.queue.length ? 'Still not sent: ' + (db.certs.lastLogError || '') : 'Register updated ✓'); route(); };
}

function signersView() {
  const v = show('Signatures', '#/certs', `
    <div class="hint">Who signs certificates. The signature picture is kept only on this phone (not in the app’s code or online). Use a photo or scan on white paper: the white is removed.</div>
    <div id="sg"></div>
    <button class="btn" id="addSg" style="width:100%">+ Add a signer</button>`);
  const render = async () => {
    await certAssets();
    $('#sg', v).innerHTML = db.prefs.signers.map((g) => `<div class="card" data-id="${g.id}">
      <div class="pair"><input type="text" data-f="nameEN" placeholder="Name in English" value="${esc(g.nameEN)}"><input type="text" dir="rtl" data-f="nameAR" placeholder="الاسم بالعربية" value="${esc(g.nameAR)}">
      <input type="text" data-f="titleEN" placeholder="Title, e.g. School Principal" value="${esc(g.titleEN)}"><input type="text" dir="rtl" data-f="titleAR" placeholder="المسمى، مثل: مدير المدرسة" value="${esc(g.titleAR)}"></div>
      <div class="row" style="margin-top:8px;align-items:center">${CERT_ASSETS.sigs.get(g.id) ? `<img src="${CERT_ASSETS.sigs.get(g.id).src}" style="height:44px;background:#fff;border-radius:6px">` : '<span class="hint" style="margin:0">No signature picture</span>'}
      <label class="btn">Signature picture<input type="file" accept="image/*" hidden></label><button class="btn danger" data-rm>Remove</button></div></div>`).join('') || '<div class="hint">No signers yet.</div>';
    $$('#sg .card', v).forEach((card) => {
      const g = db.prefs.signers.find((x) => x.id === card.dataset.id);
      $$('[data-f]', card).forEach((i) => (i.oninput = () => { g[i.dataset.f] = i.value.trim(); save(); }));
      $('input[type=file]', card).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const b = await cleanSignature(f); if (!b) return toast('Could not read that picture'); await sigPut(g.id, b); CERT_ASSETS.sigs.delete(g.id); render(); };
      $('[data-rm]', card).onclick = async () => { if (!confirm('Remove this signer?')) return; db.prefs.signers = db.prefs.signers.filter((x) => x !== g); await sigPut(g.id, null); save(); render(); };
    });
  };
  $('#addSg', v).onclick = () => { db.prefs.signers.push({ id: uid('g'), nameEN: '', nameAR: '', titleEN: '', titleAR: '' }); save(); render(); };
  render();
}
// Make the paper white transparent and crop to the ink.
async function cleanSignature(file) {
  const img = await loadImg(URL.createObjectURL(file)); if (!img) return null;
  const k = Math.min(1, 1600 / img.width); const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height); const p = d.data; let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  for (let i = 0; i < p.length; i += 4) {
    const l = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2];
    const a = l > 200 ? 0 : l < 120 ? 255 : Math.round((200 - l) * 255 / 80);
    p[i + 3] = a;
    if (a > 40) { const n = i / 4, xx = n % c.width, yy = (n / c.width) | 0; if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
  }
  x.putImageData(d, 0, 0);
  if (x1 <= x0) return null;
  const o = document.createElement('canvas'); o.width = x1 - x0 + 20; o.height = y1 - y0 + 20; o.getContext('2d').drawImage(c, x0 - 10, y0 - 10, o.width, o.height, 0, 0, o.width, o.height);
  return new Promise((res) => o.toBlob(res, 'image/png'));
}

function certPrompt(c, withNames) {
  const T = CERT_TYPES[c.type] || CERT_TYPES.custom;
  const people = c.recipients.map((r, i) => `${i + 1}. ${withNames ? (r.kind === 'parent' ? 'parent of ' + (r.childEN || '').split(' ')[0] : (r.nameEN || '').split(' ')[0] || '(name)') + ', ' : ''}${r.kind}${r.lineEN ? ', ' + r.lineEN : ''}${r.note ? ' — what they did: ' + r.note : ''}`).join('\n');
  return `You write the short reason line on school certificates for Tariq Bin Ziad School (Qatar Foundation), in English and Arabic.
Certificate: ${c.titleEN} / ${c.titleAR}${c.occasionEN || c.occasionAR ? `\nOccasion: ${c.occasionEN} ${c.occasionAR}` : ''}
The line follows "${c.reasonLeadEN}" in English and "${c.reasonLeadAR}" in Arabic, so do not repeat those words.
${c.reasonEN || c.reasonAR ? `General reason (adapt it per person): ${c.reasonEN} / ${c.reasonAR}\n` : ''}Rules: formal and warm, at most 16 words each, no names, no emojis. Arabic: Modern Standard Arabic${withNames ? ', masculine or feminine to match each first name' : ', in a form that suits a boy or a girl'}.
I will tell you below or in the chat what each person did; ask me if anything is unclear.

People:
${people}

Answer with JSON only:
{"recipients":[{"n":1,"reasonEN":"...","reasonAR":"...","positionEN":"","positionAR":""}]}
Use positionEN/positionAR only for a place or rank (e.g. "First Place" / "المركز الأول").`;
}

function certView(id) {
  const c = campById(id); if (!c) return location.replace('#/certs');
  const T = CERT_TYPES[c.type] || CERT_TYPES.custom;
  let previewId = c.recipients[0]?.id || null, pickKind = null;
  const v = show(T.label, '#/certs', `
    <div class="field"><div class="label">Occasion (optional)</div><div class="pair"><input type="text" data-k="occasionEN" placeholder="e.g. Math Day Competition 2026"><input type="text" dir="rtl" data-k="occasionAR" placeholder="مثل: مسابقة يوم الرياضيات 2026"></div></div>
    <div class="field"><div class="label">Reason for everyone (change it per person below)</div><div class="pair"><textarea rows="2" data-k="reasonEN" placeholder="${esc(c.reasonLeadEN)} …"></textarea><textarea rows="2" dir="rtl" data-k="reasonAR" placeholder="${esc(c.reasonLeadAR)} …"></textarea></div>
      <div class="pair" style="margin-top:6px"><input type="text" data-k="positionEN" placeholder="Place or rank for everyone (optional)"><input type="text" dir="rtl" data-k="positionAR" placeholder="المركز (اختياري)"></div></div>
    <div class="field"><div class="label">Date on the certificate</div><input type="date" data-k="date"></div>
    <div class="field"><div class="label">Signed by</div><div class="chips" id="sgn"></div><a href="#/certs/signers" style="font-size:15px">Add or edit signers</a></div>
    <h3>Design</h3>
    <select id="tplSel" style="width:100%;margin-bottom:8px"><option value="">Standard design (locked)</option>${db.prefs.certTemplates.map((t) => `<option value="${t.id}" ${c.tplId === t.id ? 'selected' : ''}>${esc(t.name)}${t.hasImg ? '' : ' · artwork missing'}</option>`).join('')}</select>
    <div class="seg" id="frame"><button data-v="school">School (TBZ)</button><button data-v="official">Official (QF)</button></div>
    <div class="seg" id="lang" style="margin-top:8px"><button data-v="both">Both</button><button data-v="ar">Arabic</button><button data-v="en">English</button></div>
    <details class="more"><summary>Wording</summary><div class="in">
      <div class="pair"><input type="text" data-k="titleEN" placeholder="Title"><input type="text" dir="rtl" data-k="titleAR" placeholder="العنوان">
      <input type="text" data-k="leadEN" placeholder="is awarded to"><input type="text" dir="rtl" data-k="leadAR" placeholder="تمنح إلى">
      <input type="text" data-k="reasonLeadEN" placeholder="for"><input type="text" dir="rtl" data-k="reasonLeadAR" placeholder="وذلك">
      <input type="text" data-k="phraseEN" placeholder="Closing phrase (optional)"><input type="text" dir="rtl" data-k="phraseAR" placeholder="عبارة ختامية (اختياري)"></div>
      <label class="check"><input type="checkbox" data-k="hero"> Big title (as on Kafu)</label></div></details>
    <div class="card" style="padding:8px"><canvas id="prev" style="width:100%;display:block;border-radius:6px;box-shadow:0 0 0 1px var(--sep)"></canvas><div class="hint" id="prevWho" style="margin:6px 0 0;text-align:center"></div></div>

    <h3>Who receives it (<span id="nrec">${c.recipients.length}</span>)</h3>
    <div class="seg" id="addKind"><button data-v="students">Students</button><button data-v="staff">Staff</button><button data-v="parent">Parent of…</button><button data-v="other">Other</button></div>
    <div id="addBox"></div>
    <div class="list" id="recs"></div>

    <details class="more"><summary>Personalise reasons with ${aiName()}</summary><div class="in">
      <div class="hint" style="margin:0 0 8px">Add “what they did” to each person (tap a name), then copy the prompt. Names are not sent unless you tick the box.</div>
      <label class="check"><input type="checkbox" id="withNames"> Include first names (helps Arabic grammar)</label>
      <button class="btn" id="aiGo" style="width:100%">Open ${aiName()} with the prompt</button>
      <textarea id="aiAns" rows="4" placeholder="Paste ${aiName()}’s answer here" style="margin-top:8px"></textarea>
      <button class="btn" id="aiUse" style="width:100%;margin-top:6px">Use the answer</button></div></details>

    <h3>Make</h3>
    <div class="seg" id="mode"><button data-v="school">Print at school</button><button data-v="shop">Print shop</button></div>
    <div class="hint" id="modeHint"></div>
    <button class="btn primary big" id="pdf">Make PDF</button>
    <button class="btn" id="png" style="width:100%">Make images (PNG)</button>
    <div class="hint" id="prog"></div>
    ${c.issued.length ? `<div class="hint">Issued: ${c.issued.map((x) => `${fmtWhen(x.at)} (${x.count})`).join(' · ')}</div>` : ''}
    <button class="btn danger" id="del" style="width:100%;margin-top:18px">Delete campaign</button>`);
  bind(v, c, () => draw());
  $('#tplSel', v).onchange = (e) => { c.tplId = e.target.value; save(); $('#frame', v).style.display = c.tplId ? 'none' : ''; draw(); };
  $('#frame', v).style.display = c.tplId ? 'none' : '';
  const segs = () => {
    $$('#frame button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === c.frame); b.onclick = () => { c.frame = b.dataset.v; save(); segs(); draw(); }; });
    $$('#lang button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === c.lang); b.onclick = () => { c.lang = b.dataset.v; save(); segs(); draw(); }; });
    const m = db.prefs.certMode || 'school';
    $$('#mode button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === m); b.onclick = () => { db.prefs.certMode = b.dataset.v; save(); segs(); }; });
    $('#modeHint', v).textContent = m === 'shop' ? 'A4 with 3 mm bleed and crop marks, 300 dpi. Send the PDF to the print company and ask them to trim to A4.' : 'Exact A4, 200 dpi, nothing near the paper edge. Print at 100% (“Actual size”), not “Fit to page”.';
    $('#sgn', v).innerHTML = db.prefs.signers.map((g) => `<button data-g="${g.id}" class="${c.signerIds.includes(g.id) ? 'on' : ''}">${esc(g.nameEN || g.nameAR || 'Signer')}<small>${esc(g.titleEN || '')}</small></button>`).join('') || '<span class="hint" style="margin:0">No signers yet.</span>';
    $$('#sgn button', v).forEach((b) => (b.onclick = () => { const g = b.dataset.g; c.signerIds = c.signerIds.includes(g) ? c.signerIds.filter((x) => x !== g) : [...c.signerIds, g].slice(-2); save(); segs(); draw(); }));
  };
  let drawing = null;
  const draw = async () => {
    await certAssets();
    clearTimeout(drawing);
    drawing = setTimeout(async () => {
      const r = c.recipients.find((x) => x.id === previewId) || c.recipients[0] || { kind: 'student', nameEN: 'Name', nameAR: 'الاسم' };
      await drawAny($('#prev', v), certFor(c, r, 'XXXX-XXXXX'), c, { mode: 'school', pxPerMm: 2.6 });
      $('#prevWho', v).textContent = c.recipients.length ? `Preview: ${recName(r)}${c.recipients.length > 1 ? ' (tap a name to preview it)' : ''}` : 'Preview with sample text';
    }, 60);
  };
  const recs = () => {
    $('#nrec', v).textContent = c.recipients.length;
    $('#recs', v).innerHTML = c.recipients.map((r) => `<div class="item rec" data-id="${r.id}"><div class="main"><div class="t">${esc(recName(r))}${r.nameAR && r.nameEN ? ` <span dir="rtl" class="ar">${esc(r.nameAR)}</span>` : ''}</div>
      <div class="s">${esc([r.kind === 'parent' ? 'Parent of ' + (r.childEN || r.childAR) : '', r.lineEN, r.positionEN, r.reasonEN ? '✎ own reason' : ''].filter(Boolean).join(' · '))}${!(r.nameAR || r.childAR) && c.lang !== 'en' ? ' · <span style="color:var(--orange)">no Arabic name</span>' : ''}</div>
      <div class="edit" hidden><div class="pair">
        <input type="text" data-f="nameEN" placeholder="${r.kind === 'parent' ? 'Parent’s name (optional)' : 'Name in English'}" value="${esc(r.nameEN)}"><input type="text" dir="rtl" data-f="nameAR" placeholder="${r.kind === 'parent' ? 'اسم ولي الأمر (اختياري)' : 'الاسم بالعربية'}" value="${esc(r.nameAR)}">
        <input type="text" data-f="lineEN" placeholder="Class, role or organisation" value="${esc(r.lineEN)}"><input type="text" dir="rtl" data-f="lineAR" placeholder="الصف أو الصفة أو الجهة" value="${esc(r.lineAR)}">
        <input type="text" data-f="positionEN" placeholder="Place (optional)" value="${esc(r.positionEN || '')}"><input type="text" dir="rtl" data-f="positionAR" placeholder="المركز" value="${esc(r.positionAR || '')}">
        <textarea rows="2" data-f="reasonEN" placeholder="Own reason (else the general one)">${esc(r.reasonEN || '')}</textarea><textarea rows="2" dir="rtl" data-f="reasonAR" placeholder="سبب خاص">${esc(r.reasonAR || '')}</textarea></div>
        <input type="text" data-f="note" placeholder="What they did (for ${aiName()}, not printed)" value="${esc(r.note || '')}" style="margin-top:6px">
        <div class="row" style="margin-top:6px"><button class="btn" data-one>PDF for this person</button><button class="btn danger" data-rm>Remove</button></div></div></div></div>`).join('') || '<div class="hint">Nobody yet.</div>';
    $$('#recs .rec', v).forEach((row) => {
      const r = c.recipients.find((x) => x.id === row.dataset.id);
      $('.main', row).addEventListener('click', (e) => { if (e.target.closest('.edit')) return; previewId = r.id; draw(); const ed = $('.edit', row); ed.hidden = !ed.hidden; });
      $$('[data-f]', row).forEach((i) => (i.oninput = () => { r[i.dataset.f] = i.value.trim(); save(); draw(); }));
      $('[data-rm]', row).onclick = () => { c.recipients = c.recipients.filter((x) => x !== r); save(); recs(); draw(); };
      $('[data-one]', row).onclick = () => issue([r], 'pdf');
    });
  };
  const picked = (p) => c.recipients.some((r) => r.listId === p.id && (pickKind === 'parent') === (r.kind === 'parent'));
  const addKind = () => {
    $$('#addKind button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === pickKind); b.onclick = () => { pickKind = pickKind === b.dataset.v ? null : b.dataset.v; addKind(); }; });
    const box = $('#addBox', v);
    if (!pickKind) { box.innerHTML = ''; return; }
    if (pickKind === 'other') {
      box.innerHTML = `<div class="card"><div class="pair"><input type="text" id="oEN" placeholder="Name in English"><input type="text" dir="rtl" id="oAR" placeholder="الاسم بالعربية"><input type="text" id="oL" placeholder="Organisation or role (optional)"><input type="text" dir="rtl" id="oLA" placeholder="الجهة أو الصفة"></div>
        <button class="btn" id="oAdd" style="width:100%;margin-top:6px">Add</button>
        <div class="label" style="margin-top:12px">Or paste a list</div><textarea id="paste" rows="4" placeholder="One per line: student IDs, or names as in the lists"></textarea><button class="btn" id="pasteGo" style="width:100%;margin-top:6px">Add the list</button></div>`;
      $('#oAdd', box).onclick = () => { const r = { id: uid('r'), kind: 'external', nameEN: $('#oEN', box).value.trim(), nameAR: $('#oAR', box).value.trim(), lineEN: $('#oL', box).value.trim(), lineAR: $('#oLA', box).value.trim() }; if (!r.nameEN && !r.nameAR) return toast('Type a name'); c.recipients.push(r); save(); recs(); draw(); $$('#addBox input', v).forEach((i) => (i.value = '')); };
      $('#pasteGo', box).onclick = async (e) => { e.target.disabled = true; const n = await addPasted(c, $('#paste', box).value); e.target.disabled = false; toast(n.msg, 7000); recs(); draw(); };
      return;
    }
    personPicker(box, (p, list) => {
      const isParent = pickKind === 'parent';
      const had = c.recipients.find((r) => r.listId === p.id && isParent === (r.kind === 'parent'));
      if (had) c.recipients = c.recipients.filter((r) => r !== had);
      else { const r = recipientFrom(p, list, isParent ? 'parent' : ''); c.recipients.push(r); previewId = r.id; }
      save(); recs(); draw();
    }, { kind: pickKind === 'parent' ? 'students' : pickKind, isPicked: picked });
  };
  $('#aiGo', v).onclick = () => { if (!c.recipients.length) return toast('Add people first'); openAI(certPrompt(c, $('#withNames', v).checked), 'chatgpt'); };
  $('#aiUse', v).onclick = () => {
    try {
      const o = parseAnswer($('#aiAns', v).value); const arr = o.recipients || o.stories || [];
      let n = 0;
      for (const x of arr) { const r = c.recipients[(+x.n || 0) - 1]; if (!r) continue; for (const k of ['reasonEN', 'reasonAR', 'positionEN', 'positionAR']) if (x[k]) r[k] = String(x[k]).trim(); n++; }
      save(); recs(); draw(); toast(n ? `Updated ${n} people. Check them before printing.` : 'Nothing matched in that answer');
    } catch (e) { toast('Could not read that: ' + e.message, 6000); }
  };
  const issue = async (list, kind) => {
    if (!list.length) return toast('Add people first');
    if (!c.signerIds.length && !confirm('No signer chosen. Make it anyway?')) return;
    const mode = db.prefs.certMode || 'school', pxPerMm = mode === 'shop' ? 11.811 : 7.874;
    const P = pageSize(mode); const prog = $('#prog', v);
    $('#pdf', v).disabled = $('#png', v).disabled = true;
    try {
      await certAssets();
      const at = Date.now(), pages = [], files = [], rows = [];
      const cv = document.createElement('canvas'); let pw = P.w, ph = P.h;
      for (const [i, r] of list.entries()) {
        prog.textContent = `Making ${i + 1} of ${list.length}…`; await new Promise((res) => setTimeout(res, 0));
        const serial = certSerial(c); const cert = certFor(c, r, serial);
        const dim = await drawAny(cv, cert, c, { mode, pxPerMm }); pw = dim.w; ph = dim.h;
        if (kind === 'pdf') pages.push({ jpeg: await canvasToJpeg(cv, 0.9), w: cv.width, h: cv.height });
        else files.push(new File([await new Promise((res) => cv.toBlob(res, 'image/png'))], `${safeName(recName(r))} ${serial}.png`, { type: 'image/png' }));
        r.serial = serial; r.issuedAt = at;
        rows.push({ serial, issuedAt: new Date(at).toISOString(), campaign: c.occasionEN || c.occasionAR || T.label, type: T.label, frame: c.tplId ? (tplById(c.tplId)?.name || 'Original') : c.frame, kind: r.kind, nameEN: cert.nameEN, nameAR: cert.nameAR, grade: r.grade || '', section: r.section || '', parentOf: r.childEN || '', position: cert.positionEN || cert.positionAR || '', reasonEN: cert.reasonEN || '', reasonAR: cert.reasonAR || '', signedBy: cert.signers.map((g) => g.nameEN || g.nameAR).join(', '), print: mode });
      }
      const label = `${safeName(c.occasionEN || T.label)} ${c.date}`;
      if (kind === 'pdf') files.push(new File([makePDF(pages, pw, ph, label)], `${label}${list.length === 1 ? ' ' + safeName(recName(list[0])) : ''}.pdf`, { type: 'application/pdf' }));
      c.issued.push({ at, count: list.length, mode }); db.certs.queue.push(...rows); save();
      prog.textContent = `Made ${list.length} certificate${list.length > 1 ? 's' : ''} ✓`;
      await shareFiles(files);
      flushCertQueue().then(() => { prog.textContent += db.certs.queue.length ? ' · register: will retry' : ' · logged in the register ✓'; });
    } catch (e) { prog.textContent = 'Failed: ' + e.message; }
    finally { $('#pdf', v).disabled = $('#png', v).disabled = false; }
  };
  $('#pdf', v).onclick = () => issue(c.recipients, 'pdf');
  $('#png', v).onclick = () => issue(c.recipients, 'png');
  $('#del', v).onclick = () => { if (confirm('Delete this campaign from the phone? The register in Drive keeps what was issued.')) { db.certs.campaigns = db.certs.campaigns.filter((x) => x !== c); save(); go('#/certs'); } };
  segs(); recs(); addKind(); draw();
}
const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'certificate';
async function shareFiles(files) {
  if (navigator.canShare?.({ files })) { try { await navigator.share({ files }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  for (const f of files) { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 8000); }
}
// Paste: lines of student IDs (looked up inside Google, IDs never stored) or names from the lists.
async function addPasted(c, text) {
  const lines = text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const ids = lines.filter((s) => /^\d{4,12}$/.test(s)), names = lines.filter((s) => !/^\d{4,12}$/.test(s));
  let added = 0, unknown = [];
  const all = db.lists.flatMap((l) => l.people.map((p) => [p, l]));
  for (const n of names) {
    const q = n.toLowerCase();
    const hits = all.filter(([p]) => (p.nameEN || '').toLowerCase() === q || (p.nameAR || '') === n);
    const hit = hits.length === 1 ? hits[0] : all.filter(([p]) => (p.nameEN || '').toLowerCase().includes(q)).length === 1 ? all.find(([p]) => (p.nameEN || '').toLowerCase().includes(q)) : null;
    if (hit) { if (!c.recipients.some((r) => r.listId === hit[0].id)) { c.recipients.push(recipientFrom(hit[0], hit[1])); added++; } }
    else unknown.push(n);
  }
  if (ids.length) {
    try {
      const j = await feedGet({ action: 'lookup', ids: ids.join(',') });
      for (const s of j.students || []) {
        const p = all.find(([x]) => x.nameEN === s.name && x.grade === s.grade);
        if (p && c.recipients.some((r) => r.listId === p[0].id && r.kind !== 'parent')) continue;
        c.recipients.push(p ? recipientFrom(p[0], p[1]) : { id: uid('r'), kind: 'student', nameEN: s.name, nameAR: s.nameAR, ...gradeLine(s), grade: s.grade, section: s.section }); added++;
      }
      if (j.notFound) unknown.push(`${j.notFound} ID${j.notFound > 1 ? 's' : ''} not found`);
    } catch (e) { unknown.push(`${ids.length} IDs (${whyFailed(e)})`); }
  }
  save();
  return { msg: `Added ${added}.${unknown.length ? ' Not found: ' + unknown.slice(0, 6).join(', ') + (unknown.length > 6 ? '…' : '') + '. Add them with “Other” or fix the spelling.' : ''}` };
}

async function registerView() {
  const v = show('Register & reports', '#/certs', `<div class="hint" id="st">Loading the Certificate Register from Drive…</div><div id="rg"></div>`);
  let rows = [];
  try { rows = (await feedGet({ action: 'certs' })).rows || []; $('#st', v).innerHTML = `${rows.length} certificates in the register.${db.prefs.registerUrl ? ` <a href="${esc(db.prefs.registerUrl)}" target="_blank">Open in Drive</a>` : ''}`; }
  catch (e) { $('#st', v).textContent = `Could not load the register (${whyFailed(e)}). Showing what this phone issued.`; rows = db.certs.campaigns.flatMap((c) => c.recipients.filter((r) => r.serial).map((r) => ({ ...certFor(c, r, r.serial), type: CERT_TYPES[c.type]?.label, campaign: c.occasionEN || CERT_TYPES[c.type]?.label, kind: r.kind, grade: r.grade, section: r.section, issuedAt: new Date(r.issuedAt).toISOString() }))); }
  const types = [...new Set(rows.map((r) => r.type))].sort();
  let type = '', min = 2, q = '';
  $('#rg', v).innerHTML = `
    <div class="card"><div class="label">By kind</div>${types.map((t) => `<div class="hint" style="margin:2px 0">${esc(t)}: <b>${rows.filter((r) => r.type === t).length}</b></div>`).join('') || '<div class="hint">Nothing yet.</div>'}</div>
    <h3>Nominations: who received the most</h3>
    <div class="chips" id="ty"><button data-v="" class="on">All kinds</button>${types.map((t) => `<button data-v="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <div class="row" style="align-items:center;margin-top:6px"><span class="hint" style="margin:0">At least</span><input type="number" id="min" value="2" min="1" style="width:70px"><span class="hint" style="margin:0">certificates</span></div>
    <div class="list" id="top"></div>
    <h3>Look up a person</h3><input type="text" id="q" placeholder="Name in English or Arabic"><div class="list" id="hits"></div>
    <button class="btn" id="csv" style="width:100%;margin-top:14px">Save the report to Files (CSV)</button>`;
  const key = (r) => `${r.nameEN || r.nameAR}|${r.grade || ''}${r.section || ''}`;
  const top = () => {
    const xs = rows.filter((r) => !type || r.type === type); const m = new Map();
    xs.forEach((r) => { const k = key(r); const e = m.get(k) || { r, n: 0, kinds: new Set() }; e.n++; e.kinds.add(r.campaign); m.set(k, e); });
    const list = [...m.values()].filter((e) => e.n >= min).sort((a, b) => b.n - a.n).slice(0, 100);
    $('#top', v).innerHTML = list.map((e) => `<div class="item"><div class="main"><div class="t">${esc(e.r.nameEN || e.r.nameAR)}</div><div class="s">${esc([e.r.kind, e.r.grade && gradeLabel(e.r.grade) + (e.r.section || '')].filter(Boolean).join(' · '))} · ${esc([...e.kinds].slice(0, 3).join(', '))}</div></div><b>${e.n}</b></div>`).join('') || '<div class="hint">Nobody yet at that number.</div>';
  };
  const hits = () => {
    const s = q.trim().toLowerCase();
    $('#hits', v).innerHTML = s.length < 2 ? '' : rows.filter((r) => (r.nameEN || '').toLowerCase().includes(s) || (r.nameAR || '').includes(q.trim())).slice(0, 60)
      .map((r) => `<div class="item"><div class="main"><div class="t">${esc(r.nameEN || r.nameAR)}</div><div class="s">${esc([r.type, r.campaign, r.position, (r.issuedAt || '').slice(0, 10), r.serial].filter(Boolean).join(' · '))}</div></div></div>`).join('') || '<div class="hint">No certificates found.</div>';
  };
  $$('#ty button', v).forEach((b) => (b.onclick = () => { type = b.dataset.v; $$('#ty button', v).forEach((x) => x.classList.toggle('on', x === b)); top(); }));
  $('#min', v).oninput = (e) => { min = Math.max(1, +e.target.value || 1); top(); };
  $('#q', v).oninput = (e) => { q = e.target.value; hits(); };
  $('#csv', v).onclick = () => {
    const H = ['serial', 'issuedAt', 'type', 'campaign', 'kind', 'nameEN', 'nameAR', 'grade', 'section', 'parentOf', 'position', 'reasonEN', 'reasonAR', 'signedBy'];
    const qq = (x) => (/[",\n]/.test(String(x ?? '')) ? '"' + String(x).replace(/"/g, '""') + '"' : String(x ?? ''));
    const csv = '﻿' + [H, ...rows.map((r) => H.map((k) => r[k]))].map((r) => r.map(qq).join(',')).join('\r\n');
    shareFiles([new File([csv], `Certificate register ${new Date().toISOString().slice(0, 10)}.csv`, { type: 'text/csv' })]);
  };
  top();
}

// ================= external relations: entities register =================
// The register lives in a Google Sheet in Drive ("TBZ PR – External Entities Register"). The app reads it through
// the feed, keeps a copy for offline use, and sends edits back. Edits made offline wait in a queue.
db.entities ||= { rows: [], synced: 0, error: '', queue: [] };
const ENT_STATUS = ['Not contacted', 'Contacted', 'In conversation', 'Relationship established', 'Active partner', 'Paused'];
const ENT_CLS = { 'Not contacted': 'bad', Contacted: 'warn', 'In conversation': 'warn', 'Relationship established': 'ok', 'Active partner': 'ok', Paused: '' };
const ENT_FIELDS = [['name', 'Entity', 'text'], ['nameAR', 'الاسم بالعربية', 'rtl'], ['category', 'Category', 'text'], ['why', 'Why reach out', 'text'], ['web', 'Website', 'url'],
  ['email', 'General email', 'email'], ['phone', 'General phone', 'tel'], ['focal', 'Focal person', 'text'], ['focalRole', 'Focal role', 'text'], ['focalEmail', 'Focal email', 'email'], ['focalPhone', 'Focal phone', 'tel'],
  ['next', 'Next step', 'text'], ['notes', 'Notes', 'area']];
const entById = (id) => db.entities.rows.find((e) => e.id === id);
const entActivities = (e) => db.engagements.filter((g) => g.entityId === e.id || (g.org && g.org.trim().toLowerCase() === (e.name || '').trim().toLowerCase()));
async function syncEntities(force = false) {
  if (!feedBase()) return false;
  if (!force && Date.now() - (db.entities.synced || 0) < 3600000) return false;
  try {
    await flushEntityQueue();
    const j = await feedGet({ action: 'entities' });
    if (!Array.isArray(j.rows)) throw new Error('No register found');
    const waiting = new Map(db.entities.queue.map((x) => [x.id, x]));
    db.entities.rows = j.rows.map((r) => waiting.get(r.id) || r);
    db.entities.url = j.url || db.entities.url; db.entities.synced = Date.now(); db.entities.error = '';
  } catch (e) { db.entities.error = whyFailed(e); }
  save();
  return true;
}
async function flushEntityQueue() {
  while (db.entities.queue.length) {
    const e = db.entities.queue[0];
    const j = await feedPost({ action: 'entity', e });
    if (j.id && j.id !== e.id) { const row = entById(e.id); if (row) row.id = j.id; db.engagements.forEach((g) => { if (g.entityId === e.id) g.entityId = j.id; }); }
    db.entities.queue.shift(); save();
  }
}
function saveEntity(e) {
  e.updated = new Date().toISOString();
  db.entities.queue = [...db.entities.queue.filter((x) => x.id !== e.id), { ...e }];
  save();
  flushEntityQueue().catch((err) => { db.entities.error = whyFailed(err); save(); });
}

function relationsView() {
  const rows = db.entities.rows, open = db.engagements.filter((g) => !['done', 'declined'].includes(g.status)).length;
  const est = rows.filter((e) => ['Relationship established', 'Active partner'].includes(e.status)).length;
  show('Relations & community', '#/', `
    <div class="tiles">
      <a class="tile" href="#/entities"><span class="ic">🏛</span><b>Entities register</b><span>${rows.length ? `${est} of ${rows.length} with a relationship` : 'Who to reach'}</span></a>
      <a class="tile" href="#/engage"><span class="ic">🤝</span><b>Opportunities</b><span>${open} open</span></a>
      <a class="tile" href="#/entities?c=Media"><span class="ic">📰</span><b>Media contacts</b><span>${rows.filter((e) => /^Media/.test(e.category)).length} outlets</span></a>
      <a class="tile" href="#/community"><span class="ic">🌟</span><b>Community</b><span>${db.talents.length} talents · ${db.occasions.filter((o) => o.status !== 'done').length} occasions open</span></a>
      <a class="tile" href="#/comms"><span class="ic">📣</span><b>Communicate</b><span>${commsItems().length} messages to send</span></a>
    </div>
    <div class="hint">The register is a Google Sheet in your Drive, so it can be shared with the team. The app keeps a copy for when there’s no connection.</div>`);
  syncEntities().then((did) => { if (did && location.hash === '#/relations') route(); });
}

function entitiesView() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let cat = qs.get('c') || '', st = '', q = '';
  const v = show('Entities register', '#/relations', `
    ${db.entities.error ? `<div class="verify offline"><div class="label">Using the copy on this phone</div><div class="hint" style="margin:4px 0 0">${esc(db.entities.error)}${db.entities.queue.length ? ` · ${db.entities.queue.length} change(s) waiting to be saved to Drive` : ''}</div><button class="btn" id="retry" style="margin-top:8px">Try again</button></div>` : ''}
    <div class="card" id="sum"></div>
    <input type="text" id="q" placeholder="Search entity, person or email">
    <div class="chips" id="cats" style="margin-top:8px"></div>
    <div class="chips" id="sts" style="margin-top:6px"></div>
    <div class="list" id="ents" style="margin-top:8px"></div>
    <button class="btn" id="add" style="width:100%;margin-top:10px">+ Add an entity</button>
    <div class="hint">${db.entities.synced ? `Checked ${fmtWhen(db.entities.synced)}.` : ''}${db.entities.url ? ` <a href="${esc(db.entities.url)}" target="_blank">Open the sheet</a>` : ''}</div>`);
  const render = () => {
    const rows = db.entities.rows;
    const n = (s) => rows.filter((e) => e.status === s).length;
    $('#sum', v).innerHTML = `<div class="label">Relationships</div><div class="cbar">${[['Relationship established', '--green'], ['Active partner', '--green'], ['In conversation', '--orange'], ['Contacted', '--orange'], ['Not contacted', '--sep']].map(([s, c]) => (n(s) ? `<span style="flex:${n(s)};background:var(${c})"></span>` : '')).join('')}</div>
      <div class="hint" style="margin:6px 0 0"><b>${n('Relationship established') + n('Active partner')}</b> established · <b>${n('In conversation') + n('Contacted')}</b> in progress · <b>${n('Not contacted')}</b> to reach · <b>${rows.filter((e) => e.focal).length}</b> with a focal person</div>`;
    const cats = [...new Set(rows.map((e) => (e.category || 'Other').replace(/ - .*/, '')))].sort();
    $('#cats', v).innerHTML = ['', ...cats].map((c) => `<button data-v="${esc(c)}" class="${c === cat ? 'on' : ''}">${esc(c || 'All')}</button>`).join('');
    $('#sts', v).innerHTML = ['', ...ENT_STATUS].map((s) => `<button data-v="${esc(s)}" class="${s === st ? 'on' : ''}">${esc(s || 'Any status')}</button>`).join('');
    $$('#cats button', v).forEach((b) => (b.onclick = () => { cat = b.dataset.v; render(); }));
    $$('#sts button', v).forEach((b) => (b.onclick = () => { st = b.dataset.v; render(); }));
    const s = q.trim().toLowerCase();
    const xs = rows.filter((e) => (!cat || (e.category || 'Other').startsWith(cat)) && (!st || e.status === st) && (!s || [e.name, e.nameAR, e.focal, e.email, e.focalEmail, e.category].join(' ').toLowerCase().includes(s)))
      .sort((a, b) => ENT_STATUS.indexOf(b.status) - ENT_STATUS.indexOf(a.status) || (a.name || '').localeCompare(b.name || ''));
    $('#ents', v).innerHTML = xs.map((e) => { const acts = entActivities(e).length; return `<a class="item" href="#/entity/${esc(e.id)}"><div class="main"><div class="t">${esc(e.name || e.nameAR)}</div>
      <div class="s"><span class="cons ${ENT_CLS[e.status] || ''}">${esc(e.status || 'Not contacted')}</span> ${esc([e.category, e.focal ? 'focal: ' + e.focal : '', acts ? acts + ' activit' + (acts > 1 ? 'ies' : 'y') : '', e.next].filter(Boolean).join(' · '))}</div></div><span class="chev">›</span></a>`; }).join('')
      || `<div class="hint">${rows.length ? 'Nothing matches.' : 'No register yet. Link the people feed (v4), then come back.'}</div>`;
  };
  $('#q', v).oninput = (e) => { q = e.target.value; render(); };
  $('#add', v).onclick = () => { const e = { id: uid('new'), name: '', status: 'Not contacted', category: cat ? cat : '' }; db.entities.rows.push(e); save(); go('#/entity/' + e.id); };
  if ($('#retry', v)) $('#retry', v).onclick = async () => { await syncEntities(true); route(); };
  render();
  syncEntities().then((did) => { if (did && location.hash.startsWith('#/entities')) render(); });
}

function entityView(id) {
  const e = entById(id); if (!e) return location.replace('#/entities');
  const acts = entActivities(e);
  const link = (kind, val) => (val ? `<a class="btn" href="${kind}${esc(kind === 'https://' ? val.replace(/^https?:\/\//, '') : val)}" ${kind === 'https://' ? 'target="_blank"' : ''}>${kind === 'mailto:' ? 'Email' : kind === 'tel:' ? 'Call' : 'Website'}</a>` : '');
  const v = show(e.name || 'New entity', '#/entities', `
    <div class="field"><div class="label">Relationship</div><select id="status">${ENT_STATUS.map((s) => `<option ${s === (e.status || 'Not contacted') ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <div class="hint" style="margin:6px 0 0">Last contact: ${esc(e.last || 'never')}</div>
      <button class="btn" id="contacted" style="width:100%;margin-top:6px">I contacted them today</button></div>
    <div class="row">${link('mailto:', e.focalEmail || e.email)}${link('tel:', e.focalPhone || e.phone)}${link('https://', e.web)}</div>
    <div class="field">${ENT_FIELDS.map(([k, label, t]) => t === 'area' ? `<div class="label">${label}</div><textarea rows="3" data-e="${k}">${esc(e[k] || '')}</textarea>`
      : `<div class="label">${label}</div><input type="${t === 'rtl' ? 'text' : t}" ${t === 'rtl' ? 'dir="rtl"' : ''} data-e="${k}" value="${esc(e[k] || '')}">`).join('')}</div>
    <h3>Activities (${acts.length})</h3>
    <div class="list">${acts.map((g) => `<a class="item" href="#/engage/${g.id}"><div class="main"><div class="t">${esc(g.title || 'Untitled')}</div><div class="s">${esc(statusName(g.status))}${g.due ? ' · ' + esc(g.due) : ''}</div></div><span class="chev">›</span></a>`).join('') || '<div class="hint">None logged yet.</div>'}</div>
    <button class="btn" id="log" style="width:100%">+ Log an activity or opportunity</button>
    <button class="btn primary big" id="save">Save to Drive</button>
    <div class="hint" id="saved">${db.entities.queue.some((x) => x.id === e.id) ? 'Changes waiting to be saved to Drive.' : ''}</div>`);
  let dirty = false;
  $$('[data-e]', v).forEach((i) => (i.oninput = () => { e[i.dataset.e] = i.value.trim(); dirty = true; save(); }));
  $('#status', v).onchange = (x) => { e.status = x.target.value; dirty = true; save(); };
  $('#contacted', v).onclick = () => { e.last = new Date().toISOString().slice(0, 10); if (e.status === 'Not contacted') e.status = 'Contacted'; saveEntity(e); route(); };
  $('#log', v).onclick = () => { const g = newEngagement({ org: e.name, entityId: e.id }); db.engagements.push(g); e.activities = String(acts.length + 1); saveEntity(e); go('#/engage/' + g.id); };
  $('#save', v).onclick = async () => {
    if (!e.name && !e.nameAR) return toast('Give it a name first');
    e.activities = String(acts.length); saveEntity(e); dirty = false;
    try { await flushEntityQueue(); $('#saved', v).textContent = 'Saved to Drive ✓'; } catch (err) { $('#saved', v).textContent = `Saved on this phone; Drive will be updated when online (${whyFailed(err)}).`; }
  };
  leave = () => { if (dirty) saveEntity(e); };
}

// ================= requests, follow-ups and hubs =================
// One register for everything that moves through other people: procurement, cash imprest, food services,
// event approvals, design reviews and plain follow-ups. Each request has stages; each stage is "with me" or with a role.
// When it sits with someone else, the nudge ladder suggests the next step: email, second email, WhatsApp, call, meet, escalate.
db.requests ||= [];
db.subs ||= [];
db.stock ||= [];
db.prefs.links ||= {};
db.prefs.roles ||= {};
db.prefs.nudgeGap ||= 2;

const ROLES = [
  ['owner', 'Request owner (staff who needs it)'], ['slt', 'SLT approver'], ['admin', 'School procurement coordinator'], ['director', 'Director (approval email or DocuSign)'],
  ['pue', 'PUE Procurement'], ['supplier', 'Supplier / service provider'], ['warehouse', 'QF Warehouse'], ['finance', 'Finance'], ['hospitality', 'QF Hospitality Services'], ['sace', 'PUE Student Affairs (SACE)'],
  ['facilities', 'Facilities'], ['it', 'IT'], ['designer', 'Designer'], ['edunation', 'PUE Edunation team'], ['leadership', 'Leadership (escalation)'], ['other', 'Someone else'],
];
const roleName = (k) => (ROLES.find((r) => r[0] === k) || [k, k])[1];
const LADDER = [
  ['email', 'Email reminder', '✉︎'], ['email2', 'Second email', '✉︎'], ['whatsapp', 'WhatsApp', '💬'],
  ['call', 'Call', '📞'], ['meet', 'Meet in person', '🚶'], ['escalate', 'Escalate to leadership', '⬆︎'],
];
// Stages: k, label, who ('me' or a role), hint.
const REQ_TYPES = {
  procurement: {
    label: 'Procurement (PUE, PRF)', icon: '🛒',
    stages: [
      ['need', 'Define the need', 'me', 'Purpose, specification, quantity, need-by date and an estimate. Draft the Scope of Work.'],
      ['slt', 'SLT approval', 'slt', 'Written approval from the relevant SLT member (justification, budget, priority).'],
      ['prf', 'PRF prepared with approval attached', 'admin', 'The coordinator prepares the PRF and SOW, attaches the SLT approval and sends it for signature.'],
      ['sign', 'Director approval (email or DocuSign)', 'director', 'For small amounts, a written approval email from the Director is enough: attach it to the PRF. Otherwise DocuSign.'],
      ['pue', 'Raised with PUE Procurement (MR no.)', 'pue', 'Record the MR number. Supplier contact goes through PUE Procurement from here on.'],
      ['quotes', 'Quotations and technical evaluation', 'me', 'Answer clarifications and send the technical evaluation within 5 working days of receiving bids.'],
      ['po', 'PO issued to the supplier', 'pue', 'Record the PO number. Any change from now on must go through PUE Procurement.'],
      ['deliver', 'Delivered / service done', 'supplier', ''],
      ['close', 'WCC or delivery note submitted', 'me', 'Service: close the WCC on the system. Goods: delivered to the QF Warehouse with a delivery note; invoice follows.'],
      ['stock', 'Received at school and stocked', 'warehouse', 'Count what arrived and add it to Stock.'],
    ],
    docs: ['PRF', 'Scope of Work (SOW)', 'Single-source justification', 'SLT approval', 'Director approval (email or DocuSign)', 'Quotation(s)', 'Technical evaluation', 'PO', 'Delivery note / WCC', 'Invoice'],
  },
  imprest: {
    label: 'Cash imprest (petty cash)', icon: '💵',
    stages: [
      ['form', 'Fill the cash imprest form', 'me', 'Amount, purpose and the items or services.'],
      ['sign', 'Signed and approved', 'director', ''],
      ['funds', 'Funds received', 'finance', ''],
      ['buy', 'Purchase made', 'me', 'Keep every receipt.'],
      ['settle', 'Receipts and settlement submitted', 'finance', ''],
    ],
    docs: ['Cash imprest form', 'Signed form', 'Receipts', 'Settlement summary'],
  },
  food: {
    label: 'Food & hospitality', icon: '🍽',
    // Workflow 5 (Workflow Book): food is not a PRF. It starts with an email to QF Hospitality.
    stages: [
      ['ask', 'Ask Hospitality for menu options and their latest form', 'me', 'Email foodservices@ and Hospitalityservices@ (forward from your work email). Queries: 44540839.'],
      ['menu', 'Menu and latest form received', 'hospitality', ''],
      ['details', 'Details from the event owner (1–2 days)', 'owner', 'Guests, time, place, service, setup, cuisine. Suggest; if no reply by the deadline, go with the suggestion.'],
      ['budget', 'Cost account and budget from Finance', 'finance', 'The cost account must have funds. A wrong account delays the order.'],
      ['sign', 'Form filled, signed and approved by the Director', 'director', 'ERP approver as on the approved TOFA.'],
      ['submit', 'Signed form sent to Hospitality', 'me', 'At least 5 working days before the event.'],
      ['confirm', 'Confirmed by Hospitality', 'hospitality', 'They reply by email until it is confirmed.'],
      ['close', 'Served, feedback and invoice', 'me', ''],
    ],
    docs: ['Hospitality menu / offer', 'Hospitality Services Event Request Form (QF-CO-GS-HS-01)', 'Director approval', 'Hospitality confirmation'],
    form: 'hospitality',
  },
  // PUE Student Affairs & Community Engagement (SACE): Workflows 7–9 in the Workflow Book (drafts).
  // Contact: studentenrichmenthub@qf.org.qa. PR's role is limited unless the Director names PR as lead.
  fundraising: {
    label: 'Fundraising (SACE approval)', icon: '🤲',
    stages: [
      ['charity', 'Charity confirmed on the RACA list', 'owner', 'Non-RACA or international cause: email SACE at least 6 months ahead.'],
      ['form', 'Fundraising Approval Form filled', 'owner', 'Purpose, goals, beneficiaries, success criteria, how the charity collects. No cash handled by the school.'],
      ['sign', 'Signed by the Principal and Director (+ financial information)', 'director', ''],
      ['apply', 'Online application submitted with 3 uploads', 'owner', 'Agenda, signed form, signed financial information. Uploads cannot be changed after submitting.'],
      ['sace', 'Approved by SACE (monthly review)', 'sace', 'Less than a month to go: email SACE for emergency approval.'],
      ['promo', 'Publicity: parents, posters, social posts', 'me', ''],
      ['close', 'Done: photos, thank-you and results', 'me', ''],
    ],
    docs: ['Fundraising Approval Form (signed)', 'Agenda', 'Activity financial information (signed by Director)', 'Online application confirmation', 'SACE approval'],
    form: 'fundraising',
  },
  enrichment: {
    label: 'Trip or enrichment activity (SACE)', icon: '🚌',
    stages: [
      ['form', 'Student Enrichment Activity Application form', 'owner', 'Deadlines: local trip 3 months, enrichment activity 2 months, conference 6 months, international trips by the last Thursday of May for next year. Emergency: 3 days.'],
      ['extra', 'International only: risk assessment and trip financial documentation', 'owner', 'Both approved by the Director. Skip for local trips and activities.'],
      ['sign', 'Signed: Principal (and Director for international trips, conferences, forums)', 'director', ''],
      ['apply', 'Uploaded to the SACE approval application', 'owner', ''],
      ['sace', 'Approved by SACE', 'sace', ''],
      ['ready', 'Logistics: gate, visitors, coverage', 'me', ''],
      ['close', 'Post-activity report', 'owner', ''],
    ],
    docs: ['Student Enrichment Activity Application form (signed)', 'Risk assessment (international)', 'Trip financial documentation (international)', 'SACE approval', 'Post-activity report'],
    form: 'enrichment',
  },
  partnership: {
    label: 'Partnership or sponsorship (PUE)', icon: '🤝',
    stages: [
      ['check', 'Checked the Active Partnerships sheet', 'me', 'No existing QF agreement with this organisation?'],
      ['fit', 'Partner fitness assessment', 'owner', 'Reputation, relevance, benefits, cost/risk/manpower, roles. Sponsorship: strategy alignment. HR partners: the 9 questions.'],
      ['dir', 'Approved by the Director', 'director', ''],
      ['pue', 'Approved by the PUE Partnership team', 'pue', ''],
      ['pack', 'Sponsorship request / agreement prepared', 'me', 'Gold under 3M (e.g. 500k), Silver half of Gold, Bronze under 200k. Over 3M: QF strategic sponsorship team.'],
      ['signed', 'Agreement signed', 'pue', ''],
      ['close', 'Partner visibility delivered and reported', 'me', ''],
    ],
    docs: ['Partner fitness assessment', 'Director approval', 'Request for sponsorship', 'Agreement'],
  },
  theatre: {
    label: 'PUE Theatre booking', icon: '🎭',
    stages: [
      ['cal', 'Checked the theatre calendar for the date', 'me', '596 seats (retractable for open layouts), sound, lights, video, lectern, green room and changing rooms. Priority: performing arts and whole-school events that need this space.'],
      ['form', 'Booking request form sent (PUE centres)', 'me', 'Form and calendar are linked on the SACE site › PUE theatre & booking.'],
      ['ok', 'Booking confirmed by the Theatre Manager', 'other', ''],
      ['tech', 'Technical needs and rehearsal agreed', 'me', 'Sound, lights, video, follow spots, seating layout, access.'],
      ['close', 'Event done: hand-back', 'me', ''],
    ],
    docs: ['Booking request', 'Theatre confirmation', 'Run sheet / technical rider'],
  },
  approval: {
    label: 'Event approval (PUE / NCC)', icon: '✅',
    stages: [
      ['draft', 'Prepare the event details', 'me', 'Name, date, place, audience, partners, media.'],
      ['submit', 'Submitted for approval', 'pue', ''],
      ['ok', 'Approved', 'me', 'File the approval in the event folder.'],
    ],
    docs: ['Event details', 'Approval'],
  },
  design: {
    label: 'Design, print or branding review', icon: '🎨',
    stages: [
      ['brief', 'Brief received', 'me', 'What, for whom, sizes, deadline, Arabic and English text.'],
      ['draft', 'Draft design', 'designer', ''],
      ['review', 'Review with the requester', 'owner', ''],
      ['brand', 'Brand check and approval', 'me', 'Logo, colours, fonts, both languages, values.'],
      ['final', 'Final files sent / printed', 'me', ''],
    ],
    docs: ['Brief', 'Draft', 'Approved final'],
  },
  general: {
    label: 'Follow-up (anything else)', icon: '↻',
    stages: [
      ['ask', 'Ask sent', 'me', ''],
      ['wait', 'Waiting for their reply', 'other', ''],
      ['done', 'Answered', 'me', ''],
    ],
    docs: [],
  },
};
const reqById = (id) => db.requests.find((r) => r.id === id);
const reqType = (r) => REQ_TYPES[r.type] || REQ_TYPES.general;
const reqStage = (r) => reqType(r).stages[Math.min(r.stage || 0, reqType(r).stages.length - 1)];
const reqWho = (r) => (r.closed ? 'done' : reqStage(r)[2]);
function newRequest(type = 'general', o = {}) {
  return { id: uid('q'), type, title: '', eventId: '', stage: 0, stageAt: Date.now(), people: {}, nudges: [], docs: {}, items: [], route: 'goods', tender: 'competitive',
    needBy: '', amount: '', vendor: '', vendorId: '', mr: '', po: '', folder: '', notes: '', log: [], created: Date.now(), closed: 0, ...o };
}
const reqLog = (r, text) => { r.log.push({ at: Date.now(), text }); };
// The person a request is waiting on: set on the request, else the default for the role (Settings → Who's who).
const reqPerson = (r, role = reqWho(r)) => ({ ...(db.prefs.roles[role] || {}), ...(r.people?.[role] || {}) });

// Working days (Qatar: Friday and Saturday off).
const isWorkday = (d) => ![5, 6].includes(d.getDay());
function addWorkdays(t, n) { const d = new Date(t); let k = 0; while (k < n) { d.setDate(d.getDate() + 1); if (isWorkday(d)) k++; } return d.getTime(); }
function workdaysBetween(a, b) { let n = 0; const d = new Date(a); d.setHours(0, 0, 0, 0); const e = new Date(b); e.setHours(0, 0, 0, 0); while (d < e) { d.setDate(d.getDate() + 1); if (isWorkday(d)) n++; } return n; }
const fmtDay = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
// Next nudge: which step, and when it is due.
function nextNudge(r) {
  if (reqWho(r) === 'me' || reqWho(r) === 'done') return null;
  const mine = r.nudges.filter((n) => n.stage === r.stage);
  const step = Math.min(mine.length, LADDER.length - 1);
  const from = mine.length ? mine[mine.length - 1].at : r.stageAt;
  const due = addWorkdays(from, db.prefs.nudgeGap || 2);
  return { step, due, overdue: Date.now() >= due, done: mine.length >= LADDER.length, count: mine.length };
}
// PUE procurement lead times (PUE-PROC-001), working days, excluding delivery.
function leadTime(r) {
  const a = +String(r.amount || itemsTotal(r)).replace(/[^\d.]/g, '') || 0;
  const days = a <= 50000 ? 25 : a <= 100000 ? 40 : a <= 250000 ? 50 : a <= 500000 ? 75 : null;
  const buffer = r.route === 'goods' ? 10 : 5;
  if (!r.needBy || days == null) return { days, buffer, amount: a };
  let d = new Date(r.needBy), k = 0; while (k < days + buffer) { d.setDate(d.getDate() - 1); if (isWorkday(d)) k++; }
  return { days, buffer, amount: a, latest: d.toISOString().slice(0, 10), late: today() > d.toISOString().slice(0, 10) };
}
const itemsTotal = (r) => (r.items || []).reduce((s, x) => s + (+x.qty || 0) * (+x.price || 0), 0);

function nudgeText(r, stepKey) {
  const st = reqStage(r), p = reqPerson(r), me = db.prefs.myName || '';
  const days = workdaysBetween(r.stageAt, Date.now());
  const need = r.needBy ? ` It is needed by ${r.needBy}.` : '';
  const ev = r.eventId ? getEvent(r.eventId) : null;
  const what = `"${r.title || reqType(r).label}"${ev ? ` for ${ev.titleEN || ev.titleAR}` : ''}`;
  const hi = `Dear ${p.name || roleName(reqWho(r))},`;
  const op = openPts(r, reqWho(r)), ask = op.length ? `\n\nWhat I need from you to move it forward:\n${ptsBlock(op)}` : '';
  if (stepKey === 'whatsapp') return `Hi ${p.name || ''}, a quick reminder about ${what}: it is at "${st[1]}" with you.${need}${op.length ? ' Still to confirm: ' + op.map((x, i) => `(${i + 1}) ${x.text}`).join(' ') : ''} Could you update me when you can? Thank you${me ? ' - ' + me : ''}`;
  if (stepKey === 'escalate') {
    const L = reqPerson(r, 'leadership');
    const tried = r.nudges.filter((n) => n.stage === r.stage).map((n) => `${(LADDER.find((l) => l[0] === n.step) || [, n.step])[1]} on ${fmtDay(n.at)}`).join('; ') || 'none logged';
    return { to: L.email || '', subject: `Support needed: ${r.title || reqType(r).label}`, body: `Dear ${L.name || ''},\n\n${what} has been waiting at "${st[1]}" with ${p.name || roleName(reqWho(r))} for ${days} working days (since ${fmtDay(r.stageAt)}).${need}${ask}\n\nFollow-ups so far: ${tried}.\n\nCould you help move it forward?\n\nThank you,\n${me}` };
  }
  const firm = stepKey === 'email2';
  return { to: p.email || '', subject: `${firm ? 'Second reminder' : 'Reminder'}: ${r.title || reqType(r).label}`,
    body: `${hi}\n\n${firm ? 'Following up on my earlier message about' : 'A gentle reminder about'} ${what}. It has been at the stage "${st[1]}" since ${fmtDay(r.stageAt)} (${days} working days).${need}${ask}\n\n${firm ? 'Could you let me know today where it stands, or what you need from me to move it forward?' : 'Could you let me know where it stands, or if you need anything from me?'}\n\nThank you,\n${me}` };
}
function doNudge(r, stepKey) {
  const p = reqPerson(r);
  if (stepKey === 'email' || stepKey === 'email2' || stepKey === 'escalate') {
    const m = nudgeText(r, stepKey);
    location.href = `mailto:${encodeURIComponent(m.to)}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
  } else if (stepKey === 'whatsapp') {
    const n = digits(p.phone); window.open(`https://wa.me/${n}?text=${encodeURIComponent(nudgeText(r, 'whatsapp'))}`, '_blank');
    if (!n) toast('No number saved: pick the chat in WhatsApp', 4000);
  } else if (stepKey === 'call') {
    if (p.phone) location.href = `tel:${p.phone.replace(/[^\d+]/g, '')}`; else toast('No number saved for them');
  }
  r.nudges.push({ at: Date.now(), step: stepKey, stage: r.stage });
  reqLog(r, `${(LADDER.find((l) => l[0] === stepKey) || [, stepKey])[1]} (${p.name || roleName(reqWho(r))})`);
  save();
}
function moveStage(r, by) {
  const n = reqType(r).stages.length;
  if (by > 0 && r.stage >= n - 1) { r.closed = Date.now(); reqLog(r, 'Closed'); }
  else { r.stage = Math.max(0, Math.min(n - 1, r.stage + by)); r.closed = 0; r.stageAt = Date.now(); reqLog(r, `${by > 0 ? 'Moved to' : 'Back to'}: ${reqStage(r)[1]}`); }
  save();
}

function reqRow(r) {
  const st = reqStage(r), who = reqWho(r), nn = nextNudge(r), ev = r.eventId ? getEvent(r.eventId) : null, p = reqPerson(r);
  const lt = r.type === 'procurement' && r.stage <= 1 ? leadTime(r) : null;
  const bits = [
    r.closed ? 'Closed ' + fmtDay(r.closed) : esc(st[1]),
    who === 'me' ? '<b>with me</b>' : who !== 'done' ? `with ${esc(p.name || roleName(who))} · ${workdaysBetween(r.stageAt, Date.now())}d` : '',
    ev && esc(ev.titleEN || ev.titleAR),
    openPts(r).length && `<span style="color:var(--orange,#c77700)">${openPts(r).length} to clarify</span>`,
    lt?.late ? '<span style="color:var(--red)">past the PUE lead time</span>' : lt?.latest ? 'submit by ' + esc(lt.latest) : '',
    nn && !nn.done ? (nn.overdue ? `<span style="color:var(--red)">nudge due: ${LADDER[nn.step][1]}</span>` : `next nudge ${fmtDay(nn.due)}`) : nn?.done ? '<span style="color:var(--red)">escalated</span>' : '',
  ].filter(Boolean).join(' · ');
  return `<a class="item" href="#/req/${r.id}"><span style="font-size:22px">${reqType(r).icon}</span><div class="main"><div class="t">${esc(r.title || reqType(r).label)}</div><div class="s">${bits}</div></div><span class="chev">›</span></a>`;
}

// ---------- My work: one place for what is with me and what is with others ----------
function trackView() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let tab = qs.get('t') || 'me';
  const v = show('My work', '#/', `
    ${regCardHtml()}
    <div class="seg" id="tab" style="margin-top:12px"><button data-v="me">With me</button><button data-v="them">Waiting on others</button><button data-v="done">Closed</button></div>
    <div id="body" style="margin-top:12px"></div>
    <h3>Start</h3>
    <div class="tiles small">${Object.entries(REQ_TYPES).map(([k, t]) => `<a class="tile" href="#/newreq?type=${k}"><span class="ic">${t.icon}</span><b>${esc(t.label)}</b></a>`).join('')}</div>
    <div class="list" style="margin-top:12px"><a class="item" href="#/tasks"><div class="main"><div class="t">All tasks</div><div class="s">${db.tasks.filter((t) => t.status !== 'done').length} open · Eisenhower, 1-3-5 or by date</div></div><span class="chev">›</span></a>
      <a class="item" href="#/log"><div class="main"><div class="t">Capture log</div><div class="s">Everything you noted, and what became of it</div></div><span class="chev">›</span></a>
      <a class="item" href="#/roles"><div class="main"><div class="t">Who's who</div><div class="s">Default people for each role, for reminders</div></div><span class="chev">›</span></a></div>`);
  const render = () => {
    $$('#tab button', v).forEach((b) => b.classList.toggle('on', b.dataset.v === tab));
    const open = db.requests.filter((r) => !r.closed);
    let html = '', pts = [];
    if (tab === 'me') {
      const mine = open.filter((r) => reqWho(r) === 'me');
      const tasks = db.tasks.filter((t) => t.status !== 'done' && (t.urgent || (t.due && t.due <= addDays(today(), 3)))).slice(0, 12);
      const newSubs = db.subs.filter((s) => s.status === 'new').length;
      const newEng = db.engagements.filter((g) => g.status === 'new').length;
      html = `${newSubs ? `<a class="verify" style="display:block;text-decoration:none" href="#/inbox"><div class="label">${newSubs} new stor${newSubs > 1 ? 'ies' : 'y'} to review</div></a>` : ''}
        ${newEng ? `<a class="verify" style="display:block;text-decoration:none" href="#/engage"><div class="label">${newEng} opportunit${newEng > 1 ? 'ies' : 'y'} not routed yet</div></a>` : ''}
        ${(() => { const n = open.reduce((a, r) => a + openPts(r).length, 0); return n ? `<a class="verify" style="display:block;text-decoration:none" href="#/track?t=them"><div class="label">${n} point${n > 1 ? 's' : ''} to clarify with others</div></a>` : ''; })()}
        <h3>Requests at my step (${mine.length})</h3><div class="list">${mine.map(reqRow).join('') || '<div class="hint">Nothing waiting on you.</div>'}</div>
        <h3>Tasks due soon (${tasks.length})</h3><div class="list">${tasks.map((t) => `<a class="item" href="#/task/${t.id}"><div class="main"><div class="t">${esc(t.title)}</div><div class="s">${esc([t.due, t.urgent && 'urgent'].filter(Boolean).join(' · '))}</div></div><span class="chev">›</span></a>`).join('') || '<div class="hint">None.</div>'}</div>`;
    } else if (tab === 'them') {
      pts = ptsByPerson();
      const theirs = open.filter((r) => reqWho(r) !== 'me').sort((a, b) => (nextNudge(a)?.due || 0) - (nextNudge(b)?.due || 0));
      const due = theirs.filter((r) => nextNudge(r)?.overdue).length;
      const eng = db.engagements.filter((g) => ['routed', 'focal'].includes(g.status));
      const byWho = {}; theirs.forEach((r) => { const k = reqPerson(r).name || roleName(reqWho(r)); byWho[k] = (byWho[k] || 0) + 1; });
      html = `<div class="card"><div class="label">${theirs.length} waiting · ${due} nudge${due === 1 ? '' : 's'} due today</div>
          <div class="hint" style="margin:4px 0 0">${Object.entries(byWho).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)}: <b>${n}</b>`).join(' · ') || 'Nothing waiting.'}</div></div>
        ${pts.length ? `<h3>To clarify, by person</h3><div class="list">${pts.map((e, i) => `<div class="item"><div class="main"><div class="t">${esc(e.person.name || roleName(e.role))}</div><div class="s">${e.n} point${e.n > 1 ? 's' : ''} · ${e.reqs.length} request${e.reqs.length > 1 ? 's' : ''}</div></div><button class="btn" data-pe="${i}" style="flex:none;width:auto;padding:4px 10px;font-size:15px">✉︎ Ask</button></div>`).join('')}</div><h3>Waiting</h3>` : ''}
        <div class="list">${theirs.map(reqRow).join('')}</div>
        ${eng.length ? `<h3>Opportunities with leadership or a focal person</h3><div class="list">${eng.map((g) => `<a class="item" href="#/engage/${g.id}"><div class="main"><div class="t">${esc(g.title || 'Untitled')}</div><div class="s">${esc(statusName(g.status))}${g.org ? ' · ' + esc(g.org) : ''}</div></div><span class="chev">›</span></a>`).join('')}</div>` : ''}`;
    } else {
      const done = db.requests.filter((r) => r.closed).sort((a, b) => b.closed - a.closed).slice(0, 80);
      html = `<div class="list">${done.map(reqRow).join('') || '<div class="hint">Nothing closed yet.</div>'}</div>`;
    }
    $('#body', v).innerHTML = html;
    $$('[data-pe]', v).forEach((b) => (b.onclick = () => {
      const e = pts[+b.dataset.pe], m = ptsMail(e.role, e.reqs, e.person);
      e.reqs.forEach((r) => reqLog(r, `Asked ${e.person.name || roleName(e.role)} to confirm ${openPts(r, e.role).length} point(s)`)); save();
      location.href = `mailto:${encodeURIComponent(m.to)}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
    }));
  };
  $$('#tab button', v).forEach((b) => (b.onclick = () => { tab = b.dataset.v; history.replaceState(null, '', '#/track?t=' + tab); render(); }));
  render();
  wireRegCard(v);
}
const addDays = (iso, n) => { const d = new Date(iso); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

function newReqView() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const r = newRequest(REQ_TYPES[qs.get('type')] ? qs.get('type') : 'general', { eventId: qs.get('event') || '' });
  reqLog(r, 'Started'); db.requests.push(r); save();
  location.replace('#/req/' + r.id);
}

// Form fields: what a document needs, what is known, and who to ask for the rest. One list per form
// (from the Document fields register in Drive). Standard answers (your name, department, approver…) are
// remembered on this phone after the first time. Documents without fillable boxes: add the boxes as fields.
// kind: std = remembered, auto = filled by the app, ask = ask every time, per = per request.
const FORMS = {
  hospitality: { name: 'Hospitality Event Food Services Request Form (QF-CO-GS-HS-01)', fields: [
    ['event', 'Event name', 'per', 'owner', 1], ['contact', 'Contact person (requester)', 'std', 'me', 1], ['today', "Today's date", 'auto', 'me', 1],
    ['dept', 'Department name', 'std', 'me', 1], ['email', 'E-mail', 'std', 'me', 1], ['mobile', 'Mobile', 'std', 'me', 1], ['office', 'Office', 'std', 'me', 0],
    ['account', 'Cost account (for invoicing)', 'ask', 'finance', 1], ['approver', 'Name of ERP approver', 'std', 'director', 1], ['approverEmail', 'E-mail of approver', 'std', 'director', 1],
    ['date', 'Date of event', 'per', 'owner', 1], ['guests', 'Number of guests', 'per', 'owner', 1], ['start', 'Time – commencing at', 'per', 'owner', 1], ['end', 'Time – concluding at', 'per', 'owner', 1],
    ['location', 'Event location', 'per', 'owner', 1], ['budget', 'Budget per person (if any)', 'ask', 'finance', 0],
    ['services', 'Services required', 'per', 'owner', 1, ['Breakfast', 'Coffee break', 'Lunch', 'Tea break', 'Hi tea / snacks', 'Dinner']],
    ['style', 'Type of service', 'per', 'owner', 1, ['Buffet', 'Buffet sit-down', 'Formal sit-down', 'Circulation']],
    ['setup', 'Setup (tables, chairs, cocktail tables)', 'per', 'owner', 1], ['others', 'Others (special requests)', 'per', 'owner', 0],
    ['flowers', 'Flowers (No / Yes + colour and quantity)', 'per', 'owner', 0, ['No']],
    ['cuisine', 'Cuisine preference', 'per', 'owner', 1, ['International', 'Arabic', 'Indian', 'Western', 'Asian']],
  ] },
  fundraising: { name: 'SACE Fundraising Approval Form + online application', fields: [
    ['event', 'Fundraising event name', 'per', 'owner', 1], ['center', 'Center name (school)', 'std', 'me', 1], ['lead', 'Staff lead (name, ERP title)', 'per', 'owner', 1],
    ['leadContact', 'Staff lead mobile and email', 'per', 'owner', 1], ['principalEmail', 'Principal email', 'std', 'me', 1], ['directorEmail', 'Director email', 'std', 'me', 1],
    ['grades', 'Activity open to grades', 'per', 'owner', 1, ['EEC', 'Primary', 'Secondary']],
    ['nature', 'Nature of activity', 'per', 'owner', 1, ['Auction', 'Bake sale', 'Crowd funding (online)', 'Direct appeal for donations', 'Merchandise sales', 'Raffle', 'School event (non-uniform day, sports…)']],
    ['dates', 'Start and end dates, time', 'per', 'owner', 1], ['days', 'Number of days', 'per', 'owner', 1],
    ['purpose', 'Description (purpose) and goals', 'per', 'owner', 1], ['beneficiaries', 'Target beneficiaries (number, gender, age groups)', 'per', 'owner', 1],
    ['success', 'Success criteria and expected outcomes', 'per', 'owner', 1],
    ['donations', 'Types of donations', 'per', 'owner', 1, ['Online payments – direct to charity', 'Clothing', 'Educational materials', 'Electronics', 'Food – purchased', 'Medical supplies', 'Personal hygiene supplies', 'In kind']],
    ['charity', 'Charity (RACA approved) receiving the donations', 'per', 'owner', 1],
    ['collection', 'How the charity collects: boxes / card machines, how many, who manages, how funds reach beneficiaries', 'per', 'owner', 1],
    ['assist', 'Help needed from the school administration', 'per', 'owner', 0], ['halal', 'All food and drink halal (confirm)', 'per', 'owner', 1, ['Yes']],
  ] },
  enrichment: { name: 'SACE Student Enrichment Activity Application form', fields: [
    ['activity', 'Name of activity', 'per', 'owner', 1], ['type', 'Type of activity', 'per', 'owner', 1, ['Local field trip', 'International field trip', 'ASA with guest lead', 'Conference / forum']],
    ['desc', 'Description and cost of activity', 'per', 'owner', 1], ['start', 'Start date', 'per', 'owner', 1], ['end', 'End date', 'per', 'owner', 1],
    ['lead', 'Lead staff: name, title, department', 'per', 'owner', 1], ['leadContact', 'Lead staff email and mobile', 'per', 'owner', 1],
    ['before', 'Run before? Previous lead and MM/YYYY (or “First time”)', 'per', 'owner', 1],
  ] },
};
db.prefs.formStd ||= {};
function formFields(r) {
  const F = FORMS[reqType(r).form]; if (!F) return [];
  return F.fields.map((f) => ({ k: f[0], label: f[1], kind: f[2], who: f[3], req: !!f[4], opts: f[5] || [] }))
    .concat((r.formExtra || []).map((x) => ({ ...x, kind: 'per', req: true, opts: [], extra: true })));
}
function formVals(r) {
  const o = (r.form ||= {}), ev = r.eventId ? getEvent(r.eventId) : null;
  for (const f of formFields(r)) {
    if (o[f.k]) continue;
    if (f.kind === 'std' && db.prefs.formStd[f.k]) o[f.k] = db.prefs.formStd[f.k];
    if (f.k === 'contact' && !o.contact) o.contact = db.prefs.myName || '';
    if (f.k === 'today') o.today = new Date().toLocaleDateString('en-GB');
    if (f.k === 'event' && (r.title || ev)) o.event = r.title || ev.titleEN || '';
    if (f.k === 'date' && (r.needBy || ev?.date)) o.date = longDate(r.needBy || ev.date);
    if (f.k === 'location' && ev?.place) o.location = ev.place;
  }
  return o;
}
const formMissing = (r) => { const o = formVals(r); return formFields(r).filter((f) => f.req && !String(o[f.k] || '').trim()); };
function formHtml(r) {
  const F = FORMS[reqType(r).form]; if (!F) return '';
  const o = formVals(r), fs = formFields(r), miss = formMissing(r), filled = fs.filter((f) => String(o[f.k] || '').trim()).length;
  return `<h3>Form: what it needs (${filled} of ${fs.length} filled)</h3>
    <div class="card" id="formCard"><div class="hint" style="margin-top:0">${esc(F.name)}. Your standard answers are remembered for next time. ${miss.length ? `<b style="color:var(--red)">${miss.length} required still missing.</b>` : '<b>Everything required is filled.</b>'}</div>
    ${fs.map((f) => `<div class="label" style="margin-top:8px">${esc(f.label)}${f.req ? '' : ' <span style="color:var(--text2)">(optional)</span>'} <span style="color:var(--text2);font-weight:400">· ${f.who === 'me' ? 'me' : esc(roleName(f.who))}</span>${f.extra ? ` <a href="#" data-fx="${esc(f.k)}">remove</a>` : ''}</div>
      <input type="text" data-fk="${esc(f.k)}" value="${esc(o[f.k] || '')}" ${f.opts.length ? `list="fo_${esc(f.k)}"` : ''} placeholder="${f.req ? 'Missing' : ''}" style="${f.req && !o[f.k] ? 'border-color:var(--red)' : ''}">${f.opts.length ? `<datalist id="fo_${esc(f.k)}">${f.opts.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}`).join('')}
    <div class="row" style="margin-top:10px"><button class="btn primary" id="formAsk">Ask for the missing (${miss.filter((f) => f.who !== 'me' && f.kind !== 'std').length})</button><button class="btn" id="formCopy">Copy the answers</button></div>
    <details class="more" style="margin-top:8px"><summary>Fill from emails with ${aiName()} (copy &amp; paste)</summary><div class="in">
      <div class="hint" style="margin-top:0">Uses what you kept under “Information for this request”. Only empty boxes are filled; check them here.</div>
      <button class="btn" id="formAI" style="width:100%">Copy prompt &amp; open ${aiName()}</button>
      <textarea id="formAns" rows="3" placeholder="Paste the answer here" style="margin-top:6px"></textarea><button class="btn" id="formApply" style="width:100%;margin-top:6px">Fill the empty boxes</button></div></details>
    <details class="more"><summary>+ Add a box (forms without fillable fields)</summary><div class="in">
      <div class="hint" style="margin-top:0">If the document has a box or blank that is not listed, add it here. Not sure what a box needs? Add it and ask.</div>
      <div class="pair"><input type="text" id="fxLabel" placeholder="e.g. Purpose of the event"><select id="fxWho">${[['me', 'Me']].concat(ROLES).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></div>
      <button class="btn" id="fxAdd" style="width:100%;margin-top:6px">Add the box</button></div></details></div>`;
}
function wireForm(v, r) {
  if (!$('#formCard', v)) return;
  const o = formVals(r), fs = formFields(r);
  $$('[data-fk]', v).forEach((i) => (i.onchange = () => {
    const f = fs.find((x) => x.k === i.dataset.fk); o[f.k] = i.value.trim();
    if (f.kind === 'std' && o[f.k]) db.prefs.formStd[f.k] = o[f.k];
    // An answered box closes its point to clarify.
    const p = ptsOf(r).find((x) => x.formKey === f.k && x.status !== 'resolved'); if (p && o[f.k]) { p.status = 'resolved'; p.answer = o[f.k]; p.doneAt = Date.now(); }
    save(); i.style.borderColor = f.req && !o[f.k] ? 'var(--red)' : '';
  }));
  $('#formAsk', v).onclick = () => {
    const all = ptsOf(r); let n = 0;
    for (const f of formMissing(r)) {
      if (f.who === 'me' || f.kind === 'std' || all.some((p) => p.formKey === f.k && p.status !== 'resolved')) continue;
      all.push({ id: uid('p'), section: 'Form', text: f.label, who: f.who, formKey: f.k, status: 'open', answer: '', at: Date.now() }); n++;
    }
    const mine = formMissing(r).filter((f) => f.who === 'me' || f.kind === 'std');
    if (n) reqLog(r, `Form: ${n} missing item(s) added to “To clarify”`); save(); route();
    toast(n ? `${n} added to “To clarify”: tap ✉︎ Ask there` : mine.length ? 'The rest is yours to fill' : 'Already asked', 3500);
  };
  $('#formCopy', v).onclick = async () => { const t = fs.map((f) => `${f.label}: ${o[f.k] || (f.req ? '—MISSING—' : '')}`).join('\n'); toast((await copyText(t)) ? 'Copied: paste into the form or an email' : 'Could not copy'); };
  $('#formAI', v).onclick = () => {
    const ctx = (r.context || []).map((c, i) => `--- Source ${i + 1}: ${c.title}\n${c.text}`).join('\n\n').slice(0, 12000);
    const empty = fs.filter((f) => !o[f.k]);
    const t = `You help a school PR officer fill the "${FORMS[reqType(r).form].name}" for: ${r.title || 'a request'}.\nFrom the sources below, find values for these empty fields. Use only what the sources say; leave a field out if unknown. Reply with JSON only, with the keys as given.\n\nFields:\n${empty.map((f) => `"${f.k}": ${f.label}${f.opts.length ? ' (one or more of: ' + f.opts.join(', ') + ')' : ''}`).join('\n')}\n\nSources:\n${ctx || '(none kept yet: paste the email below this line)'}`;
    openAI(t);
  };
  $('#formApply', v).onclick = () => {
    let j; try { j = JSON.parse(($('#formAns', v).value.match(/\{[\s\S]*\}/) || [''])[0]); } catch { return toast('No JSON found in the answer'); }
    let n = 0; for (const f of fs) if (!o[f.k] && j[f.k] != null && String(j[f.k]).trim()) { o[f.k] = Array.isArray(j[f.k]) ? j[f.k].join(', ') : String(j[f.k]).trim(); n++; const p = ptsOf(r).find((x) => x.formKey === f.k && x.status !== 'resolved'); if (p) { p.status = 'resolved'; p.answer = o[f.k]; p.doneAt = Date.now(); } }
    reqLog(r, `Form: ${n} box(es) filled from ${aiName()}`); save(); route(); toast(`${n} filled. Check them.`);
  };
  $$('[data-fx]', v).forEach((a) => (a.onclick = (e) => { e.preventDefault(); r.formExtra = (r.formExtra || []).filter((x) => x.k !== a.dataset.fx); delete o[a.dataset.fx]; save(); route(); }));
  $('#fxAdd', v).onclick = () => { const label = $('#fxLabel', v).value.trim(); if (!label) return toast('Name the box first'); (r.formExtra ||= []).push({ k: uid('fx'), label, who: $('#fxWho', v).value }); save(); route(); };
}

function reqView(id) {
  const r = reqById(id); if (!r) return location.replace('#/track');
  const T = reqType(r), who = reqWho(r), nn = nextNudge(r), p = reqPerson(r);
  const evs = realEvents();
  const isProc = r.type === 'procurement';
  const lt = isProc ? leadTime(r) : null;
  const v = show(T.label, '#/track', `
    <div class="field"><div class="label">What is it?</div><input type="text" data-k="title" placeholder="e.g. National Day printables, Kafu stickers">
      <div class="label" style="margin-top:8px">For an event (optional)</div><select data-k="eventId"><option value="">Not for an event</option>${evs.map((e) => `<option value="${e.id}">${esc(e.titleEN || e.titleAR || 'Untitled')}${e.date ? ' · ' + esc(e.date) : ''}</option>`).join('')}<option value="__new">➕ New event (not in the app yet)…</option></select>
      <div class="label" style="margin-top:8px">School</div><select data-k="school"><option value="">Both / whole school</option><option>Primary</option><option>Middle</option></select>
      <div class="label" style="margin-top:8px">Needed by</div><input type="date" data-k="needBy">
      <div class="label" style="margin-top:8px">Folder or file in Drive (link)</div><input type="url" data-k="folder" placeholder="https://drive.google.com/…">
      </div>
    ${regFilesHtml(r)}
    ${formHtml(r)}
    ${ptsHtml(r)}
    ${ctxHtml(r)}

    <h3>Where it is</h3>
    <div class="list" id="stages">${T.stages.map((s, i) => `<div class="item" style="${i === r.stage && !r.closed ? 'box-shadow:inset 3px 0 0 var(--tint)' : ''}"><span style="width:22px;text-align:center">${r.closed || i < r.stage ? '✓' : i === r.stage ? '●' : '○'}</span>
      <div class="main"><div class="t" style="${i > r.stage && !r.closed ? 'color:var(--text2)' : ''}">${esc(s[1])}</div><div class="s">${s[2] === 'me' ? 'Me' : esc(reqPerson(r, s[2]).name || roleName(s[2]))}${i === r.stage && !r.closed && s[3] ? ' · ' + esc(s[3]) : ''}</div></div></div>`).join('')}</div>
    <div class="row"><button class="btn" id="back">‹ Back a step</button><button class="btn primary" id="next">${r.closed ? 'Reopen' : r.stage >= T.stages.length - 1 ? 'Close it ✓' : 'Done: next step ›'}</button></div>

    ${who !== 'me' && who !== 'done' ? `<div class="card" id="waitCard">
      <div class="label">Waiting on ${esc(roleName(who))} since ${fmtDay(r.stageAt)} (${workdaysBetween(r.stageAt, Date.now())} working days)</div>
      <div class="pair" style="margin-top:6px"><input type="text" id="pName" placeholder="Name" value="${esc(p.name || '')}"><input type="tel" id="pPhone" placeholder="Mobile" value="${esc(p.phone || '')}"><input type="email" id="pEmail" placeholder="Email" value="${esc(p.email || '')}"></div>
      <div class="row" style="margin-top:6px"><button class="btn" id="pPick">Pick from staff</button><label class="check" style="margin:0"><input type="checkbox" id="pDefault"> Use for every ${esc(roleName(who))} step</label></div>
      ${nn ? `<div class="hint" style="margin:10px 0 4px">${nn.done ? '<b style="color:var(--red)">All steps tried. Escalated.</b>' : `Next: <b>${LADDER[nn.step][1]}</b> ${nn.overdue ? '<b style="color:var(--red)">now</b>' : 'on ' + fmtDay(nn.due)}`}</div>
      <button class="btn primary big" id="nudge" ${nn.done ? 'hidden' : ''}>${nn.done ? '' : LADDER[nn.step][2] + ' ' + LADDER[nn.step][1]}</button>` : ''}
      <div class="chips" style="margin-top:8px">${LADDER.map(([k, n, ic]) => `<button data-n="${k}">${ic} ${n}</button>`).join('')}</div>
      <div class="hint" style="margin:6px 0 0">Ladder: a step every ${db.prefs.nudgeGap} working days. Each one is logged.</div></div>` : ''}

    ${isProc ? `<h3>Procurement</h3>
      <div class="card">
        <div class="seg" id="route"><button data-v="goods">Goods</button><button data-v="service">Service</button></div>
        <div class="seg" id="tender" style="margin-top:8px"><button data-v="competitive">Limited / open (quotes)</button><button data-v="single">Single source</button></div>
        ${lt?.days ? `<div class="${lt.late ? 'verify offline' : 'verify'}" style="margin-top:10px"><div class="label">PUE lead time: ${lt.days} working days + ${lt.buffer} for delivery</div><div class="hint" style="margin:4px 0 0">${r.needBy ? `To have it by ${esc(r.needBy)}, the signed PRF should reach PUE Procurement by <b>${esc(lt.latest)}</b>.${lt.late ? ' That date has passed: talk to the coordinator before raising it.' : ''}` : 'Add the needed-by date to see the latest submission date.'}</div></div>` : ''}
        <div class="pair" style="margin-top:8px"><input type="text" data-k="mr" placeholder="MR number"><input type="text" data-k="po" placeholder="PO number"></div>
        <input type="text" data-k="vendor" placeholder="Supplier (if known)" style="margin-top:6px" list="suppliers"><a href="#" id="newSup" style="font-size:15px">+ New supplier in the register</a><datalist id="suppliers">${(db.entities?.rows || []).filter((e) => /supplier|vendor|print|service/i.test(e.category || '')).map((e) => `<option value="${esc(e.name)}">`).join('')}</datalist>
        <div class="label" style="margin-top:10px">Items (as on the PRF)</div>
        <div id="items"></div><button class="btn" id="addItem" style="width:100%">+ Item</button>
        <div class="hint" id="total" style="margin:6px 0 0"></div>
      </div>${sowHtml(r)}` : ''}

    ${T.docs.length ? `<h3>Documents</h3><div class="list" id="docs">${T.docs.map((d) => { const x = r.docs[d] || {}; return `<div class="item"><label class="check" style="margin:0;flex:1"><input type="checkbox" data-d="${esc(d)}" ${x.done ? 'checked' : ''}> ${esc(d)}</label>${x.url ? `<a href="${esc(x.url)}" target="_blank">Open</a>` : ''}<button class="btn" data-du="${esc(d)}" style="padding:4px 10px">Link</button></div>`; }).join('')}</div>` : ''}

    <div class="field"><div class="label">Notes</div><textarea rows="3" data-k="notes" placeholder="Decisions, changes, phone calls…"></textarea></div>
    <h3>Log</h3><div class="hint">${[...r.log].reverse().slice(0, 20).map((l) => `${fmtDay(l.at)} · ${esc(l.text)}`).join('<br>') || 'Nothing yet.'}</div>
    <button class="btn danger" id="del" style="width:100%;margin-top:18px">Delete</button>`);
  bind(v, r, (k) => {
    if (k === 'eventId' && r.eventId === '__new') {
      const ev = newEvent({ school: r.school || '', createdBy: db.prefs.myName || '', titleEN: r.title || '' }); db.events.push(ev); r.eventId = ev.id; save();
      return detour(`#/event/${ev.id}/details`, { kind: 'event', reqId: r.id, evId: ev.id, back: '#/req/' + r.id, label: `${T.label}: ${r.title || 'request'}` });
    }
    if (k === 'eventId') { const ev = getEvent(r.eventId); if (ev?.school && !r.school) r.school = ev.school; save(); }
    if (['needBy', 'eventId'].includes(k)) route();
  });
  wireCtx(v, r); wirePts(v, r); wireForm(v, r);
  if ($('#newSup', v)) $('#newSup', v).onclick = (e) => { e.preventDefault(); const en = { id: uid('new'), name: r.vendor || '', status: 'Not contacted', category: 'Supplier' }; (db.entities.rows ||= []).push(en); save(); detour('#/entity/' + en.id, { kind: 'supplier', reqId: r.id, entId: en.id, back: '#/req/' + r.id, label: `${T.label}: ${r.title || 'request'}` }); };
  $('#next', v).onclick = () => { if (r.closed) { r.closed = 0; reqLog(r, 'Reopened'); save(); } else { const wasStock = reqStage(r)[0] === 'stock'; moveStage(r, 1); if (wasStock && r.items.length && confirm('Add these items to Stock?')) addToStock(r); } route(); };
  $('#back', v).onclick = () => { moveStage(r, -1); route(); };
  if ($('#waitCard', v)) {
    const saveP = () => { const o = { name: $('#pName', v).value.trim(), phone: $('#pPhone', v).value.trim(), email: $('#pEmail', v).value.trim() }; r.people[who] = o; if ($('#pDefault', v).checked) db.prefs.roles[who] = o; save(); };
    ['#pName', '#pPhone', '#pEmail'].forEach((s) => ($(s, v).onchange = saveP)); $('#pDefault', v).onchange = saveP;
    $('#pPick', v).onclick = (e) => { const box = document.createElement('div'); e.target.closest('.card').appendChild(box); personPicker(box, (x) => { $('#pName', v).value = x.nameEN || x.nameAR; $('#pPhone', v).value = x.phone || ''; $('#pEmail', v).value = x.email || ''; saveP(); box.remove(); }, { kind: 'staff' }); };
    if ($('#nudge', v)) $('#nudge', v).onclick = () => { saveP(); doNudge(r, LADDER[nn.step][0]); setTimeout(route, 400); };
    $$('[data-n]', v).forEach((b) => (b.onclick = () => { saveP(); doNudge(r, b.dataset.n); setTimeout(route, 400); }));
  }
  if (isProc) {
    const seg = (sel, key) => $$(sel + ' button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === r[key]); b.onclick = () => { r[key] = b.dataset.v; save(); route(); }; });
    seg('#route', 'route'); seg('#tender', 'tender'); wireSow(v, r);
    const items = () => {
      $('#items', v).innerHTML = r.items.map((x, i) => `<div class="pair" data-i="${i}" style="margin-bottom:6px"><input type="text" data-x="desc" placeholder="Description / specification" value="${esc(x.desc)}"><input type="number" data-x="qty" placeholder="Qty" value="${esc(x.qty)}"><input type="text" data-x="uom" placeholder="Unit (pcs, set…)" value="${esc(x.uom)}"><input type="number" data-x="price" placeholder="Unit price QAR" value="${esc(x.price)}"><input type="text" data-x="remarks" placeholder="Remarks / justification (PRF column J)" value="${esc(x.remarks || '')}" style="grid-column:1/-1"></div>`).join('');
      $$('#items [data-x]', v).forEach((inp) => (inp.oninput = () => { r.items[+inp.closest('[data-i]').dataset.i][inp.dataset.x] = inp.value; save(); total(); }));
      total();
    };
    const total = () => { const t = itemsTotal(r); $('#total', v).textContent = t ? `Estimated total: QAR ${t.toLocaleString()}` : ''; if (t) r.amount = String(t); };
    $('#addItem', v).onclick = () => { r.items.push({ desc: '', qty: '', uom: '', price: '' }); save(); items(); };
    $('#prfCopy', v).onclick = async () => {
      const lines = r.items.filter((x) => x.desc).map((x) => [x.desc.replace(/\s+/g, ' '), x.qty, x.uom, 'QAR', x.price].join('\t')).join('\n');
      toast((await copyText(lines)) ? 'Item lines copied: in the PRF, tap cell C15 (first item description) and paste' : 'Could not copy', 5000);
    };
    items();
  }
  $$('[data-d]', v).forEach((c) => (c.onchange = () => { (r.docs[c.dataset.d] ||= {}).done = c.checked; if (c.checked) reqLog(r, c.dataset.d + ' ✓'); save(); }));
  $$('[data-du]', v).forEach((b) => (b.onclick = () => { const d = b.dataset.du; const u = prompt('Link to ' + d + ' (Drive, DocuSign, email…)', r.docs[d]?.url || ''); if (u == null) return; (r.docs[d] ||= {}).url = u.trim(); save(); route(); }));
  $('#del', v).onclick = () => { if (confirm('Delete this request?')) { db.requests = db.requests.filter((x) => x !== r); save(); go('#/track'); } };
}

function rolesView() {
  const v = show("Who's who", '#/track', `
    <div class="hint">Default person for each role, used in reminders and escalation. Kept on this phone only. A request can override it.</div>
    <div class="field"><div class="label">My name (signs reminders)</div><input type="text" data-k="myName">
      <div class="label" style="margin-top:8px">Nudge every … working days</div><input type="number" min="1" max="10" data-k="nudgeGap"></div>
    <div id="rl"></div>`);
  bind(v, db.prefs, (k) => { if (k === 'nudgeGap') db.prefs.nudgeGap = Math.max(1, +db.prefs.nudgeGap || 2); });
  $('#rl', v).innerHTML = ROLES.filter(([k]) => k !== 'other').map(([k, n]) => { const p = db.prefs.roles[k] || {}; return `<div class="card" data-r="${k}"><div class="label">${esc(n)}</div>
    <div class="pair"><input type="text" data-f="name" placeholder="Name" value="${esc(p.name || '')}"><input type="tel" data-f="phone" placeholder="Mobile" value="${esc(p.phone || '')}"><input type="email" data-f="email" placeholder="Email" value="${esc(p.email || '')}"></div></div>`; }).join('');
  $$('#rl [data-f]', v).forEach((i) => (i.oninput = () => { const k = i.closest('[data-r]').dataset.r; (db.prefs.roles[k] ||= {})[i.dataset.f] = i.value.trim(); save(); }));
}

// ---------- stock (warehouse items received at school) ----------
function addToStock(r) {
  for (const x of r.items.filter((i) => i.desc)) db.stock.push({ id: uid('s'), name: x.desc, unit: x.uom || 'pcs', location: '', reqId: r.id, moves: [{ at: Date.now(), qty: +x.qty || 0, note: 'Received: ' + (r.title || 'procurement') }] });
  save(); toast('Added to Stock');
}
const onHand = (s) => s.moves.reduce((n, m) => n + (+m.qty || 0), 0);
const STOCK_CATS = { gift: 'Corporate gifts', store: 'PR store', giveaway: 'Giveaways & branded items', other: 'Other stock' };
function stockView(cat) {
  let q = '';
  cat = STOCK_CATS[cat] ? cat : '';
  const xs = () => db.stock.filter((x) => !cat || (x.cat || 'other') === cat);
  const sales = cat === 'store' ? db.stock.filter((x) => x.cat === 'store').reduce((n, x) => n + x.moves.filter((m) => m.qty < 0 && m.price).reduce((a, m) => a + -m.qty * m.price, 0), 0) : 0;
  const v = show(cat ? STOCK_CATS[cat] : 'Stock', cat ? '#/stock' : '#/hub/procurement', `
    <div class="hint">${cat === 'gift' ? 'Corporate gifts for external entities and guests. Log each gift given out with the entity and occasion.' : cat === 'store' ? `School merchandise for sale. Log each sale; total sales logged: QAR ${sales.toLocaleString('en')}.` : 'What the school holds: corporate gifts, PR store items, giveaways, stationery, certificates and trophies. Received items come from procurement requests; log what goes out.'}</div>
    <div class="row">${['', ...Object.keys(STOCK_CATS)].map((k) => `<a class="btn ${k === cat ? 'primary' : ''}" href="#/stock${k ? '?c=' + k : ''}" style="flex:none;width:auto;padding:6px 10px;font-size:14px">${k ? STOCK_CATS[k] : 'All'}</a>`).join('')}</div>
    <input type="text" id="q" placeholder="Search items">
    <div class="list" id="sl" style="margin-top:8px"></div>
    <button class="btn" id="add" style="width:100%;margin-top:10px">+ Item</button>
    <button class="btn" id="csv" style="width:100%">Save inventory checklist (CSV)</button>`);
  const render = () => {
    const s = q.toLowerCase();
    $('#sl', v).innerHTML = xs().filter((x) => !s || (x.name + ' ' + x.location).toLowerCase().includes(s)).map((x) => { const low = x.min && onHand(x) <= x.min;
      return `<div class="item" data-id="${x.id}"><div class="main"><div class="t">${esc(x.name)}</div><div class="s">${esc([!cat && STOCK_CATS[x.cat || 'other'], x.price && 'QAR ' + x.price, x.location, x.moves.length + ' movements'].filter(Boolean).join(' · '))}${low ? ' · <span style="color:var(--red)">below minimum</span>' : ''}</div></div>
      <b style="min-width:54px;text-align:right">${onHand(x)} ${esc(x.unit)}</b><button class="btn" data-m="-1" style="padding:4px 10px">${x.cat === 'store' ? 'Sold' : x.cat === 'gift' ? 'Give' : 'Out'}</button><button class="btn" data-m="1" style="padding:4px 10px">In</button></div>`; }).join('') || '<div class="hint">No items yet.</div>';
    $$('#sl [data-m]', v).forEach((b) => (b.onclick = () => {
      const x = db.stock.find((y) => y.id === b.closest('[data-id]').dataset.id), out = +b.dataset.m < 0;
      const n = +prompt(`${!out ? 'How many came in' : x.cat === 'store' ? 'How many sold' : 'How many went out'}? (${x.name})`, '1'); if (!n) return;
      const note = prompt(!out ? 'From where?' : x.cat === 'gift' ? 'To which entity or guest, and for what occasion?' : x.cat === 'store' ? 'Sold to (optional)' : 'For what / to whom?', '') || '';
      x.moves.push({ at: Date.now(), qty: n * +b.dataset.m, note, ...(out && x.cat === 'store' && x.price ? { price: +x.price } : {}) }); save(); render();
    }));
  };
  $('#q', v).oninput = (e) => { q = e.target.value; render(); };
  $('#add', v).onclick = () => { const name = prompt('Item name'); if (!name) return; const qty = +prompt('How many now?', '0') || 0;
    const c = cat || (prompt('Category: gift, store, giveaway or other', 'other') || 'other').trim().toLowerCase();
    const it = { id: uid('s'), name, unit: 'pcs', cat: STOCK_CATS[c] ? c : 'other', location: prompt('Where is it kept?', '') || '', reqId: '', moves: [{ at: Date.now(), qty, note: 'Opening count' }] };
    if (it.cat === 'store') it.price = +prompt('Price (QAR)', '') || 0;
    if (it.cat === 'gift' || it.cat === 'store') it.min = +prompt('Minimum level (reorder below)', '') || 0;
    db.stock.push(it); save(); render(); };
  $('#csv', v).onclick = () => {
    const rows = [['Item', 'Category', 'On hand', 'Minimum', 'Price', 'Unit', 'Location', 'Counted', 'Notes'], ...xs().map((x) => [x.name, STOCK_CATS[x.cat || 'other'], onHand(x), x.min || '', x.price || '', x.unit, x.location, '', ''])];
    shareFiles([new File(['﻿' + rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(',')).join('\r\n')], `${cat ? STOCK_CATS[cat] : 'Inventory'} ${today()}.csv`, { type: 'text/csv' })]);
  };
  render();
}

// ---------- stories inbox: staff send news; I approve; it feeds Edunation, newsletter, social, yearbook ----------
const OUTLETS = [['edunation', 'PUE Edunation'], ['newsletter', 'School newsletter'], ['social', 'Social media'], ['website', 'Website'], ['yearbook', 'Yearbook'], ['annual', 'Annual report']];
const SUB_TYPES = ['Achievement', 'Event', 'Competition', 'Visit / guest', 'Initiative / project', 'Announcement'];
const subById = (id) => db.subs.find((s) => s.id === id);
const newSub = (o = {}) => ({ id: uid('u'), status: 'new', type: 'Event', school: '', date: today(), titleEN: '', titleAR: '', textEN: '', textAR: '', from: '', fromRole: '', media: '', mediaNote: '', outlets: { edunation: true }, sent: {}, raw: '', created: Date.now(), ...o });
// Reads the message the staff page makes, or any forwarded WhatsApp text.
function parseSubmission(text) {
  let t = String(text || '').replace(/\r/g, '').trim(); if (!t) return null;
  let from = '';
  const wa = t.match(/^\[[^\]]+\]\s*([^:]{2,40}):\s*/); if (wa) { from = wa[1]; t = t.slice(wa[0].length); }
  const L = { 'title (en)': 'titleEN', 'title': 'titleEN', 'العنوان': 'titleAR', 'title (ar)': 'titleAR', 'description (en)': 'textEN', 'description': 'textEN', 'details': 'textEN', 'الوصف': 'textAR', 'description (ar)': 'textAR',
    'date': 'date', 'التاريخ': 'date', 'school': 'school', 'type': 'type', 'submitted by': 'from', 'from': 'from', 'role': 'fromRole', 'photos/videos': 'mediaNote', 'media': 'mediaNote', 'link': 'media' };
  const o = {}; let key = null;
  for (const line of t.split('\n')) {
    const m = line.match(/^\s*\*?([^:*]{2,30})\*?\s*[:：]\s*(.*)$/);
    const k = m && L[m[1].trim().toLowerCase().replace(/\s*\/\s*[؀-ۿ ]+$/, '').replace(/\s+/g, ' ')];
    if (k) { key = k; o[k] = (m[2] || '').trim(); } else if (key && line.trim()) o[key] += '\n' + line.trim(); else if (!key && line.trim() && !/^#/.test(line.trim())) o._lead = (o._lead ? o._lead + '\n' : '') + line.trim();
  }
  if (!o.titleEN && !o.titleAR && !o.textEN && !o.textAR) {
    const ar = /[؀-ۿ]/.test(o._lead || t);
    const lines = (o._lead || t).split('\n'); const first = lines[0].slice(0, 90);
    return newSub({ [ar ? 'titleAR' : 'titleEN']: first, [ar ? 'textAR' : 'textEN']: lines.slice(1).join('\n') || o._lead || t, from, raw: text });
  }
  if (o.from) { const [n, ...rest] = o.from.split(/,|-|–/); o.from = n.trim(); if (!o.fromRole && rest.length) o.fromRole = rest.join(',').trim(); }
  if (o.date && !/^\d{4}-\d\d-\d\d$/.test(o.date)) { const d = o.date.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/); o.date = d ? `${d[3].length === 2 ? '20' + d[3] : d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}` : today(); }
  if (o.type) o.type = SUB_TYPES.find((x) => x.toLowerCase().startsWith(o.type.toLowerCase().slice(0, 5))) || o.type;
  delete o._lead;
  return newSub({ ...o, from: o.from || from, raw: text });
}
const submitLink = () => new URL(`submit.html${db.prefs.myWhatsApp ? '#to=' + digits(db.prefs.myWhatsApp) : ''}`, location.href).href;

function inboxView() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let st = qs.get('s') || 'new';
  const v = show('Stories inbox', '#/hub/content', `
    <div class="card"><div class="label">Let staff send stories</div>
      <div class="hint" style="margin:4px 0 8px">Teachers, assistants and helpers open the link, fill it in (English and/or Arabic), add photos, and it comes to your WhatsApp in a format the app reads.</div>
      <input type="tel" data-k="myWhatsApp" placeholder="Your WhatsApp number, e.g. 974 5xxx xxxx">
      <div class="row" style="margin-top:6px"><button class="btn" id="copyLink">Copy the staff link</button><button class="btn" id="shareLink">Share it</button></div></div>
    <div class="field"><div class="label">Paste a WhatsApp message</div><textarea id="paste" rows="4" placeholder="Paste a story from WhatsApp (the staff form, or any message)"></textarea>
      <button class="btn primary" id="addPaste" style="width:100%;margin-top:6px">Add to inbox</button></div>
    <div class="seg" id="st"><button data-v="new">New</button><button data-v="approved">Approved</button><button data-v="used">Used</button><button data-v="rejected">Not used</button></div>
    <div class="list" id="sl" style="margin-top:8px"></div>
    <a class="btn" href="#/edunation" style="display:block;text-align:center;margin-top:10px">PUE Edunation batch ›</a>`);
  bind(v, db.prefs);
  const render = () => {
    $$('#st button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === st); b.textContent = b.textContent.replace(/ \(\d+\)$/, '') + ` (${db.subs.filter((s) => s.status === b.dataset.v).length})`; });
    $('#sl', v).innerHTML = db.subs.filter((s) => s.status === st).sort((a, b) => b.created - a.created).map((s) => `<a class="item" href="#/sub/${s.id}"><div class="main"><div class="t">${esc(s.titleEN || s.titleAR || 'Untitled')}</div>
      <div class="s">${esc([s.type, s.school, s.date, s.from && 'from ' + s.from, OUTLETS.filter(([k]) => s.outlets[k]).map(([, n]) => n).join(', ')].filter(Boolean).join(' · '))}</div></div><span class="chev">›</span></a>`).join('') || '<div class="hint">Nothing here.</div>';
  };
  $$('#st button', v).forEach((b) => (b.onclick = () => { st = b.dataset.v; render(); }));
  $('#copyLink', v).onclick = async () => toast((await copyText(submitLink())) ? 'Link copied' : 'Could not copy');
  $('#shareLink', v).onclick = () => navigator.share ? navigator.share({ title: 'Send a TBZ story', text: 'Share school news, achievements and events with PR (English or Arabic, with photos):', url: submitLink() }).catch(() => {}) : copyText(submitLink());
  $('#addPaste', v).onclick = () => { const s = parseSubmission($('#paste', v).value); if (!s) return toast('Paste a message first'); db.subs.push(s); save(); go('#/sub/' + s.id); };
  render();
}

function subView(id) {
  const s = subById(id); if (!s) return location.replace('#/inbox');
  const v = show('Story', '#/inbox?s=' + s.status, `
    <div class="seg" id="status"><button data-v="new">New</button><button data-v="approved">Approve</button><button data-v="rejected">Not used</button><button data-v="used">Used</button></div>
    <div class="field"><div class="pair"><input type="text" data-k="titleEN" placeholder="Title (English)"><input type="text" dir="rtl" data-k="titleAR" placeholder="العنوان"></div>
      <div class="pair" style="margin-top:6px"><textarea rows="6" data-k="textEN" placeholder="Description (English)"></textarea><textarea rows="6" dir="rtl" data-k="textAR" placeholder="الوصف"></textarea></div></div>
    <div class="field"><div class="pair"><select data-k="type">${SUB_TYPES.map((t) => `<option>${t}</option>`).join('')}</select><input type="text" data-k="school" placeholder="School / section" list="schools"><datalist id="schools"><option value="Primary"><option value="Middle"><option value="Both"></datalist>
      <input type="date" data-k="date"><input type="text" data-k="from" placeholder="Submitted by"></div>
      <div class="label" style="margin-top:8px">Photos / video</div><input type="url" data-k="media" placeholder="Drive folder link where you saved them"><input type="text" data-k="mediaNote" placeholder="e.g. 6 photos in WhatsApp; consent checked" style="margin-top:6px">
      <div class="hint" style="margin:6px 0 0">Check media consent for every child shown before it goes out (People → Media consent).</div></div>
    <h3>Use it for</h3><div class="chips" id="out">${OUTLETS.map(([k, n]) => `<button data-o="${k}">${n}${s.sent[k] ? ' ✓' : ''}</button>`).join('')}</div>
    <div class="row" style="margin-top:10px"><button class="btn" id="ai">Polish &amp; translate (${aiName()})</button><button class="btn" id="copy">Copy text</button></div>
    <textarea id="aiAns" rows="3" placeholder="Paste ${aiName()}'s answer here" style="margin-top:8px"></textarea><button class="btn" id="aiUse" style="width:100%;margin-top:6px">Use the answer</button>
    ${s.raw ? `<details class="more"><summary>Original message</summary><div class="in"><pre class="mail">${esc(s.raw)}</pre></div></details>` : ''}
    <button class="btn danger" id="del" style="width:100%;margin-top:18px">Delete</button>`);
  bind(v, s);
  const segs = () => {
    $$('#status button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === s.status); b.onclick = () => { s.status = b.dataset.v; save(); segs(); }; });
    $$('#out button', v).forEach((b) => { b.classList.toggle('on', !!s.outlets[b.dataset.o]); b.onclick = () => { s.outlets[b.dataset.o] = !s.outlets[b.dataset.o]; save(); segs(); }; });
  };
  segs();
  $('#ai', v).onclick = () => openAI(`You edit school news for Tariq Bin Ziad School (Qatar Foundation). Rewrite this staff submission for the PUE Edunation newsletter: a clear headline (max 10 words) and a 60–100 word description in English, and a natural Modern Standard Arabic version (not a word-for-word translation). Keep facts exactly as given; do not invent names, numbers or quotes. Use student first names only if given. Answer only with JSON:
{"titleEN":"","titleAR":"","textEN":"","textAR":""}

Type: ${s.type}. School: ${s.school || '-'}. Date: ${s.date}.
Title: ${s.titleEN || s.titleAR}
Text: ${s.textEN}
${s.textAR}`, 'chatgpt');
  $('#aiUse', v).onclick = () => { try { const o = parseAnswer($('#aiAns', v).value); for (const k of ['titleEN', 'titleAR', 'textEN', 'textAR']) if (o[k]) s[k] = String(o[k]).trim(); save(); route(); toast('Updated'); } catch (e) { toast(e.message, 5000); } };
  $('#copy', v).onclick = async () => toast((await copyText([s.titleEN, s.textEN, '', s.titleAR, s.textAR].filter((x) => x != null).join('\n').trim())) ? 'Copied' : 'Could not copy');
  $('#del', v).onclick = () => { if (confirm('Delete this story?')) { db.subs = db.subs.filter((x) => x !== s); save(); go('#/inbox'); } };
}

function edunationView() {
  const ready = () => db.subs.filter((s) => s.status === 'approved' && s.outlets.edunation && !s.sent.edunation);
  const sent = db.subs.filter((s) => s.sent.edunation).sort((a, b) => b.sent.edunation - a.sent.edunation);
  const v = show('PUE Edunation', '#/hub/content', `
    <div class="hint">Approved stories ticked for Edunation, ready to send: title, description, Arabic and English, date, and where the photos are.</div>
    <div class="list" id="rl"></div>
    <div class="row" style="margin-top:10px"><button class="btn" id="csv">Save as CSV</button><button class="btn" id="mail">Email draft</button></div>
    <button class="btn primary big" id="mark">Mark these as sent</button>
    <h3>Sent (${sent.length})</h3><div class="hint">${sent.slice(0, 30).map((s) => `${fmtDay(s.sent.edunation)} · ${esc(s.titleEN || s.titleAR)}`).join('<br>') || 'Nothing yet.'}</div>`);
  const xs = ready();
  $('#rl', v).innerHTML = xs.map((s) => `<a class="item" href="#/sub/${s.id}"><div class="main"><div class="t">${esc(s.titleEN || s.titleAR)}</div><div class="s">${esc([s.date, s.school, s.type, s.titleAR && s.titleEN ? 'EN + AR' : 'one language only', s.media ? 'media linked' : 'no media link'].join(' · '))}</div></div><span class="chev">›</span></a>`).join('') || '<div class="hint">Nothing approved for Edunation yet. Approve stories in the inbox.</div>';
  const H = ['Date', 'School', 'Type', 'Title (English)', 'Title (Arabic)', 'Description (English)', 'Description (Arabic)', 'Photos / video'];
  const rows = () => xs.map((s) => [s.date, s.school, s.type, s.titleEN, s.titleAR, s.textEN, s.textAR, s.media || s.mediaNote]);
  $('#csv', v).onclick = () => { if (!xs.length) return toast('Nothing to export'); const qq = (c) => (/[",\n]/.test(String(c ?? '')) ? `"${String(c).replace(/"/g, '""')}"` : String(c ?? '')); shareFiles([new File(['﻿' + [H, ...rows()].map((r) => r.map(qq).join(',')).join('\r\n')], `Edunation TBZ ${today()}.csv`, { type: 'text/csv' })]); };
  $('#mail', v).onclick = () => { if (!xs.length) return toast('Nothing to send'); const to = reqPerson({ people: {} }, 'edunation').email || ''; const body = `Dear Edunation team,\n\nPlease find Tariq Bin Ziad School's entries below.\n\n${xs.map((s, i) => `${i + 1}. ${s.titleEN}\n${s.titleAR}\nDate: ${s.date} · ${s.school} · ${s.type}\n\n${s.textEN}\n\n${s.textAR}\n\nPhotos/video: ${s.media || s.mediaNote || 'attached'}`).join('\n\n———\n\n')}\n\nKind regards,\n${db.prefs.myName || ''}`; location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent('TBZ entries for Edunation')}&body=${encodeURIComponent(body)}`; };
  $('#mark', v).onclick = () => { if (!xs.length) return; xs.forEach((s) => { s.sent.edunation = Date.now(); if (OUTLETS.every(([k]) => !s.outlets[k] || s.sent[k])) s.status = 'used'; }); save(); toast(`${xs.length} marked as sent`); route(); };
}

// ---------- hubs: big sections on the home page ----------
const HUBS = {
  events: { title: 'Calendar & events', parent: '#/', tiles: () => [
    ['#/calendar', '🗓', 'Calendar', 'Events, term dates, posts, clashes'],
    ['#/events', '📅', 'Events', `${realEvents().length} events · stories, speakers`],
    ['#/newreq?type=approval', '✅', 'Event approval', 'PUE / NCC'],
    ['#/newreq?type=procurement', '🛒', 'Buy for an event', 'Printables, activations, media'],
    ['#/newreq?type=food', '🍽', 'Food & hospitality', 'Request form, caterer'],
    ['#/newreq?type=fundraising', '🤲', 'Fundraising', 'SACE approval, RACA charity'],
    ['#/newreq?type=enrichment', '🚌', 'Trip or visitor activity', 'SACE enrichment approval'],
    ['#/newreq?type=partnership', '🤝', 'Partnership or sponsorship', 'Fitness check, sponsorship pack'],
    ['#/newreq?type=theatre', '🎭', 'PUE Theatre booking', 'Calendar, booking form'],
    ['#/newreq?type=imprest', '💵', 'Cash imprest', 'Petty cash for the day'],
  ], links: ['Events calendar', 'Events folder (this year)', 'PUE events & NCC approval', 'Food services price lists'] },
  content: { title: 'Content & publications', parent: '#/', tiles: () => [
    ['#/planner', '🗒', 'Content planner', `${db.posts.filter((p) => p.status !== 'posted').length} in the pipeline`],
    ['#/social', '📱', 'Social posts', 'Stories, reels, posts, carousels'],
    ['#/sorter', '📸', 'Photo sorter', `${(db.batches || []).length ? db.batches.reduce((n, b) => n + b.items.length, 0) + ' items · ' : ''}WhatsApp, parents, Instagram`],
    ['#/inbox', '📥', 'Stories inbox', `${db.subs.filter((s) => s.status === 'new').length} new from staff`],
    ['#/reviews', '✅', 'Review rounds', `${(db.reviews || []).reduce((n, r) => n + r.groups.filter((g) => g.status === 'sent').length, 0)} waiting for a reply · proofs to teachers`],
    ['#/edunation', '📰', 'PUE Edunation', `${db.subs.filter((s) => s.status === 'approved' && s.outlets.edunation && !s.sent.edunation).length} ready to send`],
    ['#/newreq?type=design', '🎨', 'Design or branding review', 'Brief → draft → approval'],
    ['#/projects', '🗂', 'Projects', `${db.projects.length ? db.projects.length + ' projects' : 'Yearbook, annual report, newsletters'}`],
  ], links: ['Social media plan', 'School newsletter', 'Yearbook project', 'Annual report', 'Website', 'Brand guidelines'] },
  procurement: { title: 'Procurement & stock', parent: '#/', tiles: () => [
    ['#/newreq?type=procurement', '🛒', 'New purchase request', 'PRF, SOW, PUE process'],
    ['#/hub/procurement/open', '⏳', 'Open requests', `${db.requests.filter((r) => !r.closed && ['procurement', 'imprest'].includes(r.type)).length} open`],
    ['#/stock', '📦', 'Stock', `${db.stock.length} items`],
    ['#/stock?c=gift', '🎁', 'Corporate gifts', `${db.stock.filter((x) => x.cat === 'gift').length} items`],
    ['#/stock?c=store', '🛍', 'PR store', `${db.stock.filter((x) => x.cat === 'store').length} items`],
    ['#/entities?c=Supplier', '🏭', 'Suppliers', 'In the entities register'],
  ], links: ['Procurement folder', 'Procurement requests (this year)', 'PRF template', 'PUE procurement procedure'] },
};
HUBS.services = { title: 'School services', parent: '#/', tiles: () => [
  ['#/photos', '📷', 'Official school photography', (() => { const sh = (db.shoots || [])[db.shoots.length - 1]; if (!sh) return 'Photo days, absentees, parent notices'; const g = shootGroups(); let d = 0, t = 0; for (const k of Object.keys(sh.classes)) { const c = classCount(sh, k, g); d += c.done; t += c.total; } return `${esc(sh.name || 'Photo day')}: ${d}/${t}`; })()],
  ['#/pickup', '🖼', 'Photo pickup', db.pickup?.rows?.length ? `${db.pickup.rows.filter((r) => r.pw).length} sitting codes · ${Object.keys(db.pickup.sent).length} sent` : 'Sitting code and how to order, per student'],
  ['#/certs', '🎖', 'Certificates', (() => { const n = (db.certs?.campaigns || []).reduce((a, c) => a + (c.issued || []).length, 0); return n ? n + ' issued' : 'Appreciation, Kafu, Akhlaquna…'; })()],
  ['#/people', '👥', 'People lists', db.lists.length ? db.lists.reduce((n, l) => n + l.people.length, 0) + ' people · ' + listsAge() : 'Staff and students'],
  ['#/consent', '✅', 'Media consent', consentLists().length ? (() => { const c = consentStats(consentStudents()); return `${c.public} of ${c.total} cleared · ${c.pending} no reply`; })() : 'Before anything goes out'],
], links: ['Photography folder', 'Certificates folder', 'Consent tracker'] };
function hubView(key, sub) {
  const H = HUBS[key]; if (!H) return location.replace('#/');
  const links = db.prefs.links[key] ||= [];
  if (key === 'procurement' && sub === 'open') {
    const xs = db.requests.filter((r) => !r.closed && ['procurement', 'imprest', 'food'].includes(r.type));
    show('Open purchases', '#/hub/procurement', `<div class="list">${xs.map(reqRow).join('') || '<div class="hint">None open.</div>'}</div>`);
    return;
  }
  const v = show(H.title, H.parent, `
    <div class="tiles">${H.tiles().map(([h, ic, t, s]) => `<a class="tile" href="${h}"><span class="ic">${ic}</span><b>${esc(t)}</b><span>${s}</span></a>`).join('')}</div>
    ${key === 'events' ? `<h3>Open requests for events</h3><div class="list">${db.requests.filter((r) => !r.closed && r.eventId).map(reqRow).join('') || '<div class="hint">None.</div>'}</div>` : ''}
    <h3>Linked folders &amp; sheets</h3>
    <div class="list" id="lk"></div>
    <button class="btn" id="addLink" style="width:100%;margin-top:8px">+ Link a folder or sheet</button>
    <div class="hint">Suggested: ${H.links.map(esc).join(', ')}. Links stay on this phone.</div>`);
  const render = () => {
    $('#lk', v).innerHTML = links.map((l, i) => `<div class="item"><a class="main" href="${esc(l.url)}" target="_blank" style="text-decoration:none;color:inherit"><div class="t">${esc(l.name)}</div><div class="s">${esc(l.url.replace(/^https?:\/\//, '').slice(0, 48))}…</div></a><button class="btn" data-x="${i}" style="padding:4px 10px">✕</button></div>`).join('') || '<div class="hint">No links yet.</div>';
    $$('[data-x]', v).forEach((b) => (b.onclick = () => { if (confirm('Remove this link?')) { links.splice(+b.dataset.x, 1); save(); render(); } }));
  };
  $('#addLink', v).onclick = () => { const name = prompt('Name', H.links.find((n) => !links.some((l) => l.name === n)) || ''); if (!name) return; const url = prompt('Paste the link'); if (!url) return; links.push({ name: name.trim(), url: url.trim() }); save(); render(); };
  render();
}
// Paste a JSON of links (from the Drive file "TBZ PR portal links") into Settings.
function importLinks(text) {
  const o = parseAnswer(text); let n = 0;
  if (Array.isArray(o.requests) || (Array.isArray(o.events) && o.events.length && o.events[0].titleEN)) { const k = importRequests(o); const pl = (n, w) => n ? `${n} ${w}${n > 1 ? 's' : ''}` : ''; toast('Added ' + ([pl(k.rq, 'request'), pl(k.ev, 'event'), pl(k.tk, 'task')].filter(Boolean).join(', ') || 'nothing new') + (k.skip ? ` · ${k.skip} already here` : ''), 5000); return -1; }
  if (o.masters && typeof o.masters === 'object') { db.prefs.masters = { ...(db.prefs.masters || {}), ...o.masters }; n++; }
  for (const [k, arr] of Object.entries(o)) if (Array.isArray(arr)) { const L = (db.prefs.links[k] ||= []); for (const l of arr) if (l.url && !L.some((x) => x.url === l.url)) { L.push({ name: l.name || 'Link', url: l.url }); n++; } }
  save(); return n;
}

// ---------- original certificate designs (kept as they are, alongside the standard design) ----------
// The artwork is an image exported from the original file (PSD/AI/PDF → PNG or JPG), kept on this phone only.
// The app writes the name, class, reason and date in the places set here.
db.prefs.certTemplates ||= [
  { id: 'kafu26', name: 'Kafu 2026 (original)', lang: 'both' },
  { id: 'quran26', name: 'Quran Competition (original)', lang: 'ar' },
  { id: 'math26', name: 'Math Day Competition (original)', lang: 'both' },
  { id: 'appr2627', name: 'Appreciation 2026–27 (original)', lang: 'both' },
  { id: 'qfgeneric', name: 'QF Certificate of Appreciation (original)', lang: 'en' },
].map((t) => ({ color: '#002554', accent: '#BD9A5F', nameY: 0.47, nameSize: 9, lineY: 0.55, reasonY: 0.63, reasonSize: 4.4, dateX: 0.18, dateY: 0.86, dateSize: 4, signY: 0.86, ...t }));
const tplById = (id) => db.prefs.certTemplates.find((t) => t.id === id);
async function tplImage(id) {
  CERT_ASSETS.tpls ||= new Map();
  if (!CERT_ASSETS.tpls.has(id)) { const b = await sigGet('tpl:' + id); CERT_ASSETS.tpls.set(id, b ? await loadImg(URL.createObjectURL(b)) : null); }
  return CERT_ASSETS.tpls.get(id);
}
// Draw on an original design. Page follows the artwork's orientation (A4).
function drawOriginal(canvas, c, tpl, img, { mode = 'school', pxPerMm = 7.874 } = {}) {
  const portrait = img && img.height > img.width;
  const W = portrait ? 210 : 297, Hh = portrait ? 297 : 210, off = mode === 'shop' ? 3 : 0;
  const w = W + off * 2, h = Hh + off * 2;
  canvas.width = Math.round(w * pxPerMm); canvas.height = Math.round(h * pxPerMm);
  const x = canvas.getContext('2d'), s = pxPerMm;
  x.fillStyle = '#fff'; x.fillRect(0, 0, canvas.width, canvas.height);
  if (img) { const k = Math.max(canvas.width / img.width, canvas.height / img.height); x.drawImage(img, (canvas.width - img.width * k) / 2, (canvas.height - img.height * k) / 2, img.width * k, img.height * k); }
  else { x.fillStyle = '#f2f2f4'; x.fillRect(0, 0, canvas.width, canvas.height); x.fillStyle = '#888'; x.textAlign = 'center'; x.font = `500 ${6 * s}px ${FONT}`; x.fillText('Add the original artwork (Certificates → Original designs)', canvas.width / 2, canvas.height / 2); }
  const cx = canvas.width / 2, Y = (f) => (off + f * Hh) * s;
  const lang = tpl.lang || c.lang || 'both';
  const put = (text, y, mm, weight, color, rtl = false, maxMm = W - 40) => {
    if (!text) return; x.direction = rtl ? 'rtl' : 'ltr'; x.textAlign = 'center'; x.fillStyle = color;
    let size = mm; x.font = `${weight} ${size * s}px ${FONT}`;
    while (size > 2.5 && x.measureText(text).width > maxMm * s) { size -= 0.25; x.font = `${weight} ${size * s}px ${FONT}`; }
    x.fillText(text, cx, y);
  };
  const two = lang === 'both';
  if (lang !== 'en') put(c.nameAR, Y(tpl.nameY) - (two ? tpl.nameSize * 0.75 * s : 0), tpl.nameSize, 700, tpl.accent, true);
  if (lang !== 'ar') put(c.nameEN, Y(tpl.nameY) + (two ? tpl.nameSize * 0.55 * s : 0), two ? tpl.nameSize * 0.8 : tpl.nameSize, 700, tpl.color);
  const line = lang === 'ar' ? c.lineAR : lang === 'en' ? c.lineEN : [c.lineEN, c.lineAR].filter(Boolean).join('  ·  ');
  put(line, Y(tpl.lineY) + (two ? tpl.nameSize * 0.4 * s : 0), tpl.reasonSize * 0.9, 500, tpl.color, lang === 'ar');
  const pos = lang === 'ar' ? c.positionAR : c.positionEN || c.positionAR;
  const reasonEN = [c.reasonLeadEN, c.reasonEN].filter(Boolean).join(' '), reasonAR = [c.reasonLeadAR, c.reasonAR].filter(Boolean).join(' ');
  let ry = Y(tpl.reasonY) + (two ? tpl.nameSize * 0.4 * s : 0);
  if (pos) { put(pos, ry, tpl.reasonSize * 1.1, 700, tpl.accent, lang === 'ar'); ry += tpl.reasonSize * 1.6 * s; }
  if (lang !== 'en' && reasonAR) { put(reasonAR, ry, tpl.reasonSize, 500, tpl.color, true); ry += tpl.reasonSize * 1.5 * s; }
  if (lang !== 'ar' && reasonEN) put(reasonEN, ry, tpl.reasonSize, 500, tpl.color);
  if (c.date) { x.direction = 'ltr'; x.textAlign = 'center'; x.fillStyle = tpl.color; x.font = `500 ${tpl.dateSize * s}px ${FONT}`; x.fillText(c.date, (off + tpl.dateX * W) * s, Y(tpl.dateY)); }
  if (c.serial) { x.textAlign = 'left'; x.fillStyle = 'rgba(0,0,0,.45)'; x.font = `400 ${2.2 * s}px ${FONT}`; x.fillText('No. ' + c.serial, (off + 8) * s, (off + Hh - 5) * s); }
  // Signature pictures (names and titles are usually printed on the artwork already).
  const sg = (c.signers || []).filter((g) => g.img);
  sg.forEach((g, i) => { const hMm = 14, wMm = hMm * g.img.width / g.img.height; const sx = (off + W * (sg.length === 1 ? 0.8 : 0.62 + i * 0.2)) * s - wMm * s / 2; x.drawImage(g.img, sx, Y(tpl.signY) - hMm * s, wMm * s, hMm * s); });
  if (mode === 'shop') { x.strokeStyle = '#000'; x.lineWidth = 0.25 * s; const m = off * s, L = 5 * s; for (const [px, py] of [[m, m], [canvas.width - m, m], [m, canvas.height - m], [canvas.width - m, canvas.height - m]]) { x.beginPath(); x.moveTo(px, py < canvas.height / 2 ? 0 : canvas.height); x.lineTo(px, py < canvas.height / 2 ? py - 1 : py + 1); x.moveTo(px < canvas.width / 2 ? 0 : canvas.width, py); x.lineTo(px < canvas.width / 2 ? px - 1 : px + 1, py); x.stroke(); } }
  return { w, h };
}
// One entry point for both kinds of design.
async function drawAny(canvas, c, camp, opts) {
  if (camp.tplId && tplById(camp.tplId)) { const t = tplById(camp.tplId); return drawOriginal(canvas, c, t, await tplImage(t.id), opts); }
  drawCertificate(canvas, c, CERT_ASSETS, opts); const P = pageSize(opts.mode); return { w: P.w, h: P.h };
}

function tplListHtml() {
  return `<h3>Original designs</h3><div class="hint">Kept as they are, to choose from until we merge them into the standard design.</div>
    <div class="list">${db.prefs.certTemplates.map((t) => `<a class="item" href="#/certs/tpl/${t.id}"><div class="main"><div class="t">${esc(t.name)}</div><div class="s">${t.hasImg ? 'Artwork added' : '<span style="color:var(--orange)">Add the artwork</span>'} · ${t.lang === 'ar' ? 'Arabic' : t.lang === 'en' ? 'English' : 'Arabic + English'}</div></div><span class="chev">›</span></a>`).join('')}
    <button class="item" id="tplAdd" style="width:100%;border:0;font:inherit;color:var(--tint)">+ Another original design</button></div>`;
}
function tplView(id) {
  const t = tplById(id); if (!t) return location.replace('#/certs');
  const v = show(t.name, '#/certs', `
    <div class="field"><div class="label">Name</div><input type="text" data-k="name">
      <div class="label" style="margin-top:8px">Artwork (blank, exported as PNG or JPG)</div>
      <label class="btn" style="display:block;text-align:center">${t.hasImg ? 'Replace the artwork' : 'Choose the artwork'}<input type="file" accept="image/*" id="img" hidden></label>
      <div class="hint" style="margin:6px 0 0">Export it from Photoshop/Illustrator without the sample name. Kept on this phone only.</div></div>
    <div class="seg" id="lang"><button data-v="both">Both</button><button data-v="ar">Arabic</button><button data-v="en">English</button></div>
    <div class="card" style="padding:8px;margin-top:10px"><canvas id="prev" style="width:100%;display:block;border-radius:6px;box-shadow:0 0 0 1px var(--sep)"></canvas></div>
    <div class="field">${[['nameY', 'Name: up / down', 0.15, 0.85, 0.005], ['nameSize', 'Name: size', 5, 16, 0.25], ['lineY', 'Class line: up / down', 0.2, 0.9, 0.005], ['reasonY', 'Reason: up / down', 0.3, 0.92, 0.005], ['reasonSize', 'Reason: size', 3, 7, 0.1], ['dateX', 'Date: left / right', 0.05, 0.95, 0.005], ['dateY', 'Date: up / down', 0.5, 0.97, 0.005], ['signY', 'Signature: up / down', 0.6, 0.97, 0.005]]
      .map(([k, n, a, b, st]) => `<div class="label">${n}</div><input type="range" data-r="${k}" min="${a}" max="${b}" step="${st}" value="${t[k]}" style="width:100%">`).join('')}
      <div class="pair" style="margin-top:8px"><label>Text colour <input type="color" data-c="color" value="${t.color}"></label><label>Name colour <input type="color" data-c="accent" value="${t.accent}"></label></div></div>
    <button class="btn danger" id="del" style="width:100%;margin-top:18px">Remove this design</button>`);
  bind(v, t);
  const sample = { nameEN: 'Student Name', nameAR: 'اسم الطالب', lineEN: 'Grade 5A', lineAR: 'الصف 5 - أ', reasonLeadEN: 'for', reasonEN: 'outstanding effort in the competition', reasonLeadAR: 'وذلك', reasonAR: 'لتميزه في المسابقة', date: fmtCertDate(today()), serial: '', signers: [] };
  const draw = async () => drawOriginal($('#prev', v), sample, t, await tplImage(t.id), { pxPerMm: 2.6 });
  $$('#lang button', v).forEach((b) => { b.classList.toggle('on', b.dataset.v === t.lang); b.onclick = () => { t.lang = b.dataset.v; save(); $$('#lang button', v).forEach((x) => x.classList.toggle('on', x === b)); draw(); }; });
  $$('[data-r]', v).forEach((r) => (r.oninput = () => { t[r.dataset.r] = +r.value; save(); draw(); }));
  $$('[data-c]', v).forEach((r) => (r.oninput = () => { t[r.dataset.c] = r.value; save(); draw(); }));
  $('#img', v).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; await sigPut('tpl:' + t.id, f); CERT_ASSETS.tpls?.delete(t.id); t.hasImg = true; save(); route(); };
  $('#del', v).onclick = async () => { if (!confirm('Remove this design from the app?')) return; await sigPut('tpl:' + t.id, null); db.prefs.certTemplates = db.prefs.certTemplates.filter((x) => x !== t); save(); go('#/certs'); };
  draw();
}

// ---------- detours: start something new from inside a request, then come back ----------
// e.g. a purchase for an event that isn't in the app yet: create the event, fill it in, and return to the request.
// The trail is kept for this browsing session only.
const DETOUR = 'tbzDetour';
const detours = () => { try { return JSON.parse(sessionStorage.getItem(DETOUR) || '[]'); } catch { return []; } };
const setDetours = (a) => sessionStorage.setItem(DETOUR, JSON.stringify(a.slice(-5)));
function detour(to, entry) { setDetours([...detours(), entry]); go(to); }
function finishDetour() {
  const a = detours(); const d = a.pop(); setDetours(a); if (!d) return;
  const r = d.reqId && reqById(d.reqId);
  if (r && d.kind === 'supplier') { const e = entById(d.entId); if (e?.name) { r.vendor = e.name; r.vendorId = e.id; reqLog(r, 'Supplier added: ' + e.name); } }
  if (r && d.kind === 'event') { const ev = getEvent(d.evId); if (ev) { r.eventId = ev.id; if (!r.school && ev.school) r.school = ev.school; reqLog(r, 'Linked to new event: ' + (ev.titleEN || ev.titleAR || 'event')); } }
  save(); go(d.back);
}
function detourBanner() {
  const d = detours().at(-1); if (!d || location.hash === d.back) return '';
  return `<div class="verify" id="detour" style="display:flex;gap:8px;align-items:center"><div style="flex:1"><div class="label">Started from ${esc(d.label)}</div><div class="hint" style="margin:2px 0 0">Fill this in, then go back. It will be linked.</div></div>
    <button class="btn primary" id="detourBack" style="padding:8px 12px">Back to it ›</button><button class="btn" id="detourX" style="padding:8px 10px" aria-label="Forget">✕</button></div>`;
}
function wireDetour(v) {
  if ($('#detourBack', v)) $('#detourBack', v).onclick = finishDetour;
  if ($('#detourX', v)) $('#detourX', v).onclick = () => { const a = detours(); a.pop(); setDetours(a); $('#detour', v).remove(); };
}

// ---------- reading files on the phone: Word, Excel, text, email ----------
async function unzipEntries(buf, want) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf); let e = u8.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a Word or Excel file');
  let p = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true), out = {};
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    if (!want(name)) continue;
    const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), data = u8.subarray(start, start + size);
    out[name] = method === 0 ? data : new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  }
  return out;
}
const xmlText = (x) => x.replace(/<\/w:p>\s*(?=<\/w:tc>)/g, '').replace(/<\/w:tc>\s*<\/w:tr>/g, '</w:tr>').replace(/<\/w:tr>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>/g, '\n').replace(/<w:br\/>/g, '\n').replace(/<\/w:tc>/g, ' | ').replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
async function fileText(f) {
  const n = f.name.toLowerCase();
  if (n.endsWith('.docx')) { const z = await unzipEntries(await f.arrayBuffer(), (x) => x === 'word/document.xml'); return xmlText(new TextDecoder().decode(z['word/document.xml'] || new Uint8Array())); }
  if (/\.(xlsx|xls|csv)$/.test(n) && !n.endsWith('.csv')) { const X = await loadXLSX(); const wb = X.read(await f.arrayBuffer()); return wb.SheetNames.slice(0, 3).map((s) => `[${s}]\n` + X.utils.sheet_to_csv(wb.Sheets[s], { blankrows: false }).split('\n').slice(0, 120).join('\n')).join('\n\n'); }
  if (/\.(txt|csv|md|eml|json|html?)$/.test(n) || f.type.startsWith('text/')) { let t = await f.text(); if (n.endsWith('.eml')) t = t.split(/\r?\n\r?\n/).slice(1).join('\n\n'); if (/\.html?$/.test(n)) t = t.replace(/<[^>]+>/g, ' '); return t.trim(); }
  if (n.endsWith('.pdf')) throw new Error('For a PDF: open it, select the text, copy, and paste it here');
  if (n.endsWith('.doc')) throw new Error('Old .doc files: open in Word or Google Docs and save as .docx, or copy the text and paste it');
  throw new Error('This kind of file cannot be read here: copy the text and paste it');
}

// ---------- context: what you know about a request, from anywhere ----------
// Kept items stay on this phone with the request. Only what you keep is used to fill the request.
const CTX_MAX = 4000;
const ctxIcon = { paste: '📋', file: '📄', mail: '✉️', drive: '🗂' };
function ctxHtml(r) {
  const k = r.context ||= [];
  return `<details class="more" id="ctxBox" ${k.length ? '' : 'open'}><summary>Information for this request (${k.length})</summary><div class="in">
    <div class="hint" style="margin-top:0">Bring in emails, quotes, old PRFs or SOWs, notes. Keep what's relevant, then let ${aiName()} fill the request. Stays on this phone.</div>
    <div class="list" id="ctxList">${k.map((c, i) => `<div class="item"><span>${ctxIcon[c.src] || '•'}</span><div class="main"><div class="t">${esc(c.title)}</div><div class="s">${esc([c.who, c.date, (c.text || '').length + ' characters'].filter(Boolean).join(' · '))}</div></div>${c.url ? `<a href="${esc(c.url)}" target="_blank">Open</a>` : ''}<button class="btn" data-cx="${i}" style="padding:4px 10px">✕</button></div>`).join('') || '<div class="hint">Nothing yet.</div>'}</div>
    <div class="row" style="margin-top:8px"><button class="btn" id="ctxPasteBtn">Paste text</button><label class="btn">From a file<input type="file" id="ctxFile" accept=".docx,.xlsx,.xls,.csv,.txt,.eml,.md,.pdf,.doc" multiple hidden></label><button class="btn" id="ctxSearchBtn">Search email &amp; Drive</button></div>
    <div id="ctxPaste" hidden><textarea id="ctxPasteT" rows="5" placeholder="Paste an email, WhatsApp message, quote or notes"></textarea><button class="btn" id="ctxPasteGo" style="width:100%;margin-top:6px">Keep this</button></div>
    <div id="ctxSearch" hidden><div class="pair"><input type="text" id="ctxQ" value="${esc(r.title || '')}" placeholder="What to look for"><select id="ctxWhere"><option value="mail,drive">Email and Drive</option><option value="mail">Email only</option><option value="drive">Drive only</option></select></div>
      <button class="btn" id="ctxGo" style="width:100%;margin-top:6px">Search</button><div id="ctxRes"></div></div>
    <h3 style="margin-top:14px">Fill the request</h3>
    <div class="hint" style="margin-top:0">${aiName()} sees the request and what you kept above. Remove personal details you don't want to share first.</div>
    <button class="btn primary" id="ctxFill" style="width:100%">Copy prompt &amp; open ${aiName()}</button>
    <textarea id="ctxAns" rows="3" placeholder="Paste ${aiName()}'s answer here" style="margin-top:8px"></textarea><button class="btn" id="ctxReview" style="width:100%;margin-top:6px">Review the answer</button>
    <div id="ctxProp"></div></div></details>`;
}
function ctxKeep(r, c) { (r.context ||= []).push({ id: uid('x'), at: Date.now(), ...c, text: String(c.text || '').slice(0, CTX_MAX) }); reqLog(r, 'Kept: ' + c.title); save(); }
const sowOf = (r) => (r.sow ||= { objective: '', scope: '', milestones: '', timeframe: '' });
function fillPrompt(r) {
  const T = reqType(r), ev = r.eventId ? getEvent(r.eventId) : null, proc = r.type === 'procurement', s = sowOf(r);
  const cur = { title: r.title, needBy: r.needBy, notes: r.notes, ...(proc ? { route: r.route, tender: r.tender, vendor: r.vendor, items: r.items, objective: s.objective, scope: s.scope, milestones: s.milestones, timeframe: s.timeframe } : {}) };
  const ctx = (r.context || []).map((c, i) => `--- Source ${i + 1}: ${c.title}${c.who ? ' (from ' + c.who + ')' : ''}${c.date ? ', ' + c.date : ''}\n${c.text}`).join('\n\n').slice(0, 14000);
  return `You help the PR coordinator of Tariq Bin Ziad School (Qatar Foundation, Pre-University Education) prepare a "${T.label}" request.
Use ONLY the sources below and the current request. Do not invent prices, quantities, dates or names; leave a field empty if the sources don't say. Today is ${today()}.${ev ? `\nEvent: ${ev.titleEN || ev.titleAR}${ev.date ? ' on ' + ev.date : ''}${ev.school ? ', ' + ev.school : ''}.` : ''}
${proc ? `This is a QF PUE procurement. The Scope of Work (SOW) has: Objective (what the request is for, 1–3 points), Scope of services (what the bidder must do, one point per line, measurable), Deliverables (the item lines: description, quantity, unit), and Timeline (milestones with dates). Item descriptions should be specific enough for suppliers to quote (size, material, finish, language, delivery).
route is "goods" or "service"; tender is "competitive" (limited/open quotes) or "single" (single source, needs a justification).` : ''}

Answer ONLY with JSON in this shape (omit what you can't fill):
{"title":"","needBy":"YYYY-MM-DD","notes":""${proc ? ',"route":"goods|service","tender":"competitive|single","vendor":"","items":[{"desc":"","qty":"","uom":"","price":"","remarks":"PO or imprest, rental or purchase, what is still to confirm"}],"objective":["…"],"scope":["…"],"milestones":[{"what":"","when":""}],"timeframe":"e.g. by 10 December 2026","singleSource":"justification if single source"' : ''},"points":[{"section":"e.g. Item 3 or Timeline","text":"what is still undecided or unclear in the sources","who":"one of: ${ROLES.map((x) => x[0]).join('|')}"}]}

Current request:
${JSON.stringify(cur, null, 1)}

Sources:
${ctx || '(none)'}`;
}
// What ChatGPT proposes, field by field; you tick what to apply.
function ctxProposal(r, o) {
  const s = sowOf(r), lines = (x) => (Array.isArray(x) ? x.map((y) => String(y).trim()).filter(Boolean).join('\n') : String(x || '').trim());
  const P = [];
  const add = (k, label, now, next, apply) => { if (next == null || next === '' || lines(next) === lines(now)) return; P.push({ k, label, now: lines(now), next: lines(next), apply }); };
  add('title', 'Title', r.title, o.title, (x) => (r.title = x));
  if (/^\d{4}-\d\d-\d\d$/.test(o.needBy || '')) add('needBy', 'Needed by', r.needBy, o.needBy, (x) => (r.needBy = x));
  add('notes', 'Notes (added)', '', o.notes, (x) => (r.notes = [r.notes, x].filter(Boolean).join('\n')));
  const newPts = (Array.isArray(o.points) ? o.points : []).filter((p) => p && p.text && !ptsOf(r).some((q) => q.text === p.text));
  if (newPts.length) P.push({ k: 'points', label: 'To clarify (added)', now: '', next: newPts.map((p) => `${p.section ? '[' + p.section + '] ' : ''}${p.text} → ${roleName(p.who || 'other')}`).join('\n'),
    apply: () => newPts.forEach((p) => ptsOf(r).push({ id: uid('p'), section: String(p.section || ''), text: String(p.text), who: ROLES.some((x) => x[0] === p.who) ? p.who : 'other', status: 'open', answer: '', at: Date.now() })) });
  if (r.type === 'procurement') {
    if (['goods', 'service'].includes(o.route)) add('route', 'Goods or service', r.route, o.route, (x) => (r.route = x));
    if (['competitive', 'single'].includes(o.tender)) add('tender', 'Tender method', r.tender, o.tender, (x) => (r.tender = x));
    add('vendor', 'Supplier', r.vendor, o.vendor, (x) => (r.vendor = x));
    if (Array.isArray(o.items) && o.items.length) add('items', 'Items', r.items.map(itemLine), o.items.map(itemLine), () => { r.items = o.items.map((x) => ({ desc: String(x.desc || ''), qty: String(x.qty ?? ''), uom: String(x.uom || ''), price: String(x.price ?? ''), remarks: String(x.remarks || '') })); });
    add('objective', 'SOW: objective', s.objective, o.objective, (x) => (s.objective = x));
    add('scope', 'SOW: scope of services', s.scope, o.scope, (x) => (s.scope = x));
    if (Array.isArray(o.milestones)) add('milestones', 'SOW: timeline', s.milestones, o.milestones.map((m) => `${m.what || ''} | ${m.when || ''}`), (x) => (s.milestones = x));
    add('timeframe', 'SOW: completed…', s.timeframe, o.timeframe, (x) => (s.timeframe = x));
    add('singleSource', 'Single-source justification (added to notes)', '', o.singleSource, (x) => (r.notes = [r.notes, 'Single-source justification: ' + x].filter(Boolean).join('\n')));
  }
  return P;
}
const itemLine = (x) => [x.desc, x.qty && `× ${x.qty}`, x.uom, x.price && `@ ${x.price} QAR`].filter(Boolean).join(' ');
function wireCtx(v, r) {
  const k = r.context ||= [];
  $$('[data-cx]', v).forEach((b) => (b.onclick = () => { k.splice(+b.dataset.cx, 1); save(); route(); }));
  $('#ctxPasteBtn', v).onclick = () => { $('#ctxPaste', v).hidden = false; $('#ctxSearch', v).hidden = true; $('#ctxPasteT', v).focus(); };
  $('#ctxPasteGo', v).onclick = () => { const t = $('#ctxPasteT', v).value.trim(); if (!t) return; ctxKeep(r, { src: 'paste', title: t.split('\n')[0].slice(0, 70), date: today(), text: t }); route(); };
  $('#ctxFile', v).onchange = async (e) => {
    let n = 0;
    for (const f of e.target.files) { try { const t = await fileText(f); if (!t) throw new Error('No text found in ' + f.name); ctxKeep(r, { src: 'file', title: f.name, date: today(), text: t }); n++; } catch (err) { toast(err.message, 6000); } }
    if (n) route();
  };
  $('#ctxSearchBtn', v).onclick = () => { $('#ctxSearch', v).hidden = false; $('#ctxPaste', v).hidden = true; };
  $('#ctxGo', v).onclick = async () => {
    const box = $('#ctxRes', v); box.innerHTML = '<div class="hint">Searching…</div>';
    try {
      const j = await feedGet({ action: 'search', q: $('#ctxQ', v).value.trim(), where: $('#ctxWhere', v).value });
      if (!Array.isArray(j.results)) throw new Error('The people feed needs the v5 update for search (see the setup doc).');
      const res = j.results;
      box.innerHTML = res.length ? `<div class="hint">Tick what's relevant.</div><div class="list">${res.map((x, i) => `<label class="item" style="align-items:flex-start"><input type="checkbox" data-ri="${i}" style="margin-top:4px">
          <div class="main"><div class="t">${ctxIcon[x.src]} ${esc(x.title)}</div><div class="s">${esc([x.who, x.date, x.type].filter(Boolean).join(' · '))}</div><div class="s" style="white-space:pre-wrap;max-height:7.5em;overflow:hidden">${esc((x.text || 'No text preview (open it to read).').slice(0, 400))}</div></div></label>`).join('')}</div>
          <button class="btn primary" id="ctxKeepSel" style="width:100%;margin-top:6px">Keep the ticked ones</button>` : '<div class="hint">Nothing found. Try fewer or other words.</div>';
      if ($('#ctxKeepSel', v)) $('#ctxKeepSel', v).onclick = () => { const sel = $$('[data-ri]:checked', v).map((c) => res[+c.dataset.ri]); if (!sel.length) return toast('Tick at least one'); sel.forEach((x) => ctxKeep(r, x)); route(); };
    } catch (err) { box.innerHTML = `<div class="hint">${esc(err.message)}</div>`; }
  };
  $('#ctxFill', v).onclick = () => openAI(fillPrompt(r), 'chatgpt');
  $('#ctxReview', v).onclick = () => {
    let o; try { o = parseAnswer($('#ctxAns', v).value); } catch (e) { return toast(e.message, 5000); }
    const P = ctxProposal(r, o), box = $('#ctxProp', v);
    if (!P.length) { box.innerHTML = '<div class="hint">Nothing new in that answer.</div>'; return; }
    box.innerHTML = `<div class="hint">Tick what to use.</div><div class="list">${P.map((p, i) => `<label class="item" style="align-items:flex-start"><input type="checkbox" data-pi="${i}" ${p.now && !['route', 'tender', 'needBy'].includes(p.k) ? '' : 'checked'} style="margin-top:4px">
      <div class="main"><div class="t">${esc(p.label)}</div>${p.now ? `<div class="s" style="text-decoration:line-through;white-space:pre-wrap">${esc(p.now.slice(0, 300))}</div>` : ''}<div class="s" style="white-space:pre-wrap;color:var(--text)">${esc(p.next.slice(0, 900))}</div></div></label>`).join('')}</div>
      <button class="btn primary" id="ctxApply" style="width:100%;margin-top:6px">Use the ticked ones</button>`;
    $('#ctxApply', v).onclick = () => { const sel = $$('[data-pi]:checked', v).map((c) => P[+c.dataset.pi]); sel.forEach((p) => p.apply(p.next)); reqLog(r, 'Filled from ChatGPT: ' + sel.map((p) => p.label).join(', ')); save(); toast(`Updated ${sel.length} field${sel.length === 1 ? '' : 's'}`); route(); };
  };
}

// ---------- SOW and PRF from the master templates ----------
// Masters live in Drive ("0 Procurement Template"); their links are kept on this phone (Settings or the links file).
const SOW_CLAUSES = [
  ['Approval before printing', 'Prepare print-ready layouts from the content, logos and photographs supplied by TBZ. Nothing is printed or produced before TBZ approves the final layout in writing.'],
  ['Site visit & measuring', 'Visit the school to measure the areas before submitting the final price. Sizes are confirmed with TBZ before approval.'],
  ['Delivery, installation, removal', 'Delivery and installation of the required items, removal after the event, and clean-up of all areas.'],
  ['Permit to work', 'Any work at height, drilling, screwing or fixing requires a permit to work, requested through TBZ before starting. School access and any security approval are arranged through TBZ.'],
  ['Purchase vs rental', 'Items listed as purchase remain TBZ property after the event; items listed as rental are collected by the bidder.'],
  ['Goods to QF Warehouse', 'Goods are delivered to the QF Warehouse with a delivery note, unless TBZ agrees in writing to delivery at the school.'],
  ['Brand use', 'School and QF logos and brand elements are used only as supplied by TBZ and approved by the TBZ PR team.'],
  ['Review before final', 'Drafts, rough cuts and visual directions are submitted to TBZ for review and approval before finalisation.'],
  ['Arabic and English', 'All text and captions are provided in Arabic and English and checked by TBZ before use.'],
  ['Fact-checking', 'All content is fact-checked, particularly any historical information, and corrected before final delivery.'],
  ['No AI on students', "Safeguarding compliance: no student's face or video footage shall be used in or processed by any AI tool or AI-generated or AI-altered content."],
  ['Focal point', 'A designated communication focal point responds to the school in a timely manner (approvals, clarifications, access and scheduling) to avoid delays.'],
  ['Source files', 'Final files and editable source files are handed over to TBZ on completion.'],
];
const schoolCode = (s) => (/middle/i.test(s || '') ? 'TBZM' : /primary|early/i.test(s || '') ? 'TBZP' : 'TBZA');
// Procurement folder in Drive (Procurement Requests 2026-2027): TBZP_, TBZM_ or TBZA_ (both / whole school) + the title.
const reqFolderName = (r) => `${schoolCode(r.school)}_${(r.title || 'Request').replace(/[\\/:*?"<>|]+/g, ' ').trim()}`;
const docName = (kind, r) => `${kind}_${schoolCode(r.school)}_${(r.title || 'Request').replace(/[\\/:*?"<>|]+/g, ' ').trim()}`;
const longDate = (iso) => (iso ? new Date(iso + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '');
const sowLines = (t) => String(t || '').split('\n').map((x) => x.replace(/^\s*[-•\d.)]+\s*/, '').trim()).filter(Boolean);
function sowData(r) {
  const s = sowOf(r), ev = r.eventId ? getEvent(r.eventId) : null;
  return { title: `${schoolCode(r.school)} – ${r.title || ev?.titleEN || ''}`.trim(), objective: sowLines(s.objective), scope: sowLines(s.scope), timeframe: s.timeframe || (r.needBy ? 'by ' + longDate(r.needBy) : ''),
    deliverables: r.items.filter((x) => x.desc).map((x) => ({ desc: x.desc, qty: x.qty, uom: x.uom })), milestones: sowLines(s.milestones).map((l) => { const [what, when] = l.split('|'); return { what: (what || '').trim(), when: (when || '').trim() }; }) };
}
function sowText(r) {
  const d = sowData(r);
  return `SCOPE OF WORK (SOW)\n${d.title}\n\nARTICLE 2 – OBJECTIVE\nThe main purpose of this request is to:\n${d.objective.map((x) => '• ' + x).join('\n')}\n\nARTICLE 3 – SCOPE OF SERVICES\nThe bidder will be responsible for delivering the following:\n${d.scope.map((x) => '• ' + x).join('\n')}\n\nARTICLE 4 – DELIVERABLES\nSN\tDESCRIPTION\tQTY\tUOM\n${d.deliverables.map((x, i) => `${i + 1}.\t${x.desc}\t${x.qty}\t${x.uom}`).join('\n')}\n\nARTICLE 5 – TIMELINE\nThe project is expected to be completed ${d.timeframe}, with key milestones as follows:\n${d.milestones.map((m) => `${m.what}\t${m.when}`).join('\n')}`;
}
const masterCopy = (u) => (u ? u.replace(/\/(edit|view)[^/]*$/, '').replace(/\/$/, '') + '/copy' : '');
function sowHtml(r) {
  const M = db.prefs.masters || {};
  return `<h3>Scope of Work &amp; PRF</h3><div class="card">
    <div class="label">Objective: what it's for (one point per line)</div><textarea rows="3" data-s="objective" placeholder="Celebrate Qatar National Day with…"></textarea>
    <div class="label" style="margin-top:8px">Scope of services: what the supplier must do (one per line)</div><textarea rows="5" data-s="scope"></textarea>
    <div class="chips" id="clauses" style="margin-top:6px">${SOW_CLAUSES.map(([n], i) => `<button data-cl="${i}">+ ${esc(n)}</button>`).join('')}</div>
    <div class="hint" style="margin:6px 0 0">Deliverables come from the items above.</div>
    <div class="label" style="margin-top:8px">Completed…</div><input type="text" data-s="timeframe" placeholder="${esc(r.needBy ? 'by ' + longDate(r.needBy) : 'by 10 December 2026')}">
    <div class="label" style="margin-top:8px">Milestones (one per line: what | when)</div><textarea rows="3" data-s="milestones" placeholder="Artwork approved | 1 December 2026&#10;Delivery | 7 December 2026"></textarea>
    <div class="row" style="margin-top:10px"><button class="btn primary" id="mkSow">Create SOW in Drive</button><button class="btn primary" id="mkPrf">Create PRF in Drive</button></div>
    <div class="hint" id="mkMsg" style="margin:6px 0 0">Copies the master templates into the request's folder and fills them in (needs the people feed v5).</div>
    <div class="row" style="margin-top:6px"><button class="btn" id="cpSow">Copy SOW text</button><button class="btn" id="prfCopy">Copy PRF lines</button></div>
    <div class="row">${M.sow ? `<a class="btn" href="${esc(masterCopy(M.sow))}" target="_blank">Copy master SOW</a>` : ''}${M.prf ? `<a class="btn" href="${esc(masterCopy(M.prf))}" target="_blank">Copy master PRF</a>` : ''}</div>
    ${M.sow || M.prf ? '' : '<div class="hint" style="margin:6px 0 0">Add the master template links in Settings to open them from here.</div>'}</div>`;
}
function wireSow(v, r) {
  const s = sowOf(r);
  $$('[data-s]', v).forEach((el) => { el.value = s[el.dataset.s] || ''; el.oninput = () => { s[el.dataset.s] = el.value; save(); }; });
  $$('[data-cl]', v).forEach((b) => (b.onclick = () => { const t = SOW_CLAUSES[+b.dataset.cl][1]; if (sowLines(s.scope).includes(t)) return toast('Already in'); s.scope = [s.scope.trim(), t].filter(Boolean).join('\n'); save(); $('[data-s=scope]', v).value = s.scope; }));
  $('#cpSow', v).onclick = async () => toast((await copyText(sowText(r))) ? 'SOW text copied: paste into a copy of the master SOW' : 'Could not copy');
  const make = async (kind) => {
    const msg = $('#mkMsg', v), name = docName(kind.toUpperCase(), r);
    if (!r.title) return toast('Add what it is first');
    if (kind === 'prf' && !r.items.some((x) => x.desc)) return toast('Add the items first');
    msg.textContent = `Creating ${name}…`;
    try {
      const d = kind === 'sow' ? sowData(r) : { requester: db.prefs.myName || '', mr: r.mr, needBy: longDate(r.needBy), tender: r.tender, route: r.route, items: r.items.filter((x) => x.desc) };
      const j = await feedPost({ action: 'makeDoc', kind, name, title: reqFolderName(r), folder: r.folder, reqId: r.id, d });
      if (!r.folder && j.folder) r.folder = j.folder;
      (r.links ||= {})[kind] = j.url; if (j.folder) r.links.folder ||= j.folder;
      const key = kind === 'sow' ? 'Scope of Work (SOW)' : 'PRF'; (r.docs[key] ||= {}).url = j.url;
      reqLog(r, j.existed ? `${kind.toUpperCase()} already made: opened it` : `${kind.toUpperCase()} created from the master`); save();
      msg.innerHTML = `${j.existed ? 'Already made for this request (no second copy).' : 'Created.'} <a href="${esc(j.url)}" target="_blank">Open ${esc(name)}</a>${j.warn ? ' · ' + esc(j.warn) : ''}`;
      window.open(j.url, '_blank');
    } catch (e) { msg.textContent = /Unknown action/.test(e.message) ? 'The people feed needs the v5 update for this (see the setup doc). Use "Copy SOW text" meanwhile.' : 'Could not create it: ' + e.message; }
  };
  $('#mkSow', v).onclick = () => make('sow');
  $('#mkPrf', v).onclick = () => make('prf');
}

// ---------- open points: what still needs to be clarified, and by whom ----------
// Templates (SOW, PRF) keep their format; only a few sections change per request, and those are what gets discussed.
// Each open point sits on a section or item, names the role who must answer, and goes into the follow-up emails.
const PT_SECTIONS = ['Title', 'Objective', 'Scope', 'Items', 'Timeline', 'Route (PO / cash)', 'Budget', 'Dates', 'Approval', 'Other'];
const ptsOf = (r) => (r.points ||= []);
const openPts = (r, role) => ptsOf(r).filter((p) => p.status !== 'resolved' && (!role || p.who === role));
const ptLabel = (p) => `${p.section ? '[' + p.section + '] ' : ''}${p.text}`;
function ptsBlock(list) { return list.map((p, i) => `${i + 1}. ${ptLabel(p)}`).join('\n'); }
// An email asking one person everything that is open with them, across one or more requests.
function ptsMail(role, reqs, person = {}) {
  const me = db.prefs.myName || '';
  const parts = reqs.map((r) => { const ev = r.eventId ? getEvent(r.eventId) : null; return `${r.title || reqType(r).label}${ev ? ` (${ev.titleEN || ev.titleAR})` : ''}${r.needBy ? `, needed by ${r.needBy}` : ''}:\n${ptsBlock(openPts(r, role))}`; });
  const n = reqs.reduce((s, r) => s + openPts(r, role).length, 0);
  return { to: person.email || '', subject: `To confirm: ${reqs.length === 1 ? reqs[0].title : n + ' points'}`,
    body: `Dear ${person.name || roleName(role)},\n\nTo finalise ${reqs.length === 1 ? 'this request' : 'these requests'}, could you confirm the following${reqs.some((r) => r.needBy) ? ' as soon as possible' : ''}:\n\n${parts.join('\n\n')}\n\nA short reply against each number is enough.\n\nThank you,\n${me}` };
}
function ptsHtml(r) {
  const all = ptsOf(r), open = openPts(r);
  const row = (p) => { const i = all.indexOf(p); return `<div class="item" style="align-items:flex-start"><div class="main"><div class="t" style="${p.status === 'resolved' ? 'text-decoration:line-through;color:var(--text2)' : ''}">${esc(p.text)}</div>
    <div class="s">${esc([p.section, roleName(p.who || 'other') + (reqPerson(r, p.who).name ? ' · ' + reqPerson(r, p.who).name : '')].filter(Boolean).join(' · '))}${p.answer ? `<br><b>Answer:</b> ${esc(p.answer)}` : ''}</div></div>
    <button class="btn" data-pr="${i}" style="flex:none;width:auto;padding:4px 10px;font-size:15px">${p.status === 'resolved' ? 'Reopen' : 'Answered'}</button><button class="btn" data-px="${i}" style="flex:none;width:auto;padding:4px 8px;font-size:15px">✕</button></div>`; };
  const roles = [...new Set(open.map((p) => p.who || 'other'))];
  return `<h3>To clarify (${open.length} open)</h3>
    <div class="list" id="pts">${open.map(row).join('') || '<div class="hint">Nothing open. Add what still needs a decision: a section, an item, a date, the route.</div>'}</div>
    ${roles.length ? `<div class="chips" style="margin-top:6px">${roles.map((k) => `<button data-pm="${esc(k)}">✉︎ Ask ${esc(reqPerson(r, k).name || roleName(k))} (${openPts(r, k).length})</button>`).join('')}</div>` : ''}
    <details class="more" style="margin-top:6px"><summary>+ Add a point to clarify</summary><div class="in">
      <textarea id="ptText" rows="2" placeholder="e.g. Ceiling bunting: approval to fix to the ceiling tiles, keep or remove?"></textarea>
      <div class="pair" style="margin-top:6px"><input type="text" id="ptSec" list="ptSecs" placeholder="Section or item (e.g. Item 6)"><select id="ptWho">${ROLES.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></div>
      <datalist id="ptSecs">${PT_SECTIONS.concat((r.items || []).map((x, i) => `Item ${i + 1}`)).map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
      <button class="btn primary" id="ptAdd" style="width:100%;margin-top:6px">Add</button></div></details>
    ${all.length > open.length ? `<details class="more"><summary>Answered (${all.length - open.length})</summary><div class="in"><div class="list">${all.filter((p) => p.status === 'resolved').map(row).join('')}</div></div></details>` : ''}`;
}
function wirePts(v, r) {
  const all = ptsOf(r);
  $$('[data-pr]', v).forEach((b) => (b.onclick = () => {
    const p = all[+b.dataset.pr];
    if (p.status === 'resolved') { p.status = 'open'; p.answer = ''; reqLog(r, 'Reopened: ' + p.text.slice(0, 60)); }
    else { const a = prompt('What was decided? (optional)', p.answer || ''); if (a == null) return; p.status = 'resolved'; p.answer = a.trim(); p.doneAt = Date.now(); reqLog(r, 'Clarified: ' + p.text.slice(0, 60) + (p.answer ? ' → ' + p.answer.slice(0, 60) : '')); }
    save(); route();
  }));
  $$('[data-px]', v).forEach((b) => (b.onclick = () => { if (confirm('Remove this point?')) { all.splice(+b.dataset.px, 1); save(); route(); } }));
  $$('[data-pm]', v).forEach((b) => (b.onclick = () => {
    const role = b.dataset.pm, m = ptsMail(role, [r], reqPerson(r, role));
    reqLog(r, `Asked ${reqPerson(r, role).name || roleName(role)} to confirm ${openPts(r, role).length} point(s)`); save();
    location.href = `mailto:${encodeURIComponent(m.to)}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
  }));
  if ($('#ptAdd', v)) $('#ptWho', v).value = reqWho(r) !== 'me' && reqWho(r) !== 'done' ? reqWho(r) : 'slt';
  $('#ptAdd', v).onclick = () => {
    const text = $('#ptText', v).value.trim(); if (!text) return toast('Write the point first');
    all.push({ id: uid('p'), section: $('#ptSec', v).value.trim(), text, who: $('#ptWho', v).value, status: 'open', answer: '', at: Date.now() }); reqLog(r, 'To clarify: ' + text.slice(0, 60)); save(); route();
  };
}
// Across all open requests: who owes answers, and one email each.
function ptsByPerson() {
  const g = new Map();
  for (const r of db.requests.filter((x) => !x.closed)) for (const p of openPts(r)) {
    const role = p.who || 'other', per = reqPerson(r, role), key = (per.email || per.name || role).toLowerCase();
    if (!g.has(key)) g.set(key, { role, person: per, reqs: new Set(), n: 0 });
    const e = g.get(key); e.reqs.add(r); e.n++;
  }
  return [...g.values()].map((e) => ({ ...e, reqs: [...e.reqs] })).sort((a, b) => b.n - a.n);
}

// Import prepared requests (from a Drive file such as "QND 2026 requests (import into portal).json").
// Adds the events and requests that are not on this phone yet; ones already here are left as they are.
function importRequests(o) {
  let ev = 0, rq = 0, skip = 0;
  for (const e of o.events || []) { if (!e.id) continue; const x = getEvent(e.id); if (x) { for (const [k, val] of Object.entries(e)) if (val !== '' && val != null && (x[k] == null || x[k] === '')) x[k] = val; continue; } db.events.push(newEvent(e)); ev++; }
  for (const q of o.requests || []) {
    if (q.id && reqById(q.id)) { skip++; continue; }
    const r = newRequest(REQ_TYPES[q.type] ? q.type : 'general', { ...q, id: q.id || uid('q') });
    r.points = (q.points || []).map((p) => ({ id: p.id || uid('p'), section: p.section || '', text: String(p.text || ''), who: ROLES.some((x) => x[0] === p.who) ? p.who : 'other', status: p.status === 'resolved' ? 'resolved' : 'open', answer: p.answer || '', at: Date.now() }));
    r.log = [...(q.log || []), { at: Date.now(), text: 'Imported' }];
    db.requests.push(r); rq++;
  }
  let tk = 0;
  for (const t of o.tasks || []) { if (t.id && db.tasks.some((x) => x.id === t.id)) continue; db.tasks.push(newTask({ ...t, id: t.id || uid('t') })); tk++; }
  save(); return { ev, rq, skip, tk };
}

// ---------- version history: one line per update, newest first. Add an entry with every release. ----------

// ================= review rounds: send proof pages to the teachers who must check them =================
// Workflow 6 (Workflow Book): split the proof into class packs, email each pack to that class's homeroom
// teachers (copying each other), remind on WhatsApp, track replies, give the designer one list of fixes.
// The PDF is split on this device: children's photos never leave it. Page ranges only, no names, live here;
// teachers come from the people lists on this phone (matched by their position, e.g. "PS3 A - Homeroom").
db.reviews ||= [];
const RV_STATUS = [['todo', 'Not sent'], ['sent', 'Sent, waiting'], ['ok', 'All good'], ['issues', 'Issues reported'], ['fixed', 'Issues sent to designer']];
// Yearbook 2025–26, final proof 2 (OUTPUT › DRAFT 5): class pages found in the proof itself.
const YB2526 = (() => {
  const g = [];
  const add = (label, match, from, to, school) => g.push({ label, match, pages: [from, to], school });
  'ABCD'.split('').forEach((s, i) => add(`PS3 ${s}`, [`PS3${s}`], 14 + i * 2, 15 + i * 2, 'Primary'));
  'ABCD'.split('').forEach((s, i) => add(`PS4 ${s}`, [`PS4${s}`], 22 + i * 2, 23 + i * 2, 'Primary'));
  [['KG', 30], ['GR1', 38], ['GR2', 46], ['GR3', 54], ['GR4', 62], ['GR5', 70]].forEach(([k, p]) => {
    const name = k === 'KG' ? 'KG' : 'Grade ' + k.slice(2);
    add(`${name} A & B`, [`${k}A&B`], p, p + 3, 'Primary');
    add(`${name} C & D`, [`${k}C&D`], p + 4, p + 7, 'Primary');
  });
  [['6', 132], ['7', 140]].forEach(([n, p]) => {
    add(`Grade ${n} A & B`, [`G${n}A`, `G${n}B`, `GRADE${n}A`, `GRADE${n}B`], p, p + 3, 'Middle');
    add(`Grade ${n} C & D`, [`G${n}C`, `G${n}D`, `GRADE${n}C`, `GRADE${n}D`], p + 4, p + 7, 'Middle');
  });
  return { title: 'Yearbook 2025–26 · final proof 2', what: 'yearbook pages', total: 192, groups: g };
})();
const rvNorm = (s) => String(s || '').toUpperCase().replace(/\s+/g, '').replace(/–|—/g, '-');
function rvNew(tpl) {
  return { id: uid('rv'), title: tpl.title, what: tpl.what, total: tpl.total, deadline: '', fullLink: '', designer: '', created: Date.now(),
    groups: tpl.groups.map((x) => ({ id: uid('g'), label: x.label, school: x.school, match: x.match, pages: x.pages, to: [], filled: false, status: 'todo', notes: '', sentAt: 0, log: [] })) };
}
// Homeroom teachers of a class pair, from every people list on the phone.
function rvMatch(gr) {
  const out = [], seen = new Set();
  for (const l of db.lists) for (const p of l.people) {
    const pos = rvNorm(p.roleEN);
    if (!/HOMEROOM/.test(pos)) continue;
    if (!gr.match.some((m) => pos.startsWith(rvNorm(m)) || pos.includes(rvNorm(m) + '-'))) continue;
    const k = (p.email || p.nameEN || '').toLowerCase(); if (seen.has(k)) continue; seen.add(k);
    out.push({ name: p.nameEN || p.nameAR, email: (p.email || '').trim(), phone: p.phone || '', role: p.roleEN || '', on: true });
  }
  return out;
}
const rvOn = (gr) => gr.to.filter((t) => t.on);
const rvPages = (gr) => `pages ${gr.pages[0]}–${gr.pages[1]}`;
const rvDue = (r) => (r.deadline ? new Date(r.deadline + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : 'as soon as possible');
const rvFile = (r, gr) => `${r.title.split('·')[0].trim()} – review ${gr.label}.pdf`.replace(/[\\/:*?"<>|]/g, '-');
function rvMail(r, gr) {
  const names = rvOn(gr).map((t) => t.name.split(' ')[0]).join(', ');
  const subject = `For your review: ${r.what}, ${gr.label} – reply by ${rvDue(r)}`;
  const body = `Dear ${names || 'colleagues'},

Attached are the ${r.what} for ${gr.label} (${rvPages(gr)} of the full proof), for your review before printing.

Please check every photo and every name:
• Is each student in the right class, with the right photo?
• Is any student missing, or there who should not be?
• Is any name spelt wrong?
• Is any photo one that should not be used?

Reply to all by ${rvDue(r)}:
• “All good”, or
• the problems, with the page number and the student or photo.
${r.fullLink ? `\nThe whole yearbook is here, in case a student appears in another class's pages: ${r.fullLink}\n` : ''}
This goes to print straight after, so a quick reply helps a lot. Thank you!

Kind regards,
${db.prefs.myName || ''}`;
  return { to: rvOn(gr).map((t) => t.email).filter(Boolean).join(','), subject, body };
}
const rvWa = (r, gr) => `Hello! I've just emailed you the ${r.what} for ${gr.label} to check before printing. Could you look at the photos and names and reply “all good” or tell me what to fix, by ${rvDue(r)}? Thank you 🙏`;
function rvDesigner(r) {
  const xs = r.groups.filter((g) => g.status === 'issues' && g.notes.trim());
  return `Dear designer,

Below are the corrections from the class teachers for the ${r.title}. Please replace or remove as listed, then send the updated proof.

${xs.map((g) => `${g.label} (${rvPages(g)}):\n${g.notes.trim()}`).join('\n\n')}

Photos to replace with are in the shared folder.

Thank you,
${db.prefs.myName || ''}`;
}
let pdfLibP;
function loadPdfLib() {
  return (pdfLibP ||= new Promise((ok, no) => { if (window.PDFLib) return ok(window.PDFLib); const s = document.createElement('script'); s.src = 'vendor/pdf-lib.min.js'; s.onload = () => ok(window.PDFLib); s.onerror = () => { pdfLibP = null; no(new Error('Could not load the PDF tool (offline?)')); }; document.head.append(s); }));
}
const RV_PACKS = new Map(); // review id → { name, size, src: PDFDocument, packs: Map(groupId → Blob) }
async function rvPack(r, gr) {
  const P = RV_PACKS.get(r.id); if (!P) throw new Error('Choose the full proof PDF first');
  if (P.packs.has(gr.id)) return P.packs.get(gr.id);
  const { PDFDocument, StandardFonts, rgb } = await loadPdfLib();
  const out = await PDFDocument.create();
  const [w, h] = (() => { const p = P.src.getPage(gr.pages[0] - 1); const s = p.getSize(); return [s.width, s.height]; })();
  const cover = out.addPage([w, h]);
  const f = await out.embedFont(StandardFonts.Helvetica), fb = await out.embedFont(StandardFonts.HelveticaBold);
  const safe = (s) => String(s || '').replace(/[^\x20-\x7E -ÿ]/g, '').trim();
  const sz = Math.max(14, Math.round(w / 34)); let y = h - sz * 4;
  const line = (t, font = f, k = 1, color = rgb(0.13, 0.13, 0.13)) => { cover.drawText(safe(t), { x: sz * 2.5, y, size: sz * k, font, color, maxWidth: w - sz * 5 }); y -= sz * k * 1.7; };
  line('FOR REVIEW BEFORE PRINTING', fb, 1.5, rgb(0.54, 0.08, 0.22));
  line(r.title); y -= sz * 0.5;
  line(gr.label, fb, 2.2); line(`${rvPages(gr)} of the full proof`); y -= sz * 0.5;
  line('For review by:', fb);
  rvOn(gr).forEach((t) => line('   ' + (t.name || t.email)));
  y -= sz * 0.5;
  line(`Please reply by ${rvDue(r)}: "All good", or the page and what to fix.`, f, 0.9);
  line('Check: right class, right photo, nobody missing, names spelt right.', f, 0.9);
  const idx = []; for (let i = gr.pages[0]; i <= gr.pages[1]; i++) idx.push(i - 1);
  (await out.copyPages(P.src, idx)).forEach((p) => out.addPage(p));
  const blob = new Blob([await out.save()], { type: 'application/pdf' });
  P.packs.set(gr.id, blob);
  return blob;
}
async function rvSave(r, gr) {
  const blob = await rvPack(r, gr); const file = new File([blob], rvFile(r, gr), { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function reviewsView() {
  const v = show('Review rounds', '#/hub/content', `
    <div class="hint" style="margin-bottom:8px">Send pages to the people who must check them (e.g. yearbook class pages to their homeroom teachers), remind on WhatsApp, track who replied, and give the designer one list of fixes. The PDF is split on this device; nothing is uploaded.</div>
    <div class="list">${db.reviews.map((r) => { const c = (s) => r.groups.filter((g) => g.status === s).length; return `<a class="item" href="#/review/${r.id}"><div class="main"><div class="t">${esc(r.title)}</div><div class="s">${r.groups.length} packs · ${c('ok')} all good · ${c('issues')} with issues · ${c('sent')} waiting · ${c('todo')} not sent${r.deadline ? ' · due ' + esc(r.deadline) : ''}</div></div><span class="chev">›</span></a>`; }).join('') || '<div class="hint">None yet.</div>'}</div>
    <button class="btn primary" id="yb" style="width:100%;margin-top:10px">+ Yearbook 2025–26 proof (class pages already mapped)</button>`);
  $('#yb', v).onclick = () => { const r = rvNew(YB2526); db.reviews.unshift(r); save(); go('#/review/' + r.id); };
}
function reviewView(id) {
  const r = db.reviews.find((x) => x.id === id); if (!r) return location.replace('#/reviews');
  if (!db.lists.length) toast('No people lists on this phone yet: add the staff list with classes (Settings → People lists)', 6000);
  for (const g of r.groups) if (!g.filled) { const m = rvMatch(g); if (m.length) { g.to = m; g.filled = true; } }
  save();
  const P = RV_PACKS.get(r.id);
  const cnt = (s) => r.groups.filter((g) => g.status === s).length;
  const v = show(r.title, '#/reviews', `
    <div class="card">
      <label>Reply by</label><input type="date" data-k="deadline">
      <label>Link to the whole proof (optional, for teachers to look for students in other classes)</label><input type="url" data-k="fullLink" placeholder="Drive link shared with the teachers">
      <label>Designer's email</label><input type="email" data-k="designer">
      <label>Full proof PDF (stays on this device)</label>
      <input type="file" id="pdf" accept="application/pdf">
      <div class="hint" id="pdfS">${P ? `Loaded: ${esc(P.name)} · ${P.src.getPageCount()} pages` : 'Choose the proof to make the class packs (e.g. TBZ_Yearbook 26_Final proof2.pdf).'}</div>
    </div>
    <div class="hint" style="margin:8px 0">${cnt('ok')} all good · ${cnt('issues')} issues · ${cnt('sent')} waiting · ${cnt('todo')} not sent · ${cnt('fixed')} sent to designer</div>
    ${cnt('issues') ? '<button class="btn primary" id="dz" style="width:100%;margin-bottom:8px">✉ Send the designer the list of fixes</button>' : ''}
    <div id="gs"></div>`);
  bind(v, r);
  $('#pdf', v).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    $('#pdfS', v).textContent = 'Opening… (a big file takes a moment)';
    try {
      const { PDFDocument } = await loadPdfLib();
      const src = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
      RV_PACKS.set(r.id, { name: f.name, src, packs: new Map() });
      const n = src.getPageCount();
      $('#pdfS', v).textContent = `Loaded: ${f.name} · ${n} pages${r.total && n !== r.total ? ` ⚠ expected ${r.total}: the page map may not fit this file` : ''}`;
    } catch (err) { $('#pdfS', v).textContent = 'Could not open it: ' + err.message; }
  };
  if ($('#dz', v)) $('#dz', v).onclick = () => {
    location.href = mailHref(r.designer, `${r.title}: corrections from the class teachers`, rvDesigner(r));
    if (confirm('Mark these issues as sent to the designer?')) { r.groups.filter((g) => g.status === 'issues').forEach((g) => { g.status = 'fixed'; g.log.push({ at: Date.now(), text: 'Sent to designer' }); }); save(); route(); }
  };
  const box = $('#gs', v);
  const card = (g) => `<div class="card" data-g="${g.id}" style="margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b>${esc(g.label)}</b><span class="hint">${esc(g.school)} · ${rvPages(g)}</span></div>
      <div class="hint" style="margin:4px 0">${g.to.length ? g.to.map((t, i) => `<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-t="${i}" ${t.on ? 'checked' : ''}> ${esc(t.name)} <span style="opacity:.6">${esc(t.email || 'no email')}${t.phone ? ' · ' + esc(t.phone) : ''}</span></label>`).join('') : 'No teachers matched: add them below.'}</div>
      <div class="hint" style="margin-bottom:6px">Untick teachers who have left; add the other teacher of the level instead.</div>
      <div class="row" style="flex-wrap:wrap;gap:6px">
        <button class="btn" data-a="add">+ Teacher</button>
        <button class="btn" data-a="pack">⬇ Pack</button>
        <button class="btn" data-a="mail">✉ Email</button>
        ${rvOn(g).filter((t) => t.phone).map((t, i) => `<a class="btn" data-a="wa" data-i="${i}" href="${waHref(t.phone, rvWa(r, g))}" target="_blank">WhatsApp ${esc(t.name.split(' ')[0])}</a>`).join('')}
      </div>
      <select data-a="status" style="margin-top:6px">${RV_STATUS.map(([k, l]) => `<option value="${k}" ${g.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <textarea data-a="notes" rows="${g.status === 'issues' || g.notes ? 3 : 1}" placeholder="What they reported (page, student, photo, fix)" style="margin-top:6px">${esc(g.notes)}</textarea>
    </div>`;
  box.innerHTML = r.groups.map(card).join('');
  $$('[data-g]', box).forEach((c) => {
    const g = r.groups.find((x) => x.id === c.dataset.g);
    $$('[data-t]', c).forEach((x) => (x.onchange = () => { g.to[+x.dataset.t].on = x.checked; save(); }));
    $('[data-a=add]', c).onclick = () => {
      const q = prompt('Name or email of the teacher to add (from the people lists on this phone)'); if (!q) return;
      const ql = q.toLowerCase().trim();
      const hits = []; for (const l of db.lists) for (const p of l.people) if ([p.nameEN, p.nameAR, p.email].some((s) => String(s || '').toLowerCase().includes(ql))) hits.push(p);
      const p = hits[0];
      if (!p) { if (/@/.test(q)) { g.to.push({ name: q.trim(), email: q.trim(), phone: '', on: true }); save(); route(); } else toast('Nobody found: type their email instead'); return; }
      if (hits.length > 1 && !confirm(`Add ${p.nameEN || p.nameAR}? (${hits.length} people matched; type more of the name for another)`)) return;
      g.to.push({ name: p.nameEN || p.nameAR, email: p.email || '', phone: p.phone || '', role: p.roleEN || '', on: true }); save(); route();
    };
    $('[data-a=pack]', c).onclick = async (e) => { const b = e.target; b.disabled = true; b.textContent = 'Making…'; try { await rvSave(r, g); } catch (err) { toast(err.message, 5000); } b.disabled = false; b.textContent = '⬇ Pack'; };
    $('[data-a=mail]', c).onclick = () => {
      if (!rvOn(g).length) return toast('Choose at least one teacher');
      const m = rvMail(r, g);
      if (!RV_PACKS.get(r.id)) toast('Remember to attach the pack (⬇ Pack) to this email', 5000);
      location.href = mailHref(m.to, m.subject, m.body);
      if (g.status === 'todo') { g.status = 'sent'; g.sentAt = Date.now(); g.log.push({ at: Date.now(), text: 'Email opened to ' + m.to }); save(); setTimeout(route, 800); }
    };
    $$('[data-a=wa]', c).forEach((a) => a.addEventListener('click', () => { g.log.push({ at: Date.now(), text: 'WhatsApp reminder' }); save(); }));
    $('[data-a=status]', c).onchange = (e) => { g.status = e.target.value; g.log.push({ at: Date.now(), text: 'Status: ' + e.target.value }); save(); route(); };
    $('[data-a=notes]', c).oninput = (e) => { g.notes = e.target.value; if (g.notes.trim() && ['todo', 'sent', 'ok'].includes(g.status)) g.status = 'issues'; save(); };
  });
}

const VERSIONS = [
  { v: '3.9', date: '2026-12-11', notes: ['⟳ Refresh everything on Home: one tap pulls the newest app work from your Drive, reloads every linked staff and student list, syncs the Master Register and the inbox, and sends anything waiting (certificates, contacts, capture log). It also runs by itself when the app opens and when you are back online', 'Status list under it, one line per source: ✓ up to date (when), ⚠ using the copy on this device (why, and what to do), ✗ failed. A device that is not linked to Drive yet says so, with a button to link it', 'The Home button shows an amber or red dot when something is not up to date'] },
  { v: '3.8', date: '2026-12-11', notes: ['No navy gaps: shots run straight into each other (split screens touch, the cut-out sweep has no panel). The navy dip is now off unless you switch it on', 'Sound: the first draft uses the videos’ own sound (the singing, the crowd), carried on under the photos after each clip. Or Both (with your song, dipping while a clip sings or speaks) or Song only. 🔇 mutes one clip. The draft now plays with this sound', '🥁 Find the beat: reads the song’s tempo and loud and quiet parts; cuts land on the beat, photos hold longer in quiet parts and move quicker in loud parts', '🎬 Use the sound of a video in this batch as the song (for example the operetta clip)'] },
  { v: '3.7', date: '2026-12-11', notes: ['First draft chooses on quality: photos and videos are scored on one scale (sharpness, steadiness, light, resolution), weak or shaky ones and clips under 1.5 s are left out, and videos take at most about half the reel. It says how many videos it used', 'Split screen: when a moment has 3 good sideways photos they stack in three bands that slide in one after another; upright ones become a quick burst. Three sideways photos in a row are stacked too. Tap a photo → “Split screen with the next photos”, or split a stack back', 'Framing per shot: ↻ Rotate a picture that came in sideways, and Fill (crop to vertical) or Whole (all of it over the blurred copy). Sideways photos start as Whole'] },
  { v: '3.6', date: '2026-12-11', notes: ['Reel editor: tap any shot to move it earlier or later (even into the next section), send it to another section, make it longer or shorter, slide a video moment’s start, swap to its next best moment, watch it, turn a photo into a quick burst, play the draft from there, or remove it', 'Each section has 🔀 Mix photos & videos (opens on a video, then two photos, a video…) and 🕑 By time; the first draft is mixed this way already', 'Every shot shows its length on the strip'] },
  { v: '3.5', date: '2026-12-11', notes: ['Reel draft now includes the videos: every video gets its best moment (up to 14 video moments), photos fill the rest. A video the phone cannot measure still goes in, from about a third of the way through', 'Fills the vertical 9:16 screen: sideways photos and videos are cropped to fill, the Instagram way. Switch to “Show whole” under Style if a shot loses too much'] },
  { v: '3.4', date: '2026-12-11', notes: ['Reel maker: “✨ Build a first draft for me” makes ONE reel: the best photo of each look-alike group (quick bursts of 3 from big groups) and the best moment of each video, in the order they were taken, split into the sections', '⚡ Energy style: photos zoom in and out and pan, pushes, zoom punches and white flashes between shots, and a student cut-out sweeps across between sections. Calm (crossfades) and Cuts only are there too', 'Make… now starts with “🎬 One reel from this batch”; the old option is renamed “separate short videos” so it is not confused with the reel', 'Photos added now keep the time they were taken (from the photo itself), so the draft follows the day'] },
  { v: '3.3', date: '2026-12-11', notes: ['Photo batch: add in rounds. Each “Add photos & videos” joins the same batch; anything already added (same file) is skipped, so rounds can overlap'] },
  { v: '3.2', date: '2026-12-11', notes: ['Reel maker: in a photo batch tap “🎬 Make a Reel”. Sections (Preparing, Bus, Operetta, Ardha, Choir, Teachers; rename, add or reorder), Arabic and English captions per section', '“✨ Find best moments” looks through every video for the sharpest, steadiest few seconds and offers the top 3 of each; ★ marks the best. Photos come by look-alike group in the order they were taken, with a badge when below full HD', 'Draft preview plays on the phone; “Make the reel in high quality” builds 1080×1920 frame by frame with your song (from an audio file or the sound of a video)', 'Cover: cut-outs of students (in Photos, touch and hold → Copy, then Paste cut-out) on one colour, with the title on a navy gradient; save it as a PNG for the Reel cover'] },
  { v: '3.1', date: '2026-12-10', notes: ['High-quality video: Make now builds the video frame by frame (sharp 1080×1920, steady 30 fps, about 20 Mbps, no dropped frames) in the background. Keep using the app; a bar at the bottom shows progress and turns into “Video ready”', 'If you leave the app or lock the phone, iPhone pauses it; it carries on when you come back. Allow notifications to get “Video ready” (Home Screen app only)', 'The quick, real-time export stays under More options and now records at twice the bitrate'] },
  { v: '3.0', date: '2026-12-10', notes: ['Best quality: “Text only (PNG)” is now next to Make on every story. Post the video from Photos untouched, then put the text on top', 'Copy overlay copies just the text, so it pastes into an Instagram story as a sticker you drag into place. Save gives the full-screen version that lines up by itself in Edits', 'Event page: “Text overlays for all stories” saves every story’s overlay to Photos in one go, numbered in order'] },
  { v: '2.9', date: '2026-12-10', notes: ['Clip panel under the preview: tap 5 s, 10 s, 15 s, 30 s or All for the length, slide Start to pick the part you want, or play, pause and tap “Start from here”', 'Sound: Original, Quieter or No sound (the preview plays what the file will have)', 'Framing: Up / down and Zoom sliders, or drag the preview; Centre resets. A vertical clip can also move up or down; the gap is filled with a soft blurred copy', 'Animate text: switch it off for any story (or for the whole event on the event page) and the text stays still'] },
  { v: '2.8', date: '2026-12-10', notes: ['Videos: “Video from Photos” opens your library with videos only; “Camera: photo or video” lets you switch between photo and video', 'Smooth text on video: clips of 5 seconds or more fade the text in over 1 second, keep it 3 seconds or more, and fade it out over the last second. Shorter clips show the text still, with no animation'] },
  { v: '2.7', date: '2026-12-10', notes: ['Event page: “For all stories in this event”. Tick Simple Instagram look (your choice: iPhone font, white boxes with square corners, centred, Arabic first, bottom). Untick the title line, Arabic, English or the logo once and it applies to every story', 'Open a story, add the photo, Make: the team’s text goes straight on, nothing to remove'] },
  { v: '2.6.1', date: '2026-12-10', notes: ['Instagram style taken off until you approve a look; stories use the TBZ design again. Post later reminders stay'] },
  { v: '2.6', date: '2026-12-10', notes: ['Instagram style for quick coverage: on any story, tap “Instagram + TBZ logo” or “Instagram basic”. Your photo or video, the team’s text in white Instagram boxes (Arabic and English apart), inside the safe zone. No titles, gradients or animation. “TBZ design” goes back to the branded look', 'Post later: pick a time and tap Remind me; your Calendar alerts you “Post: …” at that time. Due posts show at the top of the home screen. You post in Instagram yourself, then tap ✅ Posted'] },
  { v: '2.5', date: '2026-12-09', notes: ['Claude launches plays itself: when an email starts work with several steps, the scans make the key-work item, its steps and the drafts, and do Claude’s steps (e.g. compile from Drive)', '“Claude asks” on the home screen: the few points only you can decide, with one-tap choices or your own answer (speak or type). Saved at once; Claude acts within the hour'] },
  { v: '2.4', date: '2026-12-09', notes: ['Plans: a message that needs several steps becomes key work with its steps, each with an owner (me, Claude or someone else) and a date. Inbox → “It needs several steps (a plan)”', 'On any key-work item: tick steps as you go, add a step, or hand one to Claude with 🤖. Saved at once', 'Lists show how far each plan is and the next step', 'With an OpenAI key, the steps are suggested from the email; without it, from your note (one step per line, start with “Claude:” or a name to set the owner) or the matching playbook'] },
  { v: '2.3', date: '2026-12-09', notes: ['Your choices act at once. “It needs a reply” and “It’s unclear” open the drafted reply straight away: from your note and the matching playbook, or written in full by ChatGPT in seconds if an OpenAI key is set in Settings', '“Rewrite it” on a reply rewrites it on the spot (with the key); without it, edit the text yourself or Claude rewrites it within the hour', 'Updates you add to a project show on that project at once', 'Only “Hand to Claude” waits for Claude (within the hour)'] },
  { v: '2.2', date: '2026-12-09', notes: ['“Open in Gmail” opens the Gmail app on the iPhone (the subject is copied: tap Search in Gmail and paste) and the email itself in Gmail on the web on a computer. Emails forwarded from Outlook also offer “Open Outlook”'] },
  { v: '2.1', date: '2026-12-09', notes: ['Key work and flow are now apart. Home shows your key work (projects and deliverables) first; emails, messages, replies and quick checks sit in one Flow screen you clear two or three times a day', 'An email is a trigger, not a task: open a message to read all of it, then choose what it needs. A reply (Claude drafts it), an update to something you already have, new work, a question back, a reminder on a day, a task only you can do, or nothing. Each choice says what it does', 'Needs the people feed v12 for whole messages and for Claude to draft replies'] },
  { v: '2.0', date: '2026-12-09', notes: ['Home starts with Decide: the replies Claude has drafted for you and the tasks to decide, by priority (P1 today, P2 this week, P3 schedule, P4 later or drop), each with why it matters, what breaks if not done, who and the best time', 'Replies ready: check the draft, edit it if you like, tap “Copy & open Outlook”, then Reply all and paste. Mark it Sent, ask for a change, or say it is not needed; Claude learns from each', 'Each task has one-tap decisions: I’ll do it, Hand to Claude, Needs someone else, Not mine (redirect), Done, Drop. Speak or type a note; change a priority you disagree with', 'Playbooks: how each kind of request is answered (e.g. a filming request at the school). Your corrections are added as lessons', 'Needs the people feed v12 (setup doc in Drive) for replies and playbooks; tasks work with v11'] },
  { v: '1.30', date: '2026-12-09', notes: ['Updates arrive by themselves: the app checks for a new version each time you come back to it and reloads into it (no more being stuck on an older version)', 'Version history (tap the version number on Home) has “Check for an update now”'] },
  { v: '1.29', date: '2026-12-09', notes: ['Photo pickup (School services → 🖼 Photo pickup): choose a class, tap a student, and see their Pret-a-Portrait sitting code with a link to the sitting', 'One tap drafts the WhatsApp or email to the parent (English and Arabic): open the sitting, verify the email, order with the right name and grade, wait for the SMS, collect and sign at reception', 'Marks per student: steps sent, order arrived, collected. Load the sitting list from Drive (the CSV in the Claude work folder, or the company sheet as .xlsx)'] },
  { v: '1.28', date: '2026-12-07', notes: ['Plan today (Tasks → ☀️ Plan today): one card per open task. Swipe right = Do today, left = Schedule another day, up = Delegate (pick the person, the hand-over message is drafted), down = Skip (one tap for why)', 'A task moved to a later day for the second time asks what is holding it: on me → it goes into today’s Do list; on someone else → a follow-up message to them is drafted and logged', 'Each task keeps its moves and reasons, shown on the task and on its card'] },
  { v: '1.27', date: '2026-12-07', notes: ['Same on all your devices: the home-screen app, Safari and your laptop now share one copy of your work, kept in your Drive next to the Master Register. Each device loads it when it opens and saves your changes a few seconds later; if two devices changed things at once, they are merged', 'On a new device, paste the feed link once in My work → Drive card', 'Stays on each device only: the AI key, photos in the sorter, parent emails from photo rosters, signatures and fonts', 'Needs the people feed v11 (setup doc)'] },
  { v: '1.26', date: '2026-12-07', notes: ['Master Register: one Google Sheet in Drive (Claude work folder) now holds activities, requests, their files, open points, tasks and approvals. My work → Sync now brings in what is already in Drive (National Day 2026 is there: 5 requests with their PRF, SOW and form) and sends your changes back; after that it syncs quietly as you move around the app', 'Each request shows its files in Drive (folder, PRF, SOW, form, plans), whoever made them', 'Make PRF / SOW: asking again gives back the same file instead of a second copy', 'Needs the people feed v10 (setup doc). If the feed isn’t linked on this phone yet, paste its link (…/exec?key=…) right in the Master Register card'] },
  { v: '1.25', date: '2026-12-07', notes: ['PUE Student Affairs (SACE) requests: Fundraising (RACA charity, signed form, online application, monthly review), Trip or visitor activity (local 3 months, activity 2 months, conference 6 months, international by the last Thursday of May), Partnership or sponsorship (fitness check, Director and PUE approval, Gold/Silver/Bronze packs), and PUE Theatre booking. Fundraising and trips have their form checklists, so missing answers go to the staff lead in one email. Templates are in Drive › 03 Templates › SACE'] },
  { v: '1.24', date: '2026-12-07', notes: ['Food & hospitality now follows Workflow 5: ask QF Hospitality for the menu and latest form, details from the event owner (1–2 days), cost account from Finance, Director approval, signed form at least 5 working days before, Hospitality confirmation', 'Form checklist on a request: every box the form needs, what is already known, and who provides the rest. Standard answers (name, department, approver) are remembered. “Ask for the missing” puts them under To clarify, ready to email each person. Fill empty boxes from emails with ChatGPT (copy & paste). Forms without fillable boxes: add the boxes yourself'] },
  { v: '1.23', date: '2026-12-07', notes: ['Review rounds (Content & publications → ✅ Review rounds): the Yearbook 2025–26 proof is already mapped class by class (PS3 to Grade 5, Grades 6–7). Choose the proof PDF and each class pair gets its own pack (a “For review by” page + its class pages), split on this phone. The homeroom teachers come from your staff list with classes; untick who has left and add the other teacher of the level. Email (attach the pack), WhatsApp reminder, status per class, and one list of fixes for the designer', 'Purchases: Drive folders are now named TBZP_, TBZM_ or TBZA_ (both schools) + the title, in Procurement Requests 2026-2027; each PRF item has a Remarks / justification line, which ChatGPT can fill too'] },
  { v: '1.22', date: '2026-12-07', notes: ['Inbox: “look again (last 3 days)” under Check now re-reads recent Gmail, and Check now says how many emails it found'] },
  { v: '1.21', date: '2026-12-07', notes: ['Inbox (home → 📥 Inbox): new emails from your work Gmail, including Outlook mail forwarded to it, Teams and Drive notifications, plus anything you send from the iPhone “Send to TBZ” shortcut (WhatsApp messages, call transcripts, links). Each one: the app suggests task, request, event, review… and files it with one tap, or Later, or done. Unclear subjects become a quick “Review” task for today', 'AI: Gemini is now the default (Copilot or ChatGPT in Settings → AI assistant). ChatGPT is not approved for school data', 'Needs the Google script v9'] },
  { v: '1.20', date: '2026-12-07', notes: ['Photo triage (home → 📸 Photo triage): bring in the day’s photos, the app splits them into sets by the time they were taken, and walks you through each set: one event? → Primary or Middle → name → upload to Drive (folder like 2026.12.07_TBZP_Science fair) → checked in Drive → make content? → posted, scheduled (date optional) or later', 'When every file is confirmed in Drive it says “safe to delete”, and Mark in Photos runs a shortcut that puts exactly that set in the album “✅ Uploaded – safe to delete”, for you to delete from. The app never deletes anything', 'Needs the Google script v8 (it checks file names and sizes in Drive)'] },
  { v: '1.19', date: '2026-12-07', notes: ['Forward from WhatsApp: a “Send to TBZ PR” shortcut in the Share menu saves the photos to the PR Inbox – Athar or – Inspired album (set-up steps in the Photo sorter)', 'Batches know Athar (Primary) and Inspired (Middle); paste the teacher’s message in one tap', 'Upload a batch to Drive in a folder named like 2026.11.07_TBZP_Event name, all or only the picks (feed v7); set your Primary and Middle photo folders in Settings'] },
  { v: '1.18', date: '2026-12-07', notes: ['Photo sorter (Content & publications, and “Photos received” in each event): add the photos and videos you received on WhatsApp, from parents or Instagram; they are grouped by how they look, duplicates hidden, the sharpest of each group starred. All on this phone: nothing is uploaded', 'Pick for a carousel (up to 20), stories, posts or reels by tapping, or ✨ Auto-pick; then Make: the pieces appear in the event with the photos already in, and the WhatsApp message ready for ✨ to write the text', 'Save the picks to Photos in one go'] },
  { v: '1.17', date: '2026-12-07', notes: ['Stories by voice: in an event, “Describe it → stories”: say what happens (or happened), pick how many (1, 3, 5, 8, 10, 15) and, if you like, one part to focus on; the stories come back with Arabic and English text, caption and what to film', 'In each story: “Say what happened” at the top writes the text for that story; in a carousel, “Say what it is about” writes all the slides (3, 5, 7 or 10)', 'Without an event: Social posts → “Describe it → several pieces”', '🎤 Speak English / تحدّث بالعربية buttons where the phone allows it (the keyboard microphone always works)', 'One tap “Paste the answer” after ChatGPT, no long-press; or add an OpenAI key in Settings and the text comes straight back'] },
  { v: '1.16', date: '2026-12-06', notes: ['Laptop: a wider layout with three columns on big screens', 'Move to another device (Settings): save everything to a file, load it on your laptop or another phone and carry on'] },
  { v: '1.15', date: '2026-12-06', notes: ['Home is simpler: one box for whatever is on your mind, a Today list of what to act on, and six areas (My work, Calendar & events, Content & publications, Relations & community, Procurement & stock, School services). Each screen now lives in one area only, and Back takes you to it', 'Capture: type or dictate; the app suggests what it is (task, request, event, post idea, opportunity, occasion, a win to cheer, or just a note) and files it in the right place with one tap. Several lines can be saved at once, or sorted with ChatGPT', 'Capture log: everything you noted and what became of it (open, done, closed, posted…); notes can be turned into a task or request later. Kept in a Google Sheet in your Drive (feed v6), with a Today tab of actionables'] },
  { v: '1.14', date: '2026-12-06', notes: ['Calendar: the 40 events of 2026–27 and the term dates (breaks, exams, PD days) are now built in, no import needed; month view with priorities, posts, holidays and exams; flags for back-to-back events, busy weeks and events during exams or breaks', 'Event priority (high, medium, low) and clash warnings on each event', 'Content planner: idea → planned → in production (checklist per format) → ready → scheduled → posted, with consent checks, captions in English and Arabic (with ChatGPT), make it in the studio, and the standard posts for each event (save the date, day-of stories, highlights, reel, cross-post)', 'Content planner follows the TBZ Content Calendar sheet: import the Idea Bank and calendar tabs, copy rows or a CSV back into the sheet'] },
  { v: '1.13', date: '2026-12-06', notes: ['Community: a register of students, staff, parents and alumni with talents and successes beyond school (athletes, artists, competitors, public figures), with permission to celebrate publicly', 'Achievements and competitions: good-luck messages before, congratulations after, a post or newsletter entry (only with permission and media consent) and a certificate', 'Occasions: weddings, new babies, family graduations, Hajj, new joiners, farewells, get-well and condolences, with a bilingual message and gestures (card, flowers, gift from stock, visit)', 'Communicate lists the messages to send'] },
  { v: '1.12', date: '2026-12-06', notes: ['Communicate on the home page: focal persons to ask for, focals to brief, points to clarify, photos to collect and entries to ask for, each with the people and a drafted email', 'Year events from the calendars: owner (Primary or Middle leadership), focal person, and a prep pack per event (PRF & SOW, approval, food, media coverage, social posts); a task when an event in the next 60 days has no focal', 'Official school photography: import the company roster (student ID, sitting ID, parent email, status), photos-ready and collect-at-reception notices, reminders for packs not collected, a reception desk with signature, and a collection log', 'Projects: Annual Report 2026–27, Yearbook 2026–27, Primary monthly letter, Middle newsletter, photography and video, social media, alumni and legacy, partnerships, corporate gifts, PR store, with requirements, milestones and entry counts', 'Stock by category: corporate gifts (who received what) and PR store (prices and sales)', 'PRF: the Director’s approval can be an email (or DocuSign)'] },
  { v: '1.11', date: '2026-12-06', notes: ['Version history: the version on the home page, and what changed in each update', 'School photos: photo days by class, parent notices in English and Arabic (uniform, time, make-up day), tick who was photographed, absentees and retakes, notes for parents of absent students, photos-sent tracking', 'Imports can now also add tasks to Tasks & notes'] },
  { v: '1.10', date: '2026-12-05', notes: ['To clarify: open points on each request (section or item, and who must answer)', 'Reminder emails list the open points; one email per person across requests', 'Import prepared requests from a file (Settings)'] },
  { v: '1.9', date: '2026-12-05', notes: ['Requests: start a new event or supplier and come back to the request', 'Bring in information from pasted text, Word/Excel files, Gmail and Drive; keep or skip; fill with ChatGPT and review field by field', 'Create the SOW and PRF from the master templates'] },
  { v: '1.8', date: '2026-12-05', notes: ['My work: request tracker with the reminder ladder', 'Procurement and stock, stories inbox and PUE Edunation, staff story form', 'Original certificate designs'] },
  { v: '1.7', date: '2026-12-05', notes: ['Certificates: TBZ/QF design, campaigns, PDF and register', 'External relations register'] },
  { v: '1.6', date: '2026-12-05', notes: ['Media consent badges, posts blocked without consent, consent by class, parent reminders', 'Privacy mode: no people lists kept on the phone'] },
  { v: '1.5', date: '2026-12-05', notes: ["Story screen: pick who is in the clip from the student and staff lists"] },
  { v: '1.4', date: '2026-12-05', notes: ['People lists linked to a Google Sheet, daily refresh, offline copy, save to Files'] },
  { v: '1.3', date: '2026-12-05', notes: ['External engagement and Tasks & notes: routing, focal people, voice capture, ChatGPT sorting'] },
  { v: '1.2', date: '2026-12-05', notes: ['QF panel animation, quick create (story, reel, post, carousel), people lists'] },
  { v: '1.1', date: '2026-12-05', notes: ['iPhone app look, official brand element, video loading fixes and time limits'] },
  { v: '1.0', date: '2026-12-05', notes: ['PR Portal: events, ChatGPT plans, stories, looks, Back/Home'] },
  { v: '0.1', date: '2026-12-05', notes: ['Story Studio: on-brand Instagram stories on iPhone'] },
];
const APP_VERSION = VERSIONS[0].v;
const verBadge = () => `<a href="#/versions" id="verBadge" style="margin-left:auto;text-align:right;text-decoration:none;font-size:13px;color:var(--text2);line-height:1.3">v${APP_VERSION}<br>${fmtDay(new Date(VERSIONS[0].date + 'T12:00').getTime())} ›</a>`;
function whatsNew() {
  if (db.prefs.seenVersion === APP_VERSION) return '';
  const first = !db.prefs.seenVersion && !db.events.some((e) => !e.quick) && !(db.requests || []).length;
  if (first) { db.prefs.seenVersion = APP_VERSION; save(); return ''; }
  return `<div class="card" id="whatsNew"><div class="label">Updated to v${APP_VERSION}</div><div class="hint" style="margin:4px 0 6px">${VERSIONS[0].notes.map((n) => '• ' + esc(n)).join('<br>')}</div>
    <div class="row"><a class="btn" href="#/versions">All versions</a><button class="btn primary" id="seenVer">Got it</button></div></div>`;
}
function versionsView() {
  db.prefs.seenVersion = APP_VERSION; save();
  show('Version history', '#/', `<div class="hint">This phone is on <b>v${APP_VERSION}</b>, updated ${esc(VERSIONS[0].date)}. The app updates itself when you open it online.</div>
    <button class="btn" id="upNow" style="width:100%;margin-top:8px">Check for an update now</button>
    ${VERSIONS.map((x, i) => `<h3>v${esc(x.v)} · ${esc(x.date)}${i === 0 ? ' · current' : ''}</h3><div class="card"><div class="hint" style="margin:0">${x.notes.map((n) => '• ' + esc(n)).join('<br>')}</div></div>`).join('')}`);
  $('#upNow').onclick = async () => {
    toast('Checking…');
    try {
      const t = await (await fetch('app.js?check=' + Date.now(), { cache: 'no-store' })).text(), m = t.match(/\{ v: '([\d.]+)'/);
      if (m && m[1] === APP_VERSION) return toast('You are on the latest version (v' + APP_VERSION + ')');
      for (const r of (await navigator.serviceWorker?.getRegistrations?.()) || []) await r.update().catch(() => {});
      for (const k of (await caches?.keys?.()) || []) await caches.delete(k);
      toast('Updating to v' + (m ? m[1] : 'latest') + '…'); setTimeout(() => location.reload(), 600);
    } catch { toast('Could not reach the site. Try again when online.'); }
  };
}

// ---------- school photos: photo days, by class ----------
// Who has been photographed, who was absent, who needs a retake, and what parents were told.
// Names come from the people lists; nothing about parents is stored. Notices are copied and sent through the usual school channels.
db.shoots ||= [];
const UNIFORMS = { school: ['School uniform', 'الزي المدرسي'], sports: ['Sports uniform', 'الزي الرياضي'], national: ['National dress', 'اللباس الوطني'], other: ['As advised', 'حسب التعليمات'] };
const PH_ST = { done: ['✓ Photographed', 'ok'], absent: ['Absent', 'bad'], retake: ['Retake', 'warn'], excused: ['Not needed', 'warn'] };
const newShoot = (o = {}) => ({ id: uid('ph'), name: '', company: '', contact: '', makeup: '', makeupTime: '', notes: '', classes: {}, st: {}, created: Date.now(), ...o });
const shootById = (id) => db.shoots.find((s) => s.id === id);
const phClass = (p) => [p.grade, p.section].filter(Boolean).join(' ').trim() || 'No class';
function shootGroups() {
  const g = new Map();
  for (const l of db.lists) {
    const staff = listKind(l) !== 'students';
    for (const p of l.people) { const k = staff ? 'Staff' : phClass(p); if (!g.has(k)) g.set(k, []); g.get(k).push(p); }
  }
  const nat = (a, b) => (a === 'Staff') - (b === 'Staff') || a.localeCompare(b, 'en', { numeric: true });
  return new Map([...g.entries()].sort((a, b) => nat(a[0], b[0])));
}
const shootClass = (s, k) => (s.classes[k] ||= { date: '', time: '', uniform: 'school', place: '', noticeAt: 0, reminderAt: 0, proofs: false, sent: false, extra: [] });
function classPeople(s, k, groups = shootGroups()) { return [...(groups.get(k) || []), ...shootClass(s, k).extra]; }
function classCount(s, k, groups) {
  const ppl = classPeople(s, k, groups), c = { total: ppl.length, done: 0, absent: 0, retake: 0, excused: 0, todo: 0 };
  for (const p of ppl) { const x = s.st[p.id]?.s; if (x) c[x]++; else c.todo++; }
  return c;
}
const dayText = (iso, lang = 'en') => (iso ? new Date(iso + 'T12:00').toLocaleDateString(lang === 'ar' ? 'ar-QA' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : (lang === 'ar' ? '(التاريخ)' : '(date)'));
function noticeText(s, k, { reminder = false } = {}) {
  const c = shootClass(s, k), u = UNIFORMS[c.uniform] || UNIFORMS.school, staff = k === 'Staff';
  const mk = s.makeup ? ` If your child is absent that day, the make-up session is on ${dayText(s.makeup)}${s.makeupTime ? ' at ' + s.makeupTime : ''}. Children photographed later cannot normally be added to the class group photo.` : '';
  const mkA = s.makeup ? ` في حال غياب الطالب، سيكون التصوير التعويضي يوم ${dayText(s.makeup, 'ar')}${s.makeupTime ? ' الساعة ' + s.makeupTime : ''}، ولا يمكن عادةً إضافة الطلاب المصوَّرين لاحقًا إلى صورة الصف الجماعية.` : '';
  if (staff) return `${reminder ? 'Reminder: ' : ''}Staff photos${s.name ? ' (' + s.name + ')' : ''} are on ${dayText(c.date)}${c.time ? ' at ' + c.time : ''}${c.place ? ', ' + c.place : ''}. Please come in ${u[0].toLowerCase()}.`;
  return `${reminder ? 'Reminder · تذكير\n\n' : ''}Dear Parents of ${k},\nThe school photo session for ${k} is on ${dayText(c.date)}${c.time ? ' at ' + c.time : ''}. Please make sure your child comes to school in their ${u[0].toLowerCase()}, neat and ready for the photo.${mk}\nThank you,\nTariq Bin Ziad School\n\nأولياء أمور طلاب ${k} الكرام،\nموعد التصوير المدرسي لصف ${k} يوم ${dayText(c.date, 'ar')}${c.time ? ' الساعة ' + c.time : ''}. يرجى الحرص على حضور الطالب بـ${u[1]} وبمظهر مرتب.${mkA}\nشكرًا لكم،\nمدرسة طارق بن زياد`;
}
function absentText(s, k, p) {
  const c = shootClass(s, k), u = UNIFORMS[c.uniform] || UNIFORMS.school, x = s.st[p.id] || {}, n = p.nameEN || p.nameAR || '', nA = p.nameAR || p.nameEN || '';
  const why = x.s === 'retake' ? 'needs a retake' : 'was not photographed';
  const whyA = x.s === 'retake' ? 'يحتاج إلى إعادة التصوير' : 'لم يتم تصويره';
  return `Dear Parent of ${n} (${k}),\n${n} ${why} on ${dayText(c.date)}. ${s.makeup ? `The make-up photo session is on ${dayText(s.makeup)}${s.makeupTime ? ' at ' + s.makeupTime : ''}. Please send your child in the ${u[0].toLowerCase()}. This is the last chance to be included in the class group photo.` : 'We will let you know the make-up session date.'}\nThank you,\nTariq Bin Ziad School\n\nولي أمر الطالب ${nA} (${k}) الكريم،\nالطالب ${whyA} يوم ${dayText(c.date, 'ar')}. ${s.makeup ? `موعد التصوير التعويضي يوم ${dayText(s.makeup, 'ar')}${s.makeupTime ? ' الساعة ' + s.makeupTime : ''}، يرجى إرسال الطالب بـ${u[1]}. هذه آخر فرصة للظهور في صورة الصف الجماعية.` : 'سنبلغكم بموعد التصوير التعويضي.'}\nشكرًا لكم،\nمدرسة طارق بن زياد`;
}
async function shareText(t, label) { if (navigator.share) { try { await navigator.share({ text: t }); return; } catch (e) { if (e.name === 'AbortError') return; } } toast((await copyText(t)) ? label + ' copied' : 'Could not copy'); }

function photosView() {
  const v = show('School photos', '#/hub/services', `
    <div class="hint">Photo days with the photography company: who is photographed, who was absent, and what parents were told. Names come from the people lists.</div>
    <div class="list">${db.shoots.map((s) => { const g = shootGroups(); let t = 0, d = 0, a = 0; for (const k of Object.keys(s.classes)) { const c = classCount(s, k, g); t += c.total; d += c.done; a += c.absent + c.retake; } return `<a class="item" href="#/shoot/${s.id}"><span style="font-size:22px">📷</span><div class="main"><div class="t">${esc(s.name || 'Photo day')}</div><div class="s">${esc([s.company, `${d} of ${t} done`, a && a + ' to make up'].filter(Boolean).join(' · '))}</div></div><span class="chev">›</span></a>`; }).join('') || '<div class="hint">No photo days yet.</div>'}</div>
    <button class="btn primary big" id="newShoot" style="width:100%;margin-top:10px">+ New photo day</button>
    ${db.lists.length ? '' : '<div class="hint">Link the student and staff lists in People &amp; consent first, so classes appear here.</div>'}`);
  $('#newShoot', v).onclick = () => { const s = newShoot({ name: 'School photos ' + new Date().getFullYear() }); db.shoots.push(s); save(); go('#/shoot/' + s.id); };
}
function shootView(id) {
  const s = shootById(id); if (!s) return location.replace('#/photos');
  const g = shootGroups(), keys = [...new Set([...g.keys(), ...Object.keys(s.classes)])];
  const tot = { total: 0, done: 0, absent: 0, retake: 0, todo: 0 };
  const rows = keys.map((k) => { const c = classCount(s, k, g), cl = s.classes[k]; for (const x in tot) tot[x] += c[x] || 0;
    const bits = [cl?.date ? fmtDay(new Date(cl.date + 'T12:00').getTime()) + (cl.time ? ' ' + cl.time : '') : 'no date', cl ? UNIFORMS[cl.uniform]?.[0] : '', `${c.done}/${c.total}`, c.absent && `<span style="color:var(--red)">${c.absent} absent</span>`, c.retake && `${c.retake} retake`, cl?.noticeAt ? 'notice ✓' : cl?.date ? '<span style="color:var(--red)">notice not sent</span>' : '', cl?.sent ? 'photos sent ✓' : cl?.proofs ? 'photos received' : ''].filter(Boolean).join(' · ');
    return `<a class="item" href="#/shoot/${s.id}/c/${encodeURIComponent(k)}"><div class="main"><div class="t">${esc(k)}</div><div class="s">${bits}</div></div><span class="chev">›</span></a>`; }).join('');
  const v = show(s.name || 'Photo day', '#/photos', `
    <div class="field"><div class="label">Name</div><input type="text" data-k="name">
      <div class="label" style="margin-top:8px">Photography company</div><input type="text" data-k="company">
      <div class="label" style="margin-top:8px">Company contact (phone or email)</div><input type="text" data-k="contact">
      <div class="pair" style="margin-top:8px"><div><div class="label">Make-up day</div><input type="date" data-k="makeup"></div><div><div class="label">Make-up time</div><input type="text" data-k="makeupTime" placeholder="8:00 am"></div></div></div>
    <div class="card"><div class="label">${tot.done} of ${tot.total} photographed · ${tot.absent} absent · ${tot.retake} retake · ${tot.todo} not marked</div></div>
    <h3>Classes and staff</h3><div class="list">${rows || '<div class="hint">No classes: link the people lists first.</div>'}</div>
    <div class="row" style="margin-top:10px"><button class="btn" id="mkList">Copy make-up list</button><button class="btn" id="csv">Save status (CSV)</button></div>
    <div class="field" style="margin-top:10px"><div class="label">Notes</div><textarea rows="3" data-k="notes" placeholder="Agreement, prices, delivery date for the photos…"></textarea></div>
    ${photoCollectHtml(s)}
    <button class="btn danger" id="del" style="width:100%;margin-top:14px">Delete this photo day</button>`);
  bind(v, s, () => save());
  wirePhotoCollect(v, s);
  const missed = () => keys.flatMap((k) => classPeople(s, k, g).filter((p) => ['absent', 'retake'].includes(s.st[p.id]?.s)).map((p) => ({ k, p })));
  $('#mkList', v).onclick = async () => { const m = missed(); if (!m.length) return toast('Nobody absent or to retake'); toast((await copyText(`Make-up session${s.makeup ? ' ' + dayText(s.makeup) : ''}\n` + m.map(({ k, p }) => `${k}\t${p.nameEN || p.nameAR}\t${PH_ST[s.st[p.id].s][0]}${s.st[p.id].note ? ' (' + s.st[p.id].note + ')' : ''}`).join('\n'))) ? `${m.length} names copied` : 'Could not copy'); };
  $('#csv', v).onclick = () => {
    const q = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const lines = [['Class', 'Name (EN)', 'Name (AR)', 'Status', 'Note'].map(q).join(',')].concat(keys.flatMap((k) => classPeople(s, k, g).map((p) => [k, p.nameEN, p.nameAR, PH_ST[s.st[p.id]?.s]?.[0] || 'Not marked', s.st[p.id]?.note].map(q).join(','))));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' })); a.download = `${(s.name || 'photos').replace(/[^\w ]+/g, '')}.csv`; a.click();
  };
  $('#del', v).onclick = () => { if (confirm('Delete this photo day and its ticks?')) { db.shoots = db.shoots.filter((x) => x !== s); save(); go('#/photos'); } };
}
function shootClassView(id, kEnc) {
  const s = shootById(id), k = decodeURIComponent(kEnc); if (!s) return location.replace('#/photos');
  const c = shootClass(s, k), ppl = classPeople(s, k), staff = k === 'Staff';
  const cnt = classCount(s, k);
  const v = show(k, '#/shoot/' + s.id, `
    <div class="field"><div class="pair"><div><div class="label">Date</div><input type="date" data-k="date"></div><div><div class="label">Time</div><input type="text" data-k="time" placeholder="9:30 am"></div></div>
      <div class="label" style="margin-top:8px">${staff ? 'Dress' : 'Uniform'}</div><select data-k="uniform">${Object.entries(UNIFORMS).map(([u, n]) => `<option value="${u}">${n[0]} · ${n[1]}</option>`).join('')}</select>
      <div class="label" style="margin-top:8px">Place</div><input type="text" data-k="place" placeholder="Library, sports hall…"></div>
    <h3>${staff ? 'Notice to staff' : 'Notice to parents'}</h3>
    <div class="card"><div class="hint" style="margin:0 0 6px">${c.noticeAt ? 'Notice sent ' + fmtDay(c.noticeAt) : 'Not sent yet'}${c.reminderAt ? ' · reminder sent ' + fmtDay(c.reminderAt) : ''}. Send it to the class teacher or the class group.</div>
      <div class="row"><button class="btn primary" id="notice">Send notice</button><button class="btn" id="remind">Send reminder (day before)</button></div></div>
    <h3>On the day: ${cnt.done} of ${cnt.total} photographed</h3>
    <div class="hint">Tap a name to change: not marked → ✓ photographed → absent → retake → not needed.</div>
    <div class="list" id="ppl">${ppl.map((p) => { const x = s.st[p.id]; const code = consentOf({ student: !staff, listId: p.id, consent: p.consent });
      return `<div class="item" data-p="${esc(p.id)}" style="cursor:pointer"><div class="main"><div class="t">${esc(p.nameEN || p.nameAR || 'Unnamed')}</div><div class="s">${x ? `<span class="cons ${PH_ST[x.s][1]}">${PH_ST[x.s][0]}</span>` : 'Not marked'}${x?.note ? ' · ' + esc(x.note) : ''}${!staff && ['none', 'class'].includes(code) ? ' ' + consentBadge(code) : ''}</div></div>
        ${x && ['absent', 'retake'].includes(x.s) ? `<button class="btn" data-msg="${esc(p.id)}" style="flex:none;width:auto;padding:4px 10px;font-size:15px">Note to parent</button>` : ''}<button class="btn" data-note="${esc(p.id)}" style="flex:none;width:auto;padding:4px 8px;font-size:15px">✎</button></div>`; }).join('') || '<div class="hint">Nobody in this class on the lists.</div>'}</div>
    <div class="row" style="margin-top:8px"><button class="btn" id="restDone">Mark the rest ✓</button><button class="btn" id="addName">+ Add a name</button></div>
    <h3>Photos</h3>
    <div class="card"><label class="check"><input type="checkbox" data-k="proofs"> Photos received from the company</label><button class="btn" id="packs" style="width:100%;margin:6px 0">Photo packs for ${staff ? 'staff' : 'this class'} arrived (${ppl.filter((p) => s.pk?.[p.id]?.recv).length}/${ppl.length})</button><label class="check"><input type="checkbox" data-k="sent"> Sent to ${staff ? 'staff' : 'parents'}</label></div>`);
  bind(v, c, () => save());
  const cycle = ['', 'done', 'absent', 'retake', 'excused'];
  $$('[data-p]', v).forEach((el) => (el.onclick = (e) => {
    if (e.target.closest('button')) return;
    const pid = el.dataset.p, cur = s.st[pid]?.s || '', nx = cycle[(cycle.indexOf(cur) + 1) % cycle.length];
    if (nx) s.st[pid] = { ...(s.st[pid] || {}), s: nx, at: Date.now() }; else delete s.st[pid];
    save(); const y = window.scrollY; route(); window.scrollTo(0, y);
  }));
  $$('[data-note]', v).forEach((b) => (b.onclick = () => { const pid = b.dataset.note; const t = prompt('Note (e.g. sick, travelling, glasses, sibling photo)', s.st[pid]?.note || ''); if (t == null) return; s.st[pid] = { s: s.st[pid]?.s || 'absent', ...(s.st[pid] || {}), note: t.trim() }; save(); const y = window.scrollY; route(); window.scrollTo(0, y); }));
  $$('[data-msg]', v).forEach((b) => (b.onclick = () => { const p = ppl.find((x) => x.id === b.dataset.msg); s.st[p.id].told = Date.now(); save(); shareText(absentText(s, k, p), 'Note'); }));
  $('#notice', v).onclick = () => { if (!c.date) return toast('Add the date first'); c.noticeAt = Date.now(); save(); shareText(noticeText(s, k), 'Notice'); setTimeout(route, 300); };
  $('#remind', v).onclick = () => { if (!c.date) return toast('Add the date first'); c.reminderAt = Date.now(); save(); shareText(noticeText(s, k, { reminder: true }), 'Reminder'); setTimeout(route, 300); };
  $('#packs', v).onclick = () => { let n = 0; for (const p of ppl) { const pk = phPk(s, p.id); if (!pk.recv && s.st[p.id]?.s !== 'excused') { pk.recv = Date.now(); n++; } } c.proofs = true; save(); toast(`${n} packs marked received`); route(); };
  $('#restDone', v).onclick = () => { let n = 0; for (const p of ppl) if (!s.st[p.id]) { s.st[p.id] = { s: 'done', at: Date.now() }; n++; } save(); toast(`${n} marked ✓`); route(); };
  $('#addName', v).onclick = () => { const n = prompt('Name (not on the lists)'); if (!n) return; c.extra.push({ id: uid('x'), nameEN: n.trim() }); save(); route(); };
}

// ================= year events: owner leadership, focal person, prep pack =================
// Events come from the year calendars (imported from a Drive file). Each event belongs to Primary or Middle leadership,
// who name a focal person. The prep pack turns an event into its requests: PRF & SOW, approval, food, media, social posts.
const OWNERS = { primary: 'Primary leadership', middle: 'Middle leadership', both: 'Primary and Middle leadership' };
const evOwner = (e) => e.owner || (/middle/i.test(e.school || '') && !/primary/i.test(e.school || '') ? 'middle' : /primary/i.test(e.school || '') && !/middle/i.test(e.school || '') ? 'primary' : 'both');
const leadEmails = (o) => [o !== 'middle' && db.prefs.primaryLead, o !== 'primary' && db.prefs.middleLead].filter(Boolean).join(', ');
const evTitle = (e) => e.titleEN || e.titleAR || 'Untitled event';
const daysTo = (iso) => (iso ? Math.round((new Date(iso + 'T12:00') - new Date(today() + 'T12:00')) / 86400000) : 9999);
const evWhen = (e) => (e.date ? dayText(e.date) + (e.dateTo && e.dateTo !== e.date ? ' – ' + dayText(e.dateTo) : '') : 'date to be confirmed');
const withCc = (href, cc) => (cc ? href + '&cc=' + encodeURIComponent(cc).replace(/%2C/g, ',').replace(/%40/g, '@') : href);
const signOff = () => `\n\nThank you,\n${db.prefs.myName || ''}`.trimEnd();
const PREP = [
  ['prf', '🛒', 'PRF & Scope of Work', 'procurement'],
  ['approval', '✅', 'Event approval (PUE / NCC)', 'approval'],
  ['food', '🍽', 'Food & hospitality', 'food'],
  ['media', '🎥', 'Media coverage (photos, video, reels)', 'general'],
  ['social', '📱', 'Social media posts', ''],
];
const prepReq = (e, key) => (db.requests || []).find((r) => r.eventId === e.id && r.prep === key);
function prepDone(e) { return PREP.filter(([k]) => (k === 'social' ? e.stories.length || db.posts?.some((p) => p.eventId === e.id) : prepReq(e, k))).length; }
function createPrep(e, key) {
  const t = evTitle(e), school = /middle/i.test(e.school || '') && !/primary/i.test(e.school || '') ? 'Middle' : /primary/i.test(e.school || '') && !/middle/i.test(e.school || '') ? 'Primary' : e.school || '';
  const base = { eventId: e.id, school, prep: key, needBy: e.date || '' };
  const o = {
    prf: { title: `${t} – PRF & SOW`, sow: { objective: e.description || '', scope: '', milestones: '', timeframe: evWhen(e) }, notes: e.sowDue ? `PUE calendar: SOW due ${e.sowDue}.` : '',
      points: [{ section: 'Scope', text: 'What is needed (decor, printing, AV, activations, giveaways)? Agree with the focal person.', who: 'owner' }, { section: 'Items', text: 'Quantities and estimated prices', who: 'owner' }] },
    approval: { title: `${t} – event approval` },
    food: { title: `${t} – food & hospitality`, points: [{ section: 'Items', text: 'Number of guests, menu and serving time', who: 'owner' }] },
    media: { title: `${t} – media coverage`, notes: 'Photographer / videographer booked · shot list · reels · consent check (who can appear) · photos filed for the yearbook and annual report within 48 hours.',
      points: [{ section: 'Scope', text: 'Who covers it: in-house, the media provider or PUE media? How many reels?', who: 'owner' }] },
  }[key];
  const r = newRequest(PREP.find((p) => p[0] === key)[3], { ...base, ...o });
  r.points = (o.points || []).map((p) => ({ id: uid('p'), section: p.section, text: p.text, who: p.who, status: 'open', answer: '', at: Date.now() }));
  reqLog(r, 'Started from the event prep pack'); db.requests.push(r); save(); go('#/req/' + r.id);
}
function focalAskMail(e) {
  const o = evOwner(e);
  const body = `Dear ${OWNERS[o]},\n\nThe ${t2(e)} is on ${evWhen(e)}${e.place ? ' (' + e.place + ')' : ''}. Could you please name a focal person from your team for this event?\n\nThe focal person and I will prepare together:\n• the scope of work and PRF${e.sowDue ? ' (the PUE calendar asks for the SOW by ' + e.sowDue + ')' : ''}\n• the event approval, food and hospitality\n• media coverage and the social media posts.\n${e.description ? '\nAbout the event: ' + e.description + '\n' : ''}${e.audience ? 'Audience: ' + e.audience + '\n' : ''}${signOff()}`;
  return { to: leadEmails(o), subject: `Focal person for ${evTitle(e)} (${e.date || 'date TBC'})`, body };
}
const t2 = (e) => evTitle(e).replace(/\s+[؀-ۿ].*$/, '');
function focalBriefMail(e) {
  const lines = PREP.map(([k, , label]) => { const r = k === 'social' ? null : prepReq(e, k); const done = k === 'social' ? e.stories.length > 0 : !!r; return `• ${label}: ${done ? (r ? reqStage(r)[1] : 'planned') : 'to start'}`; }).join('\n');
  const body = `Dear ${e.focalName || 'colleague'},\n\nThank you for being the focal person for the ${t2(e)} on ${evWhen(e)}${e.place ? ' (' + e.place + ')' : ''}.\n\nWhat we need to prepare:\n${lines}\n\nCould you send me, by ${e.date ? fmtDay(new Date(addDays(e.date, -28) + 'T12:00').getTime()) : 'four weeks before the event'}:\n1. the programme / run of show\n2. what you need bought or printed (with quantities)\n3. guests and partners invited (VIPs need protocol)\n4. the students taking part, so I can check media consent\n5. what you would like posted on social media.${e.sowDue ? `\n\nThe PUE calendar asks for the scope of work by ${e.sowDue}.` : ''}${signOff()}`;
  return { to: e.focalEmail || '', cc: leadEmails(evOwner(e)), subject: `${evTitle(e)}: preparation`, body };
}
const openMail = (m) => { location.href = withCc(mailHref(m.to, m.subject, m.body), m.cc); };
// A task for every upcoming event (next 60 days) that has no focal person yet; done once a focal is named.
function syncFocalTasks() {
  let ch = false;
  for (const e of realEvents()) {
    const id = 'tf_' + e.id, t = db.tasks.find((x) => x.id === id), need = !e.focalName && e.date && daysTo(e.date) >= 0 && daysTo(e.date) <= 60;
    if (need && !t) { db.tasks.push(newTask({ id, title: `Get a focal person for ${t2(e)} (${OWNERS[evOwner(e)]})`, notes: `Event on ${e.date}. Ask the leadership to name a focal person, then add the focal in the event (Owner & focal).`, due: addDays(e.date, -30) < today() ? today() : addDays(e.date, -30), important: true, eventId: e.id })); ch = true; }
    if (t && e.focalName && t.status !== 'done') { t.status = 'done'; t.doneAt = Date.now(); ch = true; }
  }
  if (ch) save();
}
function ownerFocalHtml(e) {
  return `<h3>Owner &amp; focal</h3>
    <div class="field"><div class="label">Priority</div><select data-k="priority">${Object.entries(PRIO).map(([k, n]) => `<option value="${k}" ${evPrio(e) === k ? 'selected' : ''}>${n[0]}</option>`).join('')}</select>
      ${evFlags(e).map(([t, c]) => `<div style="margin-top:6px"><span class="cons ${c}">${esc(t)}</span></div>`).join('')}
      <div class="label" style="margin-top:8px">Owner</div><select data-k="owner">${Object.entries(OWNERS).map(([k, n]) => `<option value="${k}" ${evOwner(e) === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <div class="label" style="margin-top:8px">Focal person (named by the leadership)</div><input type="text" data-k="focalName" placeholder="Not assigned yet">
      <div class="pair" style="margin-top:6px"><input type="email" data-k="focalEmail" placeholder="Focal email"><input type="tel" data-k="focalPhone" placeholder="Focal phone"></div></div>
    ${[e.audience && 'Audience: ' + esc(e.audience), e.vip && 'VIP / protocol: ' + esc(e.vip), e.place && 'Place: ' + esc(e.place), e.sowDue && 'SOW due (PUE): ' + esc(e.sowDue), e.calNote && 'Calendar note: ' + esc(e.calNote)].filter(Boolean).map((x) => `<div class="hint">${x}</div>`).join('')}
    <div class="row"><button class="btn" id="askFocal">${e.focalAskAt ? 'Ask again for a focal' : 'Ask leadership for a focal'}</button><button class="btn" id="briefFocal">${e.briefAt ? 'Brief the focal again' : 'Brief the focal'}</button></div>
    <h3>Prep pack · ${prepDone(e)} of ${PREP.length} started</h3>
    <div class="list">${PREP.map(([k, ic, label]) => { const r = k === 'social' ? null : prepReq(e, k);
      if (k === 'social') { const ps = (db.posts || []).filter((p) => p.eventId === e.id); return `<a class="item" href="#/planner?event=${e.id}"><span style="font-size:22px">${ic}</span><div class="main"><div class="t">${label}</div><div class="s">${ps.length ? `${ps.length} posts · ${ps.filter((p) => ['ready', 'scheduled', 'posted'].includes(p.status)).length} ready${ps.some(postLate) ? ' · <span style="color:var(--red)">not ready in time</span>' : ''}` : 'Plan the posts: before, on the day, after'}${e.stories.length ? ` · ${e.stories.length} in the studio` : ''}</div></div><span class="chev">›</span></a>`; }
      return r ? reqRow(r) : `<div class="item"><span style="font-size:22px">${ic}</span><div class="main"><div class="t">${label}</div><div class="s">Not started</div></div><button class="btn" data-prep="${k}" style="flex:none;width:auto;padding:4px 10px;font-size:15px">Start</button></div>`; }).join('')}</div>`;
}
function wireOwnerFocal(v, e) {
  $$('[data-k]', v).forEach((el) => { if (!['owner', 'priority', 'focalName', 'focalEmail', 'focalPhone'].includes(el.dataset.k)) return; el.value = el.dataset.k === 'owner' ? evOwner(e) : el.dataset.k === 'priority' ? evPrio(e) : e[el.dataset.k] || '';
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => { e[el.dataset.k] = el.value.trim(); save(); syncFocalTasks(); }); });
  $('#askFocal', v).onclick = () => { const m = focalAskMail(e); if (!m.to) toast('Add the leadership emails in Settings'); e.focalAskAt = Date.now(); save(); openMail(m); };
  $('#briefFocal', v).onclick = () => { if (!e.focalName) return toast('Add the focal person first'); e.briefAt = Date.now(); save(); openMail(focalBriefMail(e)); };
  $$('[data-prep]', v).forEach((b) => (b.onclick = () => createPrep(e, b.dataset.prep)));
}

// ================= Communicate: what needs to go out, with the people and a drafted email =================
db.prefs.commsDone ||= {};
const SNOOZE = 7 * 86400000;
function commsItems() {
  const out = [], snoozed = (id) => Date.now() - (db.prefs.commsDone[id] || 0) < SNOOZE;
  for (const e of realEvents().filter((x) => x.date && daysTo(x.date) >= 0).sort((a, b) => a.date.localeCompare(b.date))) {
    const d = daysTo(e.date), o = evOwner(e);
    if (!e.focalName && d <= 60) out.push({ id: 'fa_' + e.id, icon: '🙋', title: `Focal person for ${t2(e)}`, sub: `${OWNERS[o]} · in ${d} days · ${e.focalAskAt ? 'asked ' + fmtDay(e.focalAskAt) : 'not asked yet'}`, people: [{ role: OWNERS[o], email: leadEmails(o) }], mail: () => focalAskMail(e), sent: () => { e.focalAskAt = Date.now(); }, href: '#/event/' + e.id, sn: e.focalAskAt && Date.now() - e.focalAskAt < SNOOZE });
    else if (e.focalName && !e.briefAt && d <= 45) out.push({ id: 'fb_' + e.id, icon: '📋', title: `Brief the focal for ${t2(e)}`, sub: `${e.focalName} · in ${d} days · prep ${prepDone(e)}/${PREP.length}`, people: [{ role: 'Focal', name: e.focalName, email: e.focalEmail, phone: e.focalPhone }, { role: OWNERS[o], email: leadEmails(o) }], mail: () => focalBriefMail(e), sent: () => { e.briefAt = Date.now(); }, href: '#/event/' + e.id });
  }
  for (const g of ptsByPerson()) out.push({ id: 'pt_' + (g.person.email || g.role), icon: '❓', title: `${g.n} point${g.n > 1 ? 's' : ''} to clarify with ${g.person.name || roleName(g.role)}`, sub: g.reqs.map((r) => r.title).slice(0, 2).join(' · '), people: [{ role: roleName(g.role), ...g.person }], mail: () => { const m = ptsMail(g.role, g.reqs, g.person); return { to: g.person.email || '', subject: m.subject, body: m.body }; }, sent: () => {} });
  for (const s of db.shoots || []) { const un = phUncollected(s); if (un.length) out.push({ id: 'ph_' + s.id, icon: '📷', title: `${un.length} photo pack${un.length > 1 ? 's' : ''} not collected`, sub: `${s.name || 'Photo day'} · remind parents to collect from reception`, people: [], mail: () => ({ to: '', bcc: un.map((x) => x.ro.email).filter(Boolean), subject: 'Your child’s school photos are waiting at reception · الصور المدرسية بانتظاركم', body: phText(s, 'uncollected') }), sent: () => { for (const x of un) phPk(s, x.p.id).reminded = Date.now(); }, href: '#/shoot/' + s.id + '/desk' }); }
  for (const p of db.projects || []) for (const m of p.ms.filter((x) => x.ask && !x.done && x.due && daysTo(x.due) <= 7)) {
    out.push({ id: 'ms_' + m.id, icon: '🗂', title: m.text, sub: `${p.name} · ${daysTo(m.due) < 0 ? `<span style="color:var(--red)">${-daysTo(m.due)} days late</span>` : 'due ' + fmtDay(new Date(m.due + 'T12:00').getTime())}`, people: [{ role: p.owner || 'Leadership', email: leadEmails(projOwner(p)) }], mail: () => msMail(p, m), sent: () => { m.askedAt = Date.now(); }, href: '#/project/' + p.id });
  }
  out.push(...communityItems());
  return out.filter((x) => !snoozed(x.id) && !x.sn);
}
const projOwner = (p) => (p.owner === 'Middle leadership' ? 'middle' : p.owner === 'Primary leadership' ? 'primary' : 'both');
function msMail(p, m) {
  return { to: leadEmails(projOwner(p)), subject: `${p.name}: ${m.text}`, body: `Dear colleagues,\n\nFor the ${p.name}, could you please send me ${m.ask === true ? 'the entries for this period' : m.ask}${p.feed ? ': what happened, the date, a few lines in English and/or Arabic, and the photo folder link (only students with media consent).\n\nYou can also send each item with the story form: ' + submitLink() : '.'}${signOff()}` };
}
function commsCard() {
  const xs = commsItems(); if (!xs.length) return '';
  return `<a class="card" href="#/comms" style="display:block;text-decoration:none;color:inherit"><div class="label">📣 Communicate · ${xs.length} pending</div><div class="hint" style="margin:4px 0 0">${xs.slice(0, 3).map((x) => '• ' + esc(x.title)).join('<br>')}${xs.length > 3 ? '<br>…and ' + (xs.length - 3) + ' more ›' : ''}</div></a>`;
}
function commsView() {
  syncFocalTasks();
  const xs = commsItems();
  const v = show('Communicate', '#/', `
    <div class="hint">What needs to go out: focal persons to name, focals to brief, points to clarify, photos to collect and entries to ask for. Tap one for the people and a drafted email. Sent items hide for a week, then come back if still pending.</div>
    <div class="list">${xs.map((x, i) => `<div class="item" data-i="${i}" style="cursor:pointer;flex-wrap:wrap"><span style="font-size:22px">${x.icon}</span><div class="main"><div class="t">${esc(x.title)}</div><div class="s">${x.sub}</div></div><span class="chev">›</span>
      <div class="cx" hidden style="flex-basis:100%;margin-top:8px">${x.people.map((p) => `<div class="hint" style="margin:2px 0">${esc(p.role)}${p.name ? ': ' + esc(p.name) : ''}${p.email ? ' · ' + esc(p.email) : p.role && !p.phone ? ' · <span style="color:var(--red)">no email yet (Settings)</span>' : ''}</div><div class="row">${contactLinks(p)}</div>`).join('')}
        <div class="row"><button class="btn primary" data-mail="${i}">Draft email</button>${x.href ? `<a class="btn" href="${x.href}">Open</a>` : ''}<button class="btn" data-hide="${i}">Done for now</button></div></div></div>`).join('') || '<div class="hint">Nothing pending. 🎉</div>'}</div>
    <h3>Leadership contacts</h3>
    <div class="field"><div class="label">Primary leadership email(s)</div><input type="text" data-k="primaryLead" inputmode="email">
      <div class="label" style="margin-top:8px">Middle leadership email(s)</div><input type="text" data-k="middleLead" inputmode="email"></div>
    <div class="hint">Names and emails stay on this phone.</div>`);
  bind(v, db.prefs);
  $$('[data-i]', v).forEach((el) => (el.onclick = (ev) => { if (ev.target.closest('button,a,input')) return; const c = $('.cx', el); c.hidden = !c.hidden; }));
  $$('[data-mail]', v).forEach((b) => (b.onclick = async () => {
    const x = xs[+b.dataset.mail], m = x.mail();
    if (m.bcc?.length) {
      if (m.bcc.length > 40) { await copyText(m.bcc.join(', ')); toast(`${m.bcc.length} emails copied: paste them into BCC`, 5000); location.href = mailHref('', m.subject, m.body); }
      else location.href = mailHref('', m.subject, m.body) + '&bcc=' + m.bcc.map(encodeURIComponent).join(',');
    } else openMail(m);
    x.sent(); db.prefs.commsDone[x.id] = Date.now(); save();
  }));
  $$('[data-hide]', v).forEach((b) => (b.onclick = () => { db.prefs.commsDone[xs[+b.dataset.hide].id] = Date.now(); save(); route(); }));
}

// ================= official school photography: roster, photos ready, reception collection log =================
// The company's roster (name, student ID, sitting ID, parent email) is kept on this phone only.
const phPk = (s, pid) => ((s.pk ||= {})[pid] ||= {});
const phRo = (s, pid) => (s.ro ||= {})[pid] || {};
function phAll(s, g = shootGroups()) { const keys = [...new Set([...g.keys(), ...Object.keys(s.classes)])]; return keys.flatMap((k) => classPeople(s, k, g).map((p) => ({ k, p, ro: phRo(s, p.id), pk: (s.pk || {})[p.id] || {} }))); }
const phUncollected = (s) => phAll(s).filter((x) => x.pk.recv && !x.pk.col);
const RO_COLS = { name: ['name', 'student name', 'full name', 'name en', 'student', 'subject name', 'first name'], last: ['last name', 'surname', 'family name'], sid: ['student id', 'student number', 'id', 'school id', 'student no', 'student no.'], sit: ['sitting id', 'sitting', 'setting id', 'session id', 'photo id', 'image id', 'reference', 'ref', 'code', 'access code', 'password'], email: ['parent email', 'email', 'guardian email', 'parent e-mail', 'father email', 'mother email', 'contact email'], cls: ['class', 'grade', 'homeroom', 'form', 'class name', 'section'], status: ['status', 'photographed', 'attended', 'taken', 'shot'] };
function splitRows(text) { const rows = []; let row = [], cell = '', q = false; const delim = text.includes('\t') ? '\t' : text.split('\n')[0].includes(';') && !text.split('\n')[0].includes(',') ? ';' : ',';
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true; else if (c === delim) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c; }
  row.push(cell); rows.push(row); return rows; }
async function readRows(file) {
  if (/\.(xlsx|xls|xlsm)$/i.test(file.name)) { const X = await loadXLSX(); const wb = X.read(await file.arrayBuffer(), { type: 'array' }); return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false }); }
  return splitRows(await file.text());
}
const normName = (n) => String(n || '').toLowerCase().replace(/[^a-z؀-ۿ]+/g, ' ').trim();
function importRoster(s, rows) {
  rows = rows.filter((r) => r.some((c) => String(c ?? '').trim()));
  const hi = rows.findIndex((r) => r.some((c) => RO_COLS.name.includes(String(c ?? '').trim().toLowerCase()))); if (hi < 0) throw new Error('No name column');
  const head = rows[hi].map((h) => String(h ?? '').trim().toLowerCase()), ix = {};
  for (const [k, ns] of Object.entries(RO_COLS)) ix[k] = head.findIndex((h) => ns.includes(h));
  const get = (r, k) => (ix[k] >= 0 ? String(r[ix[k]] ?? '').trim() : '');
  const g = shootGroups(), all = [...g.entries()].flatMap(([k, ps]) => ps.map((p) => ({ k, p })));
  let matched = 0, added = 0, st = 0;
  for (const r of rows.slice(hi + 1)) {
    const name = [get(r, 'name'), get(r, 'last')].filter(Boolean).join(' '); if (!name) continue;
    const n = normName(name), cls = get(r, 'cls');
    let hit = all.filter(({ p }) => normName(p.nameEN) === n || normName(p.nameAR) === n);
    if (hit.length > 1 && cls) hit = hit.filter(({ k }) => normName(k).includes(normName(cls)) || normName(cls).includes(normName(k)));
    let pid;
    if (hit.length === 1) { pid = hit[0].p.id; matched++; }
    else { const k = cls || 'From the company'; const c = shootClass(s, k); let x = c.extra.find((e) => normName(e.nameEN) === n); if (!x) { x = { id: uid('x'), nameEN: name }; c.extra.push(x); added++; } pid = x.id; }
    s.ro ||= {}; s.ro[pid] = { ...(s.ro[pid] || {}), sid: get(r, 'sid') || s.ro[pid]?.sid || '', sit: get(r, 'sit') || s.ro[pid]?.sit || '', email: get(r, 'email') || s.ro[pid]?.email || '' };
    const sv = get(r, 'status');
    if (sv) { const v = /absent|not|no\b|missed|^n$/i.test(sv) ? 'absent' : /retake|re-?shoot/i.test(sv) ? 'retake' : /yes|done|taken|photo|present|^y$/i.test(sv) ? 'done' : ''; if (v) { s.st[pid] = { ...(s.st[pid] || {}), s: v, at: Date.now() }; st++; } }
  }
  save(); return { matched, added, st };
}
function phText(s, kind) {
  const pl = s.pickup || 'the school reception', plA = s.pickupAR || 'استقبال المدرسة';
  if (kind === 'ready') return `Dear Parents,\n\nThe official school photos are ready.${s.orderUrl ? `\nView and order online: ${s.orderUrl}` : ''}${s.discount ? `\nOffer: ${s.discount}` : ''}${s.orderDeadline ? `\nOrder by ${dayText(s.orderDeadline)}.` : ''}\nYour child's photo pack will be available to collect from ${pl}. We will let you know when it arrives.\n\nThank you,\nTariq Bin Ziad School\n\nأولياء الأمور الكرام،\n\nالصور المدرسية الرسمية جاهزة.${s.orderUrl ? `\nللاطلاع والطلب عبر الإنترنت: ${s.orderUrl}` : ''}${s.discount ? `\nالعرض: ${s.discount}` : ''}${s.orderDeadline ? `\nآخر موعد للطلب: ${dayText(s.orderDeadline, 'ar')}.` : ''}\nسيكون بإمكانكم استلام صور أبنائكم من ${plA}، وسنبلغكم عند وصولها.\n\nشكرًا لكم،\nمدرسة طارق بن زياد`;
  if (kind === 'collect') return `Dear Parents,\n\nYour child's school photo pack has arrived and is ready to collect from ${pl}${s.pickupHours ? ' (' + s.pickupHours + ')' : ''}. Please collect it in person; you will be asked to sign for it. If you would like your child to bring it home, please reply to this message.\n\nThank you,\nTariq Bin Ziad School\n\nأولياء الأمور الكرام،\n\nوصلت الصور المدرسية لأبنائكم، وهي جاهزة للاستلام من ${plA}${s.pickupHours ? ' (' + s.pickupHours + ')' : ''}. يُرجى استلامها شخصيًا مع التوقيع عند الاستلام، وفي حال رغبتكم في إرسالها مع الطالب يُرجى الرد على هذه الرسالة.\n\nشكرًا لكم،\nمدرسة طارق بن زياد`;
  return `Dear Parents,\n\nYour child's school photo pack is still with us at ${pl}. Please come to collect it${s.pickupHours ? ' (' + s.pickupHours + ')' : ''} at your earliest convenience.\n\nThank you,\nTariq Bin Ziad School\n\nأولياء الأمور الكرام،\n\nما زالت الصور المدرسية لأبنائكم بانتظاركم في ${plA}. يُرجى التفضل باستلامها${s.pickupHours ? ' (' + s.pickupHours + ')' : ''} في أقرب وقت.\n\nشكرًا لكم،\nمدرسة طارق بن زياد`;
}
async function phSend(s, list, kind, subject) {
  const em = [...new Set(list.map((x) => x.ro.email).filter(Boolean))], body = phText(s, kind);
  if (em.length > 40) { await copyText(em.join(', ')); toast(`${em.length} parent emails copied: paste them into BCC`, 5000); location.href = mailHref('', subject, body); }
  else if (em.length) location.href = mailHref('', subject, body) + '&bcc=' + em.map(encodeURIComponent).join(',');
  else await shareText(body, 'Message');
  return em.length ? 'email' : 'shared';
}
function photoCollectHtml(s) {
  const all = phAll(s), recv = all.filter((x) => x.pk.recv), col = all.filter((x) => x.pk.col), told = recv.filter((x) => x.pk.notified), em = all.filter((x) => x.ro.email).length;
  return `<h3>Photos to parents</h3>
    <div class="card"><div class="label">${all.filter((x) => x.ro.sid || x.ro.sit || x.ro.email).length} on the company roster · ${em} parent emails · ${recv.length} packs received · ${told.length} parents told · ${col.length} collected · ${recv.length - col.length} waiting at reception</div></div>
    <div class="field"><div class="label">Order online link (from the company)</div><input type="url" data-k="orderUrl">
      <div class="pair" style="margin-top:8px"><div><div class="label">Order by</div><input type="date" data-k="orderDeadline"></div><div><div class="label">Discount / offer</div><input type="text" data-k="discount" placeholder="10% until …"></div></div>
      <div class="pair" style="margin-top:8px"><div><div class="label">Collect from</div><input type="text" data-k="pickup" placeholder="the school reception"></div><div><div class="label">Collection hours</div><input type="text" data-k="pickupHours" placeholder="7:00–14:00"></div></div></div>
    <div class="row"><label class="btn">Import company roster / log<input type="file" id="roster" accept=".csv,.txt,.xlsx,.xls" hidden></label><a class="btn primary" href="#/shoot/${s.id}/desk">Reception desk</a></div>
    <div class="hint">Roster columns the app understands: Name, Class, Student ID, Sitting ID, Parent email, Status (photographed / absent). Parent emails stay on this phone.</div>
    <div class="row"><button class="btn" id="sendReady">Photos ready: tell parents</button><button class="btn" id="sendCollect">Packs arrived: collect at reception</button></div>
    <div class="row"><button class="btn" id="sendUn">Remind the ${recv.length - col.length} not collected</button><button class="btn" id="colCsv">Save collection log (CSV)</button></div>`;
}
function wirePhotoCollect(v, s) {
  $('#roster', v).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { const k = importRoster(s, await readRows(f)); toast(`Roster: ${k.matched} matched to the lists, ${k.added} added${k.st ? `, ${k.st} statuses` : ''}`, 5000); route(); } catch (err) { toast('Could not read the roster: ' + err.message); } };
  $('#sendReady', v).onclick = async () => { await phSend(s, phAll(s), 'ready', 'Official school photos are ready · الصور المدرسية جاهزة'); s.readyAt = Date.now(); save(); };
  $('#sendCollect', v).onclick = async () => { const l = phAll(s).filter((x) => x.pk.recv && !x.pk.col && !x.pk.notified); if (!l.length) return toast('Mark the packs received first (in each class)'); const how = await phSend(s, l, 'collect', 'School photos ready to collect · الصور المدرسية جاهزة للاستلام'); for (const x of l) Object.assign(phPk(s, x.p.id), { notified: Date.now(), how }); save(); setTimeout(route, 400); };
  $('#sendUn', v).onclick = async () => { const l = phUncollected(s); if (!l.length) return toast('Nothing waiting'); await phSend(s, l, 'uncollected', 'Your child’s school photos are waiting at reception · الصور المدرسية بانتظاركم'); for (const x of l) phPk(s, x.p.id).reminded = Date.now(); save(); };
  $('#colCsv', v).onclick = () => {
    const q = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`, f = (t) => (t ? new Date(t).toLocaleString('en-GB') : '');
    const lines = [['Class', 'Name', 'Student ID', 'Sitting ID', 'Photo status', 'Pack received', 'Parent told', 'How', 'Reminded', 'Collected', 'Collected by', 'Relation', 'How collected', 'Desk staff', 'Signed'].map(q).join(',')]
      .concat(phAll(s).map((x) => [x.k, x.p.nameEN || x.p.nameAR, x.ro.sid, x.ro.sit, PH_ST[s.st[x.p.id]?.s]?.[0] || '', f(x.pk.recv), f(x.pk.notified), x.pk.how, f(x.pk.reminded), f(x.pk.col?.at), x.pk.col?.by, x.pk.col?.rel, x.pk.col?.how, x.pk.col?.staff, x.pk.col?.sig ? 'Yes' : ''].map(q).join(',')));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' })); a.download = `${(s.name || 'photos').replace(/[^\w ]+/g, '')} collection log.csv`; a.click();
  };
}
const RELS = ['Parent', 'Mother', 'Father', 'Guardian', 'Sibling', 'Driver', 'Student (sent home)', 'Staff member', 'Other'];
function deskView(id) {
  const s = shootById(id); if (!s) return location.replace('#/photos');
  const all = phAll(s);
  const v = show('Reception desk', '#/shoot/' + s.id, `
    <div class="hint">${esc(s.name || 'School photos')}: find the student, hand over the pack and take a signature. Signatures stay on this phone.</div>
    <input type="text" id="q" placeholder="Name, student ID or sitting ID" autocomplete="off">
    <div class="list" id="res" style="margin-top:8px"></div>
    <div class="field"><div class="label">Desk staff (you)</div><input type="text" id="deskName" value="${esc(db.prefs.deskName || '')}"></div>
    <h3>Collected today</h3><div class="list" id="today"></div>`);
  $('#deskName', v).oninput = (e) => { db.prefs.deskName = e.target.value.trim(); save(); };
  const row = (x) => `<div class="item" data-pid="${esc(x.p.id)}"><div class="main"><div class="t">${esc(x.p.nameEN || x.p.nameAR)}</div><div class="s">${esc([x.k, x.ro.sid && 'ID ' + x.ro.sid, x.ro.sit && 'Sitting ' + x.ro.sit].filter(Boolean).join(' · '))} · ${x.pk.col ? `<span class="cons ok">Collected ${fmtDay(x.pk.col.at)} by ${esc(x.pk.col.by)}</span>` : x.pk.recv ? '<span class="cons warn">Pack here</span>' : 'Pack not received'}</div></div>
    ${x.pk.col ? '' : `<button class="btn primary" data-give="${esc(x.p.id)}" style="flex:none;width:auto;padding:4px 10px;font-size:15px">Hand over</button>`}</div>`;
  const render = () => {
    const q = normName($('#q', v).value), qi = $('#q', v).value.trim().toLowerCase();
    const hits = !qi ? all.filter((x) => x.pk.recv && !x.pk.col).slice(0, 15) : all.filter((x) => normName(x.p.nameEN + ' ' + x.p.nameAR).includes(q) || (x.ro.sid || '').toLowerCase() === qi || (x.ro.sit || '').toLowerCase() === qi).slice(0, 25);
    $('#res', v).innerHTML = hits.map(row).join('') || '<div class="hint">No match.</div>';
    $('#today', v).innerHTML = all.filter((x) => x.pk.col && new Date(x.pk.col.at).toDateString() === new Date().toDateString()).map(row).join('') || '<div class="hint">None yet.</div>';
    $$('[data-give]', v).forEach((b) => (b.onclick = () => handOver(s, all.find((x) => x.p.id === b.dataset.give), render)));
  };
  $('#q', v).oninput = render; render();
}
function handOver(s, x, done) {
  const box = document.createElement('div');
  box.className = 'card'; box.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:50;max-height:90vh;overflow:auto;box-shadow:0 8px 40px rgba(0,0,0,.35)';
  box.innerHTML = `<div class="label">Hand over: ${esc(x.p.nameEN || x.p.nameAR)} (${esc(x.k)})</div>
    <div class="label" style="margin-top:8px">Collected by (name)</div><input type="text" id="hBy">
    <div class="pair" style="margin-top:8px"><select id="hRel">${RELS.map((r) => `<option>${r}</option>`).join('')}</select><select id="hHow"><option>In person at reception</option><option>Sent home with the student</option><option>Collected by driver</option><option>Other</option></select></div>
    <div class="label" style="margin-top:8px">Signature</div><canvas id="hSig" width="600" height="200" style="width:100%;height:120px;background:#fff;border:1px solid var(--sep);border-radius:8px;touch-action:none"></canvas>
    <div class="row"><button class="btn" id="hClr">Clear</button><button class="btn" id="hNo">Cancel</button><button class="btn primary" id="hOk">Save</button></div>`;
  document.body.appendChild(box);
  const cv = $('#hSig', box), cx = cv.getContext('2d'); let drawn = false, dn = false;
  cx.lineWidth = 3; cx.lineCap = 'round'; cx.strokeStyle = '#002554';
  const pt = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  cv.onpointerdown = (e) => { dn = true; cv.setPointerCapture(e.pointerId); cx.beginPath(); cx.moveTo(...pt(e)); };
  cv.onpointermove = (e) => { if (!dn) return; cx.lineTo(...pt(e)); cx.stroke(); drawn = true; };
  cv.onpointerup = () => { dn = false; };
  $('#hClr', box).onclick = () => { cx.clearRect(0, 0, cv.width, cv.height); drawn = false; };
  $('#hNo', box).onclick = () => box.remove();
  $('#hRel', box).onchange = (e) => { if (/Student/.test(e.target.value)) $('#hHow', box).value = 'Sent home with the student'; };
  $('#hOk', box).onclick = async () => {
    const by = $('#hBy', box).value.trim(); if (!by) return toast('Who collected it?');
    const how = $('#hHow', box).value; if (!drawn && how === 'In person at reception') return toast('Ask for a signature');
    const sigId = drawn ? `ph_${s.id}_${x.p.id}` : '';
    if (drawn) await sigPut(sigId, await new Promise((r) => cv.toBlob(r, 'image/png')));
    const pk = phPk(s, x.p.id); pk.recv ||= Date.now();
    pk.col = { at: Date.now(), by, rel: $('#hRel', box).value, how, staff: db.prefs.deskName || '', sig: sigId };
    save(); box.remove(); toast('Collected ✓'); done();
  };
}

// ================= photo pickup: sitting codes from the photo company, order instructions to parents =================
// The sitting list (class, student, sitting code) is imported from the company's list in Drive. It is never in the code.
db.pickup ||= { rows: [], sent: {}, ready: {}, got: {} };
db.prefs.puLang ||= 'both';
const PU_SITE = 'https://pret-a-portrait.net';
const puGrade = (c) => { const k = String(c || '').trim(); const m = k.match(/^(\d+)/); if (m) return 'Grade ' + m[1]; return k.replace(/\s*[A-Z]$/, '') || k; };
const puGradeAR = (c) => { const k = String(c || '').trim(); const m = k.match(/^(\d+)/); return m ? 'الصف ' + m[1] : k.replace(/\s*[A-Z]$/, '') || k; };
const puOrder = (c) => { const k = String(c || ''); const m = k.match(/^(\d+)/); return (m ? 100 + +m[1] : /^PS3/i.test(k) ? 1 : /^PS4/i.test(k) ? 2 : /^KG/i.test(k) ? 3 : 99) + k.slice(-1).charCodeAt(0) / 1000; };
const puClasses = () => [...new Set(db.pickup.rows.map((r) => r.c))].sort((a, b) => puOrder(a) - puOrder(b));
const puUrl = (r) => `${PU_SITE}/?sittingPassword=${encodeURIComponent(r.pw)}`;
const puKey = (r) => r.id || r.pw || r.n;
function puImport(rows) {
  rows = rows.filter((r) => r.some((c) => String(c ?? '').trim()));
  const hi = rows.findIndex((r) => r.some((c) => /sitting password/i.test(String(c ?? '')))); if (hi < 0) throw new Error('No "Sitting Password" column');
  const head = rows[hi].map((h) => String(h ?? '').trim().toLowerCase()), at = (...ns) => head.findIndex((h) => ns.includes(h));
  const ix = { c: at('class', 'class / role'), id: at('student id', 'id'), n: at('name'), sur: at('surname'), first: at('first name'), pw: at('sitting password', 'sitting password / status'), t: at('type', 'group') };
  const g = (r, k) => (ix[k] >= 0 ? String(r[ix[k]] ?? '').trim().replace(/\s+/g, ' ') : '');
  const out = [];
  for (const r of rows.slice(hi + 1)) {
    const id = g(r, 'id'), fam = /FAM/i.test(id), pwRaw = g(r, 'pw'), pw = /^QTBZ\w+$/i.test(pwRaw) ? pwRaw : '';
    const n = g(r, 'n') || (fam ? g(r, 'first') : [g(r, 'first'), g(r, 'sur')].filter(Boolean).join(' '));
    if (!n || !g(r, 'c')) continue;
    out.push({ c: g(r, 'c'), id, n, pw, t: g(r, 't') && !/^student$/i.test(g(r, 't')) ? g(r, 't') : fam ? 'Family' : /SPARE/i.test(id) ? 'Extra' : pw ? 'Student' : 'Absent' });
  }
  if (!out.length) throw new Error('No students found');
  db.pickup.rows = out; db.pickup.at = Date.now(); save();
  return out;
}
function puText(r, lang) {
  const P = db.prefs, place = P.puPlace || 'the school reception', placeAR = P.puPlaceAR || 'استقبال المدرسة';
  const en = `Dear Parent,

Here is how to order ${r.n}'s official school photos from Pret-a-Portrait:

1. Open ${puUrl(r)}
   (or go to ${PU_SITE.replace('https://', '')} and enter the sitting code: ${r.pw})
2. Enter your email address when asked, then verify it from the email they send you. This links the sitting to your email, and you can order from there.
3. Place your order. Please enter the student’s name and grade correctly: ${r.n}, ${puGrade(r.c)} (class ${r.c}).
4. Pret-a-Portrait will deliver the order to the school. You will get an SMS when your order is ready.
5. When it is ready, please pass by ${place}, sign the collection form and collect the photos.

Thank you,
Tariq Bin Ziad School`;
  const ar = `ولي الأمر الكريم،

طريقة طلب الصور المدرسية الرسمية للطالب/ة ${r.n} من Pret-a-Portrait:

١. افتحوا الرابط ${puUrl(r)}
   (أو ادخلوا إلى ${PU_SITE.replace('https://', '')} وأدخلوا رمز الجلسة: ${r.pw})
٢. أدخلوا بريدكم الإلكتروني عند الطلب، ثم أكّدوه من الرسالة التي تصلكم. بذلك ترتبط الجلسة ببريدكم ويمكنكم الطلب.
٣. قدّموا الطلب، مع إدخال اسم الطالب/ة والصف بشكل صحيح: ${r.n}، ${puGradeAR(r.c)} (الشعبة ${r.c}).
٤. تُسلَّم الطلبات إلى المدرسة، وتصلكم رسالة نصية (SMS) عندما يكون طلبكم جاهزًا.
٥. عند جاهزيته، يُرجى التفضل إلى ${placeAR} والتوقيع على نموذج الاستلام واستلام الصور.

شكرًا لكم،
مدرسة طارق بن زياد`;
  return lang === 'en' ? en : lang === 'ar' ? ar : en + '\n\n' + ar;
}
function pickupView() {
  const P = db.pickup, cls = puClasses();
  const sel = db.prefs.puClass && cls.includes(db.prefs.puClass) ? db.prefs.puClass : '';
  const v = show('Photo pickup', '#/hub/services', `
    ${P.rows.length ? `<div class="card"><div class="label">${P.rows.filter((r) => r.pw).length} sitting codes · ${cls.length} classes · ${P.rows.filter((r) => !r.pw).length} absent or refused · ${Object.keys(P.sent).length} parents sent the steps · list loaded ${fmtDay(P.at)}</div></div>` : `<div class="card"><div class="label">Load the sitting list first</div><div class="hint">Use “TBZ Photo pickup – sitting list (import into portal).csv” in your Claude work folder in Drive, or download the company sheet “TBZ Photoshoot Order ID and Absentees List” (Students &amp; Family Order IDs tab) as .xlsx or .csv.</div></div>`}
    <div class="field"><div class="label">Class</div><select id="puC"><option value="">Choose a class…</option>${cls.map((c) => `<option${c === sel ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    <input type="text" id="puQ" placeholder="Or search: name, student ID or sitting code" autocomplete="off">
    <div class="list" id="puL" style="margin-top:8px"></div>
    <div id="puD"></div>
    <h3>Settings</h3>
    <div class="pair"><div><div class="label">Collect from</div><input type="text" data-k="puPlace" placeholder="the school reception"></div><div><div class="label">بالعربية</div><input type="text" data-k="puPlaceAR" placeholder="استقبال المدرسة" dir="rtl"></div></div>
    <div class="field"><div class="label">Message language</div><select data-k="puLang"><option value="both">English + Arabic</option><option value="en">English</option><option value="ar">Arabic</option></select></div>
    <div class="row"><label class="btn">${P.rows.length ? 'Load a newer sitting list' : 'Load the sitting list'}<input type="file" id="puF" accept=".csv,.txt,.xlsx,.xls" hidden></label></div>
    <div class="hint">Names and sitting codes come from the company’s list. They stay on your devices and your Drive.</div>`);
  bind(v, db.prefs);
  const row = (r) => { const k = puKey(r), s = P.sent[k], got = P.got[k];
    return `<div class="item" data-pu="${esc(k)}"><div class="main"><div class="t">${esc(r.n)}</div><div class="s">${esc([r.c, r.t !== 'Student' && r.t, r.pw || 'No sitting'].filter(Boolean).join(' · '))}${got ? ' · <span class="cons ok">Collected</span>' : P.ready[k] ? ' · <span class="cons warn">Ready at reception</span>' : s ? ` · <span class="cons ok">Steps sent ${fmtDay(s.at)}</span>` : ''}</div></div></div>`; };
  const detail = (r) => {
    const k = puKey(r), s = P.sent[k];
    if (!r.pw) return `<div class="card"><div class="label">${esc(r.n)} · ${esc(r.c)}</div><div class="hint">No sitting code: absent or refused on photo day. Ask the photo company about a make-up sitting.</div></div>`;
    return `<div class="card" id="puCard"><div class="label">${esc(r.n)} · ${esc(puGrade(r.c))} · class ${esc(r.c)}${r.id && !/QTBZ/.test(r.id) ? ' · ID ' + esc(r.id) : ''}${r.t !== 'Student' ? ' · ' + esc(r.t) + ' sitting' : ''}</div>
      <div style="font-size:26px;font-weight:700;letter-spacing:1px;margin:8px 0">${esc(r.pw)}</div>
      <div class="row"><button class="btn" id="puCopy">Copy code</button><a class="btn" href="${esc(puUrl(r))}" target="_blank" rel="noopener">Open the sitting</a></div>
      <div class="field"><div class="label">Parent email or mobile (optional, not saved)</div><input type="text" id="puTo" placeholder="name@… or 974…" autocomplete="off"></div>
      <div class="row"><button class="btn primary" id="puWa">WhatsApp</button><button class="btn primary" id="puMail">Email</button><button class="btn" id="puMsg">Copy message</button></div>
      <div class="row"><button class="btn" id="puReady">${P.ready[k] ? '✓ Ready at reception' : 'Order arrived at school'}</button><button class="btn" id="puGot">${P.got[k] ? '✓ Collected ' + fmtDay(P.got[k].at) : 'Collected (signed)'}</button></div>
      ${s ? `<div class="hint">Steps sent ${fmtDay(s.at)} by ${esc(s.how)}.</div>` : ''}
      <details style="margin-top:8px"><summary>Preview the message</summary><pre style="white-space:pre-wrap;font:inherit;font-size:14px">${esc(puText(r, db.prefs.puLang))}</pre></details></div>`;
  };
  let cur = null;
  const open = (r) => {
    cur = r; $('#puD', v).innerHTML = detail(r); const k = puKey(r);
    const mark = (how) => { P.sent[k] = { at: Date.now(), how }; save(); };
    const to = () => ($('#puTo', v)?.value || '').trim();
    if (!r.pw) return;
    $('#puCopy', v).onclick = async () => toast((await copyText(r.pw)) ? 'Code copied' : 'Could not copy');
    $('#puWa', v).onclick = () => { const t = to(); mark('WhatsApp'); window.open(waHref(/@/.test(t) ? '' : t, puText(r, db.prefs.puLang)), '_blank'); render(); };
    $('#puMail', v).onclick = () => { const t = to(); mark('email'); location.href = mailHref(/@/.test(t) ? t : '', 'School photos: how to order · طريقة طلب الصور المدرسية', puText(r, db.prefs.puLang)); render(); };
    $('#puMsg', v).onclick = async () => { mark('copied message'); toast((await copyText(puText(r, db.prefs.puLang))) ? 'Message copied' : 'Could not copy'); render(); };
    $('#puReady', v).onclick = () => { if (P.ready[k]) delete P.ready[k]; else P.ready[k] = Date.now(); save(); render(); };
    $('#puGot', v).onclick = () => { if (P.got[k]) { if (!confirm('Undo collected?')) return; delete P.got[k]; } else P.got[k] = { at: Date.now(), staff: db.prefs.deskName || '' }; save(); render(); };
    $('#puD', v).scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const render = () => {
    const c = $('#puC', v).value, q = $('#puQ', v).value.trim().toLowerCase();
    const xs = q ? P.rows.filter((r) => (r.n + ' ' + r.id + ' ' + r.pw).toLowerCase().includes(q)).slice(0, 30) : c ? P.rows.filter((r) => r.c === c) : [];
    $('#puL', v).innerHTML = xs.map(row).join('') || (q || c ? '<div class="hint">No match.</div>' : '');
    $$('[data-pu]', v).forEach((el) => (el.onclick = () => open(xs.find((r) => puKey(r) === el.dataset.pu))));
    if (cur) open(cur);
  };
  $('#puC', v).onchange = (e) => { db.prefs.puClass = e.target.value; $('#puQ', v).value = ''; cur = null; $('#puD', v).innerHTML = ''; save(); render(); };
  $('#puQ', v).oninput = () => { cur = null; $('#puD', v).innerHTML = ''; render(); };
  $('#puF', v).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      let rows;
      if (/\.(xlsx|xls|xlsm)$/i.test(f.name)) { const X = await loadXLSX(); const wb = X.read(await f.arrayBuffer(), { type: 'array' }); const name = wb.SheetNames.find((n) => /order id/i.test(n) && /student/i.test(n)) || wb.SheetNames.find((n) => X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false }).slice(0, 5).some((r) => r.some((c) => /sitting password/i.test(String(c ?? ''))))) || wb.SheetNames[0]; rows = X.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false }); }
      else rows = splitRows(await f.text());
      const out = puImport(rows); toast(`Sitting list: ${out.filter((r) => r.pw).length} codes in ${puClasses().length} classes`, 4000); route();
    } catch (err) { toast('Could not read the list: ' + err.message, 5000); }
  };
  render();
}

// ================= strategic projects: yearbook, annual report, newsletters, media, partnerships, alumni, inventories =================
db.projects ||= [];
const AY = ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'];
const monName = (ym) => new Date(ym + '-15T12:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const nextMon = (ym, d) => { const [y, m] = ym.split('-').map(Number); const n = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; return `${n}-${String(d).padStart(2, '0')}`; };
const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };
const fromNow = (list) => list.filter((m) => m[1] >= '2026-12-01');
const PROJ_TPL = [
  { key: 'annual2627', name: 'Annual Report 2026–27', owner: 'PR (with Primary and Middle leadership)', feed: 'annual', icon: '📘',
    desc: 'The school’s annual report for AY 2026–27, Primary and Middle, in English and Arabic. Built month by month from logged entries, not at the end of the year. The 2025–26 consolidated review (December 2026) found wrong-year dates, missing Arabic, missing photos and unverified consent; this plan prevents that.',
    reqs: ['One entry per event, activity or achievement: reference, school (Primary / Middle), month, exact date (YYYY-MM-DD), English and Arabic title, English and Arabic report (60–120 words each), photo folder link, evidence (newsletter issue, post or document), review status', 'Use one shared entry log with the same columns as the 2025–26 Review sheet', 'Every date inside the reporting year (August 2026 – June 2027), checked against the newsletter or calendar', 'Photos only of students with media consent; 3–5 selected photos per entry', 'Both languages complete before an entry counts as ready (rewrite, not word-for-word translation)', 'No identifiable learning-support or personal information', 'Sections: Director’s message, Primary, Middle, partnerships and community, achievements and competitions, staff development, the year in numbers', 'Release: every held entry verified, photos approved, final bilingual review, Director sign-off'],
    ms: [['Collect August–November 2026 entries (Primary and Middle) and check dates, languages and photos', '2026-12-15', 'the entries for August–November 2026'],
      ...fromNow(AY.slice(3).map((ym) => [`Collect ${monName(ym)} entries (Primary and Middle)`, nextMon(ym, 5), `the entries for ${monName(ym)}`])),
      ...fromNow(AY.slice(3).map((ym) => [`Bi-weekly check: entry log complete (dates, both languages, photos, consent)`, `${ym}-20`])),
      ['Term 1 consolidated (August–December)', '2027-01-14'], ['Term 2 consolidated (January–March)', '2027-04-08'],
      ['Director’s and principals’ messages requested', '2027-05-13', 'the message for the annual report (English and Arabic) and a recent photo'], ['Year in numbers collected (students, events, partners, media reach)', '2027-06-10'],
      ['Term 3 consolidated (April–June)', '2027-06-24'], ['Final bilingual draft to leadership', '2027-06-28'], ['Design, Director sign-off and publish', '2027-09-30']] },
  { key: 'yearbook2627', name: 'Yearbook 2026–27', owner: 'PR (with Primary and Middle leadership)', feed: 'yearbook', icon: '📗',
    desc: 'The printed yearbook for AY 2026–27, following last year’s outline: covers, national leadership pages, messages, Primary and Middle sections with class pages and event pages.',
    reqs: ['Covers (outside and inside, front and back) with the school brand elements; back cover with tagline and contacts for both schools', 'HH the Amir and HH the late Father Amir pages with the approved wording (Arabic on top, English below)', 'Director’s message and principals’ messages: photo, Arabic and English in two columns', 'Primary: split page, lower and upper primary group photos, a class page per class (group photo, teachers, students in rows, names Arabic then English), activities photos, event pages (2 pages per event, 12–15 photos per page)', 'Middle: split page, group photo, class pages, event pages', 'Official photos of every student and teacher, including the make-up day (from School photos)', 'Names in English and Arabic checked by each class teacher', 'Event photos chosen every month into the yearbook folder, consent checked', 'Page list for the designer, one proof round and a corrections list'],
    ms: [['Agree the theme and page list (Outline & Tracker)', '2026-12-20'], ['Official photos complete, including make-up and group photos', '2027-01-31'],
      ...fromNow(AY.slice(3).map((ym) => [`Event photos for ${monName(ym)} chosen into the yearbook folder`, lastDay(ym)])),
      ['Name lists (English and Arabic) checked with class teachers', '2027-03-11', 'the class name lists checked (English and Arabic spelling)'], ['Director’s and principals’ messages and photos received', '2027-03-31', 'the yearbook message (English and Arabic) and a recent photo'],
      ['Page list and all content to the designer', '2027-04-15'], ['First proof checked: every name, photo and page', '2027-05-06'], ['Corrections done and final approval', '2027-05-27'], ['Printed', '2027-06-03'], ['Handed out before the last day', '2027-06-17']] },
  { key: 'nlP', name: 'Primary monthly letter to the community', owner: 'Primary leadership', feed: 'newsletter', icon: '✉️',
    desc: 'A monthly letter from the Primary Principal / Director to the school community. Staff send entries; each month’s entries are also logged for the yearbook and the annual report.',
    reqs: ['Entries from every grade team and department by the 20th', 'Letter drafted by the 25th, approved by the Principal, sent by the end of the month', 'Bilingual, with consent-checked photos', 'Every entry logged for the yearbook and annual report'],
    ms: fromNow(AY.slice(3).flatMap((ym) => [[`${monName(ym)} letter: entries in from staff`, `${ym}-20`, `your entries for the ${monName(ym)} letter`], [`${monName(ym)} letter: draft to the Principal`, `${ym}-25`], [`${monName(ym)} letter sent to parents`, lastDay(ym)]])) },
  { key: 'nlM', name: 'Middle School newsletter (Akhbarna)', owner: 'Middle leadership', feed: 'newsletter', icon: '📰',
    desc: 'The Middle School newsletter, run by the Middle School secretary. PR checks every two weeks that issues go out and that the entries reach the yearbook and annual report logs.',
    reqs: ['Issues sent on schedule by the Middle School secretary', 'Every item logged as an entry (date, both languages, photo folder)', 'Consent checked before photos are used'],
    ms: fromNow(AY.slice(3).flatMap((ym) => [[`Bi-weekly check: issues sent and entries logged`, `${ym}-01`, 'the latest newsletter issues and their photo folders'], [`Bi-weekly check: issues sent and entries logged`, `${ym}-15`, 'the latest newsletter issues and their photo folders']])) },
  { key: 'media2627', name: 'Photography & videography services', owner: 'PR', icon: '🎥',
    desc: 'Photo and video coverage for the year’s events: who covers what, the service agreement, and filing for the yearbook and annual report.',
    reqs: ['Coverage plan from the events calendar (which events need a photographer, videographer, reels)', 'Service PRF and scope of work for external coverage', 'Shot list and consent check for every event', 'Photos delivered to Drive within 48 hours, filed by month and event'],
    ms: [['Coverage plan for Term 2 events', '2026-12-20'], ['Service PRF / SOW for Terms 2–3', '2027-01-10'], ...fromNow(AY.slice(3).map((ym) => [`${monName(ym)} photos filed and tagged`, nextMon(ym, 3)]))] },
  { key: 'social2627', name: 'Social media content', owner: 'PR', icon: '📱',
    desc: 'Monthly content plan from the events calendar, bilingual captions, consent-checked media and a monthly report.',
    reqs: ['Content calendar each month from the events calendar', 'At least 3 posts a week; stories on event days', 'Bilingual captions, brand look, consent checked', 'Monthly report: posts, reach, top content'],
    ms: fromNow(AY.slice(3).flatMap((ym) => [[`Content calendar for ${monName(nextMon(ym, 1).slice(0, 7))}`, `${ym}-25`], [`${monName(ym)} social report`, nextMon(ym, 3)]])) },
  { key: 'alumni', name: 'Alumni engagement & legacy', owner: 'PR (with leadership)', icon: '🎓',
    desc: 'Keep graduates connected and build the school’s legacy: donations, alumni expertise, and cultural legacy.',
    reqs: ['Alumni register with consent to contact', 'Donation and giving ideas (named gifts, library, scholarships) through the approved route', 'Alumni expertise: speakers, mentors and judges at school events', 'Cultural legacy: heritage items, stories and the school archive'],
    ms: [['Alumni register set up (consent to contact)', '2027-01-31'], ['Legacy and giving ideas paper to the Director', '2027-02-28'], ['First alumni speaker or judge at an event', '2027-04-22'], ['Alumni invited to end-of-year events', '2027-06-01']] },
  { key: 'partners2627', name: 'Partnerships & sponsorship', owner: 'PR', icon: '🤝',
    desc: 'Partners and sponsors for the year’s sponsored events, kept in the entities register, with appreciation afterwards.',
    reqs: ['Entities register up to date (contacts, status, history)', 'A partner or sponsor for each sponsored event, confirmed 8 weeks before', 'Approval route before any agreement', 'Appreciation after each event: certificate, gift, thank-you post'],
    ms: [['Family Sports Day sponsor confirmed', '2026-12-13'], ['STEM Fair sponsor confirmed', '2027-02-25'], ['Middle Visual Arts Exhibition sponsor confirmed', '2027-03-04'], ['Primary STEAM & Visual Arts sponsor confirmed', '2027-03-10'], ['School Play sponsor confirmed', '2027-04-04'], ['Grade 5 and PS4 promotion sponsors confirmed', '2027-04-14'], ['Thank-you round for all partners of the year', '2027-06-24']] },
  { key: 'gifts', name: 'Corporate gifts inventory', owner: 'PR', icon: '🎁', stock: 'gift',
    desc: 'Corporate gifts for external entities and guests: what we hold, minimum levels, and who received what.',
    reqs: ['Every gift item in Stock under “Corporate gifts”, with a minimum level', 'Each gift given out logged with the entity and occasion', 'Reorder through a PRF before the stock runs out'],
    ms: [['Count gifts and set minimum levels', '2026-12-15'], ['Order gifts for Term 2 events (PRF)', '2027-01-10'], ...fromNow(AY.slice(3).map((ym) => [`${monName(ym)} gift count`, lastDay(ym)]))] },
  { key: 'store', name: 'PR store', owner: 'PR', icon: '🛍', stock: 'store',
    desc: 'School merchandise for sale: items, prices, stock and sales.',
    reqs: ['Item list and prices approved', 'Every item in Stock under “PR store”, with the price', 'Each sale logged; monthly count and reconciliation with the money received'],
    ms: [['Item list and prices approved', '2027-01-31'], ...fromNow(AY.slice(3).map((ym) => [`${monName(ym)} store count and reconciliation`, lastDay(ym)]))] },
];
const projById = (id) => db.projects.find((p) => p.id === id);
function projFromTpl(t) {
  return { id: uid('pj'), key: t.key, name: t.name, owner: t.owner, feed: t.feed || '', stock: t.stock || '', icon: t.icon, desc: t.desc, folder: '', status: 'active',
    reqs: t.reqs.map((x) => ({ id: uid('r'), text: x, done: false })), ms: t.ms.map(([text, due, ask]) => ({ id: uid('m'), text, due, done: false, ask: ask || false })).sort((a, b) => a.due.localeCompare(b.due)), created: Date.now() };
}
const msLate = (p) => p.ms.filter((m) => !m.done && m.due < today()).length;
const msNext = (p) => p.ms.filter((m) => !m.done).sort((a, b) => a.due.localeCompare(b.due))[0];
function projectsView() {
  const missing = PROJ_TPL.filter((t) => !db.projects.some((p) => p.key === t.key));
  const v = show('Projects', '#/hub/content', `
    <div class="hint">The year’s strategic projects with their requirements and milestones. Entries from staff (stories inbox) feed the newsletters, the yearbook and the annual report.</div>
    <div class="list">${db.projects.map((p) => { const n = msNext(p), late = msLate(p); return `<a class="item" href="#/project/${p.id}"><span style="font-size:22px">${p.icon || '🗂'}</span><div class="main"><div class="t">${esc(p.name)}</div><div class="s">${esc(p.owner)}${late ? ` · <span style="color:var(--red)">${late} late</span>` : ''}${n ? ' · next: ' + esc(n.text) + ' (' + fmtDay(new Date(n.due + 'T12:00').getTime()) + ')' : ' · all milestones done'}</div></div><span class="chev">›</span></a>`; }).join('') || '<div class="hint">No projects yet.</div>'}</div>
    ${missing.length ? `<button class="btn primary big" id="addStd" style="width:100%;margin-top:10px">Add the standard 2026–27 projects (${missing.length})</button><div class="hint">${missing.map((t) => esc(t.name)).join(' · ')}</div>` : ''}
    <button class="btn" id="addOwn" style="width:100%;margin-top:8px">+ Other project</button>`);
  if ($('#addStd', v)) $('#addStd', v).onclick = () => { for (const t of missing) db.projects.push(projFromTpl(t)); save(); toast(`Added ${missing.length} projects`); route(); };
  $('#addOwn', v).onclick = () => { const name = prompt('Project name'); if (!name) return; const p = projFromTpl({ key: uid('k'), name, owner: 'PR', icon: '🗂', desc: '', reqs: [], ms: [] }); db.projects.push(p); save(); go('#/project/' + p.id); };
}
function projectView(id) {
  const p = projById(id); if (!p) return location.replace('#/projects');
  const subs = p.feed ? db.subs.filter((s) => s.outlets?.[p.feed]) : [];
  const byMon = {}; for (const s of subs) { const ym = (s.date || '').slice(0, 7) || 'no date'; const sc = /middle/i.test(s.school) ? 'M' : /primary/i.test(s.school) ? 'P' : '?'; (byMon[ym] ||= { P: 0, M: 0, '?': 0 })[sc]++; }
  const showAll = location.hash.endsWith('?all');
  const ms = p.ms.slice().sort((a, b) => a.due.localeCompare(b.due)), open = ms.filter((m) => !m.done), shown = showAll ? ms : open.slice(0, 8);
  const v = show(p.name, '#/projects', `
    <div class="field"><div class="label">Owner</div><input type="text" data-k="owner"><div class="label" style="margin-top:8px">Project folder (Drive link)</div><input type="url" data-k="folder">
      ${p.folder ? `<a class="btn" href="${esc(p.folder)}" target="_blank" style="display:block;text-align:center;margin-top:6px">Open folder</a>` : ''}</div>
    <div class="hint">${esc(p.desc)}</div>
    ${p.stock ? `<a class="btn" href="#/stock?c=${p.stock}" style="display:block;text-align:center">Open ${esc(STOCK_CATS[p.stock])} in Stock</a>` : ''}
    <h3>Milestones · ${ms.filter((m) => m.done).length}/${ms.length} done${msLate(p) ? ` · <span style="color:var(--red)">${msLate(p)} late</span>` : ''}</h3>
    <div class="list">${shown.map((m) => `<div class="item ${m.done ? 'done' : ''}"><input type="checkbox" data-ms="${m.id}" ${m.done ? 'checked' : ''} style="width:24px;height:24px;accent-color:var(--green);flex:0 0 auto"><div class="main"><div class="t">${esc(m.text)}</div><div class="s">${!m.done && m.due < today() ? `<span style="color:var(--red)">due ${esc(m.due)}</span>` : esc(m.due)}${m.ask ? ' · ask by email' + (m.askedAt ? ' (asked ' + fmtDay(m.askedAt) + ')' : '') : ''}</div></div>${m.ask && !m.done ? `<button class="btn" data-ask="${m.id}" style="flex:none;width:auto;padding:4px 10px;font-size:15px">Ask</button>` : ''}</div>`).join('') || '<div class="hint">No milestones.</div>'}</div>
    <div class="row"><a class="btn" href="#/project/${p.id}${showAll ? '' : '?all'}">${showAll ? 'Show open only' : `Show all ${ms.length}`}</a><button class="btn" id="addMs">+ Milestone</button></div>
    ${p.feed ? `<h3>Entries logged (${subs.length})</h3><div class="card"><div class="hint" style="margin:0">${Object.keys(byMon).sort().map((k) => `${k === 'no date' ? 'No date' : monName(k)}: Primary ${byMon[k].P} · Middle ${byMon[k].M}${byMon[k]['?'] ? ' · not set ' + byMon[k]['?'] : ''}`).join('<br>') || 'None yet. Tag stories in the inbox with “' + esc(OUTLETS.find((o) => o[0] === p.feed)?.[1] || p.feed) + '”.'}</div></div>
      <div class="row"><a class="btn" href="#/inbox">Stories inbox</a><button class="btn" id="addEntry">+ Entry</button></div>` : ''}
    <h3>Requirements</h3>
    <div class="list">${p.reqs.map((r) => `<label class="item check" style="margin:0"><input type="checkbox" data-rq="${r.id}" ${r.done ? 'checked' : ''}><span style="flex:1">${esc(r.text)}</span></label>`).join('')}</div>
    <button class="btn" id="addRq" style="width:100%;margin-top:8px">+ Requirement</button>
    <button class="btn danger" id="del" style="width:100%;margin-top:14px">Delete this project</button>`);
  bind(v, p);
  $$('[data-ms]', v).forEach((c) => (c.onchange = () => { const m = p.ms.find((x) => x.id === c.dataset.ms); m.done = c.checked; m.doneAt = c.checked ? Date.now() : 0; save(); route(); }));
  $$('[data-rq]', v).forEach((c) => (c.onchange = () => { p.reqs.find((x) => x.id === c.dataset.rq).done = c.checked; save(); }));
  $$('[data-ask]', v).forEach((b) => (b.onclick = () => { const m = p.ms.find((x) => x.id === b.dataset.ask); m.askedAt = Date.now(); db.prefs.commsDone['ms_' + m.id] = Date.now(); save(); openMail(msMail(p, m)); }));
  $('#addMs', v).onclick = () => { const text = prompt('Milestone'); if (!text) return; const due = prompt('Due date (YYYY-MM-DD)', today()); if (!/^\d{4}-\d\d-\d\d$/.test(due || '')) return toast('Use YYYY-MM-DD'); p.ms.push({ id: uid('m'), text, due, done: false, ask: false }); save(); route(); };
  $('#addRq', v).onclick = () => { const text = prompt('Requirement'); if (!text) return; p.reqs.push({ id: uid('r'), text, done: false }); save(); route(); };
  if ($('#addEntry', v)) $('#addEntry', v).onclick = () => { const s = newSub({ status: 'approved', outlets: { [p.feed]: true, ...(p.feed === 'newsletter' ? { yearbook: true, annual: true } : {}) } }); db.subs.push(s); save(); go('#/sub/' + s.id); };
  $('#del', v).onclick = () => { if (confirm('Delete this project and its milestones?')) { db.projects = db.projects.filter((x) => x !== p); save(); go('#/projects'); } };
}

// ================= community: talents register, achievements to cheer, personal occasions to mark =================
// Students, staff, parents and alumni with talents and achievements beyond school (athletes, artists, public figures…),
// and personal occasions (weddings, births, graduations, illness, loss) so the school can send a message or a gesture.
// Everything stays on this phone. Public celebration only with permission (and media consent for students).
db.talents ||= []; db.occasions ||= [];
const TAL_AREAS = ['Sport', 'Arts & design', 'Music & performance', 'Quran & Arabic', 'Science & technology', 'Writing & media', 'Leadership & debate', 'Volunteering & community', 'Public figure', 'Other'];
const TAL_LEVELS = ['School', 'Local club', 'National', 'Regional (GCC / Arab)', 'International', 'Olympic / world'];
const SHARE = { public: ['Can be celebrated publicly', 'ok'], internal: ['School community only', 'warn'], private: ['Private: message only', 'bad'] };
const WHO = { student: 'Student', staff: 'Staff', parent: 'Parent', alumni: 'Alumni', other: 'Other' };
const OCC = {
  wedding: ['💍', 'Wedding', 'celebrate', (n) => `Dear ${n},\n\nOn behalf of Tariq Bin Ziad School, warmest congratulations on your wedding. We wish you a lifetime of happiness together.`, (n) => `${n}،\n\nبالنيابة عن أسرة مدرسة طارق بن زياد، نتقدم بأحر التهاني بمناسبة زواجكم، بارك الله لكما وبارك عليكما وجمع بينكما في خير.`],
  newborn: ['👶', 'New baby', 'celebrate', (n) => `Dear ${n},\n\nCongratulations from all of us at Tariq Bin Ziad School on the arrival of your new baby. May the little one be blessed with health and happiness.`, (n) => `${n}،\n\nتهانينا القلبية من أسرة مدرسة طارق بن زياد بمناسبة قدوم المولود الجديد، جعله الله من مواليد السعادة وقرة عين لكم.`],
  graduation: ['🎓', 'Family graduation', 'celebrate', (n) => `Dear ${n},\n\nCongratulations from Tariq Bin Ziad School on your family’s graduation. A proud moment for the whole family. We wish them every success.`, (n) => `${n}،\n\nتهانينا من أسرة مدرسة طارق بن زياد بمناسبة التخرج، لحظة فخر للعائلة كلها، مع تمنياتنا بدوام التوفيق والنجاح.`],
  achievement: ['🏆', 'Personal achievement', 'celebrate', (n) => `Dear ${n},\n\nCongratulations on this achievement. The Tariq Bin Ziad School community is proud of you.`, (n) => `${n}،\n\nألف مبروك هذا الإنجاز، أسرة مدرسة طارق بن زياد فخورة بكم.`],
  promotion: ['⭐', 'New role / promotion', 'celebrate', (n) => `Dear ${n},\n\nCongratulations on your new role. We wish you every success.`, (n) => `${n}،\n\nمبارك المنصب الجديد، مع تمنياتنا لكم بدوام التوفيق والنجاح.`],
  hajj: ['🕋', 'Hajj / Umrah', 'celebrate', (n) => `Dear ${n},\n\nHajj Mabrour. May Allah accept it from you. Welcome back from all of us at Tariq Bin Ziad School.`, (n) => `${n}،\n\nحج مبرور وسعي مشكور وذنب مغفور، وحمدًا لله على سلامتكم.`],
  welcome: ['👋', 'Welcome (new joiner)', 'celebrate', (n) => `Dear ${n},\n\nA warm welcome to Tariq Bin Ziad School. We are glad to have you with us.`, (n) => `${n}،\n\nأهلًا وسهلًا بكم في أسرة مدرسة طارق بن زياد، سعداء بانضمامكم إلينا.`],
  farewell: ['🌅', 'Farewell / retirement', 'celebrate', (n) => `Dear ${n},\n\nThank you for everything you have given to Tariq Bin Ziad School. We wish you all the best in the next chapter.`, (n) => `${n}،\n\nشكرًا لكم على كل ما قدمتموه لمدرسة طارق بن زياد، مع أطيب التمنيات في المرحلة القادمة.`],
  getwell: ['💐', 'Get well', 'support', (n) => `Dear ${n},\n\nWe are thinking of you and wish you a speedy recovery. Everyone at Tariq Bin Ziad School sends their best wishes.`, (n) => `${n}،\n\nنتمنى لكم الشفاء العاجل، لا بأس طهور إن شاء الله. مع خالص الدعاء من أسرة مدرسة طارق بن زياد.`],
  condolence: ['🤲', 'Condolence', 'support', (n) => `Dear ${n},\n\nOn behalf of Tariq Bin Ziad School, please accept our sincere condolences. Our thoughts and prayers are with you and your family.`, (n) => `${n}،\n\nإنا لله وإنا إليه راجعون. تتقدم أسرة مدرسة طارق بن زياد بخالص العزاء والمواساة، أحسن الله عزاءكم وغفر لفقيدكم.`],
  other: ['✉️', 'Other', 'celebrate', (n) => `Dear ${n},\n\n`, (n) => `${n}،\n\n`],
};
const GESTURES = [['message', 'Message'], ['card', 'Card'], ['flowers', 'Flowers'], ['gift', 'Gift'], ['visit', 'Visit'], ['post', 'Public post']];
const newTalent = (o = {}) => ({ id: uid('tl'), name: '', nameAR: '', who: 'student', cls: '', personId: '', area: 'Sport', detail: '', level: 'School', share: 'internal', contact: '', email: '', links: '', notes: '', wins: [], created: Date.now(), ...o });
const newOcc = (o = {}) => ({ id: uid('oc'), name: '', who: 'staff', type: 'wedding', date: today(), contact: '', email: '', gestures: { message: true }, done: {}, status: 'todo', notes: '', created: Date.now(), ...o });
const talById = (id) => db.talents.find((t) => t.id === id);
const occById = (id) => db.occasions.find((o) => o.id === id);
const occText = (o) => { const t = OCC[o.type] || OCC.other; return `${t[3](o.name || '')}\n\n${t[4](o.nameAR || o.name || '')}\n\nTariq Bin Ziad School · مدرسة طارق بن زياد`; };
function cheerText(t, w, kind) {
  const n = t.who === 'student' ? `Dear Parents of ${t.name}` : `Dear ${t.name}`, nA = t.who === 'student' ? `أولياء أمر ${t.nameAR || t.name} الكرام` : t.nameAR || t.name;
  return kind === 'luck'
    ? `${n},\n\nThe whole Tariq Bin Ziad School community is cheering for ${t.who === 'student' ? t.name : 'you'} at ${w.title}${w.date ? ' on ' + dayText(w.date) : ''}. Good luck. We are proud of you!\n\n${nA}،\n\nأسرة مدرسة طارق بن زياد تتمنى ${t.who === 'student' ? 'لابنكم' : 'لكم'} التوفيق في ${w.title}. كلنا فخر بكم!\n\nTariq Bin Ziad School · مدرسة طارق بن زياد`
    : `${n},\n\nCongratulations on ${w.result ? w.result + ' at ' : ''}${w.title}! The Tariq Bin Ziad School community is very proud${t.who === 'student' ? ' of ' + t.name : ' of you'}.\n\n${nA}،\n\nألف مبروك ${w.result ? w.result + ' في ' : ''}${w.title}! أسرة مدرسة طارق بن زياد فخورة ${t.who === 'student' ? 'بابنكم' : 'بكم'}.\n\nTariq Bin Ziad School · مدرسة طارق بن زياد`;
}
async function sendTo(c, text, subject) {
  if (c.phone || /^\+?\d[\d\s-]{6,}$/.test(c.contact || '')) { window.open(waHref(c.phone || c.contact, text), '_blank'); return 'WhatsApp'; }
  if (c.email) { location.href = mailHref(c.email, subject, text); return 'email'; }
  await shareText(text, 'Message'); return 'shared';
}
function talCanPost(t) {
  if (t.share !== 'public') return false;
  if (t.who === 'student') { const p = t.personId && db.lists.flatMap((l) => l.people).find((x) => x.id === t.personId); const c = p ? consentOf({ student: true, listId: p.id, consent: p.consent }) : ''; return /public/.test(c || ''); }
  return true;
}
function communityItems() {
  const out = [];
  for (const o of db.occasions.filter((x) => x.status !== 'done')) {
    const d = daysTo(o.date); if (d > 7 || d < -21) continue;
    const t = OCC[o.type] || OCC.other;
    out.push({ id: 'oc_' + o.id, icon: t[0], title: `${t[1]}: ${o.name}`, sub: `${WHO[o.who] || ''}${o.date ? ' · ' + fmtDay(new Date(o.date + 'T12:00').getTime()) : ''} · ${GESTURES.filter(([k]) => o.gestures[k] && !o.done[k]).map(([, n]) => n).join(', ') || 'mark done'}`, people: [{ role: WHO[o.who] || 'Contact', name: o.name, email: o.email, phone: o.contact }], mail: () => ({ to: o.email || '', subject: `${t[1]} · Tariq Bin Ziad School`, body: occText(o) }), sent: () => { o.done.message = Date.now(); }, href: '#/occasion/' + o.id });
  }
  for (const t of db.talents) for (const w of t.wins) {
    const d = daysTo(w.date);
    if (w.status === 'upcoming' && d >= 0 && d <= 7 && !w.luckAt) out.push({ id: 'wl_' + w.id, icon: '📣', title: `Wish ${t.name} good luck`, sub: `${esc(w.title)} · in ${d} days`, people: [{ role: t.who === 'student' ? 'Parent' : WHO[t.who], email: t.email, phone: t.contact }], mail: () => ({ to: t.email || '', subject: `Good luck from Tariq Bin Ziad School`, body: cheerText(t, w, 'luck') }), sent: () => { w.luckAt = Date.now(); }, href: '#/talent/' + t.id });
    if (w.status === 'result' && !w.cheerAt && d >= -30) out.push({ id: 'wc_' + w.id, icon: '🏆', title: `Celebrate ${t.name}`, sub: `${esc([w.result, w.title].filter(Boolean).join(' · '))}${talCanPost(t) ? ' · can be posted' : ''}`, people: [{ role: t.who === 'student' ? 'Parent' : WHO[t.who], email: t.email, phone: t.contact }], mail: () => ({ to: t.email || '', subject: `Congratulations from Tariq Bin Ziad School`, body: cheerText(t, w, 'congrats') }), sent: () => { w.cheerAt = Date.now(); }, href: '#/talent/' + t.id });
  }
  return out;
}
function communityView(tab = 'talents') {
  if (!['talents', 'occasions'].includes(tab)) tab = 'talents';
  const q = new URLSearchParams(location.hash.split('?')[1] || ''), area = q.get('a') || '';
  const pend = communityItems().length;
  const tals = db.talents.filter((t) => !area || t.area === area).sort((a, b) => TAL_LEVELS.indexOf(b.level) - TAL_LEVELS.indexOf(a.level) || a.name.localeCompare(b.name));
  const occ = db.occasions.slice().sort((a, b) => (a.status === 'done') - (b.status === 'done') || (b.date || '').localeCompare(a.date || ''));
  const v = show('Community', '#/relations', `
    <div class="hint">Talents and achievements to cheer, and personal occasions to mark with a message or a gesture. Kept on this phone only. ${pend ? `<a href="#/comms">${pend} to send in Communicate ›</a>` : ''}</div>
    <div class="seg"><a href="#/community/talents" class="${tab === 'talents' ? 'on' : ''}">Talents (${db.talents.length})</a><a href="#/community/occasions" class="${tab === 'occasions' ? 'on' : ''}">Occasions (${db.occasions.filter((o) => o.status !== 'done').length})</a></div>
    ${tab === 'talents' ? `
      <select id="area" style="margin:8px 0"><option value="">All areas</option>${TAL_AREAS.map((a) => `<option ${a === area ? "selected" : ""}>${a}</option>`).join("")}</select>
      <div class="list">${tals.map((t) => { const up = t.wins.filter((w) => w.status === 'upcoming').length; return `<a class="item" href="#/talent/${t.id}"><div class="main"><div class="t">${esc(t.name || 'Unnamed')}${t.cls ? ' · ' + esc(t.cls) : ''}</div><div class="s">${esc([WHO[t.who], t.area, t.detail, t.level].filter(Boolean).join(' · '))}${t.wins.length ? ` · ${t.wins.length} achievement${t.wins.length > 1 ? 's' : ''}` : ''}${up ? ` · <b>${up} coming up</b>` : ''} · <span class="cons ${SHARE[t.share][1]}">${SHARE[t.share][0]}</span></div></div><span class="chev">›</span></a>`; }).join('') || '<div class="hint">No one yet. Add students, staff, parents or alumni with a talent or a success outside school: athletes, artists, competitors, public figures.</div>'}</div>
      <div class="row" style="margin-top:10px"><button class="btn primary" id="addTal">+ Person</button><button class="btn" id="fromList">+ From the lists</button></div><div id="picker"></div>
      <button class="btn" id="csv" style="width:100%">Save the register (CSV)</button>` : `
      <div class="list">${occ.map((o) => { const t = OCC[o.type] || OCC.other; return `<a class="item ${o.status === 'done' ? 'done' : ''}" href="#/occasion/${o.id}"><span style="font-size:22px">${t[0]}</span><div class="main"><div class="t">${esc(t[1])}: ${esc(o.name || 'Unnamed')}</div><div class="s">${esc([WHO[o.who], o.date].filter(Boolean).join(' · '))} · ${o.status === 'done' ? 'done' : GESTURES.filter(([k]) => o.gestures[k]).map(([k, n]) => (o.done[k] ? '✓ ' : '') + n).join(', ')}</div></div><span class="chev">›</span></a>`; }).join('') || '<div class="hint">No occasions yet. Log a wedding, a new baby, a family graduation, an illness or a loss, and the school sends a message or a gesture.</div>'}</div>
      <div class="row" style="margin-top:10px;flex-wrap:wrap">${['wedding', 'newborn', 'graduation', 'getwell', 'condolence'].map((k) => [k, OCC[k]]).map(([k, t]) => `<button class="btn" data-occ="${k}" style="padding:6px 8px;font-size:14px">${t[0]} ${t[1]}</button>`).join('')}</div>
      <button class="btn primary" data-occ="other" style="width:100%;margin-top:6px">+ Occasion</button>`}`);
  if (tab === 'talents') {
    $('#area', v).onchange = (e) => go('#/community/talents' + (e.target.value ? '?a=' + encodeURIComponent(e.target.value) : ''));
    $('#addTal', v).onclick = () => { const t = newTalent(); db.talents.push(t); save(); go('#/talent/' + t.id); };
    $('#fromList', v).onclick = () => personPicker($('#picker', v), (p, list) => { const st = listKind(list) === 'students'; const t = newTalent({ name: p.nameEN || p.nameAR, nameAR: p.nameAR || '', who: st ? 'student' : 'staff', cls: st ? phClass(p) : p.roleEN || '', personId: p.id, email: st ? '' : p.email || '', contact: st ? '' : p.phone || '' }); db.talents.push(t); save(); go('#/talent/' + t.id); });
    $('#csv', v).onclick = () => { const qq = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`; const lines = [['Name', 'Who', 'Class / role', 'Area', 'Talent', 'Level', 'Permission', 'Achievements'].map(qq).join(',')].concat(db.talents.map((t) => [t.name, WHO[t.who], t.cls, t.area, t.detail, t.level, SHARE[t.share][0], t.wins.map((w) => [w.date, w.title, w.result].filter(Boolean).join(' ')).join('; ')].map(qq).join(',')));
      shareFiles([new File(['﻿' + lines.join('\r\n')], `Talents register ${today()}.csv`, { type: 'text/csv' })]); };
  } else $$('[data-occ]', v).forEach((b) => (b.onclick = () => { const o = newOcc({ type: b.dataset.occ, gestures: OCC[b.dataset.occ][2] === 'support' ? { message: true, flowers: b.dataset.occ === 'getwell', visit: b.dataset.occ === 'condolence' } : { message: true, card: true } }); db.occasions.push(o); save(); go('#/occasion/' + o.id); }));
}
function talentView(id) {
  const t = talById(id); if (!t) return location.replace('#/community/talents');
  const canPost = talCanPost(t);
  const v = show(t.name || 'Talent', '#/community/talents', `
    <div class="field"><div class="label">Name</div><input type="text" data-k="name"><input type="text" data-k="nameAR" dir="rtl" placeholder="الاسم" style="margin-top:6px">
      <div class="pair" style="margin-top:8px"><select data-k="who">${Object.entries(WHO).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select><input type="text" data-k="cls" placeholder="Class or role"></div>
      <div class="pair" style="margin-top:8px"><select data-k="area">${TAL_AREAS.map((a) => `<option>${a}</option>`).join('')}</select><select data-k="level">${TAL_LEVELS.map((a) => `<option>${a}</option>`).join('')}</select></div>
      <div class="label" style="margin-top:8px">Talent or what they do</div><input type="text" data-k="detail" placeholder="e.g. swimmer, Qatar national team">
      <div class="label" style="margin-top:8px">Permission</div><select data-k="share">${Object.entries(SHARE).map(([k, n]) => `<option value="${k}">${n[0]}</option>`).join('')}</select>
      ${t.who === 'student' ? `<div class="hint">${canPost ? 'Media consent allows public posts.' : t.share === 'public' ? '<span style="color:var(--red)">Media consent not confirmed for public posts: link to the student list or check consent.</span>' : ''}</div>` : ''}
      <div class="label" style="margin-top:8px">${t.who === 'student' ? 'Parent' : 'Contact'} WhatsApp / phone</div><input type="tel" data-k="contact">
      <div class="label" style="margin-top:8px">${t.who === 'student' ? 'Parent' : ''} email</div><input type="email" data-k="email">
      <div class="label" style="margin-top:8px">Links (profile, news)</div><input type="url" data-k="links">
      <div class="label" style="margin-top:8px">Notes (how the school can involve them: speaker, judge, mentor…)</div><textarea rows="2" data-k="notes"></textarea></div>
    <h3>Achievements &amp; competitions</h3>
    <div class="list">${t.wins.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map((w) => `<div class="item" style="flex-wrap:wrap"><div class="main"><div class="t">${esc(w.title)}</div><div class="s">${esc([w.date, w.level, w.status === 'upcoming' ? 'coming up' : w.result].filter(Boolean).join(' · '))}${w.luckAt ? ' · good luck sent' : ''}${w.cheerAt ? ' · congratulated' : ''}${w.postId ? ' · in stories inbox' : ''}</div></div>
      <div class="row" style="flex-basis:100%">${w.status === 'upcoming' ? `<button class="btn" data-luck="${w.id}">Good luck message</button><button class="btn" data-res="${w.id}">Add the result</button>` : `<button class="btn" data-cheer="${w.id}">Congratulate</button>${canPost ? `<button class="btn" data-post="${w.id}">Post / newsletter</button>` : ''}<a class="btn" href="#/certs">Certificate</a>`}<button class="btn" data-wdel="${w.id}" style="flex:none;width:auto">✕</button></div></div>`).join('') || '<div class="hint">None yet.</div>'}</div>
    <div class="row" style="margin-top:8px"><button class="btn" id="addUp">+ Coming up (competition, trip)</button><button class="btn" id="addWin">+ Achievement</button></div>
    <button class="btn danger" id="del" style="width:100%;margin-top:14px">Remove from the register</button>`);
  bind(v, t, (k) => { if (['who', 'share'].includes(k)) route(); });
  const addW = (status) => { const title = prompt(status === 'upcoming' ? 'Competition or event (e.g. Asian Youth Games, Doha)' : 'Achievement (e.g. Gold medal, Qatar Swimming Championship)'); if (!title) return; const date = prompt('Date (YYYY-MM-DD)', today()) || ''; const result = status === 'result' ? prompt('Result (e.g. 1st place, gold, finalist)', '') || '' : '';
    t.wins.push({ id: uid('w'), title, date: /^\d{4}-\d\d-\d\d$/.test(date) ? date : '', level: t.level, status, result }); save(); route(); };
  $('#addUp', v).onclick = () => addW('upcoming'); $('#addWin', v).onclick = () => addW('result');
  const W = (id2) => t.wins.find((w) => w.id === id2);
  $$('[data-luck]', v).forEach((b) => (b.onclick = async () => { const w = W(b.dataset.luck); await sendTo({ email: t.email, contact: t.contact }, cheerText(t, w, 'luck'), 'Good luck from Tariq Bin Ziad School'); w.luckAt = Date.now(); save(); setTimeout(route, 300); }));
  $$('[data-res]', v).forEach((b) => (b.onclick = () => { const w = W(b.dataset.res); const r = prompt('Result (e.g. 2nd place, silver, took part)', ''); if (r == null) return; w.result = r; w.status = 'result'; save(); route(); }));
  $$('[data-cheer]', v).forEach((b) => (b.onclick = async () => { const w = W(b.dataset.cheer); await sendTo({ email: t.email, contact: t.contact }, cheerText(t, w, 'congrats'), 'Congratulations from Tariq Bin Ziad School'); w.cheerAt = Date.now(); save(); setTimeout(route, 300); }));
  $$('[data-post]', v).forEach((b) => (b.onclick = () => { const w = W(b.dataset.post); const s = newSub({ status: 'approved', type: 'Achievement', date: w.date || today(), school: t.who === 'student' ? t.cls : '', titleEN: `${t.name}: ${[w.result, w.title].filter(Boolean).join(', ')}`, textEN: `${t.name}${t.cls ? ' (' + t.cls + ')' : ''} ${w.result ? 'achieved ' + w.result + ' at' : 'took part in'} ${w.title}.`, outlets: { social: true, newsletter: true, yearbook: true, annual: true }, from: 'Community register' }); db.subs.push(s); w.postId = s.id; save(); go('#/sub/' + s.id); }));
  $$('[data-wdel]', v).forEach((b) => (b.onclick = () => { if (confirm('Remove this entry?')) { t.wins = t.wins.filter((w) => w.id !== b.dataset.wdel); save(); route(); } }));
  $('#del', v).onclick = () => { if (confirm('Remove this person from the register?')) { db.talents = db.talents.filter((x) => x !== t); save(); go('#/community/talents'); } };
}
function occasionView(id) {
  const o = occById(id); if (!o) return location.replace('#/community/occasions');
  const t = OCC[o.type] || OCC.other, support = t[2] === 'support';
  const gifts = db.stock.filter((x) => x.cat === 'gift' && onHand(x) > 0);
  const v = show(t[1], '#/community/occasions', `
    <div class="field"><div class="label">Occasion</div><select data-k="type">${Object.entries(OCC).map(([k, x]) => `<option value="${k}">${x[0]} ${x[1]}</option>`).join('')}</select>
      <div class="label" style="margin-top:8px">For (name)</div><input type="text" data-k="name"><input type="text" data-k="nameAR" dir="rtl" placeholder="الاسم" style="margin-top:6px">
      <div class="pair" style="margin-top:8px"><select data-k="who">${Object.entries(WHO).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select><input type="date" data-k="date"></div>
      <div class="pair" style="margin-top:8px"><input type="tel" data-k="contact" placeholder="WhatsApp / phone"><input type="email" data-k="email" placeholder="Email"></div>
      <div class="label" style="margin-top:8px">Notes (who told us; keep it short and respectful)</div><textarea rows="2" data-k="notes"></textarea></div>
    ${support ? '<div class="hint">A private, personal message is usually best. Nothing is posted publicly.</div>' : ''}
    <h3>Message</h3>
    <div class="card"><textarea id="msg" rows="9" style="width:100%">${esc(o.msg || occText(o))}</textarea>
      <div class="row"><button class="btn primary" id="send">Send</button><button class="btn" id="reset">Reset text</button></div></div>
    <h3>Gestures</h3>
    <div class="list">${GESTURES.filter(([k]) => !(support && k === 'post')).map(([k, n]) => `<div class="item"><label class="check" style="flex:1;margin:0"><input type="checkbox" data-g="${k}" ${o.gestures[k] ? 'checked' : ''}> ${n}</label>${o.gestures[k] ? (o.done[k] ? `<span class="cons ok">Done ${fmtDay(o.done[k])}</span>` : `<button class="btn" data-gd="${k}" style="flex:none;width:auto;padding:4px 10px;font-size:15px">Mark done</button>`) : ''}</div>`).join('')}</div>
    ${o.gestures.gift ? `<div class="field"><div class="label">Gift from stock</div><select id="gift"><option value="">Choose a corporate gift…</option>${gifts.map((g) => `<option value="${g.id}">${esc(g.name)} (${onHand(g)} left)</option>`).join('')}</select>${gifts.length ? '' : '<div class="hint">No corporate gifts in Stock yet.</div>'}</div>` : ''}
    ${o.gestures.post && !support ? '<button class="btn" id="post" style="width:100%">Add to stories inbox (post / newsletter)</button>' : ''}
    <label class="check" style="margin-top:10px"><input type="checkbox" id="fin" ${o.status === 'done' ? 'checked' : ''}> All done</label>
    <button class="btn danger" id="del" style="width:100%;margin-top:14px">Delete</button>`);
  bind(v, o, (k) => { if (['type', 'who'].includes(k)) { delete o.msg; route(); } });
  $('#msg', v).oninput = (e) => { o.msg = e.target.value; save(); };
  $('#reset', v).onclick = () => { delete o.msg; save(); route(); };
  $('#send', v).onclick = async () => { const how = await sendTo({ email: o.email, contact: o.contact }, $('#msg', v).value, `${t[1]} · Tariq Bin Ziad School`); o.done.message = Date.now(); o.how = how; save(); setTimeout(route, 300); };
  $$('[data-g]', v).forEach((c) => (c.onchange = () => { o.gestures[c.dataset.g] = c.checked; save(); route(); }));
  $$('[data-gd]', v).forEach((b) => (b.onclick = () => { o.done[b.dataset.gd] = Date.now(); if (GESTURES.every(([k]) => !o.gestures[k] || o.done[k])) o.status = 'done'; save(); route(); }));
  if ($('#gift', v)) $('#gift', v).onchange = (e) => { const g = db.stock.find((x) => x.id === e.target.value); if (!g || !confirm(`Give one ${g.name} to ${o.name}?`)) return; g.moves.push({ at: Date.now(), qty: -1, note: `${t[1]}: ${o.name}` }); o.done.gift = Date.now(); o.giftName = g.name; save(); toast('Taken from stock'); route(); };
  if ($('#post', v)) $('#post', v).onclick = () => { const s = newSub({ status: 'new', type: 'Announcement', titleEN: `${t[1]}: ${o.name}`, outlets: { social: true, newsletter: true }, from: 'Community occasions' }); db.subs.push(s); o.done.post = Date.now(); save(); go('#/sub/' + s.id); };
  $('#fin', v).onchange = (e) => { o.status = e.target.checked ? 'done' : 'todo'; save(); };
  $('#del', v).onclick = () => { if (confirm('Delete this occasion?')) { db.occasions = db.occasions.filter((x) => x !== o); save(); go('#/community/occasions'); } };
}

// ================= year calendar: events, term dates, posts in one place =================
// The 2026–27 events and term dates ship with the app (calendar-2026-27.json, no internal notes) and are merged once,
// so they show up without an import. Internal details (VIP, SOW dates, notes) still come from the Drive import.
db.marks ||= [];
async function loadYearCalendar() {
  try {
    const c = await (await fetch('calendar-2026-27.json', { cache: 'no-cache' })).json();
    if (db.prefs.calVer === c.ver) return;
    let n = 0;
    for (const e of c.events) { const x = getEvent(e.id); if (!x) { db.events.push(newEvent({ ...e, fromCalendar: true })); n++; } else for (const [k, val] of Object.entries(e)) if (x[k] == null || x[k] === '') x[k] = val; }
    db.marks = c.marks; db.prefs.calVer = c.ver; save();
    if (n) { toast(`${n} events of the year added to the calendar`, 4000); if (/^#\/?$|^#\/calendar|^#\/events/.test(location.hash || '#/')) route(); }
  } catch { /* offline: try next time */ }
}
const PRIO = { high: ['High', 'bad'], medium: ['Medium', 'warn'], low: ['Low', ''] };
const evPrio = (e) => e.priority || 'medium';
const evEnd = (e) => e.dateTo || e.date;
const inRange = (iso, a, b) => iso >= a && iso <= (b || a);
function evFlags(e, evs = realEvents()) {
  const f = []; if (!e.date) return f;
  const near = evs.filter((x) => x !== e && x.date && !x.quick && Math.abs(daysTo(x.date) - daysTo(e.date)) <= 1 && (evOwner(x) === evOwner(e) || evOwner(x) === 'both' || evOwner(e) === 'both'));
  if (near.length) f.push(['Back-to-back: ' + near.map(t2).join(', '), 'warn']);
  const same = evs.filter((x) => x !== e && !near.includes(x) && x.date && !x.quick && inRange(e.date, x.date, evEnd(x)) && x.date === e.date);
  if (same.length) f.push(['Same day (PR coverage): ' + same.map(t2).join(', '), 'warn']);
  for (const m of db.marks) if ((m.school === 'both' || evOwner(e) === 'both' || m.school === evOwner(e)) && (inRange(e.date, m.date, m.dateTo) || inRange(m.date, e.date, evEnd(e))) && m.kind !== 'day') f.push([`During: ${m.title}`, m.kind === 'holiday' ? 'bad' : 'warn']);
  const wk = evs.filter((x) => x.date && !x.quick && Math.abs(daysTo(x.date) - daysTo(e.date)) <= 3).length;
  if (wk >= 3) f.push([`Busy week: ${wk} events`, 'warn']);
  return f;
}
const ymOf = (iso) => iso.slice(0, 7);
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 15); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
function calendarView() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const ym = qs.get('m') || ymOf(today()), f = qs.get('f') || '', sel = qs.get('d') || '';
  const evs = realEvents().filter((e) => e.date && (!f || f === 'posts' ? true : evOwner(e) === f || evOwner(e) === 'both'));
  const showEv = f !== 'posts', showPosts = !f || f === 'posts';
  const posts = showPosts ? db.posts.filter((p) => p.date) : [];
  const marks = db.marks.filter((m) => !f || f === 'posts' || m.school === 'both' || m.school === f);
  const [y, mo] = ym.split('-').map(Number), first = new Date(y, mo - 1, 1), days = new Date(y, mo, 0).getDate();
  const iso = (d) => `${ym}-${String(d).padStart(2, '0')}`;
  const onDay = (d) => ({ e: showEv ? evs.filter((e) => inRange(d, e.date, evEnd(e))) : [], p: posts.filter((p) => p.date === d), m: marks.filter((m) => inRange(d, m.date, m.dateTo)) });
  let cells = ''; for (let i = 0; i < first.getDay(); i++) cells += '<div></div>';
  for (let d = 1; d <= days; d++) { const k = iso(d), o = onDay(k), hol = o.m.some((m) => m.kind === 'holiday'), ex = o.m.some((m) => m.kind === 'exam');
    cells += `<a href="#/calendar?m=${ym}${f ? '&f=' + f : ''}&d=${k}" class="cal-d${k === today() ? ' today' : ''}${k === sel ? ' sel' : ''}${hol ? ' hol' : ex ? ' ex' : ''}"><b>${d}</b><span>${o.e.map((e) => `<i class="dot ${evPrio(e)}"></i>`).join('')}${o.p.map(() => '<i class="dot post"></i>').join('')}</span></a>`; }
  // agenda: the selected day, or the month
  const daysList = sel ? [sel] : Array.from({ length: days }, (_, i) => iso(i + 1));
  const ag = daysList.map((d) => { const o = onDay(d); const startE = o.e.filter((e) => e.date === d || d === daysList[0]), startM = o.m.filter((m) => m.date === d || d === daysList[0]);
    if (!startE.length && !o.p.length && !startM.length) return '';
    return `<h3>${esc(dayText(d))}${d === today() ? ' · today' : ''}</h3><div class="list">
      ${startM.map((m) => `<div class="item"><span style="font-size:20px">${m.kind === 'holiday' ? '🏖' : m.kind === 'exam' ? '📝' : '🏫'}</span><div class="main"><div class="t" style="color:var(--text2)">${esc(m.title)}</div><div class="s">${esc([m.dateTo && 'until ' + dayText(m.dateTo), m.school !== 'both' && OWNERS[m.school].replace(' leadership', '')].filter(Boolean).join(' · '))}</div></div></div>`).join('')}
      ${startE.map((e) => { const fl = evFlags(e, evs); return `<a class="item" href="#/event/${e.id}"><span style="font-size:20px">📅</span><div class="main"><div class="t">${esc(evTitle(e))}</div><div class="s"><span class="cons ${PRIO[evPrio(e)][1]}">${PRIO[evPrio(e)][0]}</span> · ${esc(OWNERS[evOwner(e)])}${e.dateTo && e.dateTo !== e.date ? ' · until ' + esc(dayText(e.dateTo)) : ''} · ${e.focalName ? 'focal ' + esc(e.focalName) : '<span style="color:var(--red)">no focal</span>'} · prep ${prepDone(e)}/${PREP.length} · ${postsFor(e).length} posts${fl.map(([t, c]) => ` · <span class="cons ${c}">${esc(t)}</span>`).join('')}</div></div><span class="chev">›</span></a>`; }).join('')}
      ${o.p.map(postRow).join('')}</div>`; }).join('');
  const next30 = realEvents().filter((e) => e.date && daysTo(e.date) >= 0 && daysTo(e.date) <= 30);
  const warn = next30.flatMap((e) => evFlags(e).filter(([t]) => /Back-to-back|holiday|exams/.test(t)).map(([t]) => `${t2(e)}: ${t}`));
  const v = show('Calendar', '#/hub/events', `
    <div class="card"><div class="label">Next 30 days: ${next30.length} events · ${next30.filter((e) => evPrio(e) === 'high').length} high priority · ${next30.filter((e) => !e.focalName).length} without a focal · ${db.posts.filter((p) => p.date && daysTo(p.date) >= 0 && daysTo(p.date) <= 30).length} posts</div>${warn.length ? `<div class="hint" style="margin:6px 0 0">${[...new Set(warn)].slice(0, 5).map((w) => '⚠︎ ' + esc(w)).join('<br>')}</div>` : ''}</div>
    <div class="seg">${[['', 'All'], ['primary', 'Primary'], ['middle', 'Middle'], ['posts', 'Posts']].map(([k, n]) => `<a href="#/calendar?m=${ym}${k ? '&f=' + k : ''}" class="${k === f ? 'on' : ''}">${n}</a>`).join('')}</div>
    <div class="row" style="align-items:center;margin:10px 0 4px"><a class="btn" href="#/calendar?m=${addMonths(ym, -1)}${f ? '&f=' + f : ''}" style="flex:none;width:auto">‹</a><b style="flex:1;text-align:center;font-size:18px">${esc(monName(ym))}</b><a class="btn" href="#/calendar?m=${addMonths(ym, 1)}${f ? '&f=' + f : ''}" style="flex:none;width:auto">›</a></div>
    <div class="cal">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<div class="cal-h">${d}</div>`).join('')}${cells}</div>
    <div class="hint"><i class="dot high"></i> high <i class="dot medium"></i> medium <i class="dot low"></i> low priority <i class="dot post"></i> post · shaded: holiday or exams${sel ? ` · <a href="#/calendar?m=${ym}${f ? '&f=' + f : ''}">show the whole month</a>` : ''}</div>
    ${ag || '<div class="hint" style="margin-top:12px">Nothing this month.</div>'}
    <div class="row" style="margin-top:12px"><a class="btn" href="#/planner">Content planner</a><a class="btn" href="#/events">Events list</a></div>`);
}

// ================= content planner: ideas → planned → in production → ready → scheduled → posted =================
// Columns follow the TBZ Content Calendar sheet (week, date, platform, format, pillar, idea, who, consent, caption, status, link).
db.posts ||= [];
const PILLARS = ['Two Languages, One Identity', 'Heritage in Practice', 'Global-Ready Minds', 'Reach & Return', 'Institutional & Achievement'];
const PFORMATS = ['Reel', 'Carousel', 'Single post', 'Story', 'Live'];
const PLATFORMS = ['Instagram feed', 'Instagram Story', 'Facebook', 'LinkedIn', 'YouTube', 'PUE Edunation', 'Website'];
const PWHO = ['Students', 'Staff & teachers', 'Alumni', 'Parents', 'Partner', '—'];
const PST = [['idea', 'Idea', ''], ['planned', 'Planned', ''], ['production', 'In production', 'warn'], ['ready', 'Ready', 'ok'], ['scheduled', 'Scheduled', 'ok'], ['posted', 'Posted', 'ok'], ['hold', 'On hold', 'bad']];
const pstName = (k) => (PST.find((x) => x[0] === k) || PST[0])[1];
const PROD = { Reel: ['Script / shot list', 'Filmed', 'Edited (music, subtitles EN/AR)', 'Cover image', 'Caption EN/AR', 'Consent checked', 'Approved'], Carousel: ['Photos or slides chosen', 'Slides designed', 'Caption EN/AR', 'Consent checked', 'Approved'], 'Single post': ['Photo or design', 'Caption EN/AR', 'Consent checked', 'Approved'], Story: ['Shots / frames', 'Text on screen', 'Consent checked'], Live: ['Run of show', 'Device and connection', 'Consent checked'] };
const newPost = (o = {}) => ({ id: uid('po'), title: '', pillar: '', format: 'Carousel', platform: 'Instagram feed', date: '', time: '', status: 'idea', eventId: '', who: 'Students', consent: 'N/A', captionEN: '', captionAR: '', assets: '', notes: '', checks: {}, link: '', storyRef: null, created: Date.now(), ...o });
const postById = (id) => db.posts.find((p) => p.id === id);
const postsFor = (e) => db.posts.filter((p) => p.eventId === e.id);
const pIdx = (s) => PST.findIndex((x) => x[0] === s);
const postLate = (p) => p.date && pIdx(p.status) < pIdx('ready') && p.status !== 'hold' && daysTo(p.date) <= 3;
function postRow(p) {
  const ev = p.eventId ? getEvent(p.eventId) : null, st = PST[pIdx(p.status)] || PST[0], ch = PROD[p.format] || [], done = ch.filter((c) => p.checks[c]).length;
  return `<a class="item" href="#/post/${p.id}"><span style="font-size:20px">${p.format === 'Reel' ? '🎬' : p.format === 'Story' ? '⏱' : p.format === 'Carousel' ? '🗂' : '🖼'}</span><div class="main"><div class="t">${esc(p.title || 'Untitled post')}</div><div class="s"><span class="cons ${st[2]}">${st[1]}</span> · ${esc([p.date ? dayText(p.date) + (p.time ? ' ' + p.time : '') : 'no date', p.format, p.platform, ev && t2(ev)].filter(Boolean).join(' · '))}${['planned', 'production'].includes(p.status) && ch.length ? ` · ${done}/${ch.length} made` : ''}${postLate(p) ? ' · <span style="color:var(--red)">not ready</span>' : ''}${p.who === 'Students' && p.consent === 'Pending' ? ' · <span style="color:var(--orange)">consent pending</span>' : ''}</div></div><span class="chev">›</span></a>`;
}
// A standard set of posts for an event: before, on the day, after.
function planEventPosts(e) {
  if (!e.date) return 0;
  const t = t2(e), pil = /national|heritage|nafla|garangao|ghabga|eid|islamic|qur|arabic/i.test(t) ? 'Heritage in Practice' : /exhibition|stem|steam|pyp|science|math|book|spelling/i.test(t) ? 'Global-Ready Minds' : 'Institutional & Achievement';
  const set = [[-5, 'Single post', 'Instagram feed', `Save the date: ${t}`, 'planned'], [0, 'Story', 'Instagram Story', `${t}: live stories on the day`, 'planned'], [1, 'Carousel', 'Instagram feed', `${t}: highlights`, 'planned'], [2, 'Reel', 'Instagram feed', `${t}: reel`, 'idea'], [3, 'Carousel', 'Facebook', `${t}: cross-post the best carousel`, 'idea']];
  const pri = evPrio(e); let n = 0;
  for (const [off, format, platform, title, status] of set) {
    if (pri === 'low' && ['Reel', 'Single post'].includes(format) && platform !== 'Instagram Story' && off < 0) continue;
    if (postsFor(e).some((p) => p.title === title)) continue;
    db.posts.push(newPost({ title, format, platform, pillar: pil, date: addDays(e.date, off), eventId: e.id, status, who: 'Students', consent: 'Pending', time: format === 'Story' ? '' : '18:00' })); n++;
  }
  save(); return n;
}
function plannerView() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || ''), tab = qs.get('t') || 'soon', evId = qs.get('event') || '';
  const ev = evId ? getEvent(evId) : null;
  let xs = db.posts.filter((p) => !evId || p.eventId === evId);
  const soon = xs.filter((p) => p.date && daysTo(p.date) >= -1 && daysTo(p.date) <= 14 && p.status !== 'posted').sort((a, b) => a.date.localeCompare(b.date));
  const tabs = [['soon', `Next 2 weeks (${soon.length})`], ...PST.map(([k, n]) => [k, `${n} (${xs.filter((p) => p.status === k).length})`])];
  const list = tab === 'soon' ? soon : xs.filter((p) => p.status === tab).sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const late = xs.filter(postLate).length;
  const upEv = realEvents().filter((e) => e.date && daysTo(e.date) >= 0 && daysTo(e.date) <= 45 && !postsFor(e).length);
  const v = show(ev ? 'Posts: ' + t2(ev) : 'Content planner', ev ? '#/event/' + ev.id : '#/hub/content', `
    <div class="card"><div class="label">${xs.filter((p) => p.status !== 'posted').length} in the pipeline · ${xs.filter((p) => p.status === 'ready' || p.status === 'scheduled').length} ready · ${late ? `<span style="color:var(--red)">${late} due within 3 days and not ready</span>` : 'nothing late'}</div>
      <div class="hint" style="margin:4px 0 0">Idea → planned (date, format) → in production (checklist) → ready (content, caption, consent) → scheduled → posted.</div></div>
    <div class="chips" style="margin:8px 0">${tabs.map(([k, n]) => `<a class="btn ${k === tab ? 'primary' : ''}" href="#/planner?t=${k}${evId ? '&event=' + evId : ''}" style="display:inline-block;width:auto;padding:5px 10px;font-size:14px;margin:2px">${esc(n)}</a>`).join('')}</div>
    <div class="list">${list.map(postRow).join('') || '<div class="hint">Nothing here.</div>'}</div>
    <div class="row" style="margin-top:10px"><button class="btn primary" id="addPost">+ Post idea</button>${ev ? '<button class="btn" id="planEv">Plan the standard posts</button>' : ''}</div>
    ${!ev && upEv.length ? `<button class="btn" id="planAll" style="width:100%">Plan posts for the ${upEv.length} events in the next 45 days</button>` : ''}
    <h3>Google Sheet (TBZ Content Calendar)</h3>
    <div class="hint">Import the Idea Bank and Content Calendar tabs (download the sheet as .xlsx, or a tab as .csv), and export the plan in the sheet's columns to paste back.</div>
    <div class="row"><label class="btn">Import from the sheet<input type="file" id="pImp" accept=".xlsx,.xls,.csv,.txt" hidden></label><button class="btn" id="pCopy">Copy rows for the sheet</button></div>
    <button class="btn" id="pCsv" style="width:100%">Save as CSV</button>`);
  $('#addPost', v).onclick = () => { const p = newPost({ eventId: evId, status: 'idea' }); db.posts.push(p); save(); go('#/post/' + p.id); };
  if ($('#planEv', v)) $('#planEv', v).onclick = () => { const n = planEventPosts(ev); toast(n ? `${n} posts planned` : 'Already planned'); route(); };
  if ($('#planAll', v)) $('#planAll', v).onclick = () => { let n = 0; for (const e of upEv) n += planEventPosts(e); toast(`${n} posts planned for ${upEv.length} events`); route(); };
  const rows = () => { const ws = (d) => (d ? 'Week of ' + addDays(d, -new Date(d + 'T12:00').getDay()) : ''); return [['Week', 'Date', 'Platform', 'Format', 'Pillar', 'Idea / title', 'Who featured', 'Consent confirmed?', 'Caption / notes', 'Status', 'Posted link'], ...db.posts.filter((p) => !evId || p.eventId === evId).sort((a, b) => (a.date || '9').localeCompare(b.date || '9')).map((p) => [ws(p.date), p.date, p.platform, p.format, p.pillar, p.title, p.who, p.consent, [p.captionEN, p.notes].filter(Boolean).join(' | '), pstName(p.status), p.link])]; };
  $('#pCopy', v).onclick = async () => toast((await copyText(rows().slice(1).map((r) => r.map((c) => String(c ?? '').replace(/[\t\n]/g, ' ')).join('\t')).join('\n'))) ? 'Copied: paste into the Content Calendar tab' : 'Could not copy');
  $('#pCsv', v).onclick = () => shareFiles([new File(['﻿' + rows().map((r) => r.map((c) => (/[",\n]/.test(String(c ?? '')) ? `"${String(c).replace(/"/g, '""')}"` : c ?? '')).join(',')).join('\r\n')], `Content plan ${today()}.csv`, { type: 'text/csv' })]);
  $('#pImp', v).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { const n = await importContentSheet(f); toast(`Imported ${n} posts and ideas`, 4000); route(); } catch (err) { toast('Could not read it: ' + err.message); } e.target.value = ''; };
}
const SHEET_ST = { 'not started': 'planned', scripted: 'production', filming: 'production', posted: 'posted', 'on hold': 'hold', ready: 'ready', scheduled: 'scheduled' };
async function importContentSheet(file) {
  let tabs = [];
  if (/\.(xlsx|xls)$/i.test(file.name)) { const X = await loadXLSX(); const wb = X.read(await file.arrayBuffer(), { type: 'array' }); tabs = wb.SheetNames.map((n) => X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false })); }
  else tabs = [splitRows(await file.text())];
  let n = 0;
  for (const rows of tabs) {
    const hi = rows.findIndex((r) => r.some((c) => /^idea( \/ title)?$/i.test(String(c ?? '').trim()))); if (hi < 0) continue;
    const head = rows[hi].map((h) => String(h ?? '').trim().toLowerCase()), col = (...ns) => head.findIndex((h) => ns.includes(h));
    const c = { idea: col('idea / title', 'idea'), date: col('date', 'target / posted date'), plat: col('platform'), fmt: col('format'), pil: col('pillar'), who: col('who featured', 'suggested “who”', 'suggested "who"'), cons: col('consent confirmed?'), cap: col('caption / notes', 'description'), st: col('status'), link: col('posted link', 'notes / link') };
    const g = (r, k) => (c[k] >= 0 ? String(r[c[k]] ?? '').trim() : '');
    const isBank = c.plat < 0;
    for (const r of rows.slice(hi + 1)) {
      const title = g(r, 'idea'); if (!title) continue;
      let date = g(r, 'date'); const dm = date.match(/(\d{4})-(\d\d)-(\d\d)/) || date.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); date = dm ? (dm[1].length === 4 ? dm[0] : `${dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}`) : '';
      if (db.posts.some((p) => p.title === title && (p.date || '') === date && p.platform === (g(r, 'plat') || p.platform))) continue;
      const fmt = PFORMATS.find((x) => g(r, 'fmt').toLowerCase().startsWith(x.toLowerCase().split(' ')[0])) || 'Carousel';
      const plat = PLATFORMS.find((x) => x.toLowerCase() === g(r, 'plat').toLowerCase()) || (isBank ? (fmt === 'Story' ? 'Instagram Story' : 'Instagram feed') : g(r, 'plat') || 'Instagram feed');
      const st = SHEET_ST[g(r, 'st').toLowerCase()] || 'planned';
      db.posts.push(newPost({ title, date, platform: plat, format: fmt, pillar: PILLARS.find((x) => x === g(r, 'pil')) || g(r, 'pil'), who: g(r, 'who') || '—', consent: g(r, 'cons') || 'N/A', notes: g(r, 'cap'), status: isBank && st === 'planned' && !date ? 'idea' : st, link: /^https?:/.test(g(r, 'link')) ? g(r, 'link') : '' })); n++;
    }
  }
  if (!n && !tabs.length) throw new Error('no rows'); save(); return n;
}
function postView(id) {
  const p = postById(id); if (!p) return location.replace('#/planner');
  if (p.captionEN || p.captionAR) p.checks['Caption EN/AR'] = true; if (p.consent === 'Yes' || (p.consent === 'N/A' && !/student|parent/i.test(p.who))) p.checks['Consent checked'] = true; if (p.storyRef) p.checks['Slides designed'] = p.checks['Slides designed'] || false;
  const ch = PROD[p.format] || [], i = pIdx(p.status), nx = PST[i + 1] && p.status !== 'hold' && p.status !== 'posted' ? PST[i + 1] : null;
  const ev = p.eventId ? getEvent(p.eventId) : null, story = p.storyRef ? getEvent(p.storyRef.eventId)?.stories.find((s) => s.id === p.storyRef.storyId) : null;
  const needConsent = /student|parent/i.test(p.who) && p.consent !== 'Yes';
  const v = show('Post', ev ? '#/planner?event=' + ev.id : '#/planner', `
    <div class="card"><div class="label"><span class="cons ${PST[i][2]}">${PST[i][1]}</span>${postLate(p) ? ' · <span style="color:var(--red)">due soon and not ready</span>' : ''}</div>
      <div class="row" style="margin-top:6px">${nx ? `<button class="btn primary" id="next">Mark ${esc(nx[1].toLowerCase())}</button>` : ''}${i > 0 && p.status !== 'hold' ? '<button class="btn" id="back">Step back</button>' : ''}<button class="btn" id="hold">${p.status === 'hold' ? 'Resume' : 'On hold'}</button></div></div>
    <div class="field"><div class="label">Idea / title</div><input type="text" data-k="title">
      <div class="pair" style="margin-top:8px"><div><div class="label">Publish date</div><input type="date" data-k="date"></div><div><div class="label">Time</div><input type="text" data-k="time" placeholder="18:00"></div></div>
      <div class="pair" style="margin-top:8px"><select data-k="format">${PFORMATS.map((x) => `<option>${x}</option>`).join('')}</select><select data-k="platform">${PLATFORMS.map((x) => `<option>${x}</option>`).join('')}</select></div>
      <div class="label" style="margin-top:8px">Pillar</div><select data-k="pillar"><option value="">—</option>${PILLARS.map((x) => `<option>${x}</option>`).join('')}</select>
      <div class="label" style="margin-top:8px">Event</div><select data-k="eventId"><option value="">No event</option>${realEvents().filter((e) => e.date).sort((a, b) => a.date.localeCompare(b.date)).map((e) => `<option value="${e.id}">${esc(e.date + ' · ' + t2(e))}</option>`).join('')}</select>
      <div class="pair" style="margin-top:8px"><div><div class="label">Who is featured</div><select data-k="who">${PWHO.map((x) => `<option>${x}</option>`).join('')}</select></div><div><div class="label">Consent confirmed?</div><select data-k="consent">${['N/A', 'Pending', 'Yes', 'No'].map((x) => `<option>${x}</option>`).join('')}</select></div></div>
      ${needConsent ? '<div class="hint" style="color:var(--orange)">Students or parents featured: confirm use-specific consent before it can be marked ready.</div>' : ''}</div>
    ${ch.length ? `<h3>Production · ${ch.filter((c) => p.checks[c]).length}/${ch.length}</h3><div class="list">${ch.map((c) => `<label class="item check" style="margin:0"><input type="checkbox" data-ck="${esc(c)}" ${p.checks[c] ? 'checked' : ''}><span style="flex:1">${esc(c)}</span></label>`).join('')}</div>` : ''}
    <div class="row" style="margin-top:8px">${story ? `<a class="btn primary" href="${storyHref(getEvent(p.storyRef.eventId), story)}">Open in the studio</a>` : `<button class="btn" id="studio">Make it in the studio</button>`}<button class="btn" id="ai">Captions with ${aiName()}</button></div>
    <div class="field"><div class="label">Caption (English)</div><textarea rows="4" data-k="captionEN"></textarea><div class="label" style="margin-top:8px">التعليق (عربي)</div><textarea rows="4" dir="rtl" data-k="captionAR"></textarea>
      <div class="label" style="margin-top:8px">Paste ${aiName()}'s answer here</div><textarea rows="2" id="aiIn" placeholder='{"captionEN": "…", "captionAR": "…"}'></textarea>
      <div class="label" style="margin-top:8px">Photos / video folder (Drive link)</div><input type="url" data-k="assets">
      <div class="label" style="margin-top:8px">Notes / brief</div><textarea rows="3" data-k="notes"></textarea>
      ${['scheduled', 'posted'].includes(p.status) ? '<div class="label" style="margin-top:8px">Posted link</div><input type="url" data-k="link">' : ''}</div>
    <div class="row"><button class="btn" id="copyCap">Copy caption</button><button class="btn" id="dup">Duplicate</button></div>
    <button class="btn danger" id="del" style="width:100%;margin-top:14px">Delete</button>`);
  bind(v, p, (k) => { if (['format', 'who', 'consent', 'date'].includes(k)) route(); });
  const setSt = (s) => { if (['ready', 'scheduled', 'posted'].includes(s) && /student|parent/i.test(p.who) && p.consent !== 'Yes') return toast('Confirm consent first'); if (s === 'ready' && !p.captionEN && !p.captionAR && p.format !== 'Story') return toast('Add the caption first'); if (['planned', 'scheduled'].includes(s) && !p.date) return toast('Set the publish date first');
    if (s === 'posted' && !p.link) { const l = prompt('Link to the post (optional)', ''); if (l) p.link = l.trim(); }
    p.status = s; p[s + 'At'] = Date.now(); save(); route(); };
  if ($('#next', v)) $('#next', v).onclick = () => setSt(nx[0]);
  if ($('#back', v)) $('#back', v).onclick = () => { p.status = PST[Math.max(0, i - 1)][0]; save(); route(); };
  $('#hold', v).onclick = () => { p.status = p.status === 'hold' ? (p.date ? 'planned' : 'idea') : 'hold'; save(); route(); };
  $$('[data-ck]', v).forEach((c) => (c.onchange = () => { p.checks[c.dataset.ck] = c.checked; if (c.checked && ['idea', 'planned'].includes(p.status)) p.status = 'production'; save(); route(); }));
  if ($('#studio', v)) $('#studio', v).onclick = () => { const e = ev || quickEvent(); const type = p.format === 'Reel' ? 'reel' : p.format === 'Carousel' ? 'carousel' : p.format === 'Story' ? 'story' : 'post';
    const before = e.stories.length; createPiece(e, type); const st = e.stories[before]; if (st) { st.label = p.title || st.label; p.storyRef = { eventId: e.id, storyId: st.id }; if (['idea', 'planned'].includes(p.status)) p.status = 'production'; save(); } };
  $('#ai', v).onclick = () => openAI(`Write an Instagram caption for a school post at Tariq Bin Ziad School (Qatar Foundation), in English and in Arabic (natural, not a word-for-word translation). Warm, factual, no exaggeration, 40–80 words each, 3–5 hashtags at the end including #TBZ #QatarFoundation. Do not name students.
Post: ${p.title}
Format: ${p.format} on ${p.platform}${p.pillar ? '\nContent pillar: ' + p.pillar : ''}${ev ? `\nEvent: ${evTitle(ev)} on ${evWhen(ev)}. ${ev.description || ''}` : ''}${p.notes ? '\nNotes: ' + p.notes : ''}
Answer only with JSON: {"captionEN": "...", "captionAR": "..."}`);
  $('#aiIn', v).onchange = (e) => { try { const o = parseAnswer(e.target.value); if (o.captionEN) p.captionEN = o.captionEN; if (o.captionAR) p.captionAR = o.captionAR; save(); route(); toast('Captions added'); } catch { toast('Paste the JSON answer'); } };
  $('#copyCap', v).onclick = async () => toast((await copyText([p.captionEN, p.captionAR].filter(Boolean).join('\n\n'))) ? 'Caption copied' : 'Could not copy');
  $('#dup', v).onclick = () => { const c = newPost({ ...p, id: undefined, title: p.title + ' (copy)', status: 'idea', storyRef: null, link: '', checks: {} }); c.id = uid('po'); db.posts.push(c); save(); go('#/post/' + c.id); };
  $('#del', v).onclick = () => { if (confirm('Delete this post?')) { db.posts = db.posts.filter((x) => x !== p); save(); go('#/planner'); } };
}

// ================= Capture: one box for whatever is on your mind =================
// You type or dictate; the app suggests where it belongs (task, request, event, post idea, opportunity,
// occasion, a win to cheer, or just a note); one tap files it in the right place and adds a line to the
// capture log. The log is kept in a Google Sheet in your Drive (feed v6), with a "Today" tab of actionables.
db.log ||= [];
const CAP = {
  task: ['✅', 'Task', 'Something I have to do'],
  request: ['🛒', 'Request', 'Purchase, approval, food, design'],
  event: ['📅', 'Event', 'Something happening on a date'],
  post: ['🗒', 'Post idea', 'Goes to the content planner'],
  engage: ['🤝', 'Opportunity', 'Partner, media, an invitation'],
  occasion: ['💐', 'Occasion', 'Wedding, baby, get well, condolence…'],
  talent: ['🏆', 'Win to cheer', 'A student or staff success'],
  note: ['📝', 'Just a note', 'Keep it in the log, no action'],
};
const CAP_RULES = [
  ['request', /\b(buy|order|purchas\w*|quotations?|quotes?|prf|sow|suppliers?|vendors?|printing|print|banners?|roll-?ups?|backdrops?|merch\w*|giveaways?|invoices?|imprest|petty cash)\b/i, 3],
  ['request', /\b(approval|approve|ncc|permit|catering|caterer|food|lunch|breakfast|coffee|snacks?|hospitality|artwork)\b/i, 2],
  ['post', /\b(post|reels?|stor(y|ies)|instagram|insta|carousel|caption|tiktok|linkedin|facebook|tweet|social media|publish|content idea)\b/i, 3],
  ['event', /\b(event|ceremony|assembly|visit|fair|workshop|conference|tournament|celebration|open day|exhibition|launch|parade|gala|festival|sports day|national day|graduation ceremony)\b/i, 2],
  ['engage', /\b(partner\w*|sponsor\w*|mou|embassy|ministry|journalist|newspaper|press|interview|media request|invited us|invitation|opportunity|collaborat\w*)\b/i, 2],
  ['occasion', /\b(married|wedding|got engaged|baby|newborn|gave birth|graduated|graduating|condolences?|passed away|died|funeral|sick|hospital\w*|surgery|get well|promoted|promotion|hajj|umrah|farewell|retir\w*|leaving us|new joiner|joined us)\b/i, 3],
  ['talent', /\b(won|wins|winner|champions?|championship|medals?|olympi\w*|selected for|representing|national team|trophy|first place|1st place|gold|silver|bronze|scholarship|qualified)\b/i, 3],
  ['task', /\b(send|call|email|e-mail|ask|remind|follow[- ]?up|check|prepare|draft|book|confirm|update|share|reply|meet|schedule|review|fix|submit|collect|need to|have to|must|don'?t forget|remember to|to ?do)\b/i, 2],
];
function capKinds(text) {
  const sc = {};
  for (const [k, re, w] of CAP_RULES) { const m = String(text).match(new RegExp(re.source, 'gi')); if (m) sc[k] = (sc[k] || 0) + w * Math.min(m.length, 2); }
  if (sc.talent && sc.occasion && /\b(won|winner|medal|champion)/i.test(text)) sc.talent += 2;
  if (sc.event && !capDate(text)) sc.event -= 1;
  const ranked = Object.keys(sc).filter((k) => sc[k] > 0).sort((a, b) => sc[b] - sc[a]);
  for (const k of ranked.length ? ['task', 'note'] : ['note', 'task']) if (!ranked.includes(k)) ranked.push(k);
  return ranked.concat(Object.keys(CAP).filter((k) => !ranked.includes(k)));
}
const capReqType = (s) => (/\b(fundrais\w*|donations?|charity|bake sale|raffle)\b/i.test(s) ? 'fundraising' : /\b(field trip|trip|excursion|guest speaker|workshop by|enrichment)\b/i.test(s) ? 'enrichment' : /\b(sponsor\w*|partnership|partner with)\b/i.test(s) ? 'partnership' : /\b(imprest|petty cash)\b/i.test(s) ? 'imprest' : /\b(approval|approve|ncc|permit)\b/i.test(s) ? 'approval' : /\b(food|cater\w*|lunch|breakfast|coffee|snacks?|hospitality)\b/i.test(s) ? 'food' : /\b(design|artwork|logo|branding)\b/i.test(s) && !/\b(buy|order|purchas)/i.test(s) ? 'design' : /\b(buy|order|purchas\w*|quot\w*|prf|print\w*|banners?|roll-?ups?|backdrops?|merch\w*|giveaways?|suppliers?)\b/i.test(s) ? 'procurement' : 'general');
const capOccType = (s) => (/married|wedding|engaged/i.test(s) ? 'wedding' : /baby|newborn|birth/i.test(s) ? 'newborn' : /condolence|passed away|died|funeral/i.test(s) ? 'condolence' : /sick|hospital|surgery|get well/i.test(s) ? 'getwell' : /graduat/i.test(s) ? 'graduation' : /promot/i.test(s) ? 'promotion' : /hajj|umrah/i.test(s) ? 'hajj' : /farewell|retir|leaving/i.test(s) ? 'farewell' : /joiner|joined|welcome/i.test(s) ? 'welcome' : 'other');
const MONS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function capDate(s) {
  const t = String(s).toLowerCase(), d0 = today(), wd0 = new Date(d0 + 'T12:00').getDay();
  const ymd = (y, m, d) => { if (m < 1 || m > 12 || d < 1 || d > 31) return ''; let iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; if (!y.toString().length || daysTo(iso) < -60) iso = `${+y + 1}${iso.slice(4)}`; return iso; };
  const Y = +d0.slice(0, 4); let m;
  if ((m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) return m[0];
  if (/\bday after tomorrow\b/.test(t)) return addDays(d0, 2);
  if (/\btomorrow\b/.test(t)) return addDays(d0, 1);
  if (/\b(today|tonight|asap|this morning|this afternoon)\b/.test(t)) return d0;
  if ((m = t.match(/\bin (\d+) days?\b/))) return addDays(d0, +m[1]);
  if ((m = t.match(/\bin (\d+) weeks?\b/))) return addDays(d0, 7 * m[1]);
  if (/\b(end of (the|this) week|this week)\b/.test(t)) return addDays(d0, (4 - wd0 + 7) % 7); // Thursday: last school day
  if (/\bnext week\b/.test(t)) return addDays(d0, ((0 - wd0 + 7) % 7) || 7); // next Sunday
  if ((m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+(\d{4}))?\b/))) return ymd(m[3] || Y, MONS.indexOf(m[2]) + 1, +m[1]);
  if ((m = t.match(/\b(jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/))) return ymd(Y, MONS.indexOf(m[1]) + 1, +m[2]);
  if ((m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) return ymd(m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : Y, +m[2], +m[1]); // day/month, as in Qatar
  if ((m = t.match(/\b(next\s+)?(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday)?\b/))) {
    const wd = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(m[2]); let ahead = (wd - wd0 + 7) % 7 || 7; if (m[1] && ahead < 7) ahead += 0;
    return addDays(d0, ahead);
  }
  return '';
}
const CAP_STOP = new Set('I We Our The This That Please Ok Okay So And But For From With To Ask Call Email Tell Remind Send Order Buy Need Remember Don\'t Grade Year School Primary Middle Secondary Qatar Doha TBZ PUE QF NCC PRF SOW Instagram Facebook TikTok LinkedIn Reel Story Post Today Tomorrow Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December Jan Feb Mar Apr Jun Jul Aug Sep Oct Nov Dec Mr Ms Mrs Dr Miss Day Week Sports National Family Event Arabic English Student Students Staff Teacher Teachers Parent Parents He She His Her They Their It'.split(' '));
function capWho(s) {
  const re = /\b(?:(Mr|Ms|Mrs|Dr|Miss|Ustadh|Ustadha)\.?\s+)?([A-Z][a-z'’-]+(?:\s+(?:Al|al|bin|bint|Bin|Bint|El|el)?-?\s?[A-Z][a-z'’-]+)?)/g;
  let m; while ((m = re.exec(s))) { const first = m[2].split(/\s+/)[0]; if (m[1] || !CAP_STOP.has(first)) return (m[1] ? m[1] + ' ' : '') + m[2]; }
  return '';
}
function capTitle(s) {
  let t = String(s).trim().split(/\n|(?<=[.!?])\s+/)[0] || '';
  t = t.replace(/^(ok(ay)?|so|um+|uh+|please|pls)[,\s]+/i, '').replace(/^(i|we) (need|have|must|should|want|got) to\s+/i, '').replace(/^(need|have|remember|don'?t forget) to\s+/i, '').replace(/^(remind me to|note( that)?:?|idea:?|todo:?)\s*/i, '');
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return t.length > 90 ? t.slice(0, 88).replace(/\s+\S*$/, '') + '…' : t;
}
const CAP_URGENT = /\b(urgent|urgently|asap|immediately|right away|today)\b/i;
// File the text where it belongs and add it to the log. o: { title, due, task: {...extra task fields} }
function capSave(text, kind, o = {}) {
  text = String(text || '').trim(); if (!text) return null;
  const title = o.title || capTitle(text), due = o.due ?? capDate(text), who = o.who ?? capWho(text);
  let ref = null, href = '';
  if (kind === 'task') {
    const t = newTask({ title, notes: text === title ? '' : text, due, urgent: CAP_URGENT.test(text), source: 'capture',
      forOthers: /\b(asked me|wants me|for (mr|ms|mrs|dr)\b)/i.test(text), requestedBy: /\b(asked me|wants me|from|for)\b/i.test(text) ? who : '', ...(o.task || {}) });
    db.tasks.push(t); ref = ['task', t.id]; href = '#/task/' + t.id;
  } else if (kind === 'request') {
    const r = newRequest(o.type || capReqType(text), { title, notes: text, needBy: due }); reqLog(r, 'Captured: ' + text.slice(0, 300)); db.requests.push(r); ref = ['request', r.id]; href = '#/req/' + r.id;
  } else if (kind === 'event') {
    const e = newEvent({ titleEN: title, date: due, description: text, owner: /\bmiddle\b/i.test(text) ? 'middle' : /\bprimary\b/i.test(text) ? 'primary' : '' }); db.events.push(e); ref = ['event', e.id]; href = '#/event/' + e.id;
  } else if (kind === 'post') {
    const p = newPost({ title, date: due, status: due ? 'planned' : 'idea', notes: text, format: /\b(reels?|video)\b/i.test(text) ? 'Reel' : /\bstor(y|ies)\b/i.test(text) ? 'Story' : /\bcarousel\b/i.test(text) ? 'Carousel' : 'Single post', platform: /\bstor(y|ies)\b/i.test(text) ? 'Instagram Story' : /linkedin/i.test(text) ? 'LinkedIn' : /facebook/i.test(text) ? 'Facebook' : 'Instagram feed' });
    db.posts.push(p); ref = ['post', p.id]; href = '#/post/' + p.id;
  } else if (kind === 'engage') {
    const g = newEngagement({ title, description: text, due, org: o.org || '' }); g.log.push({ at: Date.now(), text: 'Captured' }); db.engagements.push(g); ref = ['engage', g.id]; href = '#/engage/' + g.id;
  } else if (kind === 'occasion') {
    const c = newOcc({ name: who, type: capOccType(text), date: due || today(), notes: text, who: /\b(student|grade|class)\b/i.test(text) ? 'student' : /\b(parent|mother|father)\b/i.test(text) ? 'parent' : 'staff' }); db.occasions.push(c); ref = ['occasion', c.id]; href = '#/occasion/' + c.id;
  } else if (kind === 'talent') {
    const up = /\b(will|going to|selected|upcoming|next|qualified|representing)\b/i.test(text);
    const tl = newTalent({ name: who, who: /\b(teacher|staff|colleague|mr|ms|mrs|dr)\b/i.test(text) ? 'staff' : 'student', detail: title, notes: text });
    tl.wins.push({ id: uid('w'), title, date: due || (up ? '' : today()), level: /olympi|world|international/i.test(text) ? 'International' : /national|qatar/i.test(text) ? 'National' : 'School', status: up ? 'upcoming' : 'result', result: '' });
    db.talents.push(tl); ref = ['talent', tl.id]; href = '#/talent/' + tl.id;
  }
  const l = { id: uid('lg'), at: Date.now(), text, kind, title, due: due || '', ref, href, sent: '', done: false };
  db.log.unshift(l); save(); flushLogSoon();
  return l;
}
const capWhere = (l) => (l.href ? `<a href="${l.href}">Open ›</a>` : '');

// A note can be turned into something else later.
function capConvert(l, kind) {
  const n = capSave(l.text, kind, { title: l.title }); if (!n) return;
  db.log = db.log.filter((x) => x.id !== n.id); Object.assign(l, { kind, ref: n.ref, href: n.href, sent: '' }); save(); flushLogSoon(); return l;
}

// What became of each captured line: read live from the item it created.
function logStatus(l) {
  const [k, id] = l.ref || [];
  if (k === 'task') { const t = db.tasks.find((x) => x.id === id); return !t ? 'Removed' : t.status === 'done' ? 'Done' : isOverdue(t) ? 'Overdue' : 'Open'; }
  if (k === 'request') { const r = db.requests.find((x) => x.id === id); return !r ? 'Removed' : r.closed ? 'Closed' : reqStage(r)[1]; }
  if (k === 'event') { const e = getEvent(id); return !e ? 'Removed' : e.date && daysTo(e.date) < 0 ? 'Past' : 'Upcoming'; }
  if (k === 'post') { const p = db.posts.find((x) => x.id === id); return !p ? 'Removed' : (PST.find((s) => s[0] === p.status) || PST[0])[1]; }
  if (k === 'engage') { const g = engById(id); return !g ? 'Removed' : statusName(g.status); }
  if (k === 'occasion') { const c = db.occasions.find((x) => x.id === id); return !c ? 'Removed' : c.status === 'done' ? 'Done' : 'Open'; }
  if (k === 'talent') return db.talents.some((x) => x.id === id) ? 'In the register' : 'Removed';
  return l.done ? 'Done' : 'Noted';
}
const logClosed = (l) => ['Done', 'Closed', 'Past', 'Posted', 'Removed', 'Declined'].includes(logStatus(l));

// ---------- Today: what to act on, from everything in the app ----------
function actionables() {
  const out = [], add = (o) => out.push(o), soon = addDays(today(), 1);
  // Focal-person tasks are left out: the same ask is in "messages to send".
  for (const t of db.tasks.filter((x) => x.status !== 'done' && !x.id.startsWith('tf_') && ((x.due && x.due <= soon) || x.urgent))) {
    const d = t.due ? daysTo(t.due) : 0;
    add({ icon: '✅', area: 'Task', title: t.title || 'Untitled task', sub: !t.due ? 'Urgent' : d < 0 ? `<span style="color:var(--red)">${-d} day${d === -1 ? '' : 's'} overdue</span>` : d === 0 ? 'Due today' : 'Due tomorrow', due: t.due, href: '#/task/' + t.id, w: d < 0 ? 100 : d === 0 ? 92 : 80, id: 'tk_' + t.id });
  }
  for (const r of db.requests.filter((x) => !x.closed)) {
    if (reqWho(r) === 'me') { const lt = r.type === 'procurement' && r.stage <= 1 ? leadTime(r) : null; add({ icon: reqType(r).icon, area: 'Request', title: r.title || reqType(r).label, sub: `Your step: ${esc(reqStage(r)[1])}${lt?.late ? ' · <span style="color:var(--red)">past the PUE lead time</span>' : ''}`, due: r.needBy, href: '#/req/' + r.id, w: lt?.late ? 90 : 70, id: 'rq_' + r.id }); continue; }
    const nn = nextNudge(r); if (nn?.overdue && !nn.done) add({ icon: '🔔', area: 'Follow-up', title: `Nudge: ${r.title || reqType(r).label}`, sub: `${esc(reqPerson(r).name || roleName(reqWho(r)))} · ${esc(LADDER[nn.step][1])}`, href: '#/req/' + r.id, w: 74, id: 'nd_' + r.id });
  }
  const cm = commsItems(); if (cm.length) add({ icon: '📣', area: 'Communicate', title: `${cm.length} message${cm.length > 1 ? 's' : ''} to send`, sub: cm.slice(0, 2).map((x) => esc(x.title)).join(' · '), href: '#/comms', w: 76, id: 'comms' });
  for (const p of db.posts.filter(postLate)) { const d = daysTo(p.date); add({ icon: '🗒', area: 'Content', title: p.title || 'Post', sub: `${esc((PST.find((s) => s[0] === p.status) || PST[0])[1])} · ${d < 0 ? `<span style="color:var(--red)">was due ${-d} d ago</span>` : d === 0 ? 'goes out today' : 'goes out in ' + d + ' d'}`, due: p.date, href: '#/post/' + p.id, w: 88 - d, id: 'po_' + p.id }); }
  for (const e of realEvents().filter((x) => x.date && daysTo(x.date) >= 0 && daysTo(x.date) <= 14)) {
    const d = daysTo(e.date), pd = prepDone(e); if (pd >= PREP.length) continue;
    add({ icon: '📅', area: 'Event', title: t2(e), sub: `${d === 0 ? 'Today' : 'in ' + d + ' d'} · prep ${pd}/${PREP.length}`, due: e.date, href: '#/event/' + e.id, w: 82 - d, id: 'ev_' + e.id });
  }
  for (const p of db.projects || []) for (const m of p.ms.filter((x) => !x.done && x.due && daysTo(x.due) < 0 && !x.ask)) add({ icon: '🗂', area: 'Project', title: m.text, sub: `${esc(p.name)} · <span style="color:var(--red)">${-daysTo(m.due)} d late</span>`, due: m.due, href: '#/project/' + p.id, w: 66, id: 'ms_' + m.id });
  const mn = mailNew(); if (mn.length) add({ icon: '📥', area: 'Inbox', title: `${mn.length} to sort`, sub: mn.slice(0, 2).map((m) => esc((m.subject || '').slice(0, 40))).join(' · '), href: '#/in', w: 72, id: 'mail' });
  const tp = triPending(); if (tp.length) add({ icon: '📸', area: 'Photos', title: `${tp.length} photo set${tp.length > 1 ? 's' : ''} to triage`, sub: `${tp.reduce((n, b) => n + b.items.length, 0)} photos · next: ${esc(TRI_LABEL[tp[0].tri.step])}`, href: '#/triage', w: 64, id: 'tri' });
  const ns = db.subs.filter((s) => s.status === 'new').length; if (ns) add({ icon: '📥', area: 'Content', title: `${ns} new stor${ns > 1 ? 'ies' : 'y'} from staff to review`, sub: 'Stories inbox', href: '#/inbox', w: 62, id: 'subs' });
  const ne = db.engagements.filter((g) => g.status === 'new').length; if (ne) add({ icon: '🤝', area: 'Relations', title: `${ne} opportunit${ne > 1 ? 'ies' : 'y'} not routed yet`, sub: 'Send to leadership or pick a focal', href: '#/engage', w: 60, id: 'eng' });
  const nt = db.log.filter((l) => l.kind === 'note' && !l.done && Date.now() - l.at < 14 * 86400000).length; if (nt) add({ icon: '📝', area: 'Notes', title: `${nt} note${nt > 1 ? 's' : ''} to look at`, sub: 'Make each a task, or tick it off', href: '#/log?k=note', w: 40, id: 'notes' });
  return out.sort((a, b) => b.w - a.w);
}
const actRow = (a) => `<a class="item" href="${a.href}"><span style="font-size:22px">${a.icon}</span><div class="main"><div class="t">${esc(a.title)}</div><div class="s">${esc(a.area)} · ${a.sub}</div></div><span class="chev">›</span></a>`;
function todayHtml() {
  const xs = actionables();
  return `<h3>Today${xs.length ? ' · ' + xs.length + ' to act on' : ''}</h3>
    <div class="list">${xs.slice(0, 5).map(actRow).join('') || '<div class="hint" style="padding:10px 4px">Nothing due. Capture what comes up above.</div>'}
    ${xs.length > 5 ? `<a class="item" href="#/today"><div class="main"><div class="t">See all ${xs.length}</div></div><span class="chev">›</span></a>` : ''}</div>`;
}
function todayView() {
  const xs = actionables(), areas = [...new Set(xs.map((a) => a.area))];
  show('Today', '#/', `${areas.map((ar) => `<h3>${esc(ar)}</h3><div class="list">${xs.filter((a) => a.area === ar).map(actRow).join('')}</div>`).join('') || '<div class="hint">Nothing due.</div>'}
    <div class="hint">The same list is written to the “Today” tab of your capture log sheet each time the app syncs.</div>`);
}

// ---------- the capture box (home, and Tasks) ----------
function capBoxHtml() {
  return `<div class="card" id="capBox"><div class="label">What’s on your mind?</div>
    <textarea id="capIn" rows="2" placeholder="Type, or tap 🎤 and speak. e.g. “Order 300 flags for National Day by Thursday”"></textarea>
    ${micHtml('capIn')}
    <div id="capOut"></div>
    ${db.inbox.length ? `<div class="verify" style="margin-top:8px"><div class="label">${db.inbox.length} note${db.inbox.length > 1 ? 's' : ''} sent to ${aiName()}</div>
      <textarea id="capAns" rows="2" placeholder="Paste ${aiName()}’s answer here"></textarea>
      <div class="row" style="margin-bottom:0"><button class="btn primary" id="capAnsGo">File them</button><button class="btn" id="capRe">Copy again</button><button class="btn ghost" id="capClr">Clear</button></div></div>` : ''}
  </div>`;
}
function capPrompt(text) {
  const engs = db.engagements.filter((g) => !['done', 'declined'].includes(g.status)).map((g) => `- ${g.title}`).join('\n');
  return `I am the communications/PR focal of a school in Qatar (school week Sunday–Thursday). Sort my notes below into separate items. Today is ${today()}.
${engs ? 'My open engagements:\n' + engs + '\n' : ''}
Notes (spoken, may be messy):
"""
${text}
"""

For each item pick ONE kind:
- "task": something I must do
- "request": a purchase, an event approval, food/hospitality, a design or print review, petty cash
- "event": something happening on a date that the school runs or attends
- "post": an idea for a social media post
- "engage": an external partner, media, sponsor or invitation to follow up
- "occasion": a personal occasion of a colleague or family (wedding, new baby, graduation, get well, condolence, farewell)
- "talent": a student's or colleague's success or competition to cheer
- "note": information only, no action
Use first names only, and do not include any student's full name.
For tasks: "forOthers": true and "requestedBy" if someone asked me; "urgent" for a near deadline; size "big" (half a day+), "medium" (an hour) or "small" (minutes); if it needs a message, a short polite draft in the language the person expects.
Reply with ONLY one JSON code block:
{"items":[{"kind":"task","title":"","notes":"","due":"YYYY-MM-DD or empty","requestedBy":"","forOthers":false,"urgent":false,"size":"medium","emailTo":"","draftSubject":"","draftBody":""}]}`;
}
let capLast = null;
function wireCapBox(root, after = () => route()) {
  const inp = $('#capIn', root), out = $('#capOut', root);
  let kinds = [];
  const lines = () => inp.value.split(/\n+/).map((s) => s.replace(/^\s*[-•*\d.)]+\s*/, '').trim()).filter((s) => s.length > 2);
  const render = () => {
    const t = inp.value.trim();
    if (!t) { const last = capLast && Date.now() - capLast.at < 120000 ? capLast : null;
    out.innerHTML = last ? `<div class="hint" style="margin:6px 0 0">✓ Saved as ${esc(CAP[last.kind][1].toLowerCase())}: ${esc(last.title)} · ${capWhere(last)} · <a href="#" id="capUndo">Undo</a></div>` : ''; wireUndo(); return; }
    kinds = capKinds(t); const d = capDate(t), k = kinds[0], ls = lines();
    const extra = k === 'request' ? ' · ' + REQ_TYPES[capReqType(t)].label : k === 'occasion' ? ' · ' + OCC[capOccType(t)][1] : '';
    out.innerHTML = `<div class="hint" style="margin:6px 0">Looks like <b>${CAP[k][0]} ${esc(CAP[k][1])}${esc(extra)}</b>${d ? ' · ' + esc(dayText(d)) : ''}</div>
      <div class="row" style="margin-bottom:6px"><button class="btn primary" data-ck="${k}">Save as ${esc(CAP[k][1].toLowerCase())}</button></div>
      <div class="chips">${kinds.slice(1).map((x) => `<button class="chip" data-ck="${x}">${CAP[x][0]} ${esc(CAP[x][1])}</button>`).join('')}</div>
      <div class="row" style="margin:8px 0 0">${ls.length > 1 ? `<button class="btn" id="capEach">Save each line (${ls.length})</button>` : ''}<button class="btn" id="capAI">Sort with ${aiName()}</button></div>`;
    $$('[data-ck]', out).forEach((b) => (b.onclick = () => { capLast = capSave(t, b.dataset.ck); inp.value = ''; render(); after(capLast); }));
    if ($('#capEach', out)) $('#capEach', out).onclick = () => { const ss = ls.map((s) => capSave(s, capKinds(s)[0])); inp.value = ''; capLast = null; toast(`${ss.length} saved: ${Object.entries(ss.reduce((a, l) => ((a[CAP[l.kind][1]] = (a[CAP[l.kind][1]] || 0) + 1), a), {})).map(([k2, n]) => n + ' ' + k2.toLowerCase()).join(', ')}`, 4000); render(); after(); };
    $('#capAI', out).onclick = () => { db.inbox.push({ id: uid('n'), text: t, at: Date.now() }); inp.value = ''; save(); openAI(capPrompt(db.inbox.map((n) => n.text).join('\n---\n')), 'chatgpt'); after(); };
  };
  const wireUndo = () => { const u = $('#capUndo', out); if (u) u.onclick = (ev) => { ev.preventDefault(); capUndo(capLast); capLast = null; render(); after(); }; };
  inp.oninput = render; render(); wireMic($('#capBox', root));
  $('#capAnsGo', root)?.addEventListener('click', () => {
    try {
      const o = parseAnswer($('#capAns', root).value); const list = o.items || o.tasks || [];
      for (const p of list) {
        const kind = CAP[p.kind] ? p.kind : 'task', due = /^\d{4}-\d{2}-\d{2}$/.test(p.due || '') ? p.due : '';
        const g = kind === 'task' && db.engagements.find((x) => x.title && p.engagement && x.title.toLowerCase() === String(p.engagement).toLowerCase());
        capSave([p.title, p.notes].filter(Boolean).join('\n'), kind, { title: p.title || '', due, who: p.requestedBy || '', task: { engagementId: g?.id || '', requestedBy: p.requestedBy || '', forOthers: !!p.forOthers, urgent: !!p.urgent, size: ['big', 'medium', 'small'].includes(p.size) ? p.size : 'medium', emailTo: p.emailTo || '', draftSubject: p.draftSubject || '', draftBody: p.draftBody || '', source: p.source || 'capture' } });
      }
      db.inbox = []; save(); toast(`${list.length} filed`); after();
    } catch (e) { toast('Could not read that: ' + e.message, 5000); }
  });
  $('#capRe', root)?.addEventListener('click', () => openAI(capPrompt(db.inbox.map((n) => n.text).join('\n---\n')), 'chatgpt'));
  $('#capClr', root)?.addEventListener('click', () => { if (confirm('Delete the notes waiting for the AI answer?')) { db.inbox = []; save(); after(); } });
}
function capUndo(l) {
  if (!l) return; const [k, id] = l.ref || [];
  const drop = { task: 'tasks', request: 'requests', event: 'events', post: 'posts', engage: 'engagements', occasion: 'occasions', talent: 'talents' }[k];
  if (drop) db[drop] = db[drop].filter((x) => x.id !== id);
  if (l.sent) { l.kind = 'note'; l.ref = null; l.href = ''; l.done = true; l.title = '(undone) ' + l.title; } else db.log = db.log.filter((x) => x.id !== l.id);
  save(); flushLogSoon(); toast('Undone');
}

// ---------- the capture log ----------
function logView() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || ''); const k = qs.get('k') || '', open = qs.get('o') === '1';
  const xs = db.log.filter((l) => (!k || l.kind === k) && (!open || !logClosed(l)));
  const byDay = {}; for (const l of xs) (byDay[new Date(l.at).toISOString().slice(0, 10)] ||= []).push(l);
  const err = db.prefs.logErr, waiting = db.log.filter((l) => l.sent !== logSig(l)).length;
  const v = show('Capture log', '#/', `
    ${capBoxHtml()}
    <div class="card"><div class="label">Sheet in your Drive</div><div class="hint" style="margin:4px 0 0">${!feedBase() ? 'Link the people feed (Settings → People lists) to keep this log in a Google Sheet.' : err ? `<span style="color:var(--red)">${esc(/Unknown action/.test(err) ? 'Your feed script is older than v6. Update it (setup doc) to keep the log in a sheet.' : err)}</span>` : db.prefs.logUrl ? `<a href="${esc(db.prefs.logUrl)}" target="_blank">Open the capture log sheet</a> · ${waiting ? waiting + ' change(s) waiting' : 'up to date'}` : 'Created on the first sync.'}</div>
      <div class="row" style="margin:8px 0 0">${feedBase() ? '<button class="btn" id="sync">Sync now</button>' : ''}<button class="btn" id="csv">CSV</button></div></div>
    <div class="chips" id="kf"><a class="chip ${!k ? 'on' : ''}" href="#/log${open ? '?o=1' : ''}">All</a>${Object.entries(CAP).map(([x, c]) => `<a class="chip ${k === x ? 'on' : ''}" href="#/log?k=${x}${open ? '&o=1' : ''}">${c[0]} ${esc(c[1])}</a>`).join('')}</div>
    <label class="hint" style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="open" ${open ? 'checked' : ''}> Only what is still open</label>
    ${Object.entries(byDay).map(([d, ls]) => `<h3>${esc(dayText(d))}</h3><div class="list">${ls.map((l) => `<div class="item"><span style="font-size:20px">${CAP[l.kind]?.[0] || '•'}</span>
      <div class="main"><div class="t">${esc(l.title)}</div><div class="s">${esc(CAP[l.kind]?.[1] || '')} · ${esc(logStatus(l))}${l.due ? ' · ' + esc(l.due) : ''}${l.text !== l.title ? ' · ' + esc(l.text.slice(0, 80)) : ''}</div>
      ${l.kind === 'note' && !l.done ? `<div class="chips" style="margin-top:4px">${['task', 'request', 'event', 'post', 'engage'].map((x) => `<button class="chip" data-cv="${l.id}" data-k="${x}">→ ${esc(CAP[x][1])}</button>`).join('')}<button class="chip" data-nd="${l.id}">✓ Done</button></div>` : ''}</div>
      ${l.href ? `<a class="chev" href="${l.href}">›</a>` : ''}</div>`).join('')}</div>`).join('') || '<div class="hint">Nothing captured yet.</div>'}`);
  wireCapBox(v);
  $('#open', v).onchange = (e) => go(`#/log?${k ? 'k=' + k + '&' : ''}${e.target.checked ? 'o=1' : ''}`);
  $$('[data-cv]', v).forEach((b) => (b.onclick = () => { const l = db.log.find((x) => x.id === b.dataset.cv); capConvert(l, b.dataset.k); toast('Filed as ' + CAP[b.dataset.k][1].toLowerCase()); route(); }));
  $$('[data-nd]', v).forEach((b) => (b.onclick = () => { const l = db.log.find((x) => x.id === b.dataset.nd); l.done = true; save(); flushLogSoon(); route(); }));
  if ($('#sync', v)) $('#sync', v).onclick = async () => { await flushLog(true); toast(db.prefs.logErr ? 'Not synced: ' + db.prefs.logErr : 'Sheet updated ✓', 4000); route(); };
  $('#csv', v).onclick = () => { const qq = (c) => (/[",\n]/.test(String(c ?? '')) ? `"${String(c).replace(/"/g, '""')}"` : String(c ?? '')); const rows = db.log.map(logRow); shareFiles([new File(['﻿' + [LOG_COLS.map((c) => c[1]), ...rows.map((r) => LOG_COLS.map((c) => r[c[0]]))].map((r) => r.map(qq).join(',')).join('\r\n')], `TBZ PR capture log ${today()}.csv`, { type: 'text/csv' })]); };
}

// ---------- sync with the sheet (feed v6: action "log") ----------
const LOG_COLS = [['id', 'ID'], ['logged', 'Logged'], ['type', 'Type'], ['title', 'Title'], ['text', 'What I noted'], ['due', 'Due'], ['status', 'Status'], ['link', 'Open in the app']];
const logSig = (l) => [l.kind, l.title, l.due, logStatus(l)].join('|');
const appLink = (h) => (h ? location.origin + location.pathname + h : '');
const logRow = (l) => { const d = new Date(l.at); return { id: l.id, logged: `${d.toISOString().slice(0, 10)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, type: CAP[l.kind]?.[1] || l.kind, title: l.title, text: l.text, due: l.due || '', status: logStatus(l), link: appLink(l.href) }; };
let logTimer = 0;
function flushLogSoon() { clearTimeout(logTimer); logTimer = setTimeout(() => flushLog().catch(() => {}), 2500); }
async function flushLog(force = false) {
  if (!feedBase() || !navigator.onLine) return;
  const ch = db.log.filter((l) => l.sent !== logSig(l)).slice(0, 300);
  const today_ = actionables().slice(0, 60).map((a) => ({ area: a.area, what: a.title, detail: String(a.sub).replace(/<[^>]+>/g, ''), due: a.due || '', link: appLink(a.href) }));
  const tsig = JSON.stringify(today_);
  if (!ch.length && !force && tsig === db.prefs.logTodaySig && Date.now() - (db.prefs.logAt || 0) < 3 * 3600000) return;
  try {
    const j = await feedPost({ action: 'log', rows: ch.map(logRow), today: today_ });
    ch.forEach((l) => (l.sent = logSig(l))); db.prefs.logUrl = j.url || db.prefs.logUrl; db.prefs.logErr = ''; db.prefs.logTodaySig = tsig; db.prefs.logAt = Date.now(); save();
  } catch (e) { db.prefs.logErr = whyFailed(e); save(); }
}

// ================= Say it, and ChatGPT writes it =================
// One component for every "describe it and let ChatGPT fill it in" place: a big box you can speak into
// (🎤 button where the browser supports it, otherwise the keyboard microphone), an optional count,
// and one button. With an OpenAI API key in Settings the answer comes back by itself; without one,
// ChatGPT opens with the prompt and one tap on "Paste the answer" fills everything in.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let micOn = null;
function micHtml(id) {
  return SR ? `<div class="row" style="margin:6px 0 0"><button class="btn" data-mic="${id}" data-lang="en-GB">🎤 Speak English</button><button class="btn" data-mic="${id}" data-lang="ar-QA">🎤 تحدّث بالعربية</button></div>`
    : `<div class="hint" style="margin:4px 0 0">Tap 🎤 on the keyboard and speak.</div>`;
}
function wireMic(root) {
  $$('[data-mic]', root).forEach((b) => (b.onclick = () => {
    const ta = $('#' + b.dataset.mic, root);
    if (micOn) { const was = micOn.btn; micOn.rec.stop(); if (was === b) return; }
    const rec = new SR(); rec.lang = b.dataset.lang; rec.continuous = true; rec.interimResults = false;
    const label = b.textContent; b.textContent = '■ Stop'; b.classList.add('primary');
    micOn = { rec, btn: b };
    rec.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) { ta.value = (ta.value ? ta.value.replace(/\s*$/, ' ') : '') + e.results[i][0].transcript.trim(); ta.dispatchEvent(new Event('input', { bubbles: true })); } };
    rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') toast('Microphone: ' + e.error + '. You can use the 🎤 on the keyboard instead.', 4000); };
    rec.onend = () => { b.textContent = label; b.classList.remove('primary'); if (micOn?.rec === rec) micOn = null; };
    try { rec.start(); } catch (e) { rec.onend(); toast('Microphone not available here. Use the 🎤 on the keyboard.', 4000); }
  }));
}

// Direct answer with an OpenAI API key (optional, Settings → ChatGPT).
async function askAI(prompt) {
  const key = db.prefs.aiKey; if (!key || aiApp() !== 'chatgpt') return null;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 90000);
  try {
    const r = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: db.prefs.aiModel || 'gpt-4o-mini', messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_object' } }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status);
    return j.choices?.[0]?.message?.content || '';
  } finally { clearTimeout(t); }
}

// o: { id, title, hint, placeholder, go, counts:[..], count, obj, key (field on obj for the text), extra (html) }
function aiCardHtml(o) {
  const val = o.obj?.[o.key] || '';
  return `<div class="card aicard" id="${o.id}">
    <div class="label">${o.title}</div>${o.hint ? `<div class="hint" style="margin:2px 0 6px">${o.hint}</div>` : ''}
    <textarea id="${o.id}In" rows="${o.rows || 3}" class="prose" placeholder="${esc(o.placeholder || '')}">${esc(val)}</textarea>
    ${micHtml(o.id + 'In')}
    ${o.counts ? `<div class="label" style="margin-top:10px">How many?</div><div class="seg" data-count>${o.counts.map((n) => `<button data-v="${n}" class="${String(n) === String(o.count) ? 'on' : ''}">${n}</button>`).join('')}</div>` : ''}
    ${o.extra || ''}
    <button class="btn primary big" data-go style="margin-top:10px">✨ ${o.go}</button>
    <div data-back ${o.obj?.aiWaitAt && Date.now() - o.obj.aiWaitAt < 3600000 ? '' : 'hidden'} style="margin-top:8px">
      <div class="hint" style="margin:0 0 6px">In ${aiName()}, tap <b>Copy</b> under the answer, come back here and tap Paste.</div>
      <div class="row" style="margin:0"><button class="btn primary" data-paste>📋 Paste the answer</button><button class="btn" data-again>Open ${aiName()} again</button></div>
      <textarea data-ans rows="2" placeholder="…or long-press here and Paste" style="margin-top:6px"></textarea>
    </div></div>`;
}
// makePrompt(text, count) → prompt; apply(answerObject, text, count) → message (string) or throws.
function wireAI(root, o, makePrompt, apply) {
  const box = $('#' + o.id, root); if (!box) return;
  const inp = $('#' + o.id + 'In', box); let count = o.count;
  wireMic(box);
  inp.oninput = () => { if (o.obj && o.key) { o.obj[o.key] = inp.value; save(); } };
  $$('[data-count] button', box).forEach((b) => (b.onclick = () => { count = b.dataset.v; $$('[data-count] button', box).forEach((x) => x.classList.toggle('on', x === b)); if (o.onCount) o.onCount(count); }));
  const back = $('[data-back]', box), ans = $('[data-ans]', box);
  const use = (text) => {
    try { const msg = apply(parseAnswer(text), inp.value.trim(), count); if (o.obj) { delete o.obj.aiWaitAt; } save(); toast(msg || 'Done ✓', 3000); if (o.after) o.after(); else route(); return true; }
    catch (e) { toast('Could not read that: ' + e.message, 5000); return false; }
  };
  const go = async () => {
    const text = inp.value.trim();
    if (!text && !o.optional) { inp.focus(); return toast('Say or type what it is about first'); }
    if (micOn) micOn.rec.stop();
    const prompt = makePrompt(text, count);
    if (db.prefs.aiKey && aiApp() === 'chatgpt') {
      const btn = $('[data-go]', box), label = btn.textContent; btn.disabled = true; btn.textContent = '✨ Writing…';
      try { const a = await askAI(prompt); btn.disabled = false; btn.textContent = label; if (use(a)) return; }
      catch (e) { btn.disabled = false; btn.textContent = label; toast('Direct ChatGPT failed (' + e.message + '). Opening it instead.', 5000); }
    }
    if (o.obj) { o.obj.aiWaitAt = Date.now(); save(); }
    back.hidden = false; openAI(prompt, 'chatgpt');
  };
  $('[data-go]', box).onclick = go;
  $('[data-again]', box).onclick = () => openAI(makePrompt(inp.value.trim(), count), 'chatgpt');
  $('[data-paste]', box).onclick = async () => {
    let t = ''; try { t = await navigator.clipboard.readText(); } catch { /* not allowed */ }
    if (!t || !/[{[]/.test(t)) { ans.focus(); return toast('Long-press the box below and tap Paste', 3500); }
    use(t);
  };
  ans.addEventListener('input', () => { if (/[}\]]\s*`*\s*$/.test(ans.value.trim())) use(ans.value); });
}

// ---------- prompts ----------
function planPrompt2(ev, text, count, mode, focus) {
  const n = +count || 0;
  return `You help the PR team of a school make Instagram content for an event.

${eventContext(ev)}
${text ? `\nWhat I am telling you (spoken, may be messy):\n"""\n${text}\n"""\n` : ''}${focus ? `\nFocus only on: ${focus}\n` : ''}
${mode === 'done'
    ? `This already happened. Write ${n ? 'exactly ' + n : 'the right number of'} ready-to-post pieces from what I described, in the order it happened. Put the real moments I mentioned on screen; "shot" says which photo or clip to use.`
    : `Plan ${n ? 'exactly ' + n : 'about 8–12'} Instagram pieces in programme order, to be filmed on the day.`}
- Most are "coverage": footage with bilingual text on screen.
- Use kind "speaker" only when a person speaks to camera (usually a Reel, format "reel").
- Layouts: "cover" = opening title card (titleEN/titleAR); "caption" = narration line over footage (textEN/textAR); "quote" = key phrase from a speaker (textEN/textAR + speaker); "card" = coloured card without footage (titleEN/titleAR + textEN/textAR); "speaker" = name card (kind speaker).
- Formats: "story" (9:16, 24 h), "reel" (9:16 video), "post" (4:5).
- "shot" tells the photographer what to film: subject, framing, length.
- Do not write any student's full name; first names only if I gave them.
${STYLE_RULES}

Reply with ONLY one JSON code block, exactly this shape:
{
 "event": {"titleEN":"","titleAR":"","subEN":"date · place","subAR":"","captionEN":"","captionAR":"","hashtags":"#TBZ #QatarFoundation"},
 "speakers": [{"nameEN":"","nameAR":"","roleEN":"","roleAR":""}],
 "stories": [{"time":"09:00","label":"short name","kind":"coverage","layout":"caption","format":"story","shot":"","titleEN":"","titleAR":"","textEN":"","textAR":"","captionEN":"","captionAR":"","hashtags":"","speaker":"English name or empty","people":["English names of people seen speaking"]}]
}`;
}
function carouselPrompt(ev, st, text, count) {
  return `You write an Instagram carousel (4:5 slides) for a school.

${ev.quick ? `School: Tariq Bin Ziad School (TBZ), Qatar Foundation, Doha. Instagram ${db.prefs.handle}.` : eventContext(ev)}

What it is about (spoken, may be messy):
"""
${text}
"""

Write exactly ${+count || 5} slides. Slide 1 is a "cover" (titleEN/titleAR, subEN/subAR = date · place). Then "caption" slides (kickerEN/kickerAR = short heading, textEN/textAR = one or two lines over a photo), a "card" or "quote" where it helps, and end with a closing slide.
Do not write any student's full name.
${STYLE_RULES}

Reply with ONLY one JSON code block:
{"label":"short name","captionEN":"","captionAR":"","hashtags":"","slides":[{"layout":"cover","titleEN":"","titleAR":"","subEN":"","subAR":"","kickerEN":"","kickerAR":"","textEN":"","textAR":""}]}`;
}
const SLIDE_KEYS = ['titleEN', 'titleAR', 'textEN', 'textAR', 'kickerEN', 'kickerAR', 'subEN', 'subAR'];
function applyCarousel(st, o) {
  const xs = o.slides || o.stories || []; if (!xs.length) throw new Error('No slides in that answer');
  const old = st.slides || [];
  st.slides = xs.slice(0, 20).map((s, i) => {
    const sl = old[i] || newSlide();
    sl.template = CAROUSEL_FIELDS[s.layout] ? s.layout : i === 0 ? 'cover' : 'caption';
    for (const k of SLIDE_KEYS) sl[k] = s[k] ? String(s[k]).trim() : '';
    return sl;
  });
  if (o.label && (!st.label || st.label === 'Carousel')) st.label = o.label;
  for (const k of ['captionEN', 'captionAR']) if (o[k]) st[k] = o[k];
  if (o.hashtags) st.hashtags = tags(o.hashtags);
  return `${st.slides.length} slides written ✓`;
}

// ================= Photo sorter: media from WhatsApp groups, parents and Instagram =================
// Everything happens on this phone: photos and videos are read, compared and kept in this browser's
// storage (IndexedDB). Nothing is uploaded: not to Claude, ChatGPT, Drive or anywhere else.
// Similar-looking pictures are grouped (a 64-bit difference hash plus a colour histogram), exact or
// near duplicates (the same photo forwarded twice) are hidden, and the sharpest of each group is starred.
// You then nominate pictures for a carousel (up to 20), stories, posts and reels, and make them.
db.batches ||= [];
const PICKS = { carousel: ['🖼', 'Carousel', 'C', 20], story: ['⬚', 'Stories', 'S', 0], post: ['▢', 'Posts', 'P', 0], reel: ['▶︎', 'Reels', 'R', 0], skip: ['✕', 'Skip', '✕', 0] };
const SOURCES_M = ['Athar (Primary teachers)', 'Inspired (Middle teachers)', 'Parents', 'Instagram', 'Staff (other)', 'My camera', 'Other'];
const GROUP_T = { tight: 0.22, normal: 0.3, loose: 0.4 };
const newBatch = (o = {}) => ({ id: uid('mb'), name: '', eventId: '', school: '', source: SOURCES_M[0], note: '', items: [], tight: 'normal', created: Date.now(), ...o });
const isVideoFile = (f) => (f.type || '').startsWith('video/') || /\.(mov|mp4|m4v|3gp)$/i.test(f.name || '');

async function mediaPut(key, blob) { const d = await idb(); return new Promise((res, rej) => { const tx = d.transaction('media', 'readwrite'); tx.objectStore('media').put(blob, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); }
async function mediaGet(key) { const d = await idb(); return new Promise((res) => { const q = d.transaction('media').objectStore('media').get(key); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); }
async function mediaDel(keys) { const d = await idb(); return new Promise((res) => { const tx = d.transaction('media', 'readwrite'); const s = tx.objectStore('media'); keys.forEach((k) => s.delete(k)); tx.oncomplete = res; tx.onerror = res; }); }

// A frame to measure: the photo itself, or a frame about a third into the video.
function videoFrame(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file), el = document.createElement('video');
    let done = false; const fin = (v) => { if (done) return; done = true; clearTimeout(t); resolve(v); };
    const t = setTimeout(() => fin(null), 8000);
    el.muted = true; el.playsInline = true; el.preload = 'auto'; el.src = url;
    el.onloadedmetadata = () => { try { el.currentTime = Math.min(1, (el.duration || 2) / 3); } catch { fin(null); } };
    el.onseeked = () => fin({ el, w: el.videoWidth, h: el.videoHeight, dur: el.duration, url });
    el.onerror = () => fin(null);
  });
}
async function mediaFeatures(file) {
  let src = null, w = 0, h = 0, dur = 0, url = '';
  if (isVideoFile(file)) { const f = await videoFrame(file); if (f) ({ el: src, w, h, dur, url } = f); }
  else {
    try { src = await createImageBitmap(file); w = src.width; h = src.height; }
    catch { url = URL.createObjectURL(file); src = await loadImg(url); if (src) { w = src.naturalWidth; h = src.naturalHeight; } }
  }
  if (!src || !w) { if (url) URL.revokeObjectURL(url); return { w: 0, h: 0, dur, thumb: null }; }
  const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
  // thumbnail
  const k = 320 / Math.max(w, h); c.width = Math.round(w * k); c.height = Math.round(h * k); x.drawImage(src, 0, 0, c.width, c.height);
  const thumb = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.72));
  // 64×64 grey + colour for the measures
  c.width = c.height = 64; x.drawImage(src, 0, 0, 64, 64); const px = x.getImageData(0, 0, 64, 64).data;
  const g = new Float32Array(4096), hist = new Array(64).fill(0); let sum = 0;
  for (let i = 0; i < 4096; i++) { const r = px[i * 4], gg = px[i * 4 + 1], b = px[i * 4 + 2]; g[i] = 0.299 * r + 0.587 * gg + 0.114 * b; sum += g[i]; hist[(r >> 6) * 16 + (gg >> 6) * 4 + (b >> 6)]++; }
  let lap = 0, lap2 = 0, n = 0;
  for (let y = 1; y < 63; y++) for (let xx = 1; xx < 63; xx++) { const i = y * 64 + xx, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - 64] - g[i + 64]; lap += l; lap2 += l * l; n++; }
  const g16 = []; for (let by = 0; by < 16; by++) for (let bx = 0; bx < 16; bx++) { let t = 0; for (let y = 0; y < 4; y++) for (let xx = 0; xx < 4; xx++) t += g[(by * 4 + y) * 64 + bx * 4 + xx]; g16.push(Math.round(t / 16)); }
  // 9×8 difference hash
  c.width = 9; c.height = 8; x.drawImage(src, 0, 0, 9, 8); const d = x.getImageData(0, 0, 9, 8).data; let bits = '';
  for (let y = 0; y < 8; y++) for (let xx = 0; xx < 8; xx++) { const a = (y * 9 + xx) * 4, b2 = a + 4; bits += d[a] + d[a + 1] + d[a + 2] > d[b2] + d[b2 + 1] + d[b2 + 2] ? '1' : '0'; }
  let hash = ''; for (let i = 0; i < 64; i += 4) hash += parseInt(bits.slice(i, i + 4), 2).toString(16);
  if (src.close) src.close(); if (url) URL.revokeObjectURL(url); if (src.tagName === 'VIDEO') src.removeAttribute('src');
  return { w, h, dur, thumb, hash, hist: hist.map((v) => Math.round(v / 4.096) / 1000), sharp: Math.round(lap2 / n - (lap / n) ** 2), bright: Math.round(sum / 4096), g16 };
}
const POP = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
const hamming = (a, b) => { let n = 0; for (let i = 0; i < 16; i++) n += POP[parseInt(a[i], 16) ^ parseInt(b[i], 16)]; return n; };
const histDist = (a, b) => { let s = 0; for (let i = 0; i < 64; i++) s += Math.abs(a[i] - b[i]); return s / 2; };
const pixDiff = (a, b) => { if (!a || !b) return 255; let s = 0; for (let i = 0; i < 256; i++) s += Math.abs(a[i] - b[i]); return s / 256; };
const mDist = (a, b) => 0.55 * hamming(a.hash, b.hash) / 64 + 0.45 * histDist(a.hist, b.hist);

// Duplicates, groups (average linkage, in arrival order) and the best of each group.
function sortBatch(B) {
  const xs = B.items.filter((i) => i.hash);
  for (const i of B.items) { i.dup = ''; i.best = false; }
  for (let a = 0; a < xs.length; a++) for (let b = 0; b < a; b++) {
    if (xs[b].dup) continue;
    if (hamming(xs[a].hash, xs[b].hash) <= 4 && histDist(xs[a].hist, xs[b].hist) < 0.05 && pixDiff(xs[a].g16, xs[b].g16) < 2) { const keep = xs[a].w * xs[a].h > xs[b].w * xs[b].h ? xs[a] : xs[b], drop = keep === xs[a] ? xs[b] : xs[a]; drop.dup = keep.id; if (keep.pick && !drop.pick) { /* keep picks on the kept one */ } if (drop.pick && !keep.pick) { keep.pick = drop.pick; drop.pick = ''; } }
  }
  const T = GROUP_T[B.tight] || GROUP_T.normal;
  let cl = xs.filter((i) => !i.dup).map((i) => [i]);
  const avg = (A, C) => { let s = 0; for (const p of A) for (const q of C) s += mDist(p, q); return s / (A.length * C.length); };
  for (;;) {
    let best = null;
    for (let a = 0; a < cl.length; a++) for (let b = a + 1; b < cl.length; b++) { const d = avg(cl[a], cl[b]); if (d < T && (!best || d < best[0])) best = [d, a, b]; }
    if (!best) break;
    cl[best[1]] = cl[best[1]].concat(cl[best[2]]); cl.splice(best[2], 1);
  }
  const order = (i) => B.items.indexOf(i);
  cl.forEach((c) => c.sort((p, q) => order(p) - order(q)));
  cl.sort((p, q) => order(p[0]) - order(q[0]));
  for (const i of B.items) i.group = -1;
  cl.forEach((c, gi) => {
    const sh = c.map((i) => Math.log(1 + i.sharp)), mx = Math.max(...sh) || 1;
    let top = null, ts = -1;
    c.forEach((i, k) => { i.group = gi; const s = sh[k] / mx + Math.min(1, (i.w * i.h) / 3e6) * 0.3 - Math.abs(i.bright - 128) / 256; i.score = Math.round(s * 100); if (s > ts) { ts = s; top = i; } });
    if (top) top.best = true;
  });
  let gi = cl.length; for (const i of B.items) if (!i.hash) { i.group = gi++; i.best = true; } // videos we could not read: one group each
  for (const i of B.items) if (i.dup) i.group = B.items.find((x) => x.id === i.dup)?.group ?? i.group;
}
function autoPick(B) {
  const groups = {}; for (const i of B.items.filter((x) => !x.dup)) (groups[i.group] ||= []).push(i);
  const gs = Object.values(groups);
  for (const i of B.items) if (i.pick && i.pick !== 'skip') i.pick = '';
  const photos = gs.map((g) => g.filter((i) => i.kind === 'image').sort((a, b) => b.score - a.score)[0]).filter(Boolean);
  photos.slice(0, 20).forEach((i) => (i.pick = 'carousel'));
  // still room: a second photo from the biggest groups
  if (photos.length < 10) gs.filter((g) => g.length > 2).sort((a, b) => b.length - a.length).forEach((g) => { const n = B.items.filter((x) => x.pick === 'carousel').length; if (n >= 10) return; const s = g.filter((i) => i.kind === 'image' && !i.pick).sort((a, b) => b.score - a.score)[0]; if (s) s.pick = 'carousel'; });
  gs.forEach((g) => { const v = g.filter((i) => i.kind === 'video').sort((a, b) => b.score - a.score)[0]; if (v && !v.pick) v.pick = v.dur > 15 ? 'reel' : 'story'; });
}
const pickCount = (B, k) => B.items.filter((i) => i.pick === k && !i.dup).length;
const thumbURLs = new Map();
async function thumbURL(id) { if (thumbURLs.has(id)) return thumbURLs.get(id); const b = await mediaGet('th_' + id); const u = b ? URL.createObjectURL(b) : ''; thumbURLs.set(id, u); return u; }

function sorterView() {
  const xs = [...db.batches].sort((a, b) => b.created - a.created);
  const v = show('Photo sorter', '#/hub/content', `
    <div class="card"><div class="label">🔒 Sorted on this phone</div><div class="hint" style="margin:4px 0 0">Photos and videos you add here stay in this app on this device. They are not uploaded anywhere: not to Claude, ChatGPT or Drive.</div></div>
    <button class="btn primary big" id="nb">+ New batch</button>
    <div class="list">${xs.map((b) => { const ev = b.eventId && getEvent(b.eventId); return `<a class="item" href="#/sort/${b.id}"><span style="font-size:22px">📸</span><div class="main"><div class="t">${esc(b.name || (ev ? t2(ev) : 'Untitled batch'))}</div><div class="s">${b.items.length} items · ${esc(b.source)}${b.school ? ' · ' + esc(b.school) : ''} · ${Object.keys(PICKS).filter((k) => k !== 'skip').map((k) => pickCount(b, k) ? pickCount(b, k) + ' ' + PICKS[k][1].toLowerCase() : '').filter(Boolean).join(', ') || 'nothing picked'}</div></div><span class="chev">›</span></a>`; }).join('') || '<div class="hint">No batches yet.</div>'}</div>
    <h3>How to bring photos in</h3>
    <div class="hint"><b>iPhone, from WhatsApp (Athar, Inspired):</b> select the photos and videos → Share → <b>Send to TBZ PR</b> (the shortcut, set up once below) → choose Athar or Inspired. They land in the album <b>PR Inbox – Athar</b> or <b>PR Inbox – Inspired</b>. Then here: New batch → Add photos &amp; videos → Albums → that album → Select → drag across to pick them all.<br>
    <b>The teacher’s message:</b> long-press it → Copy, then in the batch tap “Paste the message I copied”.<br>
    <b>Laptop:</b> in WhatsApp Desktop or Web select the media → Download, then drag the files onto the batch.<br>
    <b>Instagram:</b> save the photo or video to Photos first, then add it the same way.</div>
    <details class="more"><summary>Set up the WhatsApp shortcut (once)</summary><div class="in hint" style="margin:0">
      <b>1.</b> In Photos: Albums → + → New Album → <b>PR Inbox – Athar</b>. Again for <b>PR Inbox – Inspired</b>.<br>
      <b>2.</b> Open the Shortcuts app → + (new shortcut) → name it <b>Send to TBZ PR</b>.<br>
      <b>3.</b> Tap ⓘ (or the name at the top) → turn on <b>Show in Share Sheet</b>. Where it says “Receive … from Share Sheet”, keep only <b>Images</b> and <b>Media</b>.<br>
      <b>4.</b> Add action <b>Choose from Menu</b>. Prompt: “Which group?”. Items: <b>Athar</b> and <b>Inspired</b>.<br>
      <b>5.</b> Under Athar add <b>Save to Photo Album</b>: Shortcut Input → album PR Inbox – Athar. Under Inspired the same, album PR Inbox – Inspired.<br>
      <b>6.</b> After “End Menu” add <b>Show Notification</b>: “Saved. Open TBZ PR to sort.” Tap Done.<br>
      <b>Test:</b> in WhatsApp select two photos → Share → scroll the apps row → More → add Send to TBZ PR to favourites. Next time it is one tap.<br>
      <b>Optional, to empty the album later:</b> new shortcut <b>Clear PR Inbox</b>: Find Photos where Album is PR Inbox – Athar → Delete Photos (it asks before deleting). Deleting from an album you made removes the photos from the phone, so only do it once they are sorted or in Drive.
    </div></details>
    <div class="hint" id="quota"></div>`);
  $('#nb', v).onclick = () => { const qs = new URLSearchParams(location.hash.split('?')[1] || ''); const b = newBatch({ eventId: qs.get('event') || '' }); db.batches.push(b); save(); go('#/sort/' + b.id); };
  navigator.storage?.estimate?.().then((e) => { if (e?.usage) $('#quota', v).textContent = `Using ${(e.usage / 1048576).toFixed(0)} MB on this device${e.quota ? ' of about ' + (e.quota / 1073741824).toFixed(1) + ' GB available' : ''}. Delete a batch when its posts are done to free space.`; });
}

function sortView(id) {
  const B = db.batches.find((x) => x.id === id); if (!B) return location.replace('#/sorter');
  const sel = new Set(); let hideDup = true, only = '';
  const evs = realEvents().filter((e) => e.date && daysTo(e.date) >= -45 && daysTo(e.date) <= 45).sort((a, b) => a.date.localeCompare(b.date));
  const v = show(B.name || 'Photo batch', '#/sorter', `
    <div class="field"><input type="text" data-k="name" placeholder="Name, e.g. QND Primary photos">
      <div class="pair" style="margin-top:8px"><select data-k="eventId"><option value="">No event</option>${evs.map((e) => `<option value="${e.id}">${esc(t2(e))} · ${esc(e.date)}</option>`).join('')}${B.eventId && !evs.some((e) => e.id === B.eventId) && getEvent(B.eventId) ? `<option value="${B.eventId}">${esc(t2(getEvent(B.eventId)))}</option>` : ''}</select>
      <select data-k="source">${SOURCES_M.map((s) => `<option>${s}</option>`).join('')}</select></div>
      <select data-k="school" style="margin-top:8px"><option value="">School: both / not set</option><option>Primary</option><option>Middle</option></select>
      <textarea data-k="note" rows="2" style="margin-top:8px" placeholder="What they wrote (the WhatsApp message): used later to write the captions"></textarea>
      <button class="btn" id="pasteNote" style="width:100%;margin-top:6px">📋 Paste the message I copied</button></div>
    <div class="dropzone" id="drop"><label class="btn primary big" style="margin:0">+ Add photos &amp; videos${B.items.length ? ` (${B.items.length} in, add more)` : ''}<input type="file" id="add" accept="image/*,video/*" multiple hidden></label><div class="hint" style="margin:6px 0 0">Or drop files here on a laptop. Read on this device only.</div></div>
    <div id="prog" hidden><div class="bar-p"><div></div></div><div class="hint center" id="progT"></div></div>
    <div id="body"></div>
    <h3>Google Drive</h3><div class="card" id="drv"></div>
    <button class="btn danger" id="delB" style="width:100%;margin-top:18px">Delete this batch (frees space)</button>`);
  const drv = () => driveCard(B, $('#drv', v));
  $('#delB', v).onclick = async () => { if (!confirm('Delete these photos and videos from this device? Stories already made from them lose their picture.')) return; await deleteBatch(B); go('#/sorter'); };
  bind($('.field', v), B, (k) => {
    if (k === 'name') $('#barTitle').textContent = B.name || 'Photo batch';
    if (k === 'source' && /Athar|Inspired/.test(B.source)) { B.school = /Athar/.test(B.source) ? 'Primary' : 'Middle'; $('[data-k=school]', v).value = B.school; save(); drv(); }
    if (['school', 'eventId', 'name'].includes(k)) drv();
  });
  $('#pasteNote', v).onclick = async () => { let t = ''; try { t = await navigator.clipboard.readText(); } catch { /* not allowed */ } if (!t) { $('[data-k=note]', v).focus(); return toast('Long-press the box and tap Paste', 3000); } B.note = (B.note ? B.note + '\n' : '') + t.trim(); $('[data-k=note]', v).value = B.note; save(); toast('Message added'); };
  const counts = () => Object.entries(PICKS).filter(([k]) => k !== 'skip').map(([k, p]) => `<span class="cons ${k === 'carousel' && pickCount(B, k) > 20 ? 'bad' : pickCount(B, k) ? 'ok' : ''}">${p[0]} ${p[1]} ${pickCount(B, k)}${p[3] ? '/' + p[3] : ''}</span>`).join(' ');
  const render = async () => {
    const items = B.items.filter((i) => (!hideDup || !i.dup) && (!only || (only === 'none' ? !i.pick : i.pick === only)));
    const groups = {}; for (const i of items) (groups[i.group] ||= []).push(i);
    const dups = B.items.filter((i) => i.dup).length;
    $('#body', v).innerHTML = !B.items.length ? '<div class="hint">Add the photos and videos you received. They are grouped by how they look, so similar shots sit together.</div>' : `
      <div class="card"><div>${counts()}</div>
        <div class="row" style="margin:8px 0 0"><button class="btn primary" id="auto">✨ Auto-pick</button><button class="btn" id="make">Make…</button></div>
        <a class="btn primary" href="#/reel/${B.id}" style="display:flex;width:100%;margin-top:6px;justify-content:center">🎬 Make ONE reel from this batch${B.reel ? ` · ${B.reel.sections.reduce((a, x) => a + x.clips.length, 0)} shots` : ''}</a>
        <div class="hint" style="margin:6px 0 0">${B.items.length} items · ${Object.keys(groups).length} groups${dups ? ` · ${dups} duplicate${dups > 1 ? 's' : ''} ${hideDup ? 'hidden' : 'shown'}` : ''} · ★ = sharpest of its group</div></div>
      <div class="chips" id="flt">${[['', 'All'], ['none', 'Not picked'], ...Object.entries(PICKS).map(([k, p]) => [k, p[1]])].map(([k, n]) => `<button data-f="${k}" class="${only === k ? 'on' : ''}">${n}</button>`).join('')}${dups ? `<button data-dup class="${hideDup ? '' : 'on'}">Duplicates</button>` : ''}</div>
      <div class="seg" id="tight" style="margin-top:8px">${Object.keys(GROUP_T).map((k) => `<button data-v="${k}" class="${(B.tight || 'normal') === k ? 'on' : ''}">${k === 'tight' ? 'Small groups' : k === 'normal' ? 'Normal' : 'Big groups'}</button>`).join('')}</div>
      ${Object.entries(groups).sort((a, b) => +a[0] - +b[0]).map(([g, xs], n) => `<h3>Group ${n + 1} · ${xs.length}</h3><div class="mgrid">${xs.map((i) => `<button class="mthumb ${sel.has(i.id) ? 'sel' : ''} ${i.dup ? 'dup' : ''} ${i.pick === 'skip' ? 'skip' : ''}" data-i="${i.id}"><img data-th="${i.id}" alt="">${i.kind === 'video' ? `<span class="mv">▶︎ ${i.dur ? Math.round(i.dur) + 's' : ''}</span>` : ''}${i.best ? '<span class="mb">★</span>' : ''}${i.pick && i.pick !== 'skip' ? `<span class="mp ${i.pick}">${PICKS[i.pick][2]}</span>` : ''}</button>`).join('')}</div>`).join('')}
      <div class="sticky-actions" id="act" ${sel.size ? '' : 'hidden'}><div class="hint center" style="margin:0 0 6px">${sel.size} selected · put in:</div>
        <div class="row" style="margin:0">${Object.entries(PICKS).map(([k, p]) => `<button class="btn ${k === 'skip' ? 'ghost' : ''}" data-p="${k}">${p[0]} ${p[1]}</button>`).join('')}</div>
        <div class="row" style="margin:6px 0 0"><button class="btn ghost" data-p="">Clear</button><button class="btn ghost" id="view1">View</button><button class="btn ghost" id="none">Deselect</button></div></div>`;
    for (const img of $$('[data-th]', v)) thumbURL(img.dataset.th).then((u) => { if (u) img.src = u; });
    $$('[data-i]', v).forEach((b) => (b.onclick = () => { const k = b.dataset.i; sel.has(k) ? sel.delete(k) : sel.add(k); b.classList.toggle('sel'); const a = $('#act', v); a.hidden = !sel.size; $('.hint', a).textContent = `${sel.size} selected · put in:`; }));
    $$('[data-p]', v).forEach((b) => (b.onclick = () => {
      const k = b.dataset.p;
      if (k === 'carousel' && pickCount(B, 'carousel') + [...sel].filter((x) => B.items.find((i) => i.id === x).pick !== 'carousel').length > 20) return toast('A carousel takes up to 20. Unpick some first.', 3500);
      for (const x of sel) { const i = B.items.find((y) => y.id === x); if (k === 'carousel' && i.kind === 'video') continue; i.pick = k; }
      sel.clear(); save(); render();
    }));
    $('#none', v)?.addEventListener('click', () => { sel.clear(); render(); });
    $('#view1', v)?.addEventListener('click', async () => { const x = [...sel][0]; const i = B.items.find((y) => y.id === x); const bl = await mediaGet('or_' + x); if (!bl) return toast('Not found on this device'); const u = URL.createObjectURL(bl); const o = document.createElement('div'); o.className = 'sheet'; o.innerHTML = `<div class="sheet-card" style="text-align:center">${i.kind === 'video' ? `<video src="${u}" controls playsinline style="max-width:100%;max-height:70vh"></video>` : `<img src="${u}" style="max-width:100%;max-height:70vh;border-radius:10px">`}<div class="hint">${i.w}×${i.h}${i.dur ? ' · ' + Math.round(i.dur) + ' s' : ''}</div><button class="btn big">Close</button></div>`; document.body.append(o); $('button', o).onclick = () => { o.remove(); URL.revokeObjectURL(u); }; });
    $$('[data-f]', v).forEach((b) => (b.onclick = () => { only = b.dataset.f; render(); }));
    $('[data-dup]', v)?.addEventListener('click', () => { hideDup = !hideDup; render(); });
    $$('#tight button', v).forEach((b) => (b.onclick = () => { B.tight = b.dataset.v; sortBatch(B); save(); render(); }));
    $('#auto', v)?.addEventListener('click', () => { autoPick(B); save(); render(); toast(`Picked: ${pickCount(B, 'carousel')} for the carousel, ${pickCount(B, 'story')} stories, ${pickCount(B, 'reel')} reels. Change anything by tapping.`, 4500); });
    $('#make', v)?.addEventListener('click', () => makeSheet(B));
  };
  const addFiles = async (files) => {
    files = [...files].filter((f) => /^(image|video)\//.test(f.type) || /\.(jpe?g|png|heic|webp|mov|mp4|m4v)$/i.test(f.name));
    // added before (same name and size): skip, so you can add in rounds and overlap without filling the phone
    const seen = new Set(B.items.map((i) => i.name + '|' + i.size)), before = files.length;
    files = files.filter((f) => !seen.has(f.name + '|' + f.size));
    if (before > files.length) toast(`${before - files.length} already in this batch, skipped`, 3000);
    if (!files.length) return;
    $('#prog', v).hidden = false; const bar = $('#prog .bar-p div', v);
    let n = 0, failed = 0;
    for (const f of files) {
      n++; $('#progT', v).textContent = `Reading ${n} of ${files.length} on this device…`; bar.style.width = Math.round(n / files.length * 100) + '%';
      const it = { id: uid('m'), kind: isVideoFile(f) ? 'video' : 'image', name: f.name, size: f.size, pick: '', at: Date.now(), taken: 0, tk: 1 };
      try { it.taken = (await takenAt(f)) || f.lastModified || 0; } catch { it.taken = f.lastModified || 0; }
      try {
        const ft = await mediaFeatures(f); Object.assign(it, { w: ft.w, h: ft.h, dur: ft.dur || 0, hash: ft.hash || '', hist: ft.hist || null, sharp: ft.sharp || 0, bright: ft.bright || 128, g16: ft.g16 || null });
        await mediaPut('or_' + it.id, f); if (ft.thumb) await mediaPut('th_' + it.id, ft.thumb);
        if (!ft.w && it.kind === 'image') { failed++; await mediaDel(['or_' + it.id]); continue; }
        B.items.push(it);
      } catch (e) { failed++; if (/quota|space/i.test(e?.message || '')) { toast('This device is out of space for more media. Delete an old batch.', 5000); break; } }
    }
    sortBatch(B); save(); $('#prog', v).hidden = true;
    toast(`${files.length - failed} added${failed ? `, ${failed} could not be read` : ''} · ${new Set(B.items.map((i) => i.group)).size} groups`, 4000); render();
  };
  $('#add', v).onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
  const dz = $('#drop', v);
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('over'); addFiles(e.dataTransfer.files); });
  render(); drv();
}

// ---------- Reel maker ----------
// Sections of shots (photos, and the best moments of videos) → a draft you can play → a 1080×1920 reel
// made frame by frame in high quality, plus a cover with cut-outs. All on this phone.
const REEL_SECS = ['Preparing', 'Bus', 'Operetta', 'Ardha', 'Choir', 'Teachers'];
const COVER_BG = [['#002554', 'Navy'], ['#6F1D46', 'Maroon'], ['#8A6A35', 'Gold'], ['#0E5E6F', 'Teal']];
const newReel = () => ({ sections: REEL_SECS.map((name) => ({ id: uid('rs'), name, capAR: '', capEN: '', clips: [] })), photoLen: 2.5, vidLen: 3, bpm: '', coverFirst: true, dip: false, trans: 'energy', sound: 'clips', v38: 1, music: null, cover: { bg: '#002554', titleAR: '', titleEN: '', cutouts: [] } });
const shortSide = (i) => Math.min(i.w || 0, i.h || 0);
const qBadge = (i) => { const s = shortSide(i); return !s ? '' : s < 720 ? '<span class="mq bad">low</span>' : s < 1080 ? '<span class="mq">720p</span>' : ''; };
const momentURLs = new Map();
async function momentURL(id, k) { const key = 'mt_' + id + '_' + k; if (momentURLs.has(key)) return momentURLs.get(key); const b = await mediaGet(key); const u = b ? URL.createObjectURL(b) : ''; momentURLs.set(key, u); return u; }
async function analyseVideo(B, it) {
  const blob = await mediaGet('or_' + it.id); if (!blob) return;
  const win = +B.reel.vidLen || 3;
  let r;
  try { r = await findMoments(blob, { win, max: 3 }); }
  catch { const d = it.dur || win, s0 = Math.max(0, Math.min(d * 0.3, d - win)); r = { dur: it.dur, moments: [{ s: +s0.toFixed(2), e: +Math.min(d, s0 + win).toFixed(2), score: 40, thumb: null }] }; }
  it.moments = []; it.mwin = +B.reel.vidLen || 3;
  for (let k = 0; k < r.moments.length; k++) { const m = r.moments[k]; if (m.thumb) await mediaPut('mt_' + it.id + '_' + k, m.thumb); momentURLs.delete('mt_' + it.id + '_' + k); it.moments.push({ s: m.s, e: m.e, score: m.score, abs: m.abs, shake: m.shake, light: m.light }); }
  it.mv = 2;
  if (!it.dur && r.dur) it.dur = r.dur;
  save();
}
let whiteEl = null;
async function whiteElement() {
  if (whiteEl) return whiteEl;
  await ensureElements(); if (!elementSvg) return null;
  const svg = elementSvg.replace('<svg ', '<svg width="946" height="813" ').replace(/#bc9a60/gi, '#ffffff');
  return (whiteEl = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)));
}
async function reelCover(B) {
  const C = B.reel.cover, cuts = [];
  for (const k of C.cutouts) { const b = await mediaGet('rc_' + k); if (!b) continue; try { cuts.push(trimAlpha(await createImageBitmap(b))); } catch { const im = await loadImg(URL.createObjectURL(b)); if (im) cuts.push(trimAlpha(im)); } }
  const c = document.createElement('canvas'); c.width = RW; c.height = RH;
  drawCover(c.getContext('2d'), { cutouts: cuts, bg: C.bg, titleAR: C.titleAR, titleEN: C.titleEN, element: await whiteElement() });
  return { canvas: c, cuts };
}

function reelView(id) {
  const B = db.batches.find((x) => x.id === id); if (!B) return location.replace('#/sorter');
  const R = (B.reel ||= newReel());
  if (!R.v38) { R.dip = false; R.sound ||= 'clips'; R.v38 = 1; save(); }
  let actx = null, mixSrc = null, mixBuf = null, mixKey = '';
  let tl = buildTimeline(R), cover = null, playing = false, curSh = null, curV = null, audio = null, startAt = 0, prepNx = null;
  const src = new Sources((x) => mediaGet('or_' + x));
  const v = show('Reel', '#/sort/' + B.id, `
    <div class="card"><div class="label">🎬 Reel · 1080×1920</div><div class="hint" style="margin:4px 0 0">Add shots to each section, play the draft, then make it in high quality. Made on this phone; nothing is uploaded.</div></div>
    <div style="text-align:center"><canvas id="pv" width="540" height="960" style="width:min(270px,70vw);aspect-ratio:9/16;border-radius:12px;background:#002554"></canvas></div>
    <input type="range" id="scrub" min="0" max="1000" value="0" style="width:100%">
    <button class="btn ${R.sections.some((x) => x.clips.length) ? '' : 'primary big'}" id="build" style="width:100%;margin-top:4px">✨ Build a first draft for me</button>
    <div class="row" style="margin:4px 0 0"><button class="btn primary" id="play">▶︎ Play draft</button><button class="btn" id="analyse">✨ Find best moments</button></div>
    <div class="hint center" id="tinfo"></div>
    <div id="secs"></div>
    <button class="btn" id="addSec" style="width:100%">+ Section</button>
    <h3>Style</h3>
    <div class="seg" id="trn"><button data-v="energy">⚡ Energy</button><button data-v="fade">Calm</button><button data-v="cut">Cuts only</button></div>
    <div class="hint">Energy: photos move (zoom in and out, pans), pushes, zoom punches and flashes between shots, quick photo bursts from look-alike groups, and a student cut-out sweeps across between sections (add cut-outs under Cover). Calm: slow moves and crossfades.</div>
    <div class="label" style="margin-top:8px">Sideways (landscape) shots</div><div class="seg" id="fit"><button data-v="fill">Fill the screen (crop)</button><button data-v="fit">Show whole (blurred bands)</button></div>
    <h3>Timing</h3>
    <div class="label">Each photo</div><div class="seg" id="plen">${[1.5, 2, 2.5, 3].map((x) => `<button data-v="${x}">${x} s</button>`).join('')}</div>
    <div class="label" style="margin-top:8px">Each video moment</div><div class="seg" id="vlen">${[2, 3, 4, 5].map((x) => `<button data-v="${x}">${x} s</button>`).join('')}</div>
    <div class="field" id="tset" style="margin-top:8px"><input type="number" inputmode="decimal" data-k="bpm" placeholder="Song tempo (BPM), optional: cuts land on the beat">
      <label class="check"><input type="checkbox" data-k="coverFirst"> Start with the cover (1.5 s)</label>
      <label class="check"><input type="checkbox" data-k="dip"> Dip to navy between sections (off: shots run straight into each other)</label></div>
    <h3>Cover</h3>
    <div class="seg" id="cbg">${COVER_BG.map(([c, n]) => `<button data-v="${c}">${n}</button>`).join('')}</div>
    <div class="field" id="cset" style="margin-top:8px"><textarea data-k="titleAR" dir="rtl" rows="2" placeholder="العنوان بالعربية، مثل: مشاركة مدرسة طارق بن زياد في قطر الثريا ضمن مدارس مؤسسة قطر"></textarea>
      <textarea data-k="titleEN" rows="2" style="margin-top:6px" placeholder="English title"></textarea></div>
    <div class="label">Cut-outs (up to 3, the first goes in the middle)</div>
    <div class="rclips" id="cuts"></div>
    <div class="row" style="margin:6px 0 0"><button class="btn" id="pasteCut">📋 Paste cut-out</button><label class="btn" style="margin:0">+ PNG<input type="file" id="cutFile" accept="image/png,image/*" hidden></label></div>
    <div class="hint">iPhone: in Photos, touch and hold the student until the outline glows → <b>Copy</b> → come back and tap Paste cut-out. Only students with media consent.</div>
    <div style="text-align:center"><canvas id="cpv" width="270" height="480" style="width:135px;border-radius:8px;background:#002554"></canvas><div class="hint">The grid on your profile shows the middle part.</div></div>
    <button class="btn" id="saveCover" style="width:100%">Save the cover (PNG)</button>
    <h3>Sound</h3>
    <div class="seg" id="sndMode"><button data-v="clips">Videos’ own sound</button><button data-v="both">Both</button><button data-v="music">Song only</button></div>
    <div class="hint">Videos’ own sound: each clip plays its real sound (the singing, the crowd), carried on under the photos that follow. Both: the song too, dipping while a video speaks or sings. Tap 🔇 on a shot to mute just that clip.</div>
    <div id="mus"></div>
    <label class="btn" style="width:100%;margin-top:6px">🎵 Choose a song (or a video to take its sound)<input type="file" id="musFile" accept="audio/*,video/*" hidden></label>
    <button class="btn" id="musFromBatch" style="width:100%;margin-top:6px">🎬 Use the sound of a video in this batch</button>
    <div class="hint">Use music the school has the right to use. If Instagram has the song, you can instead add it in Edits when posting.</div>
    <button class="btn primary big" id="hq" style="margin-top:16px">Make the reel in high quality</button>
    <div class="hint center">1080×1920 · 30 fps · keep the app open while it works.</div>`);
  const pv = $('#pv', v), pg = pv.getContext('2d');
  const info = () => { tl = buildTimeline(R); const n = tl.shots.filter((s) => s.kind !== 'cover').length; $('#tinfo', v).textContent = n ? `${n} shots · ${tl.dur.toFixed(1)} s${tl.dur > 90 ? ' · long: 30–60 s works best' : ''}` : 'Add shots to the sections below.'; };
  const draw = async (t, exact = true) => { if (!tl.shots.length) { pg.fillStyle = '#002554'; pg.fillRect(0, 0, 540, 960); return; } pg.setTransform(0.5, 0, 0, 0.5, 0, 0); try { await drawReelFrame(pg, R, tl, Math.min(t, tl.dur - 0.01), src, { exact, cover: cover?.canvas, cutouts: (cover?.cuts || []).filter((c) => !c.opaque && !c.empty) }); } catch (e) { toast(e.message); } };
  const refreshCover = async () => { cover = await reelCover(B); const c = $('#cpv', v).getContext('2d'); c.drawImage(cover.canvas, 0, 0, 270, 480); c.strokeStyle = 'rgba(255,255,255,.5)'; c.setLineDash([4, 4]); c.strokeRect(0.5, GRID.top / 4, 269, (GRID.bottom - GRID.top) / 4); };
  const stop = () => { playing = false; curV?.pause(); curV = null; curSh = null; audio?.pause(); try { mixSrc?.stop(); } catch {} mixSrc = null; $('#play', v).textContent = '▶︎ Play draft'; };
  const loop = async () => {
    if (!playing) return;
    const t = (performance.now() - startAt) / 1000;
    if (t >= tl.dur) { stop(); return; }
    const sh = tl.shots.find((s) => t >= s.t0 && t < s.t1);
    if (sh !== curSh) {
      curV?.pause(); curV = null; curSh = sh;
      if (sh?.kind === 'video') { try { const s = await src.get(sh.id, 'video'); s.el.currentTime = sh.s + (t - sh.t0); s.el.play().catch(() => {}); curV = s.el; } catch {} }
      const j = tl.shots.indexOf(sh); src.keepOnly(new Set(tl.shots.slice(Math.max(0, j - 1), j + 3).flatMap((s) => s.ids || [s.id]).filter(Boolean)));
    }
    const nx = sh && tl.shots[tl.shots.indexOf(sh) + 1];
    if (nx?.kind === 'video' && t > sh.t1 - 0.8 && nx !== prepNx) { prepNx = nx; src.get(nx.id, 'video').then((s) => { s.el.currentTime = nx.s; }).catch(() => {}); }
    await draw(t, false); $('#scrub', v).value = Math.round(t / tl.dur * 1000);
    requestAnimationFrame(loop);
  };
  $('#play', v).onclick = async () => {
    if (playing) return stop();
    if (!tl.shots.length) return toast('Add shots first');
    const t0 = (+$('#scrub', v).value / 1000) * tl.dur, from = t0 >= tl.dur - 0.2 ? 0 : t0;
    // the draft's sound, mixed the same way as the final reel (made once, again only after changes)
    try {
      actx ||= new (window.AudioContext || window.webkitAudioContext)(); actx.resume();
      const key = JSON.stringify([R.sound, R.music, tl.shots.map((x) => [x.id, x.s, x.t0, x.t1, x.mute])]);
      if (key !== mixKey) {
        const b = $('#play', v); b.textContent = 'Preparing the sound…'; b.disabled = true;
        try { const m = await mixAudio({ reel: R, tl, getBlob: (x) => mediaGet('or_' + x), musicBlob: R.music ? await mediaGet('rm_' + B.id) : null }); mixBuf = actx.createBuffer(2, m.n, m.sr); mixBuf.copyToChannel(m.chans[0], 0); mixBuf.copyToChannel(m.chans[1], 1); mixKey = key; }
        catch { mixBuf = null; toast('Could not prepare the sound; the draft plays silent.'); }
        b.disabled = false;
      }
      if (mixBuf) { mixSrc = actx.createBufferSource(); mixSrc.buffer = mixBuf; mixSrc.connect(actx.destination); mixSrc.start(0, from); }
    } catch {}
    playing = true; startAt = performance.now() - from * 1000; $('#play', v).textContent = '❚❚ Pause'; loop();
  };
  $('#scrub', v).oninput = (e) => { stop(); draw(+e.target.value / 1000 * tl.dur); };

  // ordering helpers: a burst stays together as one unit
  const units = (clips) => { const out = []; for (const c of clips) { const last = out[out.length - 1]; if (c.burst && last && last[0].burst && last[0].kind === 'image') last.push(c); else out.push([c]); } return out; };
  const clipWhen = (c) => { const it = B.items.find((x) => x.id === (c.ids ? c.ids[0] : c.id)); return (it?.taken || it?.at || 0) + (c.kind === 'video' ? (c.s || 0) * 1000 : 0); };
  // Rhythm: open on a video, then two photo moments, a video, two photos… (each kind keeps its time order)
  const mixClips = (clips) => {
    const us = units(clips), vs = us.filter((u) => u[0].kind === 'video'), ps = us.filter((u) => u[0].kind !== 'video'), out = [];
    if (vs.length) out.push(vs.shift());
    while (vs.length || ps.length) { for (let k = 0; k < 2 && ps.length; k++) out.push(ps.shift()); if (vs.length) out.push(vs.shift()); if (!ps.length) out.push(...vs.splice(0)); }
    return out.flat();
  };
  const isLand = (c) => { const it = B.items.find((x) => x.id === c.id); return c.kind === 'image' && !c.burst && it && ((+c.rot || 0) % 180 ? it.h > it.w * 1.1 : it.w > it.h * 1.1); };
  const stackRuns = (clips) => { const out = []; for (let j = 0; j < clips.length; j++) { if (isLand(clips[j]) && isLand(clips[j + 1] || {}) && isLand(clips[j + 2] || {})) { const r = clips.slice(j, j + 3); out.push({ id: r[0].id, ids: r.map((c) => c.id), rots: r.map((c) => +c.rot || 0), kind: 'stack' }); j += 2; } else out.push(clips[j]); } return out; };
  const shotAt = (sec, ci) => { const si = R.sections.indexOf(sec); let n = 0; for (let k = 0; k < si; k++) n += R.sections[k].clips.length; return tl.shots.filter((x) => x.kind !== 'cover')[n + ci]; };
  const shotSheet = (sec, ci) => {
    stop();
    const o = document.createElement('div'); o.className = 'sheet'; document.body.append(o);
    const paint = () => {
      const c = sec.clips[ci]; if (!c) { o.remove(); return renderSecs(); }
      const it = B.items.find((x) => x.id === c.id), si = R.sections.indexOf(sec), isV = c.kind === 'video';
      const len = isV ? c.e - c.s : +c.len || (+R.photoLen || 2.5) + (c.kind === 'stack' ? 0.8 : 0);
      o.innerHTML = `<div class="sheet-card"><h3 style="margin-top:0">${isV ? 'Video moment' : c.kind === 'stack' ? 'Split screen' : c.burst ? 'Photo (burst)' : 'Photo'} · ${esc(sec.name)} ${ci + 1} of ${sec.clips.length}</h3>
        <div style="text-align:center"><img id="sth" style="height:200px;border-radius:8px;background:var(--fill)" alt=""></div>
        ${it ? `<div class="hint center">${it.w}×${it.h}${isV ? ` · ${c.s.toFixed(1)}–${c.e.toFixed(1)} s of ${Math.round(it.dur || 0)} s` : ''}</div>` : ''}
        <div class="label">Order</div>
        <div class="row" style="margin:0"><button class="btn" data-o="-1">◀ Earlier</button><button class="btn" data-o="1">Later ▶</button></div>
        <select id="toSec" style="margin-top:6px">${R.sections.map((x, k) => `<option value="${k}" ${k === si ? 'selected' : ''}>Section: ${esc(x.name)}</option>`).join('')}</select>
        <div class="label" style="margin-top:10px">Length · ${len.toFixed(1)} s</div>
        <div class="row" style="margin:0"><button class="btn" data-l="-0.5">− 0.5 s</button><button class="btn" data-l="0.5">+ 0.5 s</button></div>
        ${isV ? `<div class="label" style="margin-top:10px">Start in the video · ${c.s.toFixed(1)} s</div>
        <div class="row" style="margin:0"><button class="btn" data-st="-0.5">◀ 0.5 s</button><button class="btn" data-st="0.5">0.5 s ▶</button></div>
        ${it?.moments?.length > 1 ? '<button class="btn" id="nextM" style="width:100%;margin-top:6px">🔁 Use its next best moment</button>' : ''}
        <button class="btn" id="playM" style="width:100%;margin-top:6px">▶︎ Watch this moment</button>
        <label class="check"><input type="checkbox" id="mute" ${c.mute ? 'checked' : ''}> 🔇 Mute this clip’s own sound</label>` : ''}
        ${c.kind === 'stack' ? `<div class="label" style="margin-top:10px">Split screen · ${c.ids.length} photos</div><div class="rclips">${c.ids.map((id) => `<div class="rclip" style="flex-basis:96px;height:72px"><img data-sid="${id}" alt=""></div>`).join('')}</div><button class="btn" id="unstack" style="width:100%;margin-top:6px">Split back into separate photos</button>`
          : `<div class="label" style="margin-top:10px">Framing</div>
        <div class="row" style="margin:0"><button class="btn" id="rot">↻ Rotate${c.rot ? ` (${c.rot}°)` : ''}</button><button class="btn ${(c.fit || R.fit || 'fill') === 'fill' ? 'primary' : ''}" data-fit="fill">Fill</button><button class="btn ${(c.fit || R.fit || 'fill') === 'fit' ? 'primary' : ''}" data-fit="fit">Whole</button></div>
        <div class="hint" style="margin:4px 0 0">Fill crops to the vertical screen. Whole shows all of it over a blurred copy. Rotate turns a picture that came in sideways.</div>`}
        ${!isV && c.kind !== 'stack' && sec.clips[ci + 1]?.kind === 'image' ? `<button class="btn" id="mkstack" style="width:100%;margin-top:6px">▤ Split screen with the next ${sec.clips[ci + 2]?.kind === 'image' ? '2 photos' : 'photo'}</button>` : ''}
        ${!isV && c.kind !== 'stack' ? `<label class="check"><input type="checkbox" id="burst" ${c.burst ? 'checked' : ''}> Quick burst (0.5 s, flashes by with its neighbours)</label>` : ''}
        <button class="btn" id="here" style="width:100%;margin-top:6px">Play the draft from here</button>
        <button class="btn danger" id="del" style="width:100%;margin-top:6px">Remove from the reel</button>
        <button class="btn primary big" id="done">Done</button></div>`;
      const k = c.mk ?? ''; (k !== '' ? momentURL(c.id, k) : Promise.resolve('')).then((u) => u || thumbURL(c.id)).then((u) => { if (u) $('#sth', o).src = u; });
      $$('[data-o]', o).forEach((b) => (b.onclick = () => {
        const d = +b.dataset.o, j = ci + d;
        if (j >= 0 && j < sec.clips.length) { const [x] = sec.clips.splice(ci, 1); sec.clips.splice(j, 0, x); ci = j; }
        else { const sj = si + d, to = R.sections[sj]; if (!to) return toast(d < 0 ? 'Already the first shot' : 'Already the last shot'); const [x] = sec.clips.splice(ci, 1); if (d < 0) { to.clips.push(x); ci = to.clips.length - 1; } else { to.clips.unshift(x); ci = 0; } sec = to; }
        save(); paint();
      }));
      $('#toSec', o).onchange = (e) => { const to = R.sections[+e.target.value]; if (to === sec) return; const [x] = sec.clips.splice(ci, 1); to.clips.push(x); sec = to; ci = to.clips.length - 1; save(); paint(); };
      $$('[data-l]', o).forEach((b) => (b.onclick = () => {
        const d = +b.dataset.l;
        if (isV) { const max = it?.dur || c.e + 10; c.e = +Math.max(c.s + 0.6, Math.min(max, c.e + d)).toFixed(2); }
        else { c.len = +Math.max(0.5, Math.min(8, (+c.len || +R.photoLen || 2.5) + d)).toFixed(1); if (c.burst && d > 0) c.burst = 0; }
        save(); paint();
      }));
      $$('[data-st]', o).forEach((b) => (b.onclick = () => { const d = +b.dataset.st, l = c.e - c.s, max = (it?.dur || c.e + 10) - l; c.s = +Math.max(0, Math.min(max, c.s + d)).toFixed(2); c.e = +(c.s + l).toFixed(2); delete c.mk; save(); paint(); }));
      $('#nextM', o)?.addEventListener('click', () => { const ms = it.moments, cur = ms.findIndex((m) => Math.abs(m.s - c.s) < 0.3), n = (cur + 1) % ms.length; c.s = ms[n].s; c.e = ms[n].e; c.mk = n; save(); paint(); });
      $('#playM', o)?.addEventListener('click', () => { const ms = it.moments || []; const n = ms.findIndex((m) => Math.abs(m.s - c.s) < 0.01 && Math.abs(m.e - c.e) < 0.01); if (n >= 0) return playMoment(it, n); playMoment({ ...it, moments: [{ s: c.s, e: c.e }] }, 0); });
      $('#rot', o)?.addEventListener('click', () => { c.rot = ((+c.rot || 0) + 90) % 360; if (!c.rot) delete c.rot; save(); paint(); if (!playing) { const sh = shotAt(sec, ci); if (sh) { info(); draw(sh.t0 + 0.3); } } });
      $$('[data-fit]', o).forEach((x) => (x.onclick = () => { c.fit = x.dataset.fit; save(); paint(); info(); const sh = shotAt(sec, ci); if (sh) draw(sh.t0 + 0.3); }));
      $('#mkstack', o)?.addEventListener('click', () => { const r = [c]; for (let j = ci + 1; j < sec.clips.length && r.length < 3 && sec.clips[j].kind === 'image'; j++) r.push(sec.clips[j]); sec.clips.splice(ci, r.length, { id: c.id, ids: r.map((x) => x.id), rots: r.map((x) => +x.rot || 0), kind: 'stack' }); save(); paint(); });
      $('#unstack', o)?.addEventListener('click', () => { sec.clips.splice(ci, 1, ...c.ids.map((id, j) => ({ id, kind: 'image', ...((c.rots || [])[j] ? { rot: c.rots[j] } : {}) }))); save(); paint(); });
      for (const img of $$('[data-sid]', o)) thumbURL(img.dataset.sid).then((u) => { if (u) img.src = u; });
      $('#mute', o)?.addEventListener('change', (e) => { c.mute = e.target.checked ? 1 : 0; save(); });
      $('#burst', o)?.addEventListener('change', (e) => { c.burst = e.target.checked ? 1 : 0; save(); paint(); });
      $('#del', o).onclick = () => { sec.clips.splice(ci, 1); save(); o.remove(); renderSecs(); };
      $('#here', o).onclick = () => { o.remove(); renderSecs(); const sh = shotAt(sec, ci); if (sh) { $('#scrub', v).value = Math.round(sh.t0 / tl.dur * 1000); window.scrollTo({ top: 0, behavior: 'smooth' }); $('#play', v).click(); } };
      $('#done', o).onclick = () => { o.remove(); renderSecs(); };
    };
    paint();
  };

  // sections
  const renderSecs = () => {
    info();
    $('#secs', v).innerHTML = R.sections.map((s, si) => `<div class="card" data-s="${si}">
      <div class="pair"><input type="text" data-f="name" value="${esc(s.name)}" placeholder="Section name"><div class="row" style="margin:0;flex:0 0 auto"><button class="btn ghost" data-smv="-1">↑</button><button class="btn ghost" data-smv="1">↓</button><button class="btn ghost" data-srm>✕</button></div></div>
      <textarea data-f="capAR" dir="rtl" rows="1" style="margin-top:6px" placeholder="النص بالعربية (اختياري)">${esc(s.capAR)}</textarea>
      <textarea data-f="capEN" rows="1" style="margin-top:6px" placeholder="Caption in English (optional)">${esc(s.capEN)}</textarea>
      <div class="rclips" style="margin-top:8px">${s.clips.map((c, ci) => { const it = B.items.find((x) => x.id === c.id); return `<div class="rclip"><img data-cth="${c.id}" data-mk="${c.mk ?? ''}" data-ed="${ci}" alt="">${c.kind === 'video' ? `<span class="mv">${c.mute ? '🔇' : '▶︎'} ${(c.e - c.s).toFixed(1)}s</span>` : c.kind === 'stack' ? `<span class="mv">▤ split ${c.ids.length}</span>` : c.burst ? '<span class="mv">⚡ burst</span>' : `<span class="mv">${c.rot ? '↻' : '▢'} ${(+c.len || +R.photoLen || 2.5)}s</span>`}${it ? qBadge(it) : '<span class="mq bad">missing</span>'}<div class="rbtn"><button data-mv="${ci}:-1">‹</button><button data-rm="${ci}">✕</button><button data-mv="${ci}:1">›</button></div></div>`; }).join('')}</div>
      <div class="hint" style="margin:2px 0 0">Tap a shot to move it, change its length or trim it.</div>
      <div class="row" style="margin:6px 0 0"><button class="btn" data-add>+ Add shots${s.clips.length ? ` · ${s.clips.length} in` : ''}</button>${s.clips.length > 2 ? '<button class="btn ghost" data-mix>🔀 Mix photos &amp; videos</button><button class="btn ghost" data-bytime>🕑 By time</button>' : ''}</div></div>`).join('');
    for (const img of $$('[data-cth]', v)) { const k = img.dataset.mk; (k !== '' ? momentURL(img.dataset.cth, k) : Promise.resolve('')).then((u) => u || thumbURL(img.dataset.cth)).then((u) => { if (u) img.src = u; }); }
    $$('[data-s]', v).forEach((card) => {
      const s = R.sections[+card.dataset.s];
      $$('[data-f]', card).forEach((el) => el.addEventListener('input', () => { s[el.dataset.f] = el.value; save(); }));
      $$('[data-f]', card).forEach((el) => el.addEventListener('change', () => { if (!playing) draw(+$('#scrub', v).value / 1000 * tl.dur); }));
      $('[data-add]', card).onclick = () => pickShots(s);
      $('[data-mix]', card)?.addEventListener('click', () => { s.clips = mixClips(s.clips); save(); renderSecs(); toast('Mixed: a video, then a couple of photos, then a video… in time order within each kind', 3500); });
      $('[data-bytime]', card)?.addEventListener('click', () => { s.clips = units(s.clips).sort((a, b) => clipWhen(a[0]) - clipWhen(b[0])).flat(); save(); renderSecs(); });
      $$('[data-ed]', card).forEach((img) => (img.onclick = () => shotSheet(s, +img.dataset.ed)));
      $('[data-srm]', card).onclick = () => { if (s.clips.length && !confirm(`Remove the section “${s.name}” and its ${s.clips.length} shots?`)) return; R.sections.splice(R.sections.indexOf(s), 1); save(); renderSecs(); };
      $$('[data-smv]', card).forEach((b) => (b.onclick = () => { const i = R.sections.indexOf(s), j = i + +b.dataset.smv; if (j < 0 || j >= R.sections.length) return; R.sections.splice(i, 1); R.sections.splice(j, 0, s); save(); renderSecs(); }));
      $$('[data-rm]', card).forEach((b) => (b.onclick = () => { s.clips.splice(+b.dataset.rm, 1); save(); renderSecs(); }));
      $$('[data-mv]', card).forEach((b) => (b.onclick = () => { const [i, d] = b.dataset.mv.split(':').map(Number), j = i + d; if (j < 0 || j >= s.clips.length) return; const [c] = s.clips.splice(i, 1); s.clips.splice(j, 0, c); save(); renderSecs(); }));
    });
  };
  $('#addSec', v).onclick = () => { const name = prompt('Section name'); if (!name) return; R.sections.push({ id: uid('rs'), name, capAR: '', capEN: '', clips: [] }); save(); renderSecs(); };

  // the shot picker: photos by look-alike group in time order (★ = sharpest), videos as their best moments
  const pickShots = (sec) => {
    stop();
    const chosen = new Set(); let hideLow = false;
    const used = new Set(R.sections.flatMap((s) => s.clips.map((c) => c.id + '@' + (c.mk ?? ''))));
    const o = document.createElement('div'); o.className = 'sheet'; document.body.append(o);
    const close = () => { o.remove(); renderSecs(); };
    const paint = () => {
      const items = B.items.filter((i) => !i.dup && i.pick !== 'skip' && (!hideLow || shortSide(i) >= 720));
      const groups = {}; for (const i of items) (groups[i.group] ||= []).push(i);
      const when = (i) => i.taken || i.at || 0;
      const gs = Object.values(groups).map((g) => g.sort((a, b) => when(a) - when(b))).sort((a, b) => when(a[0]) - when(b[0]));
      o.innerHTML = `<div class="sheet-card"><h3 style="margin-top:0">Add to “${esc(sec.name)}”</h3>
        <div class="hint" style="margin:0 0 6px">Tap photos, and the video moments you like. ★ sharpest in its group · <span class="mq">720p</span> below full HD · <span class="mq bad">low</span> soft on a big screen (shown smaller over a blurred fill).</div>
        <label class="check"><input type="checkbox" id="hl" ${hideLow ? 'checked' : ''}> Hide low quality</label>
        ${gs.map((g, n) => { const vids = g.filter((i) => i.kind === 'video'); return `<h3>Group ${n + 1}${vids.some((i) => !i.moments) ? ` <button class="btn ghost" data-an="${n}" style="font-size:13px;padding:2px 8px">✨ Find moments in ${vids.filter((i) => !i.moments).length} video${vids.filter((i) => !i.moments).length > 1 ? 's' : ''}</button>` : ''}</h3>
          <div class="mgrid">${g.map((i) => i.kind === 'image' ? `<button class="mthumb ${chosen.has(i.id + '@') ? 'sel' : ''}" data-c="${i.id}@"><img data-th="${i.id}" alt="">${i.best ? '<span class="mb">★</span>' : ''}${qBadge(i)}${used.has(i.id + '@') ? '<span class="mp">in</span>' : ''}</button>`
            : i.moments?.length ? i.moments.map((m, k) => `<button class="mthumb ${chosen.has(i.id + '@' + k) ? 'sel' : ''}" data-c="${i.id}@${k}"><img data-mt="${i.id}" data-k="${k}" alt=""><span class="mv">▶︎ ${m.s.toFixed(1)}–${m.e.toFixed(1)}s</span>${k === bestK(i) ? '<span class="mb">★</span>' : ''}${qBadge(i)}${used.has(i.id + '@' + k) ? '<span class="mp">in</span>' : ''}<span class="mplay" data-play="${i.id}:${k}">▶︎</span></button>`).join('')
            : `<button class="mthumb" data-c="${i.id}@v"><img data-th="${i.id}" alt=""><span class="mv">▶︎ ${i.dur ? Math.round(i.dur) + 's' : ''}</span>${qBadge(i)}</button>`).join('')}</div>`; }).join('')}
        <div class="sticky-actions"><button class="btn primary big" id="addN">Add ${chosen.size || ''} to ${esc(sec.name)}</button><button class="btn ghost" id="cl" style="width:100%;margin-top:6px">Close</button></div></div>`;
      for (const img of $$('[data-th]', o)) thumbURL(img.dataset.th).then((u) => { if (u) img.src = u; });
      for (const img of $$('[data-mt]', o)) momentURL(img.dataset.mt, img.dataset.k).then((u) => { if (u) img.src = u; });
      $('#hl', o).onchange = (e) => { hideLow = e.target.checked; paint(); };
      $('#cl', o).onclick = close;
      $$('[data-c]', o).forEach((b) => (b.onclick = async (e) => {
        const key = b.dataset.c;
        if (e.target.dataset.play) { const [vid, k] = e.target.dataset.play.split(':'); return playMoment(B.items.find((x) => x.id === vid), +k); }
        if (key.endsWith('@v')) { const it = B.items.find((x) => x.id === key.slice(0, -2)); b.disabled = true; $('.mv', b).textContent = '✨ …'; await analyseVideo(B, it); return paint(); }
        chosen.has(key) ? chosen.delete(key) : chosen.add(key); b.classList.toggle('sel'); $('#addN', o).textContent = `Add ${chosen.size || ''} to ${sec.name}`;
      }));
      $$('[data-an]', o).forEach((b) => (b.onclick = async () => { const g = gs[+b.dataset.an].filter((i) => i.kind === 'video' && !i.moments); for (let n = 0; n < g.length; n++) { b.textContent = `✨ ${n + 1} of ${g.length}…`; try { await analyseVideo(B, g[n]); } catch (e) { toast(e.message); } } paint(); }));
      $('#addN', o).onclick = () => {
        for (const key of chosen) { const [cid, k] = key.split('@'), it = B.items.find((x) => x.id === cid); if (!it) continue;
          if (it.kind === 'video') { const m = it.moments?.[+k]; if (m) sec.clips.push({ id: cid, kind: 'video', s: m.s, e: m.e, mk: +k }); }
          else sec.clips.push({ id: cid, kind: 'image' }); }
        save(); close();
      };
    };
    paint();
  };
  const bestK = (i) => i.moments.reduce((b, m, k) => (m.score > i.moments[b].score ? k : b), 0);
  const playMoment = async (it, k) => {
    const m = it.moments[k], bl = await mediaGet('or_' + it.id); if (!bl) return;
    const u = URL.createObjectURL(bl), o = document.createElement('div'); o.className = 'sheet'; o.style.zIndex = 30;
    o.innerHTML = `<div class="sheet-card" style="text-align:center"><video src="${u}" playsinline muted autoplay style="max-width:100%;max-height:65vh;border-radius:10px"></video><div class="hint">${m.s.toFixed(1)}–${m.e.toFixed(1)} s of ${Math.round(it.dur || 0)} s · ${it.w}×${it.h}</div><button class="btn big">Close</button></div>`;
    document.body.append(o); const vid = $('video', o);
    vid.onloadedmetadata = () => { vid.currentTime = m.s; vid.play().catch(() => {}); };
    vid.ontimeupdate = () => { if (vid.currentTime >= m.e) vid.currentTime = m.s; };
    $('button', o).onclick = () => { o.remove(); URL.revokeObjectURL(u); };
  };
  $('#build', v).onclick = async () => {
    if (R.sections.some((x) => x.clips.length) && !confirm('Replace the shots in all sections with a new first draft? Captions, cover and music stay.')) return;
    stop(); const b = $('#build', v); b.disabled = true;
    try {
      const xs = B.items.filter((i) => !i.dup && i.pick !== 'skip');
      // when each was taken (older imports only kept the file date)
      for (let n = 0; n < xs.length; n++) { const i = xs[n]; if (i.tk) continue; b.textContent = `Reading dates ${n + 1} of ${xs.length}…`; const bl = await mediaGet('or_' + i.id); if (bl) { try { i.taken = (await takenAt(bl)) || i.taken || 0; } catch {} } i.tk = 1; }
      const vids = xs.filter((i) => i.kind === 'video' && i.mv !== 2);
      for (let n = 0; n < vids.length; n++) { b.textContent = `Checking video quality: ${n + 1} of ${vids.length}…`; try { await analyseVideo(B, vids[n]); } catch {} }
      // ---- one quality scale for photos and videos: sharpness (ranked within each kind), steadiness, light, resolution ----
      const rankOf = (vals) => { const xs2 = [...vals].sort((p, q) => p - q); return (x) => xs2.length < 2 ? 0.5 : xs2.filter((y) => y < x).length / (xs2.length - 1); };
      const res = (i) => Math.min(1, (shortSide(i) || 720) / 1080);
      const land = (i) => (i.w || 0) > (i.h || 0) * 1.1;
      const photos = xs.filter((i) => i.kind === 'image'), pR = rankOf(photos.map((i) => Math.log1p(i.sharp || 0)));
      const photoQ = (i) => 0.6 * pR(Math.log1p(i.sharp || 0)) + 0.2 * (1 - Math.min(1, Math.abs((i.bright ?? 128) - 128) / 110)) + 0.2 * res(i) - (shortSide(i) && shortSide(i) < 720 ? 0.25 : 0);
      const allM = xs.filter((i) => i.kind === 'video').flatMap((i) => (i.moments || []).filter((m) => m.abs != null).map((m) => m.abs)), vR = rankOf(allM);
      const videoQ = (i, m) => m.abs == null ? 0.4 : 0.5 * vR(m.abs) + 0.3 * (1 - Math.min(1, m.shake * 1.6)) + 0.1 * (1 - Math.min(1, m.light * 2.5)) + 0.1 * res(i) - (shortSide(i) && shortSide(i) < 720 ? 0.2 : 0);
      // ---- units: per look-alike group the best photo, or a split screen (sideways) / quick burst (upright) when it has 3 good variations; each video's best moment ----
      const groups = {}; for (const i of xs) (groups[i.group] ||= []).push(i);
      const units = []; let shaky = 0, shortV = 0;
      for (const g of Object.values(groups)) {
        const ph = g.filter((i) => i.kind === 'image').map((i) => ({ i, q: photoQ(i) })).sort((p, q) => q.q - p.q);
        if (ph.length) {
          const good = ph.filter((x) => x.q >= Math.max(0.3, ph[0].q - 0.2)).slice(0, 3);
          if (good.length >= 3 && R.trans !== 'fade') {
            const sideways = good.filter((x) => land(x.i)).length >= 2;
            units.push({ kind: sideways ? 'stack' : 'burst', items: good.map((x) => x.i), q: good.reduce((a, x) => a + x.q, 0) / good.length + 0.08 });
          } else units.push({ kind: 'image', items: [ph[0].i], q: ph[0].q });
          if (ph.length > 6 && ph[good.length]) units.push({ kind: 'image', items: [ph[good.length].i], q: ph[good.length].q - 0.1 });
        }
        for (const i of g.filter((x) => x.kind === 'video')) {
          if ((i.dur || 9) < 1.5) { shortV++; continue; }
          if (!i.moments?.length) { const d = i.dur || +R.vidLen || 3, w = +R.vidLen || 3, s0 = Math.max(0, Math.min(d * 0.3, d - w)); i.moments = [{ s: +s0.toFixed(2), e: +Math.min(d, s0 + w).toFixed(2), score: 40 }]; }
          const ms = i.moments.map((m, k) => ({ k, q: videoQ(i, m) })).sort((p, q) => q.q - p.q);
          units.push({ kind: 'video', items: [i], k: ms[0].k, q: ms[0].q });
          if ((i.dur || 0) > 20 && ms[1] && ms[1].q > 0.6) units.push({ kind: 'video', items: [i], k: ms[1].k, q: ms[1].q - 0.05 });
        }
      }
      // ---- keep the strongest: drop weak ones, at most ~55% video, about 24 moments ----
      const total = units.length, keep = [];
      let nv = 0, np = 0; const MAXN = 24, MAXV = 13, MAXP = 18;
      for (const u of units.sort((p, q) => q.q - p.q)) {
        if (keep.length >= MAXN) break;
        if (u.q < 0.32 && keep.length >= 12) { if (u.kind === 'video') shaky++; continue; }
        if (u.kind === 'video' ? nv >= MAXV : np >= MAXP) continue;
        keep.push(u); u.kind === 'video' ? nv++ : np++;
      }
      const when = (c) => (c.items[0].taken || c.items[0].at || 0) + (c.kind === 'video' ? c.items[0].moments[c.k].s * 1000 : 0);
      const pick = keep.sort((p, q) => when(p) - when(q)), vc = pick.filter((u) => u.kind === 'video'), pc = pick.filter((u) => u.kind !== 'video');
      const nVids = xs.filter((i) => i.kind === 'video').length, usedV = new Set(vc.map((u) => u.items[0].id)).size;
      if (!pick.length) { toast('Nothing to use yet: add photos and videos to the batch first.'); return; }
      if (!R.sections.length) R.sections.push({ id: uid('rs'), name: 'Highlights', capAR: '', capEN: '', clips: [] });
      // split into the sections in time order, at the biggest gaps in time (an even split when times are unknown)
      const n = Math.min(R.sections.length, pick.length), span = when(pick[pick.length - 1]) - when(pick[0]);
      const cuts = span > 10 * 60000
        ? pick.slice(1).map((c, j) => [when(c) - when(pick[j]), j + 1]).sort((a, b) => b[0] - a[0]).slice(0, n - 1).map((x) => x[1]).sort((a, b) => a - b)
        : Array.from({ length: n - 1 }, (_, j) => Math.round((j + 1) * pick.length / n));
      R.sections.forEach((x) => (x.clips = []));
      let si = 0;
      pick.forEach((c, j) => {
        while (si < cuts.length && j >= cuts[si]) si++;
        const sec = R.sections[si];
        if (c.kind === 'video') { const i = c.items[0], m = i.moments[c.k]; sec.clips.push({ id: i.id, kind: 'video', s: m.s, e: m.e, mk: c.k }); }
        else if (c.kind === 'stack') sec.clips.push({ id: c.items[0].id, ids: c.items.map((i) => i.id), kind: 'stack' });
        else if (c.kind === 'burst') c.items.forEach((i) => sec.clips.push({ id: i.id, kind: 'image', burst: 1 }));
        else sec.clips.push({ id: c.items[0].id, kind: 'image', ...(land(c.items[0]) ? { fit: 'fit' } : {}) });
      });
      R.sections.forEach((x) => (x.clips = stackRuns(mixClips(x.clips))));
      save(); renderSecs(); draw(0);
      toast(`First draft: ${usedV} of ${nVids} videos and ${pc.length} photo moments, chosen on sharpness, steadiness, light and resolution${shaky + shortV ? ` (${shaky + shortV} weaker or very short left out)` : ''}. In the order they were taken, split into sections at the biggest time gaps. Move any that landed in the wrong section and remove empty sections${R.music ? '' : '. Add the music below'}${R.cover.cutouts.length ? '' : '. Add cut-outs under Cover for the sweeps between sections'}.`, 8000);
    } finally { b.disabled = false; b.textContent = '✨ Build a first draft for me'; b.classList.remove('primary', 'big'); }
  };
  $('#analyse', v).onclick = async () => {
    const xs = B.items.filter((i) => i.kind === 'video' && !i.dup && !i.moments); if (!xs.length) return toast('All videos have their moments. Open + Add shots to choose.');
    const b = $('#analyse', v); b.disabled = true;
    for (let n = 0; n < xs.length; n++) { b.textContent = `✨ ${n + 1} of ${xs.length}…`; try { await analyseVideo(B, xs[n]); } catch (e) { toast(e.message); } }
    b.disabled = false; b.textContent = '✨ Find best moments'; toast(`Done: the best moments of ${xs.length} videos are in + Add shots`, 4000);
  };

  // timing
  const segs = () => { $$('#plen button', v).forEach((b) => b.classList.toggle('on', +b.dataset.v === +R.photoLen)); $$('#vlen button', v).forEach((b) => b.classList.toggle('on', +b.dataset.v === +R.vidLen)); $$('#cbg button', v).forEach((b) => b.classList.toggle('on', b.dataset.v === R.cover.bg)); $$('#trn button', v).forEach((b) => b.classList.toggle('on', b.dataset.v === (R.trans || 'energy'))); $$('#fit button', v).forEach((b) => b.classList.toggle('on', b.dataset.v === (R.fit || 'fill'))); $$('#sndMode button', v).forEach((b) => b.classList.toggle('on', b.dataset.v === (R.sound || 'clips'))); };
  $$('#fit button', v).forEach((b) => (b.onclick = () => { R.fit = b.dataset.v; save(); segs(); info(); if (!playing) draw(+$('#scrub', v).value / 1000 * tl.dur); }));
  $$('#trn button', v).forEach((b) => (b.onclick = () => { R.trans = b.dataset.v; save(); segs(); info(); if (!playing) draw(+$('#scrub', v).value / 1000 * tl.dur); }));
  $$('#plen button', v).forEach((b) => (b.onclick = () => { R.photoLen = +b.dataset.v; save(); segs(); info(); }));
  $$('#vlen button', v).forEach((b) => (b.onclick = () => { R.vidLen = +b.dataset.v; save(); segs(); toast('New moments use this length. Tap ✨ on a video again to re-find.', 3500); for (const i of B.items) if (i.moments && i.mwin !== R.vidLen) delete i.moments; save(); }));
  bind($('#tset', v), R, () => info());
  // cover
  $$('#cbg button', v).forEach((b) => (b.onclick = () => { R.cover.bg = b.dataset.v; save(); segs(); refreshCover(); }));
  let ct; bind($('#cset', v), R.cover, () => { clearTimeout(ct); ct = setTimeout(refreshCover, 400); });
  const renderCuts = () => {
    $('#cuts', v).innerHTML = R.cover.cutouts.map((k, i) => `<div class="rclip" style="background:#888"><img data-ck="${k}" alt="" style="object-fit:contain"><div class="rbtn"><button data-cm="${i}">‹</button><button data-cr="${i}">✕</button></div></div>`).join('') || '<div class="hint">No cut-outs yet.</div>';
    for (const img of $$('[data-ck]', v)) mediaGet('rc_' + img.dataset.ck).then((b) => { if (b) img.src = URL.createObjectURL(b); });
    $$('[data-cr]', v).forEach((b) => (b.onclick = async () => { const [k] = R.cover.cutouts.splice(+b.dataset.cr, 1); await mediaDel(['rc_' + k]); save(); renderCuts(); refreshCover(); }));
    $$('[data-cm]', v).forEach((b) => (b.onclick = () => { const i = +b.dataset.cm; if (!i) return; const [k] = R.cover.cutouts.splice(i, 1); R.cover.cutouts.splice(i - 1, 0, k); save(); renderCuts(); refreshCover(); }));
  };
  const addCut = async (blob) => {
    if (R.cover.cutouts.length >= 3) return toast('Up to 3 cut-outs. Remove one first.');
    const k = uid('c'); await mediaPut('rc_' + k, blob); R.cover.cutouts.push(k); save(); renderCuts(); await refreshCover();
    if (cover.cuts[cover.cuts.length - 1]?.empty) toast('That picture looks empty. Copy the student again in Photos.', 4000);
    else if (cover.cuts[cover.cuts.length - 1]?.opaque) toast('That picture has no see-through background. Use Copy on the subject in Photos (touch and hold the student).', 5000);
  };
  $('#pasteCut', v).onclick = async () => {
    try { const items = await navigator.clipboard.read(); for (const it of items) { const t = it.types.find((x) => x.startsWith('image/')); if (t) return addCut(await it.getType(t)); } toast('No picture copied. In Photos, touch and hold the student → Copy.', 4000); }
    catch { toast('Paste was not allowed here. Use + PNG instead (Save the cut-out to Files first).', 4500); }
  };
  $('#cutFile', v).onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) addCut(f); };
  $('#saveCover', v).onclick = async () => { await refreshCover(); cover.canvas.toBlob((b) => shareFiles([new File([b], 'reel-cover.png', { type: 'image/png' })]), 'image/png'); };
  // music
  const renderMus = () => {
    const M = R.music;
    $('#mus', v).innerHTML = !M ? '<div class="hint">No music yet: the reel will be silent.</div>' : `<div class="card"><div class="label">🎵 ${esc(M.name)}</div>
      <div class="pair" style="margin-top:6px"><input type="number" inputmode="decimal" id="mStart" value="${+M.start || 0}" placeholder="Start at (seconds)"><button class="btn" id="mListen">▶︎ Listen 10 s</button></div>
      <div class="seg" id="mLvl" style="margin-top:6px">${[[0.6, 'Soft'], [0.85, 'Medium'], [1, 'Full']].map(([x, n]) => `<button data-v="${x}" class="${+M.level === x ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="hint" style="margin:6px 0 0">The song starts at this point and fades out at the end of the reel.</div>
      <button class="btn" id="mBeat" style="width:100%;margin-top:6px">🥁 Find the beat and pace the cuts to it</button>
      <div class="hint" id="beatInfo" style="margin:4px 0 0">${R.beat && +R.beat.start === (+M.start || 0) ? `Tempo about ${R.beat.bpm} BPM. Cuts land on the beat; photos hold longer in the quiet parts and move quicker in the loud parts.${R.beatOn === false ? ' (Paused)' : ''}` : R.beat ? 'The start changed: tap Find the beat again.' : 'Cuts follow your timings until you find the beat.'}</div>
      ${R.beat ? `<label class="check"><input type="checkbox" id="beatOn" ${R.beatOn !== false ? 'checked' : ''}> Pace the cuts to the beat</label>` : ''}
      <button class="btn ghost" id="mDel" style="width:100%">Remove music</button></div>`;
    if (!M) return;
    $('#mStart', v).oninput = (e) => { M.start = Math.max(0, +e.target.value || 0); save(); info(); };
    $('#mStart', v).onchange = () => renderMus();
    $('#beatOn', v)?.addEventListener('change', (e) => { R.beatOn = e.target.checked; save(); info(); renderMus(); });
    $('#mBeat', v).onclick = async () => {
      const b = $('#mBeat', v); b.disabled = true; b.textContent = '🥁 Listening to the song…';
      try { const bl = await mediaGet('rm_' + B.id); R.beat = await analyseBeats(bl, +M.start || 0, 150); R.beatOn = true; save(); info(); toast(`Tempo about ${R.beat.bpm} BPM: the cuts now land on the beat`, 4000); }
      catch { toast('Could not read the beat from that file. Try an audio file (m4a or mp3).', 4500); }
      renderMus();
    };
    $$('#mLvl button', v).forEach((b) => (b.onclick = () => { M.level = +b.dataset.v; save(); renderMus(); }));
    $('#mDel', v).onclick = async () => { R.music = null; audio?.pause(); audio = null; await mediaDel(['rm_' + B.id]); save(); renderMus(); };
    $('#mListen', v).onclick = async () => { const b = await mediaGet('rm_' + B.id); if (!b) return; audio?.pause(); audio = new Audio(URL.createObjectURL(b)); audio.currentTime = +M.start || 0; audio.volume = Math.min(1, +M.level || 1); audio.play().catch(() => {}); setTimeout(() => audio?.pause(), 10000); };
  };
  const setMusic = async (blob, name) => { await mediaPut('rm_' + B.id, blob); R.music = { name, start: 0, level: 0.85 }; R.beat = null; audio = null; if (R.sound === 'clips') R.sound = 'both'; save(); segs(); renderMus(); info(); toast('Song added. Tap 🥁 Find the beat to pace the cuts to it.', 4000); };
  $('#musFile', v).onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) setMusic(f, f.name); };
  $('#musFromBatch', v).onclick = () => {
    const vids = B.items.filter((i) => i.kind === 'video' && !i.dup);
    if (!vids.length) return toast('No videos in this batch');
    const o = document.createElement('div'); o.className = 'sheet';
    o.innerHTML = `<div class="sheet-card"><h3 style="margin-top:0">Take the sound from…</h3><div class="hint">For example the clip where the whole operetta song plays. Then set where it starts.</div><div class="mgrid">${vids.map((i) => `<button class="mthumb" data-vs="${i.id}"><img data-th="${i.id}" alt=""><span class="mv">▶︎ ${i.dur ? Math.round(i.dur) + 's' : ''}</span></button>`).join('')}</div><button class="btn ghost big" id="vsx">Cancel</button></div>`;
    document.body.append(o);
    for (const img of $$('[data-th]', o)) thumbURL(img.dataset.th).then((u) => { if (u) img.src = u; });
    $('#vsx', o).onclick = () => o.remove();
    $$('[data-vs]', o).forEach((b) => (b.onclick = async () => { const i = B.items.find((x) => x.id === b.dataset.vs), bl = await mediaGet('or_' + i.id); o.remove(); if (bl) setMusic(bl, 'Sound of ' + (i.name || 'a video')); }));
  };
  $$('#sndMode button', v).forEach((b) => (b.onclick = () => { if (b.dataset.v !== 'clips' && !R.music) return toast('Add a song first (below)'); R.sound = b.dataset.v; save(); segs(); }));
  // high quality
  $('#hq', v).onclick = async () => {
    stop(); info();
    if (!tl.shots.some((s) => s.kind !== 'cover')) return toast('Add shots first');
    if (!hqSupported()) return toast('This phone cannot make video here. Update iOS (16.4 or later) and try again.', 5000);
    if ('Notification' in window && Notification.permission === 'default') { try { Notification.requestPermission(); } catch {} }
    let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch {}
    const o = document.createElement('div'); o.className = 'sheet';
    o.innerHTML = `<div class="sheet-card"><h3 style="margin-top:0">Making the reel</h3><div class="bar-p"><div style="width:0"></div></div><div class="hint center" id="rp">Preparing…</div><div id="rres"></div></div>`;
    document.body.append(o); const bar = $('.bar-p div', o), rp = $('#rp', o);
    const src2 = new Sources((x) => mediaGet('or_' + x)); const t0 = Date.now();
    try {
      await refreshCover();
      let music = null;
      if (!(await hqAudioSupported())) toast('This phone cannot add sound to the video: add the sound in Edits when posting.', 5000);
      else { rp.textContent = 'Mixing the sound…'; try { music = await mixAudio({ reel: R, tl, getBlob: (x) => mediaGet('or_' + x), musicBlob: R.music ? await mediaGet('rm_' + B.id) : null, onStep: (p) => (rp.textContent = `Mixing the sound… ${Math.round(p * 100)}%`) }); } catch { toast('Could not mix the sound: the reel will be silent.', 5000); } }
      const blob = await encodeReel({ reel: R, tl, src: src2, cover: cover.canvas, cutouts: cover.cuts.filter((c) => !c.opaque && !c.empty), music, onProgress: (p) => { bar.style.width = Math.round(p * 100) + '%'; const el = (Date.now() - t0) / 1000; rp.textContent = `${Math.round(p * 100)}%${p > 0.05 ? ` · about ${Math.max(1, Math.round(el / p * (1 - p) / 60))} min left` : ''}`; } });
      const name = (B.name || 'reel').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'reel';
      const file = new File([blob], name + '.mp4', { type: 'video/mp4' });
      rp.textContent = `Ready · ${(blob.size / 1048576).toFixed(0)} MB · ${tl.dur.toFixed(1)} s`;
      $('#rres', o).innerHTML = `<button class="btn primary big" id="shV">Share or save the reel</button><button class="btn big" id="shC">Save the cover (PNG)</button><button class="btn ghost big" id="rcl">Close</button><div class="hint">In Instagram, turn on Settings → Data usage and media quality → <b>Upload at highest quality</b>.</div>`;
      $('#shV', o).onclick = () => shareFiles([file]);
      $('#shC', o).onclick = () => cover.canvas.toBlob((b) => shareFiles([new File([b], name + '-cover.png', { type: 'image/png' })]), 'image/png');
      $('#rcl', o).onclick = () => o.remove();
      if (document.visibilityState !== 'visible' && Notification?.permission === 'granted') (await navigator.serviceWorker?.ready)?.showNotification('Reel ready', { body: B.name || 'Your reel', icon: 'icons/icon-192.png', data: { url: '#/reel/' + B.id } });
    } catch (e) {
      rp.textContent = 'Could not make the reel: ' + (e.message || e); $('#rres', o).innerHTML = '<button class="btn big" id="rcl">Close</button>'; $('#rcl', o).onclick = () => o.remove();
    } finally { src2.clear(); lock?.release?.(); }
  };
  leave = () => { stop(); src.clear(); };
  segs(); renderSecs(); renderCuts(); renderMus(); refreshCover().then(() => draw(0));
}

// ---------- upload a batch to Drive (feed v7), in a folder named like 2026.11.07_TBZP_Event name ----------
db.prefs.mediaParent ||= {};
function driveName(B) {
  const ev = B.eventId && getEvent(B.eventId), d = (ev?.date || localDay(B.created)).replace(/-/g, '.');
  return `${d}_${schoolCode(B.school || (ev && evOwner(ev) === 'middle' ? 'Middle' : ev && evOwner(ev) === 'primary' ? 'Primary' : ''))}_${(ev ? t2(ev) : B.name || 'Photos').replace(/[\/:*?"<>|]/g, '-').trim()}`;
}
const blobB64 = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
const extOf = (b, i) => ((b.name || i.name || '').match(/\.(\w{2,4})$/)?.[1] || (/png/.test(b.type) ? 'png' : /quicktime/.test(b.type) ? 'mov' : /video/.test(b.type) ? 'mp4' : /heic/.test(b.type) ? 'heic' : 'jpg')).toLowerCase();
function driveCard(B, box) {
  if (!box) return;
  const all = B.items.filter((i) => !i.dup), picks = all.filter((i) => i.pick && i.pick !== 'skip'), up = all.filter((i) => i.up).length;
  B.driveScope ||= 'all';
  box.innerHTML = !feedBase() ? '<div class="hint" style="margin:0">Link the people feed (Settings → People lists) to upload batches to Drive.</div>' : `
    ${B.drive ? `<div class="label"><a href="${esc(B.drive.url)}" target="_blank">📁 ${esc(B.drive.name)}</a></div><div class="hint" style="margin:2px 0 8px">${up} of ${all.length} uploaded</div>` : ''}
    <div class="label">Folder name</div><input type="text" id="dName" value="${esc(B.drive?.name || driveName(B))}">
    <div class="seg" id="dScope" style="margin-top:8px"><button data-v="all">All ${all.length}</button><button data-v="picks">Picks only ${picks.length}</button></div>
    <button class="btn primary" id="dGo" style="width:100%;margin-top:8px">${B.drive ? 'Upload the rest' : 'Upload to Drive'}</button>
    <div class="hint" style="margin:6px 0 0">Goes into ${db.prefs.mediaParent[B.school] ? 'your ' + esc(B.school) + ' photos folder' : '“TBZ PR – Event photos” in your Drive'} (Settings → Drive folders for photos). Files over 35 MB (long videos) are listed for you to add by hand.</div>`;
  $$('#dScope button', box).forEach((b) => { b.classList.toggle('on', b.dataset.v === B.driveScope); b.onclick = () => { B.driveScope = b.dataset.v; save(); driveCard(B, box); }; });
  $('#dGo', box)?.addEventListener('click', async () => {
    const btn = $('#dGo', box), name = $('#dName', box).value.trim() || driveName(B);
    const xs = (B.driveScope === 'picks' ? picks : all).filter((i) => !i.up);
    if (!xs.length) return toast('Nothing left to upload');
    btn.disabled = true; const big = []; let n = 0, failed = 0;
    try {
      if (!B.drive || B.drive.name !== name) { btn.textContent = 'Making the folder…'; B.drive = await feedPost({ action: 'mediaFolder', name, parent: db.prefs.mediaParent[B.school] || '' }); save(); }
      const order = B.items.filter((i) => !i.dup); let k = 0;
      for (const i of xs) {
        n++; btn.textContent = `Uploading ${n} of ${xs.length}…`;
        const bl = await mediaGet('or_' + i.id); if (!bl) { failed++; continue; }
        if (bl.size > 35 * 1048576) { big.push(i.name || i.id); continue; }
        k = order.indexOf(i) + 1;
        try { const j = await feedPost({ action: 'upload', folder: B.drive.id, name: `${B.drive.name}_${String(k).padStart(3, '0')}.${extOf(bl, i)}`, mime: bl.type || 'application/octet-stream', data: await blobB64(bl) }, 180000); i.up = j.id; save(); }
        catch (e) { if (/Unknown action/.test(e.message)) throw e; failed++; }
      }
      toast(`${n - failed - big.length} uploaded${failed ? `, ${failed} failed (tap again to retry)` : ''}${big.length ? `. Too big, add by hand: ${big.join(', ')}` : ''}`, 6000);
    } catch (e) { toast(/Unknown action/.test(e.message) ? 'Update your Google script to v7 first (see the setup doc).' : 'Upload stopped: ' + whyFailed(e), 6000); }
    driveCard(B, box);
  });
}

// Turn the picks into pieces in the event (or under Social posts when there is no event).
function makeSheet(B) {
  const n = (k) => pickCount(B, k);
  const o = document.createElement('div'); o.className = 'sheet';
  o.innerHTML = `<div class="sheet-card"><h3 style="margin-top:0">Make from your picks</h3>
    <a class="btn primary big" href="#/reel/${B.id}" data-m="">🎬 One reel from this batch (shots, transitions, music)</a>
    ${n('carousel') ? `<button class="btn primary big" data-m="carousel">🖼 A carousel of ${n('carousel')}</button>` : ''}
    ${n('story') ? `<button class="btn big" data-m="story">⬚ ${n('story')} stor${n('story') > 1 ? 'ies' : 'y'}</button>` : ''}
    ${n('post') ? `<button class="btn big" data-m="post">▢ ${n('post')} post${n('post') > 1 ? 's' : ''}</button>` : ''}
    ${n('reel') ? `<button class="btn big" data-m="reel">▶︎ ${n('reel')} separate short video${n('reel') > 1 ? 's' : ''} (one per clip, text only)</button>` : ''}
    <button class="btn big" data-m="save">⬇︎ Save the picks to Photos</button>
    <div class="hint">${B.eventId && getEvent(B.eventId) ? 'They go into ' + esc(t2(getEvent(B.eventId))) + '.' : 'No event chosen: they go under Social posts.'} Students in the photos: check media consent before posting (<a href="#/consent">Media consent</a>).</div>
    <button class="btn ghost big" data-m="">Cancel</button></div>`;
  document.body.append(o);
  $$('[data-m]', o).forEach((b) => (b.onclick = async () => {
    const m = b.dataset.m; o.remove(); if (!m) return;
    const ev = (B.eventId && getEvent(B.eventId)) || quickEvent();
    const xs = B.items.filter((i) => i.pick === (m === 'save' ? i.pick : m) && i.pick && i.pick !== 'skip' && !i.dup);
    if (m === 'save') { const fs = []; for (const i of xs) { const bl = await mediaGet('or_' + i.id); if (bl) fs.push(new File([bl], bl.name || i.name || i.id + (i.kind === 'video' ? '.mp4' : '.jpg'), { type: bl.type })); } return shareFiles(fs); }
    if (m === 'carousel') {
      const st = newStory({ kind: 'carousel', format: 'post', template: 'cover', label: B.name || 'Carousel', aiNote: B.note || '', slides: xs.slice(0, 20).map((i, k) => ({ ...newSlide(k ? 'caption' : 'cover'), mediaRef: i.id })) });
      ev.stories.push(st); xs.forEach((i) => (i.used = st.id)); save(); toast('Carousel made. Tap ✨ to write the slides from what they wrote.', 4500); return go(storyHref(ev, st));
    }
    let k = 0; for (const i of xs) { k++; const st = newStory({ format: m === 'reel' ? 'reel' : m, template: 'caption', label: `${PICKS[m][1].replace(/s$/, '')} ${k}${B.name ? ' · ' + B.name : ''}`, aiNote: B.note || '', mediaRef: i.id }); ev.stories.push(st); i.used = st.id; }
    save(); toast(`${xs.length} made. Open each one and tap ✨ to write its text.`, 4500); go(ev.quick ? '#/social' : '#/event/' + ev.id);
  }));
}
async function deleteBatch(B) { await mediaDel(B.items.flatMap((i) => ['or_' + i.id, 'th_' + i.id])); db.batches = db.batches.filter((x) => x !== B); save(); }

// ================= Daily photo triage =================
// Every day: bring in the new photos from the phone, the app splits them into sets by the time they
// were taken, and walks you through each set: one event? → Primary/Middle → name → upload to Drive →
// check Drive → make content? → posted/scheduled? → "safe to delete" and Mark in Photos (a shortcut
// puts exactly that time window into the album "✅ Uploaded – safe to delete"; you delete from there).
// Photos are read on this device only; they leave it only for your own Drive.
const TRI = ['check', 'school', 'name', 'upload', 'content', 'write', 'post', 'mark', 'done'];
const TRI_ALBUM = '✅ Uploaded – safe to delete', TRI_SHORTCUT = 'TBZ Mark uploaded';
const p2 = (n) => String(n).padStart(2, '0');
const localStamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
const localDay = (ms) => localStamp(ms).slice(0, 10);
const hm = (ms) => localStamp(ms).slice(11, 16);

// When the photo was taken: EXIF DateTimeOriginal (JPEG), or the movie header (MOV/MP4). 0 if unknown.
async function takenAt(file) {
  try {
    const v = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (v.byteLength > 4 && v.getUint16(0) === 0xffd8) {
      let o = 2;
      while (o + 10 < v.byteLength) {
        const m = v.getUint16(o), len = v.getUint16(o + 2);
        if (m === 0xffe1 && v.getUint32(o + 4) === 0x45786966) return exifTaken(v, o + 10);
        if ((m & 0xff00) !== 0xff00 || m === 0xffda) break;
        o += 2 + len;
      }
      return 0;
    }
    if (isVideoFile(file)) return await movieTaken(file);
  } catch { /* unreadable: fall back */ }
  return 0;
}
function exifTaken(v, t) {
  const le = v.getUint16(t) === 0x4949, u16 = (x) => v.getUint16(t + x, le), u32 = (x) => v.getUint32(t + x, le);
  const ifd = (off) => { const n = u16(off), out = {}; for (let i = 0; i < n; i++) { const e = off + 2 + i * 12; out[u16(e)] = u32(e + 8); } return out; };
  const str = (off) => { let s = ''; for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(t + off + i)); return s; };
  const i0 = ifd(u32(4)); let dt = i0[0x0132] ? str(i0[0x0132]) : '';
  if (i0[0x8769]) { const ex = ifd(i0[0x8769]); if (ex[0x9003]) dt = str(ex[0x9003]); }
  const m = dt.match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
  return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0;
}
async function movieTaken(file) {
  for (const [a, b] of [[0, 262144], [Math.max(0, file.size - 4194304), file.size]]) {
    const u = new Uint8Array(await file.slice(a, b).arrayBuffer());
    for (let i = 4; i < u.length - 24; i++) if (u[i] === 0x6d && u[i + 1] === 0x76 && u[i + 2] === 0x68 && u[i + 3] === 0x64) {
      const dv = new DataView(u.buffer, u.byteOffset + i + 4), ver = dv.getUint8(0);
      const s = ver === 1 ? Number(dv.getBigUint64(4)) : dv.getUint32(4);
      return s > 2082844800 ? (s - 2082844800) * 1000 : 0; // seconds since 1904 → ms since 1970
    }
  }
  return 0;
}

const triPending = () => db.batches.filter((b) => b.tri && !['done', 'skipped'].includes(b.tri.step)).sort((a, b) => a.created - b.created);
const triRange = (B) => { const ts = B.items.map((i) => i.t).filter(Boolean); return { from: Math.min(...ts), to: Math.max(...ts) }; };
const triCounts = (B) => { const v = B.items.filter((i) => i.kind === 'video').length, p = B.items.length - v; return [p ? `${p} photo${p > 1 ? 's' : ''}` : '', v ? `${v} video${v > 1 ? 's' : ''}` : ''].filter(Boolean).join(', '); };
function triHead(B) {
  const r = triRange(B), g = B.items.filter((i) => i.tg).length;
  return `<div class="label">${esc(dayText(localDay(r.from)))} · ${hm(r.from)}${hm(r.to) !== hm(r.from) ? '–' + hm(r.to) : ''}</div>
    <div class="hint" style="margin:2px 0 8px">${triCounts(B)}${B.name ? ' · ' + esc(B.name) : ''}${B.school ? ' · ' + esc(B.school) : ''}${g ? ` · <span style="color:var(--orange)">${g} without a time taken</span>` : ''}</div>`;
}

// Bring photos in: read on the device, skip ones already triaged, split by time into sets.
async function triImport(files, prog) {
  files = [...files].filter((f) => /^(image|video)\//.test(f.type) || /\.(jpe?g|png|heic|webp|mov|mp4|m4v)$/i.test(f.name));
  db.triSeen ||= []; const seen = new Set(db.triSeen), got = []; let again = 0, failed = 0, n = 0;
  for (const f of files) {
    prog(++n, files.length);
    let t = await takenAt(f), tg = false;
    if (!t) { t = f.lastModified || Date.now(); tg = true; }
    const sig = `${f.size}|${t}`; if (seen.has(sig)) { again++; continue; }
    const it = { id: uid('m'), kind: isVideoFile(f) ? 'video' : 'image', name: f.name, size: f.size, pick: '', at: Date.now(), t, tg, sig };
    try {
      const ft = await mediaFeatures(f); Object.assign(it, { w: ft.w, h: ft.h, dur: ft.dur || 0, hash: ft.hash || '', hist: ft.hist || null, sharp: ft.sharp || 0, bright: ft.bright || 128, g16: ft.g16 || null });
      await mediaPut('or_' + it.id, f); if (ft.thumb) await mediaPut('th_' + it.id, ft.thumb);
      if (!ft.w && it.kind === 'image') { failed++; await mediaDel(['or_' + it.id]); continue; }
      got.push(it); seen.add(sig); db.triSeen.push(sig);
    } catch (e) { failed++; if (/quota|space/i.test(e?.message || '')) { toast('This device is out of space. Finish a set first to free it.', 5000); break; } }
  }
  db.triSeen = db.triSeen.slice(-6000);
  got.sort((a, b) => a.t - b.t);
  const gap = (db.prefs.triGap || 30) * 60000, sets = [];
  for (const it of got) { const s = sets[sets.length - 1], last = s?.[s.length - 1]; if (!s || it.t - last.t > gap || localDay(it.t) !== localDay(last.t)) sets.push([it]); else s.push(it); }
  for (const xs of sets) { const B = newBatch({ source: 'My camera', items: xs, created: xs[0].t, tri: { step: 'check' } }); sortBatch(B); db.batches.push(B); }
  save();
  return { added: got.length, sets: sets.length, again, failed };
}

async function triFree(B) {
  const ev = B.eventId && getEvent(B.eventId), keep = new Set();
  if (ev && B.tri.content !== 'no') for (const s of ev.stories) { if (s.mediaRef) keep.add(s.mediaRef); for (const sl of s.slides || []) if (sl.mediaRef) keep.add(sl.mediaRef); }
  if (B.tri.content === 'later') B.items.forEach((i) => keep.add(i.id));
  await mediaDel(B.items.flatMap((i) => (keep.has(i.id) ? [] : ['or_' + i.id, 'th_' + i.id])));
  for (const i of B.items) { delete i.hist; delete i.g16; if (!keep.has(i.id)) i.gone = true; }
}

// Upload items one by one (feed v7), then read the folder back (feed v8) and compare names and sizes.
async function triUpload(B, name, step) {
  if (!B.drive || B.drive.name !== name) { step('Making the folder…'); B.drive = await feedPost({ action: 'mediaFolder', name, parent: db.prefs.mediaParent[B.school] || '' }); save(); }
  const xs = B.items.filter((i) => !i.up), big = []; let n = 0, failed = 0;
  for (const i of xs) {
    step(`Uploading ${++n} of ${xs.length}…`);
    const bl = await mediaGet('or_' + i.id); if (!bl) { failed++; continue; }
    if (bl.size > 35 * 1048576) { big.push(i); continue; }
    const fn = `${B.drive.name}_${String(B.items.indexOf(i) + 1).padStart(3, '0')}.${extOf(bl, i)}`;
    try { const j = await feedPost({ action: 'upload', folder: B.drive.id, name: fn, mime: bl.type || 'application/octet-stream', data: await blobB64(bl) }, 180000); i.up = j.id; i.upName = fn; i.upSize = bl.size; save(); }
    catch (e) { if (/Unknown action/.test(e.message)) throw e; failed++; }
  }
  step('Checking Drive…');
  return triVerify(B, big.map((i) => i.id));
}
async function triVerify(B, big = B.tri.check?.big || []) {
  let have = null, how = 'sizes';
  try { const l = await feedPost({ action: 'listFolder', folder: B.drive.id }); have = new Map(l.files.map((f) => [f.name, f.size])); }
  catch (e) { if (!/Unknown action/.test(e.message)) throw e; how = 'receipts'; }
  const ok = B.items.filter((i) => i.up && (how === 'receipts' || have.get(i.upName) === i.upSize));
  const missing = B.items.filter((i) => !ok.includes(i) && !big.includes(i.id));
  for (const i of missing) delete i.up; // not (or not fully) in Drive: send again
  B.tri.check = { total: B.items.length, ok: ok.length, how, big, missing: missing.map((i) => i.id), at: Date.now() };
  save(); return B.tri.check;
}
const triSafe = (B) => { const c = B.tri.check; return c && (c.ok === c.total || (c.ok + c.big.length === c.total && B.tri.bigByHand)); };

function triageView(id) {
  const pend = triPending(), B = (id && db.batches.find((b) => b.id === id && b.tri)) || pend[0];
  const done = db.batches.filter((b) => b.tri && ['done', 'skipped'].includes(b.tri.step)).sort((a, b) => b.created - a.created).slice(0, 8);
  const v = show('Photo triage', '#/', `
    <div class="card"><div class="label">📸 Bring in new photos</div>
      <div class="hint" style="margin:2px 0 8px">Tap below → <b>Photos</b> → drag across everything new since last time (or Albums → Recents). Read on this phone only; photos you already did are skipped.</div>
      <label class="btn primary big" style="margin:0">+ Choose photos &amp; videos<input type="file" id="triAdd" accept="image/*,video/*" multiple hidden></label>
      <div id="prog" hidden style="margin-top:8px"><div class="bar-p"><div></div></div><div class="hint center" id="progT"></div></div></div>
    ${B ? `<h3>${pend.length > 1 ? `Set ${pend.indexOf(B) + 1} of ${pend.length}` : 'This set'}</h3><div class="card" id="step"></div>` : `<div class="card"><div class="label">✓ All clear</div><div class="hint" style="margin:2px 0 0">Nothing waiting. Bring in today’s photos when you have them.</div></div>`}
    ${pend.length > 1 ? `<h3>Waiting</h3><div class="list">${pend.filter((x) => x !== B).map((x) => { const r = triRange(x); return `<a class="item" href="#/triage/${x.id}"><span style="font-size:22px">🗂</span><div class="main"><div class="t">${esc(x.name || dayText(localDay(r.from)) + ' · ' + hm(r.from))}</div><div class="s">${triCounts(x)} · ${esc(TRI_LABEL[x.tri.step])}</div></div><span class="chev">›</span></a>`; }).join('')}</div>` : ''}
    ${done.length ? `<h3>Done recently</h3><div class="list">${done.map((x) => `<div class="item"><span style="font-size:20px">${x.tri.step === 'skipped' ? '⤫' : '✓'}</span><div class="main"><div class="t">${esc(x.name || 'Left out')}</div><div class="s">${triCounts(x)}${x.drive ? ` · <a href="${esc(x.drive.url)}" target="_blank">Drive folder</a>` : ''}${x.tri.posted ? ' · ' + esc(x.tri.posted) : ''}</div></div></div>`).join('')}</div>` : ''}
    <details class="more"><summary>Set up “Mark in Photos” (once)</summary><div class="in hint" style="margin:0">${TRI_SETUP}</div></details>`);
  $('#triAdd', v).onchange = async (e) => {
    const files = e.target.files; if (!files.length) return;
    $('#prog', v).hidden = false; const bar = $('#prog .bar-p div', v);
    const r = await triImport(files, (n, t) => { $('#progT', v).textContent = `Reading ${n} of ${t} on this phone…`; bar.style.width = Math.round(n / t * 100) + '%'; });
    e.target.value = '';
    toast(r.added ? `${r.added} new in ${r.sets} set${r.sets > 1 ? 's' : ''}${r.again ? ` · ${r.again} already done, skipped` : ''}${r.failed ? ` · ${r.failed} could not be read` : ''}` : r.again ? 'All of those were done already' : 'Nothing could be read', 4500);
    route();
  };
  if (B) triStep(B, $('#step', v), pend);
}
const TRI_LABEL = { check: 'Check the set', school: 'Primary or Middle', name: 'Name it', upload: 'Upload to Drive', content: 'Make content?', write: 'Describe it', post: 'Posted or scheduled?', mark: 'Safe to delete', done: 'Done', skipped: 'Left out' };
const TRI_SETUP = `<b>1.</b> In Photos: Albums → + → New Album → <b>${TRI_ALBUM}</b>.<br>
  <b>2.</b> Shortcuts app → + → name it exactly <b>${TRI_SHORTCUT}</b>.<br>
  <b>3.</b> Add <b>Split Text</b>: Shortcut Input, separator Custom: <b>|</b><br>
  <b>4.</b> Add <b>Get Item from List</b> (First Item) → <b>Get Dates from Input</b> → <b>Set Variable</b> “Start”.<br>
  <b>5.</b> Add <b>Get Item from List</b> (Item At Index 2, from Split Text) → <b>Get Dates from Input</b> → <b>Set Variable</b> “End”.<br>
  <b>6.</b> Add <b>Find Photos</b> → Add Filter: <b>Date Taken is after</b> Start, and <b>Date Taken is before</b> End.<br>
  <b>7.</b> Add <b>Add Photos to Album</b>: Photos → album ${TRI_ALBUM}.<br>
  <b>8.</b> Add <b>Count</b> (Photos) → <b>Show Notification</b>: “Marked [Count] photos”. Done.<br>
  <b>Use:</b> the app’s <b>Mark in Photos</b> button runs it for one set. The number in the notification should match the app. Then in Photos open the album → Select → Select All → 🗑 Delete. Deleted photos stay in Recently Deleted for 30 days.<br>
  <b>Note:</b> it goes by the time taken, so a personal photo taken in the same minutes is marked too. Look at the album before you delete.`;

function triStep(B, box, pend) {
  const T = B.tri, go2 = (s) => { T.step = s; save(); route(); };
  const back = (s) => `<button class="btn ghost" data-tb="${s}" style="margin-top:8px">‹ Back</button>`;
  const wireBack = () => $$('[data-tb]', box).forEach((b) => (b.onclick = () => go2(b.dataset.tb)));
  const thumbs = (xs, cls = '') => `<div class="mgrid ${cls}">${xs.map((i, k) => `<button class="mthumb ${i.dup ? 'dup' : ''}" data-k="${k}"><img data-th="${i.id}" alt="">${i.kind === 'video' ? `<span class="mv">▶︎ ${i.dur ? Math.round(i.dur) + 's' : ''}</span>` : ''}${i.tg ? '<span class="mb" style="color:var(--orange)">?</span>' : ''}${i.pick && i.pick !== 'skip' ? `<span class="mp ${i.pick}">${PICKS[i.pick][2]}</span>` : ''}</button>`).join('')}</div>`;
  const loadThumbs = () => { for (const img of $$('[data-th]', box)) thumbURL(img.dataset.th).then((u) => { if (u) img.src = u; }); };
  const ev = B.eventId && getEvent(B.eventId);
  const r = triRange(B);

  if (T.step === 'check') {
    const i0 = pend.indexOf(B), next = pend[i0 + 1];
    box.innerHTML = `${triHead(B)}<div class="label">Is this one event?</div>
      <div class="hint" style="margin:2px 0 8px">In the order taken. If another event starts part-way, tap its first photo to split there.</div>
      ${thumbs(B.items)}
      <button class="btn primary big" id="yes" style="margin-top:10px">✓ Yes, one event</button>
      ${next && next.tri.step === 'check' ? `<button class="btn big" id="join">Join with the next set (${hm(triRange(next).from)})</button>` : ''}
      <button class="btn ghost big" id="out">Not for work: leave these out</button>`;
    loadThumbs();
    $$('[data-k]', box).forEach((b) => (b.onclick = () => {
      const k = +b.dataset.k; if (!k) return toast('That is the first photo. Tap the first photo of the other event.');
      if (!confirm(`Start a new set from this photo? This set keeps ${k}, the new one gets ${B.items.length - k}.`)) return;
      const nb = newBatch({ source: B.source, items: B.items.slice(k), created: B.items[k].t, tri: { step: 'check' } });
      B.items = B.items.slice(0, k); sortBatch(B); sortBatch(nb); db.batches.splice(db.batches.indexOf(B) + 1, 0, nb); save(); route();
    }));
    $('#yes', box).onclick = () => go2('school');
    $('#join', box)?.addEventListener('click', () => { B.items = B.items.concat(next.items).sort((a, b) => a.t - b.t); db.batches = db.batches.filter((x) => x !== next); sortBatch(B); save(); route(); });
    $('#out', box).onclick = async () => { if (!confirm('Leave these out of the triage? They stay in your Photos as they are; the app forgets them.')) return; T.content = 'no'; await triFree(B); go2('skipped'); };
    return;
  }
  if (T.step === 'school') {
    box.innerHTML = `${triHead(B)}<div class="label">Which school?</div>
      <div class="row" style="margin-top:8px"><button class="btn big primary" data-s="Primary">Primary (TBZP)</button><button class="btn big primary" data-s="Middle">Middle (TBZM)</button></div>
      <button class="btn big" data-s="">Whole school (TBZ)</button>${back('check')}`;
    $$('[data-s]', box).forEach((b) => (b.onclick = () => { B.school = b.dataset.s; go2('name'); }));
    wireBack(); return;
  }
  if (T.step === 'name') {
    const d = localDay(r.from), evs = realEvents().filter((e) => e.date && Math.abs(daysTo(e.date) - daysTo(d)) <= 1);
    box.innerHTML = `${triHead(B)}<div class="label">What was it?</div>
      ${evs.length ? `<div class="chips" style="margin:6px 0">${evs.map((e) => `<button data-ev="${e.id}" class="${B.eventId === e.id ? 'on' : ''}">${esc(t2(e))}</button>`).join('')}</div>` : ''}
      <input type="text" id="triName" value="${esc(B.name || (ev ? t2(ev) : ''))}" placeholder="e.g. Science fair">${micHtml('triName')}
      <div class="hint" style="margin:8px 0 0">Drive folder: <b id="fold"></b></div>
      <button class="btn primary big" id="nx" style="margin-top:10px">Next ›</button>${back('school')}`;
    const fold = () => { $('#fold', box).textContent = triFolder(B, $('#triName', box).value); };
    $('#triName', box).oninput = fold; fold(); wireMic(box); wireBack();
    $$('[data-ev]', box).forEach((b) => (b.onclick = () => { const e = getEvent(b.dataset.ev); B.eventId = B.eventId === e.id ? '' : e.id; if (B.eventId) $('#triName', box).value = t2(e); $$('[data-ev]', box).forEach((x) => x.classList.toggle('on', x.dataset.ev === B.eventId)); fold(); save(); }));
    $('#nx', box).onclick = () => { const n = $('#triName', box).value.trim(); if (!n) { $('#triName', box).focus(); return toast('Give it a name first'); } if (micOn) micOn.rec.stop(); B.name = n; go2('upload'); };
    return;
  }
  if (T.step === 'upload') {
    const name = triFolder(B, B.name), c = T.check;
    box.innerHTML = `${triHead(B)}<div class="label">Upload to Google Drive</div>
      <div class="hint" style="margin:2px 0 8px">📁 ${esc(B.drive?.name || name)}<br>Into ${db.prefs.mediaParent[B.school] ? 'your ' + esc(B.school) + ' photos folder' : '“TBZ PR – Event photos”'} (Settings → Drive folders for photos).</div>
      ${!feedBase() ? '<div class="hint">First link the people feed: Settings → People lists.</div>' : `
      ${c ? triCheckHtml(B) : ''}
      ${c && triSafe(B) ? '<button class="btn primary big" id="nx">Next ›</button>' : `<button class="btn primary big" id="up">${c ? '⬆︎ Upload the rest' : `⬆︎ Upload all ${B.items.length}`}</button>`}
      ${c && !triSafe(B) && c.ok + c.big.length === c.total ? `<label class="check"><input type="checkbox" id="byHand"> I added the big ones to the folder by hand</label>` : ''}`}
      ${back('name')}`;
    wireBack();
    $('#nx', box)?.addEventListener('click', () => go2('content'));
    $('#byHand', box)?.addEventListener('change', (e) => { B.tri.bigByHand = e.target.checked; save(); route(); });
    $('#up', box)?.addEventListener('click', async (e) => {
      const btn = e.target; btn.disabled = true;
      try { const k = await triUpload(B, B.drive?.name || name, (t) => (btn.textContent = t)); toast(k.ok === k.total ? `✓ All ${k.total} are in Drive` : `${k.ok} of ${k.total} checked in Drive`, 4000); }
      catch (err) { toast(/Unknown action/.test(err.message) ? 'Update your Google script to v8 first (see the setup doc).' : 'Upload stopped: ' + whyFailed(err), 6000); }
      route();
    });
    return;
  }
  if (T.step === 'content') {
    box.innerHTML = `${triHead(B)}${triCheckHtml(B)}<div class="label" style="margin-top:8px">Make content from this?</div>
      <div class="hint" style="margin:2px 0 8px">A story, a post or a carousel for Instagram, written from what you tell me.</div>
      <button class="btn primary big" data-c="yes">✨ Yes, let me describe it</button>
      <button class="btn big" data-c="later">Later (keep it in my content list)</button>
      <button class="btn ghost big" data-c="no">No, Drive is enough</button>${back('upload')}`;
    wireBack();
    $$('[data-c]', box).forEach((b) => (b.onclick = () => {
      T.content = b.dataset.c;
      if (T.content === 'yes') {
        if (!ev) { const e = newEvent({ titleEN: B.name, date: localDay(r.from), school: B.school, fromPhotos: true }); db.events.push(e); B.eventId = e.id; }
        B.note && !B.desc && (B.desc = B.note); autoPick(B); return go2('write');
      }
      if (T.content === 'later') { const p = newPost({ title: B.name, status: 'idea', eventId: B.eventId || '', assets: B.drive?.url || '', notes: `Photos: ${triCounts(B)}, in Drive (${B.drive?.name || ''}). Kept in the app under Photo triage.` }); db.posts.push(p); T.postId = p.id; T.posted = 'later'; }
      go2('mark');
    }));
    return;
  }
  if (T.step === 'write') {
    const e = ev || getEvent(B.eventId);
    const pics = B.items.filter((i) => i.pick === 'carousel' && !i.gone);
    const o = { id: 'triAI', obj: B, key: 'desc', title: '🎤 What happened?', rows: 4, counts: [1, 3, 5], count: T.n || 3, onCount: (n) => { T.n = +n; save(); },
      hint: 'Say it in plain words: who, what, the message. Names of guests with their titles help.', placeholder: 'e.g. Grade 4 showed their science projects to parents; the principal visited; best project was on water saving…', go: 'Write the posts',
      extra: `<label class="check"><input type="checkbox" id="triCar" ${pics.length >= 2 ? 'checked' : 'disabled'}> Also make a carousel of the ${pics.length} best photos</label>` };
    box.innerHTML = `${triHead(B)}<div class="hint" style="margin:0 0 6px">Picked: ${pics.length} best photos (★ one per look-alike group). Change them in the <a href="#/sort/${B.id}">photo sorter</a>.</div>
      ${thumbs(pics, 'small')}${aiCardHtml(o)}<button class="btn ghost big" id="skipW">Skip writing for now</button>${back('content')}`;
    loadThumbs(); wireBack();
    $('#skipW', box).onclick = () => go2('post');
    o.after = () => route();
    wireAI(box, o, (text, n) => planPrompt2(e, text, n, 'done'), (a) => {
      const before = e.stories.length, n = applyPlan(e, a, false); if (!n) throw new Error('No stories in that answer');
      const made = e.stories.slice(before), vids = B.items.filter((i) => i.kind === 'video' && i.pick && i.pick !== 'skip');
      made.forEach((st, k) => { const v2 = /reel|story/.test(st.format) && vids.length ? vids.shift() : pics[k % Math.max(1, pics.length)]; if (v2) { st.mediaRef = v2.id; v2.used = st.id; } });
      let car = null;
      if ($('#triCar', box)?.checked && pics.length >= 2) { car = newStory({ kind: 'carousel', format: 'post', template: 'cover', label: B.name, aiNote: B.desc || '', captionEN: a.event?.captionEN || '', captionAR: a.event?.captionAR || '', slides: pics.slice(0, 20).map((i, k) => ({ ...newSlide(k ? 'caption' : 'cover'), mediaRef: i.id })) }); e.stories.push(car); }
      const p = newPost({ title: B.name, format: car ? 'Carousel' : 'Story', eventId: e.id, status: 'ready', captionEN: a.event?.captionEN || '', captionAR: a.event?.captionAR || '', assets: B.drive?.url || '', storyRef: car ? { eventId: e.id, storyId: car.id } : null });
      db.posts.push(p); T.postId = p.id; T.step = 'post';
      return `${n} stor${n > 1 ? 'ies' : 'y'}${car ? ' and a carousel' : ''} written ✓`;
    });
    return;
  }
  if (T.step === 'post') {
    const e = getEvent(B.eventId), p = postById(T.postId);
    const made = e ? e.stories.filter((s) => B.items.some((i) => i.id === s.mediaRef) || (s.slides || []).some((sl) => B.items.some((i) => i.id === sl.mediaRef))) : [];
    box.innerHTML = `${triHead(B)}${made.length ? `<div class="label">Made from this set</div><div class="list" style="margin:6px 0 10px">${made.map((s) => `<a class="item" href="${storyHref(e, s)}"><div class="main"><div class="t">${esc(s.label || s.titleEN || 'Piece')}</div><div class="s">${esc(s.kind === 'carousel' ? 'Carousel' : FORMATS[s.format]?.label || s.format)}</div></div><span class="chev">›</span></a>`).join('')}</div><div class="hint" style="margin:0 0 10px">Open each to check it, then save the images and post or schedule them in Instagram or Meta Business Suite yourself.</div>` : ''}
      <div class="label">Where is it now?</div>
      <button class="btn primary big" data-p="posted" style="margin-top:8px">✓ I posted it</button>
      <button class="btn big" data-p="scheduled">🗓 I scheduled it</button>
      <div id="sch" hidden class="field" style="margin-top:6px"><div class="label">When? (optional)</div><div class="pair"><input type="date" id="schD"><input type="time" id="schT"></div><button class="btn primary" id="schGo" style="width:100%;margin-top:8px">Save</button></div>
      <button class="btn ghost big" data-p="ready">Not yet: I’ll do it later</button>${back(T.content === 'yes' ? 'write' : 'content')}`;
    wireBack();
    const fin = (st, date = '', time = '') => { T.posted = st; if (p) { p.status = st; if (date) p.date = date; if (time) p.time = time; if (st === 'posted' && !p.date) p.date = today(); } go2('mark'); };
    $$('[data-p]', box).forEach((b) => (b.onclick = () => { if (b.dataset.p === 'scheduled') { $('#sch', box).hidden = false; return $('#schD', box).focus(); } fin(b.dataset.p); }));
    $('#schGo', box).onclick = () => fin('scheduled', $('#schD', box).value, $('#schT', box).value);
    return;
  }
  if (T.step === 'mark') {
    const c = T.check, safe = triSafe(B), g = B.items.filter((i) => i.tg).length;
    const txt = `${localStamp(r.from - 1000)}|${localStamp(r.to + 1000)}|${B.items.length}`;
    const url = `shortcuts://run-shortcut?name=${encodeURIComponent(TRI_SHORTCUT)}&input=text&text=${encodeURIComponent(txt)}`;
    box.innerHTML = `${triHead(B)}
      ${safe ? `<div class="verify ok"><div class="label">✓ ${c.ok + (B.tri.bigByHand ? c.big.length : 0)} of ${c.total} are in Drive: safe to delete from your phone</div><div class="hint" style="margin:2px 0 0">${c.how === 'sizes' ? 'Checked in Drive: every file name and size matches this phone.' : 'Each upload was confirmed by Drive. (Update the script to v8 for a full size check.)'}</div></div>` : triCheckHtml(B)}
      ${safe ? `<a class="btn primary big" id="mark" href="${esc(url)}" style="margin-top:10px">📌 Mark in Photos</a>
      <div class="hint" style="margin:6px 0 0">Runs the shortcut <b>${TRI_SHORTCUT}</b>: it puts the photos taken ${hm(r.from)}–${hm(r.to)} on ${esc(dayText(localDay(r.from)))} in the album <b>${TRI_ALBUM}</b>. It should say <b>${B.items.length}</b>. Then open that album → Select → Select All → Delete, now or once a week.${g ? `<br><span style="color:var(--orange)">${g} item${g > 1 ? 's have' : ' has'} no time taken, so the shortcut may miss ${g > 1 ? 'them' : 'it'}: delete ${g > 1 ? 'those' : 'that one'} by hand.</span>` : ''}</div>
      <button class="btn big" id="fin" style="margin-top:10px">Done ✓${pend.length > 1 ? ' · next set' : ''}</button>` : `<button class="btn big" id="toUp" style="margin-top:10px">Back to upload</button>`}
      ${back(T.content === 'yes' ? 'post' : 'content')}`;
    wireBack();
    $('#mark', box)?.addEventListener('click', () => { T.marked = Date.now(); save(); });
    $('#toUp', box)?.addEventListener('click', () => go2('upload'));
    $('#fin', box)?.addEventListener('click', async () => {
      if (!T.marked && !confirm('Done without marking them in Photos? (You can still delete them by hand.)')) return;
      await triFree(B); T.done = Date.now(); go2('done');
      if (location.hash !== '#/triage') go('#/triage');
    });
    return;
  }
  box.innerHTML = `${triHead(B)}<div class="hint">Done.</div>`;
}
function triFolder(B, name) {
  const d = localDay(triRange(B).from).replace(/-/g, '.');
  return `${d}_${schoolCode(B.school)}_${(name || 'Photos').replace(/[\/:*?"<>|]/g, '-').trim()}`;
}
function triCheckHtml(B) {
  const c = B.tri.check; if (!c) return '';
  const name = (id) => esc(B.items.find((i) => i.id === id)?.name || id);
  return `<div class="verify ${c.ok === c.total ? 'ok' : ''}"><div class="label">${c.ok === c.total ? '✓' : '⚠︎'} ${c.ok} of ${c.total} checked in Drive</div>
    ${B.drive ? `<div class="hint" style="margin:2px 0 0"><a href="${esc(B.drive.url)}" target="_blank">📁 ${esc(B.drive.name)}</a></div>` : ''}
    ${c.big.length ? `<div class="hint" style="margin:4px 0 0">Too big to send from the app (over 35 MB), add by hand to the folder: ${c.big.map(name).join(', ')}</div>` : ''}
    ${c.missing.length ? `<div class="hint" style="margin:4px 0 0;color:var(--red)">Not in Drive yet: ${c.missing.length}. Tap Upload the rest.</div>` : ''}</div>`;
}

// ================= Universal inbox =================
// One list for what arrives: work Gmail (with Outlook mail forwarded into it, Teams and Drive
// notifications) and whatever you send from the iPhone "Send to TBZ" shortcut. Feed v9 reads it;
// nothing is changed in Gmail. Each item is turned into a task, request, event, … with one tap,
// kept for later, or marked done. Unclear ones become a quick "review" task.
db.mail ||= [];
const MSRC = { Gmail: ['✉️', 'Gmail'], Microsoft: ['📨', 'Outlook'], Teams: ['💬', 'Teams'], Drive: ['📄', 'Drive'], Calendar: ['📅', 'Calendar'], Shared: ['📲', 'Shared'] };
// To sort: new ones, and reminders whose day has come.
const mailNew = () => db.mail.filter((m) => m.st === 'new' || (m.st === 'later' && m.remind && m.remind <= today()));
const mailWho = (m) => (m.from || '').replace(/<[^>]*>/, '').replace(/"/g, '').trim() || '—';
const mailWhen = (m) => (localDay(m.at) === localDay(Date.now()) ? hm(m.at) : new Date(m.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
let mailBusy = null;
async function pullInbox(force = false) {
  if (!feedBase() || mailBusy) return mailBusy;
  if (!force && Date.now() - (db.prefs.mailAt || 0) < 10 * 60000) return;
  mailBusy = (async () => {
    try {
      const j = await feedPost({ action: 'inbox', since: db.prefs.mailSince || Date.now() - 3 * 864e5 }, 90000);
      const have = new Set(db.mail.map((m) => m.id)); let n = 0;
      for (const it of j.items || []) {
        if (!have.has(it.id)) { db.mail.push({ ...it, st: 'new', got: Date.now() }); n++; continue; }
        const old = db.mail.find((m) => m.id === it.id); if (it.text && !old.text) Object.assign(old, { text: it.text, link: it.link || old.link }); // fills in whole messages after the v12 update
      }
      db.mail.sort((a, b) => b.at - a.at);
      if (db.mail.length > 800) db.mail = db.mail.filter((m, i) => i < 800 || m.st === 'new' || m.st === 'later');
      db.prefs.mailSince = (j.now || Date.now()) - 2 * 60000; db.prefs.mailAt = Date.now(); db.prefs.mailSeen = (j.items || []).length; delete db.prefs.mailErr; save();
      return n;
    } catch (e) { db.prefs.mailErr = /Unknown action/.test(e.message) ? 'Update your Google script to v9 (setup doc) to fill the inbox.' : whyFailed(e); db.prefs.mailAt = Date.now(); save(); return 0; }
    finally { mailBusy = null; }
  })();
  return mailBusy;
}
// What it probably is. "review" when the subject alone does not say.
function mailKind(m) {
  const s = `${m.subject || ''} ${m.snip || ''}`;
  if (m.src === 'Calendar' || m.invite) return 'event';
  if (/no-?reply|newsletter|notifications?@|mailer-daemon|digest/i.test(m.from || '') && !['Teams', 'Drive', 'Shared'].includes(m.src)) return 'fyi';
  if (/\b(thank(s| you)|well done|congratulations)\b/i.test(m.subject || '') && !/\?/.test(s)) return 'fyi';
  const k = capKinds(s)[0];
  const vague = (m.subject || '').replace(/^(re|fw|fwd)\s*:\s*/gi, '').trim();
  if (m.src !== 'Shared' && (vague.length < 14 || /^(hi|hello|dear|update|info(rmation)?|request|query|question|meeting|follow[- ]?up|reminder|urgent|important|fyi|attached|documents?|photos?|files?)\b\W*$/i.test(vague)) && !capDate(s)) return 'review';
  return k === 'note' ? (m.src === 'Shared' ? 'note' : 'review') : k;
}
const MKIND = { ...Object.fromEntries(Object.entries(CAP).map(([k, v]) => [k, [v[0], v[1]]])), review: ['🔎', 'Review'], fyi: ['👁', 'FYI'] };
function mailFile(m, kind) {
  const subj = (m.subject || '').replace(/^(re|fw|fwd)\s*:\s*/gi, '').trim() || '(no subject)';
  const body = `${subj}\n${m.text || m.snip || ''}\n— ${MSRC[m.src]?.[1] || m.src} from ${m.from || ''}${m.link ? '\n' + m.link : ''}`;
  if (kind === 'fyi') { m.st = 'done'; save(); return null; }
  const l = kind === 'review'
    ? capSave(body, 'task', { title: `Review: ${subj}`.slice(0, 90), due: today() })
    : capSave(body, kind, { title: subj.slice(0, 90), due: capDate(`${subj} ${m.snip || ''}`) });
  if (l) { m.st = 'filed'; m.ref = l.id; m.kind = kind === 'review' ? 'task' : kind; m.href = l.href; save(); }
  return l;
}

function mailView() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || ''); const tab = qs.get('t') || 'new', src = qs.get('s') || '';
  const inTab = (m, t) => (t === 'new' ? mailNew().includes(m) : t === 'later' ? m.st === 'later' && !mailNew().includes(m) : ['done', 'filed'].includes(m.st));
  const xs = db.mail.filter((m) => inTab(m, tab) && (!src || m.src === src));
  const cnt = (t) => db.mail.filter((m) => inTab(m, t)).length;
  const fyi = tab === 'new' ? xs.filter((m) => mailKind(m) === 'fyi') : [];
  const url = (o) => '#/in?' + new URLSearchParams({ t: tab, ...(src ? { s: src } : {}), ...o }).toString();
  const v = show('Inbox', '#/flow', `
    <div class="hint">Tap a message to read all of it and say what it needs. Most need a reply or nothing; few are new work.</div>
    ${db.prefs.mailErr ? `<div class="verify"><div class="hint" style="margin:0">${esc(db.prefs.mailErr)}</div></div>` : ''}
    <div class="seg">${[['new', 'To sort'], ['later', 'Later'], ['done', 'Done']].map(([k, n]) => `<a class="${tab === k ? 'on' : ''}" href="${url({ t: k })}" style="text-align:center;text-decoration:none;color:inherit;padding:8px 0;flex:1">${n} ${cnt(k)}</a>`).join('')}</div>
    <div class="chips" style="margin-top:8px"><a href="${url({ s: '' })}" class="${src ? '' : 'on'}">All</a>${Object.entries(MSRC).filter(([k]) => db.mail.some((m) => m.src === k)).map(([k, [ic, n]]) => `<a href="${url({ s: k })}" class="${src === k ? 'on' : ''}">${ic} ${n}</a>`).join('')}</div>
    <div class="row" style="margin-top:8px"><button class="btn" id="pull">↻ Check now</button>${fyi.length > 1 ? `<button class="btn" id="fyiAll">👁 ${fyi.length} FYI → done</button>` : ''}</div>
    <div class="hint" id="pullT">${db.prefs.mailAt ? 'Checked ' + agoText(db.prefs.mailAt) + ` · <a href="javascript:void 0" id="again">look again (last 3 days)</a>` : feedBase() ? 'Not checked yet' : 'Link the people feed first (Settings → People lists).'}</div>
    <div id="mlist">${xs.slice(0, 60).map(mailCard).join('') || `<div class="hint" style="padding:12px 4px">${tab === 'new' ? 'Nothing to sort. ✓' : 'Nothing here.'}</div>`}</div>
    ${xs.length > 60 ? `<div class="hint">Showing 60 of ${xs.length}.</div>` : ''}
    <details class="more"><summary>Set up “Send to TBZ” on the iPhone (once)</summary><div class="in hint" style="margin:0">${shareSetupHtml()}</div></details>`);
  $$('[data-cp]', v).forEach((b) => (b.onclick = () => { copyText(b.dataset.cp); toast('Copied. Paste it into the shortcut.'); }));
  $('#pull', v).onclick = async () => { $('#pullT', v).textContent = 'Checking…'; const n = await pullInbox(true); toast(db.prefs.mailErr ? db.prefs.mailErr : n ? `${n} new` : db.prefs.mailSeen ? `Nothing new (${db.prefs.mailSeen} already here)` : 'Nothing new: Gmail has no new email since the last check', 4500); route(); };
  if ($('#again', v)) $('#again', v).onclick = async () => { delete db.prefs.mailSince; save(); $('#pullT', v).textContent = 'Looking back 3 days…'; const n = await pullInbox(true); toast(db.prefs.mailErr ? db.prefs.mailErr : `Found ${db.prefs.mailSeen || 0} in Gmail from the last 3 days · ${n} new here`, 5000); route(); };
  $('#fyiAll', v)?.addEventListener('click', () => { fyi.forEach((m) => (m.st = 'done')); save(); toast(`${fyi.length} marked done`); route(); });
  pullInbox().then((n) => { if (n && location.hash.startsWith('#/in')) route(); });
}
function mailCard(m) {
  const sorted = m.st === 'filed' ? `${MKIND[m.kind]?.[0] || '✓'} ${esc(MAIL_DONE[m.kind] || 'Saved as ' + (MKIND[m.kind]?.[1] || m.kind || '').toLowerCase())}` : m.st === 'done' ? 'Done' : m.st === 'later' ? `⏰ ${m.remind ? 'Back on ' + esc(fmtDay(m.remind)) : 'Later'}` : '';
  return `<a class="card" href="#/in/${esc(m.id)}" data-m="${esc(m.id)}" style="display:block;padding:12px 14px;text-decoration:none;color:inherit">
    <div class="hint" style="margin:0">${MSRC[m.src]?.[0] || '•'} ${esc(MSRC[m.src]?.[1] || m.src)} · ${esc(mailWho(m))} · ${esc(mailWhen(m))}</div>
    <div class="label" style="margin:4px 0 2px">${esc(m.subject || '(no subject)')}</div>
    ${m.snip ? `<div class="hint" style="margin:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(m.snip)}</div>` : ''}
    <div class="hint" style="margin:6px 0 0;color:var(--tint)">${sorted ? sorted + ' · ' : ''}Read and decide ›</div></a>`;
}
const MAIL_DONE = { reply: 'Reply drafted', clarify: 'Question drafted', update: 'Added to a project', plan: 'Plan made' };
// One message: read all of it, then say what it needs. An email is a trigger: most need a reply or nothing.
const MAIL_ACT = [
  ['reply', '✉️', 'It needs a reply', 'The reply is drafted now, from your note and the matching playbook. Check it, copy, send. No task is made.'],
  ['update', '📁', 'It’s about something I’m already working on', 'Adds it to that project or request as an update. Nothing new is made.'],
  ['plan', '🧭', 'It needs several steps (a plan)', 'e.g. a data call: check it applies, Claude compiles from Drive, ask leadership, submit. Made now as key work with its steps, each with an owner (me, Claude or others). Write the steps in your note, one per line, or let it suggest them.'],
  ['request', '🆕', 'It starts a PR request', 'A post, event coverage, design or print job with a budget or approvals. It becomes a request with its own checklist.'],
  ['clarify', '❓', 'It’s unclear', 'A short question back to the sender is drafted now, so they tell you what they actually need.'],
  ['later', '⏰', 'Remind me on a day', 'Hides it until the day you pick, then it comes back to To sort.'],
  ['task', '✋', 'Only I can do it, and it’s more than a reply', 'Use rarely: real work for you, e.g. prepare a document or go somewhere. It becomes a task.'],
  ['fyi', '👁', 'Just for information', 'Nothing to do. It moves to Done.'],
];
function mailOneView(id) {
  const m = db.mail.find((x) => x.id === id);
  if (!m) return show('Message', '#/in', '<div class="hint">Not found.</div>');
  const subj = (m.subject || '').replace(/^(re|fw|fwd)\s*:\s*/gi, '').trim() || '(no subject)';
  const full = m.text || m.snip || '';
  const proj = [...dkTasks().filter((t) => dkOpen(t) && !dkFlowT(t)).map((t) => ['t:' + t.id, dkShort(t.what)]), ...db.requests.filter((r) => !r.closed).map((r) => ['r:' + r.id, 'Request: ' + (r.title || 'Untitled')])];
  const v = show('Message', '#/in', `
    <div class="card">
      <div class="hint" style="margin:0">${MSRC[m.src]?.[0] || '•'} ${esc(MSRC[m.src]?.[1] || m.src)} · ${esc(mailWhen(m))}</div>
      <div class="hint" style="margin:4px 0 0"><b>From</b> ${esc(mailWho(m))}</div>
      <div class="label" style="font-size:17px;margin:6px 0">${esc(m.subject || '(no subject)')}</div>
      <div style="white-space:pre-wrap;font-size:15px;line-height:1.45;max-height:60vh;overflow:auto">${esc(full) || '<span class="hint">No text.</span>'}</div>
      ${!m.text ? '<div class="hint" style="margin:8px 0 0">Only the start of the message is here. Open it in Gmail to read the rest. (After the feed update to v12, whole messages come through.)</div>' : ''}
      ${m.link ? `<div class="row" style="margin:10px 0 0">${gmailBtn(m.link, m.subject)}${IS_IOS && m.src === 'Microsoft' ? '<a class="btn ghost" href="ms-outlook://emails">Open Outlook</a>' : ''}</div>` : ''}
    </div>
    ${m.st === 'filed' || m.st === 'done' ? `<div class="verify ok"><div class="hint" style="margin:0">${m.st === 'done' ? 'Done.' : esc(MAIL_DONE[m.kind] || 'Saved')}${m.href ? ` <a href="${esc(m.href)}">Open ›</a>` : ''} <a href="#" id="undo">Undo</a></div></div>` : ''}
    <h3>What does it need?</h3>
    <div class="card" style="margin-bottom:8px"><textarea id="mNote" rows="2" placeholder="Optional: tell Claude what to say or what you decided (speak or type)">${esc(m.note || '')}</textarea>${micHtml('mNote')}</div>
    <div class="list">${MAIL_ACT.map(([k, ic, t, d]) => `<button class="item" data-a="${k}" style="width:100%;border:0;text-align:left;align-items:flex-start"><span style="font-size:22px">${ic}</span><div class="main"><div class="t">${t}</div><div class="s">${d}</div></div></button>`).join('')}</div>
    <div class="card" id="pickProj" hidden><div class="label">Which one?</div><select id="proj"><option value="">Choose…</option>${proj.map(([k, n]) => `<option value="${esc(k)}">${esc(String(n).slice(0, 90))}</option>`).join('')}</select><button class="btn primary" id="projGo" style="width:100%;margin-top:8px">Add as an update</button></div>
    <div class="card" id="pickPlan" hidden><div class="label">Deadline (optional)</div><input type="date" id="planDue"><button class="btn primary" id="planGo" style="width:100%;margin-top:8px">Make the plan</button><div class="hint" style="margin:6px 0 0">You can change, add or hand over steps on the next screen.</div></div>
    <div class="card" id="pickDay" hidden><div class="label">Bring it back on</div><input type="date" id="day" value="${esc(m.remind || '')}"><button class="btn primary" id="dayGo" style="width:100%;margin-top:8px">Remind me</button></div>
    <details class="more"><summary>Other: a post idea, event, opportunity, occasion or talent</summary><div class="in">
      <div class="list">${[['post', 'A content idea: becomes a post in the content planner'], ['event', 'An event or date: goes in the calendar'], ['engage', 'An opportunity with an outside organisation'], ['occasion', 'An occasion to mark (a day, a win, a farewell)'], ['talent', 'A student or staff talent to feature']].map(([k, d]) => `<button class="item" data-a="${k}" style="width:100%;border:0;text-align:left"><span style="font-size:20px">${MKIND[k]?.[0] || ''}</span><div class="main"><div class="t">${esc(MKIND[k]?.[1] || k)}</div><div class="s">${d}</div></div></button>`).join('')}</div></div></details>
    <div class="hint">${db.prefs.aiKey && aiApp() === 'chatgpt' ? 'Replies are written by ChatGPT as soon as you choose (the email text is sent to OpenAI with your key).' : 'Replies are drafted at once from your note and the playbook. For fully written replies straight away, add an OpenAI key in Settings → ChatGPT.'}</div>`);
  wireMic(v); wireGmail(v);
  const note = () => $('#mNote', v).value.trim();
  const toClaude = (kind, extra = {}) => dkSet('Drafts', 'd_' + m.id, { kind, channel: 'Outlook (reply)', to: m.from || '', subject: 'RE: ' + subj, threadLink: m.link || '', status: 'todo', decision: note() || (kind === 'clarify' ? 'Ask what they need' : 'Draft a reply'), body: full.slice(0, 1500), ...extra });
  const next = () => go(mailNew().length ? '#/in' : '#/flow');
  const finish = (kind, msg) => { m.st = 'filed'; m.kind = kind; m.note = note(); save(); toast(msg); next(); };
  $$('[data-a]', v).forEach((b) => (b.onclick = () => {
    const k = b.dataset.a;
    if (k === 'reply' || k === 'clarify') { b.disabled = true; dkDraftNow(k, m, note()).then((did) => { m.st = 'filed'; m.kind = k; m.note = note(); m.href = '#/draft/' + did; save(); go('#/draft/' + did); }); return; }
    if (k === 'update') { $('#pickProj', v).hidden = false; $('#pickProj', v).scrollIntoView({ behavior: 'smooth' }); return; }
    if (k === 'plan') { $('#pickPlan', v).hidden = false; $('#pickPlan', v).scrollIntoView({ behavior: 'smooth' }); return; }
    if (k === 'later') { $('#pickDay', v).hidden = false; $('#pickDay', v).scrollIntoView({ behavior: 'smooth' }); return; }
    if (k === 'fyi') { m.st = 'done'; m.note = note(); save(); toast('Done'); return next(); }
    const l = mailFile(m, k); toast(l ? `Saved as ${MKIND[k][1].toLowerCase()}` : 'Done'); if (l?.href) go(l.href); else next();
  }));
  $('#projGo', v).onclick = () => {
    const val = $('#proj', v).value; if (!val) return toast('Choose one');
    const t = val.slice(0, 1), pid = val.slice(2);
    if (t === 'r') { const r = reqById(pid); if (r) { reqLog(r, `Update from ${mailWho(m)}: ${subj}${note() ? ' · ' + note() : ''}${m.link ? ' · ' + m.link : ''}`); m.href = '#/req/' + pid; } }
    else { const row = { id: 'd_' + m.id, taskId: pid, kind: 'update', subject: subj, to: m.from || '', threadLink: m.link || '', body: full.slice(0, 1500), status: 'logged', decision: note() || '', updated: new Date().toISOString().slice(0, 16).replace('T', ' ') }; db.reg.board.drafts.push({ ...row, local: true }); dkSet('Drafts', row.id, row); m.href = '#/rt/' + pid; }
    finish('update', 'Added as an update');
  };
  $('#planGo', v).onclick = async (e) => { e.target.disabled = true; const tid = await dkPlanNow(m, note(), $('#planDue', v).value); m.st = 'filed'; m.kind = 'plan'; m.note = note(); m.href = '#/rt/' + tid; save(); go('#/rt/' + tid); };
  $('#dayGo', v).onclick = () => { const d = $('#day', v).value; if (!d) return toast('Pick a day'); m.st = 'later'; m.remind = d; m.note = note(); save(); toast('Back on ' + fmtDay(d)); go('#/in'); };
  $('#undo', v)?.addEventListener('click', (e) => { e.preventDefault(); m.st = 'new'; delete m.remind; save(); route(); });
}
const agoText = (t) => { const s = (Date.now() - t) / 1000; return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 86400 * 1.5 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago'; };
function shareSetupHtml() {
  const u = feedBase(); if (!u) return 'Link the people feed first (Settings → People lists).';
  const key = u.searchParams.get('key') || ''; const base = new URL(u.href); base.search = '';
  return `Lets you send anything to this inbox from any app: a WhatsApp message, a Teams message, a call transcript, a link.<br>
    <b>1.</b> Shortcuts app → + → name it <b>Send to TBZ</b>. Tap ⓘ → turn on <b>Show in Share Sheet</b>; accept <b>Text</b>, <b>URLs</b> and <b>Rich Text</b>.<br>
    <b>2.</b> Add <b>If</b>: Shortcut Input <b>has any value</b> → inside add <b>Get Text from Input</b>. Under <b>Otherwise</b> add <b>Get Clipboard</b>. (So it also works on something you copied.)<br>
    <b>3.</b> After End If add <b>Get Contents of URL</b>. URL: <button class="btn ghost" data-cp="${esc(base.href)}" style="padding:2px 8px">copy the address</button>. Method: <b>POST</b>. Request Body: <b>JSON</b>, with three text fields:
      <b>key</b> = <button class="btn ghost" data-cp="${esc(key)}" style="padding:2px 8px">copy the key</button>, <b>action</b> = <code>share</code>, <b>text</b> = the If Result.<br>
    <b>4.</b> Add <b>Show Notification</b>: “Sent to the TBZ inbox”. Done.<br>
    <b>Use:</b> in WhatsApp press a message → Share (or Copy) → Send to TBZ. Voice note: press it → Transcribe, copy the text, run Send to TBZ. Calls: after an iPhone call recording, open its transcript in Notes → Share → Send to TBZ. Tip: Settings → Accessibility → Touch → Back Tap → Double Tap → Send to TBZ, to send whatever you just copied.<br>
    The address and key let anyone who has both add to your inbox. Keep them in the shortcut only.`;
}

// ================= boot =================
(async function boot() {
  [assets.disc, assets.discWhiteText, assets.white, assets.color] = await Promise.all([
    loadImg('assets/logo-disc.png'), loadImg('assets/logo-disc-whitetext.png'), loadImg('assets/logo-white.png'), loadImg('assets/logo-color.png'),
  ]);
  await Promise.all([loadFonts(), ensureElements()]);
  if (!db.events.length) {
    const old = load('tbz.pack.v1');
    try {
      const pack = old?.event ? old : await (await fetch('sample-pack.json')).json();
      const ev = eventFromPack(pack);
      if (!old) ev.titleEN = 'Sample: ' + ev.titleEN;
      db.events.push(ev); save();
    } catch { /* offline first run */ }
  }
  route();
  refreshAll({ auto: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { syncAll(); pullInbox().then((n) => { if (n && /^(#\/(in|today)?)?(\?.*)?$/.test(location.hash)) route(); }).catch(() => {}); } });
  window.addEventListener('online', () => refreshAll({ auto: true, lists: db.lists.some((l) => l.sourceUrl && l.error) }));
  window.addEventListener('offline', () => rfDot());
  document.fonts.addEventListener?.('loadingdone', () => { thumbCache.clear(); cur?.draw(); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    // Look for a new version each time the app comes back to the screen; switch to it as soon as it is installed.
    const had = !!navigator.serviceWorker.controller; let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had || reloading) return; reloading = true; location.reload(); });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      const up = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') up(); });
      setInterval(up, 30 * 60e3);
    }).catch(() => {});
  }
})();

// For automated checks.
window.__tbz = { get db() { return db; }, get cur() { return cur; }, parseAnswer, applyPlan, planPrompt, storyPrompt, syncAll, syncList, sheetScript, listCSV, parseDelimited, parseSource };
