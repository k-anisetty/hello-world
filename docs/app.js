// TBZ PR Portal — phase 1: structure (events, plans, stories, looks, navigation).
import { renderFrame, LOOKS, FORMATS, TEMPLATES } from './render.js';

// ================= storage =================
const LS = 'tbz.portal.v1';
const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
let db = load(LS) || { events: [], looks: [], prefs: {} };
db.looks ||= []; db.events ||= [];
db.prefs = Object.assign({ handle: '@tariqbinziad_qf', showHandle: false }, db.prefs);
const save = () => localStorage.setItem(LS, JSON.stringify(db));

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
    subEN: '', subAR: '', date: '', description: '', lookId: 'tbz-classic',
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
    const r = indexedDB.open('tbz-story', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('fonts');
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
  return s;
}
// People whose name and title must be checked before this story can be made.
function peopleToCheck(ev, st) {
  const ids = new Set(st.people || []);
  const sp = shownSpeaker(ev, st); if (sp) ids.add(sp.id);
  return [...ids].map((id) => spById(ev, id)).filter(Boolean);
}
function blockReason(ev, st) {
  if (st.kind === 'speaker' && !spById(ev, st.speakerId)) return 'Choose the speaker first';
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
function openAI(prompt, which = 'chatgpt') {
  copyText(prompt);
  const base = which === 'claude' ? 'https://claude.ai/new' : 'https://chatgpt.com/';
  const url = prompt.length < 3500 ? `${base}?q=${encodeURIComponent(prompt)}` : base;
  window.open(url, '_blank');
  toast('Prompt copied. If the chat box is empty, paste it there.', 4000);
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
  const v = $('#view'); v.innerHTML = html;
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
  [/^#\/social$/, socialView],
  [/^#\/events$/, eventsView],
  [/^#\/event\/(\w+)$/, eventView],
  [/^#\/event\/(\w+)\/plan$/, planView],
  [/^#\/event\/(\w+)\/speakers(?:\/(\w+))?$/, speakersView],
  [/^#\/event\/(\w+)\/details$/, detailsView],
  [/^#\/event\/(\w+)\/story\/(\w+)$/, storyView],
  [/^#\/looks$/, looksView],
  [/^#\/look\/([\w-]+)$/, lookView],
  [/^#\/sizes$/, sizesView],
  [/^#\/settings$/, settingsView],
];
function route() {
  if (leave) { leave(); leave = null; }
  const h = location.hash || '#/';
  for (const [re, fn] of ROUTES) { const m = h.match(re); if (m) return fn(...m.slice(1)); }
  location.replace('#/');
}
window.addEventListener('hashchange', route);

// ================= screens =================
function homeView() {
  show('TBZ PR Portal', null, `
    <div class="hero"><img src="icons/icon-192.png" alt="" style="border-radius:12px"><div><h1>PR Portal</h1><div class="hint">Tariq Bin Ziad School</div></div></div>
    <div class="tiles">
      <a class="tile" href="#/social"><span class="ic">📱</span><b>Social content</b><span>Events, stories, posts, reels</span></a>
      <div class="tile off"><span class="ic">📰</span><b>Newsletters</b><span>Coming later</span></div>
      <div class="tile off"><span class="ic">📊</span><b>Reports</b><span>Coming later</span></div>
      <a class="tile" href="#/settings"><span class="ic">⚙︎</span><b>Settings</b><span>Font, handle, data</span></a>
    </div>`);
}

function socialView() {
  const latest = [...db.events].sort((a, b) => (b.opened || b.created) - (a.opened || a.created))[0];
  show('Social content', '#/', `
    ${latest ? `<a class="item" href="#/event/${latest.id}"><div class="main"><div class="s">Continue</div><div class="t">${esc(latest.titleEN || latest.titleAR || 'Untitled event')}</div></div><span class="chev">›</span></a>` : ''}
    <div class="tiles">
      <a class="tile" href="#/events"><span class="ic">🗓</span><b>Events</b><span>${db.events.length} event${db.events.length === 1 ? '' : 's'}</span></a>
      <a class="tile" href="#/looks"><span class="ic">🎨</span><b>Looks</b><span>Colour sets for events</span></a>
      <a class="tile" href="#/sizes"><span class="ic">📐</span><b>Platform sizes</b><span>Story, post, reel</span></a>
    </div>`);
}

function eventsView() {
  const today = new Date().toISOString().slice(0, 10);
  const up = db.events.filter((e) => !e.date || e.date >= today).sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const past = db.events.filter((e) => e.date && e.date < today).sort((a, b) => b.date.localeCompare(a.date));
  const item = (e) => {
    const done = e.stories.filter((s) => s.status === 'done').length, look = lookById(e.lookId);
    return `<a class="item" href="#/event/${e.id}"><div class="swatch" style="background:${look.bg};border-color:${look.accent}"></div>
      <div class="main"><div class="t">${esc(e.titleEN || e.titleAR || 'Untitled event')}</div><div class="s">${esc(e.date || 'No date')} · ${done}/${e.stories.length} done</div></div><span class="chev">›</span></a>`;
  };
  const v = show('Events', '#/social', `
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
  const kind = st.kind === 'speaker' ? '<span class="badge speaker">Speaker</span>' : '<span class="badge">Coverage</span>';
  const fmt = FORMATS[st.format]?.label || 'Story';
  return `<a class="item ${st.status === 'done' ? 'done' : ''}" href="#/event/${ev.id}/story/${st.id}">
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
    <div class="row"><a class="btn primary" href="#/event/${id}/plan">✨ Plan with ChatGPT</a><button class="btn" id="unplanned">+ Unplanned story</button></div>
    <h3>Stories</h3>
    <div class="list">${sts.map((s) => storyItem(ev, s)).join('') || '<div class="hint">No stories yet. Plan with ChatGPT, or add one.</div>'}</div>
    <button class="btn" id="addPlanned">+ Add planned story</button>
    <h3>Event</h3>
    <div class="list">
      <a class="item" href="#/event/${id}/speakers"><div class="main"><div class="t">Speakers &amp; people</div><div class="s">${ev.speakers.length} listed${unchecked ? ` · ${unchecked} not checked yet` : ''}</div></div><span class="chev">›</span></a>
      <a class="item" href="#/event/${id}/details"><div class="main"><div class="t">Details &amp; look</div><div class="s">Name, date, look, caption, export</div></div><span class="chev">›</span></a>
    </div>`);
  $('#unplanned', v).onclick = () => { const s = newStory({ unplanned: true, time: nowHHMM(), label: 'Unplanned' }); ev.stories.push(s); save(); go(`#/event/${id}/story/${s.id}`); };
  $('#addPlanned', v).onclick = () => { const s = newStory({ label: 'New story' }); ev.stories.push(s); save(); go(`#/event/${id}/story/${s.id}`); };
}

function planView(id) {
  const ev = getEvent(id); if (!ev) return location.replace('#/events');
  const v = show('Plan with ChatGPT', `#/event/${id}`, `
    <h3>1 · Describe the event</h3>
    <div class="hint">What happens, the programme with times, guests and speakers (names and titles), the message you want across. Plain words are fine; the iPhone microphone on the keyboard works too.</div>
    <textarea class="prose" data-k="description" rows="9" placeholder="e.g. National Day, primary campus, 18 Dec 8:30–11:00. Opening with the national anthem, Ardha by Grade 5, speech by the principal, Ms …, exhibition by Grade 3…"></textarea>
    <button class="btn primary big" id="gpt">Copy prompt &amp; open ChatGPT</button>
    <div class="row"><button class="btn" id="claude">Open Claude instead</button><button class="btn" id="copyOnly">Copy prompt only</button></div>
    <h3>2 · Paste the answer back</h3>
    <div class="hint">In ChatGPT, tap Copy under the answer, come back here and paste.</div>
    <textarea id="answer" rows="8" placeholder="Paste ChatGPT's whole answer here"></textarea>
    <label class="check"><input type="checkbox" id="replace" ${ev.stories.some((s) => s.status !== 'done') ? '' : 'checked'}> Replace the stories that are not done yet</label>
    <button class="btn primary big" id="use">Use this plan</button>
    <div class="hint" id="msg"></div>`);
  bind(v, ev);
  $('#gpt', v).onclick = () => openAI(planPrompt(ev), 'chatgpt');
  $('#claude', v).onclick = () => openAI(planPrompt(ev), 'claude');
  $('#copyOnly', v).onclick = async () => toast((await copyText(planPrompt(ev))) ? 'Prompt copied' : 'Could not copy');
  $('#use', v).onclick = () => {
    try {
      const n = applyPlan(ev, parseAnswer($('#answer', v).value), $('#replace', v).checked);
      toast(`${n} stories added`); go(`#/event/${id}`);
    } catch (e) { $('#msg', v).textContent = 'Could not read that: ' + e.message; }
  };
}

function speakersView(id, fromStory) {
  const ev = getEvent(id); if (!ev) return location.replace('#/events');
  const back = fromStory ? `#/event/${id}/story/${fromStory}` : `#/event/${id}`;
  const card = (s) => `<div class="card" data-id="${s.id}">
      <div class="pair"><input type="text" dir="rtl" data-k="nameAR" placeholder="الاسم"><input type="text" data-k="nameEN" placeholder="Name"></div>
      <div class="pair"><input type="text" dir="rtl" data-k="roleAR" placeholder="المنصب"><input type="text" data-k="roleEN" placeholder="Position / title"></div>
      <label class="check"><input type="checkbox" data-k="verified"> Name and position checked in Arabic and English</label>
      <button class="btn ghost" data-del>Remove</button></div>`;
  const v = show('Speakers & people', back, `
    <div class="hint">Everyone whose name may appear or who speaks on camera. Each one must be checked in both languages before a story with them can be made. Changing a name un-checks it.</div>
    <button class="btn primary" id="add">+ Add person</button>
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
}

function detailsView(id) {
  const ev = getEvent(id); if (!ev) return location.replace('#/events');
  const v = show('Details & look', `#/event/${id}`, `
    <div class="field"><div class="label">Event name</div><div class="pair"><input type="text" dir="rtl" data-k="titleAR" placeholder="اسم الفعالية"><input type="text" data-k="titleEN" placeholder="Event name"></div></div>
    <div class="field"><div class="label">Date</div><input type="date" data-k="date"></div>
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
    <a class="btn primary big" href="#/event/${id}">Done</a>
    <button class="btn danger" id="del" style="margin-top:24px;width:100%">Delete event</button>`);
  bind(v, ev);
  const looks = () => {
    $('#looks', v).innerHTML = allLooks().map((l) => `<button class="look ${l.id === ev.lookId ? 'on' : ''}" data-id="${l.id}"><img src="${lookThumb(l)}" alt="" style="width:100%;border-radius:12px;display:block;margin-bottom:4px">${esc(l.name)}</button>`).join('');
    $$('.look', v).forEach((b) => (b.onclick = () => { ev.lookId = b.dataset.id; save(); looks(); }));
  };
  looks();
  $('#export', v).onclick = () => exportEvent(ev);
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
    <h3>Instagram</h3>
    <div class="field"><div class="label">Handle</div><input type="text" data-k="handle"></div>
    <label class="check"><input type="checkbox" data-k="showHandle"> Show the handle on stories</label>
    <h3>Data on this phone</h3>
    <div class="hint">${db.events.length} events · ${db.looks.length} custom looks. Export events from each event's Details.</div>
    <button class="btn danger" id="reset">Clear everything</button>`);
  bind(v, db.prefs);
  $('#fontFiles', v).onchange = async (e) => {
    let n = 0;
    for (const f of e.target.files) {
      try { const buf = await f.arrayBuffer(); const w = weightFromName(f.name); const ff = new FontFace('QF', buf, { weight: String(w) }); await ff.load(); document.fonts.add(ff); await idbPut('w' + w, { weight: w, buf }); n++; } catch { toast('Could not read ' + f.name); }
    }
    if (n) { fontOK = true; thumbCache.clear(); $('#fontStatus', v).textContent = `Loaded ${n} font file${n > 1 ? 's' : ''}. ✓`; }
  };
  $('#reset', v).onclick = () => { if (confirm('Delete all events, looks and settings on this phone?')) { localStorage.removeItem(LS); location.hash = '#/'; location.reload(); } };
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

function storyView(id, sid) {
  const ev = getEvent(id); const st = ev?.stories.find((s) => s.id === sid);
  if (!st) return location.replace(ev ? `#/event/${id}` : '#/events');
  st.people ||= []; st.view ||= { zoom: 1, x: 0, y: 0 };
  const fileInputs = `
      <div class="row">
        <label class="btn primary">📷 Take photo<input type="file" accept="image/*" capture="environment" hidden></label>
        <label class="btn primary">🎥 Record video<input type="file" accept="video/*" capture="environment" hidden></label>
      </div>
      <label class="btn" style="width:100%">Choose from library<input type="file" accept="image/*,video/*" hidden></label>`;
  const v = show(st.label || 'Story', `#/event/${id}`, `
    ${st.shot ? `<div class="shot"><b>Film:</b> ${esc(st.shot)}</div>` : ''}
    ${st.status === 'done' ? '<div class="hint">✓ Posted. You can still change it and make it again.</div>' : ''}
    <div id="pick">${fileInputs}<div class="hint">No photo? Skip this and the story is made as a coloured card.</div></div>
    <div class="status" id="loading" hidden><span class="spinner"></span><span id="loadingText">Opening the video…</span><div id="vbox"></div><div class="hint" id="vlog" style="white-space:pre-line;text-align:left"></div></div>
    <div class="stage-wrap"><canvas id="stage" width="1080" height="1920"></canvas>
      <div class="stage-tools">
        <button class="btn" id="play" hidden style="flex:0 0 auto;min-height:40px">▶︎ Play</button>
        <button class="btn ghost" id="change" hidden style="flex:0 0 auto;min-height:40px">Replace</button>
      </div>
    </div>
    <div id="fields"></div>
    <div id="people"></div>
    <div class="sticky-actions"><button class="btn primary big" id="make">Make</button><div class="hint center" id="blocked"></div></div>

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
      <h3>Framing</h3>
      <div class="hint" style="margin-left:0">Drag the preview to move the photo or video.</div>
      <label class="check">Zoom <input type="range" id="zoom" min="1" max="3" step="0.01"></label>
      <div class="trim" id="trimWrap" hidden>
        <label>Start <input type="range" id="trimStart" min="0" step="0.1"></label>
        <label>End <input type="range" id="trimEnd" min="0" step="0.1"></label>
        <div class="hint" id="trimInfo" style="margin-left:0"></div>
      </div>
      <label class="check"><input type="checkbox" id="guides"> Show where Instagram's buttons cover the screen</label>
      <h3>People speaking in this clip</h3>
      <div class="hint" style="margin-left:0">Not shown on screen, but their names are checked before posting.</div>
      <div class="chips" id="tags"></div>
      <a class="btn" href="#/event/${ev.id}/speakers/${st.id}" style="width:100%;margin-top:8px">Add or edit people</a>
      <h3>Write the text with ChatGPT</h3>
      <input type="text" id="aiNote" placeholder="What did you film? (optional)">
      <div class="row"><button class="btn" id="aiGo">Copy &amp; open ChatGPT</button><button class="btn" id="aiCopy">Copy only</button></div>
      <textarea id="aiAnswer" rows="4" placeholder="Paste the answer here"></textarea>
      <button class="btn" id="aiUse" style="width:100%;margin-top:8px">Use this text</button>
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
      <h3>Fast option</h3>
      <button class="btn" id="overlay" style="width:100%">Make text overlay only (PNG)</button>
      <div class="hint" style="margin-left:0">A see-through image of the text and design, no video inside. In Instagram, add your video, then paste the overlay on top as a sticker. Instant, but the text doesn't animate.</div>
      <button class="btn danger" id="delStory" style="width:100%;margin-top:16px">Delete this story</button>
    </div></details>`);

  const canvas = $('#stage', v);
  cur = { ev, st, canvas, ctx: canvas.getContext('2d'), playing: false };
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
  const people = () => {
    const showsName = st.kind === 'speaker' || st.template === 'speaker' || st.template === 'quote';
    const opts = ev.speakers.map((s) => `<option value="${s.id}" ${s.id === st.speakerId ? 'selected' : ''}>${esc(s.nameEN || s.nameAR || 'Unnamed')}${s.roleEN ? ' · ' + esc(s.roleEN) : ''}</option>`).join('');
    const check = peopleToCheck(ev, st);
    $('#people', v).innerHTML = `
      ${showsName ? `<div class="field"><div class="label">${st.template === 'quote' && st.kind !== 'speaker' ? 'Quote by' : 'Speaker'}</div>
        <select id="spSel"><option value="">Choose…</option>${opts}</select>
        <a href="#/event/${ev.id}/speakers/${st.id}" style="display:block;margin-top:8px;font-size:15px">Add or edit people</a></div>` : ''}
      ${check.length ? `<div class="verify"><div class="label">Check before posting</div><div class="hint" style="margin:0">Name and position, in both languages.</div>
        ${check.map((p) => `<label><input type="checkbox" data-v="${p.id}" ${p.verified ? 'checked' : ''}><span><span dir="rtl">${esc(p.nameAR || '— الاسم ناقص')} · ${esc(p.roleAR || '— المنصب ناقص')}</span><br>${esc(p.nameEN || '— name missing')} · ${esc(p.roleEN || '— position missing')}</span></label>`).join('')}</div>` : ''}`;
    $('#tags', v).innerHTML = ev.speakers.filter((s) => !(showsName && s.id === st.speakerId))
      .map((s) => `<button data-id="${s.id}" class="${st.people.includes(s.id) ? 'on' : ''}">${esc(s.nameEN || s.nameAR || 'Unnamed')}<small>${esc(s.roleEN || '')}</small></button>`).join('') || '<span class="hint" style="margin:0">Nobody listed yet.</span>';
    $('#spSel', v)?.addEventListener('change', (e) => { st.speakerId = e.target.value || null; st.people = st.people.filter((x) => x !== st.speakerId); save(); people(); draw(); });
    $$('#tags button', v).forEach((b) => (b.onclick = () => { const i = b.dataset.id; st.people = st.people.includes(i) ? st.people.filter((x) => x !== i) : [...st.people, i]; save(); people(); }));
    $$('.verify input', v).forEach((c) => (c.onchange = () => {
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
    $('#make', v).disabled = !!r; $('#blocked', v).textContent = r;
  };
  layouts(); fields(); people();

  // media
  const showSource = () => {
    const md = mediaFor.get(st.id);
    $('#pick', v).hidden = !!md; $('#change', v).hidden = !md;
    $('#play', v).hidden = md?.kind !== 'video';
    $('#zoom', v).value = st.view.zoom || 1;
    $('#trimWrap', v).hidden = md?.kind !== 'video';
    if (md?.kind === 'video') setupTrim(md);
    updateMake();
  };
  const setupTrim = (md) => {
    const d = md.duration, s = $('#trimStart', v), e = $('#trimEnd', v);
    s.max = e.max = d.toFixed(1); s.value = md.trim.start; e.value = md.trim.end;
    const upd = (seek) => {
      let a = +s.value, b = +e.value;
      if (b - a < 1) { if (document.activeElement === s) a = Math.max(0, b - 1); else b = Math.min(d, a + 1); }
      if (b - a > 60) { if (document.activeElement === s) b = a + 60; else a = b - 60; }
      s.value = a; e.value = b; md.trim = { start: a, end: b };
      $('#trimInfo', v).textContent = `${a.toFixed(1)} s → ${b.toFixed(1)} s (${(b - a).toFixed(1)} s)${d > 60 ? ' · max 60 s per story' : ''}`;
      if (seek && !cur.playing) { md.el.currentTime = a; md.el.addEventListener('seeked', draw, { once: true }); }
    };
    s.oninput = e.oninput = () => upd(true); upd(false);
  };
  $$('input[type=file]', v).forEach((inp) => (inp.onchange = async () => {
    const file = inp.files[0]; inp.value = ''; if (!file) return;
    stop();
    const old = mediaFor.get(st.id);
    if (old) { URL.revokeObjectURL(old.url); if (old.kind === 'video') old.el.remove(); mediaFor.delete(st.id); }
    const url = URL.createObjectURL(file);
    $('#pick', v).hidden = true; $('#loading', v).hidden = false; $('#loading .spinner', v).hidden = false; $('#vlog', v).textContent = '';
    $('#loadingText', v).textContent = file.type.startsWith('video/') ? `Opening the video (${(file.size / 1048576).toFixed(0)} MB)…` : 'Opening the photo…';
    try {
      if (file.type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(file.name)) {
        $('#vlog', v).textContent = `${file.type || 'no type'} · ${file.name}`;
        const el = await openVideo(url, $('#vbox', v), (m) => { $('#vlog', v).textContent += '\n' + m; });
        mediaFor.set(st.id, { kind: 'video', el, url, duration: el.duration, trim: { start: 0, end: Math.min(el.duration, 60) } });
      } else {
        const img = await loadImg(url); if (!img) throw new Error('Could not open this photo');
        mediaFor.set(st.id, { kind: 'image', el: img, url });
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
  }));
  $('#change', v).onclick = () => { stop(); $('#pick', v).hidden = false; $('#change', v).hidden = true; $('#pick', v).scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  $('#guides', v).onchange = draw;
  $('#zoom', v).oninput = (e) => { st.view.zoom = +e.target.value; save(); if (!cur.playing) draw(); };

  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { if (!mediaFor.get(st.id)) return; drag = { x: e.clientX, y: e.clientY, vx: st.view.x, vy: st.view.y }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return; const k = 1080 / canvas.getBoundingClientRect().width;
    st.view.x = clamp(drag.vx + (e.clientX - drag.x) * k, -1500, 1500); st.view.y = clamp(drag.vy + (e.clientY - drag.y) * k, -1500, 1500);
    if (!cur.playing) draw();
  });
  const endDrag = () => { if (drag) { drag = null; save(); } };
  canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);

  const loop = () => {
    const md = mediaFor.get(st.id);
    if (!cur?.playing || !md) return;
    if (md.el.currentTime >= md.trim.end) md.el.currentTime = md.trim.start;
    renderFrame(cur.ctx, slideFor(ev, st), md.el, assets, md.el.currentTime - md.trim.start, { safeGuides: $('#guides', v).checked });
    requestAnimationFrame(loop);
  };
  const stop = () => { const md = mediaFor.get(st.id); if (md?.kind === 'video') md.el.pause(); if (cur) cur.playing = false; $('#play', v).textContent = '▶︎ Play'; };
  $('#play', v).onclick = () => {
    const md = mediaFor.get(st.id); if (md?.kind !== 'video') return;
    if (cur.playing) { stop(); draw(); return; }
    md.el.muted = true;
    if (md.el.currentTime < md.trim.start || md.el.currentTime >= md.trim.end) md.el.currentTime = md.trim.start;
    md.el.play().then(() => { cur.playing = true; $('#play', v).textContent = '❚❚ Pause'; loop(); }).catch(() => toast('Tap again to play'));
  };

  $('#aiGo', v).onclick = () => openAI(storyPrompt(ev, st, $('#aiNote', v).value), 'chatgpt');
  $('#aiCopy', v).onclick = async () => toast((await copyText(storyPrompt(ev, st, $('#aiNote', v).value))) ? 'Prompt copied' : 'Could not copy');
  $('#aiUse', v).onclick = () => {
    try {
      const o = parseAnswer($('#aiAnswer', v).value); let n = 0;
      for (const k of TEXT_KEYS) if (o[k]) { st[k] = o[k]; n++; }
      if (o.hashtags) st.hashtags = tags(o.hashtags);
      save(); toast(n ? 'Text added' : 'Nothing to use in that answer'); route();
    } catch (e) { toast('Could not read that: ' + e.message, 4000); }
  };

  $('#make', v).onclick = () => makeStory(ev, st);
  $('#overlay', v).onclick = () => makeOverlay(ev, st);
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
const audioGraphs = new WeakMap(); // createMediaElementSource can run only once per element
let audioCtx = null;
function audioFor(video) {
  if (audioGraphs.has(video)) return audioGraphs.get(video);
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
  try {
    audioCtx ||= new AC();
    const src = audioCtx.createMediaElementSource(video), dest = audioCtx.createMediaStreamDestination();
    src.connect(dest);
    const g = { ac: audioCtx, dest }; audioGraphs.set(video, g); return g;
  } catch { return null; }
}
function openSheet() { $('#sheet').hidden = false; $('#progress').hidden = false; $('#result').hidden = true; $('#closeSheet').hidden = true; setProgress('Preparing…', 0, ''); }
function setProgress(label, f, hint) { $('#progressLabel').textContent = label; $('#progressBar').style.width = Math.round(clamp(f, 0, 1) * 100) + '%'; if (hint != null) $('#progressHint').textContent = hint; }

function makeStory(ev, st) {
  if (exporting || !cur) return;
  const r = blockReason(ev, st); if (r) return toast(r);
  const md = mediaFor.get(st.id);
  openSheet(); exporting = true;
  let started = null;
  if (md?.kind === 'video') {
    // Start playback right inside the tap: iPhone only plays sound that a tap started.
    const v = md.el; v.pause(); cur.playing = false;
    const graph = audioFor(v); graph?.ac.resume();
    v.currentTime = md.trim.start; v.muted = false;
    started = v.play();
  }
  (async () => {
    try {
      const slide = slideFor(ev, st);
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
  const graph = audioGraphs.get(v);
  const vStream = cur.canvas.captureStream(30);
  const tracks = [...vStream.getVideoTracks(), ...(graph ? graph.dest.stream.getAudioTracks() : [])];
  const rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mime, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 128_000 });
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

async function makeOverlay(ev, st) {
  const r = blockReason(ev, st); if (r) return toast(r);
  openSheet(); setProgress('Making the overlay…', 0.5, '');
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
  renderFrame(c.getContext('2d'), slideFor(ev, st), null, assets, null, { transparent: true });
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  showResult(ev, st, new File([blob], fileBase(ev, st) + '-overlay.png', { type: 'image/png' }), true);
  $('#closeSheet').hidden = false;
}

function captionFor(ev, st) {
  return [st.captionAR || ev.captionAR, st.captionEN || ev.captionEN, st.hashtags || ev.hashtags].filter(Boolean).join('\n\n');
}
function showResult(ev, st, file, overlay = false) {
  if (lastResult) URL.revokeObjectURL(lastResult.url);
  const url = URL.createObjectURL(file);
  lastResult = { file, url, ev, st, overlay };
  const kind = FORMATS[st.format]?.label || 'Story';
  $('#shareErr').textContent = '';
  $('#shareBtn').textContent = overlay ? 'Save or share overlay' : 'Send to Instagram';
  $('#copyImage').hidden = !overlay;
  $('#shareHint').innerHTML = overlay
    ? '1. In Instagram, start a story with your video. 2. Come back here, tap <b>Copy overlay</b>. 3. Back in Instagram, tap <b>Add sticker</b> (or press and hold, Paste) and stretch it to fill the screen.'
    : `In the list that opens, tap <b>Instagram</b>, then <b>${kind}</b>. If Instagram isn't listed, tap <b>${file.type.startsWith('video/') ? 'Save Video' : 'Save Image'}</b>, then open Instagram and pick it from your recents.${st.format !== 'story' ? ' Copy the caption first.' : ''}`;
  $('#progress').hidden = true; $('#result').hidden = false;
  $('#resultMedia').innerHTML = file.type.startsWith('video/') ? `<video src="${url}" controls playsinline loop></video>` : `<img src="${url}" alt="Preview">`;
  $('#markDone').textContent = st.status === 'done' ? 'Posted ✓ (back to event)' : 'Mark as posted ✓';
}
$('#shareBtn').addEventListener('click', async () => {
  if (!lastResult) return;
  const data = { files: [lastResult.file] };
  if (navigator.canShare && navigator.canShare(data)) {
    try { await navigator.share(data); $('#shareErr').textContent = ''; }
    catch (e) { if (e.name !== 'AbortError') $('#shareErr').textContent = `Sharing failed (${e.name}: ${e.message}). Press and hold the preview and choose Save, then open Instagram.`; }
  } else $('#shareErr').textContent = 'This browser can’t share files. Press and hold the preview and choose Save, then open Instagram.';
});
$('#copyImage').addEventListener('click', async () => {
  if (!lastResult) return;
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': lastResult.file })]); toast('Overlay copied. Now open Instagram.'); }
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
  $('#sheet').hidden = true; go(`#/event/${lastResult.ev.id}`);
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
  document.fonts.addEventListener?.('loadingdone', () => { thumbCache.clear(); cur?.draw(); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();

// For automated checks.
window.__tbz = { get db() { return db; }, get cur() { return cur; }, parseAnswer, applyPlan, planPrompt, storyPrompt };
