// Reine Geometrie-Funktionen: Umriss, QR-Module, Magnettaschen, Exporte.
import * as THREE from 'three';
import qrcode from 'qrcode-generator';
import { zipSync, strToU8 } from 'fflate';
import { getFont, textShapes, fontVersion } from './fonts.js';

qrcode.stringToBytes = s => Array.from(new TextEncoder().encode(s));

/* ---------- Umriss ---------- */

const ARC_STEPS = 28;

/** Gibt einen gegen den Uhrzeigersinn orientierten Umriss (Array [x,y]) zurück. inset verkleinert den Umriss. */
export function outline(p, inset = 0) {
  const w = (p.type === 'circle' ? p.width : p.width) - 2 * inset;
  const h = (p.type === 'circle' ? p.width : p.height) - 2 * inset;
  const pts = [];
  if (w <= 0 || h <= 0) return pts;

  if (p.type === 'ellipse' || p.type === 'circle') {
    const a = w / 2, b = h / 2;
    const n = 160;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      pts.push([a * Math.cos(t), b * Math.sin(t)]);
    }
    return pts;
  }

  if (p.type === 'superellipse') {
    const a = w / 2, b = h / 2, e = 2 / p.exponent;
    const n = 240;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      const c = Math.cos(t), s = Math.sin(t);
      pts.push([a * Math.sign(c) * Math.pow(Math.abs(c), e), b * Math.sign(s) * Math.pow(Math.abs(s), e)]);
    }
    return pts;
  }

  // abgerundetes Rechteck mit Einzelradien: [oben-rechts, oben-links, unten-links, unten-rechts]
  let r = p.radii.slice();
  // Radien so begrenzen, dass sie auf die Seiten passen (am unverkleinerten Umriss)
  const W = p.width, H = p.height;
  const [tr, tl, bl, br] = r;
  const f = Math.min(1, W / (tl + tr || 1e-9), W / (bl + br || 1e-9), H / (tl + bl || 1e-9), H / (tr + br || 1e-9));
  r = r.map(v => Math.max(0, v * f - inset));
  const [rtr, rtl, rbl, rbr] = r;
  const corner = (cx, cy, rad, a0) => {
    if (rad < 1e-6) { pts.push([cx, cy]); return; }
    for (let i = 0; i <= ARC_STEPS; i++) {
      const a = a0 + (i / ARC_STEPS) * (Math.PI / 2);
      pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
    }
  };
  corner(w / 2 - rtr, h / 2 - rtr, rtr, 0);
  corner(-w / 2 + rtl, h / 2 - rtl, rtl, Math.PI / 2);
  corner(-w / 2 + rbl, -h / 2 + rbl, rbl, Math.PI);
  corner(w / 2 - rbr, -h / 2 + rbr, rbr, Math.PI * 1.5);
  // bei Radius 0 liegen die "Ecken" exakt auf dem Rechteck – Reihenfolge stimmt bereits
  // Korrektur: eckige Ecken müssen an der echten Ecke liegen, nicht am Mittelpunkt
  return pts.map(([x, y]) => [x, y]);
}

export function pointInPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/* ---------- QR ---------- */

