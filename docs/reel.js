// Reel maker: finds the best moments in videos, draws every frame of a reel, makes the cover,
// and encodes the reel frame by frame in full quality (1080×1920, H.264, AAC when the phone can).
// Pure functions plus a small source cache; the screens live in app.js.
import { Muxer, ArrayBufferTarget } from './vendor/mp4-muxer.mjs';
import { pickVideoConfig, seek, AUDIO, visible } from './hq.js';

export const RW = 1080, RH = 1920;
// Areas Instagram covers on a Reel (side buttons, caption and names, top bar). Estimates from the Reel screen.
export const REEL_SAFE = { top: 250, right: 170, bottom: 640, left: 60 };
// The profile grid shows the middle 3:4 of the cover.
export const GRID = { top: 240, bottom: 1680 };
const NAVY = '#002554';
const QF = '"QF", "Geeza Pro", "SF Arabic", system-ui, -apple-system, sans-serif';

// ---------- best moments in a video ----------
// Samples the video at low resolution (no re-encoding) and scores windows for sharpness,
// steadiness and light. Returns up to `max` non-overlapping moments, best first.
export async function findMoments(blob, { win = 3, max = 3 } = {}) {
  const url = URL.createObjectURL(blob), v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url; try { v.load(); } catch {}
  try {
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('cannot read this video')); setTimeout(() => rej(new Error('the video took too long to open')), 12000); });
    const dur = v.duration || 0, w = v.videoWidth, h = v.videoHeight;
    if (!dur || !isFinite(dur)) return { dur: 0, w, h, moments: [] };
    const step = Math.max(0.5, dur / 48), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    c.width = 54; c.height = 96;
    const S = []; let prev = null;
    const T0 = Date.now();
    for (let t = 0.05; t < dur - 0.05; t += step) {
      if (Date.now() - T0 > 25000) break; // a slow video: work with what we have
      try { await seek(v, t); } catch { continue; } g.drawImage(v, 0, 0, 54, 96);
      const d = g.getImageData(0, 0, 54, 96).data, gr = new Float32Array(54 * 96);
      let sum = 0; for (let i = 0; i < gr.length; i++) { gr[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; sum += gr[i]; }
      let l1 = 0, l2 = 0, n = 0;
      for (let y = 1; y < 95; y++) for (let x = 1; x < 53; x++) { const i = y * 54 + x, l = 4 * gr[i] - gr[i - 1] - gr[i + 1] - gr[i - 54] - gr[i + 54]; l1 += l; l2 += l * l; n++; }
      let mo = 0; if (prev) { for (let i = 0; i < gr.length; i++) mo += Math.abs(gr[i] - prev[i]); mo /= gr.length; }
      S.push({ t, sharp: Math.log(1 + l2 / n - (l1 / n) ** 2), bright: sum / gr.length, motion: mo }); prev = gr;
    }
    if (!S.length) { const len = Math.min(win, dur), s0 = Math.max(0, Math.min(dur * 0.3, dur - len)); return { dur, w, h, moments: [{ s: +s0.toFixed(2), e: +(s0 + len).toFixed(2), score: 50, thumb: null }] }; }
    const k = Math.max(1, Math.round(Math.min(win, dur) / step)), mx = Math.max(...S.map((s) => s.sharp)) || 1;
    const wins = [];
    for (let i = 0; i + k <= S.length; i++) {
      const xs = S.slice(i, i + k);
      const sharp = xs.reduce((a, s) => a + s.sharp, 0) / k / mx;
      const shake = xs.slice(1).reduce((a, s) => a + Math.min(1, s.motion / 40), 0) / Math.max(1, k - 1);
      const cut = Math.max(0, ...xs.slice(1).map((s) => s.motion)) > 55 ? 0.35 : 0; // a hard cut or a whip pan inside
      const light = Math.abs(xs.reduce((a, s) => a + s.bright, 0) / k - 125) / 255;
      wins.push({ s: xs[0].t, score: sharp - 0.6 * shake - cut - 0.5 * light, abs: xs.reduce((a, s) => a + s.sharp, 0) / k, shake, light, cut: !!cut });
    }
    if (!wins.length) wins.push({ s: 0, score: 0.5, abs: 0, shake: 0.5, light: 0.3 });
    wins.sort((a, b) => b.score - a.score);
    const len = Math.min(win, dur), picks = [];
    for (const wv of wins) { if (picks.length >= max) break; if (picks.every((p) => Math.abs(p.s - wv.s) >= len)) picks.push(wv); }
    const top = picks[0].score || 1;
    const moments = [];
    for (const p of picks) {
      const s = Math.max(0, Math.min(p.s, dur - len)), e = s + len;
      let thumb = null;
      try { await seek(v, s + len / 2); const tc = document.createElement('canvas'), r = 240 / Math.max(w, h); tc.width = Math.round(w * r); tc.height = Math.round(h * r);
      tc.getContext('2d').drawImage(v, 0, 0, tc.width, tc.height);
      thumb = await new Promise((res) => tc.toBlob(res, 'image/jpeg', 0.7)); } catch {}
      moments.push({ s: +s.toFixed(2), e: +e.toFixed(2), score: Math.max(1, Math.round(100 * p.score / top)), abs: +(p.abs || 0).toFixed(3), shake: +(p.shake || 0).toFixed(3), light: +(p.light || 0).toFixed(3), thumb });
    }
    moments.sort((a, b) => a.s - b.s);
    return { dur, w, h, moments };
  } finally { v.removeAttribute('src'); v.load?.(); URL.revokeObjectURL(url); }
}

