<p align="center"><img src="build/icon.png" width="104" alt=""></p>

<h1 align="center">WebDock</h1>

<p align="center"><em>Turn any website into an app you keep close.</em><br>
WhatsApp, Gmail, Notion, your team wiki: each one gets its own window, icon and separate sign-in.<br>
A free, open-source <strong>WebCatalog alternative</strong> for Windows, macOS, Linux and Android.</p>

<p align="center">
  <a href="https://mevinuu08.github.io/webdock/"><img alt="Download WebDock" src="https://img.shields.io/badge/Download-WebDock-4b6a43?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://github.com/mevinuu08/webdock/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/mevinuu08/webdock?color=4b6a43&label=release"></a>
  <a href="https://github.com/mevinuu08/webdock/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/mevinuu08/webdock/total?color=b3643b"></a>
  <img alt="Platforms" src="https://img.shields.io/badge/Windows%20%C2%B7%20macOS%20%C2%B7%20Linux%20%C2%B7%20Android-84776a">
  <a href="https://github.com/mevinuu08/webdock/actions/workflows/build.yml"><img alt="Build" src="https://img.shields.io/github/actions/workflow/status/mevinuu08/webdock/build.yml?label=build"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/github/license/mevinuu08/webdock?color=84776a"></a>
</p>

<p align="center">
  <a href="https://mevinuu08.github.io/webdock/"><strong>Website</strong></a> ·
  <a href="#download">Download</a> ·
  <a href="#security-design">Security design</a> ·
  <a href="https://github.com/mevinuu08/webdock/issues/new">Report a problem</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dark.png">
    <img src="docs/screenshots/light.png" width="720" alt="The WebDock window, listing six sites (Wikipedia, GitHub, WhatsApp, Notion, Proton Mail and Figma), each with its own icon and an Open button">
  </picture>
</p>

## Why WebDock

- **Its own window and icon.** Every site opens like a real app, with the
  site's own icon in your Start menu, apps menu, Dock or home screen.
- **Separate sign-ins.** Each site keeps its own cookies and storage, so two
  accounts never mix, and removing a site signs it out completely.
- **Locked down.** Websites run sandboxed with no way into the app. Camera and
  microphone only after you say yes. No account, no server, no tracking.
- **Calm design.** Paper and ink, moss and clay, a soft serif; light and dark
  follow your system.

WebDock is an original app written from scratch (MIT licensed) and shares no
code with any other product. The desktop version is built on Electron; the
Android version is a small native app with the same idea.

<details>
<summary><strong>More screenshots</strong></summary>
<p align="center">
  <img src="docs/screenshots/remove.png" width="49%" alt="Removing a site asks for confirmation inside its row">
  <img src="docs/screenshots/empty.png" width="49%" alt="The empty list, with a small line drawing of a plant">
</p>
</details>

## Download