const esc = s => s.replace(/([\\;,:"])/g, '\\$1');

export function wifiString(p) {
  const t = p.enc === 'nopass' ? 'nopass' : p.enc;
  let s = `WIFI:T:${t};S:${esc(p.ssid)};`;
  if (p.enc !== 'nopass') s += `P:${esc(p.password)};`;
  if (p.hidden) s += 'H:true;';
  return s + ';';
}

export function makeQR(text, ecc) {
  const qr = qrcode(0, ecc);
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const grid = [];
  for (let r = 0; r < n; r++) {
    const row = [];
    for (let c = 0; c < n; c++) row.push(qr.isDark(r, c));
    grid.push(row);
  }
  return { n, grid };
}

const frameExtra = p => (p.frame ? p.frameGap + p.frameW : 0);
const inRect = (poly, cx, cy, w, h) => [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]].every(c => pointInPoly(c, poly));

/* ---------- Texte: Überschrift (h), QR-Text (q), NFC-Text (n) ---------- */

const textCache = new Map();
function lineInfo(txt, size, fontKey, warnings) {
  const key = [txt, size, fontKey, fontVersion()].join('|');
  let v = textCache.get(key);
  if (!v) {
    try {
      const shapes = textShapes(getFont(fontKey), txt, size);
      if (!shapes.length) v = { error: 'enthält keine druckbaren Zeichen in dieser Schrift' };
      else {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const sh of shapes) for (const q of sh.getPoints(4)) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
        v = { shapes, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
      }
    } catch (e) { v = { error: `Schrift konnte nicht verarbeitet werden (${e.message})` }; }
    if (textCache.size > 80) textCache.clear();
    textCache.set(key, v);
  }
  if (v.error) { if (warnings) warnings.push(`Text „${txt}“: ${v.error}.`); return null; }
  return v;
}
export function roleText(p, role, warnings) {
  const txt = (p[`${role}Text`] || '').trim();
  return txt ? lineInfo(txt, p[`${role}Size`], p[`${role}Font`], warnings) : null;
}
/** Mehrzeiliger Block (Text, Netzwerkname, Passwort), zentriert; items[i].dy = Versatz der Zeilenmitte zur Blockmitte. */
function stackBlock(specs, warnings) {
  const lines = specs.map(sp => ({ t: lineInfo(sp.txt, sp.size, sp.font, warnings) })).filter(l => l.t);
  if (!lines.length) return null;
  const gap = 0.4 * (specs.reduce((a, sp) => a + sp.size, 0) / specs.length);
  const h = lines.reduce((a, l) => a + l.t.h, 0) + gap * (lines.length - 1);
  const w = Math.max(...lines.map(l => l.t.w));
  let y = h / 2;
  const items = lines.map(l => { const it = { t: l.t, dy: y - l.t.h / 2 }; y -= l.t.h + gap; return it; });
  return { w, h, items };
}
function qrCaption(p, warnings) {
  const specs = [];
  const q = (p.qText || '').trim();
  if (q) specs.push({ txt: q, size: p.qSize, font: p.qFont });
  if (p.showSsid && (p.ssid || '').trim()) specs.push({ txt: `WLAN: ${p.ssid.trim()}`, size: p.wSize, font: p.wFont });
  if (p.showPass && p.enc !== 'nopass' && (p.password || '').trim()) specs.push({ txt: `Passwort: ${p.password.trim()}`, size: p.wSize, font: p.wFont });
  return specs.length ? stackBlock(specs, warnings) : null;
}

/** Gemeinsame Größen: Umriss, Texte, Überschrift-Position und obere Grenze für QR/NFC. */
function context(p, warnings) {
  const poly = outline(p, p.margin);
  const th = roleText(p, 'h', warnings), tq = qrCaption(p, warnings), tn = p.nfc ? roleText(p, 'n', warnings) : null;
  let head = null;
  if (th && poly.length) {
    const x = p.hOffX || 0;
    const ymax = Math.max(...poly.map(q => q[1]));
    let yc = ymax - th.h / 2;
    for (let k = 0; k < 800 && !inRect(poly, x, yc, th.w, th.h); k++) yc -= 0.25;
    yc -= p.hOffY || 0;
    head = { x, y: yc, w: th.w, h: th.h, bottom: yc - th.h / 2 };
  }
  return { poly, th, tq, tn, head, limitTop: head ? head.bottom - p.textGap : Infinity };
}

/* QR-Gruppe: Quadrat (+Rahmen) mit Text darunter. qrX/qrY = Mittelpunkt der ganzen Gruppe. */
function qrGroup(p, hs, cap) {
  const G = 2 * hs + (cap ? p.textGap + cap.h : 0);
  const top = (p.qrY || 0) + G / 2;
  return { sqX: p.qrX || 0, sqY: top - hs, capX: p.qrX || 0, capY: cap ? top - 2 * hs - p.textGap - cap.h / 2 : 0, top, bottom: top - G };
}
function qrOk(p, hs, ctx) {
  if (!ctx.poly.length) return false;
  const g = qrGroup(p, hs, ctx.tq);
  if (!inRect(ctx.poly, g.sqX, g.sqY, 2 * hs, 2 * hs)) return false;
  if (ctx.tq && !inRect(ctx.poly, g.capX, g.capY, ctx.tq.w, ctx.tq.h)) return false;
  if (g.top > ctx.limitTop + 1e-9) return false;
  if (ctx.obstacle) {
    const b = ctx.obstacle, gp = p.textGap;
    const x0 = Math.min(g.sqX - hs, ctx.tq ? g.capX - ctx.tq.w / 2 : Infinity), x1 = Math.max(g.sqX + hs, ctx.tq ? g.capX + ctx.tq.w / 2 : -Infinity);
    const y0 = ctx.tq ? g.capY - ctx.tq.h / 2 : g.sqY - hs, y1 = g.sqY + hs;
    if (x0 < b.x1 + gp && x1 > b.x0 - gp && y0 < b.y1 + gp && y1 > b.y0 - gp) return false;
  }
  return true;
}

/** Größte Modulgröße, bei der QR (+Rahmen, +Text) mit Randabstand in den Umriss passt. */
export function fitModuleSize(p, n, ctx = context(p)) {
  if (!ctx.poly.length) return 0.1;
  const fits = ms => qrOk(p, ((n + 2 * p.quiet) * ms) / 2 + frameExtra(p), ctx);
  let lo = 0.05, hi = 5;
  if (!fits(lo)) return lo;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid; else hi = mid;
  }
  return Math.floor(lo * 100) / 100;
}

/** Schiebt die QR-Gruppe bei gleichbleibender (maximaler) Größe an den Rand (dir -1/+1, axis 'x'|'y'). */
export function shiftToEdge(p, dir, axis = 'x') {
  const n = makeQR(wifiString(p), p.ecc).n;
  const ctx = context(p);
  const base = { ...p, qrX: axis === 'x' ? 0 : p.qrX || 0, qrY: axis === 'y' ? 0 : p.qrY || 0 };
  const ms = p.autoSize ? fitModuleSize(base, n, ctx) : p.moduleSize;
  const hs = ((n + 2 * p.quiet) * ms) / 2 + frameExtra(p);
  const test = v => qrOk(axis === 'x' ? { ...p, qrX: v } : { ...p, qrY: v }, hs, ctx);
  if (!test(0)) return 0;
  let lo = 0, hi = Math.max(p.width, p.height || p.width);
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (test(dir * mid)) lo = mid; else hi = mid; }
  return dir * Math.floor(lo * 100) / 100;
}

