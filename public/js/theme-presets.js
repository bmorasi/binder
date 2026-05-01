// ─── Theme presets & helpers ──────────────────────────────────────────────────
// Defined at module scope so they are constants shared across all components
// rather than being recreated on every App render.

const THEME_PRESETS = {
  obsidian: {
    bg: '#0f1117', bg2: '#181c27', bg3: '#1e2336', bg4: '#252a3f',
    gold: '#c9a84c', gold2: '#e8c97a', gold3: '#f5e0a8',
    text: '#e8e4d9', text2: '#9b9486', text3: '#6b6660',
    green: '#4caf82', red: '#e05c5c', blue: '#5b8ef0', purple: '#9b7fe8',
    border: '#2e3347', border2: '#3a4060',
  },
  ivory: {
    bg: '#f4f2ec', bg2: '#ebe8df', bg3: '#e4dfd2', bg4: '#dcd4c2',
    gold: '#2f7f73', gold2: '#3d9487', gold3: '#1f6c61',
    text: '#232015', text2: '#615946', text3: '#8b806c',
    green: '#2d8f63', red: '#c84f4f', blue: '#3f78d4', purple: '#7565b8',
    border: '#ccc4b2', border2: '#b6ad97',
  },
  forest: {
    bg: '#0f1814', bg2: '#18251f', bg3: '#223329', bg4: '#2a4032',
    gold: '#d0ad57', gold2: '#eccf84', gold3: '#fae7b8',
    text: '#e9f0e7', text2: '#a7baa4', text3: '#6d876e',
    green: '#5ec18b', red: '#de6c58', blue: '#6ea5f2', purple: '#9e8ae0',
    border: '#32503d', border2: '#40664d',
  },
  sunset: {
    bg: '#1e1316', bg2: '#2b1b20', bg3: '#3a2429', bg4: '#4a2d33',
    gold: '#ff9b54', gold2: '#ffbf77', gold3: '#ffd6a3',
    text: '#f6e8df', text2: '#ccad9a', text3: '#9e7f6e',
    green: '#70c49a', red: '#f56e62', blue: '#6f96e8', purple: '#b985d6',
    border: '#5b3941', border2: '#71464f',
  },
  aurora: {
    bg: '#101626', bg2: '#172039', bg3: '#1d2b49', bg4: '#23365b',
    gold: '#68d6ff', gold2: '#9be7ff', gold3: '#c9f4ff',
    text: '#edf5ff', text2: '#b2c4da', text3: '#7d91ab',
    green: '#65d8b5', red: '#ff7e8b', blue: '#7ab0ff', purple: '#b198ff',
    border: '#314566', border2: '#3d5580',
  },
  graphite: {
    bg: '#121212', bg2: '#1b1b1d', bg3: '#242428', bg4: '#2d2d33',
    gold: '#f2c879', gold2: '#ffdca3', gold3: '#ffeac3',
    text: '#f1f1f2', text2: '#b8b8be', text3: '#8e8e97',
    green: '#6ecf98', red: '#ef7a7a', blue: '#7ca8ff', purple: '#b59ae8',
    border: '#3d3d45', border2: '#4b4b56',
  },
  rosewood: {
    bg: '#1a1014', bg2: '#26171e', bg3: '#322029', bg4: '#402832',
    gold: '#f0b27a', gold2: '#f6c99a', gold3: '#fde1c3',
    text: '#f9ebe8', text2: '#d1b2aa', text3: '#a07f79',
    green: '#8cc8a8', red: '#f07f7f', blue: '#8cabf0', purple: '#c19cdc',
    border: '#543642', border2: '#694552',
  },
  glacier: {
    bg: '#f1f7fb', bg2: '#e6f0f7', bg3: '#d9e8f3', bg4: '#cbdfed',
    gold: '#2d6b8f', gold2: '#3f85aa', gold3: '#5aa2c7',
    text: '#1d2b35', text2: '#415766', text3: '#6d8190',
    green: '#2f8f75', red: '#c45462', blue: '#3f78d4', purple: '#7b68c2',
    border: '#b7ccdb', border2: '#9eb8cc',
  },
  lavender: {
    bg: '#d4cde5', bg2: '#f0ebfc', bg3: '#e6e0f9', bg4: '#dcd4f5',
    gold: '#8b7cf6', gold2: '#a699f8', gold3: '#c1b5fa',
    text: '#2d1b69', text2: '#5a4a8c', text3: '#8b7bb0',
    green: '#7cb518', red: '#e63946', blue: '#457b9d', purple: '#9d4edd',
    border: '#d0c4e8', border2: '#b8a8d4',
  },
  mint: {
    bg: '#f0fdf4', bg2: '#e6f9ea', bg3: '#d3f0dd', bg4: '#c0e6cf',
    gold: '#059669', gold2: '#10b981', gold3: '#34d399',
    text: '#064e3b', text2: '#065f46', text3: '#047857',
    green: '#16a34a', red: '#dc2626', blue: '#2563eb', purple: '#7c3aed',
    border: '#a7f3d0', border2: '#6ee7b7',
  },
  peach: {
    bg: '#fef7ed', bg2: '#fdf3e7', bg3: '#fce7d3', bg4: '#f9d3b4',
    gold: '#ea580c', gold2: '#f97316', gold3: '#fb923c',
    text: '#9a3412', text2: '#c2410c', text3: '#ea580c',
    green: '#16a34a', red: '#dc2626', blue: '#2563eb', purple: '#9333ea',
    border: '#fed7aa', border2: '#fdba74',
  },
  sky: {
    bg: '#f0f9ff', bg2: '#e0f2fe', bg3: '#bae6fd', bg4: '#7dd3fc',
    gold: '#0369a1', gold2: '#0284c7', gold3: '#0ea5e9',
    text: '#0c4a6e', text2: '#075985', text3: '#0369a1',
    green: '#059669', red: '#dc2626', blue: '#1d4ed8', purple: '#7c3aed',
    border: '#7dd3fc', border2: '#38bdf8',
  },
  lilac: {
    bg: '#faf5ff', bg2: '#f3e8ff', bg3: '#e9d5ff', bg4: '#d8b4fe',
    gold: '#a855f7', gold2: '#c084fc', gold3: '#d946ef',
    text: '#581c87', text2: '#7c2d92', text3: '#a855f7',
    green: '#16a34a', red: '#dc2626', blue: '#2563eb', purple: '#c026d3',
    border: '#d8b4fe', border2: '#c084fc',
  },
  sage: {
    bg: '#f7f9f7', bg2: '#eff2ef', bg3: '#e5e9e5', bg4: '#dadedb',
    gold: '#16a34a', gold2: '#22c55e', gold3: '#4ade80',
    text: '#14532d', text2: '#166534', text3: '#15803d',
    green: '#16a34a', red: '#dc2626', blue: '#2563eb', purple: '#7c3aed',
    border: '#bbf7d0', border2: '#86efac',
  },
};

