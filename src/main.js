import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { build, placeQR, fitPlateSize, nfcShiftToEdge, nfcBlock, toBinarySTL, to3MF } from './geometry.js';
import { zipSync } from 'fflate';
import { FONTS, setCustomFont, customName } from './fonts.js';

const DEFAULTS = {
  showSsid: false, showPass: false, wSize: 3.5, wFont: 'interBold', layoutAuto: true, fitAuto: true, ssid: 'Mein-WLAN', password: 'geheimes-passwort', enc: 'WPA', hidden: false, ecc: 'M',
  type: 'rrect', width: 60, height: 60, exponent: 4,
  radiusAll: 8, perCorner: false, rTR: 8, rTL: 8, rBL: 8, rBR: 8,
  baseThickness: 3, qrHeight: 0.8, margin: 3, quiet: 2, autoSize: true, moduleSize: 1.0, qrX: 0, qrY: 0,
  magnet: true, magCount: 1, magDiameter: 10, magTolerance: 0.2, magDepth: 2.2, magSpacingX: 30, magSpacingY: 30,
  nfc: false, nfcMode: 'back', nfcShape: 'round', nfcDiameter: 25, nfcWidth: 38, nfcHeight: 22, nfcRadius: 2, nfcRot: 0,
  nfcSymbol: true, nfcSymSize: 14, nfcThickness: 0.6, nfcTolerance: 0.3, nfcFloor: 0.8, nfcX: 0, nfcY: 0, xray: false,
  frame: false, frameW: 1.2, frameGap: 0.5, frameR: 4, frameH: 0.8,
  textHeight: 0.8, textGap: 3,
  hText: '', hSize: 7, hFont: 'interBold', hOffX: 0, hOffY: 0,
  qText: '', qSize: 4.5, qFont: 'interBold',
  nText: '', nSize: 4.5, nFont: 'interBold',
  frameColor: '#111111', textColor: '#111111',
  bed: 'x1', bedSurface: 'textured',
  baseColor: '#f4f4f4', qrColor: '#111111',
};
const PRESETS = {
  'Abgerundetes Quadrat': { type: 'rrect', width: 60, height: 60, radiusAll: 8, perCorner: false },
  'Eckig': { type: 'rrect', width: 60, height: 60, radiusAll: 0, perCorner: false },
  'Kreis': { type: 'circle', width: 70 },
  'Oval': { type: 'ellipse', width: 80, height: 60 },
  'Superellipse (Squircle)': { type: 'superellipse', width: 65, height: 65, exponent: 4 },
  'Visitenkarte': { type: 'rrect', width: 85, height: 55, radiusAll: 3, perCorner: false },
  'Visitenkarte hochkant': { type: 'rrect', width: 55, height: 85, radiusAll: 3, perCorner: false },
  'Blatt (2 Ecken rund)': { type: 'rrect', width: 60, height: 60, perCorner: true, rTR: 20, rTL: 0, rBL: 20, rBR: 0 },
};

let P = { ...DEFAULTS };
try { Object.assign(P, JSON.parse(localStorage.getItem('wqm') || '{}')); } catch {}
P.xray = false; // Innenansicht ist nur vorübergehend

