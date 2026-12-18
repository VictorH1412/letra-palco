/**
 * licenca.js — Acesso ao app na edição padrão (assinatura).
 *
 * - Primeira vez que abre: teste grátis de alguns dias (trialDays).
 * - Com código de acesso: o app confere no servidor (/api/licenca) quando tem internet.
 *   Assinatura com data: funciona até a data + uma tolerância (graceDays), para
 *   show sem internet ou pagamento atrasado. Assinatura sem data (até cancelar):
 *   precisa conferir online pelo menos a cada offlineDays dias.
 * - Se o servidor estiver fora do ar, ninguém é bloqueado por isso.
 */
import { normalizeCode, formatCode } from './nuvem.js';

export const LICENSE_KEY = 'letra-palco:licenca:v1';
const DAY = 86400000;
const RECHECK_MS = 6 * 3600 * 1000;

/**
 * @param {object} o
 * @param {Storage} o.storage
 * @param {typeof fetch} o.fetch
 * @param {() => number} [o.now]
 * @param {() => boolean} [o.online]
 */
export function createLicense({
  storage,
  fetch,
  now = () => Date.now(),
  online = () => navigator.onLine !== false,
  endpoint = 'api/licenca',
  trialDays = 7,
  graceDays = 7,
  offlineDays = 30,
  random = (arr) => crypto.getRandomValues(arr),
}) {
  let state = read();
  const listeners = new Set();

  function read() {
    let s = null;
    try {
      s = JSON.parse(storage.getItem(LICENSE_KEY) || 'null');
    } catch {
      s = null;
    }
    const out = {
      code: typeof s?.code === 'string' ? normalizeCode(s.code) : null,
      validUntil: Number.isFinite(s?.validUntil) ? s.validUntil : null,
      checkedAt: Number.isFinite(s?.checkedAt) ? s.checkedAt : null,
      revoked: s?.revoked === true,
      device: typeof s?.device === 'string' && /^[a-f0-9]{32}$/.test(s.device) ? s.device : null,
      trialStart: Number.isFinite(s?.trialStart) ? s.trialStart : null,
    };
    let changed = false;
    if (!out.device) {
      out.device = [...random(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      changed = true;
    }
    if (!out.trialStart) {
      out.trialStart = now();
      changed = true;
    }
    if (changed) save(out);
    return out;
  }

  function save(s) {
    try {
      storage.setItem(LICENSE_KEY, JSON.stringify(s));
    } catch {
      /* sem armazenamento: vale só enquanto o app estiver aberto */
    }
  }

  function set(patch) {
    state = { ...state, ...patch };
    save(state);
    for (const fn of listeners) fn(api.status());
  }

  const daysUntil = (t) => Math.max(0, Math.ceil((t - now()) / DAY));

  /** Pergunta ao servidor. Devolve { ok, validoAte } ou { error, max }. */
  async function ask(code) {
    if (!online()) return { error: 'offline' };
    let res;
    try {
      res = await fetch(endpoint, { headers: { 'X-Licenca': code, 'X-Aparelho': state.device }, cache: 'no-store' });
    } catch {
      return { error: 'rede' };
    }
    let body = {};
    try {
      body = await res.json();
    } catch {
      body = {};
    }
    if (res.ok) return { ok: true, validoAte: body.validoAte ?? null };
    if (res.status === 404) return { error: 'nao-existe' };
    if (res.status === 403 && body.erro === 'aparelhos') return { error: 'aparelhos', max: body.max };
    if (res.status === 403) return { error: 'cancelado' };
    if (res.status === 400) return { error: 'formato' };
    return { error: 'rede' }; // servidor fora do ar: tratado como falta de conexão
  }

  const api = {
    /** Código ativo, formatado (ou null). */
    get code() {
      return state.code ? formatCode(state.code) : null;
    },

    /**
     * Situação do acesso:
     *   ativa {until?, daysLeft?} · tolerancia {until, daysLeft} · teste {daysLeft}
     *   conferir (precisa de internet uma vez) · vencida {reason?} · bloqueada (teste acabou)
     */
    status() {
      if (state.code) {
        if (state.revoked) return { kind: 'vencida', reason: 'cancelado' };
        if (state.validUntil === null) {
          return now() - (state.checkedAt ?? 0) <= offlineDays * DAY ? { kind: 'ativa' } : { kind: 'conferir' };
        }
        if (now() <= state.validUntil) return { kind: 'ativa', until: state.validUntil, daysLeft: daysUntil(state.validUntil) };
        const graceEnd = state.validUntil + graceDays * DAY;
        if (now() <= graceEnd) return { kind: 'tolerancia', until: state.validUntil, daysLeft: daysUntil(graceEnd) };
        return { kind: 'vencida' };
      }
      const trialEnd = state.trialStart + trialDays * DAY;
      if (now() < trialEnd) return { kind: 'teste', daysLeft: daysUntil(trialEnd) };
      return { kind: 'bloqueada' };
    },

    /** Pode usar o app agora? */
    allowed() {
      return ['ativa', 'tolerancia', 'teste'].includes(api.status().kind);
    },

    /** Ativa um código. @returns {Promise<{ok:true}|{ok:false,error:string,max?:number}>} */
    async activate(text) {
      const code = normalizeCode(text);
      if (!code) return { ok: false, error: 'formato' };
      const r = await ask(code);
      if (!r.ok) return { ok: false, error: r.error, ...(r.max ? { max: r.max } : {}) };
      set({ code, validUntil: r.validoAte ? Date.parse(r.validoAte) : null, checkedAt: now(), revoked: false });
      return { ok: true };
    },

    /**
     * Confere de novo no servidor (renovação, cancelamento).
     * @returns {Promise<'sem-codigo'|'offline'|'cedo'|'ok'|'revogado'|'rede'>}
     */
    async refresh({ force = false } = {}) {
      if (!state.code) return 'sem-codigo';
      if (!online()) return 'offline';
      if (!force && state.checkedAt && now() - state.checkedAt < RECHECK_MS && !state.revoked) return 'cedo';
      const r = await ask(state.code);
      if (r.ok) {
        set({ validUntil: r.validoAte ? Date.parse(r.validoAte) : null, checkedAt: now(), revoked: false });
        return 'ok';
      }
      if (r.error === 'cancelado' || r.error === 'nao-existe') {
        set({ revoked: true, checkedAt: now() });
        return 'revogado';
      }
      return r.error === 'offline' ? 'offline' : 'rede';
    },

    /** Tira o código deste aparelho (para digitar outro). */
    forget() {
      set({ code: null, validUntil: null, checkedAt: null, revoked: false });
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return api;
}
