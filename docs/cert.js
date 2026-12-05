// TBZ PR Portal: certificate renderer.
// One locked layout, two frames: "school" (TBZ internal: navy, gold, brand pattern) and "official" (QF standard: white, QF green).
// A4 landscape, no border. Two print modes:
//   school: exactly A4; nothing printed in the outer 5 mm (the pattern fades out), text stays 14 mm inside.
//   shop:   A4 + 3 mm bleed + crop marks, for a print company to trim.
// Pure drawing: no DOM except the canvases it is given or makes.

import { BRAND, FONT } from './render.js';

export const TRIM = { w: 297, h: 210 };      // mm
export const BLEED = 3, SLUG = 7, SAFE = 14;  // mm
export const QF_GREEN = '#004438';
const PALE = '#E8DFCC';                       // pattern lines, as in the 2026-27 template

// Kinds of certificate. Wording is a starting point; every field can be changed per campaign and per person.
export const CERT_TYPES = {
  appreciation: { label: 'Appreciation', frame: 'school', titleEN: 'Certificate of Appreciation', titleAR: 'شهادة تقدير', leadEN: 'is awarded to', leadAR: 'تُمنح إلى', reasonEN: 'in recognition of', reasonAR: 'وذلك تقديراً' },
  kafu: { label: 'Kafu', frame: 'school', hero: true, titleEN: 'Kafu', titleAR: 'كفو', leadEN: 'Kafu Certificate is awarded to', leadAR: 'تُمنح شهادة كفو إلى', reasonEN: 'for', reasonAR: 'وذلك', phraseAR: 'كفو عليك', phraseEN: '' },
  akhlaquna: { label: 'Akhlaquna', frame: 'school', hero: true, titleEN: 'Akhlaquna', titleAR: 'أخلاقنا', leadEN: 'Akhlaquna Award is presented to', leadAR: 'تُمنح جائزة أخلاقنا إلى', reasonEN: 'for', reasonAR: 'وذلك' },
  excellence: { label: 'Academic excellence', frame: 'school', titleEN: 'Certificate of Academic Excellence', titleAR: 'شهادة التميّز الأكاديمي', leadEN: 'is awarded to', leadAR: 'تُمنح إلى', reasonEN: 'for', reasonAR: 'وذلك' },
  achievement: { label: 'Achievement / winner', frame: 'school', titleEN: 'Certificate of Achievement', titleAR: 'شهادة إنجاز', leadEN: 'is awarded to', leadAR: 'تُمنح إلى', reasonEN: 'for', reasonAR: 'وذلك' },
  participation: { label: 'Participation', frame: 'school', titleEN: 'Certificate of Participation', titleAR: 'شهادة مشاركة', leadEN: 'is awarded to', leadAR: 'تُمنح إلى', reasonEN: 'for taking part in', reasonAR: 'وذلك لمشاركته في' },
  parent: { label: 'Parent appreciation', frame: 'school', titleEN: 'Certificate of Appreciation', titleAR: 'شهادة شكر وتقدير', leadEN: 'is presented to', leadAR: 'تُقدَّم إلى', reasonEN: 'in appreciation of', reasonAR: 'تقديراً' },
  completion: { label: 'Completion', frame: 'official', titleEN: 'Certificate of Completion', titleAR: 'شهادة إتمام', leadEN: 'This is to certify that', leadAR: 'نشهد بأن', reasonEN: 'has successfully completed', reasonAR: 'قد أتمّ بنجاح' },
  partner: { label: 'Partner / external thanks', frame: 'official', titleEN: 'Certificate of Appreciation', titleAR: 'شهادة تقدير', leadEN: 'is granted to', leadAR: 'تُمنح إلى', reasonEN: 'in appreciation of', reasonAR: 'تقديراً' },
  custom: { label: 'Other', frame: 'school', titleEN: 'Certificate', titleAR: 'شهادة', leadEN: 'is awarded to', leadAR: 'تُمنح إلى', reasonEN: 'for', reasonAR: 'وذلك' },
};

