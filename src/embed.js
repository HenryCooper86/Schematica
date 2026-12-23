// The address of the read-only viewer page (view.html) and what it holds.
// Everything sits after the "#", so a board in it never reaches a server.
import { tr } from './i18n.js';

const THEMES = ['light', 'dark'];

// A page on GitHub that shows a file is not the file.
export function boardFileURL(text) {
  let url;
  try { url = new URL(String(text).trim()); } catch { throw new Error(tr('Enter the full address of a board file, starting with https://.')); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password) throw new Error(tr('Enter the full address of a board file, starting with https://.'));
  const page = url.hostname === 'github.com' && /^\/([^/]+\/[^/]+)\/(?:blob|raw)\/(.+)$/.exec(url.pathname);
  return page ? `https://raw.githubusercontent.com/${page[1]}/${page[2]}` : url.href;
}

// `from` is any page of the site; `fragment` is a share fragment ("d=…").
export function viewerLink(from, { fragment = '', source = '', theme = '' }) {
  const url = new URL('view.html', from);
  url.search = '';
  url.hash = [source ? `src=${encodeURIComponent(source)}` : fragment, THEMES.includes(theme) ? `theme=${theme}` : ''].filter(Boolean).join('&');
  return url.href;
}

export function readViewerLink(hash) {
  const params = new URLSearchParams(String(hash).replace(/^#/, '')), theme = params.get('theme');
  const key = ['d', 'j'].find((k) => params.get(k));
  return { fragment: key ? `${key}=${params.get(key)}` : '', source: params.get('src') || '', theme: THEMES.includes(theme) ? theme : '' };
}
