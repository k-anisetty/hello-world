// TBZ Story Studio — template renderer.
// Draws one 1080x1920 story frame onto a canvas. Pure drawing: no DOM, no state.

export const W = 1080;
export let H = 1920;
// Instagram covers the top (profile bar) and bottom (reply bar) of a story.
export let SAFE_TOP = 250;
export let SAFE_BOTTOM = H - 340;
let K = 1; // logo scale for the current format

export const FORMATS = {
  story: { label: 'Story', ratio: '9:16', h: 1920, top: 250, bottom: 340 },
  post:  { label: 'Post',  ratio: '4:5',  h: 1350, top: 90,  bottom: 110 },
  reel:  { label: 'Reel',  ratio: '9:16', h: 1920, top: 220, bottom: 480 },
};
export function setFormat(name) {
  const f = FORMATS[name] || FORMATS.story;
  H = f.h; SAFE_TOP = f.top; SAFE_BOTTOM = f.h - f.bottom; K = f.h === 1920 ? 1 : 0.72;
}

export const BRAND = {
  navy: '#002554',      // Pantone 655C
  gold: '#BD9A5F',      // Pantone 7562C
  paleGold: '#F3E3BC',  // name-card text in the TBZ motion kit
  white: '#FFFFFF',
  turquoise: '#1ECAD3', // Pantone 319C (secondary)
  yellow: '#FFC629',    // Pantone 123C (secondary)
  gray: '#4C5156',      // Cool Gray 11C
  maroon: '#6F1D46',    // Pantone 222C
};

// Built-in looks. A look is the colour set a whole event uses.
export const LOOKS = [
  { id: 'tbz-classic', name: 'TBZ Classic', note: 'Navy, gold, white. Professional.', dark: true,
    bg: '#002554', accent: '#BD9A5F', title: '#FFFFFF', nameColor: '#F3E3BC', scrim: '#002554' },
  { id: 'tbz-light', name: 'TBZ Light', note: 'Light brand shades. Preschool / KG.', dark: false,
    bg: '#EAF8F9', accent: '#1ECAD3', title: '#002554', nameColor: '#002554', scrim: '#F4FBFC' },
  { id: 'nd-tbz', name: 'National Day: TBZ', note: 'TBZ layout, official maroon (check value).', dark: true,
    bg: '#8A1538', accent: '#BD9A5F', title: '#FFFFFF', nameColor: '#F3E3BC', scrim: '#5E0E26' },
  { id: 'ig-tbz', name: 'Instagram basic + TBZ', note: 'Quick coverage: your photo, the text in white Instagram boxes, small TBZ logo.', dark: true, ig: true, logo: true,
    bg: '#000000', accent: '#FFFFFF', title: '#000000', nameColor: '#FFFFFF', scrim: '#000000' },
  { id: 'ig-plain', name: 'Instagram basic', note: 'Quick coverage: your photo and the text in white Instagram boxes. No logo.', dark: true, ig: true,
    bg: '#000000', accent: '#FFFFFF', title: '#000000', nameColor: '#FFFFFF', scrim: '#000000' },
  { id: 'nd-state', name: 'National Day: State', note: 'Committee guide colours (fill in from the guide).', dark: true,
    bg: '#8A1538', accent: '#FFFFFF', title: '#FFFFFF', nameColor: '#FFFFFF', scrim: '#5E0E26' },
];
const hexRgb = (h) => { const n = parseInt(String(h || '#002554').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
let P = null;
let MEDIA = null, VIEW = null, FILTER_OK = null; // set per frame by renderFrame
export function setLook(look) {
  const l = look || LOOKS[0];
  P = { ...l, scrim: hexRgb(l.scrim || l.bg) };
}
setLook(LOOKS[0]);

export const FONT = '"QF", "Geeza Pro", "SF Arabic", system-ui, -apple-system, sans-serif';

export const TEMPLATES = {
  cover:   { label: 'Cover',    hint: 'Opening: event title and date' },
  speaker: { label: 'Speaker',  hint: 'Name + role lower third' },
  caption: { label: 'Caption',  hint: 'Narration line over the moment' },
  quote:   { label: 'Quote',    hint: 'Key phrase or quote in a navy box' },
  card:    { label: 'Card',     hint: 'Full navy card, no photo needed' },
  plain:   { label: 'No text', hint: 'Footage only, nothing on top' },
};

// ---------- helpers ----------
const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
// Smooth in and out: starts slowly, ends slowly (no jump).
const ease = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
// Progress of an entrance animation that starts at `delay` seconds and lasts `dur`.
function anim(t, delay, dur = 1) {
  if (t == null) return 1; // still image: final state
  return ease((t - delay) / dur);
}

function setFont(ctx, weight, size) {
  ctx.font = `${weight} ${size}px ${FONT}`;
}

function isArabic(s) { return /[؀-ۿ]/.test(s || ''); }

// Greedy word wrap. Respects explicit line breaks.
export function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) { out.push(line); line = w; }
      else line = test;
    }
    if (line) out.push(line);
  }
  return out;
}