const font = (w, mm, s) => `${w} ${Math.round(mm * s)}px ${FONT}`;
function fit(ctx, text, maxW, mm, w, s, minMm = mm * 0.55) {
  let size = mm;
  ctx.font = font(w, size, s);
  while (size > minMm && ctx.measureText(text).width > maxW * s) { /* maxW in mm */ size -= 0.25; ctx.font = font(w, size, s); }
  return size;
}
function wrapLines(ctx, text, maxW) {
  const words = String(text || '').split(/\s+/).filter(Boolean); const lines = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (line && ctx.measureText(t).width > maxW) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  return lines;
}
// Deterministic random, so every copy of the pattern is identical.
function rng(seed) { let x = seed >>> 0; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }

// The TBZ pattern: large outlined triangles and circles in a pale gold line (from the 2026-27 appreciation design).
function drawPattern(ctx, s, x0, y0, w, h) {
  const r = rng(26_27);
  ctx.save(); ctx.strokeStyle = PALE; ctx.lineWidth = 0.45 * s; ctx.lineJoin = 'round';
  const tri = (cx, cy, size, up = true) => {
    const hh = size * 0.866; const d = up ? 1 : -1;
    ctx.beginPath(); ctx.moveTo((cx) * s, (cy - d * hh / 2) * s); ctx.lineTo((cx - size / 2) * s, (cy + d * hh / 2) * s); ctx.lineTo((cx + size / 2) * s, (cy + d * hh / 2) * s); ctx.closePath(); ctx.stroke();
  };
  for (let i = 0; i < 12; i++) tri(x0 + r() * w, y0 + r() * h, 50 + r() * 110, r() > 0.35);
  for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc((x0 + r() * w) * s, (y0 + r() * h) * s, (8 + r() * 14) * s, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore();
}
// Brand accents kept from the school templates: a turquoise circle and a yellow triangle, inside the safe area.
function drawAccents(ctx, s, ox, oy) {
  ctx.save(); ctx.lineWidth = 0.7 * s;
  ctx.strokeStyle = BRAND.turquoise; ctx.beginPath(); ctx.arc((ox + 22) * s, (oy + 188) * s, 6 * s, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = BRAND.yellow; ctx.beginPath(); ctx.moveTo((ox + 268) * s, (oy + 176) * s); ctx.lineTo((ox + 283) * s, (oy + 176) * s); ctx.lineTo((ox + 275.5) * s, (oy + 189) * s); ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = BRAND.turquoise; ctx.beginPath(); ctx.arc((ox + 281) * s, (oy + 191) * s, 4.5 * s, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

function cropMarks(ctx, s, ox, oy) {
  ctx.save(); ctx.strokeStyle = '#000'; ctx.lineWidth = Math.max(1, 0.1 * s);
  const L = 5, G = BLEED + 0.5; const xs = [ox, ox + TRIM.w], ys = [oy, oy + TRIM.h];
  for (const x of xs) for (const y of ys) {
    const dx = x === ox ? -1 : 1, dy = y === oy ? -1 : 1;
    ctx.beginPath(); ctx.moveTo((x + dx * G) * s, y * s); ctx.lineTo((x + dx * (G + L)) * s, y * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x * s, (y + dy * G) * s); ctx.lineTo(x * s, (y + dy * (G + L)) * s); ctx.stroke();
  }
  ctx.restore();
}

// Page size for a print mode, in mm.
export function pageSize(mode) {
  return mode === 'shop' ? { w: TRIM.w + 2 * (BLEED + SLUG), h: TRIM.h + 2 * (BLEED + SLUG), off: BLEED + SLUG } : { w: TRIM.w, h: TRIM.h, off: 0 };
}

// c: the certificate's text and signers. assets: { lockup, disc, qf } images. pxPerMm: resolution (300 dpi = 11.811).
export function drawCertificate(canvas, c, assets, { mode = 'school', pxPerMm = 11.811 } = {}) {
  const P = pageSize(mode); const s = pxPerMm;
  canvas.width = Math.round(P.w * s); canvas.height = Math.round(P.h * s);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const ox = P.off, oy = P.off; // trim origin
  const official = c.frame === 'official';
  const ink = official ? QF_GREEN : BRAND.navy, accent = official ? QF_GREEN : BRAND.gold, soft = official ? '#5c6b67' : BRAND.gray;

  // ---- background ----
  if (!official) {
    const pat = document.createElement('canvas'); pat.width = canvas.width; pat.height = canvas.height;
    const pc = pat.getContext('2d');
    const bx = mode === 'shop' ? ox - BLEED : ox, by = mode === 'shop' ? oy - BLEED : oy;
    const bw = TRIM.w + (mode === 'shop' ? 2 * BLEED : 0), bh = TRIM.h + (mode === 'shop' ? 2 * BLEED : 0);
    pc.save(); pc.beginPath(); pc.rect(bx * s, by * s, bw * s, bh * s); pc.clip(); drawPattern(pc, s, bx - 20, by - 20, bw + 40, bh + 40); pc.restore();
    if (mode !== 'shop') { // fade to white before the edge, so a printer's unprinted margin never cuts a line
      pc.globalCompositeOperation = 'destination-out';
      const F = 9 * s, W = canvas.width, H = canvas.height;
      for (const [x, y, w, h, x1, y1, x2, y2] of [[0, 0, W, F, 0, 0, 0, F], [0, H - F, W, F, 0, H, 0, H - F], [0, 0, F, H, 0, 0, F, 0], [W - F, 0, F, H, W, 0, W - F, 0]]) {
        const g = pc.createLinearGradient(x1, y1, x2, y2); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.55, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        pc.fillStyle = g; pc.fillRect(x, y, w, h);
      }
    }
    ctx.drawImage(pat, 0, 0);
    drawAccents(ctx, s, ox, oy);
  }
  if (mode === 'shop') cropMarks(ctx, s, ox, oy);

  // ---- header: logos ----
  const X = (mm) => (ox + mm) * s, Y = (mm) => (oy + mm) * s;
  if (official) {
    if (assets.qf) { const h = 24, w = h * assets.qf.width / assets.qf.height; ctx.drawImage(assets.qf, X(SAFE), Y(SAFE), w * s, h * s); }
    if (assets.disc) { const d = 22; ctx.drawImage(assets.disc, X(TRIM.w - SAFE - d), Y(SAFE + 1), d * s, d * s); }
  } else if (assets.lockup) {
    const h = 36, w = h * assets.lockup.width / assets.lockup.height; ctx.drawImage(assets.lockup, X(SAFE), Y(SAFE - 2), w * s, h * s);
  }

  // ---- text ----
  const lang = c.lang || 'both';
  const L = official ? 70 : SAFE + 4, R = TRIM.w - SAFE - 4;     // text column (official: right of the QF logo, as in the QF template)
  const mid = (L + R) / 2, half = (R - L) / 2 - 6, full = R - L;
  // Both languages: English left, Arabic right. One language: centred.
  const pair = (y, en, ar, mm, w, color, { maxW } = {}) => {
    ctx.fillStyle = color; ctx.textBaseline = 'alphabetic';
    if (lang === 'both') {
      if (en && ar) {
        ctx.direction = 'ltr'; ctx.textAlign = 'left'; fit(ctx, en, maxW || half, mm, w, s); ctx.fillText(en, X(L), Y(y));
        ctx.direction = 'rtl'; ctx.textAlign = 'right'; fit(ctx, ar, maxW || half, mm * 1.08, w, s); ctx.fillText(ar, X(R), Y(y));
      } else if (en || ar) { // only one filled: centre it
        ctx.direction = ar ? 'rtl' : 'ltr'; ctx.textAlign = 'center'; fit(ctx, en || ar, full, mm, w, s); ctx.fillText(en || ar, X(mid), Y(y));
      }
    } else {
      const t = lang === 'ar' ? ar : en; if (!t) return;
      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr'; ctx.textAlign = 'center'; fit(ctx, t, full, mm * (lang === 'ar' ? 1.08 : 1), w, s); ctx.fillText(t, X(mid), Y(y));
    }
  };
  // Paragraph in each language, wrapped. Returns height used (mm).
  const para = (y, en, ar, mm, color, maxLines = 3) => {
    ctx.fillStyle = color; const lh = mm * 1.45; let used = 0;
    const one = (t, align, dir, x, maxW) => {
      ctx.direction = dir; ctx.textAlign = align; let size = mm, lines;
      do { ctx.font = font(500, size, s); lines = wrapLines(ctx, t, maxW * s); size -= 0.25; } while (lines.length > maxLines && size > mm * 0.7);
      lines.slice(0, maxLines).forEach((ln, i) => ctx.fillText(ln, X(x), Y(y + i * lh)));
      return Math.min(lines.length, maxLines) * lh;
    };
    if (lang === 'both' && en && ar) used = Math.max(one(en, 'left', 'ltr', L, half), one(ar, 'right', 'rtl', R, half));
    else { const t = lang === 'ar' ? ar : lang === 'en' ? en : en || ar; if (t) used = one(t, 'center', /[؀-ۿ]/.test(t) ? 'rtl' : 'ltr', mid, full * 0.8); }
    return used;
  };

  // Measure the middle block, then centre it between header and footer.
  const has = (a, b) => (lang === 'en' ? !!a : lang === 'ar' ? !!b : !!(a || b));
  const blocks = [];
  blocks.push(['title', c.hero ? 24 : 17]);
  if (has(c.occasionEN, c.occasionAR)) blocks.push(['occasion', 10]);
  blocks.push(['lead', 12]);
  blocks.push(['name', 16]);
  if (has(c.lineEN, c.lineAR)) blocks.push(['line', 11]);
  if (has(c.positionEN, c.positionAR)) blocks.push(['position', 15]);
  if (has(c.reasonEN, c.reasonAR)) blocks.push(['reason', 24]);
  if (has(c.phraseEN, c.phraseAR)) blocks.push(['phrase', 16]);
  const top = official ? 50 : 54, bottom = 166;
  const total = blocks.reduce((n, b) => n + b[1], 0);
  const k = Math.min(1, (bottom - top) / total); // a full certificate shrinks a little to fit
  let y = top + Math.max(0, (bottom - top - total * k) / 2) + 12 * k;
  const tc = official ? QF_GREEN : BRAND.navy;
  for (const [key, h] of blocks) {
    if (key === 'title') {
      if (c.hero) { // e.g. "Kafu   كفو": one centred line in gold, as in the Kafu certificate
        const t = lang === 'en' ? c.titleEN : lang === 'ar' ? c.titleAR : [c.titleEN, c.titleAR].filter(Boolean).join('     ');
        ctx.fillStyle = official ? QF_GREEN : BRAND.gold; ctx.direction = 'ltr'; ctx.textAlign = 'center'; fit(ctx, t, full, 16 * k, 700, s); ctx.fillText(t, X(mid), Y(y + 4 * k));
      } else pair(y, c.titleEN, c.titleAR, (official ? 7.6 : 8.4) * k, official ? 500 : 700, tc);
    }
    if (key === 'occasion') pair(y, c.occasionEN, c.occasionAR, 5 * k, 500, accent);
    if (key === 'lead') pair(y, c.leadEN, c.leadAR, (c.hero ? 4.8 : 4.3) * k, c.hero ? 700 : 400, c.hero ? tc : soft);
    if (key === 'name') pair(y + 2 * k, c.nameEN, c.nameAR, 9.5 * k, 700, official ? QF_GREEN : BRAND.gold);
    if (key === 'line') pair(y, c.lineEN, c.lineAR, 4.6 * k, 500, ink);
    if (key === 'position') { // centred badge, both languages on one line
      const t = lang === 'en' ? c.positionEN : lang === 'ar' ? c.positionAR : [c.positionEN, c.positionAR].filter(Boolean).join('  ·  ');
      const fs = 4.8 * k; ctx.font = font(700, fs, s); ctx.direction = 'ltr'; ctx.textAlign = 'center';
      const w = Math.min(full, ctx.measureText(t).width / s + 18);
      ctx.fillStyle = official ? QF_GREEN : BRAND.navy; const bh = fs * 1.9, by = y - fs * 1.25;
      ctx.beginPath(); ctx.roundRect(X(mid - w / 2), Y(by), w * s, bh * s, (bh / 2) * s); ctx.fill();
      ctx.fillStyle = '#fff'; fit(ctx, t, w - 10, fs, 700, s); ctx.fillText(t, X(mid), Y(y));
    }
    if (key === 'reason') {
      const en = [c.reasonLeadEN, c.reasonEN].filter(Boolean).join(' '), ar = [c.reasonLeadAR, c.reasonAR].filter(Boolean).join(' ');
      para(y, en, ar, 4.6 * k, ink, 3);
    }
    if (key === 'phrase') pair(y + 3 * k, c.phraseEN, c.phraseAR, 10 * k, 700, official ? QF_GREEN : BRAND.gold);
    y += h * k;
  }

  // ---- footer: date and serial (left), signers (right) ----
  const fy = 190;
  ctx.fillStyle = ink; ctx.direction = 'ltr'; ctx.textAlign = 'left';
  ctx.font = font(700, 4.8, s); ctx.fillText(lang === 'ar' ? '' : 'Date', X(SAFE + (official ? 56 : 18)), Y(fy - 7));
  ctx.font = font(700, 5.1, s); ctx.direction = 'rtl'; ctx.textAlign = 'right'; if (lang !== 'en') ctx.fillText('التاريخ', X(SAFE + (official ? 56 : 18) + 50), Y(fy - 7));
  ctx.direction = 'ltr'; ctx.textAlign = 'left'; ctx.fillStyle = accent; ctx.font = font(500, 5, s); ctx.fillText(c.date || '', X(SAFE + (official ? 56 : 18)), Y(fy));
  ctx.fillStyle = '#9aa0a6'; ctx.font = font(400, 3, s);
  if (c.serial) ctx.fillText(`No. ${c.serial}`, X(SAFE + (official ? 56 : 18)), Y(fy + 5));
  if (official) { ctx.fillText('qf.org.qa', X(SAFE), Y(fy + 5)); }

  const signers = (c.signers || []).slice(0, 2);
  let sx = official ? R : R - 16; // signer blocks go right to left (school frame: clear of the corner accents)
  for (const g of signers.slice().reverse()) {
    const w = signers.length > 1 ? 84 : 96; const cx = sx - w / 2;
    if (g.img) { const ih = 19, iw = Math.min(56, ih * g.img.width / g.img.height); ctx.drawImage(g.img, X(cx - iw / 2), Y(fy - 31), iw * s, ih * s); }
    ctx.strokeStyle = accent; ctx.lineWidth = 0.35 * s;
    if (lang === 'both') { ctx.beginPath(); ctx.moveTo(X(cx), Y(fy - 10)); ctx.lineTo(X(cx), Y(fy + 3)); ctx.stroke(); }
    const lines = (en, ar, mm, w2, col, dy) => {
      ctx.fillStyle = col;
      if (lang !== 'ar' && en) { ctx.direction = 'ltr'; ctx.textAlign = lang === 'both' ? 'right' : 'center'; fit(ctx, en, lang === 'both' ? w / 2 - 3 : w, mm, w2, s); ctx.fillText(en, X(lang === 'both' ? cx - 3 : cx), Y(fy + dy)); }
      if (lang !== 'en' && ar) { ctx.direction = 'rtl'; ctx.textAlign = lang === 'both' ? 'left' : 'center'; fit(ctx, ar, lang === 'both' ? w / 2 - 3 : w, mm * 1.08, w2, s); ctx.fillText(ar, X(lang === 'both' ? cx + 3 : cx), Y(fy + dy)); }
    };
    lines(g.nameEN, g.nameAR, 4.2, 700, ink, -4.5);
    lines(g.titleEN, g.titleAR, 3.7, 500, accent, 2);
    sx -= w + 6;
  }
  ctx.direction = 'ltr';
  return canvas;
}

// ---------- a small PDF writer: one full-page JPEG per page ----------
export async function canvasToJpeg(canvas, q = 0.92) {
  const b = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));
  return new Uint8Array(await b.arrayBuffer());
}
export function makePDF(pages, wMm, hMm, title = 'Certificates') {
  const W = (wMm / 25.4) * 72, H = (hMm / 25.4) * 72;
  const enc = new TextEncoder(); const parts = []; const offs = []; let len = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body, stream) => { offs[n] = len; push(`${n} 0 obj\n${body}\n`); if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); } push('endobj\n'); };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = pages.length; const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  const t = String(title).replace(/[()\\]/g, '');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
  pages.forEach((p, i) => {
    const pg = 3 + i * 3, ct = pg + 1, im = pg + 2;
    const cs = enc.encode(`q ${W.toFixed(2)} 0 0 ${H.toFixed(2)} 0 0 cm /Im0 Do Q`);
    obj(pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W.toFixed(2)} ${H.toFixed(2)}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>`);
    obj(ct, `<< /Length ${cs.length} >>`, cs);
    obj(im, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
  });
  const info = 3 + n * 3;
  obj(info, `<< /Title (${t}) /Producer (TBZ PR Portal) >>`);
  const xref = len;
  push(`xref\n0 ${info + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= info; i++) push(String(offs[i]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${info + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
