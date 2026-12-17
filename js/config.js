/**
 * config.js — Configurações gerais do Letra Palco.
 * Usado pelo site (navegador) e pelo proxy opcional (servidor).
 */

export const APP_NAME = 'Letra Palco';
export const APP_VERSION = '1.0.0';

/** Troque pelo endereço do seu site ou repositório depois de publicar. */
export const APP_URL = 'https://amandalopes-oficial.netlify.app/';

/** Identificação enviada ao LRCLIB no header "Lrclib-Client" (pedido da própria API). */
export const LRCLIB_CLIENT = `${APP_NAME} v${APP_VERSION} (${APP_URL})`;

/**
 * Identidade da artista. Para usar o Letra Palco com outra cantora, troque estes
 * dados e os arquivos da pasta brand/ (logo, monograma e foto) e icons/.
 */
export const ARTIST = Object.freeze({
  name: 'Amanda Lopes',
  firstName: 'Amanda',
  instagram: 'amandalopescantora_',
});

/** Endereço da API aberta do LRCLIB (não precisa de chave). */
export const LRCLIB_BASE = 'https://lrclib.net/api';

/** Caminho do proxy opcional (Vercel/Netlify). Só é usado se a chamada direta falhar. */
export const PROXY_PATH = '/api/lrclib';