// Wrap text, shrinking the font until it fits in maxLines.
function fitLines(ctx, text, weight, size, maxW, maxLines, minSize) {
  let s = size;
  for (;;) {
    setFont(ctx, weight, s);
    const lines = wrap(ctx, text, maxW);
    if (lines.length <= maxLines || s <= minSize) return { lines, size: s };
    s -= 2;
  }
}

// Draw lines; returns the y after the block. align: 'left' | 'right' | 'center'.
function drawLines(ctx, lines, x, y, size, lh, align, color, { alpha = 1, shadow = true, rtl = false, tracking = 0, weight = null } = {}) {
  ctx.save();
  if (weight) setFont(ctx, weight, size);
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textBaseline = 'alphabetic';
  if ('letterSpacing' in ctx) ctx.letterSpacing = tracking + 'px';
  if (shadow && P.dark) { ctx.shadowColor = 'rgba(0,15,40,0.45)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 2; }
  let yy = y;
  for (const l of lines) { yy += lh; ctx.fillText(l, x, yy - (lh - size) * 0.35); }
  ctx.restore();
  return yy;
}

function rule(ctx, x1, x2, y, color = P.accent, w = 3, alpha = 1) {
  ctx.save(); ctx.globalAlpha *= alpha; ctx.strokeStyle = color; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke(); ctx.restore();
}

function vGradient(ctx, y0, y1, c0, c1, cMid = null) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, c0); if (cMid) g.addColorStop(0.4, cMid); g.addColorStop(1, c1);
  ctx.fillStyle = g; ctx.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0));
}

const navyA = (a) => `rgba(${P.scrim[0]},${P.scrim[1]},${P.scrim[2]},${a})`;

