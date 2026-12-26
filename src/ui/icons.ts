const paths: Record<string, string> = {
  'chevron-up': '<path d="m6 15 6-6 6 6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'stairs-up': '<path d="M3 21h6v-6h6V9h6M5 13V3m-3 3 3-3 3 3"/>',
  'stairs-down': '<path d="M3 21h6v-6h6V9h6M5 3v10m-3-3 3 3 3-3"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  'wall-snap': '<path d="M3 3v18M7 5h14v14H7m10-7H7m4-4-4 4 4 4"/>',
  circulation:
    '<rect x="9" y="8" width="6" height="8"/><path d="M3 12h4m10 0h4M5 9.5 2.5 12 5 14.5M19 9.5 21.5 12 19 14.5"/>',
  image:
    '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',
  house: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/><path d="M9 21v-8h6v8"/>',
  cube: '<path d="m12 3 9 5v8l-9 5-9-5V8Z"/><path d="m3 8 9 5 9-5M12 13v8M7.5 5.5l9 5"/>',
  plan: '<path d="M3 3h18v18H3Z"/><path d="M3 10h7V3m0 7v11m0-6h11"/>',
  palette:
    '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16c3.3 0 6-2.7 6-6 0-5-4.5-8.6-10-8.6Z"/>',
  headset:
    '<path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-4l-3-3-3 3H5a2 2 0 0 1-2-2Z"/><circle cx="8" cy="11" r="1.5"/><circle cx="16" cy="11" r="1.5"/>',
  walk: '<circle cx="14" cy="4" r="2"/><path d="m7 21 3-6-1-5 4-3 3 5 4 1M10 15l6 6m-7-11-4 3"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  import: '<path d="M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6"/>',
  export: '<path d="M12 3v13m-5-5 5 5 5-5M4 14v6h16v-6"/>',
  play: '<path d="M8 5v14l11-7Z" fill="currentColor"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  // `sun` is the solar study: here, the day behind the house.
  day: '<circle cx="12" cy="8" r="3.5"/><path d="M12 1.5v.5M5.5 8H5m14 0h-.5M7.4 3.4 7 3m10 0-.4.4M3 20v-4l5-3 5 3v4m-10 0h18m-8-3 4-2 4 2v3"/>',
  sunset: '<path d="M12 3v3M4.6 9.6 6.4 11m13-1.4L17.6 11M7 17a5 5 0 0 1 10 0M2 17h20M6 21h12"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/>',
  bulb: '<path d="M9 18h6m-5 3h4M8 14a6 6 0 1 1 8 0c-1.5 1.2-1 3-1 4H9c0-1 .5-2.8-1-4Z"/>',
  flue: '<path d="M9 21V8h6v13M8 8h8M10 5c0-1.5 2-1.5 2-3m2 3c0-1.5 2-1.5 2-3M4 21h16"/>',
  roof: '<path d="m3 12 9-8 9 8M5 10v9h14v-9M9 15h6"/>',
  ruler: '<path d="m3 16 13-13 5 5L8 21Z"/><path d="m7 12 3 3m1-7 3 3m1-7 3 3"/>',
  label: '<path d="M20 13 11 22l-9-9V2h11l9 9Z"/><circle cx="7" cy="7" r="1"/>',
  reset: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 3v1"/>',
  expand: '<path d="M8 3H3v5m13-5h5v5M8 21H3v-5m13 5h5v-5"/>',
  lock: '<path d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4"/>',
  shrink: '<path d="M3 8h5V3m13 5h-5V3M3 16h5v5m13-5h-5v5"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  door: '<path d="M4 21h16M6 21V3h12v18M6 3l9 3v15M11 12v1"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  layers: '<path d="m12 3 10 6-10 6L2 9Zm-9 11 9 5 9-5M3 18l9 5 9-5"/>',
  mouse: '<rect x="6" y="2" width="12" height="20" rx="6"/><path d="M12 2v7"/>',
  'mouse-left':
    '<path d="M12 2a6 6 0 0 0-6 6v2h6Z" fill="currentColor" fill-opacity=".45" stroke="none"/><rect x="6" y="2" width="12" height="20" rx="6"/><path d="M12 2v8H6m6 0h6"/>',
  'mouse-right':
    '<path d="M12 2a6 6 0 0 1 6 6v2h-6Z" fill="currentColor" fill-opacity=".45" stroke="none"/><rect x="6" y="2" width="12" height="20" rx="6"/><path d="M12 2v8H6m6 0h6"/>',
  'mouse-wheel':
    '<rect x="6" y="2" width="12" height="20" rx="6"/><rect x="11" y="4" width="2" height="6" rx="1" fill="currentColor"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-3 5-5 3 3-5Z"/>',
  edit: '<path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15Z"/>',
  divide: '<path d="M3 3h18v18H3Zm9 0v18"/>',
  window: '<path d="M4 4h16v16H4Zm8 0v16M4 12h16"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  pointer: '<path d="M5 3 19 12l-6 1.5L10 20Z"/>',
  wall: '<path d="M3 5h18v5H3Zm0 9h18v5H3Z"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  sliders:
    '<path d="M4 6h4m4 0h8M4 12h10m4 0h2M4 18h6m4 0h6"/><circle cx="10" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="12" cy="18" r="2"/>',
  tools:
    '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><path d="M16.75 13.5V20m-3.25-3.25H20"/>',
  more: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
};
export function icon(name: string, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? paths.cube}</svg>`;
}
