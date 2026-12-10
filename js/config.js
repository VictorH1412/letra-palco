/**
 * config.js — Configurações gerais do Letra Palco.
 * Usado pelo site (navegador) e pelo proxy opcional (servidor).
 */

export const APP_NAME = 'Letra Palco';
export const APP_VERSION = '1.0.0';

/** Troque pelo endereço do seu site ou repositório depois de publicar. */
export const APP_URL = 'https://github.com/seu-usuario/letra-palco';

/** Identificação enviada ao LRCLIB no header "Lrclib-Client" (pedido da própria API). */
export const LRCLIB_CLIENT = `${APP_NAME} v${APP_VERSION} (${APP_URL})`;

/** Endereço da API aberta do LRCLIB (não precisa de chave). */
export const LRCLIB_BASE = 'https://lrclib.net/api';

/** Caminho do proxy opcional (Vercel/Netlify). Só é usado se a chamada direta falhar. */
export const PROXY_PATH = '/api/lrclib';
