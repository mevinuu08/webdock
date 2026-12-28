'use strict';

// Site windows get NO privileged API. This preload is intentionally empty:
// a site loaded in WebDock is just a sandboxed, context-isolated browser view
// with no bridge back into the app. It exists only so the webPreferences are
// explicit about there being nothing here.
