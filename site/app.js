'use strict';

// Highlights the download for the visitor's system and points the big
// button at it. Links work without this script; it only adds convenience.

(async function () {
  const ua = navigator.userAgent;
  const data = navigator.userAgentData;
  const platform = (data && data.platform) || '';

  let os = null;
  if (/android/i.test(ua) || /android/i.test(platform)) os = 'android';
  else if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) os = 'ios';
  else if (/win/i.test(platform) || /windows/i.test(ua)) os = 'windows';
  else if (/mac/i.test(platform) || /macintosh/i.test(ua)) os = 'mac';
  else if (/linux|x11/i.test(platform) || /linux/i.test(ua)) os = 'linux';

  if (os === 'ios') {
    document.getElementById('ios-note').hidden = false;
    document.getElementById('primary-label').textContent = 'See downloads';
    document.getElementById('primary-meta').textContent = 'Not on iPhone yet; Windows, macOS, Linux, Android';
    return;
  }
  if (!os) return;

  // Macs: most are Apple Silicon. Chromium can tell us for sure.
  let macAsset = 'mac-arm';
  if (os === 'mac' && data && data.getHighEntropyValues) {
    try {
      const { architecture } = await data.getHighEntropyValues(['architecture']);
      if (architecture === 'x86') macAsset = 'mac-x64';
    } catch {
      /* keep the default */
    }
  }

  const assetKey = { windows: 'windows', mac: macAsset, linux: 'linux', android: 'android' }[os];
  const link = document.querySelector(`[data-asset="${assetKey}"]`);
  const card = document.querySelector(`.platform[data-os="${os}"]`);
  if (!link || !card) return;

  card.classList.add('mine');
  const names = { windows: 'Windows', mac: 'Mac', linux: 'Linux', android: 'Android' };
  const primary = document.getElementById('primary-download');
  primary.href = link.href;
  document.getElementById('primary-label').textContent = `Download for ${names[os]}`;
  const size = link.querySelector('.size');
  const extra = os === 'mac' ? (macAsset === 'mac-arm' ? 'Apple Silicon' : 'Intel') : '';
  document.getElementById('primary-meta').textContent = [extra, size && size.textContent].filter(Boolean).join(' · ') || 'Free';
  document.getElementById('cta-alt').innerHTML = '';
  const other = document.createElement('a');
  other.href = '#download';
  other.textContent = 'Other systems';
  document.getElementById('cta-alt').append(other);
})();
