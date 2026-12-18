/**
 * /api/licenca — O app confere o código de acesso (edição padrão, por assinatura).
 * A lógica está em netlify/lib/licencas.mjs (com testes).
 */
import { getStore } from '@netlify/blobs';
import { handleCheck, LICENSE_STORE } from '../lib/licencas.mjs';

export default async (req) => handleCheck(req, getStore({ name: LICENSE_STORE, consistency: 'strong' }));

export const config = { path: '/api/licenca' };