/** Zulässiger Y-Bereich der QR-Gruppe (Mittelpunkt) bei x und Größe hs. */
function feasibleY(p, hs, ctx, x, quick = false) {
  const ys = ctx.poly.map(q => q[1]);
  const lo0 = Math.min(...ys) - 5, hi0 = Math.max(...ys) + 5;
  const ok = y => qrOk({ ...p, qrX: x, qrY: y }, hs, ctx);
  const step = 0.5;
  let first = null, last = null;
  for (let y = lo0; y <= hi0; y += step) {
    if (ok(y)) { if (first === null) first = y; last = y; if (quick) break; }
  }
  if (first === null || quick) return first === null ? null : { lo: first, hi: last };
  // Grenzen auf 0,05 mm verfeinern
  for (let d = step / 2; d >= 0.05; d /= 2) {
    if (ok(first - d)) first -= d;
    if (ok(last + d)) last += d;
  }
  return { lo: first, hi: last };
}

/**
 * Platziert die QR-Gruppe in maximaler Größe (über alle Positionen, also auch unterhalb der Überschrift)
 * mode: 'center' | 'left' | 'right' | 'top' | 'bottom'  →  { qrX, qrY }
 */
export function placeQR(p, mode, obstacle = null) {
  const n = makeQR(wifiString(p), p.ecc).n;
  const ctx = { ...context(p), obstacle };
  const hsOf = ms => ((n + 2 * p.quiet) * ms) / 2 + frameExtra(p);
  const W = p.width;
  const xsAll = [0, ...[0.1, 0.2, 0.3, 0.4].flatMap(f => [f * W, -f * W])];
  const exist = hs => xsAll.some(x => feasibleY(p, hs, ctx, x, true));
  let ms = p.moduleSize;
  if (p.autoSize) {
    let lo = 0.05, hi = Math.min(5, fitModuleSize({ ...p, qrX: 0, qrY: 0 }, n, { ...ctx, tq: null, limitTop: Infinity, obstacle: null }) + 0.01);
    if (!exist(hsOf(lo))) return obstacle ? { ...placeQR(p, mode, null), ok: false } : { qrX: 0, qrY: 0, ms: 0.05, ok: false };
    for (let k = 0; k < 13; k++) { const mid = (lo + hi) / 2; if (exist(hsOf(mid))) lo = mid; else hi = mid; }
    ms = Math.floor(lo * 100) / 100;
  }
  const hs = hsOf(ms);
  const feas = xsAll.map(x => ({ x, r: feasibleY(p, hs, ctx, x) })).filter(f => f.r);
  if (!feas.length) return obstacle ? { ...placeQR(p, mode, null), ok: false } : { qrX: 0, qrY: 0, ms: 0.05, ok: false };
  const round = v => Math.round(v * 100) / 100;
  const byX = (a, b) => a.x - b.x;
  let pick;
  if (mode === 'left') pick = [...feas].sort(byX)[0];
  else if (mode === 'right') pick = [...feas].sort(byX).at(-1);
  else pick = [...feas].sort((a, b) => Math.abs(a.x) - Math.abs(b.x))[0];
  const { x: px, r } = pick;
  if (mode === 'top') return { qrX: round(px), qrY: round(r.hi), ms };
  if (mode === 'bottom') return { qrX: round(px), qrY: round(r.lo), ms };
  const y0 = (r.lo + r.hi) / 2;
  if (mode === 'center') return { qrX: round(px), qrY: round(y0), ms };
  const dir = mode === 'left' ? -1 : 1;
  let lo = 0, hi = p.width;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (qrOk({ ...p, qrX: px + dir * mid, qrY: y0 }, hs, ctx)) lo = mid; else hi = mid; }
  return { qrX: round(px + dir * lo - dir * 0.005), qrY: round(y0), ms };
}