// ---------- timeline ----------
// reel: { sections:[{name, capAR, capEN, clips:[{id, kind, s, e}]}], photoLen, bpm, coverFirst }
// Styles: energy = moving photos, pushes, zoom punches and flashes, quick photo bursts, cut-out wipes
// between sections; calm = slow moves and crossfades; cut = straight cuts.
export const MOVES = ['in', 'left', 'out', 'right', 'up', 'in'];
const ENERGY_TR = ['push', 'zoom', 'flash', 'push', 'fade', 'zoom', 'flash'];
export function buildTimeline(reel) {
  const style = reel.trans === 'cut' ? 'cut' : reel.trans === 'fade' ? 'calm' : 'energy';
  // the beat grid: from the song's analysis (when it matches the chosen start) or a typed BPM
  const B = reel.beat && reel.beatOn !== false && reel.music && +reel.beat.start === (+reel.music.start || 0) ? reel.beat : +reel.bpm > 0 ? { bpm: +reel.bpm, offset: 0, energy: null } : null;
  const P = B ? 60 / B.bpm : 0, off = B ? ((B.offset % P) + P) % P : 0;
  const energyAt = (t) => (B?.energy?.length ? B.energy[Math.min(B.energy.length - 1, Math.max(0, Math.floor(t)))] : 0.5);
  // end of a shot that starts at t0 and wants d seconds, landed on a beat (at least minB beats long)
  const land = (t0, d, minB, down) => {
    if (!P) return t0 + d;
    const first = Math.ceil((t0 - off) / P - 0.05), target = (t0 + d - off) / P;
    const k = Math.max(first + minB - (Math.abs((t0 - off) / P - Math.round((t0 - off) / P)) < 0.05 ? 0 : 1), down ? Math.floor(target + 0.15) : Math.round(target));
    return Math.max(t0 + 0.3, off + k * P);
  };
  const shots = []; let t = 0, n = 0;
  if (reel.coverFirst) { const e = land(0, 1.5, 2); shots.push({ kind: 'cover', t0: 0, t1: e, sec: -1, tr: 'zoom' }); t = e; }
  reel.sections.forEach((sec, si) => {
    sec.clips.forEach((c, ci) => {
      const burst = c.burst && c.kind === 'image' && style !== 'calm';
      let want = c.kind === 'video' ? Math.max(0.6, (c.e ?? 3) - (c.s ?? 0)) : burst ? 0.5 : +c.len || (+reel.photoLen || 2.5) + (c.kind === 'stack' ? 0.8 : 0);
      // photos hold longer where the song is quiet and move on quicker where it is loud
      if (B?.energy && c.kind !== 'video' && !burst && !c.len) want *= 1.35 - 0.7 * energyAt(t);
      const d = land(t, want, burst ? 1 : c.kind === 'video' ? 1 : 2, c.kind === 'video') - t;
      const nextBurst = sec.clips[ci + 1]?.burst && burst;
      const tr = style === 'cut' || nextBurst ? 'cut' : style === 'calm' ? 'fade' : ENERGY_TR[n % ENERGY_TR.length];
      shots.push({ kind: c.kind, id: c.id, ids: c.ids, rots: c.rots, rot: +c.rot || 0, s: c.s || 0, t0: t, t1: t + d, sec: si, first: ci === 0, last: ci === sec.clips.length - 1, move: MOVES[n % MOVES.length], burst, tr, style, fit: c.fit || reel.fit || 'fill', mute: !!c.mute });
      t += d; n++;
    });
  });
  return { shots, dur: t };
}

