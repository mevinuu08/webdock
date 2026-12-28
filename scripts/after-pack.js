'use strict';

// electron-builder afterPack hook: flip Electron fuses on the packaged binary.
// Fuses are bytes baked into the executable, so this works for any target
// arch regardless of the build host.

const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

module.exports = async function afterPack(context) {
  const { appOutDir, packager, electronPlatformName } = context;
  const isMac = electronPlatformName === 'darwin' || electronPlatformName === 'mas';
  const exe = isMac
    ? path.join(appOutDir, `${packager.appInfo.productFilename}.app`)
    : electronPlatformName === 'win32'
      ? path.join(appOutDir, `${packager.appInfo.productFilename}.exe`)
      : path.join(appOutDir, packager.executableName);

  await flipFuses(exe, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    // Only enforced by Electron on macOS/Windows; harmless on Linux.
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });
  console.log(`  • flipped Electron fuses on ${path.basename(exe)}`);

  // Flipping fuses (and electron-builder's Info.plist edits) break the
  // signature Electron ships with. Apple Silicon refuses to run unsigned code,
  // so without an Apple certificate we re-sign ad hoc ("-"). People still have
  // to approve the app once in System Settings, but it does run.
  if (isMac && !process.env.CSC_LINK && !process.env.CSC_NAME) {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', exe], { stdio: 'inherit' });
    execFileSync('codesign', ['--verify', '--deep', '--strict', exe], { stdio: 'inherit' });
    console.log(`  • ad-hoc signed ${path.basename(exe)}`);
  }
};
