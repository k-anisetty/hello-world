import { W, H, TEMPLATES, renderFrame, drawMedia } from './render.js';

// ---------------- state ----------------
const LS_PACK = 'tbz.pack.v1';
const LS_PREFS = 'tbz.prefs.v1';
const EMPTY_PACK = { version: 1, event: {}, speakers: [], moments: [], caption: { en: '', ar: '', hashtags: [] } };

let pack = load(LS_PACK) || structuredClone(EMPTY_PACK);
const prefs = Object.assign({ lang: 'both', format: 'story', handle: '@tariqbinziad_qf', showHandle: false }, load(LS_PREFS));
let slide = null;          // current story text + framing
let momentId = null;
let media = null;          // { kind: 'image'|'video', el, url, duration }
let trim = { start: 0, end: 0 };
let playing = false;
let exporting = false;
let lastResult = null;     // { file, url }

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
const ctx = stage.getContext('2d');
const assets = {};

function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function save() { localStorage.setItem(LS_PACK, JSON.stringify(pack)); localStorage.setItem(LS_PREFS, JSON.stringify(prefs)); }
function toast(msg, ms = 2200) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms); }
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------- assets & fonts ----------------
function loadImg(src) { return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }

const FONT_FILES = [['QF-Regular.woff2', 400], ['QF-Medium.woff2', 500], ['QF-Medium.woff2', 600], ['QF-Bold.woff2', 700]];

async function loadFonts() {
  let ok = 0;
  for (const [file, weight] of FONT_FILES) {
    try { const f = new FontFace('QF', `url(fonts/${file})`, { weight: String(weight) }); await f.load(); document.fonts.add(f); ok++; } catch { /* not bundled */ }
  }
  if (!ok) ok = await loadStoredFonts();
  updateFontStatus(ok > 0);
  return ok > 0;
}

function updateFontStatus(ok) {
  $('#fontStatus').textContent = ok
    ? 'QF brand font is loaded. ✓'
    : 'QF font not found. Stories will use the phone’s system font until you load the QF files below.';
}

// IndexedDB storage for fonts the user loads from Files.
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('tbz-story', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('fonts');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbAll() {
  const db = await idb();
  return new Promise((res) => {
    const out = []; const tx = db.transaction('fonts'); const cur = tx.objectStore('fonts').openCursor();
    cur.onsuccess = () => { const c = cur.result; if (c) { out.push(c.value); c.continue(); } else res(out); };
    cur.onerror = () => res(out);
  });
}
async function idbPut(key, val) { const db = await idb(); return new Promise((res) => { const tx = db.transaction('fonts', 'readwrite'); tx.objectStore('fonts').put(val, key); tx.oncomplete = res; }); }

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
    for (const { weight, buf } of await idbAll()) {
      const f = new FontFace('QF', buf, { weight: String(weight) }); await f.load(); document.fonts.add(f); ok++;
      if (weight === 500 && !(await idbAll()).some((x) => x.weight === 600)) { const g = new FontFace('QF', buf, { weight: '600' }); await g.load(); document.fonts.add(g); }
    }
  } catch { /* none stored */ }
  return ok;
}

// ---------------- slide building ----------------
function speakerById(id) { return pack.speakers.find((s) => s.id === id) || pack.speakers[0] || {}; }

function buildSlide(template, moment = null, keepView = true) {
  const ev = pack.event || {};
  const sp = speakerById(moment?.speaker ?? slide?.speakerId);
  const s = {
    template, lang: prefs.lang, format: prefs.format, handle: prefs.handle, showHandle: prefs.showHandle,
    speakerId: sp.id || null,
    kickerEN: ev.kickerEN || '', kickerAR: ev.kickerAR || '',
    titleEN: ev.titleEN || '', titleAR: ev.titleAR || '',
    subEN: ev.subEN || '', subAR: ev.subAR || '',
    nameEN: sp.nameEN || '', nameAR: sp.nameAR || '', roleEN: sp.roleEN || '', roleAR: sp.roleAR || '',
    textEN: '', textAR: '',
    view: keepView && slide ? slide.view : { zoom: 1, x: 0, y: 0 },
  };
  if (template === 'caption') { s.kickerEN = ev.titleEN || ''; s.kickerAR = ev.titleAR || ''; }
  if (template === 'card') { s.kickerEN = ''; s.kickerAR = ''; s.textEN = ev.subEN || ''; s.textAR = ev.subAR || ''; }
  if (moment) for (const k of ['kickerEN', 'kickerAR', 'titleEN', 'titleAR', 'subEN', 'subAR', 'textEN', 'textAR', 'nameEN', 'nameAR', 'roleEN', 'roleAR']) if (moment[k] != null && moment[k] !== '') s[k] = moment[k];
  // Keep text the user typed when only switching template.
  if (!moment && slide) for (const k of ['textEN', 'textAR']) if (slide[k]) s[k] = slide[k];
  return s;
}