// Official TBZ brand element (line art of triangles and circles), per guide 2.5:
// zoom/crop to use part of it, rotate only 0/90/180 degrees, thin stroke in gold or white.
// assets.elements maps a colour to a loaded image of the element in that colour.
function brandElement(ctx, assets, { cx, cy, w, rot = 0, alpha = 0.6 }) {
  const img = assets?.elements?.get(P.accent);
  if (!img || !img.width) return;
  const h = w * img.height / img.width;
  ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(cx, cy); ctx.rotate(rot * Math.PI / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore();
}

function drawImageFit(ctx, img, x, y, h, alpha = 1) {
  if (!img || !img.width) return 0;
  const w = img.width * h / img.height;
  ctx.save(); ctx.globalAlpha *= alpha; ctx.drawImage(img, x, y, w, h); ctx.restore();
  return w;
}

// Media drawn "cover" style, with zoom and pan (view.x / view.y in -1..1).
export function drawMedia(ctx, media, view = { zoom: 1, x: 0, y: 0 }) {
  if (!media) return false;
  const mw = media.videoWidth || media.naturalWidth || media.width;
  const mh = media.videoHeight || media.naturalHeight || media.height;
  if (!mw || !mh) return false;
  const s = Math.max(W / mw, H / mh) * (view.zoom || 1);
  const dw = mw * s, dh = mh * s;
  let ox = (W - dw) / 2 + ((dw - W) / 2) * (view.x || 0);
  let oy = (H - dh) / 2 + ((dh - H) / 2) * (view.y || 0);
  // No spare picture in that direction (e.g. a vertical clip in a story): still move it, up to
  // 30% of the screen, and fill the gap with a soft, darkened copy of the same frame.
  const freeX = dw - W < 2 && view.x, freeY = dh - H < 2 && view.y;
  if (freeX || freeY) {
    if (freeX) ox = (W - dw) / 2 + view.x * W * 0.3;
    if (freeY) oy = (H - dh) / 2 + view.y * H * 0.3;
    const bs = Math.max(W / mw, H / mh) * 1.15, bw = mw * bs, bh = mh * bs;
    ctx.save();
    if (FILTER_OK) ctx.filter = 'blur(40px)';
    ctx.drawImage(media, (W - bw) / 2, (H - bh) / 2, bw, bh);
    ctx.filter = 'none'; ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
  ctx.drawImage(media, ox, oy, dw, dh);
  return true;
}

function handleLine(ctx, s, a) {
  if (!s.showHandle || !s.handle) return;
  setFont(ctx, 500, 30);
  drawLines(ctx, [s.handle], W / 2, SAFE_BOTTOM + 40 * K, 30, 40, 'center', P.nameColor, { alpha: a * 0.9, weight: 500 });
}

// Two-column bilingual block (EN left, AR right) or single column.
// items: [{ en, ar, weight, size, color, minSize, maxLines }] with optional {rule:true}
function bilingualBlock(ctx, s, items, bottomY, a) {
  const lang = s.lang || 'both';
  const both = lang === 'both';
  const L = 90, R = W - 90;
  const colW = both ? (R - L) / 2 - 30 : R - L;
  // measure
  const rows = items.map((it) => {
    if (it.rule) return { rule: true, h: it.gap ?? 44 };
    const en = lang !== 'ar' && it.en ? fitLines(ctx, it.en, it.weight, it.size, colW, it.maxLines || 3, it.minSize || it.size * 0.7) : null;
    const ar = lang !== 'en' && it.ar ? fitLines(ctx, it.ar, it.weight, it.size * 1.04, colW, it.maxLines || 3, it.minSize || it.size * 0.7) : null;
    const lhEN = en ? en.size * 1.22 : 0, lhAR = ar ? ar.size * 1.42 : 0;
    const hEN = en ? en.lines.length * lhEN : 0, hAR = ar ? ar.lines.length * lhAR : 0;
    const h = both ? Math.max(hEN, hAR) : hEN + hAR + (en && ar ? 10 : 0);
    return { it, en, ar, lhEN, lhAR, h: h + (it.after ?? 14) };
  });
  const total = rows.reduce((t, r) => t + r.h, 0);
  let y = bottomY - total;
  rows.forEach((r, i) => {
    const ai = a(i);
    const dy = (1 - ai) * 24;
    if (r.rule) { rule(ctx, L, L + (R - L) * ai, y + r.h / 2, P.accent, 3); y += r.h; return; }
    const { it, en, ar } = r;
    if (both) {
      if (en) drawLines(ctx, en.lines, L, y + dy, en.size, r.lhEN, 'left', it.color, { alpha: ai, tracking: it.tracking || 0, weight: it.weight });
      if (ar) drawLines(ctx, ar.lines, R, y + dy, ar.size, r.lhAR, 'right', it.color, { alpha: ai, rtl: true, weight: it.weight });
    } else if (en) {
      drawLines(ctx, en.lines, L, y + dy, en.size, r.lhEN, 'left', it.color, { alpha: ai, tracking: it.tracking || 0, weight: it.weight });
    } else if (ar) {
      drawLines(ctx, ar.lines, R, y + dy, ar.size, r.lhAR, 'right', it.color, { alpha: ai, rtl: true, weight: it.weight });
    }
    y += r.h;
  });
  return bottomY - total;
}

// Centered stacked block (AR above EN), used by cover / card / quote.
function stackedCentered(ctx, s, items, topY, maxW, a) {
  const lang = s.lang || 'both';
  let y = topY;
  items.forEach((it, i) => {
    const ai = a(i); const dy = (1 - ai) * 24;
    if (it.rule) { const half = 70 * ai; rule(ctx, W / 2 - half, W / 2 + half, y + (it.gap ?? 40) / 2); y += it.gap ?? 40; return; }
    if (lang !== 'en' && it.ar) {
      const f = fitLines(ctx, it.ar, it.weight, it.size * 1.04, maxW, it.maxLines || 3, it.minSize || 30);
      y = drawLines(ctx, f.lines, W / 2, y + dy, f.size, f.size * 1.42, 'center', it.color, { alpha: ai, rtl: true, weight: it.weight }) - dy;
      y += 6;
    }
    if (lang !== 'ar' && it.en) {
      const f = fitLines(ctx, it.en, it.weight, it.size, maxW, it.maxLines || 3, it.minSize || 30);
      y = drawLines(ctx, f.lines, W / 2, y + dy, f.size, f.size * 1.2, 'center', it.color, { alpha: ai, tracking: it.tracking || 0, weight: it.weight }) - dy;
    }
    y += it.after ?? 18;
  });
  return y;
}

// Pre-measure a stacked block's height by drawing into a throwaway context state.
function measureStacked(ctx, s, items, maxW) {
  const lang = s.lang || 'both'; let h = 0;
  for (const it of items) {
    if (it.rule) { h += it.gap ?? 40; continue; }
    if (lang !== 'en' && it.ar) { const f = fitLines(ctx, it.ar, it.weight, it.size * 1.04, maxW, it.maxLines || 3, it.minSize || 30); h += f.lines.length * f.size * 1.42 + 6; }
    if (lang !== 'ar' && it.en) { const f = fitLines(ctx, it.en, it.weight, it.size, maxW, it.maxLines || 3, it.minSize || 30); h += f.lines.length * f.size * 1.2; }
    h += it.after ?? 18;
  }
  return h;
}


// ---------- panel animation (sleek: panel rises, lines fade up one by one, clean exit) ----------
const easeQuint = (x) => ease(x);
// Exit factor: 1 while showing, falls to 0 over the last `dur` seconds of the clip.
function exitK(s, t, dur = 1) {
  if (t == null || !s.dur) return 1;
  return easeQuint((s.dur - t) / dur);
}
// Thin guide lines framing the shot (vertical margins + one line under the panel).
function guideLines(ctx, L, R, y, a) {
  ctx.save(); ctx.globalAlpha *= 0.28 * a; ctx.strokeStyle = P.dark ? '#FFFFFF' : P.title; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(L, 0); ctx.lineTo(L, H); ctx.moveTo(R, 0); ctx.lineTo(R, H);
  ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); ctx.restore();
}
// Translucent panel that grows upward from its bottom edge; blurs the footage behind it when the browser can.
function panel(ctx, x, y, w, h, k) {
  if (k <= 0) return;
  const hh = h * k, top = y + h - hh;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, top, w, hh); ctx.clip();
  if (MEDIA && FILTER_OK) { ctx.filter = 'blur(28px)'; drawMedia(ctx, MEDIA, VIEW); ctx.filter = 'none'; }
  ctx.fillStyle = P.dark ? navyA(0.62) : `rgba(255,255,255,0.72)`;
  ctx.fillRect(x, top, w, hh);
  ctx.restore();
}
// Lay out bilingual text: Arabic lines first (right-aligned), then English (left-aligned).
function panelLines(ctx, s, specs, maxW) {
  const lang = s.lang || 'both', out = [];
  for (const sp of specs) {
    const parts = [];
    if (lang !== 'en' && sp.ar) parts.push({ text: sp.ar, rtl: true });
    if (lang !== 'ar' && sp.en) parts.push({ text: sp.en, rtl: false });
    for (const pt of parts) {
      const size = pt.rtl ? sp.size * 1.05 : sp.size;
      const f = fitLines(ctx, pt.text, sp.weight, size, maxW, sp.maxLines || 4, sp.minSize || 26);
      const lh = f.size * (pt.rtl ? 1.45 : 1.28);
      f.lines.forEach((ln, i) => out.push({ text: ln, rtl: pt.rtl, size: f.size, lh, weight: sp.weight, color: sp.color, center: sp.center, gapAfter: i === f.lines.length - 1 ? (sp.gap ?? 12) : 0 }));
    }
  }
  return out;
}
function drawPanelText(ctx, lines, L, R, top, t, start, k) {
  let y = top;
  lines.forEach((ln, i) => {
    const a = t == null ? 1 : easeQuint((t - start - i * 0.1) / 0.9);
    const dy = (1 - a) * 22;
    const x = ln.center ? (L + R) / 2 : ln.rtl ? R : L;
    drawLines(ctx, [ln.text], x, y + dy, ln.size, ln.lh, ln.center ? 'center' : ln.rtl ? 'right' : 'left', ln.color, { alpha: a * k, rtl: ln.rtl, weight: ln.weight, shadow: false });
    y += ln.lh + ln.gapAfter;
  });
}
function panelTemplate(ctx, s, t, hasMedia, specs) {
  const M = 64, L = M, R = W - M, pad = 46;
  const k = exitK(s, t);
  if (hasMedia) vGradient(ctx, H * 0.42, H, navyA(0), navyA(0.9 * k), navyA(0.5 * k));
  const lines = panelLines(ctx, s, specs, R - L - pad * 2);
  if (!lines.length) return;
  const textH = lines.reduce((a, l) => a + l.lh + l.gapAfter, 0) - lines[lines.length - 1].gapAfter;
  const h = textH + pad * 2 - 10, bottom = SAFE_BOTTOM - 10, y = bottom - h;
  guideLines(ctx, L, R, bottom + 28, (t == null ? 1 : easeQuint((t - 0.05) / 0.8)) * k);
  panel(ctx, L, y, R - L, h, (t == null ? 1 : easeQuint((t - 0.12) / 0.6)) * k);
  drawPanelText(ctx, lines, L + pad, R - pad, y + pad - 14, t, 0.42, k);
  handleLine(ctx, s, anim(t, 0.9) * k);
}

