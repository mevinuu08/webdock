'use strict';

// Starts a packaged WebDock and checks, over the DevTools protocol, that the
// manager window really loaded from app.asar. Used by CI on every OS.
// Usage: node scripts/smoke-test.js <path to executable> [extra args...]

const { spawn } = require('node:child_process');

const [exe, ...extra] = process.argv.slice(2);
const PORT = 9337;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const child = spawn(exe, [`--remote-debugging-port=${PORT}`, ...extra], { stdio: 'inherit' });
  let exited = null;
  child.on('exit', (code) => { exited = code; });

  let pages = [];
  for (let i = 0; i < 60 && exited === null; i++) {
    await wait(1000);
    try {
      pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      // Wait until the page has finished loading and set its own title.
      if (pages.some((p) => p.url.includes('manager.html') && p.title === 'WebDock')) break;
    } catch { /* not up yet */ }
  }
  child.kill();

  for (const p of pages) console.log(`page: ${p.title} | ${p.url}`);
  const manager = pages.find((p) => p.url.includes('manager.html'));
  if (exited !== null) throw new Error(`WebDock exited early with code ${exited}`);
  if (!manager) throw new Error('The manager window never loaded.');
  if (!manager.url.includes('app.asar')) throw new Error('Manager did not load from app.asar.');
  if (manager.title !== 'WebDock') throw new Error(`Unexpected title: ${manager.title}`);
  console.log('smoke test passed');
}

main().then(() => process.exit(0), (err) => { console.error(err.message); process.exit(1); });