const FIELDS = {
  cover: [['kicker', 'Small line above title'], ['title', 'Title'], ['sub', 'Date / place']],
  speaker: [['@speaker'], ['name', 'Name'], ['role', 'Role / title']],
  caption: [['kicker', 'Event label'], ['text', 'Narration']],
  quote: [['text', 'Quote'], ['@speaker'], ['name', 'Name'], ['role', 'Role / title']],
  card: [['kicker', 'Small line above title'], ['title', 'Title'], ['text', 'Details']],
  plain: [],
};

function renderTextFields() {
  const box = $('#textFields');
  const spec = FIELDS[slide.template] || [];
  if (!spec.length) { box.innerHTML = '<p class="hint">No text on this template.</p>'; return; }
  let html = '';
  for (const [key, label] of spec) {
    if (key === '@speaker') {
      if (!pack.speakers.length) continue;
      html += `<div class="fl">Speaker</div><select id="spSel">${pack.speakers.map((s) => `<option value="${esc(s.id)}" ${s.id === slide.speakerId ? 'selected' : ''}>${esc(s.nameEN || s.nameAR)}</option>`).join('')}</select>`;
      continue;
    }
    const long = key === 'text';
    const en = long ? `<textarea rows="3" data-k="${key}EN">${esc(slide[key + 'EN'])}</textarea>` : `<input type="text" data-k="${key}EN" value="${esc(slide[key + 'EN'])}">`;
    const ar = long ? `<textarea rows="3" dir="rtl" data-k="${key}AR">${esc(slide[key + 'AR'])}</textarea>` : `<input type="text" dir="rtl" data-k="${key}AR" value="${esc(slide[key + 'AR'])}">`;
    html += `<div class="fl">${label}</div><div class="pair"><div>${en}</div><div>${ar}</div></div>`;
  }
  box.innerHTML = html;
  box.querySelectorAll('[data-k]').forEach((el) => el.addEventListener('input', () => { slide[el.dataset.k] = el.value; draw(); }));
  const sel = $('#spSel');
  if (sel) sel.addEventListener('change', () => {
    const sp = speakerById(sel.value); slide.speakerId = sp.id;
    Object.assign(slide, { nameEN: sp.nameEN || '', nameAR: sp.nameAR || '', roleEN: sp.roleEN || '', roleAR: sp.roleAR || '' });
    renderTextFields(); draw();
  });
}

// ---------------- create tab UI ----------------
function renderTemplates() {
  $('#templates').innerHTML = Object.entries(TEMPLATES).map(([k, v]) => `<button data-t="${k}" class="${slide.template === k ? 'on' : ''}">${v.label}</button>`).join('');
  $('#templateHint').textContent = TEMPLATES[slide.template].hint;
  $('#templates').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    momentId = null; slide = buildSlide(b.dataset.t); renderMoments(); renderTemplates(); renderTextFields(); draw();
  }));
}

function renderMoments() {
  const ms = pack.moments || [];
  $('#momentsWrap').hidden = !ms.length;
  $('#moments').innerHTML = ms.map((m) => `<button data-m="${esc(m.id)}" class="${m.id === momentId ? 'on' : ''}">${esc(m.label || m.id)}<small>${esc(TEMPLATES[m.template]?.label || '')}</small></button>`).join('');
  $('#moments').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    const m = ms.find((x) => x.id === b.dataset.m); momentId = m.id;
    slide = buildSlide(m.template in TEMPLATES ? m.template : 'caption', m);
    renderMoments(); renderTemplates(); renderTextFields(); draw();
  }));
}