// ---------- drawing ----------
function coverRect(sw, sh, W, H) { const k = Math.max(W / sw, H / sh); return [(W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k, k]; }
const tmp = document.createElement('canvas'); tmp.width = 27; tmp.height = 48; const tg = tmp.getContext('2d');
// A soft blurred fill made by shrinking and enlarging (works on every phone, no canvas filters needed).
function blurFill(g, src, sw, sh) {
  const [x, y, w, h] = coverRect(sw, sh, 27, 48);
  tg.clearRect(0, 0, 27, 48); tg.drawImage(src, x, y, w, h);
  g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(tmp, -40, -40, RW + 80, RH + 80);
  g.fillStyle = 'rgba(0,10,30,0.35)'; g.fillRect(0, 0, RW, RH); g.restore();
}
// One picture or video frame. Portrait and sharp: fills the screen with a slow zoom on photos.
// Landscape or low resolution: shown whole (never blown up past ~1.3×) on a blurred fill of itself.
const ease = (x) => x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
export function drawShot(g, src, sw, sh, k, kind, move = 'in', strong = false, fit = 'fill') {
  const portrait = sw / sh <= 0.8, low = Math.min(sw, sh) < 700;
  const amt = kind === 'image' ? (strong ? 0.14 : 0.07) : 0.03, e = kind === 'image' && strong ? ease(k) : k;
  let zoom = 1 + amt * (move === 'out' ? 1 - e : e), dx = 0, dy = 0;
  if (kind === 'image' && (move === 'left' || move === 'right' || move === 'up')) { zoom = 1 + amt + 0.02; const d = (e - 0.5) * amt * (move === 'up' ? RH : RW); if (move === 'up') dy = -d; else dx = move === 'left' ? -d : d; }
  if (fit === 'fill' || (portrait && !low)) {
    const [x, y, w, h] = coverRect(sw, sh, RW, RH);
    g.save(); g.translate(RW / 2 + dx, RH / 2 + dy); g.scale(zoom, zoom); g.drawImage(src, x - RW / 2, y - RH / 2, w, h); g.restore();
    return;
  }
  blurFill(g, src, sw, sh);
  let s = Math.min(RW / sw, RH / sh);
  if (portrait) s = Math.min(Math.max(RW, RH * sw / sh) / sw, (RW * 0.88) / sw * Math.max(1, 1.3 * sw / RW)); // low-res portrait: a framed card
  else s = Math.max(s, Math.min(1.3 * Math.max(1, sw >= RW ? RW / sw : 1) * (RW / sw), (RH * 0.62) / sh)); // landscape: full width, a little bigger when it can
  const w = sw * s * zoom, h = sh * s * zoom;
  g.save(); g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 40; g.drawImage(src, (RW - w) / 2, (RH - h) / 2 - 40, w, h); g.restore();
}
function wrapLines(g, text, maxW) { const words = String(text || '').split(/\s+/).filter(Boolean), out = []; let l = ''; for (const w of words) { const t = l ? l + ' ' + w : w; if (g.measureText(t).width > maxW && l) { out.push(l); l = w; } else l = t; } if (l) out.push(l); return out; }
// Section caption: Arabic above English, bottom-anchored above Instagram's caption area, clear of the side buttons.
export function drawCaption(g, ar, en, a = 1, rise = 0) {
  if (!ar && !en) return;
  const L = REEL_SAFE.left, R = RW - REEL_SAFE.right, maxW = R - L, bottom = RH - REEL_SAFE.bottom - 24;
  let px = 50, arL = [], enL = [];
  for (;;) {
    g.font = `700 ${px}px ${QF}`; g.direction = 'rtl'; arL = wrapLines(g, ar, maxW); g.direction = 'ltr'; enL = wrapLines(g, en, maxW);
    if ((arL.length <= 2 && enL.length <= 2) || px <= 38) break; px -= 2;
  }
  arL = arL.slice(0, 2); enL = enL.slice(0, 2);
  const lhA = px * 1.5, lhE = px * 1.28, gap = 14, h = arL.length * lhA + (arL.length && enL.length ? gap : 0) + enL.length * lhE;
  const top = bottom - h + rise;
  const gr = g.createLinearGradient(0, top - 360, 0, RH); gr.addColorStop(0, 'rgba(0,37,84,0)'); gr.addColorStop(0.45, `rgba(0,37,84,${0.55 * a})`); gr.addColorStop(1, `rgba(0,37,84,${0.85 * a})`);
  g.save(); g.fillStyle = gr; g.fillRect(0, top - 360, RW, RH - top + 360);
  g.globalAlpha = a; g.fillStyle = '#fff'; g.textBaseline = 'top'; g.font = `700 ${px}px ${QF}`;
  g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 12;
  let y = top; g.textAlign = 'right'; g.direction = 'rtl'; for (const l of arL) { g.fillText(l, R, y + px * 0.12); y += lhA; }
  if (arL.length && enL.length) y += gap;
  g.textAlign = 'left'; g.direction = 'ltr'; for (const l of enL) { g.fillText(l, L, y + px * 0.06); y += lhE; }
  g.restore();
}

// ---------- cover ----------
// Top: up to three cut-outs (transparent PNGs) on one colour. Bottom: navy gradient with the title.
// Everything important stays inside the 3:4 grid crop.
export function trimAlpha(img) {
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight, c = document.createElement('canvas');
  const k = Math.min(1, 400 / Math.max(w, h)); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data; let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 <= x0) return { img, x: 0, y: 0, w, h, empty: true };
  const opaque = x0 === 0 && y0 === 0 && x1 === c.width - 1 && y1 === c.height - 1 && d[3] > 250;
  return { img, x: x0 / k, y: y0 / k, w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k, opaque };
}
export function drawCover(g, { cutouts = [], bg = NAVY, titleAR = '', titleEN = '', element = null }) {
  const split = 1040;
  g.save(); g.fillStyle = bg; g.fillRect(0, 0, RW, RH);
  const glow = g.createRadialGradient(RW / 2, 640, 40, RW / 2, 640, 760); glow.addColorStop(0, 'rgba(255,255,255,0.16)'); glow.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = glow; g.fillRect(0, 0, RW, split + 200);
  if (element) { g.globalAlpha = 0.35; const ew = 520, eh = ew * 812.56 / 945.98; g.drawImage(element, RW - ew * 0.78, GRID.top - 20, ew, eh); g.globalAlpha = 1; }
  // cut-outs: the middle one largest and in front; feet/bottoms sit on the split line
  const xs = cutouts.slice(0, 3), n = xs.length;
  const slots = n === 1 ? [[RW / 2, 760]] : n === 2 ? [[RW * 0.33, 700], [RW * 0.67, 700]] : [[RW * 0.22, 600], [RW * 0.78, 600], [RW / 2, 760]];
  const order = n === 3 ? [xs[1], xs[2], xs[0]] : xs; // first cut-out goes in the middle, drawn last
  order.forEach((c, i) => {
    const [cx, maxH] = slots[i]; let s = Math.min(maxH / c.h, (n === 1 ? 900 : n === 2 ? 560 : 520) / c.w);
    const w = c.w * s, h = c.h * s, y = split + 40 - h;
    g.save(); g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 50; g.shadowOffsetY = 20;
    g.drawImage(c.img, c.x, c.y, c.w, c.h, cx - w / 2, Math.max(GRID.top + 10, y), w, h); g.restore();
  });
  // bottom half: navy gradient and the title
  const gr = g.createLinearGradient(0, split - 160, 0, RH); gr.addColorStop(0, 'rgba(0,37,84,0)'); gr.addColorStop(0.28, 'rgba(0,37,84,0.94)'); gr.addColorStop(1, '#001633');
  g.fillStyle = gr; g.fillRect(0, split - 160, RW, RH - split + 160);
  g.fillStyle = '#BD9A5F'; g.fillRect(RW / 2 - 60, split + 90, 120, 4);
  const maxW = RW - 160; let px = 64, arL = [], enL = [];
  for (;;) { g.font = `700 ${px}px ${QF}`; g.direction = 'rtl'; arL = wrapLines(g, titleAR, maxW); g.font = `500 ${Math.round(px * 0.62)}px ${QF}`; g.direction = 'ltr'; enL = wrapLines(g, titleEN, maxW); if ((arL.length <= 3 && enL.length <= 2) || px <= 44) break; px -= 2; }
  let y = split + 140; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = '#fff';
  g.font = `700 ${px}px ${QF}`; g.direction = 'rtl'; for (const l of arL) { g.fillText(l, RW / 2, y); y += px * 1.55; }
  y += 18; g.font = `500 ${Math.round(px * 0.62)}px ${QF}`; g.direction = 'ltr'; g.fillStyle = 'rgba(255,255,255,0.85)'; for (const l of enL) { g.fillText(l, RW / 2, y); y += px * 0.62 * 1.4; }
  g.restore();
}