/** Rechteck, das Tag + Symbol + Text des NFC-Blocks belegt (für Kollisionsvermeidung). */
export function nfcBlock(p) {
  const ctx = context(p);
  const tol = p.nfcTolerance;
  const swap = p.nfcShape === 'rect' && +p.nfcRot === 90;
  const w = p.nfcShape === 'round' ? p.nfcDiameter + tol : (swap ? p.nfcHeight : p.nfcWidth) + tol;
  const h = p.nfcShape === 'round' ? p.nfcDiameter + tol : (swap ? p.nfcWidth : p.nfcHeight) + tol;
  const x = p.nfcX || 0, y = p.nfcY || 0;
  let b = { x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 };
  if (p.nfcSymbol) { const sy = contactlessSymbol(p.nfcSymSize); b = { x0: Math.min(b.x0, x - sy.w / 2), x1: Math.max(b.x1, x + sy.w / 2), y0: Math.min(b.y0, y - sy.h / 2), y1: Math.max(b.y1, y + sy.h / 2) }; }
  if (ctx.tn) b = { x0: Math.min(b.x0, x - ctx.tn.w / 2), x1: Math.max(b.x1, x + ctx.tn.w / 2), y0: Math.min(b.y0, y - h / 2 - p.textGap - ctx.tn.h), y1: b.y1 };
  return b;
}

/** NFC-Tag (+Text darunter) seitlich bis an den Rand schieben. */
export function nfcShiftToEdge(p, dir, axis = 'x') {
  const ctx = context(p);
  const tol = p.nfcTolerance;
  const swap = p.nfcShape === 'rect' && +p.nfcRot === 90;
  const w = p.nfcShape === 'round' ? p.nfcDiameter + tol : (swap ? p.nfcHeight : p.nfcWidth) + tol;
  const h = p.nfcShape === 'round' ? p.nfcDiameter + tol : (swap ? p.nfcWidth : p.nfcHeight) + tol;
  const ok = v => {
    const x = axis === 'x' ? v : p.nfcX || 0, y = axis === 'y' ? v : p.nfcY || 0;
    const pts = p.nfcShape === 'round'
      ? Array.from({ length: 24 }, (_, i) => [x + (w / 2) * Math.cos((i / 24) * 6.2832), y + (h / 2) * Math.sin((i / 24) * 6.2832)])
      : [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]];
    if (!pts.every(c => pointInPoly(c, ctx.poly))) return false;
    if (ctx.tn && !inRect(ctx.poly, x, y - h / 2 - p.textGap - ctx.tn.h / 2, ctx.tn.w, ctx.tn.h)) return false;
    return y + h / 2 <= ctx.limitTop + 1e-9;
  };
  if (!ok(0)) return 0;
  let lo = 0, hi = Math.max(p.width, p.height || p.width);
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (ok(dir * mid)) lo = mid; else hi = mid; }
  return dir * Math.floor(lo * 100) / 100;
}

/* ---------- Dreiecks-Suppen (Float32Array, 9 Werte pro Dreieck) ---------- */

function soupFromGeometry(g, dz = 0) {
  const pos = g.attributes.position;
  const idx = g.index;
  const count = idx ? idx.count : pos.count;
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const k = idx ? idx.getX(i) : i;
    out[i * 3] = pos.getX(k);
    out[i * 3 + 1] = pos.getY(k);
    out[i * 3 + 2] = pos.getZ(k) + dz;
  }
  return out;
}

function concat(arrs) {
  const len = arrs.reduce((a, b) => a + b.length, 0);
  const out = new Float32Array(len);
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}

function boxSoup(x0, y0, z0, x1, y1, z1) {
  const v = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ];
  // Flächen mit Außennormalen (gegen den Uhrzeigersinn von außen gesehen)
  const f = [
    [0, 3, 2], [0, 2, 1], // unten
    [4, 5, 6], [4, 6, 7], // oben
    [0, 1, 5], [0, 5, 4], // y0
    [2, 3, 7], [2, 7, 6], // y1
    [1, 2, 6], [1, 6, 5], // x1
    [3, 0, 4], [3, 4, 7], // x0
  ];
  const out = new Float32Array(f.length * 9);
  f.forEach((t, i) => t.forEach((vi, j) => out.set(v[vi], i * 9 + j * 3)));
  return out;
}

/* ---------- Gesamtmodell ---------- */

export function magnetCenters(p) {
  if (!p.magnet) return [];
  const dx = p.magSpacingX / 2, dy = p.magSpacingY / 2;
  const ox = p.magOffX || 0, oy = p.magOffY || 0;
  if (+p.magCount === 1) return [[ox, oy]];
  if (+p.magCount === 2) return [[-dx + ox, oy], [dx + ox, oy]];
  return [[-dx + ox, -dy + oy], [dx + ox, -dy + oy], [dx + ox, dy + oy], [-dx + ox, dy + oy]];
}