The easiest way is the [WebDock website](https://mevinuu08.github.io/webdock/),
which picks the right file for your system. Or take it from the
[latest release](https://github.com/mevinuu08/webdock/releases/latest).
`SHA256SUMS.txt` in the same release lists each file's checksum.

| System | File | Each site gets |
|---|---|---|
| Linux (Debian, Ubuntu; x86-64) | `webdock_<version>_amd64.deb` | a launcher in your apps menu |
| Windows 10/11 (x64) | `WebDock-Setup-<version>-x64.exe` | a Start-menu shortcut and its own taskbar button |
| macOS, Apple Silicon | `WebDock-<version>-mac-arm64.dmg` | an entry in WebDock's Dock menu |
| macOS, Intel | `WebDock-<version>-mac-x64.dmg` | an entry in WebDock's Dock menu |
| Android 8+ | `WebDock-<version>-android.apk` | an optional home-screen icon and its own Recents card |

Then open **WebDock**, type a web address, and tap or click **Add to shelf**.
Removing a site deletes its launcher, closes it and clears its saved logins.
Installing a newer version over an older one keeps your sites.

### Linux

```bash
sudo apt install ./webdock_<version>_amd64.deb
```

apt pulls in the declared dependencies (`libgtk-3-0`, `libnss3` and so on).

### Windows

Run the installer. It installs for your user only, with no admin prompt.
The installer isn't signed with a paid code-signing certificate, so Windows
SmartScreen may say it "protected your PC": click **More info**, then
**Run anyway**. Uninstalling removes the per-site shortcuts too.

### macOS

Open the `.dmg` and drag WebDock to Applications. The app is ad-hoc signed,
not signed by an Apple developer account, so the first time macOS will refuse
to open it. Go to **System Settings → Privacy & Security**, scroll down, and
click **Open Anyway** next to WebDock. Right-click WebDock in the Dock to open
any of your sites.

### Android

Open the `.apk` on your phone and allow installing from that app when Android
asks. The Android version is a small native app, not Electron:

- Each site opens full screen with its own sign-in storage (needs Android
  System WebView 114 or newer, which current phones have; older ones share
  one storage between sites).
- **Add to home screen** in a site's ⋮ menu pins it with the site's own icon.
- Sites only get the camera or microphone after you say yes, and never your
  location.
- **Desktop version** asks a site for its computer layout. It's ticked
  automatically for WhatsApp Web, which refuses phone browsers.
- Websites can't show notifications: Android's WebView doesn't support them.

### Browser identity

Desktop site windows identify themselves as plain Chrome (the "WebDock" and
"Electron" parts of the browser identity are removed), because some sites,
such as WhatsApp Web, refuse browsers they don't recognise.

## Look and feel (1.1.0)

- Warm paper-and-ink palette: moss green for actions, clay for small accents.
  Light and dark themes follow your system setting.
- Headings and site names in **Fraunces**, a soft serif. Body text in
  **Instrument Sans**. Both are bundled (`src/fonts/`, SIL Open Font
  License), so nothing is loaded from the web.
- The add form reads as a sentence: *Add* [address] *and call it* [name].
- Sites are listed in a single column, each with its own icon on a light tile.
  Sites without a usable icon get an earthy single-letter tile.
- Removing a site asks for confirmation inside its row, not in a pop-up
  window. Esc cancels.
- Line drawings for the empty list and the "Can't reach" page.

### Site icons

After you add a site, WebDock fetches that site's own icon in the background.
It downloads the page, looks for its icon links, and tries
`/apple-touch-icon.png` and `/favicon.ico`.

- The request goes only to the site you added, with no cookies, from a
  temporary session that keeps nothing.
- Downloads are capped (512 KB for the page, 256 KB per icon, 8 seconds each).
- The main process never decodes the image. It only checks the file type from
  its first bytes and, for PNGs, the width. The picture itself is drawn by the
  sandboxed manager page.
- PNG icons 48 px or wider are saved to `~/.config/WebDock/icons/<id>.png` and
  used for the site's menu launcher. Other icons are shown only in the manager.

## What gets installed (Linux)

On Windows the per-site shortcuts are in your Start menu under *WebDock*,
and your data is in `%APPDATA%\WebDock`. On macOS it's in
`~/Library/Application Support/WebDock`.

| Path | What it is |
|---|---|
| `/opt/WebDock/` | The Electron app |
| `/usr/bin/webdock` | Symlink used by the launchers |
| `/usr/share/applications/webdock.desktop` | Menu entry for the manager window |
| `/usr/share/icons/hicolor/512x512/apps/webdock.png` | App icon |
| `/etc/apparmor.d/webdock` | AppArmor profile, installed only where AppArmor supports it (Ubuntu 24.04+) |

Per user:

- `~/.local/share/applications/webdock-<id>.desktop`: one launcher per site,
  with `Exec=webdock --open-site=<id>`. Its `Icon=` is the site's own icon when
  one was found, otherwise `webdock`.
- `~/.config/WebDock/sites.json`: your list of sites.
- `~/.config/WebDock/icons/`: saved site icons.
- Each site uses its own session partition, `persist:site-<id>`, so cookies and
  logins are kept separate.

## Security design

**Websites can't reach the app.**
- Site windows are sandboxed and context-isolated, with Node.js turned off and
  an empty preload. A loaded website has no bridge into WebDock, so it can't
  install, launch or control anything.
- Pop-ups a site opens get the same locked-down settings.

**The privileged API is small and checks who's calling.**
- Only the local manager page receives an API: four IPC calls (`listSites`,
  `addSite`, `removeSite`, `openSite`), plus `onSitesChanged`. That one only
  tells the page, with no data, to reload the list, for example once an icon
  arrives.
- Each handler first checks the caller is the manager window's main frame on
  the manager page. Anything else gets "Not allowed".
- The manager page is `file://` with a strict Content-Security-Policy.

**The manager can't be pointed anywhere else.** It may only load its own
page. Dragging a file onto the window, or any other navigation, is blocked, so
no other page can ever receive the API.

**Inputs are checked in the main process.**
- Site IDs are generated with `crypto.randomBytes` and must match
  `^[a-f0-9]{16}$` everywhere they're used, so they can't be used for path
  traversal.
- Web addresses must be http(s) with a real host name.
- Control characters, including newlines, are stripped from app names before
  they're written to a `.desktop` file, so a name can't add lines to it.
  `Exec=` is a fixed command.

**Navigation inside site windows.**
- http(s) navigation stays in the window, so sign-in redirects (Google,
  Microsoft, SSO, OAuth) work.
- `file:`, dropped files and other schemes are blocked. `mailto:` links go to
  your mail client.
- OAuth and SSO pop-ups open as locked-down child windows.
- "Open in new tab" links to other sites open in your real browser.

**Permissions, per site.**
- Notifications, fullscreen and copying to the clipboard are allowed.
- Camera, microphone, location, screen sharing and MIDI ask you first. The
  answer is remembered until WebDock closes.
- Everything else is denied. The manager window is denied everything.

**Load errors.** If a site can't be reached, its window shows a "Can't reach"
page with a **Try again** button instead of staying blank.

**Electron fuses** (set at build time):

| Fuse | Setting |
|---|---|
| RunAsNode | off |
| `NODE_OPTIONS` | off |
| `--inspect` arguments | off |
| Cookie encryption | on |
| Load app only from `app.asar` | on |

**AppArmor.** Ubuntu 24.04 and newer restrict the unprivileged user namespaces
that Chromium's sandbox needs. The package installs a profile that grants only
`userns` to `/opt/WebDock/webdock`. Older systems skip it.
`/opt/WebDock/chrome-sandbox` is made setuid only on kernels without user
namespaces.

**Privacy.** No telemetry, no analytics and no remote configuration. The only
network requests WebDock makes on its own are the icon lookups described
above, and they go only to the sites you add.

## Rebuild from source

Every tagged version is built by [GitHub Actions](.github/workflows/build.yml)
on Linux, Windows and macOS runners. Each desktop build is started once and
checked over the DevTools protocol, to confirm the manager window loads from
`app.asar`. To build yourself:

```bash
npm install
npm run dist:linux     # .deb (amd64); on any OS with dpkg-deb and fakeroot
npm run dist:win       # Windows installer; run on Windows
npm run dist:mac       # macOS .dmg files; run on a Mac
```

Android (needs JDK 17, the Android SDK and Gradle 8.10):

```bash
gradle -p android assembleRelease
```

Release builds are signed only when `WEBDOCK_KEYSTORE` and
`WEBDOCK_KEYSTORE_PASSWORD` are set; otherwise the APK is unsigned.

### Build notes

- **Fuses.** The fuses are flipped by `scripts/after-pack.js`, an electron-builder
  `afterPack` hook that uses `@electron/fuses`. electron-builder 25 has no
  built-in `electronFuses` option. The fuses are bytes inside the binary, so
  this works whatever architecture you build on.
- **Cross-building.** The build machine is arm64, so the amd64 package is
  cross-built. electron-builder downloads the x64 Electron for the payload. The
  `.deb` is then assembled with `dpkg-deb`, which works on any architecture,
  because electron-builder's bundled `fpm` is an x86 program that won't run on
  an arm64 machine.
- **arm64 package.** Build the payload with `--arm64` instead of `--x64`, then
  run `scripts/pack-deb.sh arm64`.
- **macOS signing.** With no Apple certificate, `after-pack.js` re-signs the
  app ad hoc after flipping the fuses; Apple Silicon won't run unsigned code.
- **Asar integrity.** On Windows and macOS electron-builder embeds the
  `app.asar` hash, and the `EmbeddedAsarIntegrityValidation` fuse makes
  Electron check it at startup.

## Also in this repo

[`docs/webcatalog-85.4.1-deep-dive.md`](docs/webcatalog-85.4.1-deep-dive.md):
an independent static analysis of another web-app manager, written while
designing WebDock. WebDock shares no code with it.

## Licence

WebDock is under the [MIT licence](LICENSE). The bundled fonts in `src/fonts/`
(Fraunces and Instrument Sans) are under the SIL Open Font License 1.1; see the
`OFL-*.txt` files there.

[Back to top](#readme)