// ---------- sources ----------
// Loads photos and videos as they are needed and lets go of ones far behind.
export class Sources {
  constructor(getBlob) { this.getBlob = getBlob; this.map = new Map(); }
  async get(id, kind) {
    if (this.map.has(id)) return this.map.get(id);
    const p = (async () => {
      const blob = await this.getBlob(id); if (!blob) throw new Error('a photo or video is missing on this device');
      if (kind === 'video') {
        const url = URL.createObjectURL(blob), v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url; try { v.load(); } catch {}
        await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('a video could not be opened')); });
        return { el: v, w: v.videoWidth, h: v.videoHeight, url, kind };
      }
      let bm; try { bm = await createImageBitmap(blob); } catch { const url = URL.createObjectURL(blob); bm = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = url; }); }
      if (!bm) throw new Error('a photo could not be opened');
      return { el: bm, w: bm.width || bm.naturalWidth, h: bm.height || bm.naturalHeight, kind };
    })();
    this.map.set(id, p); return p;
  }
  keepOnly(ids) {
    for (const [id, p] of this.map) if (!ids.has(id)) { p.then((s) => { if (s.kind === 'video') { s.el.pause(); s.el.removeAttribute('src'); URL.revokeObjectURL(s.url); } else s.el.close?.(); }).catch(() => {}); this.map.delete(id); }
  }
  clear() { this.keepOnly(new Set()); }
}

