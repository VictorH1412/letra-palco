/**
 * lugares.js — Lugares onde a Amanda canta: estatísticas, cidades e estados,
 * "faz tempo que não canta lá", lista colada, cidades do IBGE e links úteis.
 */
import { fold } from './store.js';
import { showMoney } from './financeiro.js';

export const UFS = [
  ['AC', 'Acre'], ['AL', 'Alagoas'], ['AP', 'Amapá'], ['AM', 'Amazonas'], ['BA', 'Bahia'], ['CE', 'Ceará'], ['DF', 'Distrito Federal'],
  ['ES', 'Espírito Santo'], ['GO', 'Goiás'], ['MA', 'Maranhão'], ['MT', 'Mato Grosso'], ['MS', 'Mato Grosso do Sul'], ['MG', 'Minas Gerais'],
  ['PA', 'Pará'], ['PB', 'Paraíba'], ['PR', 'Paraná'], ['PE', 'Pernambuco'], ['PI', 'Piauí'], ['RJ', 'Rio de Janeiro'], ['RN', 'Rio Grande do Norte'],
  ['RS', 'Rio Grande do Sul'], ['RO', 'Rondônia'], ['RR', 'Roraima'], ['SC', 'Santa Catarina'], ['SP', 'São Paulo'], ['SE', 'Sergipe'], ['TO', 'Tocantins'],
].map(([uf, name]) => ({ uf, name }));

export const PLACE_TYPES = [
  ['bar', 'Bar'],
  ['restaurante', 'Restaurante'],
  ['casa-de-show', 'Casa de show'],
  ['casamento', 'Casamento'],
  ['aniversario', 'Aniversário'],
  ['formatura', 'Formatura'],
  ['evento', 'Evento / festa da cidade'],
  ['particular', 'Festa particular'],
  ['outro', 'Outro'],
];
export const placeTypeName = (id) => PLACE_TYPES.find(([v]) => v === id)?.[1] || 'Outro';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Data do show: dia exato, só mês ("mar/2025") ou só ano ("2024"). */
export function showDateLabel(show) {
  const [y, m, d] = String(show?.date || '').split('-');
  if (!y) return '';
  if (show.datePrecision === 'year') return y;
  if (show.datePrecision === 'month') return `${MONTHS[Number(m) - 1]}/${y}`;
  return `${d}/${m}/${y}`;
}

function localDate(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return y ? new Date(y, (m || 1) - 1, d || 1) : null;
}
const daysBetween = (a, b) => Math.round((b - a) / 86400000);

/** Números de cada lugar: quantos shows, primeira e última vez, há quantos dias, lucro. */
export function placeStats(data, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const rows = new Map(Object.values(data.places || {}).map((p) => [p.id, { place: p, shows: 0, first: null, last: null, firstShow: null, lastShow: null, daysSince: null, totalSec: 0, profit: 0 }]));
  for (const s of Object.values(data.shows || {})) {
    const r = rows.get(s.placeId);
    if (!r || !s.date) continue;
    r.shows++;
    if (!r.first || s.date < r.first) {
      r.first = s.date;
      r.firstShow = s;
    }
    if (!r.last || s.date > r.last) {
      r.last = s.date;
      r.lastShow = s;
    }
    r.totalSec += Number(s.durationSec) || 0;
    r.profit += showMoney(s).profit;
  }
  for (const r of rows.values()) if (r.last) r.daysSince = daysBetween(localDate(r.last), today);
  return [...rows.values()].sort((a, b) => b.shows - a.shows || a.place.name.localeCompare(b.place.name, 'pt-BR'));
}

