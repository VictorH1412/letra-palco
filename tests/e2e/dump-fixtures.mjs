// Gera as respostas simuladas do LRCLIB em JSON para o teste no navegador (tests/e2e/test_site.py).
import { SEARCH_EVIDENCIAS, SEARCH_AQUARELA, SEARCH_TREM, BY_ID } from '../fixtures/lrclib.mjs';

process.stdout.write(
  JSON.stringify({
    evidencias: SEARCH_EVIDENCIAS,
    aquarela: SEARCH_AQUARELA,
    trem: SEARCH_TREM,
    byId: Object.fromEntries(BY_ID),
  }),
);