/** Generisches „Kontaktlos“-Symbol (Punkt + 3 Wellen), Größe = Breite in mm. Der offizielle NFC-N-Mark ist eine geschützte Marke und wird nicht verwendet. */
function contactlessSymbol(size) {
  const shapes = [];
  const t = size * 0.11;               // Strichstärke
  const gap = size * 0.07;             // Abstand zwischen den Wellen
  const dotR = t * 0.95;
  const r0 = dotR + gap + t;           // Radius (Außenkante) der ersten Welle
  const half = (Math.PI * 50) / 180;   // Öffnungswinkel ±50°
  const circ = (cx, cy, r) => { const sh = new THREE.Shape(); sh.absarc(cx, cy, r, 0, Math.PI * 2, false); return sh; };
  shapes.push(circ(0, 0, dotR));
  for (let k = 0; k < 3; k++) {
    const ro = r0 + k * (t + gap), ri = ro - t, N = 24;
    const sh = new THREE.Shape();
    for (let i = 0; i <= N; i++) { const a = -half + (2 * half * i) / N; const x = ro * Math.cos(a), y = ro * Math.sin(a); i ? sh.lineTo(x, y) : sh.moveTo(x, y); }
    for (let i = N; i >= 0; i--) { const a = -half + (2 * half * i) / N; sh.lineTo(ri * Math.cos(a), ri * Math.sin(a)); }
    sh.closePath();
    shapes.push(sh);
  }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const sh of shapes) for (const q of sh.getPoints(8)) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
  const k = size / (x1 - x0);
  // auf gewünschte Breite skalieren
  const scaled = shapes.map(sh => { const n = new THREE.Shape(sh.getPoints(8).map(q => new THREE.Vector2(q.x * k, q.y * k))); return n; });
  return { shapes: scaled, w: (x1 - x0) * k, h: (y1 - y0) * k, cx: ((x0 + x1) / 2) * k, cy: ((y0 + y1) / 2) * k };
}

/** Automatische Anordnung: Quer → QR links / NFC rechts, Hochkant bzw. rund → QR oben / NFC unten. */
export function autoLayout(p) {
  if (!p.nfc) return { ...placeQR(p, 'center'), nfcX: p.nfcX || 0, nfcY: p.nfcY || 0 };
  const vertical = p.type === 'circle' || p.height >= p.width;
  const q = { ...p, nfcX: 0, nfcY: 0 };
  if (vertical) q.nfcY = nfcShiftToEdge(q, -1, 'y'); else q.nfcX = nfcShiftToEdge(q, 1, 'x');
  const pos = placeQR(q, vertical ? 'top' : 'left', nfcBlock(q));
  const res = { ...pos, nfcX: q.nfcX, nfcY: q.nfcY, magOffX: 0, magOffY: 0 };
  // Magnet(en) nicht unter den NFC-Tag legen (Metall stört NFC): Muster so verschieben, dass es passt und Abstand zum Tag hält
  if (p.magnet) {
    const r = p.magDiameter / 2 + p.magTolerance + 1, poly = outline(p, 0);
    const swap = p.nfcShape === 'rect' && +p.nfcRot === 90;
    const tw = (p.nfcShape === 'round' ? p.nfcDiameter : (swap ? p.nfcHeight : p.nfcWidth)) + p.nfcTolerance;
    const th = (p.nfcShape === 'round' ? p.nfcDiameter : (swap ? p.nfcWidth : p.nfcHeight)) + p.nfcTolerance;
    const base = magnetCenters({ ...p, magCount: +p.magCount, magOffX: 0, magOffY: 0 });
    const near = (x, y) => Math.hypot(Math.max(Math.abs(x - q.nfcX) - tw / 2, 0), Math.max(Math.abs(y - q.nfcY) - th / 2, 0)) < r + 3;
    const good = (ox, oy) => base.every(([bx, by]) => {
      const x = bx + ox, y = by + oy;
      return !near(x, y) && Array.from({ length: 12 }, (_, i) => [x + r * Math.cos(i * 0.5236), y + r * Math.sin(i * 0.5236)]).every(c => pointInPoly(c, poly));
    });
    if (!good(0, 0)) {
      const R = Math.max(p.width, p.height || p.width) / 2;
      let best = null;
      for (let ox = -R; ox <= R; ox += 2) for (let oy = -R; oy <= R; oy += 2) {
        const d = Math.hypot(ox, oy);
        if ((!best || d < best.d) && good(ox, oy)) best = { ox, oy, d };
      }
      if (best) { res.magOffX = best.ox; res.magOffY = best.oy; }
    }
  }
  return res;  // pos.ok === false → Platte zu klein
}

/** Kleinste Platte (gleiches Seitenverhältnis), bei der der QR-Code mindestens targetMs große Module bekommt. */
export function fitPlateSize(p, targetMs = 1.0, maxSide = 220) {
  const ratio = p.height / p.width;
  const msAt = w => { const l = autoLayout({ ...p, width: w, height: p.type === 'circle' ? w : w * ratio, layoutAuto: true }); return l.ok === false ? 0 : l.ms; };
  let lo = p.width, hi = Math.min(maxSide, Math.max(p.width, p.height || p.width) * 3);
  if (msAt(lo) >= targetMs) return { width: p.width, height: p.height, ms: msAt(lo) };
  if (msAt(hi) < targetMs) return null;
  while (hi - lo > 1) { const mid = (lo + hi) / 2; if (msAt(mid) >= targetMs) hi = mid; else lo = mid; }
  const w = Math.ceil(hi);
  return { width: w, height: p.type === 'circle' ? w : Math.round(w * ratio), ms: msAt(w) };
}

