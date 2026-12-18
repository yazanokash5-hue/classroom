import { createContext, useContext } from 'react';

export const OSContext = createContext(null);
export function useOS() {
  return useContext(OSContext);
}

export const ACCENTS = [
  { name: 'Nova Blue', value: '#5b8cff' },
  { name: 'Violet', value: '#8b5cf6' },
  { name: 'Emerald', value: '#10b981' },
  { name: 'Amber', value: '#f59e0b' },
  { name: 'Rose', value: '#f43f5e' },
  { name: 'Cyan', value: '#06b6d4' },
  { name: 'Graphite', value: '#64748b' },
];

export const WALLPAPERS = [
  { id: 'aurora', name: 'Aurora', css: 'linear-gradient(135deg,#0b1026 0%,#1b2a63 38%,#5b3aa8 72%,#c05fa0 100%)' },
  { id: 'midnight', name: 'Midnight', css: 'radial-gradient(1200px 700px at 20% 10%,#243b7a 0%,#0b1020 55%),linear-gradient(#0a0d1a,#0a0d1a)' },
  { id: 'sunset', name: 'Sunset', css: 'linear-gradient(135deg,#2a1b4a 0%,#7a2b5c 40%,#e0704b 78%,#f7c46c 100%)' },
  { id: 'ocean', name: 'Ocean', css: 'linear-gradient(160deg,#03202f 0%,#0b4a63 45%,#2f9bb3 80%,#8fe3e8 100%)' },
  { id: 'forest', name: 'Forest', css: 'linear-gradient(140deg,#062117 0%,#155238 45%,#3f8f5c 80%,#b9d98f 100%)' },
  { id: 'graphite', name: 'Graphite', css: 'linear-gradient(150deg,#0c0d10 0%,#1d2027 50%,#3a3f4b 100%)' },
  { id: 'daybreak', name: 'Daybreak', css: 'linear-gradient(150deg,#dbeafe 0%,#bfdbfe 30%,#fbcfe8 70%,#fef3c7 100%)' },
  { id: 'paper', name: 'Paper', css: 'linear-gradient(160deg,#f6f7fb 0%,#e8ecf6 45%,#dbe4f7 100%)' },
];

export const DEFAULT_PREFS = {
  theme: 'dark',            // dark | light | auto
  accent: ACCENTS[0].value,
  wallpaper: 'aurora',
  customWallpaper: '',
  dockPosition: 'bottom',   // bottom | left
  dockMagnify: true,
  iconSize: 'medium',       // small | medium | large
  reduceMotion: false,
  largerText: false,
  notifications: true,
  sounds: true,
  language: 'en',
  brightness: 1,
  volume: 0.7,
  density: 'comfortable',
  desktopIcons: true,
  labels: true,
};

export function prefsToCss(prefs) {
  const p = { ...DEFAULT_PREFS, ...(prefs || {}) };
  const root = document.documentElement;
  root.dataset.theme = p.theme;
  root.dataset.density = p.density;
  root.style.setProperty('--accent', p.accent);
  root.style.setProperty('--text-scale', p.largerText ? '1.12' : '1');
  root.style.setProperty('--brightness', String(p.brightness ?? 1));
  root.classList.toggle('reduce-motion', Boolean(p.reduceMotion));
}
