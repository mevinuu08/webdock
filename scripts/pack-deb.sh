#!/usr/bin/env bash
# Assemble a Debian package for WebDock from the electron-builder payload in
# dist/linux-unpacked. Runs natively on any arch (dpkg-deb is arch-agnostic);
# the packaged binaries are whatever electron-builder produced (amd64 here).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PAYLOAD="$ROOT/dist/linux-unpacked"
VERSION="$(node -p "require('$ROOT/package.json').version")"
ARCH="${1:-amd64}"
STAGE="$ROOT/dist/deb-stage"
OUT="$ROOT/dist/webdock_${VERSION}_${ARCH}.deb"

[ -d "$PAYLOAD" ] || { echo "missing $PAYLOAD (run electron-builder first)"; exit 1; }

rm -rf "$STAGE"
mkdir -p "$STAGE/opt/WebDock" \
         "$STAGE/usr/bin" \
         "$STAGE/usr/share/applications" \
         "$STAGE/usr/share/icons/hicolor/512x512/apps" \
         "$STAGE/DEBIAN"

cp -a "$PAYLOAD/." "$STAGE/opt/WebDock/"
cp "$ROOT/build/icon.png" "$STAGE/usr/share/icons/hicolor/512x512/apps/webdock.png"

# AppArmor profile: Ubuntu 24.04+ restricts unprivileged user namespaces,
# which Chromium's sandbox needs. This grants only `userns` to our binary.
mkdir -p "$STAGE/opt/WebDock/resources"
cat > "$STAGE/opt/WebDock/resources/apparmor-profile" <<'EOF'
abi <abi/4.0>,
include <tunables/global>

profile webdock /opt/WebDock/webdock flags=(unconfined) {
  userns,

  include if exists <local/webdock>
}
EOF

# Launcher on PATH so the per-site .desktop files (Exec=webdock ...) resolve.
ln -sf /opt/WebDock/webdock "$STAGE/usr/bin/webdock"

# Top-level menu entry for the manager window.
cat > "$STAGE/usr/share/applications/webdock.desktop" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=WebDock
GenericName=Web App Manager
Comment=Turn websites into desktop apps
Exec=webdock
Icon=webdock
Terminal=false
StartupWMClass=WebDock
Categories=Network;WebBrowser;Utility;
EOF

INSTALLED_KB="$(du -sk "$STAGE/opt" "$STAGE/usr" | awk '{s+=$1} END {print s}')"

cat > "$STAGE/DEBIAN/control" <<EOF
Package: webdock
Version: ${VERSION}
Architecture: ${ARCH}
Maintainer: WebDock <webdock@example.invalid>
Installed-Size: ${INSTALLED_KB}
Depends: libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0, libuuid1, libsecret-1-0
Recommends: libappindicator3-1
Priority: optional
Section: web
Homepage: https://webdock.example.invalid
Description: Turn websites into desktop apps
 WebDock wraps any website in its own desktop window and application-menu
 launcher, with isolated login storage per site. It is a self-contained
 Electron app and does not require an account or any cloud service.
EOF

# chrome-sandbox needs to be setuid root only on kernels without unprivileged
# user namespaces; otherwise Chromium uses the namespace sandbox.
cat > "$STAGE/DEBIAN/postinst" <<'EOF'
#!/bin/bash
set -e
if ! { [ -L /proc/self/ns/user ] && unshare --user true 2>/dev/null; }; then
  chmod 4755 /opt/WebDock/chrome-sandbox || true
else
  chmod 0755 /opt/WebDock/chrome-sandbox || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q /usr/share/icons/hicolor || true
fi

# Install the AppArmor profile where AppArmor supports it (Ubuntu 24.04+).
# Older AppArmor (no abi/4.0) does not need it, so skip quietly there.
SRC=/opt/WebDock/resources/apparmor-profile
DEST=/etc/apparmor.d/webdock
if command -v apparmor_parser >/dev/null 2>&1 && [ -d /etc/apparmor.d ]; then
  if apparmor_parser --skip-kernel-load --debug "$SRC" >/dev/null 2>&1; then
    cp -f "$SRC" "$DEST"
    if ! { [ -x /usr/bin/ischroot ] && /usr/bin/ischroot; } && \
       aa-enabled --quiet 2>/dev/null; then
      apparmor_parser --replace --write-cache --skip-read-cache "$DEST" || true
    fi
  fi
fi
exit 0
EOF
chmod 0755 "$STAGE/DEBIAN/postinst"

cat > "$STAGE/DEBIAN/postrm" <<'EOF'
#!/bin/bash
set -e
DEST=/etc/apparmor.d/webdock
if [ "$1" = "remove" ] || [ "$1" = "purge" ]; then
  if [ -f "$DEST" ]; then
    if command -v apparmor_parser >/dev/null 2>&1 && \
       ! { [ -x /usr/bin/ischroot ] && /usr/bin/ischroot; }; then
      apparmor_parser --remove "$DEST" >/dev/null 2>&1 || true
    fi
    rm -f "$DEST"
  fi
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database /usr/share/applications || true
fi
exit 0
EOF
chmod 0755 "$STAGE/DEBIAN/postrm"

# Normalise permissions: nothing group/world-writable; keep exec bits.
chmod 0755 "$STAGE" "$STAGE/opt" "$STAGE/usr"
chmod -R u+rwX,go+rX,go-w "$STAGE/opt" "$STAGE/usr"
chmod 0755 "$STAGE/opt/WebDock/webdock" "$STAGE/opt/WebDock/chrome-sandbox" \
           "$STAGE/opt/WebDock/chrome_crashpad_handler"

# md5sums for the file contents (everything except the DEBIAN control dir).
( cd "$STAGE" && find opt usr -type f -print0 | xargs -0 md5sum > DEBIAN/md5sums )

fakeroot dpkg-deb --build -Zxz "$STAGE" "$OUT"
echo "built: $OUT"
