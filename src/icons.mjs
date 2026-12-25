const paths = {
  expand: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6M3 3l6 6M21 3l-6 6M21 21l-6-6M3 21l6-6',
  ruler: 'M3 15 15 3l6 6L9 21zM12 6l3 3M9 9l2 2M6 12l3 3',
  slice: 'M3 17l9 4 9-4M3 12l9 4 9-4M3 7l9 4 9-4-9-4z',
  mesh: 'M3 6l9-4 9 4v12l-9 4-9-4zM3 6l9 5 9-5M12 11v11M3 18l9-7 9 7',
  book: 'M12 6C8 3 5 3 2 4v15q5-2 10 1 5-3 10-1V4q-5-1-10 2v14',
  out: 'M5 14v5h14v-5M12 14V3M8 7l4-4 4 4',
  in: 'M4 14v6h16v-6M12 3v12M8 11l4 4 4-4',
  download: 'M12 3v12M8 11l4 4 4-4M5 20h14',
  db: 'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
  cube: 'M12 2 2.5 7.5v10L12 23l9.5-5.5v-10L12 2zm0 21V13L2.5 7.5M12 13l9.5-5.5',
  tune: 'M3 6h5m4 0h9M3 12h12m4 0h2M3 18h3m4 0h11M8 4v4h4V4zM15 10v4h4v-4zM6 16v4h4v-4z',
  scan: 'M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M3 12h18',
  pulse: 'M2 12h5l3-9 5 18 3-9h4',
  frame: 'M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M12 7a5 5 0 1 0 .01 0M12 10v4m-2-2h4',
  focus: 'M12 4a8 8 0 1 0 .01 0M2 12h5m10 0h5M12 2v5m0 10v5',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 10a3.5 3.5 0 1 0 .01 0',
  layers: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  play: 'M7 4v16l13-8z',
  pause: 'M6 5h4v14H6zM15 5h4v14h-4z',
  back: 'M5 5v14M18 5l-10 7 10 7z',
  next: 'M19 5v14M6 5l10 7-10 7z',
  line: 'M3 3v17h18M6 15l5-6 4 3 6-8',
  list: 'M3 4h18v16H3zM3 9h18M3 14h18M9 4v16',
  check: 'M12 2l9 4v6q-1 7-9 10-8-3-9-10V6zM8 12l3 3 5-6',
  close: 'M5 5l14 14M5 19 19 5',
};
export function icon(name) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" fill="' +
    (['play', 'pause'].includes(name) ? 'currentColor' : 'none') +
    '"><path d="' +
    paths[name] +
    '"/></svg>'
  );
}
export function mountIcons() {
  document
    .querySelectorAll('[data-ico]')
    .forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.ico)));
}
