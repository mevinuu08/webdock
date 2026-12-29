// Builds the GitHub Pages site into _site/: copies the page and its assets,
// and fills in download links and sizes from the latest GitHub release, so
// every button works even without JavaScript.
// Usage: node site/build.mjs   (GITHUB_TOKEN optional; raises the API limit)

import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, '_site');
const repo = 'mevinuu08/webdock';
const site = 'https://mevinuu08.github.io/webdock/';

const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'webdock-site-build' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers });
if (!res.ok) throw new Error(`GitHub API: ${res.status} ${await res.text()}`);
const release = await res.json();
const version = release.tag_name.replace(/^v/, '');

const pick = (test) => {
  const asset = release.assets.find((a) => test.test(a.name));
  if (!asset) throw new Error(`No release asset matches ${test}`);
  return asset;
};
const mb = (bytes) => `${Math.round(bytes / 1048576)} MB`;
const assets = {
  windows: pick(/Setup-.*-x64\.exe$/),
  mac_arm: pick(/mac-arm64\.dmg$/),
  mac_x64: pick(/mac-x64\.dmg$/),
  linux: pick(/_amd64\.deb$/),
  android: pick(/android\.apk$/),
};

const values = { version, release_url: release.html_url, linux_name: assets.linux.name };
for (const [key, asset] of Object.entries(assets)) {
  values[`${key}_url`] = asset.browser_download_url;
  values[`${key}_size`] = mb(asset.size);
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

let html = await readFile(join(root, 'site/index.html'), 'utf8');
html = html.replace(/\{\{(\w+)\}\}/g, (m, key) => {
  if (!(key in values)) throw new Error(`Unknown placeholder ${m}`);
  return values[key];
});
await writeFile(join(out, 'index.html'), html);

for (const file of ['style.css', 'app.js', 'og.png', 'googleaadc944b07c08f66.html']) await cp(join(root, 'site', file), join(out, file));
await cp(join(root, 'build/icon.png'), join(out, 'icon.png'));
await cp(join(root, 'docs/screenshots'), join(out, 'screenshots'), { recursive: true });
await mkdir(join(out, 'fonts'));
for (const f of ['fraunces.woff2', 'fraunces-italic.woff2', 'instrument-sans.woff2', 'OFL-Fraunces.txt', 'OFL-InstrumentSans.txt']) {
  await cp(join(root, 'src/fonts', f), join(out, 'fonts', f));
}
await writeFile(join(out, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${site}sitemap.xml\n`);
await writeFile(
  join(out, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `  <url><loc>${site}</loc><lastmod>${release.published_at.slice(0, 10)}</lastmod></url>\n</urlset>\n`,
);
await writeFile(join(out, '.nojekyll'), '');
console.log(`built _site for WebDock ${version}`);
