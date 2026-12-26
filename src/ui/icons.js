const svg = (inner, vb = 24) => `<svg viewBox="0 0 ${vb} ${vb}" aria-hidden="true">${inner}</svg>`;
export const MOULD_ICON = {
  cube: svg('<rect x="4" y="4" width="16" height="16" rx="2.5"/>'),
  ball: svg('<circle cx="12" cy="12" r="8.6"/>'),
  drum: svg('<path d="M5 6.5C5 4.6 8.1 3.4 12 3.4s7 1.2 7 3.1v11c0 1.9-3.1 3.1-7 3.1s-7-1.2-7-3.1z"/><ellipse cx="12" cy="6.5" rx="7" ry="2.9" fill="#fff" opacity=".45"/>'),
  wedge: svg('<path d="M4 5.2c0-1.3 1.3-1.8 2.2-.9l13.6 13.8c.9.9.4 2.4-.9 2.4H5.4c-.8 0-1.4-.6-1.4-1.4z"/>'),
  cone: svg('<path d="M10.7 4c.5-1.3 2.1-1.3 2.6 0l6.3 14c.3.7.1 1.4-.7 1.7-3.9 1.5-9.9 1.5-13.8 0-.8-.3-1-1-.7-1.7z"/>'),
  ring: svg('<path fill-rule="evenodd" d="M12 3.2a8.8 8.8 0 1 1 0 17.6 8.8 8.8 0 0 1 0-17.6zm0 5a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z"/>'),
};
export const TOOL_ICON = {
  hand: svg('<path d="M8.6 11V5.4a1.5 1.5 0 0 1 3 0V10V4.2a1.5 1.5 0 0 1 3 0V10.4V6a1.5 1.5 0 0 1 3 0v8.2c0 4-2.4 6.6-6 6.6-2.7 0-4.3-1.1-5.7-3.6L3.6 13.4c-.9-1.6 1.1-2.9 2.3-1.6z"/>'),
  stretch: svg('<path d="M7 8.5h10v7H7zM5.6 7v10L.8 12zM18.4 7v10l4.8-5z"/>'),
  squash: svg('<path d="M9.8 2h4.4v7h3.6L12 15 6.200 9h3.600zM3 17.500h18V22H3z"/>'),
  cut: svg('<path d="M3 4h9.500L8 20H3zM15.500 4H21v16h-10z"/>'),
  weld: svg('<path d="M2.500 9h9v11h-9zM17.500 10a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM12.800 1l2 5.500h-4zM7 3.500l2.300 3-3.500-.3zM18.500 3.500l-2.300 3 3.500-.3z"/>'),
};
export const ICON = {
  turn: svg('<path d="M12 4a8 8 0 1 0 8 8h-3a5 5 0 1 1-5-5v3.500l6-5-6-5z"/>'),
  undo: svg('<path d="M9.500 3 3 8.800l6.500 5.700V11h4a3.500 3.500 0 0 1 0 7H7v3h6.500a6.500 6.500 0 0 0 0-13h-4z"/>'),
  bin: svg('<path d="M9 2h6l1 2h5v3H3V4h5zM5 8.500h14L17.800 22H6.200z"/>'),
  sound: svg('<path d="M3 9h4l6-5v16l-6-5H3zM15.500 8a5 5 0 0 1 0 8l1.500 1.800a7.400 7.400 0 0 0 0-11.600z"/>'),
  mute: svg('<path d="M3 9h4l6-5v16l-6-5H3zM15 9.500 16.500 8l2.500 2.500L21.500 8 23 9.500 20.500 12l2.500 2.500-1.500 1.500-2.500-2.500-2.500 2.500-1.500-1.500 2.500-2.500z"/>'),
  pause: svg('<path d="M5 4h5v16H5zM14 4h5v16h-5z"/>'),
  weight: svg('<path d="M12 2.500a3.500 3.500 0 0 1 3.200 5H19l2.500 13.500h-19L5 7.500h3.800A3.500 3.500 0 0 1 12 2.500zm0 2.200a1.400 1.400 0 1 0 0 2.800 1.400 1.400 0 0 0 0-2.800z"/>'),
  cursor: svg('<path d="M4 2.500 20 13l-7.200 1.200L9 21z" stroke="#fff" stroke-width="2.200" stroke-linejoin="round"/>'),
};
