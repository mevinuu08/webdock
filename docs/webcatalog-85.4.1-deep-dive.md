> **Note.** This is an independent static analysis of the publicly distributed WebCatalog 85.4.1 Linux package, written while designing WebDock. It is not affiliated with or endorsed by WebCatalog. Findings come from reading the shipped code; none were tested against a running app, and later versions may differ.

# WebCatalog 85.4.1 (Linux .deb): deep dive

Static analysis only: the package was unpacked, never installed or run.
Package SHA-256 `6a474ff1e3bd99a9ba6b5326a952b7a32987e7402831a2b1502b2347c9e75537`,
`app.asar` SHA-256 `5f7134484f24a30ad083acd5e0e0891fd8de9842fb2363201925b130cbcfed6d`.
Code is minified, so the short names below (`Lo`, `tN`, `R0` and so on) are bundler names, not original source names.

## 1. Architecture

- The main window is a local React UI (`build/renderer/index.html`).
- Once you're signed in, a second `WebContentsView` loads the **remote** catalogue site `https://atlas.webcatalog.io` inside the app.
- Sign-in runs in a separate view with the `auth-view` partition and no preload, using PKCE against `auth.webcatalog.io`.
- API calls go to `https://trpc.webcatalog.io`.
- Each "web app" you create is a separate Electron app built from a template called "photon".
- The photon template and Electron itself are downloaded from `https://cdn-2.webcatalog.io`.

## 2. The API exposed to pages (`renderer-preload.js`)

The preload exposes three globals through `contextBridge`:

| Global | What it is |
|---|---|
| `window.data` | Synchronous snapshot: OS release, **device ID**, feature flags, platform, app version |
| `window.shellRemote` | `openExternal(url)` |
| `window.service` | 22 proxied services, about 120 functions and observables |

`window.service` groups:

| Service | Notable members |
|---|---|
| `appManagement` | `installAsync`, `editAsync`, `updateAsync`, `reinstallAsync`, `uninstallAsync`, `launchAppAsync`, `getPathsAsync`, `apps$` |
| `auth` | `getAccessTokenAsync`, `logInAsync`, `logOutAsync`, `isSignedIn$` |
| `settings` | `getAll`, `set`, `setSyncedValues`, `resetAll` |
| `autoLaunch` | `setOpenAtLogin` |
| `remote` | `dialogShowOpenDialog`, `shellOpenExternal`, `windowSetTitleBarOverlay` |
| `storageSense` | `clearCacheAsync`, `clearAllCacheAsync` |
| `updater` | `checkForUpdates`, `applyUpdates` |
| `featureFlags` | `set`, `resetAll` |
| `shutdown` | `quit` |
| others | `user`, `licensing`, `sync`, `i18n`, `theme`, `menu`, `network`, `mainWindow`, `atlasView`, `authView`, `avatars`, `connectedAccount`, `action` |

Each call is sent over IPC through the bundled `electron-typed-bridge`, a fork of electron-ipc-proxy.

## 3. Who can call it: the main finding

- **The bridge supports an `authorize(event)` check, but the app never passes one.** Every service is registered with `Lo(service, descriptor)` and no options. No `senderFrame` or sender-URL checks were found anywhere in `electron.js`.
- **The preload (`tN`) is attached to two views:**
  1. the local main UI (`file://…/renderer/index.html`);
  2. the **remote `https://atlas.webcatalog.io` view** (`createView`, with `preload:tN`).
- In the local UI's bundles, the only services called by name are `auth.*`, `authView.*`, `atlasView.reloadView`, `network.setOnlineStatus`, `remote.windowSetTitleBarOverlay` and `user.setUserInfo`. That search was for `service.x.y` patterns only, so destructured calls could be missed.
- **Inference:** the rest of the API is driven by the remote catalogue website. That includes app install, uninstall and launch, settings, launch at login, file dialogs and the access token.

**What this means:** any script running in the `atlas.webcatalog.io` main frame has the same power as the desktop app's own UI. That could be the site itself, an XSS bug on it, or a compromised script it includes. It can:

- read your access token (`auth.getAccessTokenAsync`);
- install, rebuild, launch or uninstall web apps;
- change settings, including the installation path;
- turn on launch at login;
- open http, https or mailto links in your default browser.

### What limits this

