import type { CardArt, ThemeGradient } from './types';

export const GRADIENTS: ThemeGradient[] = [
  { id: 'silk', name: 'Emerald silk', stops: ['#9af7e4', '#1c78ff', '#03124a'], angle: 135 },
  { id: 'cobalt', name: 'Cobalt', stops: ['#4f8cff', '#1747e6', '#081a6b'], angle: 135 },
  { id: 'aurora', name: 'Aurora', stops: ['#5eead4', '#3b82f6', '#7c3aed'], angle: 135 },
  { id: 'ember', name: 'Ember', stops: ['#ffb36b', '#ff5f3a', '#9a1240'], angle: 140 },
  { id: 'jade', name: 'Jade', stops: ['#7ef0b0', '#11a37f', '#064e3b'], angle: 135 },
  { id: 'orchid', name: 'Orchid', stops: ['#f0abfc', '#a855f7', '#3b0a75'], angle: 135 },
  { id: 'rose', name: 'Rose gold', stops: ['#ffd1c4', '#e8798c', '#7a2440'], angle: 130 },
  { id: 'graphite', name: 'Graphite', stops: ['#8e8e93', '#3a3a3c', '#0b0b0c'], angle: 135 },
  { id: 'midnight', name: 'Midnight', stops: ['#38bdf8', '#1e3a8a', '#020617'], angle: 160 },
];

export function gradientCss(g: ThemeGradient): string {
  return `linear-gradient(${g.angle}deg, ${g.stops[0]} 0%, ${g.stops[1]} 52%, ${g.stops[2]} 100%)`;
}

/** Card art for accounts. 'theme' follows the chosen gradient. */
export const ART: Record<Exclude<CardArt, 'theme'>, string> = {
  graphite: 'linear-gradient(135deg, #4a4a4f 0%, #232326 55%, #0d0d0e 100%)',
  pearl: 'linear-gradient(135deg, #f5f5f7 0%, #d9dae0 55%, #a7a9b2 100%)',
  emerald: 'linear-gradient(135deg, #6ee7b7 0%, #0f9f74 55%, #053d2e 100%)',
  sunset: 'linear-gradient(135deg, #ffc38a 0%, #ff6a4d 55%, #8f1d3f 100%)',
  violet: 'linear-gradient(135deg, #c4b5fd 0%, #7c3aed 55%, #2e1065 100%)',
  gold: 'linear-gradient(135deg, #f3dca6 0%, #c9a96e 55%, #5c4519 100%)',
};

export const artCss = (art: CardArt, g: ThemeGradient) => (art === 'theme' ? gradientCss(g) : ART[art]);
export const artIsLight = (art: CardArt) => art === 'pearl';

/** Apply the theme to :root as CSS variables. */
export function applyTheme(g: ThemeGradient, appearance: 'dark' | 'light' | 'system', motion: 'full' | 'reduced') {
  const r = document.documentElement;
  r.style.setProperty('--g1', g.stops[0]);
  r.style.setProperty('--g2', g.stops[1]);
  r.style.setProperty('--g3', g.stops[2]);
  r.style.setProperty('--g-angle', `${g.angle}deg`);
  const dark = appearance === 'dark' || (appearance === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  r.dataset.theme = dark ? 'dark' : 'light';
  r.dataset.motion = motion;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#f2f2f7');
}