const THEME_VAR_KEYS = Object.keys(THEME_PRESETS.obsidian);

const THEME_OPTIONS = [
  { id: 'obsidian', label: 'Obsidian Gold' },
  { id: 'ivory', label: 'Ivory Mint' },
  { id: 'forest', label: 'Forest Atlas' },
  { id: 'sunset', label: 'Sunset Ember' },
  { id: 'aurora', label: 'Aurora Drift' },
  { id: 'graphite', label: 'Graphite Glow' },
  { id: 'rosewood', label: 'Rosewood Dust' },
  { id: 'glacier', label: 'Glacier Tide' },
  { id: 'lavender', label: 'Lavender Dream' },
  { id: 'mint', label: 'Mint Breeze' },
  { id: 'peach', label: 'Peach Blossom' },
  { id: 'sky', label: 'Sky Horizon' },
  { id: 'lilac', label: 'Lilac Whisper' },
  { id: 'sage', label: 'Sage Meadow' },
  { id: 'custom', label: 'Custom Colors' },
];

function normalizeHex(value, fallback) {
  const raw = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    const r = raw[1];
    const g = raw[2];
    const b = raw[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

function normalizeCustomTheme(input) {
  const base = THEME_PRESETS.obsidian;
  const next = {};
  THEME_VAR_KEYS.forEach((key) => {
    next[key] = normalizeHex(input?.[key], base[key]);
  });
  return next;
}