function setLang(l) {
  prefs.lang = l; slide.lang = l; save();
  $('#langs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.lang === l));
  draw();
}

// ---------------- drawing ----------------
function draw() {
  if (exporting) return;
  const t = media?.kind === 'video' && playing ? Math.max(0, media.el.currentTime - trim.start) : null;
  renderFrame(ctx, slide, media?.el || null, assets, t, { safeGuides: $('#guides').checked });
}

function loop() {
  if (!playing || exporting) return;
  const v = media.el;
  if (v.currentTime >= trim.end - 0.05 || v.ended) { v.currentTime = trim.start; }
  draw();
  requestAnimationFrame(loop);
}

// Drag to pan, slider to zoom.
let drag = null;
stage.addEventListener('pointerdown', (e) => { if (!media) return; drag = { x: e.clientX, y: e.clientY, vx: slide.view.x, vy: slide.view.y }; stage.setPointerCapture(e.pointerId); });
stage.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const scale = W / stage.clientWidth;
  const el = media.el;
  const mw = el.videoWidth || el.naturalWidth, mh = el.videoHeight || el.naturalHeight;
  const s = Math.max(W / mw, H / mh) * slide.view.zoom;
  const ox = Math.max(1, (mw * s - W) / 2), oy = Math.max(1, (mh * s - H) / 2);
  slide.view.x = clamp(drag.vx + ((e.clientX - drag.x) * scale) / ox, -1, 1);
  slide.view.y = clamp(drag.vy + ((e.clientY - drag.y) * scale) / oy, -1, 1);
  if (!playing) draw();
});
stage.addEventListener('pointerup', () => (drag = null));
stage.addEventListener('pointercancel', () => (drag = null));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

$('#zoom').addEventListener('input', (e) => { slide.view.zoom = +e.target.value; if (!playing) draw(); });
$('#resetView').addEventListener('click', () => { slide.view = { zoom: 1, x: 0, y: 0 }; $('#zoom').value = 1; draw(); });
$('#guides').addEventListener('change', draw);

// ---------------- media ----------------
async function onFile(e) {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  stopPreview();
  if (media?.url) URL.revokeObjectURL(media.url);
  const url = URL.createObjectURL(file);
  if (file.type.startsWith('video/')) {
    const v = document.createElement('video');
    v.playsInline = true; v.muted = true; v.preload = 'auto'; v.src = url;
    v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
    try { await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('Could not open this video')); }); }
    catch (err) { toast(err.message); return; }
    media = { kind: 'video', el: v, url, duration: v.duration, name: file.name };
    trim = { start: 0, end: Math.min(v.duration, 60) };
    setupTrim();
    $('#playBtn').hidden = false; $('#playBtn').textContent = '▶︎ Play';
    sourceChosen(`🎥 Video · ${v.duration.toFixed(0)} s`);
  } else {
    const img = await loadImg(url);
    if (!img) { toast('Could not open this image'); return; }
    media = { kind: 'image', el: img, url, name: file.name };
    $('#trimWrap').hidden = true; $('#playBtn').hidden = true;
    sourceChosen('📷 Photo');
  }
  if (slide.template === 'card') { slide = buildSlide('cover', null); momentId = null; refreshText(); }
  slide.view = { zoom: 1, x: 0, y: 0 }; $('#zoom').value = 1;
  draw();
}
['#inPhoto', '#inVideo', '#inLibrary'].forEach((id) => $(id).addEventListener('change', onFile));

$('#noMedia').addEventListener('click', () => {
  stopPreview();
  if (media?.url) URL.revokeObjectURL(media.url);
  media = null; $('#trimWrap').hidden = true; $('#playBtn').hidden = true;
  slide = buildSlide('card', null); momentId = null; refreshText();
  sourceChosen('🟦 Text card, no photo');
  draw();
});

function sourceChosen(label) {
  $('#sourceLabel').textContent = label;
  $('#sourcePick').hidden = true; $('#sourceChosen').hidden = false; $('#afterSource').hidden = false;
  $('#dragHint').hidden = $('#zoom').hidden = !media;
}
$('#changeSource').addEventListener('click', () => { stopPreview(); $('#sourcePick').hidden = false; $('#sourceChosen').hidden = true; });

function refreshText() { renderMoments(); renderTemplates(); renderTextFields(); }