export function build(p) {
  const layout = p.layoutAuto ? autoLayout(p) : null;
  if (layout) p = { ...p, ...layout };
  const warnings = [];
  if (layout && layout.ok === false) warnings.push('Platte zu klein: QR-Code, NFC-Block und Texte passen nicht überschneidungsfrei drauf. Unter „Form & Größe“ auf „Platte passend vergrößern“ klicken oder Elemente abschalten.');
  const text = wifiString(p);
  const qr = makeQR(text, p.ecc);
  const ctx = context(p, warnings);
  const auto = fitModuleSize(p, qr.n, ctx);
  const ms = p.autoSize ? auto : p.moduleSize;
  const total = (qr.n + 2 * p.quiet) * ms;
  const hs = total / 2 + frameExtra(p);
  const grp = qrGroup(p, hs, ctx.tq);
  const qx = grp.sqX, qy = grp.sqY;
  if (!qrOk(p, hs, ctx) && ms <= 0.06) warnings.push('Zu viele Elemente für diese Plattengröße – Platte vergrößern, Schrift verkleinern oder Texte/Symbol weglassen.');
  else if (!qrOk(p, hs, ctx))
    warnings.push(ctx.tq || ctx.th ? 'QR-Code samt Text passt nicht auf die Platte bzw. kollidiert mit der Überschrift – verkleinern, verschieben oder Platte vergrößern.' : 'QR-Code ragt über den Rand – Modulgröße verkleinern, Form vergrößern oder Randabstand senken.');
  if (ms < 0.8) warnings.push(`Module sind nur ${ms.toFixed(2)} mm groß – mit 0,4-mm-Düse schwer druckbar/scanbar. Form größer oder weniger Text/ECC „L“ wählen.`);

  // Basis: in Scheiben (Slabs) zerlegt, jede Scheibe hat die Löcher, die in ihrem Z-Bereich aktiv sind
  const baseT = p.baseThickness;
  const holes = []; // {z0, z1, pts:[[x,y]], kind}
  const inner = outline(p, 0.8);
  const insideAll = pts => pts.every(pt => pointInPoly(pt, inner));
  const circlePts = (cx, cy, r, n = 48) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2)]);

  // Magnettaschen (offen auf der Rückseite)
  const mags = magnetCenters(p);
  const pocketD = Math.min(p.magDepth, Math.max(baseT - 0.4, 0));
  if (p.magnet && p.magDepth > baseT - 0.4) warnings.push('Magnettasche zu tief für die Basisdicke – wurde begrenzt (min. 0,4 mm Deckschicht).');
  const magRad = (p.magDiameter + p.magTolerance) / 2;
  let magOk = true;
  for (const [cx, cy] of mags) {
    const pts = circlePts(cx, cy, magRad);
    holes.push({ z0: 0, z1: pocketD, pts });
    if (!insideAll(pts)) magOk = false;
  }
  if (!magOk) warnings.push('Eine Magnettasche liegt zu nah am Rand oder außerhalb der Form.');

  // NFC-Tag: Mulde hinten (offen) oder eingebetteter Hohlraum mit Druckpause
  let nfc = null, nfcSoup = new Float32Array(0), nfcBox = null;
  if (p.nfc) {
    const tol = p.nfcTolerance;
    let local;
    if (p.nfcShape === 'round') local = circlePts(0, 0, (p.nfcDiameter + tol) / 2, 64);
    else {
      const w = p.nfcWidth + tol, h = p.nfcHeight + tol;
      const r = Math.min(p.nfcRadius, Math.min(w, h) / 2);
      local = outline({ type: 'rrect', width: w, height: h, radii: [r, r, r, r] }, 0);
    }
    const ang = (+p.nfcRot * Math.PI) / 180, ca = Math.cos(ang), sa = Math.sin(ang);
    const pts = local.map(([x, y]) => [x * ca - y * sa + p.nfcX, x * sa + y * ca + p.nfcY]);
    nfcBox = { x0: Math.min(...pts.map(q => q[0])), x1: Math.max(...pts.map(q => q[0])), y0: Math.min(...pts.map(q => q[1])), y1: Math.max(...pts.map(q => q[1])) };
    const t = p.nfcThickness + 0.2; // etwas Luft in der Dicke
    let z0, z1;
    if (p.nfcMode === 'back') {
      z0 = 0; z1 = Math.min(t, Math.max(baseT - 0.4, 0));
      if (t > baseT - 0.4) warnings.push('NFC-Mulde zu tief für die Basisdicke – begrenzt (min. 0,4 mm Rest). Basis dicker machen.');
    } else {
      z0 = p.nfcFloor; z1 = z0 + t;
      if (baseT - z1 < 0.4) warnings.push(`Über dem NFC-Hohlraum bleiben nur ${(baseT - z1).toFixed(2)} mm. Basisdicke erhöhen (mind. Boden + Tag + 0,4 mm = ${(z1 + 0.4).toFixed(1)} mm).`);
    }
    if (z1 > z0) holes.push({ z0, z1, pts });
    if (!insideAll(pts)) warnings.push('Der NFC-Tag liegt zu nah am Rand oder außerhalb der Form.');
    if (mags.some(([cx, cy]) => pts.some(([x, y]) => Math.hypot(x - cx, y - cy) < magRad + 2)))
      warnings.push('NFC-Tag und Magnet liegen übereinander/direkt daneben. Metall stört NFC – Position verschieben oder Ferrit-Tag verwenden.');
    nfc = { z0, z1, mode: p.nfcMode };
    // Geisterkörper für die Vorschau
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: Math.max(z1 - z0, 0.1), bevelEnabled: false });
    nfcSoup = soupFromGeometry(g, z0);
    void xs; void ys;
  }

  const zs = [...new Set([0, baseT, ...holes.flatMap(h => [h.z0, h.z1]).filter(z => z > 0 && z < baseT)])].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < zs.length - 1; i++) {
    const a = zs[i], b = zs[i + 1];
    if (b - a < 1e-6) continue;
    const shape = new THREE.Shape(outline(p, 0).map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) {
      if (h.z0 <= a + 1e-6 && h.z1 >= b - 1e-6) {
        const path = new THREE.Path();
        h.pts.forEach(([x, y], k) => (k ? path.lineTo(x, y) : path.moveTo(x, y)));
        path.closePath();
        shape.holes.push(path);
      }
    }
    parts.push(soupFromGeometry(new THREE.ExtrudeGeometry(shape, { depth: b - a, bevelEnabled: false }), a));
  }
  const base = concat(parts);

  // QR-Module: pro Zeile Läufe bilden, gleiche Läufe vertikal zu Rechtecken verschmelzen
  const boxes = [];
  const open = new Map(); // key "c0-c1" -> {r0, c0, c1}
  for (let r = 0; r <= qr.n; r++) {
    const runs = [];
    if (r < qr.n) {
      let c = 0;
      while (c < qr.n) {
        if (qr.grid[r][c]) { let e = c; while (e + 1 < qr.n && qr.grid[r][e + 1]) e++; runs.push([c, e]); c = e + 1; } else c++;
      }
    }
    const keys = new Set(runs.map(([a, b]) => `${a}-${b}`));
    for (const [k, v] of open) if (!keys.has(k)) { boxes.push([v.r0, r - 1, v.c0, v.c1]); open.delete(k); }
    for (const [a, b] of runs) { const k = `${a}-${b}`; if (!open.has(k)) open.set(k, { r0: r, c0: a, c1: b }); }
  }
  const off = (qr.n * ms) / 2;
  const qrParts = boxes.map(([r0, r1, c0, c1]) =>
    boxSoup(c0 * ms - off + qx, off - (r1 + 1) * ms + qy, baseT, (c1 + 1) * ms - off + qx, off - r0 * ms + qy, baseT + p.qrHeight));
  const qrSoup = concat(qrParts);

  // Rahmen um den QR-Code
  let frameSoup = new Float32Array(0);
  if (p.frame) {
    const inW = total + 2 * p.frameGap, outW = inW + 2 * p.frameW;
    const R = Math.min(p.frameR, outW / 2), r = Math.max(R - p.frameW, 0);
    const outer = outline({ type: 'rrect', width: outW, height: outW, radii: [R, R, R, R] }, 0);
    const inner = outline({ type: 'rrect', width: inW, height: inW, radii: [r, r, r, r] }, 0);
    const sh = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)));
    const hole = new THREE.Path();
    inner.forEach(([x, y], k) => (k ? hole.lineTo(x, y) : hole.moveTo(x, y)));
    hole.closePath();
    sh.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(sh, { depth: p.frameH, bevelEnabled: false });
    g.translate(qx, qy, baseT);
    frameSoup = soupFromGeometry(g);
  }

  // Texte: Überschrift, QR-Text, NFC-Text
  const textParts = [];
  const outer05 = outline(p, 0.5);
  const items = [];
  if (ctx.th && ctx.head) items.push({ t: ctx.th, x: ctx.head.x, y: ctx.head.y, name: 'Überschrift' });
  if (ctx.tq) for (const it of ctx.tq.items) items.push({ t: it.t, x: grp.capX, y: grp.capY + it.dy, name: 'QR-Text' });
  if (ctx.tn && nfcBox) items.push({ t: ctx.tn, x: (nfcBox.x0 + nfcBox.x1) / 2, y: nfcBox.y0 - p.textGap - ctx.tn.h / 2, name: 'NFC-Text' });
  for (const it of items) {
    const { t, x, y } = it;
    if (!outer05.length || !inRect(outer05, x, y, t.w, t.h)) warnings.push(`${it.name} ragt über den Rand der Platte.`);
    const g = new THREE.ExtrudeGeometry(t.shapes, { depth: p.textHeight, bevelEnabled: false, curveSegments: 6 });
    g.translate(x - t.cx, y - t.cy, baseT);
    textParts.push(soupFromGeometry(g));
  }
  // NFC-Symbol über dem Tag
  let symBox = null;
  if (p.nfc && p.nfcSymbol && nfcBox) {
    const sym = contactlessSymbol(p.nfcSymSize);
    const sx = (nfcBox.x0 + nfcBox.x1) / 2, sy = (nfcBox.y0 + nfcBox.y1) / 2;
    if (!outer05.length || !inRect(outer05, sx, sy, sym.w, sym.h)) warnings.push('NFC-Symbol ragt über den Rand der Platte.');
    const g = new THREE.ExtrudeGeometry(sym.shapes, { depth: p.textHeight, bevelEnabled: false, curveSegments: 6 });
    g.translate(sx - sym.cx, sy - sym.cy, baseT);
    textParts.push(soupFromGeometry(g));
    symBox = { x0: sx - sym.w / 2, x1: sx + sym.w / 2, y0: sy - sym.h / 2, y1: sy + sym.h / 2 };
  }
  // Überlappungen zwischen den Blöcken
  const U = (...bs) => ({ x0: Math.min(...bs.map(b => b.x0)), x1: Math.max(...bs.map(b => b.x1)), y0: Math.min(...bs.map(b => b.y0)), y1: Math.max(...bs.map(b => b.y1)) });
  const R = (x, y, w, h) => ({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 });
  const blocks = [];
  if (ctx.head) blocks.push(['Überschrift', R(ctx.head.x, ctx.head.y, ctx.head.w, ctx.head.h)]);
  blocks.push(['QR-Block', U(R(qx, qy, 2 * hs, 2 * hs), ...(ctx.tq ? [R(grp.capX, grp.capY, ctx.tq.w, ctx.tq.h)] : []))]);
  if (nfcBox) blocks.push(['NFC-Block', U(nfcBox, ...(symBox ? [symBox] : []), ...(ctx.tn ? [R((nfcBox.x0 + nfcBox.x1) / 2, nfcBox.y0 - p.textGap - ctx.tn.h / 2, ctx.tn.w, ctx.tn.h)] : []))]);
  for (let a = 0; a < blocks.length; a++) for (let b = a + 1; b < blocks.length; b++) {
    const A = blocks[a][1], B = blocks[b][1];
    if (A.x0 < B.x1 && A.x1 > B.x0 && A.y0 < B.y1 && A.y1 > B.y0) warnings.push(`${blocks[a][0]} und ${blocks[b][0]} überlappen sich.`);
  }
  const textSoup = concat(textParts);

  return { base, qr: qrSoup, frameSoup, textSoup, nfcSoup, nfc, info: { layoutOk: !layout || layout.ok !== false, n: qr.n, ms, auto, total, text, modules: boxes.length, layout: { qrX: p.qrX, qrY: p.qrY, nfcX: p.nfcX, nfcY: p.nfcY } }, warnings };
}

