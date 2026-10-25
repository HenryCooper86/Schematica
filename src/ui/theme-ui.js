import { initTheme, getTheme, getThemePreference, nextThemePreference, cycleThemePreference, onThemeChange, lightSVGStyles } from '../theme.js';
import { tr, onLanguageChange } from '../i18n.js';

const ICONS = {
  light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  dark: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
  system: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
};

export function initAppearance(storage) {
  const style = document.createElement('style');
  style.textContent = lightSVGStyles('html[data-theme="light"] svg:not([data-export-theme])');
  document.head.append(style);
  const button = document.getElementById('appearance');
  const paint = () => {
    const mode = getThemePreference();
    const labels = { light: tr('Light'), dark: tr('Dark'), system: tr('System') };
    const label = tr('Appearance: {mode}. Switch to {next}.', { mode: labels[mode], next: labels[nextThemePreference()] });
    document.documentElement.dataset.theme = getTheme();
    button.dataset.themeMode = mode;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">${ICONS[mode]}</svg>`;
  };
  onThemeChange(paint);
  onLanguageChange(paint);
  initTheme({ storage, media: window.matchMedia('(prefers-color-scheme: light)') });
  button.addEventListener('click', cycleThemePreference);
  paint();
}
