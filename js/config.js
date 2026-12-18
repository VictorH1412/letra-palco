/**
 * config.js — Configurações gerais do Letra Palco.
 * Usado pelo site (navegador) e pelo proxy opcional (servidor).
 */

import { APP_URL, ARTIST, EDITION } from './edicao.js';

export const APP_NAME = 'Letra Palco';
export const APP_VERSION = '1.0.0';

/** Endereço, identidade e o que muda em cada edição ficam em edicao.js. */
export { APP_URL, ARTIST, EDITION };

/** Identificação enviada ao LRCLIB no header "Lrclib-Client" (pedido da própria API). */
export const LRCLIB_CLIENT = `${APP_NAME} v${APP_VERSION} (${APP_URL})`;

/** Título da tela inicial: "Amanda Lopes · Letra Palco" ou só "Letra Palco". */
export const HOME_TITLE = ARTIST.name ? `${ARTIST.name} · ${APP_NAME}` : APP_NAME;

/** Como os textos falam de quem canta: "a Amanda" ou "você" (edição padrão). */
export const WHO = ARTIST.firstName ? `a ${ARTIST.firstName}` : 'você';

/** Endereço da API aberta do LRCLIB (não precisa de chave). */
export const LRCLIB_BASE = 'https://lrclib.net/api';

/** Caminho do proxy opcional (Vercel/Netlify). Só é usado se a chamada direta falhar. */
export const PROXY_PATH = '/api/lrclib';
