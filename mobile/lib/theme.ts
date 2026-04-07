// Theme definitions matching web app: Obsidian, Ivory, Forest, Sunset
export type ThemeType = 'obsidian' | 'ivory' | 'forest' | 'sunset';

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

export const THEMES: Record<ThemeType, Theme> = {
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
};

export const THEME_OPTIONS: ThemeType[] = ['obsidian', 'ivory', 'forest', 'sunset'];