/* ---------- UI ---------- */
const $ = id => document.getElementById(id);
// Abschnitte: Titel, Farbpunkt, optionaler Ein/Aus-Schalter (toggle), Kurzinfo (sum), Zeilen.
// Zeilen: [key, kind, label, ...] oder ['-', 'sub', 'Zwischenüberschrift']
const BED_NAMES = { x1: 'X1 / P1 / A1 · 256 × 256 mm', a1mini: 'A1 mini · 180 × 180 mm', h2d: 'H2D · 350 × 320 mm', none: 'keine' };
const SURF_NAMES = { textured: 'Textured PEI (dunkel)', smooth: 'Smooth PEI (hell)', cool: 'Cool Plate (hell, glatt)' };
const FONT_NAMES = Object.fromEntries(Object.entries(FONTS).map(([k, v]) => [k, v.name]));
const SECTIONS = [
  { id: 'wifi', title: 'WLAN-Zugang', color: '#3b82f6', open: true,
    sum: p => `${p.ssid || '–'} · ${{ WPA: 'WPA', WEP: 'WEP', nopass: 'offen' }[p.enc]}${p.showSsid || p.showPass ? ' · Text auf Teil' : ''}`,
    rows: [
      ['ssid', 'text', 'Netzwerkname (SSID)'],
      ['password', 'text', 'Passwort', null, p => p.enc !== 'nopass'],
      ['enc', ['WPA', 'WEP', 'nopass'], 'Verschlüsselung', { WPA: 'WPA/WPA2/WPA3', WEP: 'WEP', nopass: 'Offen (kein Passwort)' }],
      ['hidden', 'bool', 'Verstecktes Netzwerk'],
      ['-', 'sub', 'Auf dem Druckteil anzeigen (unter dem QR-Code)'],
      ['showSsid', 'bool', 'Netzwerkname als Text anzeigen'],
      ['showPass', 'bool', 'Passwort als Text anzeigen', p => p.enc !== 'nopass'],
      ['wFont', Object.keys(FONTS), 'Schriftart', FONT_NAMES, p => p.showSsid || (p.showPass && p.enc !== 'nopass')],
      ['wSize', 'num', 'Schriftgröße (mm)', 2, 12, 0.5, p => p.showSsid || (p.showPass && p.enc !== 'nopass')],
    ] },
  { id: 'shape', title: 'Form & Größe', color: '#f59e0b', open: true,
    sum: p => `${{ rrect: 'Rechteck', ellipse: 'Oval', circle: 'Kreis', superellipse: 'Superellipse' }[p.type]} · ${p.width}${p.type === 'circle' ? '' : '×' + p.height} mm · ${p.baseThickness} mm dick`,
    rows: [
      ['type', ['rrect', 'ellipse', 'circle', 'superellipse'], 'Grundform', { rrect: 'Rechteck (Ecken einstellbar)', ellipse: 'Oval', circle: 'Kreis', superellipse: 'Superellipse' }],
      ['orient', 'orient', 'Ausrichtung', null, p => p.type !== 'circle'],
      ['width', 'num', 'Breite / Durchmesser (mm)', 20, 220, 1],
      ['height', 'num', 'Höhe (mm)', 20, 220, 1, p => p.type !== 'circle'],
      ['baseThickness', 'num', 'Dicke der Platte (mm)', 1, 10, 0.1],
      ['fitPlate', 'btns', '', [['Platte passend vergrößern (QR-Module ≥ 1 mm)', p => { const r = fitPlateSize(qOf(p), 1.0); if (!r) return 'Passt auch bei 220 mm nicht – weniger Text/Symbol'; Object.assign(p, { width: r.width, height: r.height }); return r.width === p.width && r.ms ? `Größe: ${r.width} × ${r.height} mm` : null; }]], null],
      ['fitAuto', 'bool', 'Platte automatisch vergrößern, wenn nichts passt', null, p => p.layoutAuto],
      ['exponent', 'num', 'Exponent (2 = Oval, hoch = eckig)', 2, 12, 0.1, p => p.type === 'superellipse'],
      ['-', 'sub', 'Ecken', p => p.type === 'rrect'],
      ['radiusAll', 'num', 'Eckenradius (mm, 0 = eckig)', 0, 40, 0.5, p => p.type === 'rrect' && !p.perCorner],
      ['perCorner', 'bool', 'Ecken einzeln einstellen', p => p.type === 'rrect'],
      ['rTL', 'num', 'oben links', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
      ['rTR', 'num', 'oben rechts', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
      ['rBL', 'num', 'unten links', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
      ['rBR', 'num', 'unten rechts', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
    ] },
  { id: 'qr', title: 'QR-Code', color: '#111827', open: false,
    sum: p => `${p.qrX || p.qrY ? `versetzt ${p.qrX}/${p.qrY} mm · ` : 'mittig · '}Korrektur ${p.ecc} · ${p.autoSize ? 'automatisch groß' : p.moduleSize + ' mm Module'} · ${p.qrHeight} mm hoch`,
    rows: [
      ['-', 'sub', 'Position auf der Platte'],
      ['layoutAuto', 'bool', 'Anordnung automatisch (QR-Code, NFC-Tag, Texte)'],
      ['qrAutoNote', 'note', 'Quer: QR links, NFC rechts. Hochkant/rund: QR oben, NFC unten. QR-Code so groß wie möglich. Zum Selbstverschieben das Häkchen entfernen.', null, p => p.layoutAuto],
      ['qrX', 'num', 'Verschieben links ◂ ▸ rechts (mm)', -75, 75, 0.5, p => !p.layoutAuto],
      ['qrY', 'num', 'Verschieben unten ▾ ▴ oben (mm)', -75, 75, 0.5, p => !p.layoutAuto],
      ['qrCenter', 'btns', '', [['◂ Links (max. Größe)', p => Object.assign(p, placeQR(qOf(p), 'left'))], ['Mitte', p => Object.assign(p, placeQR(qOf(p), 'center'))], ['Rechts (max. Größe) ▸', p => Object.assign(p, placeQR(qOf(p), 'right'))]], p => !p.layoutAuto],
      ['qrCenterY', 'btns', '', [['▴ Oben (max. Größe)', p => Object.assign(p, placeQR(qOf(p), 'top'))], ['▾ Unten (max. Größe)', p => Object.assign(p, placeQR(qOf(p), 'bottom'))]], p => !p.layoutAuto],
      ['-', 'sub', 'Größe & Aufbau'],
      ['qrHeight', 'num', 'Höhe der Module (mm)', 0.2, 3, 0.1],
      ['margin', 'num', 'Abstand zum Rand (mm)', 0, 15, 0.5],
      ['quiet', 'num', 'Ruhezone (Module)', 1, 6, 1],
      ['autoSize', 'bool', 'QR automatisch maximal groß'],
      ['moduleSize', 'num', 'Modulgröße manuell (mm)', 0.4, 3, 0.05, p => !p.autoSize],
      ['ecc', ['L', 'M', 'Q', 'H'], 'Fehlerkorrektur', { L: 'L – kleinstes QR', M: 'M – Standard', Q: 'Q', H: 'H – robust, größer' }],
    ] },
  { id: 'frame', title: 'Rahmen um den QR-Code', color: '#6366f1', toggle: 'frame', open: false,
    sum: p => p.frame ? `${p.frameW} mm breit · ${p.frameH} mm hoch · Radius ${p.frameR} mm` : 'aus',
    rows: [
      ['frameW', 'num', 'Linienstärke (mm)', 0.4, 5, 0.1],
      ['frameGap', 'num', 'Abstand zur Ruhezone (mm)', 0, 6, 0.1],
      ['frameR', 'num', 'Eckenradius außen (mm)', 0, 20, 0.5],
      ['frameH', 'num', 'Höhe des Rahmens (mm)', 0.2, 3, 0.1],
    ] },
  { id: 'text', title: 'Texte', color: '#a855f7', open: false,
    sum: p => [p.hText, p.qText, p.nfc && p.nText].filter(Boolean).join(' · ') || 'kein Text',
    rows: [
      ['-', 'sub', 'Überschrift (oben auf der Platte)'],
      ['hText', 'text', 'Inhalt (leer = keine Überschrift)'],
      ['hFont', Object.keys(FONTS), 'Schriftart', FONT_NAMES, p => !!p.hText],
      ['hSize', 'num', 'Schriftgröße (mm)', 2, 30, 0.5, p => !!p.hText],
      ['hOffX', 'num', 'Verschieben links/rechts (mm)', -75, 75, 0.5, p => !!p.hText],
      ['hOffY', 'num', 'Abstand vom oberen Rand nach unten (mm)', 0, 40, 0.5, p => !!p.hText],
      ['-', 'sub', 'Text unter dem QR-Code (wandert mit)'],
      ['qText', 'text', 'Inhalt (leer = kein Text)'],
      ['qFont', Object.keys(FONTS), 'Schriftart', FONT_NAMES, p => !!p.qText],
      ['qSize', 'num', 'Schriftgröße (mm)', 2, 30, 0.5, p => !!p.qText],
      ['-', 'sub', 'Text unter dem NFC-Tag (wandert mit)', p => p.nfc],
      ['nText', 'text', 'Inhalt (leer = kein Text)', null, p => p.nfc],
      ['nFont', Object.keys(FONTS), 'Schriftart', FONT_NAMES, p => p.nfc && !!p.nText],
      ['nSize', 'num', 'Schriftgröße (mm)', 2, 30, 0.5, p => p.nfc && !!p.nText],
      ['-', 'sub', 'Allgemein'],
      ['textGap', 'num', 'Abstand Text ↔ QR-Code / NFC-Tag (mm)', 0, 15, 0.5],
      ['textHeight', 'num', 'Texthöhe über der Platte (mm)', 0.2, 3, 0.1],
      ['customFont', 'file', 'Eigene Schriftdatei laden (.ttf / .otf / .woff)'],
    ] },
  { id: 'magnet', title: 'Magnet', color: '#ef4444', toggle: 'magnet', open: false,
    sum: p => p.magnet ? `${p.magCount}× Ø${p.magDiameter} mm, ${p.magDepth} mm tief` : 'aus',
    rows: [
      ['magCount', ['1', '2', '4'], 'Anzahl', { 1: '1 (Mitte)', 2: '2 (nebeneinander)', 4: '4 (Ecken)' }],
      ['magDiameter', 'num', 'Durchmesser (mm)', 3, 30, 0.5],
      ['magDepth', 'num', 'Tiefe der Tasche (mm)', 0.5, 8, 0.1],
      ['magTolerance', 'num', 'Spiel (mm)', 0, 1, 0.05],
      ['magSpacingX', 'num', 'Abstand horizontal (mm)', 5, 120, 1, p => +p.magCount > 1],
      ['magSpacingY', 'num', 'Abstand vertikal (mm)', 5, 120, 1, p => +p.magCount === 4],
    ] },
  { id: 'nfc', title: 'NFC-Tag', color: '#14b8a6', toggle: 'nfc', open: false,
    sum: p => p.nfc ? `${p.nfcMode === 'back' ? 'Mulde hinten' : 'eingedruckt'} · ${p.nfcShape === 'round' ? 'Ø' + p.nfcDiameter : p.nfcWidth + '×' + p.nfcHeight} mm` : 'aus',
    rows: [
      ['nfcMode', ['back', 'embedded'], 'Einbau', { back: 'Mulde auf der Rückseite (aufkleben)', embedded: 'Eingedruckt (Druckpause, Tag einlegen)' }],
      ['-', 'sub', 'Größe des Tags'],
      ['nfcShape', ['round', 'rect'], 'Form', { round: 'Rund', rect: 'Rechteckig' }],
      ['nfcDiameter', 'num', 'Durchmesser (mm)', 10, 60, 0.5, p => p.nfcShape === 'round'],
      ['nfcWidth', 'num', 'Breite (mm)', 10, 90, 0.5, p => p.nfcShape === 'rect'],
      ['nfcHeight', 'num', 'Höhe (mm)', 10, 60, 0.5, p => p.nfcShape === 'rect'],
      ['nfcRadius', 'num', 'Eckenradius (mm)', 0, 10, 0.5, p => p.nfcShape === 'rect'],
      ['nfcRot', ['0', '90'], 'Drehung', { 0: '0°', 90: '90°' }, p => p.nfcShape === 'rect'],
      ['nfcThickness', 'num', 'Dicke inkl. Kleber (mm)', 0.2, 3, 0.05],
      ['nfcTolerance', 'num', 'Spiel (mm)', 0, 1, 0.05],
      ['nfcFloor', 'num', 'Bodenschicht unter dem Tag (mm)', 0.4, 4, 0.1, p => p.nfcMode === 'embedded'],
      ['-', 'sub', 'Position auf der Platte'],
      ['layoutAuto', 'bool', 'Anordnung automatisch (QR-Code, NFC-Tag, Texte)'],
      ['nfcX', 'num', 'X – links/rechts (mm)', -75, 75, 0.5, p => !p.layoutAuto],
      ['nfcBtns', 'btns', '', [['◂ Links (Rand)', p => { p.nfcX = nfcShiftToEdge(qOf(p), -1); }], ['Mitte', p => { p.nfcX = 0; }], ['Rechts (Rand) ▸', p => { p.nfcX = nfcShiftToEdge(qOf(p), 1); }]], p => !p.layoutAuto],
      ['nfcY', 'num', 'Y – unten/oben (mm)', -75, 75, 0.5, p => !p.layoutAuto],
      ['-', 'sub', 'Symbol auf der Oberfläche'],
      ['nfcSymbol', 'bool', 'NFC-Symbol über dem Tag anbringen'],
      ['nfcSymSize', 'num', 'Symbolgröße (mm)', 5, 40, 0.5, p => p.nfcSymbol],
    ] },
  { id: 'colors', title: 'Farben', color: 'conic-gradient(#f4f4f4 0 50%, #111 0)', open: false,
    sum: p => `Druckplatte: ${BED_NAMES[p.bed] || '–'}`,
    rows: [
      ['-', 'sub', 'Farben (Vorschau & 3MF)'],
      ['baseColor', 'color', 'Platte'],
      ['qrColor', 'color', 'QR-Module'],
      ['frameColor', 'color', 'Rahmen'],
      ['textColor', 'color', 'Text'],
      ['-', 'sub', 'Druckplatte (nur Vorschau)'],
      ['bed', ['x1', 'a1mini', 'h2d', 'none'], 'Bambu-Lab-Modell', BED_NAMES],
      ['bedSurface', ['textured', 'smooth', 'cool'], 'Oberfläche', SURF_NAMES, p => p.bed !== 'none'],
    ] },
];

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'class' ? (e.className = v) : e.setAttribute(k, v);
  kids.forEach(k => e.append(k));
  return e;
}

const rows = [];
const cards = [];
const form = $('form');
const afterChange = () => { update(); syncUI(); };

// Schnellstart
const presetBar = el('div', { class: 'presets' });
for (const name of Object.keys(PRESETS)) {
  const b = el('button', { type: 'button' }, name);
  b.onclick = () => {
    const pr = PRESETS[name];
    Object.assign(P, pr);
    if (pr.radiusAll !== undefined) P.rTL = P.rTR = P.rBL = P.rBR = pr.radiusAll;
    afterChange();
  };
  presetBar.append(b);
}
form.append(el('div', { class: 'card quick' }, el('div', { class: 'head static' }, el('span', { class: 't' }, 'Schnellstart – Form wählen')), el('div', { class: 'body' }, presetBar)));

for (const s of SECTIONS) {
  const card = el('section', { class: 'card' + (s.open ? ' open' : '') });
  card.style.setProperty('--c', s.color);
  const head = el('div', { class: 'head', role: 'button', tabindex: '0', 'aria-expanded': String(!!s.open) });
  const dot = el('span', { class: 'dot' });
  const t = el('span', { class: 't' }, s.title);
  const sum = el('span', { class: 'sum' });
  const chev = el('span', { class: 'chev', 'aria-hidden': 'true' }, '›');
  head.append(dot, el('span', { class: 'tt' }, t, sum));
  let sw = null;
  if (s.toggle) {
    sw = el('input', { type: 'checkbox', class: 'switch', 'aria-label': s.title + ' aktivieren' });
    sw.onclick = e => e.stopPropagation();
    sw.onchange = () => { P[s.toggle] = sw.checked; if (sw.checked) card.classList.add('open'); afterChange(); };
    head.append(sw);
  }
  head.append(chev);
  const toggleOpen = () => { const o = card.classList.toggle('open'); head.setAttribute('aria-expanded', String(o)); };
  head.onclick = toggleOpen;
  head.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === head) { e.preventDefault(); toggleOpen(); } };
  const body = el('div', { class: 'body' });
  if (s.toggle) body.append(el('div', { class: 'offnote' }, `${s.title} ist ausgeschaltet – oben rechts aktivieren.`));
  const inner = el('div', { class: 'fields' });
  body.append(inner);

  for (const f of s.rows) {
    const [key, kind, label] = f;
    if (kind === 'orient') {
      const mk = (txt, portrait) => { const b = el('button', { type: 'button', class: 'seg' }, txt); b.onclick = () => setOrientation(portrait); return b; };
      const quer = mk('▭  Quer', false), hoch = mk('▯  Hochkant', true);
      const r = el('div', { class: 'row' }, el('span', {}, label), el('div', { class: 'segs' }, quer, hoch));
      rows.push({ key, kind, input: { quer, hoch }, row: r, showFn: f[4] });
      inner.append(r); continue;
    }
    if (kind === 'note') {
      const r = el('div', { class: 'offnote', style: 'display:block;margin:10px 0' }, label);
      rows.push({ key, kind, input: null, row: r, showFn: f[4] });
      inner.append(r); continue;
    }
    if (kind === 'btns') {
      const bar = el('div', { class: 'presets', style: 'margin:6px 0' });
      f[3].forEach(([name, fn]) => {
        const b = el('button', { type: 'button' }, name);
        b.onclick = () => {
          b.textContent = 'rechne …'; b.disabled = true;
          setTimeout(() => { const m = fn(P); b.disabled = false; b.textContent = typeof m === 'string' ? m : name; if (typeof m === 'string') setTimeout(() => { b.textContent = name; }, 4000); afterChange(); }, 30);
        };
        bar.append(b);
      });
      rows.push({ key, kind, input: null, row: bar, showFn: f[4] });
      inner.append(bar); continue;
    }
    if (kind === 'file') {
      const inp = el('input', { type: 'file', accept: '.ttf,.otf,.woff' });
      const note = el('div', { class: 'offnote', style: 'display:block' }, 'Hinweis: nur lokal, wird nicht gespeichert.');
      inp.onchange = async () => {
        const f = inp.files[0]; if (!f) return;
        try {
          setCustomFont(await f.arrayBuffer(), f.name);
          FONT_NAMES.custom = 'Eigene: ' + f.name;
          document.querySelectorAll('select').forEach(sel => { if (sel.dataset.fontSel && !sel.querySelector('option[value=custom]')) sel.append(el('option', { value: 'custom' }, FONT_NAMES.custom)); });
          for (const k of ['h', 'q', 'n']) if (P[`${k}Text`]) P[`${k}Font`] = 'custom';
          if (P.showSsid || P.showPass) P.wFont = 'custom';
          afterChange();
        } catch (e) { note.textContent = 'Schrift konnte nicht gelesen werden: ' + e.message; }
      };
      const r = el('div', { class: 'row' }, el('span', {}, label), inp, note);
      rows.push({ key, kind, input: null, row: r, showFn: null });
      inner.append(r); continue;
    }
    if (kind === 'sub') {
      const r = el('h3', {}, label);
      rows.push({ key, kind, input: null, row: r, showFn: f[3] });
      inner.append(r); continue;
    }
    const row = el('label', { class: 'row' });
    let input, showFn = null;
    if (kind === 'text') {
      showFn = f[4];
      input = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false' });
      input.oninput = () => { P[key] = input.value; updateSummaries(); update(300); };
      row.append(el('span', {}, label), input);
    } else if (kind === 'bool') {
      showFn = f[3];
      input = el('input', { type: 'checkbox' });
      input.onchange = () => { P[key] = input.checked; if (key === 'layoutAuto' && !input.checked && lastLayout) Object.assign(P, lastLayout); if (key === 'perCorner' && !input.checked) P.rTL = P.rTR = P.rBL = P.rBR = P.radiusAll; afterChange(); };
      row.classList.add('check'); row.append(input, el('span', {}, label));
    } else if (kind === 'color') {
      input = el('input', { type: 'color' });
      input.oninput = () => { P[key] = input.value; update(); };
      row.classList.add('check'); row.append(input, el('span', {}, label));
    } else if (kind === 'num') {
      const [, , , min, max, step, sf] = f; showFn = sf;
      const num = el('input', { type: 'number', min, max, step });
      const rng = el('input', { type: 'range', min, max, step });
      const set = v => { P[key] = +v; if (key === 'radiusAll') P.rTL = P.rTR = P.rBL = P.rBR = +v; update(); syncUI(); };
      num.oninput = () => { if (num.value !== '') set(num.value); };
      rng.oninput = () => set(rng.value);
      input = { num, rng };
      row.append(el('span', {}, label), el('div', { class: 'pair' }, rng, num));
    } else {
      const names = f[3]; showFn = f[4];
      input = el('select');
      if (key.endsWith('Font')) input.dataset.fontSel = '1';
      kind.forEach(o => input.append(el('option', { value: o }, names ? names[o] : o)));
      input.onchange = () => { P[key] = key === 'magCount' || key === 'nfcRot' ? +input.value : input.value; afterChange(); };
      row.append(el('span', {}, label), input);
    }
    rows.push({ key, kind, input, row, showFn });
    inner.append(row);
  }
  card.append(head, body);
  cards.push({ s, card, sum, sw });
  form.append(card);
}

function updateSummaries() { for (const { s, sum } of cards) sum.textContent = s.sum(P); }
function syncUI() {
  for (const { key, kind, input, row, showFn } of rows) {
    if (kind === 'orient') { input.quer.classList.toggle('on', P.width > P.height); input.hoch.classList.toggle('on', P.height > P.width); }
    else if (kind === 'num') { input.num.value = P[key]; input.rng.value = P[key]; }
    else if (kind === 'bool') input.checked = !!P[key];
    else if (kind !== 'sub' && kind !== 'btns' && kind !== 'file' && kind !== 'note' && kind !== 'orient') input.value = P[key];
    row.style.display = !showFn || showFn(P) ? '' : 'none';
  }
  for (const { s, card, sum, sw } of cards) {
    sum.textContent = s.sum(P);
    if (sw) { sw.checked = !!P[s.toggle]; card.classList.toggle('off', !P[s.toggle]); }
  }
}

/* ---------- 3D-Vorschau ---------- */
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 1, 3000);
camera.up.set(0, 0, 1);
camera.position.set(0, -90, 110);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
// Neutrales, helles Licht: Weiß bleibt Weiß (keine Tonwertkompression, keine Grautönung)
scene.background = new THREE.Color('#c3c8cf');
scene.add(new THREE.AmbientLight(0xffffff, 1.55));
const dl = new THREE.DirectionalLight(0xffffff, 1.5); dl.position.set(30, -80, 160); scene.add(dl);
const dl2 = new THREE.DirectionalLight(0xffffff, 0.7); dl2.position.set(-80, 60, 60); scene.add(dl2);