// Draw the reel at time t. When `exact`, videos are sought to the exact frame (export); otherwise the
// caller keeps them playing (preview).
export const XF = 0.35; // transition length (seconds)
// A turned copy of a picture (cached for photos; redrawn each frame for video).
const turned = new Map();
function rotated(s, rot, key) {
  if (!rot) return s;
  const ck = key + ':' + rot; if (s.kind !== 'video' && turned.has(ck)) return turned.get(ck);
  const side = rot % 180 !== 0, c = (s.kind === 'video' && turned.get(ck)?.el) || document.createElement('canvas');
  c.width = side ? s.h : s.w; c.height = side ? s.w : s.h;
  const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 180); x.drawImage(s.el, -s.w / 2, -s.h / 2, s.w, s.h);
  const r = { el: c, w: c.width, h: c.height, kind: s.kind }; if (turned.size > 40) turned.clear(); turned.set(ck, r); return r;
}
// Split screen: 2 or 3 photos in bands, sliding in one after another.
async function paintStack(g, sh, t, src) {
  const ids = sh.ids || [], n = ids.length || 1, gap = 0, bh = (RH - gap * (n - 1)) / n, k = Math.min(1, Math.max(0, (t - sh.t0) / (sh.t1 - sh.t0)));
  { const f = await src.get(ids[0], 'image'); blurFill(g, f.el, f.w, f.h); } // behind the bands as they slide in: a blurred copy, never an empty frame
  for (let j = 0; j < n; j++) {
    const s0 = await src.get(ids[j], 'image'), s = rotated(s0, (sh.rots || [])[j] || 0, ids[j]);
    const p = ease(Math.min(1, Math.max(0, (t - sh.t0 - j * 0.16) / 0.45))), y = j * (bh + gap), dir = j % 2 ? 1 : -1;
    const kx = Math.max(RW / s.w, bh / s.h) * (1.04 + 0.05 * k), w = s.w * kx, h = s.h * kx;
    g.save(); g.beginPath(); g.rect(0, y, RW, bh); g.clip();
    g.translate(dir * RW * (1 - p) + dir * -20 * k, 0); g.drawImage(s.el, (RW - w) / 2, y + (bh - h) / 2, w, h); g.restore();
  }
}
async function paintShot(g, sh, t, src, exact, cover) {
  if (sh.kind === 'cover') { if (cover) g.drawImage(cover, 0, 0, RW, RH); return; }
  if (sh.kind === 'stack') return paintStack(g, sh, t, src);
  const s0 = await src.get(sh.id, sh.kind), lt = Math.max(0, t - sh.t0), k = Math.min(1, Math.max(0, (t - sh.t0) / (sh.t1 - sh.t0)));
  if (sh.kind === 'video' && exact) await seek(s0.el, Math.min(sh.s + lt, (s0.el.duration || 1e9) - 0.04));
  const s = rotated(s0, sh.rot, sh.id);
  drawShot(g, s.el, s.w, s.h, k, sh.kind, sh.burst ? 'in' : sh.move, sh.style === 'energy', sh.fit);
}
// A student cut-out sweeps up across the screen and the next section appears behind it.
function drawWipe(g, cut, p, flip) {
  const h = RH * 1.15, w = cut.w * (h / cut.h), x = flip ? RW * 0.62 - w / 2 : RW * 0.38 - w / 2, y = RH - (RH + h) * ease(p);
  g.save(); g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 60; g.drawImage(cut.img, cut.x, cut.y, cut.w, cut.h, x, y, w, h); g.restore();
}
export async function drawReelFrame(g, reel, tl, t, src, { exact = true, cover = null, cutouts = [] } = {}) {
  const wipeOn = cutouts.length > 0 && reel.trans !== 'cut' && reel.trans !== 'fade', wipe = wipeOn;
  const i = Math.max(0, tl.shots.findIndex((s) => t >= s.t0 && t < s.t1));
  const sh = tl.shots[i] || tl.shots[tl.shots.length - 1], nx = tl.shots[i + 1], pv = tl.shots[i - 1];
  const secChange = (a, b) => !!(b && a && b.first && b.sec !== a.sec && b.sec >= 0 && (wipeOn || reel.dip === true));
  g.save(); g.fillStyle = NAVY; g.fillRect(0, 0, RW, RH);
  // the outgoing shot during a push or zoom still shows for the first part of this one
  const inP = pv && (t - sh.t0) < XF && !secChange(pv, sh) ? (t - sh.t0) / XF : 1, inTr = pv?.tr;
  if (inP < 1 && (inTr === 'push' || inTr === 'zoom')) {
    const p = ease(inP), dir = i % 2 ? 1 : -1;
    g.save();
    if (inTr === 'push') { g.translate(dir * -RW * p, 0); await paintShot(g, pv, pv.t1 - 0.01, src, exact, cover); g.restore(); g.save(); g.translate(dir * RW * (1 - p), 0); }
    else { g.globalAlpha = 1; g.translate(RW / 2, RH / 2); g.scale(1 + 0.35 * p, 1 + 0.35 * p); g.translate(-RW / 2, -RH / 2); await paintShot(g, pv, pv.t1 - 0.01, src, exact, cover); g.restore(); g.save(); g.globalAlpha = p; g.translate(RW / 2, RH / 2); g.scale(1.25 - 0.25 * p, 1.25 - 0.25 * p); g.translate(-RW / 2, -RH / 2); }
    await paintShot(g, sh, t, src, exact, cover); g.restore();
  } else await paintShot(g, sh, t, src, exact, cover);
  // the incoming shot for the second half of the transition (push, zoom) or a crossfade
  const outP = nx && t > sh.t1 - XF && !secChange(sh, nx) ? (t - (sh.t1 - XF)) / XF : 0;
  if (outP > 0 && sh.tr === 'fade') { g.save(); g.globalAlpha = outP; await paintShot(g, nx, t, src, exact, cover); g.restore(); }
  // a white flash on the cut
  if (pv?.tr === 'flash' && t - sh.t0 < 0.18 && !secChange(pv, sh)) { g.fillStyle = '#fff'; g.globalAlpha = 0.85 * (1 - (t - sh.t0) / 0.18); g.fillRect(0, 0, RW, RH); g.globalAlpha = 1; }
  if (sh.kind !== 'cover') {
    // section caption over the section's shots, fading in on its first shot and out on its last
    const sec = reel.sections[sh.sec];
    if (sec && (sec.capAR || sec.capEN)) {
      const secShots = tl.shots.filter((x) => x.sec === sh.sec), a0 = secShots[0].t0, a1 = secShots[secShots.length - 1].t1;
      const a = Math.min(1, (t - a0 - (wipe ? 0.25 : 0)) / 0.5, (a1 - t) / 0.4), rise = (1 - Math.min(1, Math.max(0, (t - a0) / 0.5))) * 24;
      drawCaption(g, sec.capAR, sec.capEN, Math.max(0, a), rise);
    }
  }
  // between sections: a cut-out of a student sweeps across (energy, when the cover has cut-outs), else a navy dip
  const nb = tl.shots.find((x, j) => j > 0 && secChange(tl.shots[j - 1], x) && Math.abs(t - x.t0) < 0.45);
  if (nb && wipe) { const k = tl.shots.indexOf(nb), p = (t - nb.t0 + 0.45) / 0.9; drawWipe(g, cutouts[k % cutouts.length], p, k % 2); }
  else if (nb && reel.dip === true && Math.abs(t - nb.t0) < 0.25) { g.fillStyle = NAVY; g.globalAlpha = 1 - Math.abs(t - nb.t0) / 0.25; g.fillRect(0, 0, RW, RH); }
  g.restore();
  return sh;
}