// ---------- templates ----------
const T = {};

T.cover = (ctx, s, t, assets, hasMedia) => {
  if (hasMedia) {
    vGradient(ctx, 0, H * 0.32, navyA(0.55), navyA(0));
    vGradient(ctx, H * 0.33, H, navyA(0), navyA(0.96), navyA(0.72));
  }
  // part of the brand element across the top right, cropped by the frame
  brandElement(ctx, assets, { cx: W * 0.7, cy: SAFE_TOP + 150 * K, w: 1450 * K, alpha: (hasMedia ? 0.5 : 0.75) * anim(t, 0.1) });

  const items = [
    { en: (s.kickerEN || '').toUpperCase(), ar: s.kickerAR, weight: 600, size: 32, color: P.accent, tracking: 4, maxLines: 1, after: 22 },
    { en: s.titleEN, ar: s.titleAR, weight: 700, size: 78, color: P.title, maxLines: 3, minSize: 52, after: 4 },
    { rule: true, gap: 56 },
    { en: s.subEN, ar: s.subAR, weight: 500, size: 36, color: P.nameColor, maxLines: 2, after: 0 },
  ].filter((it) => it.rule || it.en || it.ar);
  const maxW = W - 180;
  const h = measureStacked(ctx, s, items, maxW);
  stackedCentered(ctx, s, items, SAFE_BOTTOM - h, maxW, (i) => anim(t, 0.35 + i * 0.15));
  handleLine(ctx, s, anim(t, 1.0));
};

