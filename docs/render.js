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
  { id: 'nd-state', name: 'National Day: State', note: 'Committee guide colours (fill in from the guide).', dark: true,
    bg: '#8A1538', accent: '#FFFFFF', title: '#FFFFFF', nameColor: '#FFFFFF', scrim: '#5E0E26' },
];
const hexRgb = (h) => { const n = parseInt(String(h || '#002554').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
let P = null;
export function setLook(look) {
  const l = look || LOOKS[0];
  P = { ...l, scrim: hexRgb(l.scrim || l.bg) };
}
setLook(LOOKS[0]);

export const FONT = '"QF", "Geeza Pro", "SF Arabic", system-ui, -apple-system, sans-serif';

export const TEMPLATES = {
  cover:   { label: 'Cover',    hint: 'Opening slide: event title, date, logo' },
  speaker: { label: 'Speaker',  hint: 'Name + role lower third' },
  caption: { label: 'Caption',  hint: 'Narration line over the moment' },
  quote:   { label: 'Quote',    hint: 'Key phrase or quote in a navy box' },
  card:    { label: 'Card',     hint: 'Full navy card, no photo needed' },
  plain:   { label: 'Logo only', hint: 'Just the logo bug and handle' },
};

// ---------- helpers ----------
const ease = (x) => 1 - Math.pow(1 - Math.min(Math.max(x, 0), 1), 3);
// Progress of an entrance animation that starts at `delay` seconds and lasts `dur`.
function anim(t, delay, dur = 0.6) {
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
const logoBig = (assets) => (P.dark ? assets.discWhiteText : assets.color);

// Brand element: outline triangles + circle (TBZ graphic device), gold line art.
function brandPattern(ctx, cx, cy, size, alpha = 0.35, color = P.accent) {
  ctx.save();
  ctx.globalAlpha *= alpha; ctx.strokeStyle = color; ctx.lineWidth = 2.5;
  const tri = (x, y, s) => { ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.87, y + s * 0.5); ctx.lineTo(x - s * 0.87, y + s * 0.5); ctx.closePath(); ctx.stroke(); };
  tri(cx, cy, size); tri(cx + size * 0.75, cy + size * 0.1, size * 0.85);
  ctx.beginPath(); ctx.arc(cx, cy + size * 0.15, size * 0.42, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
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
  const ox = (W - dw) / 2 + ((dw - W) / 2) * (view.x || 0);
  const oy = (H - dh) / 2 + ((dh - H) / 2) * (view.y || 0);
  ctx.drawImage(media, ox, oy, dw, dh);
  return true;
}

function logoBug(ctx, assets, a) {
  drawImageFit(ctx, assets.disc, 72, SAFE_TOP - 20 * K, 128 * K, a);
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

// ---------- templates ----------
const T = {};

T.cover = (ctx, s, t, assets, hasMedia) => {
  if (hasMedia) {
    vGradient(ctx, 0, H * 0.32, navyA(0.55), navyA(0));
    vGradient(ctx, H * 0.33, H, navyA(0), navyA(0.96), navyA(0.72));
  }
  const a0 = anim(t, 0.1);
  const lh = 330 * K;
  const lw = logoBig(assets) ? logoBig(assets).width * lh / logoBig(assets).height : 0;
  drawImageFit(ctx, logoBig(assets), (W - lw) / 2, SAFE_TOP - 10 * K + (1 - a0) * -20, lh, a0);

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
  brandPattern(ctx, W - 40, H - 120 * K, 150 * K, 0.25 * anim(t, 0.6));
};

T.speaker = (ctx, s, t, assets, hasMedia) => {
  if (hasMedia) vGradient(ctx, H * 0.52, H, navyA(0), navyA(0.95), navyA(0.7));
  logoBug(ctx, assets, anim(t, 0.1));
  bilingualBlock(ctx, s, [
    { en: s.nameEN, ar: s.nameAR, weight: 700, size: 56, color: P.nameColor, maxLines: 2, minSize: 40, after: 0 },
    { rule: true, gap: 46 },
    { en: s.roleEN, ar: s.roleAR, weight: 500, size: 34, color: P.title, maxLines: 3, minSize: 26, after: 0 },
  ], SAFE_BOTTOM, (i) => anim(t, 0.3 + i * 0.18));
  handleLine(ctx, s, anim(t, 0.9));
};

T.caption = (ctx, s, t, assets, hasMedia) => {
  if (hasMedia) vGradient(ctx, H * 0.4, H, navyA(0), navyA(0.95), navyA(0.72));
  logoBug(ctx, assets, anim(t, 0.1));
  const lang = s.lang || 'both';
  const L = 90, R = W - 90, maxW = R - L;
  // stacked full width: kicker, AR (right), EN (left)
  const blocks = [];
  if (s.kickerEN || s.kickerAR) {
    const k = lang === 'ar' ? s.kickerAR || s.kickerEN : (s.kickerEN || '').toUpperCase() || s.kickerAR;
    blocks.push({ text: k, weight: 600, size: 30, color: P.accent, rtl: isArabic(k), tracking: isArabic(k) ? 0 : 3, maxLines: 1, after: 18 });
    blocks.push({ rule: true });
  }
  if (lang !== 'en' && s.textAR) blocks.push({ text: s.textAR, weight: 600, size: 50, color: P.title, rtl: true, maxLines: 4, after: 16 });
  if (lang !== 'ar' && s.textEN) blocks.push({ text: s.textEN, weight: 500, size: 46, color: P.title, rtl: false, maxLines: 4, after: 0 });
  const laid = blocks.map((b) => {
    if (b.rule) return { ...b, h: 34 };
    const f = fitLines(ctx, b.text, b.weight, b.size, maxW, b.maxLines, 30);
    const lh = f.size * (b.rtl ? 1.42 : 1.24);
    return { ...b, f, lh, h: f.lines.length * lh + b.after };
  });
  let y = SAFE_BOTTOM - laid.reduce((t2, b) => t2 + b.h, 0);
  laid.forEach((b, i) => {
    const ai = anim(t, 0.3 + i * 0.15); const dy = (1 - ai) * 24;
    if (b.rule) { rule(ctx, b.rtl ? R - 120 * ai : L, b.rtl ? R : L + 120 * ai, y + 12, P.accent, 3); y += b.h; return; }
    drawLines(ctx, b.f.lines, b.rtl ? R : L, y + dy, b.f.size, b.lh, b.rtl ? 'right' : 'left', b.color, { alpha: ai, rtl: b.rtl, tracking: b.tracking || 0, weight: b.weight });
    y += b.h;
  });
  handleLine(ctx, s, anim(t, 0.9));
};

T.quote = (ctx, s, t, assets, hasMedia) => {
  if (hasMedia) vGradient(ctx, H * 0.36, H, navyA(0), navyA(0.55));
  logoBug(ctx, assets, anim(t, 0.1));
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
  brandPattern(ctx, W - 60, H * 0.22, 260 * K, 0.22 * anim(t, 0.2));
  brandPattern(ctx, 80, H - 260 * K, 200 * K, 0.18 * anim(t, 0.3));
  const a0 = anim(t, 0.1);
  const lh = 300 * K;
  const lw = logoBig(assets) ? logoBig(assets).width * lh / logoBig(assets).height : 0;
  drawImageFit(ctx, logoBig(assets), (W - lw) / 2, SAFE_TOP + 20 * K, lh, a0);
  const items = [
    { en: (s.kickerEN || '').toUpperCase(), ar: s.kickerAR, weight: 600, size: 32, color: P.accent, tracking: 4, maxLines: 1, after: 24 },
    { en: s.titleEN, ar: s.titleAR, weight: 700, size: 74, color: P.title, maxLines: 4, minSize: 48, after: 4 },
    { rule: true, gap: 56 },
    { en: s.textEN || s.subEN, ar: s.textAR || s.subAR, weight: 500, size: 38, color: P.nameColor, maxLines: 5, minSize: 28, after: 0 },
  ].filter((it) => it.rule || it.en || it.ar);
  const maxW = W - 200;
  const h = measureStacked(ctx, s, items, maxW);
  const top = Math.max(SAFE_TOP + lh + 80 * K, (SAFE_TOP + lh + 40 + SAFE_BOTTOM - h) / 2 + 40 * K);
  stackedCentered(ctx, s, items, top, maxW, (i) => anim(t, 0.35 + i * 0.15));
  handleLine(ctx, s, anim(t, 0.9));
};

T.plain = (ctx, s, t, assets) => {
  logoBug(ctx, assets, anim(t, 0.1));
  handleLine(ctx, s, anim(t, 0.5));
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// ---------- entry ----------
// slide: { template, lang, ...texts, view }  media: <img>|<video>|null  t: seconds or null (still)
export function renderFrame(ctx, slide, media, assets, t = null, { safeGuides = false } = {}) {
  setFormat(slide.format);
  setLook(slide.look);
  if (ctx.canvas.height !== H) ctx.canvas.height = H;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = P.bg; ctx.fillRect(0, 0, W, H);
  const hasMedia = drawMedia(ctx, media, slide.view);
  (T[slide.template] || T.caption)(ctx, slide, t, assets, hasMedia);
  if (safeGuides) {
    ctx.fillStyle = 'rgba(255,60,60,0.18)';
    ctx.fillRect(0, 0, W, SAFE_TOP); ctx.fillRect(0, SAFE_BOTTOM, W, H - SAFE_BOTTOM);
  }
  ctx.restore();
}
