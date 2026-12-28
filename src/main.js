'use strict';

const { app, BrowserWindow, ipcMain, shell, session, nativeImage, nativeTheme, dialog, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { fetchSiteIcon } = require('./icons');

// Pin the app name before any path is resolved, so the data directory is
// always ~/.config/WebDock regardless of how the app is launched.
app.setName('WebDock');

// ---------------------------------------------------------------------------
// Config storage
// ---------------------------------------------------------------------------

const CONFIG_DIR = app.getPath('userData');
const SITES_FILE = path.join(CONFIG_DIR, 'sites.json');
const ICON_DIR = path.join(CONFIG_DIR, 'icons');
const ID_RE = /^[a-f0-9]{16}$/;
const MAX_ICON_DATA_URL = 400 * 1024;

/**
 * @typedef {{id:string,name:string,url:string,color:string,createdAt:number,
 *            icon?:string, iconFile?:boolean, iconTried?:boolean}} Site
 */

/** @returns {Site[]} */
function loadSites() {
  try {
    const data = JSON.parse(fs.readFileSync(SITES_FILE, 'utf8'));
    if (!Array.isArray(data)) return [];
    return data.filter(isValidSiteRecord).map((s) => {
      // Only ever hand the renderer an image data: URL of sane size.
      if (typeof s.icon !== 'string' || !s.icon.startsWith('data:image/') || s.icon.length > MAX_ICON_DATA_URL) {
        delete s.icon;
      }
      return s;
    });
  } catch {
    return [];
  }
}

function iconPath(id) {
  return path.join(ICON_DIR, `${requireId(id)}.png`);
}

/** @param {Site[]} sites */
async function saveSites(sites) {
  await fsp.mkdir(CONFIG_DIR, { recursive: true });
  const tmp = SITES_FILE + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(sites, null, 2), 'utf8');
  await fsp.rename(tmp, SITES_FILE);
}

function isValidSiteRecord(s) {
  return (
    s && typeof s === 'object' &&
    typeof s.id === 'string' && ID_RE.test(s.id) &&
    typeof s.name === 'string' &&
    typeof s.url === 'string' && isHttpUrl(s.url)
  );
}

// Serialise writes to sites.json so two quick adds/removes cannot lose data.
let writeChain = Promise.resolve();
function withSitesLock(fn) {
  const next = writeChain.then(fn, fn);
  writeChain = next.catch(() => {});
  return next;
}

// ---------------------------------------------------------------------------
// Validation helpers — inputs from the renderer are never trusted
// ---------------------------------------------------------------------------

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isHttpUrl(value) {
  const u = parseUrl(value);
  return !!u && (u.protocol === 'http:' || u.protocol === 'https:');
}

// Schemes we are willing to hand to the OS (default browser / mail client).
function isExternalSafe(value) {
  const u = parseUrl(value);
  return !!u && ['http:', 'https:', 'mailto:'].includes(u.protocol);
}

function openExternally(url) {
  if (isExternalSafe(url)) shell.openExternal(url).catch(() => {});
}

function normalizeUrl(value) {
  let v = String(value || '').trim();
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
  const u = parseUrl(v);
  if (!u || !(u.protocol === 'http:' || u.protocol === 'https:') ||
      (!u.hostname.includes('.') && u.hostname !== 'localhost')) {
    return null;
  }
  return u.href;
}

function cleanName(value) {
  // Strip control characters (incl. newlines) so a name can never add lines
  // to a .desktop file or a Windows shortcut name.
  // eslint-disable-next-line no-control-regex
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
}

function requireId(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) throw new Error('Invalid app id.');
  return id;
}