T.speaker = (ctx, s, t, assets, hasMedia) => {
  panelTemplate(ctx, s, t, hasMedia, [
    { ar: s.nameAR, en: s.nameEN, weight: 700, size: 46, color: P.nameColor, maxLines: 2, gap: 4 },
    { ar: s.roleAR, en: s.roleEN, weight: 500, size: 32, color: P.title, maxLines: 2, gap: 6 },
    { ar: s.textAR, en: s.textEN, weight: 500, size: 34, color: P.title, maxLines: 3, gap: 8 },
  ]);
};

T.caption = (ctx, s, t, assets, hasMedia) => {
  panelTemplate(ctx, s, t, hasMedia, [
    { ar: s.kickerAR, en: s.kickerEN, weight: 700, size: 40, color: P.nameColor, maxLines: 2, gap: 18, center: true },
    { ar: s.textAR, en: s.textEN, weight: 500, size: 38, color: P.title, maxLines: 5, gap: 18 },
  ]);
};

T.quote = (ctx, s, t, assets, hasMedia) => {
  if (hasMedia) vGradient(ctx, H * 0.36, H, navyA(0), navyA(0.55));
  const items = [
    { en: s.textEN, ar: s.textAR, weight: 700, size: 54, color: P.nameColor, maxLines: 5, minSize: 36, after: 10 },
    { rule: true, gap: 44 },
    { en: s.nameEN, ar: s.nameAR, weight: 600, size: 32, color: P.title, maxLines: 1, after: 2 },
    { en: s.roleEN, ar: s.roleAR, weight: 400, size: 28, color: P.accent, maxLines: 2, after: 0 },
  ].filter((it) => it.rule || it.en || it.ar);
  const maxW = W - 260;
  const h = measureStacked(ctx, s, items, maxW);
  const boxH = h + 170, boxY = SAFE_BOTTOM - boxH - 10;
  const a = anim(t, 0.2);
  ctx.save(); ctx.globalAlpha *= a;
  ctx.fillStyle = navyA(0.9);
  roundRect(ctx, 70, boxY + (1 - a) * 30, W - 140, boxH, 28); ctx.fill();
  ctx.strokeStyle = P.accent; ctx.lineWidth = 2; ctx.globalAlpha *= 0.6;
  roundRect(ctx, 86, boxY + 16 + (1 - a) * 30, W - 172, boxH - 32, 20); ctx.stroke();
  ctx.restore();
  setFont(ctx, 700, 150);
  drawLines(ctx, ['“'], W / 2, boxY - 40, 150, 150, 'center', P.accent, { alpha: a, shadow: false });
  stackedCentered(ctx, s, items, boxY + 95, maxW, (i) => anim(t, 0.45 + i * 0.15));
  handleLine(ctx, s, anim(t, 0.9));
};