/* ---------- Export ---------- */

export function toBinarySTL(...soups) {
  const s = concat(soups);
  const tris = s.length / 9;
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, tris, true);
  let o = 84;
  for (let i = 0; i < tris; i++) {
    const a = s.subarray(i * 9, i * 9 + 9);
    const ux = a[3] - a[0], uy = a[4] - a[1], uz = a[5] - a[2];
    const vx = a[6] - a[0], vy = a[7] - a[1], vz = a[8] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
    for (let k = 0; k < 9; k++) dv.setFloat32(o + 12 + k * 4, a[k], true);
    o += 50;
  }
  return new Blob([buf], { type: 'model/stl' });
}

function meshXml(soup, id, name, pindex) {
  const map = new Map(); const verts = []; const tris = [];
  const key = (x, y, z) => `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
  for (let i = 0; i < soup.length; i += 9) {
    const t = [];
    for (let k = 0; k < 3; k++) {
      const x = soup[i + k * 3], y = soup[i + k * 3 + 1], z = soup[i + k * 3 + 2];
      const kk = key(x, y, z);
      let idx = map.get(kk);
      if (idx === undefined) { idx = verts.length; map.set(kk, idx); verts.push(`<vertex x="${x.toFixed(4)}" y="${y.toFixed(4)}" z="${z.toFixed(4)}"/>`); }
      t.push(idx);
    }
    if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) tris.push(`<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`);
  }
  return `<object id="${id}" name="${name}" type="model" pid="1" pindex="${pindex}"><mesh><vertices>${verts.join('')}</vertices><triangles>${tris.join('')}</triangles></mesh></object>`;
}

/** parts: [{name, soup, color}] – leere Teile werden ausgelassen. */
export function to3MF(parts) {
  const ps = parts.filter(q => q.soup.length);
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>
<basematerials id="1">${ps.map(q => `<base name="${q.name}" displaycolor="${q.color.toUpperCase()}FF"/>`).join('')}</basematerials>
${ps.map((q, i) => meshXml(q.soup, i + 2, q.name, i)).join('')}
</resources><build>${ps.map((q, i) => `<item objectid="${i + 2}"/>`).join('')}</build></model>`;
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  };
  return new Blob([zipSync(files)], { type: 'model/3mf' });
}
