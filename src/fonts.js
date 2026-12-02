import * as THREE from 'three';
import opentype from 'opentype.js';
import interReg from '@fontsource/inter/files/inter-latin-400-normal.woff';
import interBold from '@fontsource/inter/files/inter-latin-700-normal.woff';
import montBold from '@fontsource/montserrat/files/montserrat-latin-700-normal.woff';
import oswald from '@fontsource/oswald/files/oswald-latin-600-normal.woff';
import bebas from '@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff';
import playfair from '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff';
import caveat from '@fontsource/caveat/files/caveat-latin-700-normal.woff';
import pacifico from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff';
import mono from '@fontsource/roboto-mono/files/roboto-mono-latin-500-normal.woff';

export const FONTS = {
  interBold: { name: 'Inter fett (modern)', data: interBold },
  interReg: { name: 'Inter normal', data: interReg },
  montBold: { name: 'Montserrat fett', data: montBold },
  oswald: { name: 'Oswald (schmal, kräftig)', data: oswald },
  bebas: { name: 'Bebas Neue (Versalien)', data: bebas },
  playfair: { name: 'Playfair (Serif)', data: playfair },
  caveat: { name: 'Caveat (Handschrift)', data: caveat },
  pacifico: { name: 'Pacifico (Schreibschrift)', data: pacifico },
  mono: { name: 'Roboto Mono', data: mono },
};

const cache = {};
let custom = null;
export let customName = '';

let fv = 0;
export const fontVersion = () => fv;
export function setCustomFont(buffer, name) {
  fv++;
  custom = opentype.parse(buffer);
  customName = name;
}

export function getFont(key) {
  if (key === 'custom' && custom) return custom;
  const f = FONTS[key] || FONTS.interBold;
  const k = FONTS[key] ? key : 'interBold';
  if (!cache[k]) {
    const u = f.data;
    cache[k] = opentype.parse(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength));
  }
  return cache[k];
}

/** Text → Array<THREE.Shape> (y nach oben, Grundlinie bei y = 0, Schriftgröße in mm). */
export function textShapes(font, text, size) {
  // Eigenes Layout (ohne GSUB/Ligaturen, da opentype.js manche Tabellen nicht unterstützt)
  const cmds = [];
  const scale = size / font.unitsPerEm;
  let x = 0, prev = null;
  for (const ch of Array.from(text)) {
    const g = font.charToGlyph(ch);
    if (prev) { try { x += (font.getKerningValue(prev, g) || 0) * scale; } catch { /* ohne Kerning */ } }
    cmds.push(...g.getPath(x, 0, size).commands);
    x += (g.advanceWidth || 0) * scale;
    prev = g;
  }
  const sp = new THREE.ShapePath();
  const Y = y => -y;
  for (const c of cmds) {
    if (c.type === 'M') sp.moveTo(c.x, Y(c.y));
    else if (c.type === 'L') sp.lineTo(c.x, Y(c.y));
    else if (c.type === 'Q') sp.quadraticCurveTo(c.x1, Y(c.y1), c.x, Y(c.y));
    else if (c.type === 'C') sp.bezierCurveTo(c.x1, Y(c.y1), c.x2, Y(c.y2), c.x, Y(c.y));
    else if (c.type === 'Z') sp.currentPath && sp.currentPath.closePath();
  }
  return sp.toShapes(false);
}