function pickColor() {
  const palette = ['#2563eb', '#059669', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#4f46e5'];
  return palette[crypto.randomInt(palette.length)];
}

// "Same site" = same registrable-ish domain (last two labels). Good enough to
// keep a site's own subdomains (mail.x.com, accounts.x.com) together.
function siteKey(hostname) {
  const parts = String(hostname).toLowerCase().split('.').filter(Boolean);
  return parts.slice(-2).join('.');
}

// ---------------------------------------------------------------------------
// Permissions for site sessions
// ---------------------------------------------------------------------------

const ALWAYS_ALLOW = new Set(['notifications', 'fullscreen', 'clipboard-sanitized-write', 'pointerLock']);
const ASK_USER = new Set(['media', 'geolocation', 'display-capture', 'midi', 'midiSysex']);
const PERMISSION_LABELS = {
  media: 'use your camera and/or microphone',
  geolocation: 'know your location',
  'display-capture': 'share your screen',
  midi: 'use MIDI devices',
  midiSysex: 'use MIDI devices',
};

const configuredSessions = new WeakSet();

/** Apply the permission policy to a site's session (each site has its own). */
// Some sites (WhatsApp Web, for one) refuse browsers they don't recognise.
// Electron's default user-agent adds "WebDock/x" and "Electron/x" tokens, so
// strip them and present the plain Chrome string of the bundled engine.
function plainChromeUserAgent(ua) {
  return ua.replace(/\s(WebDock|webdock|Electron)\/\S+/g, '');
}

function hardenSession(ses, siteName) {
  if (configuredSessions.has(ses)) return;
  configuredSessions.add(ses);
  ses.setUserAgent(plainChromeUserAgent(ses.getUserAgent()));
  const decisions = new Map(); // `${origin}|${permission}` -> boolean (this run)

  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (ALWAYS_ALLOW.has(permission)) return callback(true);
    if (!ASK_USER.has(permission)) return callback(false);

    const origin = parseUrl(details.requestingUrl || wc.getURL())?.origin || 'This site';
    const key = `${origin}|${permission}`;
    if (decisions.has(key)) return callback(decisions.get(key));

    const parent = BrowserWindow.fromWebContents(wc) || undefined;
    dialog
      .showMessageBox(parent, {
        type: 'question',
        buttons: ['Allow', 'Block'],
        defaultId: 1,
        cancelId: 1,
        title: siteName,
        message: `${origin} wants to ${PERMISSION_LABELS[permission] || permission}.`,
        detail: 'Your choice is remembered until WebDock is closed.',
      })
      .then(({ response }) => {
        const allowed = response === 0;
        decisions.set(key, allowed);
        callback(allowed);
      })
      .catch(() => callback(false));
  });

  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    if (ALWAYS_ALLOW.has(permission)) return true;
    return decisions.get(`${requestingOrigin}|${permission}`) === true;
  });
}

// ---------------------------------------------------------------------------
// Window creation
// ---------------------------------------------------------------------------

const siteWindows = new Map(); // id -> BrowserWindow
let managerWindow = null;
const MANAGER_URL = pathToFileURL(path.join(__dirname, 'manager.html')).href;
const ERROR_PAGE = path.join(__dirname, 'error.html');

function partitionFor(id) {
  return `persist:site-${id}`;
}

function siteWebPreferences(ses) {
  return {
    session: ses,
    preload: path.join(__dirname, 'site-preload.js'),
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    sandbox: true,
    webviewTag: false,
    spellcheck: true,
  };
}

/**
 * Navigation rules for a site window (and any popup it opens):
 *  - http(s) navigation stays in the window, so sign-in redirects
 *    (accounts.google.com, SSO providers, OAuth) work;
 *  - any other scheme (file:, dropped files, custom handlers) is blocked, and
 *    mailto: goes to the mail client;
 *  - window.open popups (OAuth/SSO dialogs) open as locked-down child windows;
 *    plain "open in new tab" links to other sites go to the real browser.
 */
function applySiteNavigationRules(win, site) {
  const home = parseUrl(site.url);
  const homeKey = siteKey(home.hostname);
  const wc = win.webContents;

  const guard = (event, url) => {
    if (isHttpUrl(url)) return;
    event.preventDefault();
    if (url.startsWith('mailto:')) openExternally(url);
  };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', guard);

  wc.setWindowOpenHandler(({ url, disposition }) => {
    const target = parseUrl(url);
    if (url === 'about:blank' || (target && isHttpUrl(url) &&
        (disposition === 'new-window' || siteKey(target.hostname) === homeKey))) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          icon: appIcon(),
          webPreferences: siteWebPreferences(wc.session),
        },
      };
    }
    openExternally(url);
    return { action: 'deny' };
  });

  wc.on('did-create-window', (child) => {
    applySiteNavigationRules(child, site);
  });
}

function showLoadError(win, site, description) {
  const query = new URLSearchParams({ name: site.name, url: site.url, error: description || '' });
  win.loadFile(ERROR_PAGE, { search: query.toString() }).catch(() => {});
}

/**
 * A site window is a locked-down browser view with its own persistent
 * session partition (isolated cookies / logins), no Node, sandboxed and
 * context-isolated, with no bridge back into the app.
 */
