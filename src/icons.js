// One small set of line icons. Whatever holds one must carry its own aria-label.
const PATHS = {
  all: "M3 11 12 4l9 7M6 9.500V20h12V9.5",
  post: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
  note: "M4 5h16v11H11l-5 4v-4H4z",
  admin: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4M9 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l5 5",
  feed: "M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14M6 18h.01",
  edit: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01",
  save: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6",
  hide: "M4 4l16 16M10 6.200A9.5 9.5 0 0 1 12 6c5 0 8.5 4 9.5 6a14 14 0 0 1-3 3.700M6.5 8A14 14 0 0 0 2.5 12c1 2 4.5 6 9.5 6a9 9 0 0 0 3.5-.7M10 10a3 3 0 0 0 4 4",
  send: "M12 20V5M6 11l6-6 6 6",
  check: "M5 12.500l5 5L20 7",
  close: "M6 6l12 12M18 6 6 18",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  enter: "M4 12h15M13 6l6 6-6 6",
  leave: "M10 4H5v16h5M9 12h11M16 8l4 4-4 4",
  newer: "M15 5l-7 7 7 7",
  older: "M9 5l7 7-7 7",
  bullets: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  numbers: "M10 6h10M10 12h10M10 18h10M4 4.5 5.5 4v5M4 15.500c0-2 2.5-2 2.5 0 0 1.3-2.5 2-2.5 3.500h2.5",
  quote: "M5 5v14M10 8h10M10 12h10M10 16h6",
  link: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.700L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.700L12 17",
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5",
  rule: "M4 12h16",
  undo: "M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3",
  redo: "M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h3",
};

export const icon = (name) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;

/** The accessible name, also shown when a mouse rests on the icon. */
export const named = (label) => `aria-label="${label}" title="${label}"`;