function setFormatUI(f) {
  prefs.format = f; slide.format = f; save();
  $('#formats').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.f === f));
  $('#exportBtn').textContent = f === 'post' ? 'Make post' : 'Make story';
  draw();
}
$('#formats').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setFormatUI(b.dataset.f)));

function setupTrim() {
  const d = media.duration;
  const s = $('#trimStart'), en = $('#trimEnd');
  s.max = en.max = d.toFixed(1); s.value = 0; en.value = trim.end.toFixed(1);
  $('#trimWrap').hidden = false;
  const upd = () => {
    let a = +s.value, b = +en.value;
    if (b - a < 1) { if (document.activeElement === s) a = Math.max(0, b - 1); else b = Math.min(d, a + 1); }
    if (b - a > 60) { if (document.activeElement === s) b = a + 60; else a = b - 60; }
    s.value = a; en.value = b; trim = { start: a, end: b };
    $('#trimInfo').textContent = `${a.toFixed(1)}s → ${b.toFixed(1)}s (${(b - a).toFixed(1)}s)`;
    if (!playing) { media.el.currentTime = a; media.el.onseeked = () => { draw(); media.el.onseeked = null; }; }
  };
  s.oninput = en.oninput = upd; upd();
}

$('#playBtn').addEventListener('click', () => {
  if (!media || media.kind !== 'video') return;
  if (playing) { stopPreview(); draw(); return; }
  const v = media.el; v.muted = true;
  if (v.currentTime < trim.start || v.currentTime >= trim.end) v.currentTime = trim.start;
  v.play().then(() => { playing = true; $('#playBtn').textContent = '❚❚ Pause'; loop(); }).catch(() => toast('Tap again to play'));
});
function stopPreview() { if (media?.kind === 'video') media.el.pause(); playing = false; $('#playBtn').textContent = '▶︎ Play'; }

// ---------------- export ----------------
function pickMime() {
  const opts = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  return opts.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}

function fileBase() {
  const ev = (pack.event?.titleEN || 'tbz-story').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const d = new Date(); const stamp = `${d.getHours()}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  return `${ev || 'tbz-story'}-${slide.template}-${stamp}`;
}

let audioGraph = null; // createMediaElementSource can only run once per element
function audioFor(video) {
  if (audioGraph && audioGraph.video === video) return audioGraph;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  const ac = audioGraph?.ac || new AC();
  const src = ac.createMediaElementSource(video);
  const dest = ac.createMediaStreamDestination();
  src.connect(dest);
  audioGraph = { ac, src, dest, video };
  return audioGraph;
}

$('#exportBtn').addEventListener('click', async () => {
  if (exporting) return;
  stopPreview();
  openSheet();
  try {
    if (media?.kind === 'video') await exportVideo();
    else await exportImage();
  } catch (err) {
    console.error(err);
    $('#progressLabel').textContent = 'Something went wrong: ' + (err.message || err);
  } finally {
    exporting = false; draw();
  }
});

async function exportImage() {
  setProgress('Rendering…', 0.4);
  renderFrame(ctx, slide, media?.el || null, assets, null, { safeGuides: false });
  const blob = await new Promise((res) => stage.toBlob(res, 'image/jpeg', 0.93));
  draw();
  showResult(new File([blob], fileBase() + '.jpg', { type: 'image/jpeg' }));
}

async function exportVideo() {
  const mime = pickMime();
  if (!mime || !stage.captureStream) throw new Error('This browser cannot record video. Update iOS, or use Safari.');
  exporting = true;
  const v = media.el;
  const graph = audioFor(v);
  if (graph?.ac.state === 'suspended') await graph.ac.resume();
  v.muted = false;

  const vStream = stage.captureStream(30);
  const tracks = [...vStream.getVideoTracks(), ...(graph ? graph.dest.stream.getAudioTracks() : [])];
  const rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mime, videoBitsPerSecond: 10_000_000, audioBitsPerSecond: 160_000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((res) => (rec.onstop = res));

  v.currentTime = trim.start;
  await new Promise((res) => (v.onseeked = res)); v.onseeked = null;
  renderFrame(ctx, slide, v, assets, 0);
  rec.start(500);
  await v.play();
  const total = trim.end - trim.start;
  setProgress('Recording story… keep this screen open', 0);

  await new Promise((res) => {
    const tick = () => {
      const t = v.currentTime - trim.start;
      renderFrame(ctx, slide, v, assets, t);
      setProgress(`Recording story… ${Math.min(t, total).toFixed(0)} / ${total.toFixed(0)} s · keep this screen open`, t / total);
      if (v.currentTime >= trim.end || v.ended) return res();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  v.pause(); v.muted = true;
  rec.stop(); await stopped;
  vStream.getTracks().forEach((t) => t.stop());
  const type = mime.split(';')[0];
  const blob = new Blob(chunks, { type });
  showResult(new File([blob], fileBase() + (type === 'video/mp4' ? '.mp4' : '.webm'), { type }));
}

function openSheet() { $('#sheet').hidden = false; $('#progress').hidden = false; $('#result').hidden = true; setProgress('Preparing…', 0); }
function setProgress(label, f) { $('#progressLabel').textContent = label; $('#progressBar').style.width = Math.round(clamp(f, 0, 1) * 100) + '%'; }

function showResult(file) {
  if (lastResult) URL.revokeObjectURL(lastResult.url);
  $('#shareErr').textContent = '';
  const kind = slide.format === 'post' ? 'Post' : 'Story';
  $('#shareHint').innerHTML = `In the list that opens, tap <b>Instagram</b>, then <b>${kind}</b>. If Instagram isn't listed, tap <b>${file.type.startsWith('video/') ? 'Save Video' : 'Save Image'}</b>, then <b>Open Instagram</b> below and pick it from your recents.`;
  const url = URL.createObjectURL(file);
  lastResult = { file, url };
  $('#progress').hidden = true; $('#result').hidden = false;
  $('#resultMedia').innerHTML = file.type.startsWith('video/')
    ? `<video src="${url}" controls playsinline loop></video>`
    : `<img src="${url}" alt="Story preview">`;
}