- `contextIsolation: true`, `nodeIntegration: false` and `webSecurity: true` are set on every view.
- The atlas view's `will-navigate` and `will-redirect` handlers block navigation to any other origin and open it in the external browser instead. Other sites therefore can't load in that view with the preload.
- `nodeIntegrationInSubFrames` isn't set, so iframes don't get the preload (Electron's default).
- `shellOpenExternal` only allows `http:`, `https:` and `mailto:` (`$M`). Pages can't open `file:` links or launch custom URL schemes.

### Related: the refresh token is given to the remote page as a script-readable cookie

```
cookies.set({url: atlas, name: "webcatalog_auth_refresh_token", value: <refresh token>,
             httpOnly: false, secure: true, sameSite: "strict"})
```

- `httpOnly:false` means JavaScript on `atlas.webcatalog.io` can read the long-lived refresh token, not just the short-lived access token.
- On disk the same token is in `~/.config/WebCatalog/auth.json` as plain JSON, and Chromium's cookie encryption fuse is off.

## 4. App creation (`install-app-forked.js`)

Flow: `installAsync(id, {name, url, icon, opts, organizationId})` → `buildAsync` → photon template and Electron download → forked helper.

**Downloads**
- The photon template comes from `cdn-2.webcatalog.io/photon/<ver>/template-linux-x64.json`. The zip is checked against the SHA-256 in that JSON.
- Electron comes from `cdn-2.webcatalog.io/electron/<ver>/`. The zip is checked against `SHASUMS256.txt` from the same host.
- Both checks only catch corrupted downloads. The checksums come from the same CDN as the files and nothing is signed, so they don't protect against a compromised CDN.
- The template JSON can force an update with `minimumWebCatalogVersion`.

**The helper's environment**
- It runs with the whole `process.env` plus `ELECTRON_NO_ASAR=true`.

**What it writes on Linux**
- The app folder at `<installationPath>/<name>`. The default is under your home folder; the path is a setting that pages can change.
- `~/.local/share/applications/webcatalog-<id>.desktop`, containing:
  ```
  Name=<name>  GenericName=<name>  Icon=<app>/resources/app.asar.unpacked/build/icon.png
  Exec="<app>/<name>"  StartupWMClass=<name>  Categories=Network;WebBrowser;
  ```
- File and link handler registration, depending on your settings. It's forced on for the Google Docs, Sheets, Slides, Drive and Drawings apps.
- `chmod` calls on the app files.

**How inputs are cleaned**
- `name` goes through `sanitize-filename`, which removes `/`, control characters and newlines. This blocks inserting extra lines (such as a second `Exec=`) into the `.desktop` file.
- `Exec` is quoted and escaped (`R0`).
- **`id` is not validated.** `installAsync` only checks that the ID isn't already used, and the helper does `path.join(applicationsDir, "webcatalog-"+id+".desktop")`. An ID containing `../` could therefore write that `.desktop` file to other folders under your home, for example `~/.config/autostart/` to launch the app at login. The file's contents are still a launcher for a WebCatalog-built app, not an arbitrary command. **Inferred from code; not tested.**
- `icon` can be a URL (downloaded) or a **local file path** that gets copied. The copy must pass the PNG check (`CC`), otherwise the default icon is used.

**Uninstall** (`uninstall-app-forked.js`): deletes the paths `getPathsAsync(id)` returns for an app that's already in the list.

## 5. Summary ranking

| # | Finding | Evidence | Confidence |
|---|---|---|---|
| 1 | Remote `atlas.webcatalog.io` page gets the full privileged `window.service` API with no per-caller authorization | `preload:tN` in atlas `createView`; `Lo(t,n)` without `authorize` | Observed in code |
| 2 | Refresh token placed in a script-readable cookie for the remote page | `cookies.set(... httpOnly:!1 ...)` | Observed |
| 3 | Refresh token stored as plain JSON on disk; cookie encryption fuse off | `auth.json`, fuse `EnableCookieEncryption=disabled` | Observed |
| 4 | App `id` not validated before it's used in a `.desktop` file path | `installAsync`; helper `z0` | Inferred, untested |
| 5 | Downloaded engine checked only by checksums from the same CDN | `downloadPhotonAsync` / `downloadElectronAsync` | Observed |
| 6 | `OnlyLoadAppFromAsar` fuse off | REA `inspect_electron_fuses` `ev_b87f50…` | Observed |

Good practice also observed: context isolation everywhere, Node.js integration off, origin-locked navigation, an allow-list on `openExternal`, PKCE sign-in, cleaned app names, and no analytics libraries found by name.

## Limits

- REA's semantic analysis stopped early (resource limit) on `electron.js` and two renderer bundles. Those findings come from reading the code with targeted searches, not from a complete call graph.
- Nothing was run, so all behaviour described above is what the code says should happen, not what was seen happening.
- Package signatures were not verified.
- The remote atlas site's own code was not examined.