// Bambu-Lab-Druckplatte (Maße: X1/P1/A1 256×256, A1 mini 180×180, H2D 350×320)
const BEDS = { x1: [256, 256], a1mini: [180, 180], h2d: [350, 320] };
const SURF = { textured: ['#2f3238', 0.5], smooth: ['#e6e1d2', 0.18], cool: ['#e1e6ec', 0.15] };
let bedGroup = null;
function setBed() {
  if (bedGroup) { scene.remove(bedGroup); bedGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { o.material.map && o.material.map.dispose(); o.material.dispose(); } }); bedGroup = null; }
  const dims = BEDS[P.bed];
  if (!dims) return;
  const [w, h] = dims;
  const [base, grain] = SURF[P.bedSurface] || SURF.textured;
  const dark = P.bedSurface === 'textured';
  const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 255 * grain * 0.28; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  // feines Raster alle 10 mm, kräftiger alle 50 mm
  const sx = S / w, sy = S / h;
  g.lineWidth = 1;
  for (let x = 0; x <= w; x += 10) { g.strokeStyle = dark ? (x % 50 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.13)') : (x % 50 ? 'rgba(0,0,0,0.05)' : 'rgba(0,0,0,0.14)'); g.beginPath(); g.moveTo(x * sx, 0); g.lineTo(x * sx, S); g.stroke(); }
  for (let y = 0; y <= h; y += 10) { g.strokeStyle = dark ? (y % 50 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.13)') : (y % 50 ? 'rgba(0,0,0,0.05)' : 'rgba(0,0,0,0.14)'); g.beginPath(); g.moveTo(0, y * sy); g.lineTo(S, y * sy); g.stroke(); }
  g.fillStyle = dark ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.4)';
  g.font = `600 ${S * 0.028}px system-ui, sans-serif`; g.textAlign = 'center';
  g.fillText(`${w} × ${h} mm  ·  vorne`, S / 2, S - S * 0.02);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  bedGroup = new THREE.Group();
  const top = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: dark ? 0.85 : 0.45, metalness: 0 }));
  top.position.z = -0.05;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 6, h + 6, 2), new THREE.MeshStandardMaterial({ color: '#25282d', roughness: 0.6, metalness: 0.3 }));
  frame.position.z = -1.7;
  bedGroup.add(frame, top);
  scene.add(bedGroup);
}