function openSiteWindow(site) {
  const existing = siteWindows.get(site.id);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    return existing;
  }

  const ses = session.fromPartition(partitionFor(site.id));
  hardenSession(ses, site.name);

  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 480,
    minHeight: 360,
    title: site.name,
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    icon: siteWindowIcon(site),
    webPreferences: siteWebPreferences(ses),
  });

  // Windows: group this window under its own taskbar button, matching the
  // Start-menu shortcut, instead of under WebDock's.
  if (process.platform === 'win32') {
    win.setAppDetails({
      appId: `io.webdock.app.site.${site.id}`,
      appIconPath: site.iconFile && fs.existsSync(path.join(ICON_DIR, `${site.id}.ico`))
        ? path.join(ICON_DIR, `${site.id}.ico`)
        : process.execPath,
      relaunchCommand: app.isPackaged
        ? `"${process.execPath}" --open-site=${site.id}`
        : `"${process.execPath}" "${app.getAppPath()}" --open-site=${site.id}`,
      relaunchDisplayName: site.name,
    });
  }

  applySiteNavigationRules(win, site);

  win.on('page-title-updated', (event) => {
    event.preventDefault();
    win.setTitle(site.name);
  });

  // Main-frame load failures (offline, DNS, TLS) show a retry page instead
  // of a blank window. -3 is ERR_ABORTED (a navigation replaced another).
  win.webContents.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || !isHttpUrl(validatedURL)) return;
    showLoadError(win, site, errorDescription);
  });

  win.on('closed', () => {
    siteWindows.delete(site.id);
  });

  win.loadURL(site.url).catch(() => { /* handled by did-fail-load */ });
  siteWindows.set(site.id, win);
  return win;
}

function createManagerWindow() {
  if (managerWindow && !managerWindow.isDestroyed()) {
    if (managerWindow.isMinimized()) managerWindow.restore();
    managerWindow.focus();
    return managerWindow;
  }

  managerWindow = new BrowserWindow({
    width: 860,
    height: 640,
    minWidth: 560,
    minHeight: 420,
    title: 'WebDock',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1915' : '#f2ebdf',
    autoHideMenuBar: true,
    icon: appIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // The manager page is the ONLY page that receives the privileged bridge, so
  // it must never navigate anywhere — not even to another local file (e.g. a
  // file dragged onto the window).
  const guard = (event, url) => {
    if (url === MANAGER_URL) return;
    event.preventDefault();
    if (isHttpUrl(url)) openExternally(url);
  };
  managerWindow.webContents.on('will-navigate', guard);
  managerWindow.webContents.on('will-redirect', guard);
  managerWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternally(url);
    return { action: 'deny' };
  });

  managerWindow.on('closed', () => {
    managerWindow = null;
  });

  managerWindow.loadURL(MANAGER_URL).catch(() => {});
  return managerWindow;
}

// The site's own icon for its window, when a PNG was saved for it.
function siteWindowIcon(site) {
  if (site.iconFile && fs.existsSync(iconPath(site.id))) {
    const img = nativeImage.createFromPath(iconPath(site.id));
    if (!img.isEmpty()) return img;
  }
  return appIcon();
}

let iconCache;
function appIcon() {
  if (iconCache === undefined) {
    const p = path.join(__dirname, 'icon.png');
    iconCache = fs.existsSync(p) ? nativeImage.createFromPath(p) : null;
  }
  return iconCache || undefined;
}

// ---------------------------------------------------------------------------
// Launchers: a .desktop file on Linux, a Start-menu shortcut on Windows, and
// an entry in WebDock's Dock menu on macOS (see updateDockMenu below).
// ---------------------------------------------------------------------------

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

function applicationsDir() {
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'applications');
}

function launcherPath(id) {
  return path.join(applicationsDir(), `webdock-${requireId(id)}.desktop`);
}

// Values for Name=/Comment= keys: escape backslashes per the Desktop Entry spec.
function desktopValue(value) {
  return String(value).replace(/\\/g, '\\\\');
}

// Icon= must be a real file on disk or a theme icon name. Prefer the site's
// own icon (saved as a PNG in ~/.config/WebDock/icons). Otherwise, when
// packaged, our icon.png sits inside app.asar, which desktop environments
// cannot read, so use the theme icon the .deb installs.
function launcherIcon(site) {
  if (site && site.iconFile && fs.existsSync(iconPath(site.id))) return iconPath(site.id);
  if (app.isPackaged) return 'webdock';
  return path.join(__dirname, 'icon.png');
}

