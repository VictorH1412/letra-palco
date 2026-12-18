/**
 * /api/admin/licencas — Painel do Victor: cria, renova e cancela códigos de acesso.
 * Só entra quem tem a chave do painel. A Netlify guarda apenas o SHA-256 dela,
 * na variável LETRA_ADMIN_HASH do site (sem ela, o painel fica desligado).
 */
import { getStore } from '@netlify/blobs';
import { handleAdmin, LICENSE_STORE } from '../lib/licencas.mjs';

const adminHash = () => globalThis.Netlify?.env?.get?.('LETRA_ADMIN_HASH') ?? process.env.LETRA_ADMIN_HASH ?? '';

export default async (req) => handleAdmin(req, getStore({ name: LICENSE_STORE, consistency: 'strong' }), { adminHash: adminHash() });

export const config = { path: '/api/admin/licencas' };