let meshes = [];
function makeMesh(soup, color) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(soup, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0 }));
}

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
(function loop() { controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop); })();

/* ---------- Update ---------- */
let model = null, timer = null, firstFit = true, lastDim = '', lastD = 0;
function update(delay = 60) {
  clearTimeout(timer);
  timer = setTimeout(rebuild, delay);
}
// Quer ↔ Hochkant: Seiten tauschen und alle Positionen mit drehen
function setOrientation(portrait) {
  if (P.width === P.height || (P.height > P.width) === portrait) return;
    [P.width, P.height] = [P.height, P.width];
  [P.magSpacingX, P.magSpacingY] = [P.magSpacingY, P.magSpacingX];
  if (P.nfcShape === 'rect') P.nfcRot = +P.nfcRot === 90 ? 0 : 90;
  P.hOffX = 0; P.hOffY = 0;
  P.qrX = P.qrY = 0; P.nfcX = P.nfcY = 0;  const c = { tl: P.rTL, tr: P.rTR, br: P.rBR, bl: P.rBL };
  if (portrait) { P.rTR = c.tl; P.rBR = c.tr; P.rBL = c.br; P.rTL = c.bl; }
  else { P.rTL = c.tr; P.rTR = c.br; P.rBR = c.bl; P.rBL = c.tl; }
  // Sinnvolle Neuanordnung: Quer → QR links / NFC rechts, Hochkant → QR oben / NFC unten
  if (P.layoutAuto) { /* wird bei jedem Neuaufbau automatisch angeordnet */ }
  else if (P.nfc) {
    if (portrait) P.nfcY = nfcShiftToEdge(qOf(P), -1, 'y'); else P.nfcX = nfcShiftToEdge(qOf(P), 1, 'x');
    Object.assign(P, placeQR(qOf(P), portrait ? 'top' : 'left', nfcBlock(qOf(P))));
  } else Object.assign(P, placeQR(qOf(P), 'center'));
  afterChange();
}
function qOf(p) {
  const q = { ...p, radii: [p.rTR, p.rTL, p.rBL, p.rBR], magCount: +p.magCount };
  if (!p.perCorner) q.radii = [p.radiusAll, p.radiusAll, p.radiusAll, p.radiusAll];
  return q;
}
let bedKey = '';
let lastLayout = null;
let growing = false;
function rebuild() {
  try { localStorage.setItem('wqm', JSON.stringify({ ...P, xray: false })); } catch {}
  const q = qOf(P);
  const warn = $('warn'), info = $('info');
  try {
    model = build(q);
    if (P.fitAuto && P.layoutAuto && P.autoSize && !growing && (!model.info.layoutOk || model.info.ms < 0.8)) {
      const r = fitPlateSize(q, 1.0);
      if (r && r.width > P.width) {
        growing = true; Object.assign(P, { width: r.width, height: r.height }); syncUI(); updateSummaries();
        model = build(qOf(P)); growing = false;
      }
    }
  } catch (e) {
    growing = false;
    warn.textContent = 'Fehler: ' + e.message; warn.style.display = 'block';
    return;
  }
  meshes.forEach(m => { scene.remove(m); m.geometry.dispose(); m.material.dispose(); });
  meshes = [makeMesh(model.base, P.baseColor), makeMesh(model.qr, P.qrColor)];
  if (model.frameSoup.length) meshes.push(makeMesh(model.frameSoup, P.frameColor));
  if (model.textSoup.length) meshes.push(makeMesh(model.textSoup, P.textColor));
  if (P.xray) {
    meshes[0].material.transparent = true; meshes[0].material.opacity = 0.35; meshes[0].material.depthWrite = false;
    if (model.nfcSoup.length) meshes.push(makeMesh(model.nfcSoup, '#18c5d8'));
  } else if (P.nfc && P.nfcMode === 'back') meshes.push(makeMesh(model.nfcSoup, '#18c5d8'));
  meshes.forEach(m => scene.add(m));
  if (bedKey !== P.bed + P.bedSurface) { bedKey = P.bed + P.bedSurface; setBed(); }
  lastLayout = model.info.layout;
  const i = model.info;
  info.innerHTML = `QR: ${i.n}×${i.n} Module · Modulgröße <b>${i.ms.toFixed(2)} mm</b> · QR-Fläche ${i.total.toFixed(1)} mm · ${i.modules} Quader`;
  if (model.nfc && model.nfc.mode === 'embedded') info.innerHTML += `<br>NFC: Druck <b>bei Z = ${model.nfc.z1.toFixed(2)} mm pausieren</b> (Hohlraum ${model.nfc.z0.toFixed(2)}–${model.nfc.z1.toFixed(2)} mm), Tag einlegen, fortsetzen.`;
  warn.style.display = model.warnings.length ? 'block' : 'none';
  warn.innerHTML = model.warnings.map(w => '⚠ ' + w).join('<br>');
  const dim = P.width + 'x' + (P.type === 'circle' ? P.width : P.height);
  const dmax = Math.max(P.width, P.type === 'circle' ? P.width : P.height);
  if (firstFit) { frame(); firstFit = false; }
  else if (dim !== lastDim && lastD) camera.position.sub(controls.target).multiplyScalar(dmax / lastD).add(controls.target);
  lastD = dmax;
  lastDim = dim;
}
function frame() {
  const d = Math.max(P.width, P.height || P.width);
  controls.target.set(0, 0, 0);
  camera.position.set(0, -d * 1.5, d * 1.9);
}
$('btnFront').onclick = frame;
$('btnXray').onclick = () => { P.xray = !P.xray; $('btnXray').setAttribute('aria-pressed', String(P.xray)); update(); };
$('btnBed').onclick = () => { const [bw, bh] = BEDS[P.bed] || [P.width, P.height || P.width]; const d = Math.max(bw, bh); controls.target.set(0, 0, 0); camera.position.set(0, -d * 1.05, d * 1.25); };
$('btnBack').onclick = () => { const d = Math.max(P.width, P.height || P.width); controls.target.set(0, 0, 0); camera.position.set(0, d * 0.5, -d * 2.2); };