$('#shareBtn').addEventListener('click', async () => {
  if (!lastResult) return;
  const data = { files: [lastResult.file] };
  if (navigator.canShare && navigator.canShare(data)) {
    try { await navigator.share(data); $('#shareErr').textContent = ''; }
    catch (e) { if (e.name !== 'AbortError') $('#shareErr').textContent = `Sharing failed (${e.name}: ${e.message}). Press and hold the preview above and choose Save, then Open Instagram.`; }
  } else $('#shareErr').textContent = 'This browser can’t share files. Press and hold the preview above and choose Save, then Open Instagram.';
});

function captionText() {
  const c = pack.caption || {};
  return [c.en, c.ar, (c.hashtags || []).join(' ')].filter(Boolean).join('\n\n');
}
$('#copyCaption').addEventListener('click', async () => {
  const t = captionText(); if (!t) return toast('No caption in the event pack yet');
  try { await navigator.clipboard.writeText(t); toast('Caption copied'); } catch { toast('Could not copy'); }
});
$('#closeSheet').addEventListener('click', () => { if (!exporting) $('#sheet').hidden = true; });

// ---------------- event tab ----------------
const EVENT_FIELDS = [['title', 'Event title'], ['kicker', 'Small line (e.g. "Live from TBZ")'], ['sub', 'Date · place']];

function pairInputs(obj, key, label, long = false) {
  const en = long ? `<textarea rows="2" data-k="${key}EN">${esc(obj[key + 'EN'])}</textarea>` : `<input type="text" data-k="${key}EN" value="${esc(obj[key + 'EN'])}" placeholder="English">`;
  const ar = long ? `<textarea rows="2" dir="rtl" data-k="${key}AR">${esc(obj[key + 'AR'])}</textarea>` : `<input type="text" dir="rtl" data-k="${key}AR" value="${esc(obj[key + 'AR'])}" placeholder="العربية">`;
  return `<div class="fl">${label}</div><div class="pair"><div>${en}</div><div>${ar}</div></div>`;
}
function bindInputs(root, obj, after) {
  root.querySelectorAll('[data-k]').forEach((el) => el.addEventListener('input', () => { obj[el.dataset.k] = el.value; save(); after && after(); }));
}