T.card = (ctx, s, t, assets, hasMedia) => {
  // navy card; media (if any) shows faintly through
  ctx.fillStyle = hasMedia ? navyA(0.86) : P.bg; ctx.fillRect(0, 0, W, H);
  brandElement(ctx, assets, { cx: W * 0.8, cy: SAFE_TOP - 90 * K, w: 1100 * K, alpha: 0.7 * anim(t, 0.1) });
  brandElement(ctx, assets, { cx: W * 0.12, cy: H + 40 * K, w: 1000 * K, rot: 180, alpha: 0.45 * anim(t, 0.2) });
  const items = [
    { en: (s.kickerEN || '').toUpperCase(), ar: s.kickerAR, weight: 600, size: 32, color: P.accent, tracking: 4, maxLines: 1, after: 24 },
    { en: s.titleEN, ar: s.titleAR, weight: 700, size: 74, color: P.title, maxLines: 4, minSize: 48, after: 4 },
    { rule: true, gap: 56 },
    { en: s.textEN || s.subEN, ar: s.textAR || s.subAR, weight: 500, size: 38, color: P.nameColor, maxLines: 5, minSize: 28, after: 0 },
  ].filter((it) => it.rule || it.en || it.ar);
  const maxW = W - 200;
  const h = measureStacked(ctx, s, items, maxW);
  const top = Math.max(SAFE_TOP + 60 * K, (SAFE_TOP + SAFE_BOTTOM - h) / 2);
  stackedCentered(ctx, s, items, top, maxW, (i) => anim(t, 0.35 + i * 0.15));
  handleLine(ctx, s, anim(t, 0.9));
};

T.plain = (ctx, s, t, assets) => {
  handleLine(ctx, s, anim(t, 0.5));
};


