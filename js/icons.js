/** icons.js — Desenhos (SVG 24×24) usados na interface. Todos decorativos (aria-hidden). */

export const PATHS = {
  home: 'M12 3 2.5 11.2l1.3 1.5L5 11.7V21h5.5v-6h3v6H19v-9.3l1.2 1 1.3-1.5L12 3Zm5 16h-1.5v-6h-7v6H7V10l5-4.3 5 4.3v9Z',
  note: 'M9 3h11v13.5a3.5 3.5 0 1 1-2-3.16V8h-7v10.5A3.5 3.5 0 1 1 9 15.34V3Zm2 2v1h7V5h-7ZM5.5 17a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm11-2a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z',
  list: 'M3 5h2v2H3V5Zm4 0h14v2H7V5Zm-4 6h2v2H3v-2Zm4 0h14v2H7v-2Zm-4 6h2v2H3v-2Zm4 0h14v2H7v-2Z',
  mic: 'M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11h-2Z',
  calendar: 'M7 2h2v2h6V2h2v2h3a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3V2ZM5 9v10h14V9H5Zm0-3v1h14V6H5Zm2 5h3v3H7v-3Z',
  chart: 'M4 3h2v16h15v2H4V3Zm4 9h3v5H8v-5Zm5-5h3v10h-3V7Zm5 3h3v7h-3v-7Z',
  trophy: 'M7 2h10v2h4v3a5 5 0 0 1-4.6 5 5 5 0 0 1-3.4 2.9V18h3v2H8v-2h3v-3.1A5 5 0 0 1 7.6 12 5 5 0 0 1 3 7V4h4V2Zm0 4H5v1a3 3 0 0 0 2 2.8V6Zm10 0v3.8A3 3 0 0 0 19 7V6h-2ZM9 4v6a3 3 0 0 0 6 0V4H9Z',
  sliders: 'M3 6h10.2a3 3 0 0 1 5.6 0H21v2h-2.2a3 3 0 0 1-5.6 0H3V6Zm13 2a1 1 0 1 0 0-2 1 1 0 0 0 0 2ZM3 16h2.2a3 3 0 0 1 5.6 0H21v2H10.8a3 3 0 0 1-5.6 0H3v-2Zm5 2a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z',
  star: 'm12 3.3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.8l-5.4 3 1.2-6-4.5-4.2 6.1-.7L12 3.3Zm0 4.8-1.3 2.8-3 .3 2.2 2.1-.6 3 2.7-1.5 2.7 1.5-.6-3 2.2-2.1-3-.3L12 8.1Z',
  starFill: 'm12 3.3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.8l-5.4 3 1.2-6-4.5-4.2 6.1-.7L12 3.3Z',
  sparkle: 'M12 1.5c.5 5.6 4.9 10 10.5 10.5-5.6.5-10 4.9-10.5 10.5C11.5 16.9 7.1 12.5 1.5 12 7.1 11.5 11.5 7.1 12 1.5Z',
  plus: 'M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7V4Z',
  search: 'M10.5 3a7.5 7.5 0 0 1 5.96 12.06l4.24 4.24-1.42 1.42-4.24-4.24A7.5 7.5 0 1 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Z',
  play: 'M7 4v16l13-8L7 4Z',
  pause: 'M6 4h4v16H6V4Zm8 0h4v16h-4V4Z',
  edit: 'm15.2 3.4 5.4 5.4L9 20.4H3.6V15L15.2 3.4Zm0 2.8L5.6 15.8v2.6h2.6l9.6-9.6-2.6-2.6Z',
  trash: 'M9 3h6l1 1h4v2H4V4h4l1-1Zm-3 5h12l-1 13H7L6 8Zm3 2v9h2v-9H9Zm4 0v9h2v-9h-2Z',
  copy: 'M8 3h11a2 2 0 0 1 2 2v11h-2V5H8V3ZM5 7h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm0 2v10h10V9H5Z',
  grip: 'M8 4h3v3H8V4Zm5 0h3v3h-3V4ZM8 10.5h3v3H8v-3Zm5 0h3v3h-3v-3ZM8 17h3v3H8v-3Zm5 0h3v3h-3v-3Z',
  up: 'M12 5.2 19.4 12.6 18 14l-5-5v10.8h-2V9l-5 5-1.4-1.4L12 5.2Z',
  down: 'M12 18.8 4.6 11.4 6 10l5 5V4.2h2V15l5-5 1.4 1.4-7.4 7.4Z',
  next: 'M8.6 19.4 16 12 8.6 4.6 10 3.2l8.8 8.8-8.8 8.8-1.4-1.4Z',
  prev: 'M15.4 4.6 8 12l7.4 7.4-1.4 1.4L5.2 12 14 3.2l1.4 1.4Z',
  close: 'M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4 6.4 5Z',
  check: 'M9.5 16.2 4.8 11.5l-1.4 1.4 6.1 6.1L21 7.5l-1.4-1.4L9.5 16.2Z',
  circle: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z',
  circleCheck: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm4.3 6.3L10.5 14l-2.8-2.8-1.4 1.4 4.2 4.2 7.2-7.1-1.4-1.4Z',
  circlePlay: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm-2 3.8 6 4.2-6 4.2V7.8Z',
  lock: 'M12 2a5 5 0 0 1 5 5v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1V7a5 5 0 0 1 5-5Zm0 2a3 3 0 0 0-3 3v3h6V7a3 3 0 0 0-3-3ZM6 12v8h12v-8H6Zm6 2a1.5 1.5 0 0 1 1 2.6V18h-2v-1.4a1.5 1.5 0 0 1 1-2.6Z',
  unlock: 'M12 2a5 5 0 0 1 5 5h-2a3 3 0 0 0-6 0v3h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1V7a5 5 0 0 1 5-5ZM6 12v8h12v-8H6Zm6 2a1.5 1.5 0 0 1 1 2.6V18h-2v-1.4a1.5 1.5 0 0 1 1-2.6Z',
  timer: 'M9 1h6v2H9V1Zm3 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 2a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm-1 2h2v5.4l3.2 1.9-1 1.7-4.2-2.5V8Zm7.3-3.7 1.4-1.4 2 2-1.4 1.4-2-2Z',
  screen: 'M3 4h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-8v2h4v2H7v-2h4v-2H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm1 2v10h16V6H4Z',
  heart: 'M12 21 3.5 12.6A5.4 5.4 0 0 1 12 5.9a5.4 5.4 0 0 1 8.5 6.7L12 21Zm0-2.8 7-7a3.4 3.4 0 1 0-5.6-3.8L12 9.6l-1.4-2.2A3.4 3.4 0 1 0 5 11.2l7 7Z',
  hat: 'M8 5c1.7 0 2.6 1 4 1s2.3-1 4-1c1.5 0 2.4 2.6 2.8 6.3 1.6.4 3.2 1.1 3.2 2.2 0 2-4.5 3.5-10 3.5S2 15.5 2 13.5c0-1.1 1.6-1.8 3.2-2.2C5.6 7.6 6.5 5 8 5Zm0 2c-.6.6-1 2.7-1.2 5.1 1.6.2 3.3.4 5.2.4s3.6-.2 5.2-.4C17 9.7 16.6 7.6 16 7c-1 .1-2.2 1-4 1s-3-.9-4-1Z',
  road: 'M10 3h4l.3 3h-4.6L10 3Zm-.5 5h5l.4 4H9.1l.4-4ZM8.9 14h6.2l.5 5H8.4l.5-5ZM4 3h2L3.5 21h-2L4 3Zm14 0h2l2.5 18h-2L18 3Z',
  book: 'M5 3h12a2 2 0 0 1 2 2v12H7a1 1 0 0 0 0 2h12v2H7a3 3 0 0 1-3-3V4a1 1 0 0 1 1-1Zm1 2v10.2c.3-.1.6-.2 1-.2h10V5H6Z',
  wave: 'M2 11h2v2H2v-2Zm4-3h2v8H6V8Zm4-5h2v18h-2V3Zm4 4h2v10h-2V7Zm4 2h2v6h-2V9Z',
  upload: 'M12 2.6 17.4 8 16 9.4l-3-3V16h-2V6.4l-3 3L6.6 8 12 2.6ZM4 18h16v2H4v-2Z',
  download: 'M11 3h2v9.6l3-3 1.4 1.4-5.4 5.4L6.6 11 8 9.6l3 3V3ZM4 18h16v2H4v-2Z',
  refresh: 'M12 4a8 8 0 0 1 7.4 5H17v2h6V5h-2v2.3A10 10 0 0 0 2 12h2a8 8 0 0 1 8-8Zm8 8a8 8 0 0 1-15.4 3H7v-2H1v6h2v-2.3A10 10 0 0 0 22 12h-2Z',
  more: 'M5 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z',
  flag: 'M5 2h2v1h12l-2.5 5L19 13H7v9H5V2Zm2 3v6h8.8l-1.5-3 1.5-3H7Z',
  history: 'M12 3a9 9 0 1 1-8.5 12h2.1A7 7 0 1 0 6 7.6L8.4 10H2V3.6l2.6 2.6A9 9 0 0 1 12 3Zm-1 4h2v5l3.5 2.1-1 1.7L11 13V7Z',
  pin: 'M12 2a7 7 0 0 1 7 7c0 5-7 13-7 13S5 14 5 9a7 7 0 0 1 7-7Zm0 2a5 5 0 0 0-5 5c0 3 3.6 7.8 5 9.7 1.4-1.9 5-6.7 5-9.7a5 5 0 0 0-5-5Zm0 2.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z',
  quote: 'M4 6h6v6H7a3 3 0 0 0 3 3v2a5 5 0 0 1-5-5V6Zm10 0h6v6h-3a3 3 0 0 0 3 3v2a5 5 0 0 1-5-5V6Z',
  fullscreen: 'M4 4h6v2H6v4H4V4Zm10 0h6v6h-2V6h-4V4ZM4 14h2v4h4v2H4v-6Zm14 0h2v6h-6v-2h4v-4Z',
  image: 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm1 2v11.6l4-4 3 3 4-5 3 3.8V5H5Zm3 1.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z',
  bell: 'M12 2a6 6 0 0 1 6 6v5l2 3v1H4v-1l2-3V8a6 6 0 0 1 6-6Zm0 2a4 4 0 0 0-4 4v5.6L7.1 15h9.8l-.9-1.4V8a4 4 0 0 0-4-4Zm-2 15h4a2 2 0 0 1-4 0Z',
};

const NS = 'http://www.w3.org/2000/svg';

/** <svg> com o desenho pedido (decorativo). */
export function icon(name, className = '') {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name] || PATHS.circle);
  path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}