// ---------- sound ----------
async function decodeAll(blob) { const off = new OfflineAudioContext(2, 1, AUDIO.sampleRate); return off.decodeAudioData(await blob.arrayBuffer()); }
// Tempo, where the beats fall, and how loud each second is (0–1), from `start` for up to `len` seconds.
export async function analyseBeats(blob, start = 0, len = 120) {
  const dec = await decodeAll(blob), sr = dec.sampleRate, a = Math.floor(start * sr), n = Math.max(0, Math.min(dec.length - a, Math.floor(len * sr)));
  const ch = [...Array(dec.numberOfChannels).keys()].map((c) => dec.getChannelData(c));
  const hop = 512, F = Math.floor(n / hop), E = new Float32Array(F);
  for (let f = 0; f < F; f++) { let e = 0; for (let i = 0; i < hop; i++) { let x = 0; for (const c of ch) x += c[a + f * hop + i]; e += x * x; } E[f] = Math.log(1e-6 + e); }
  const on = new Float32Array(F); for (let f = 1; f < F; f++) on[f] = Math.max(0, E[f] - E[f - 1]);
  const fps = sr / hop; let best = 0, bestLag = fps / 2;
  for (let lag = Math.floor(fps * 60 / 180); lag <= Math.ceil(fps * 60 / 70); lag++) { let acc = 0; for (let f = 0; f + lag < F; f++) acc += on[f] * on[f + lag]; acc *= 1 + 0.15 * Math.exp(-((((60 * fps / lag) - 120) / 40) ** 2)); if (acc > best) { best = acc; bestLag = lag; } }
  // refine the period on the whole song, then the phase
  let period = bestLag, bs = -1;
  for (let p = bestLag - 1; p <= bestLag + 1; p += 0.05) { let acc = 0; for (let k = 1; k * p < F - 1; k++) for (let f = 0; f < Math.min(F - k * p, fps * 8); f += 1) acc += on[f] * on[Math.round(f + k * p)] || 0; if (acc > bs) { bs = acc; period = p; } }
  let phase = 0, ps = -1;
  for (let ph = 0; ph < period; ph++) { let acc = 0; for (let f = ph; f < F; f += period) acc += on[Math.round(f)]; if (acc > ps) { ps = acc; phase = ph; } }
  const secs = Math.ceil(n / sr), rms = []; for (let s = 0; s < secs; s++) { let e = 0, c = 0; for (let f = Math.floor(s * fps); f < Math.min(F, (s + 1) * fps); f++) { e += Math.exp(E[f]); c++; } rms.push(Math.sqrt(e / Math.max(1, c))); }
  const mx = Math.max(...rms, 1e-9), mn = Math.min(...rms);
  const energy = rms.map((x, i) => { const v = (x - mn) / Math.max(1e-9, mx - mn); return v; }).map((v, i, arr) => +(((arr[i - 1] ?? v) + v + (arr[i + 1] ?? v)) / 3).toFixed(2));
  return { bpm: +(60 * fps / period).toFixed(1), offset: +(phase / fps).toFixed(3), energy, start, songDur: dec.duration };
}
// The reel's sound. mode 'clips': each video's own sound, carried on under the photos that follow it;
// 'music': the song only; 'both': the song, lowered while a video's own sound plays.
export async function mixAudio({ reel, tl, getBlob, musicBlob = null, onStep = () => {} }) {
  const mode = reel.sound || 'clips', sr = AUDIO.sampleRate, n = Math.ceil(tl.dur * sr);
  const L = new Float32Array(n), R = new Float32Array(n), duck = new Float32Array(n).fill(1);
  const useClips = mode !== 'music', useMusic = musicBlob && mode !== 'clips';
  if (useClips) {
    // which video sounds where: a video's own moment, then carried on under the photos after it
    const segs = []; let carry = null;
    for (const sh of tl.shots) {
      if (sh.kind === 'video') carry = sh.mute ? null : { id: sh.id, src: sh.s, t0: sh.t0 };
      if (carry) segs.push({ id: carry.id, src: carry.src + (sh.t0 - carry.t0), t0: sh.t0, t1: sh.t1, own: sh.kind === 'video' });
    }
    const lastUse = new Map(); segs.forEach((g, j) => lastUse.set(g.id, j));
    const cache = new Map(), fade = Math.floor(0.06 * sr);
    for (let j = 0; j < segs.length; j++) {
      const g = segs[j]; onStep(j / segs.length);
      let dec = cache.get(g.id);
      if (dec === undefined) { try { const b = await getBlob(g.id); dec = b ? await decodeAll(b) : null; } catch { dec = null; } cache.set(g.id, dec); }
      if (dec) {
        const a0 = Math.floor(g.t0 * sr), len = Math.min(n - a0, Math.floor((g.t1 - g.t0) * sr) + fade), s0 = Math.floor(g.src * sr);
        const cs = [dec.getChannelData(0), dec.getChannelData(Math.min(1, dec.numberOfChannels - 1))];
        for (let i = 0; i < len; i++) {
          const si = s0 + i; if (si >= dec.length) break;
          const w = Math.min(1, i / fade, (len - 1 - i) / fade);
          L[a0 + i] += cs[0][si] * w; R[a0 + i] += cs[1][si] * w;
          if (g.own) duck[a0 + i] = 0.3;
        }
      }
      if (lastUse.get(g.id) === j) cache.delete(g.id); // free it once no later shot needs it
    }
  }
  if (useMusic) {
    const M = reel.music || {}, m = await musicSlice(musicBlob, +M.start || 0, tl.dur, +M.level || 0.85);
    // smooth the ducking so the song dips and comes back softly
    const k = 1 / (0.25 * sr); let gn = 1;
    for (let i = 0; i < Math.min(n, m.n); i++) { const target = mode === 'both' ? duck[i] : 1; gn += (target - gn) * k * 4; L[i] += m.chans[0][i] * gn; R[i] += m.chans[1][i] * gn; }
  }
  // keep it from clipping
  let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
  if (pk > 0.98) { const s = 0.98 / pk; for (let i = 0; i < n; i++) { L[i] *= s; R[i] *= s; } }
  const fo = Math.floor(Math.min(1.2, tl.dur / 4) * sr); for (let i = 0; i < fo; i++) { const w = i / fo; L[n - 1 - i] *= w; R[n - 1 - i] *= w; }
  return { sr, n, chans: [L, R] };
}

