import { getTheme, exportThemeStyles, themeBackground } from './theme.js';
import { diagramMarkup, defsMarkup, CANVAS_BG } from './render.js';
import { contentBounds } from './geometry.js';
import { sceneIndex } from './scene-index.js';
import { buildPDF } from './pdf.js';

const MARGIN = 24;

export function exportBounds(doc, scene = null) {
  const b = contentBounds(doc, scene) || { x: 0, y: 0, w: 400, h: 300 };
  return {
    x: b.x - MARGIN,
    y: b.y - MARGIN,
    w: b.w + MARGIN * 2,
    h: b.h + MARGIN * 2,
  };
}

export function buildExportSVG(doc, { transparent = false, now = null, theme = getTheme() } = {}) {
  const scene = sceneIndex(doc);
  const { x, y, w, h } = exportBounds(doc, scene);
  const styles = exportThemeStyles(theme);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}"`
    + (styles ? ` data-export-theme="${theme}"` : '')
    + ` font-family="ui-sans-serif, system-ui, 'Segoe UI', Roboto, sans-serif">`
    + `<defs>${defsMarkup()}</defs>`
    + (styles ? `<style>${styles}</style>` : '')
    + (transparent ? '' : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${CANVAS_BG}"/>`)
    + diagramMarkup(doc, { ports: false, scene, ...(now != null ? { animate: true, now } : {}) })
    + '</svg>';
}

// Draws an SVG string onto a canvas through an Image. The object URL is
// revoked whether the image loads or fails; `done` gets the canvas, or null
// when the image cannot load or the browser hands back no 2D context. An
// explicit width or height sets the scale on that axis (a lone width keeps
// the aspect ratio); `background` paints the ground first for opaque formats.
function rasterize(svgString, { scale = 2, width = null, height = null, background = null }, done) {
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const kw = width ? width / img.width : scale;
    const kh = height ? height / img.height : kw;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * kw);
    canvas.height = Math.round(img.height * kh);
    const ctx = canvas.getContext('2d');
    if (!ctx) { URL.revokeObjectURL(url); done(null); return; }
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.scale(kw, kh);
    ctx.drawImage(img, 0, 0);
    URL.revokeObjectURL(url);
    done(canvas);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    done(null);
  };
  img.src = url;
}

export function exportPNG(svgString, done, { scale = 2, width = null, height = null } = {}) {
  rasterize(svgString, { scale, width, height }, (canvas) => {
    if (!canvas) { done(null); return; }
    canvas.toBlob((blob) => done(blob), 'image/png');
  });
}

export function exportPDF(svgString, done, { width = null, background = themeBackground() } = {}) {
  // JPEG has no alpha channel, so always paint the canvas ground.
  rasterize(svgString, { width, background }, (canvas) => {
    if (!canvas) { done(null); return; }
    canvas.toBlob(async (blob) => {
      if (!blob) { done(null); return; }
      const jpeg = new Uint8Array(await blob.arrayBuffer());
      done(new Blob(
        [buildPDF({ jpeg, width: canvas.width, height: canvas.height })],
        { type: 'application/pdf' },
      ));
    }, 'image/jpeg', 0.92);
  });
}

// A board's title as a file name: letters and digits of any script are kept,
// so two boards with Chinese titles do not both download as "_".
export const fileStem = (title) => (title || 'schematica').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_');

export function download(filename, data, mime) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


export function copyPNG(svgString, options = {}, clipboard = globalThis.navigator?.clipboard, Item = globalThis.ClipboardItem) {
  if (!clipboard?.write || !Item) return Promise.reject(new Error('Image clipboard unavailable'));
  // Construct the clipboard request during the click's activation; Safari can
  // accept the image promise while rasterization finishes asynchronously.
  const blob = new Promise((resolve, reject) => exportPNG(svgString, value => value ? resolve(value) : reject(new Error('PNG rendering failed')), options));
  // A denied clipboard may never consume the representation promise.
  blob.catch(() => {});
  try { return Promise.resolve(clipboard.write([new Item({ 'image/png': blob })])); }
  catch (error) { return Promise.reject(error); }
}
