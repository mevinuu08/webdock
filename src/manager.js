'use strict';

// Renderer for the manager window. No Node here: it talks to the main
// process only through the small `window.webdock` bridge from preload.js.

const listEl = document.getElementById('list');
const emptyEl = document.getElementById('empty');
const tallyEl = document.getElementById('tally');
const form = document.getElementById('add-form');
const urlInput = document.getElementById('url');
const nameInput = document.getElementById('name');
const errorEl = document.getElementById('error');
const addButton = form.querySelector('button[type="submit"]');

const SVG_NS = 'http://www.w3.org/2000/svg';

// Where a site's launcher lives on each OS.
const PLACE = {
  win32: { intro: 'its own Start menu shortcut', empty: 'in your Start menu', remove: 'Its shortcut goes' },
  darwin: { intro: "a spot in WebDock's Dock menu", empty: "in WebDock's Dock menu", remove: 'It leaves the Dock menu' },
  linux: { intro: 'its own place in your apps menu', empty: 'in your apps menu', remove: 'Its launcher goes' },
}[window.webdock.platform] || { intro: 'its own place in your apps menu', empty: 'in your apps menu', remove: 'Its launcher goes' };
document.getElementById('intro-place').textContent = PLACE.intro;
document.getElementById('empty-place').textContent = PLACE.empty;

// Earthy tones for sites that have no icon of their own.
const EARTH = ['#6f8556', '#b3643b', '#8c6a3f', '#5d7880', '#86596a', '#9c7c34', '#4b6a43', '#a0553f'];

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = !message;
}

// Errors thrown in the main process arrive as
// "Error invoking remote method 'sites:add': Error: <message>"; show just <message>.
function cleanError(e) {
  const msg = String((e && e.message) || e);
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function hashOf(text) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h;
}

function prettyHost(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    const rest = u.pathname.replace(/\/$/, '');
    return host + rest;
  } catch {
    return url;
  }
}

function svgIcon(pathData) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', pathData);
  svg.append(p);
  return svg;
}

function pebbleFor(site) {
  const pebble = document.createElement('div');
  pebble.className = 'pebble';
  if (typeof site.icon === 'string' && site.icon.startsWith('data:image/')) {
    const img = document.createElement('img');
    img.alt = '';
    img.src = site.icon;
    // If the icon turns out to be unreadable, fall back to the monogram.
    img.addEventListener('error', () => pebble.replaceWith(monogramFor(site)), { once: true });
    pebble.append(img);
    return pebble;
  }
  return monogramFor(site);
}

function monogramFor(site) {
  const pebble = document.createElement('div');
  pebble.className = 'pebble monogram';
  pebble.style.backgroundColor = EARTH[hashOf(site.id) % EARTH.length];
  const letter = String(site.name).trim().charAt(0) || '?';
  pebble.textContent = letter.toUpperCase();
  pebble.setAttribute('aria-hidden', 'true');
  return pebble;
}

function button(className, label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  if (typeof label === 'string') b.textContent = label;
  else b.append(...label);
  b.addEventListener('click', onClick);
  return b;
}

function renderRow(site, index) {
  const li = document.createElement('li');
  li.className = 'row';
  li.style.animationDelay = `${Math.min(index, 8) * 35}ms`;

  const meta = document.createElement('div');
  meta.className = 'meta';
  const name = document.createElement('div');
  name.className = 'site-name';
  name.textContent = site.name;
  const host = document.createElement('div');
  host.className = 'site-host';
  host.textContent = prettyHost(site.url);
  meta.append(name, host);

  const actions = document.createElement('div');
  actions.className = 'actions';

  const openLabel = document.createElement('span');
  openLabel.textContent = 'Open';
  const open = button('open', [openLabel, svgIcon('M5 11.2c2-2 4-4 6.2-6.1M6.6 4.7c1.6-.1 3.2-.1 4.8 0 .1 1.6.1 3.2 0 4.8')], () => {
    window.webdock.openSite(site.id).catch((e) => showError(cleanError(e)));
  });
  open.setAttribute('aria-label', `Open ${site.name}`);

  const remove = button('quiet', 'Remove', () => confirmRemoval(li, site, remove));
  remove.setAttribute('aria-label', `Remove ${site.name}`);

  actions.append(remove, open);
  li.append(pebbleFor(site), meta, actions);
  return li;
}

// Ask inside the row instead of a system dialog.
function confirmRemoval(li, site, trigger) {
  const meta = li.querySelector('.meta');
  const actions = li.querySelector('.actions');
  const oldMeta = meta.cloneNode(true);
  const oldActions = [...actions.childNodes];

  li.classList.add('confirming');
  meta.replaceChildren();
  const text = document.createElement('div');
  text.className = 'confirm-text';
  const strong = document.createElement('strong');
  strong.textContent = site.name;
  text.append('Remove ', strong, `? ${PLACE.remove}, and it gets signed out.`);
  meta.append(text);

  const restore = () => {
    li.classList.remove('confirming');
    meta.replaceWith(oldMeta);
    actions.replaceChildren(...oldActions);
    trigger.focus();
  };

  const keep = button('keep', 'Keep it', restore);
  const yes = button('remove-now', 'Remove', async () => {
    yes.disabled = true;
    try {
      render(await window.webdock.removeSite(site.id));
    } catch (e) {
      showError(cleanError(e));
      restore();
    }
  });
  actions.replaceChildren(keep, yes);

  li.addEventListener('keydown', function onKey(e) {
    if (e.key === 'Escape') {
      li.removeEventListener('keydown', onKey);
      restore();
    }
  });
  keep.focus();
}

function render(sites) {
  listEl.replaceChildren(...sites.map(renderRow));
  emptyEl.hidden = sites.length > 0;
  tallyEl.textContent =
    sites.length === 0 ? '' : sites.length === 1 ? 'one site on the shelf' : `${sites.length} sites on the shelf`;
}

async function refresh() {
  try {
    render(await window.webdock.listSites());
  } catch (e) {
    showError(cleanError(e));
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (addButton.disabled) return; // ignore double-submits
  showError('');
  if (!urlInput.value.trim()) {
    showError('Type a web address first, like mail.proton.me');
    urlInput.focus();
    return;
  }
  addButton.disabled = true;
  try {
    await window.webdock.addSite(nameInput.value, urlInput.value);
    urlInput.value = '';
    nameInput.value = '';
    urlInput.focus();
    await refresh();
  } catch (e) {
    showError(cleanError(e));
  } finally {
    addButton.disabled = false;
  }
});

urlInput.addEventListener('input', () => showError(''));

// Icons arrive in the background after a site is added.
window.webdock.onSitesChanged(() => refresh());

refresh();
