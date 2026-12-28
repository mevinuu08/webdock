'use strict';

// Shown in a site window when the site fails to load. No privileged API here;
// "Try again" is just a normal link back to the site's own http(s) address.

const params = new URLSearchParams(location.search);
const siteName = params.get('name') || 'This app';
const url = params.get('url') || '';
const error = params.get('error') || '';

document.getElementById('title').textContent = `Can't reach ${siteName}`;
document.getElementById('code').textContent = error;

const retry = document.getElementById('retry');
let ok = false;
try {
  const u = new URL(url);
  ok = u.protocol === 'https:' || u.protocol === 'http:';
} catch {
  ok = false;
}
if (ok) {
  retry.href = url;
} else {
  retry.hidden = true;
}