// Command used in launchers: the /usr/bin/webdock symlink when installed,
// otherwise this exact Electron binary + app path (development runs).
function launcherExec(id) {
  if (app.isPackaged) return `webdock --open-site=${id}`;
  const quote = (v) => '"' + String(v).replace(/(["`$\\])/g, '\\$1') + '"';
  return `${quote(process.execPath)} ${quote(app.getAppPath())} --open-site=${id}`;
}

async function writeLinuxLauncher(site) {
  await fsp.mkdir(applicationsDir(), { recursive: true });
  const entry =
    '[Desktop Entry]\n' +
    'Version=1.0\n' +
    'Type=Application\n' +
    `Name=${desktopValue(site.name)}\n` +
    `Comment=${desktopValue(site.name)} (WebDock)\n` +
    `Exec=${launcherExec(site.id)}\n` +
    `Icon=${launcherIcon(site)}\n` +
    'Terminal=false\n' +
    'Categories=Network;WebBrowser;\n';
  const file = launcherPath(site.id);
  await fsp.writeFile(file, entry, { encoding: 'utf8', mode: 0o644 });
  return file;
}

// --- Windows ---------------------------------------------------------------

function startMenuDir() {
  return path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'WebDock');
}

function siteAppUserModelId(id) {
  return `io.webdock.app.site.${requireId(id)}`;
}

// A file name Windows accepts: no reserved characters, no trailing dot/space.
function windowsFileName(name) {
  const cleaned = String(name).replace(/[<>:"/\\|?*]/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 80);
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned) || !cleaned ? 'Site' : cleaned;
}

// Wrap a PNG in an .ico container (Windows Vista+ reads PNG-compressed icons).
function writeIcoFromPng(pngFile, icoFile) {
  const png = fs.readFileSync(pngFile);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // one image
  header.writeUInt8(width >= 256 ? 0 : width, 6);
  header.writeUInt8(height >= 256 ? 0 : height, 7);
  header.writeUInt16LE(1, 10); // colour planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18); // image data offset
  fs.writeFileSync(icoFile, Buffer.concat([header, png]));
  return icoFile;
}

function windowsShortcutIcon(site) {
  if (site.iconFile && fs.existsSync(iconPath(site.id))) {
    try {
      return writeIcoFromPng(iconPath(site.id), path.join(ICON_DIR, `${site.id}.ico`));
    } catch (err) {
      console.error('Could not convert icon:', err);
    }
  }
  return process.execPath; // WebDock's own icon
}

// Our shortcuts are found by their arguments, so renames or clashes in the
// file name never confuse which site a shortcut belongs to.
function findWindowsShortcuts(id) {
  const dir = startMenuDir();
  let names;
  try {
    names = fs.readdirSync(dir).filter((n) => n.toLowerCase().endsWith('.lnk'));
  } catch {
    return [];
  }
  return names
    .map((n) => path.join(dir, n))
    .filter((file) => {
      try {
        return shell.readShortcutLink(file).args.includes(`--open-site=${id}`);
      } catch {
        return false;
      }
    });
}

async function writeWindowsShortcut(site) {
  const dir = startMenuDir();
  await fsp.mkdir(dir, { recursive: true });
  let file = findWindowsShortcuts(site.id)[0];
  if (!file) {
    const base = windowsFileName(site.name);
    file = path.join(dir, `${base}.lnk`);
    for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${base} (${n}).lnk`);
  }
  const args = app.isPackaged ? `--open-site=${site.id}` : `"${app.getAppPath()}" --open-site=${site.id}`;
  const ok = shell.writeShortcutLink(file, fs.existsSync(file) ? 'replace' : 'create', {
    target: process.execPath,
    args,
    description: `${site.name} (WebDock)`,
    icon: windowsShortcutIcon(site),
    iconIndex: 0,
    appUserModelId: siteAppUserModelId(site.id),
  });
  if (!ok) throw new Error('Windows refused to create the shortcut.');
  return file;
}

// --- Dispatch --------------------------------------------------------------

async function writeLauncher(site) {
  if (IS_MAC) return updateDockMenu();
  if (IS_WIN) return writeWindowsShortcut(site);
  return writeLinuxLauncher(site);
}

async function removeLauncher(id) {
  if (IS_MAC) return updateDockMenu();
  if (IS_WIN) {
    for (const file of findWindowsShortcuts(id)) await fsp.rm(file, { force: true });
    await fsp.rm(path.join(ICON_DIR, `${requireId(id)}.ico`), { force: true });
    return;
  }
  await fsp.rm(launcherPath(id), { force: true });
}

// macOS: every site is one click away from WebDock's Dock icon.
function updateDockMenu() {
  if (!IS_MAC || !app.dock) return;
  const items = loadSites().map((site) => ({ label: site.name, click: () => openSiteWindow(site) }));
  if (items.length) items.push({ type: 'separator' });
  items.push({ label: 'Manage sites…', click: () => createManagerWindow() });
  app.dock.setMenu(Menu.buildFromTemplate(items));
}

// ---------------------------------------------------------------------------
// Site icons (fetched in the background; see icons.js)
// ---------------------------------------------------------------------------

const iconJobs = new Set();

function notifyManager() {
  if (managerWindow && !managerWindow.isDestroyed()) {
    managerWindow.webContents.send('sites:changed');
  }
}

function refreshIcon(id) {
  if (iconJobs.has(id)) return;
  iconJobs.add(id);
  (async () => {
    const site = loadSites().find((s) => s.id === id);
    if (!site) return;
    // A throwaway in-memory session: no cookies, nothing shared with sites.
    const ses = session.fromPartition('webdock-icons');
    let found = null;
    try {
      found = await fetchSiteIcon(ses, site.url);
    } catch {
      found = null;
    }
    await withSitesLock(async () => {
      const sites = loadSites();
      const current = sites.find((s) => s.id === id);
      if (!current) return; // removed meanwhile
      current.iconTried = true;
      if (found) {
        current.icon = found.dataUrl;
        if (found.png) {
          await fsp.mkdir(ICON_DIR, { recursive: true });
          await fsp.writeFile(iconPath(id), found.png, { mode: 0o644 });
          current.iconFile = true;
        }
      }
      await saveSites(sites);
      if (found && found.png) {
        await writeLauncher(current).catch(() => {});
      }
    });
    notifyManager();
  })()
    .catch(() => {})
    .finally(() => iconJobs.delete(id));
}

async function clearSiteData(id) {
  try {
    const ses = session.fromPartition(partitionFor(requireId(id)));
    await ses.clearStorageData();
    await ses.clearCache();
  } catch {
    /* best effort */
  }
}

// ---------------------------------------------------------------------------
// IPC — the ONLY things the manager renderer can ask the main process to do.
// Each handler checks the caller is the manager page, re-validates its
// inputs, and owns id generation.
// ---------------------------------------------------------------------------

function fromManager(event) {
  const frame = event.senderFrame;
  return (
    !!managerWindow && !managerWindow.isDestroyed() &&
    event.sender === managerWindow.webContents &&
    !!frame && frame.parent === null && frame.url === MANAGER_URL
  );
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromManager(event)) throw new Error('Not allowed.');
    return fn(...args);
  });
}

function registerIpc() {
  handle('sites:list', () => {
    const sites = loadSites();
    // Sites added before icons existed (or whose fetch was interrupted).
    for (const s of sites) if (!s.iconTried) refreshIcon(s.id);
    return sites;
  });

  handle('sites:add', (payload) => withSitesLock(async () => {
    const url = normalizeUrl(payload && payload.url);
    if (!url) throw new Error('Please enter a valid web address, e.g. mail.example.com');
    const name = cleanName(payload && payload.name) || parseUrl(url).hostname.replace(/^www\./, '');
    const site = { id: crypto.randomBytes(8).toString('hex'), name, url, color: pickColor(), createdAt: Date.now() };
    const sites = loadSites();
    sites.push(site);
    await saveSites(sites);
    try {
      await writeLauncher(site);
    } catch (err) {
      console.error('Could not write launcher:', err);
    }
    refreshIcon(site.id);
    return site;
  }));

  handle('sites:remove', (id) => withSitesLock(async () => {
    requireId(id);
    const next = loadSites().filter((s) => s.id !== id);
    await saveSites(next);
    await removeLauncher(id);
    await fsp.rm(iconPath(id), { force: true });
    const win = siteWindows.get(id);
    if (win && !win.isDestroyed()) win.destroy();
    await clearSiteData(id);
    return next;
  }));

  handle('sites:open', (id) => {
    requireId(id);
    const site = loadSites().find((s) => s.id === id);
    if (!site) throw new Error('That app no longer exists.');
    openSiteWindow(site);
    return true;
  });
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

function siteIdFromArgv(argv) {
  for (const arg of argv) {
    const m = /^--open-site=([a-f0-9]{16})$/.exec(arg);
    if (m) return m[1];
  }
  return null;
}

function routeStartup(argv) {
  const id = siteIdFromArgv(argv);
  if (id) {
    const site = loadSites().find((s) => s.id === id);
    if (site) {
      openSiteWindow(site);
      return;
    }
  }
  createManagerWindow();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (app.isReady()) routeStartup(argv);
  });

  app.whenReady().then(() => {
    // The manager uses the default session; it never needs any permission.
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    registerIpc();
    updateDockMenu();
    routeStartup(process.argv);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createManagerWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