// ---------- Instagram basic (v2.6) ----------
// Looks like text typed in Instagram itself: the Classic font with the white "background" boxes, one box per line,
// Arabic and English as separate blocks, kept inside the safe zone. No gradients, no titles, no animation.
const IG_EN = 'system-ui, -apple-system, "SF Pro Text", "Helvetica Neue", Arial, sans-serif';
const IG_AR = '"SF Arabic", "Geeza Pro", system-ui, -apple-system, sans-serif';
function igBlock(ctx, text, rtl, size, maxW) {
  ctx.font = `500 ${size}px ${rtl ? IG_AR : IG_EN}`;
  const out = [];
  for (const para of String(text || '').split('\n')) { const p = para.trim(); if (p) out.push(...wrap(ctx, p, maxW)); }
  return out;
}
function igDraw(ctx, lines, rtl, size, topY) {
  const lh = Math.round(size * 1.32), padX = Math.round(size * 0.32);
  ctx.font = `500 ${size}px ${rtl ? IG_AR : IG_EN}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = rtl ? 'rtl' : 'ltr';
  lines.forEach((ln, i) => {
    const w = ctx.measureText(ln).width + padX * 2, y = topY + i * lh;
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(Math.round((W - w) / 2), y, Math.round(w), lh + 1);
  });
  ctx.fillStyle = '#000000';
  lines.forEach((ln, i) => ctx.fillText(ln, W / 2, topY + i * lh + lh / 2 + (rtl ? 2 : 1)));
  ctx.direction = 'ltr';
  return lines.length * lh;
}
function igLayout(ctx, s) {
  const ar = s.lang !== 'en' ? String(s.textAR || s.titleAR || '') : '', en = s.lang !== 'ar' ? String(s.textEN || s.titleEN || '') : '';
  const maxW = W - 220;
  for (let size = 54; size >= 36; size -= 3) {
    const A = ar ? igBlock(ctx, ar, true, size, maxW) : [], E = en ? igBlock(ctx, en, false, size, maxW) : [];
    const lh = Math.round(size * 1.32), gap = A.length && E.length ? Math.round(size * 0.7) : 0;
    const h = (A.length + E.length) * lh + gap;
    if (h <= (SAFE_BOTTOM - SAFE_TOP) * 0.5 || size <= 36) return { A, E, size, lh, gap, h };
  }
}
function igBasic(ctx, s, assets, t) {
  const L = igLayout(ctx, s);
  const a = t == null || !s.dur ? 1 : Math.min(ease(t / 1), ease((s.dur - t) / 1));
  if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  const top = SAFE_BOTTOM - 70 * K - L.h + (1 - a) * 30;
  let y = top;
  if (L.A.length) y += igDraw(ctx, L.A, true, L.size, y) + L.gap;
  if (L.E.length) igDraw(ctx, L.E, false, L.size, y);
  if (P.logo) {
    const img = assets?.discWhiteText || assets?.white;
    if (img) {
      const w = 120 * K, h = w * img.height / img.width;
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 12;
      ctx.drawImage(img, W - 70 - w, SAFE_TOP + 24, w, h); ctx.restore();
    }
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// ---------- entry ----------
// slide: { template, lang, ...texts, view }  media: <img>|<video>|null  t: seconds or null (still)
export const MIN_ANIM_DUR = 5;
export function renderFrame(ctx, slide, media, assets, t = null, { safeGuides = false, transparent = false } = {}) {
  setFormat(slide.format);
  setLook(slide.look);
  if (ctx.canvas.height !== H) ctx.canvas.height = H;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (transparent) ctx.clearRect(0, 0, W, H); else { ctx.fillStyle = P.bg; ctx.fillRect(0, 0, W, H); }
  // An overlay is laid over footage later, so it keeps the shading meant for footage.
  MEDIA = transparent ? null : media; VIEW = slide.view;
  if (FILTER_OK == null) FILTER_OK = 'filter' in ctx && (() => { ctx.filter = 'blur(2px)'; const ok = ctx.filter === 'blur(2px)'; ctx.filter = 'none'; return ok; })();
  const hasMedia = transparent || drawMedia(ctx, media, slide.view);
  // Animate only clips of 5 s or more (1 s in, 3 s visible, 1 s out); shorter ones show the text still.
  // slide.noAnim: the animation switch is off for this story (or for the whole event).
  if (t != null && (slide.noAnim || !(slide.dur >= MIN_ANIM_DUR))) t = null;
  if (P.ig && slide.template !== 'plain') igBasic(ctx, slide, assets, t);
  else if (!P.ig) (T[slide.template] || T.caption)(ctx, slide, t, assets, hasMedia);
  if (safeGuides) {
    ctx.fillStyle = 'rgba(255,60,60,0.18)';
    ctx.fillRect(0, 0, W, SAFE_TOP); ctx.fillRect(0, SAFE_BOTTOM, W, H - SAFE_BOTTOM);
  }
  ctx.restore();
}
