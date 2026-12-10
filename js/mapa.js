/**
 * mapa.js — Mapa do Brasil desenhado no próprio app (funciona sem internet).
 * Contorno dos estados: data/brasil.json (Natural Earth, domínio público), gerado por tools/build-geo.py.
 * Cidades: data/municipios.json (IBGE).  Mesma projeção do script: equiretangular ajustada ao Brasil.
 */
import { createCityIndex } from './lugares.js';

const NS = 'http://www.w3.org/2000/svg';
const LON0 = -54;
const LAT0 = -15;
const KX = Math.cos((LAT0 * Math.PI) / 180);

/** Latitude/longitude → coordenadas do desenho (centésimos de grau). */
export function project(lat, lng) {
  return [Math.round((lng - LON0) * KX * 100), Math.round(-(lat - LAT0) * 100)];
}

let geoPromise = null;
let citiesPromise = null;
export function loadGeo() {
  geoPromise ??= fetch('data/brasil.json').then((r) => {
    if (!r.ok) throw new Error('mapa indisponível');
    return r.json();
  });
  return geoPromise.catch((e) => {
    geoPromise = null;
    throw e;
  });
}
export function loadCities() {
  citiesPromise ??= fetch('data/municipios.json').then((r) => {
    if (!r.ok) throw new Error('cidades indisponíveis');
    return r.json().then(createCityIndex);
  });
  return citiesPromise.catch((e) => {
    citiesPromise = null;
    throw e;
  });
}

/** Caixa (x, y, largura, altura) de um caminho "M x y l dx dy ... z". */
export function pathBox(d) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let x = 0;
  let y = 0;
  const re = /([MlLz])\s*(-?\d+)?\s*(-?\d+)?/g;
  let m;
  while ((m = re.exec(d))) {
    if (m[1] === 'M' || m[1] === 'L') {
      x = Number(m[2]);
      y = Number(m[3]);
    } else if (m[1] === 'l') {
      x += Number(m[2]);
      y += Number(m[3]);
    } else continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function el(tag, attrs = {}, text = '') {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) node.setAttribute(k, String(v));
  if (text) node.textContent = text;
  return node;
}

/**
 * Desenha o mapa.
 * @param {object} geo data/brasil.json
 * @param {{key, city, uf, lat, lng, shows, places}[]} cities cidades com lugares
 * @param {{fit:'pontos'|'brasil', selected?:string, onSelect?:(key)=>void, title:string, desc:string}} opts
 */
export function drawMap(geo, cities, { fit = 'pontos', selected = null, onSelect = null, title = '', desc = '' } = {}) {
  const boxes = Object.entries(geo.states).map(([uf, s]) => [uf, pathBox(s.d)]);
  const all = boxes.reduce((a, [, b]) => ({ x1: Math.min(a.x1, b.x), y1: Math.min(a.y1, b.y), x2: Math.max(a.x2, b.x + b.w), y2: Math.max(a.y2, b.y + b.h) }), { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
  const pts = cities.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng)).map((c) => ({ ...c, xy: project(c.lat, c.lng) }));
  const visited = new Set(cities.map((c) => c.uf));

  // Enquadramento: o Brasil todo ou só a região das cidades (com folga, no mínimo ~6 graus).
  let { x1, y1, x2, y2 } = all;
  if (fit === 'pontos' && pts.length) {
    const xs = pts.map((p) => p.xy[0]);
    const ys = pts.map((p) => p.xy[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const w = Math.max(1100, (Math.max(...xs) - Math.min(...xs)) * 1.6);
    const hgt = Math.max(825, (Math.max(...ys) - Math.min(...ys)) * 1.6);
    const half = Math.max(w, hgt * (4 / 3)) / 2;
    x1 = cx - half;
    x2 = cx + half;
    y1 = cy - (half * 3) / 4;
    y2 = cy + (half * 3) / 4;
  } else {
    const pad = 40;
    x1 -= pad;
    y1 -= pad;
    x2 += pad;
    y2 += pad;
  }
  const vw = x2 - x1;
  const svg = el('svg', { viewBox: `${x1} ${y1} ${vw} ${y2 - y1}`, class: 'map-svg', role: 'img', 'aria-labelledby': 'map-title map-desc', preserveAspectRatio: 'xMidYMid meet' });
  svg.append(el('title', { id: 'map-title' }, title), el('desc', { id: 'map-desc' }, desc));

  const states = el('g', { class: 'map-states' });
  for (const [uf, s] of Object.entries(geo.states)) {
    const path = el('path', { d: s.d, class: `map-uf${visited.has(uf) ? ' is-visited' : ''}`, 'vector-effect': 'non-scaling-stroke' });
    path.append(el('title', {}, s.name));
    states.append(path);
  }
  svg.append(states);

  // Siglas dos estados (só no enquadramento do Brasil todo).
  if (fit !== 'pontos') {
    const labels = el('g', { class: 'map-uf-labels', 'aria-hidden': 'true' });
    for (const [uf, b] of boxes) {
      if (b.w < 120 && b.h < 120) continue; // estados pequenos ficariam apertados
      labels.append(el('text', { x: b.x + b.w / 2, y: b.y + b.h / 2, 'font-size': vw / 55, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, uf));
    }
    svg.append(labels);
  }

  // Um ponto por cidade; maior onde ela cantou mais vezes.
  const dots = el('g', { class: 'map-dots' });
  const maxShows = Math.max(1, ...pts.map((p) => p.shows));
  const base = vw / 90;
  for (const p of pts.sort((a, b) => b.shows - a.shows)) {
    const r = base * (0.8 + 1.2 * Math.sqrt(p.shows / maxShows));
    const g = el('g', { class: `map-dot${p.key === selected ? ' is-selected' : ''}`, 'data-key': p.key });
    g.append(el('circle', { cx: p.xy[0], cy: p.xy[1], r: r * 1.9, class: 'map-hit' })); // área de toque maior que o ponto
    g.append(el('circle', { cx: p.xy[0], cy: p.xy[1], r, class: 'map-point', 'vector-effect': 'non-scaling-stroke' }));
    g.append(el('title', {}, `${p.city}/${p.uf}: ${p.places} ${p.places === 1 ? 'lugar' : 'lugares'}, ${p.shows} ${p.shows === 1 ? 'show' : 'shows'}`));
    if (onSelect) g.addEventListener('click', () => onSelect(p.key));
    dots.append(g);
  }
  svg.append(dots);

  // Nome das cidades principais quando o mapa mostra só a região dela.
  // Nomes não se atropelam: um nome só entra se não encostar em outro já escrito.
  if (fit === 'pontos') {
    const names = el('g', { class: 'map-names', 'aria-hidden': 'true' });
    const size = vw / 42;
    const placed = [];
    for (const p of pts.slice(0, 8)) {
      const w = p.city.length * size * 0.6;
      const box = { x1: p.xy[0] - w / 2, x2: p.xy[0] + w / 2, y1: p.xy[1] - base * 2.6 - size, y2: p.xy[1] - base * 2.6 + size * 0.3 };
      if (placed.some((b) => box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1)) continue;
      placed.push(box);
      names.append(el('text', { x: p.xy[0], y: p.xy[1] - base * 2.6, 'font-size': size, 'text-anchor': 'middle' }, p.city));
    }
    svg.append(names);
  }
  return svg;
}