// ---------- music ----------
export async function musicSlice(blob, start, len, level = 1) {
  const off = new OfflineAudioContext(2, 1, AUDIO.sampleRate);
  const dec = await off.decodeAudioData(await blob.arrayBuffer());
  const sr = dec.sampleRate, a = Math.floor(start * sr), n = Math.max(0, Math.min(dec.length - a, Math.floor(len * sr)));
  const fin = Math.floor(0.25 * sr), fout = Math.floor(Math.min(1.5, len / 3) * sr);
  const chans = [0, 1].map((c) => { const s = dec.getChannelData(Math.min(c, dec.numberOfChannels - 1)), o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = s[a + i] * level * Math.min(1, i / fin, (n - 1 - i) / fout); return o; });
  return { sr, n, chans, songDur: dec.duration };
}

// ---------- export ----------
export async function encodeReel({ reel, tl, src, cover, cutouts = [], music = null, fps = 30, onProgress = () => {} }) {
  const canvas = document.createElement('canvas'); canvas.width = RW; canvas.height = RH;
  const g = canvas.getContext('2d');
  const vcfg = await pickVideoConfig(RW, RH, fps);
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, fastStart: 'in-memory', firstTimestampBehavior: 'offset', video: { codec: 'avc', width: RW, height: RH, frameRate: fps },
    ...(music ? { audio: { codec: 'aac', numberOfChannels: 2, sampleRate: music.sr } } : {}) });
  let failure = null;
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (failure ||= e) });
  venc.configure(vcfg);
  if (music) {
    const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => (failure ||= e) });
    aenc.configure({ ...AUDIO, sampleRate: music.sr });
    for (let i = 0; i < music.n; i += 1024) {
      const k = Math.min(1024, music.n - i), data = new Float32Array(k * 2);
      data.set(music.chans[0].subarray(i, i + k), 0); data.set(music.chans[1].subarray(i, i + k), k);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: music.sr, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round(i / music.sr * 1e6), data });
      aenc.encode(ad); ad.close();
    }
    await aenc.flush(); aenc.close();
  }
  const frames = Math.max(1, Math.round(tl.dur * fps)), us = 1e6 / fps;
  for (let i = 0; i < frames; i++) {
    await visible();
    if (failure || venc.state === 'closed') throw new Error('the phone stopped the encoder (' + (failure?.message || 'closed') + ')');
    const t = i / fps;
    const sh = await drawReelFrame(g, reel, tl, t, src, { exact: true, cover, cutouts });
    // free sources that are done, keep the current and the next two
    if (i % fps === 0) { const j = tl.shots.indexOf(sh), keep = new Set(tl.shots.slice(Math.max(0, j - 1), j + 3).flatMap((s) => s.ids || [s.id]).filter(Boolean)); src.keepOnly(keep); }
    const f = new VideoFrame(canvas, { timestamp: Math.round(i * us), duration: Math.round(us) });
    venc.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close();
    while (venc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4));
    onProgress((i + 1) / frames);
  }
  await venc.flush(); venc.close();
  if (failure) throw failure;
  muxer.finalize();
  return new Blob([target.buffer], { type: 'video/mp4' });
}
