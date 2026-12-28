'use strict';

// Manager-window preload. Exposes a small, fixed API to the local manager UI
// only. Every call is a typed IPC round-trip to a main-process handler that
// checks the caller and re-validates its inputs. No Node, no ipcRenderer and
// no arbitrary channels are exposed to the page.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('webdock', {
  // 'linux', 'win32' or 'darwin': only used to word the page for this OS.
  platform: process.platform,
  listSites: () => ipcRenderer.invoke('sites:list'),
  addSite: (name, url) => ipcRenderer.invoke('sites:add', { name, url }),
  removeSite: (id) => ipcRenderer.invoke('sites:remove', id),
  openSite: (id) => ipcRenderer.invoke('sites:open', id),
  // Called (with no arguments) when the site list changes in the background,
  // e.g. once a site's icon has been fetched.
  onSitesChanged: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('sites:changed', () => callback());
  },
});
