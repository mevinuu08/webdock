'use strict';

// Finds a website's own icon. Runs in the main process, so it deliberately
// never DECODES image data: it only checks file signatures and sizes. The
// bytes are drawn later by the sandboxed manager page (as a data: URL) and,
// for PNGs, by the desktop environment (launcher icon file).

const MAX_HTML_BYTES = 512 * 1024;
const MAX_ICON_BYTES = 256 * 1024;
const TIMEOUT_MS = 8000;

/** Read a response body, refusing anything larger than `limit` bytes. */
async function readCapped(response, limit) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > limit) return null;
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

async function get(ses, url, limit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await ses.fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      credentials: 'omit',
      headers: { Accept: '*/*' },
    });
    if (!res.ok) return null;
    const finalUrl = res.url || url;
    if (!/^https?:/i.test(finalUrl)) return null;
    const body = await readCapped(res, limit);
    if (!body) return null;
    return { body, url: finalUrl, type: String(res.headers.get('content-type') || '').toLowerCase() };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Identify an image by its leading bytes. Returns a MIME type or null. */
function sniffImage(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) return 'image/x-icon';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  const head = buf.toString('utf8', 0, Math.min(buf.length, 1024)).trimStart().toLowerCase();
  if ((head.startsWith('<svg') || head.startsWith('<?xml')) && head.includes('<svg')) return 'image/svg+xml';
  return null;
}

/** Width of a PNG from its IHDR chunk, without decoding the image. */
function pngWidth(buf) {
  if (buf.length < 24 || buf.toString('ascii', 12, 16) !== 'IHDR') return 0;
  return buf.readUInt32BE(16);
}

/** Pull <link rel="...icon..."> candidates out of a page's HTML. */
function iconLinksFromHtml(html, baseUrl) {
  const out = [];
  const tags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const attr = (name) => {
      const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
      return m ? (m[2] ?? m[3] ?? m[4] ?? '') : '';
    };
    const rel = attr('rel').toLowerCase();
    if (!/\bicon\b|apple-touch-icon/.test(rel) || /mask-icon/.test(rel)) continue;
    const href = attr('href');
    if (!href) continue;
    let resolved;
    try {
      resolved = new URL(href, baseUrl);
    } catch {
      continue;
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
    const sizes = attr('sizes').toLowerCase();
    const size = Math.max(0, ...sizes.split(/\s+/).map((s) => parseInt(s, 10) || 0));
    const apple = rel.includes('apple-touch-icon');
    out.push({ url: resolved.href, size: apple ? Math.max(size, 180) : size, apple });
  }
  // Biggest first; apple-touch icons are usually large PNGs, which suit launchers.
  out.sort((a, b) => (b.size - a.size) || (Number(b.apple) - Number(a.apple)));
  return out;
}

/**
 * @returns {Promise<null | {dataUrl:string, png:Buffer|null}>}
 *   dataUrl: for display in the manager; png: a PNG (>= 48px) for launchers.
 */
async function fetchSiteIcon(ses, siteUrl) {
  const origin = new URL(siteUrl).origin;
  const candidates = [];

  const page = await get(ses, siteUrl, MAX_HTML_BYTES);
  if (page && page.type.includes('html')) {
    candidates.push(...iconLinksFromHtml(page.body.toString('utf8'), page.url).map((c) => c.url));
  }
  candidates.push(`${origin}/apple-touch-icon.png`, `${origin}/favicon.ico`);

  let display = null;
  const seen = new Set();
  for (const url of candidates) {
    if (seen.has(url) || seen.size >= 8) continue;
    seen.add(url);
    const res = await get(ses, url, MAX_ICON_BYTES);
    if (!res) continue;
    const mime = sniffImage(res.body);
    if (!mime) continue;
    const dataUrl = `data:${mime};base64,${res.body.toString('base64')}`;
    if (mime === 'image/png' && pngWidth(res.body) >= 48) {
      return { dataUrl, png: res.body };
    }
    if (!display) display = { dataUrl, png: null };
  }
  return display;
}

module.exports = { fetchSiteIcon, sniffImage, pngWidth, iconLinksFromHtml };
