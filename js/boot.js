/**
 * boot.js — Roda antes de a página aparecer: aplica tema, fonte e "menos movimento"
 * salvos, para não piscar o visual errado. (Arquivo separado para permitir uma
 * Content-Security-Policy sem scripts embutidos.)
 */
(function () {
  try {
    var s = JSON.parse(localStorage.getItem('letra-palco:ajustes:v1') || '{}') || {};
    var d = document.documentElement;
    if (s.theme === 'light') d.setAttribute('data-theme', 'light');
    if (s.dyslexicFont) d.setAttribute('data-font', 'dyslexic');
    if (s.align === 'center') d.setAttribute('data-align', 'center');
    var reduce = typeof s.reduceMotion === 'boolean'
      ? s.reduceMotion
      : window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    d.setAttribute('data-motion', reduce ? 'reduce' : 'full');
    // A abertura com o logo aparece só na primeira vez que o app abre (por sessão).
    if (sessionStorage.getItem('letra-palco:abertura')) d.setAttribute('data-splash', 'off');
    else sessionStorage.setItem('letra-palco:abertura', '1');
  } catch (e) {
    /* sem localStorage: segue com o padrão */
  }
})();
