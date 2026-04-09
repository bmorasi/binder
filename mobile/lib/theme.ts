// Theme definitions matching web app presets plus a user-defined custom theme.
export type PresetThemeType =
  | 'obsidian'
  | 'ivory'
  | 'forest'
  | 'sunset'
  | 'aurora'
  | 'graphite'
  | 'rosewood'
  | 'glacier';

export type ThemeType = PresetThemeType | 'custom';

export interface Theme {
  bg: string;
  bg2: string;
  bg3: string;
  bg4: string;
  gold: string;
  gold2: string;
  gold3: string;
  text: string;
  text2: string;
  text3: string;
  green: string;
  red: string;
  blue: string;
  purple: string;
  border: string;
  border2: string;
}

export const THEME_PRESETS: Record<PresetThemeType, Theme> = {
  obsidian: {
    bg: '#0f1117',
    bg2: '#181c27',
    bg3: '#1e2336',
    bg4: '#252a3f',
    gold: '#c9a84c',
    gold2: '#e8c97a',
    gold3: '#f5e0a8',
    text: '#e8e4d9',
    text2: '#9b9486',
    text3: '#6b6660',
    green: '#4caf82',
    red: '#e05c5c',
    blue: '#5b8ef0',
    purple: '#9b7fe8',
    border: '#2e3347',
    border2: '#3a4060',
  },
  ivory: {
    bg: '#f4f2ec',
    bg2: '#ebe8df',
    bg3: '#e4dfd2',
    bg4: '#dcd4c2',
    gold: '#2f7f73',
    gold2: '#3d9487',
    gold3: '#1f6c61',
    text: '#232015',
    text2: '#615946',
    text3: '#8b806c',
    green: '#2d8f63',
    red: '#c84f4f',
    blue: '#3f78d4',
    purple: '#7565b8',
    border: '#ccc4b2',
    border2: '#b6ad97',
  },
  forest: {
    bg: '#0f1814',
    bg2: '#18251f',
    bg3: '#223329',
    bg4: '#2a4032',
    gold: '#d0ad57',
    gold2: '#eccf84',
    gold3: '#fae7b8',
    text: '#e9f0e7',
    text2: '#a7baa4',
    text3: '#6d876e',
    green: '#5ec18b',
    red: '#de6c58',
    blue: '#6ea5f2',
    purple: '#9e8ae0',
    border: '#32503d',
    border2: '#40664d',
  },
  sunset: {
    bg: '#1e1316',
    bg2: '#2b1b20',
    bg3: '#3a2429',
    bg4: '#4a2d33',
    gold: '#ff9b54',
    gold2: '#ffbf77',
    gold3: '#ffd6a3',
    text: '#f6e8df',
    text2: '#ccad9a',
    text3: '#9e7f6e',
    green: '#70c49a',
    red: '#f56e62',
    blue: '#6f96e8',
    purple: '#b985d6',
    border: '#5b3941',
    border2: '#71464f',
  },
  aurora: {
    bg: '#101626',
    bg2: '#172039',
    bg3: '#1d2b49',
    bg4: '#23365b',
    gold: '#68d6ff',
    gold2: '#9be7ff',
    gold3: '#c9f4ff',
    text: '#edf5ff',
    text2: '#b2c4da',
    text3: '#7d91ab',
    green: '#65d8b5',
    red: '#ff7e8b',
    blue: '#7ab0ff',
    purple: '#b198ff',
    border: '#314566',
    border2: '#3d5580',
  },
  graphite: {
    bg: '#121212',
    bg2: '#1b1b1d',
    bg3: '#242428',
    bg4: '#2d2d33',
    gold: '#f2c879',
    gold2: '#ffdca3',
    gold3: '#ffeac3',
    text: '#f1f1f2',
    text2: '#b8b8be',
    text3: '#8e8e97',
    green: '#6ecf98',
    red: '#ef7a7a',
    blue: '#7ca8ff',
    purple: '#b59ae8',
    border: '#3d3d45',
    border2: '#4b4b56',
  },
  rosewood: {
    bg: '#1a1014',
    bg2: '#26171e',
    bg3: '#322029',
    bg4: '#402832',
    gold: '#f0b27a',
    gold2: '#f6c99a',
    gold3: '#fde1c3',
    text: '#f9ebe8',
    text2: '#d1b2aa',
    text3: '#a07f79',
    green: '#8cc8a8',
    red: '#f07f7f',
    blue: '#8cabf0',
    purple: '#c19cdc',
    border: '#543642',
    border2: '#694552',
  },
  glacier: {
    bg: '#f1f7fb',
    bg2: '#e6f0f7',
    bg3: '#d9e8f3',
    bg4: '#cbdfed',
    gold: '#2d6b8f',
    gold2: '#3f85aa',
    gold3: '#5aa2c7',
    text: '#1d2b35',
    text2: '#415766',
    text3: '#6d8190',
    green: '#2f8f75',
    red: '#c45462',
    blue: '#3f78d4',
    purple: '#7b68c2',
    border: '#b7ccdb',
    border2: '#9eb8cc',
  },
};

export const THEMES: Record<ThemeType, Theme> = {
  ...THEME_PRESETS,
  custom: { ...THEME_PRESETS.obsidian },
};

export const THEME_OPTIONS: ThemeType[] = [
  'obsidian',
  'ivory',
  'forest',
  'sunset',
  'aurora',
  'graphite',
  'rosewood',
  'glacier',
  'custom',
];