function renderEventTab() {
  pack.event ||= {};
  const ef = $('#eventForm');
  ef.innerHTML = EVENT_FIELDS.map(([k, l]) => pairInputs(pack.event, k, l)).join('');
  bindInputs(ef, pack.event, () => { updateHeader(); });

  const sp = $('#speakers');
  sp.innerHTML = pack.speakers.map((s, i) => `<div class="card" data-i="${i}"><div class="card-head">Speaker ${i + 1}<button class="x" data-del="${i}">×</button></div>${pairInputs(s, 'name', 'Name')}${pairInputs(s, 'role', 'Role / title')}</div>`).join('');
  sp.querySelectorAll('.card').forEach((c) => bindInputs(c, pack.speakers[+c.dataset.i]));
  sp.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { pack.speakers.splice(+b.dataset.del, 1); save(); renderEventTab(); }));

  const ml = $('#momentList');
  ml.innerHTML = pack.moments.map((m, i) => `<div class="card" data-i="${i}">
    <div class="card-head">Moment ${i + 1}<button class="x" data-del="${i}">×</button></div>
    <div class="fl">Label</div><input type="text" data-k="label" value="${esc(m.label)}">
    <div class="pair"><div><div class="fl">Template</div><select data-sel="template">${Object.entries(TEMPLATES).map(([k, v]) => `<option value="${k}" ${m.template === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></div>
    <div><div class="fl">Speaker</div><select data-sel="speaker"><option value="">—</option>${pack.speakers.map((s) => `<option value="${esc(s.id)}" ${m.speaker === s.id ? 'selected' : ''}>${esc(s.nameEN || s.nameAR)}</option>`).join('')}</select></div></div>
    ${pairInputs(m, 'text', 'Narration / text', true)}</div>`).join('');
  ml.querySelectorAll('.card').forEach((c) => {
    const m = pack.moments[+c.dataset.i];
    bindInputs(c, m, renderMoments);
    c.querySelectorAll('[data-sel]').forEach((s) => s.addEventListener('change', () => { m[s.dataset.sel] = s.value; save(); renderMoments(); }));
  });
  ml.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { pack.moments.splice(+b.dataset.del, 1); save(); renderEventTab(); renderMoments(); }));

  pack.caption ||= { en: '', ar: '', hashtags: [] };
  const cf = $('#captionForm');
  cf.innerHTML = `<div class="fl">English</div><textarea rows="3" data-c="en">${esc(pack.caption.en)}</textarea>
    <div class="fl">العربية</div><textarea rows="3" dir="rtl" data-c="ar">${esc(pack.caption.ar)}</textarea>
    <div class="fl">Hashtags</div><input type="text" data-c="hashtags" value="${esc((pack.caption.hashtags || []).join(' '))}">`;
  cf.querySelectorAll('[data-c]').forEach((el) => el.addEventListener('input', () => {
    pack.caption[el.dataset.c] = el.dataset.c === 'hashtags' ? el.value.split(/\s+/).filter(Boolean) : el.value; save();
  }));
}

$('#addSpeaker').addEventListener('click', () => { pack.speakers.push({ id: 's' + Date.now().toString(36), nameEN: '', nameAR: '', roleEN: '', roleAR: '' }); save(); renderEventTab(); });
$('#addMoment').addEventListener('click', () => { pack.moments.push({ id: 'm' + Date.now().toString(36), label: 'New moment', template: 'caption', textEN: '', textAR: '' }); save(); renderEventTab(); renderMoments(); });

function updateHeader() { $('#eventName').textContent = pack.event?.titleEN || pack.event?.titleAR || 'No event loaded'; }

// ---------------- Claude tab ----------------
function parsePack(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('No event pack found. It should start with { and end with }.');
  const obj = JSON.parse(text.slice(a, b + 1));
  if (!obj.event && !obj.speakers && !obj.moments && !obj.caption) throw new Error('That doesn’t look like an event pack.');
  return obj;
}
function applyPack(obj) {
  // Partial packs are allowed: only the sections present are replaced.
  for (const k of ['event', 'speakers', 'moments', 'caption']) if (obj[k]) pack[k] = obj[k];
  pack.speakers = (pack.speakers || []).map((s, i) => ({ id: s.id || 's' + (i + 1), ...s }));
  pack.moments = (pack.moments || []).map((m, i) => ({ id: m.id || 'm' + (i + 1), template: 'caption', ...m }));
  save(); afterPackChange();
}
function afterPackChange() {
  updateHeader(); renderEventTab();
  const m = pack.moments.find((x) => x.id === momentId);
  slide = buildSlide(m ? m.template : slide.template, m || null);
  renderMoments(); renderTemplates(); renderTextFields(); draw();
}

$('#pasteBtn').addEventListener('click', async () => {
  try { $('#packText').value = await navigator.clipboard.readText(); $('#packMsg').textContent = 'Pasted. Tap Apply.'; }
  catch { $('#packMsg').textContent = 'Couldn’t read the clipboard. Long-press the box and choose Paste.'; }
});
$('#applyPack').addEventListener('click', () => {
  try { applyPack(parsePack($('#packText').value)); $('#packMsg').textContent = '✓ Event pack applied.'; toast('Event pack applied'); }
  catch (e) { $('#packMsg').textContent = '⚠︎ ' + e.message; }
});
$('#copyPackBtn').addEventListener('click', async () => {
  const text = JSON.stringify(pack, null, 2);
  $('#packText').value = text;
  try { await navigator.clipboard.writeText(text); toast('Pack copied. Paste it to Claude with your changes.', 3000); } catch { toast('Select the text and copy it'); }
});
$('#loadSample').addEventListener('click', async () => {
  const obj = await (await fetch('sample-pack.json')).json();
  applyPack(obj); $('#packText').value = JSON.stringify(obj, null, 2); toast('Sample event loaded');
});

// ---------------- settings ----------------
$('#handle').value = prefs.handle;
$('#showHandle').checked = prefs.showHandle;
$('#handle').addEventListener('input', (e) => { prefs.handle = e.target.value.trim(); slide.handle = prefs.handle; save(); draw(); });
$('#showHandle').addEventListener('change', (e) => { prefs.showHandle = e.target.checked; slide.showHandle = prefs.showHandle; save(); draw(); });
$('#fontInput').addEventListener('change', async (e) => {
  let n = 0;
  for (const f of e.target.files) {
    const buf = await f.arrayBuffer(); const weight = weightFromName(f.name);
    try {
      const face = new FontFace('QF', buf, { weight: String(weight) }); await face.load(); document.fonts.add(face);
      if (weight === 500) { const g = new FontFace('QF', buf, { weight: '600' }); await g.load(); document.fonts.add(g); }
      await idbPut('w' + weight, { weight, buf }); n++;
    } catch { toast('Could not read ' + f.name); }
  }
  if (n) { updateFontStatus(true); toast(`Loaded ${n} font file${n > 1 ? 's' : ''}`); draw(); }
});
$('#resetAll').addEventListener('click', () => {
  if (!confirm('Clear the event pack and settings on this phone?')) return;
  localStorage.removeItem(LS_PACK); localStorage.removeItem(LS_PREFS); location.reload();
});

// ---------------- tabs ----------------
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + t.dataset.tab));
  window.scrollTo(0, 0);
}));
$('#langs').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setLang(b.dataset.lang)));

// ---------------- boot ----------------
(async function boot() {
  [assets.disc, assets.discWhiteText, assets.white, assets.color] = await Promise.all([
    loadImg('assets/logo-disc.png'), loadImg('assets/logo-disc-whitetext.png'), loadImg('assets/logo-white.png'), loadImg('assets/logo-color.png'),
  ]);
  await loadFonts();
  if (!pack.event?.titleEN && !pack.moments?.length) {
    try { applyPackSilently(await (await fetch('sample-pack.json')).json()); } catch { /* offline first run */ }
  }
  slide = buildSlide(pack.moments?.[0]?.template || 'cover', pack.moments?.[0] || null);
  momentId = pack.moments?.[0]?.id || null;
  setLang(prefs.lang);
  setFormatUI(prefs.format);
  updateHeader(); renderEventTab(); renderMoments(); renderTemplates(); renderTextFields(); draw();
  document.fonts.addEventListener?.('loadingdone', draw);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();

function applyPackSilently(obj) {
  for (const k of ['event', 'speakers', 'moments', 'caption']) if (obj[k]) pack[k] = obj[k];
  save();
}

// For automated checks.
window.__tbz = { get slide() { return slide; }, get pack() { return pack; }, draw, drawMedia };