/** Lugares por cidade (para o mapa) e totais. */
export function mapStats(data, cityIndex = null) {
  const counts = new Map();
  for (const s of Object.values(data.shows || {})) if (s.placeId) counts.set(s.placeId, (counts.get(s.placeId) || 0) + 1);
  const byCity = new Map();
  for (const p of Object.values(data.places || {})) {
    if (!p.city) continue;
    const key = `${p.uf}|${fold(p.city)}`;
    const c = byCity.get(key) || { key, city: p.city, uf: p.uf, places: 0, shows: 0, names: [], lat: null, lng: null };
    c.places++;
    c.shows += counts.get(p.id) || 0;
    c.names.push(p.name);
    if (c.lat === null) {
      const hit = cityIndex?.find(p.city, p.uf);
      if (hit) {
        c.lat = hit.lat;
        c.lng = hit.lng;
      }
    }
    byCity.set(key, c);
  }
  const list = [...byCity.values()].sort((a, b) => b.shows - a.shows || b.places - a.places || a.city.localeCompare(b.city, 'pt-BR'));
  return { places: Object.keys(data.places || {}).length, cities: list.length, states: [...new Set(list.map((c) => c.uf).filter(Boolean))].sort(), byCity: list };
}

/** Lugares onde ela não canta há mais de `days` dias (mais antigo primeiro). */
export function stalePlaces(data, now = new Date(), days = 90) {
  return placeStats(data, now)
    .filter((r) => r.last && r.daysSince > days)
    .sort((a, b) => b.daysSince - a.daysSince);
}

/* ------------------------------------------------------ cidades do IBGE */

/** Índice das cidades (data/municipios.json): procura sem acento e sem maiúsculas. */
export function createCityIndex(json) {
  const map = new Map();
  const byUf = json?.uf || {};
  for (const [uf, rows] of Object.entries(byUf)) {
    for (const [name, lat, lng] of rows) map.set(`${uf}|${fold(name)}`, { name, uf, lat, lng });
  }
  return {
    find(name, uf) {
      return map.get(`${String(uf || '').toUpperCase()}|${fold(name)}`) || null;
    },
    list(uf) {
      return (byUf[String(uf || '').toUpperCase()] || []).map((r) => r[0]);
    },
    get size() {
      return map.size;
    },
  };
}

/**
 * Lista colada, um lugar por linha:
 *   "Bar do Zé - Ourinhos/SP"   "Espaço Villa Verde, Londrina - PR"   "Restaurante; Jacarezinho; PR"
 */
export function parsePlaceList(text, cityIndex) {
  const places = [];
  const errors = [];
  String(text || '')
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const line = raw.trim();
      if (!line) return;
      let name;
      let city;
      let uf;
      if (line.includes(';')) [name, city, uf] = line.split(';').map((x) => x.trim());
      else {
        const m = line.match(/^(.+?)\s*[-–,]\s*([^-–,;/]+?)\s*[/\-–,]\s*([A-Za-z]{2})$/);
        if (m) [, name, city, uf] = m;
      }
      if (!name || !city || !uf || !/^[A-Za-z]{2}$/.test(uf)) {
        errors.push({ line: i + 1, text: line, reason: 'Falta a cidade e o estado (ex.: Bar do Zé - Ourinhos/SP).' });
        return;
      }
      const hit = cityIndex?.find(city, uf);
      if (cityIndex && !hit) {
        errors.push({ line: i + 1, text: line, reason: `Não encontrei a cidade “${city}” em ${uf.toUpperCase()}.` });
        return;
      }
      places.push({ name: name.trim(), city: hit ? hit.name : city.trim(), uf: uf.toUpperCase(), lat: null, lng: null });
    });
  return { places, errors };
}

/* ------------------------------------------------------------- links */

/** Link do WhatsApp (Brasil): "(14) 99999-0000" → https://wa.me/5514999990000 */
export function whatsappLink(phone, text = '') {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  if (!(digits.startsWith('55') && (digits.length === 12 || digits.length === 13))) return null;
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** Link para abrir o lugar no Google Maps (ponto exato, se houver; senão pelo nome e cidade). */
export function mapsLink(place) {
  const q = Number.isFinite(place?.lat) && Number.isFinite(place?.lng) ? `${place.lat},${place.lng}` : [place?.name, place?.address, place?.city ? `${place.city}${place.uf ? ` - ${place.uf}` : ''}` : ''].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}