/* ---------- Downloads ---------- */
async function download(blob, name) {
  // Im Artifact-Viewer sind normale Downloads gesperrt: dort über die Download-Funktion, als ZIP (STL/3MF sind dort nicht erlaubt)
  try {
    const dl = window.claude && (await window.claude.use('downloads'));
    if (dl) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await dl.save({ filename: name.replace(/\.[^.]+$/, '') + '.zip', data: zipSync({ [name]: bytes }) });
      return;
    }
  } catch (e) { if (e && e.code === 'declined') return; }
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const slug = () => (P.ssid || 'wlan').replace(/[^a-z0-9]+/gi, '_').slice(0, 24);
$('dl3mf').onclick = () => model && download(to3MF([{ name: 'Platte', soup: model.base, color: P.baseColor }, { name: 'QR-Code', soup: model.qr, color: P.qrColor }, { name: 'Rahmen', soup: model.frameSoup, color: P.frameColor }, { name: 'Text', soup: model.textSoup, color: P.textColor }]), `wifi-qrnfc-${slug()}.3mf`);
$('dlBase').onclick = () => model && download(toBinarySTL(model.base), `wifi-qrnfc-${slug()}-basis.stl`);
$('dlTxt').onclick = () => model && download(toBinarySTL(model.frameSoup, model.textSoup), `wifi-qrnfc-${slug()}-rahmen-text.stl`);
$('dlQr').onclick = () => model && download(toBinarySTL(model.qr), `wifi-qrnfc-${slug()}-qr.stl`);
$('dlAll').onclick = () => model && download(toBinarySTL(model.base, model.qr, model.frameSoup, model.textSoup), `wifi-qrnfc-${slug()}.stl`);
$('reset').onclick = () => { P = { ...DEFAULTS }; syncUI(); update(); };

resize(); syncUI(); rebuild();
