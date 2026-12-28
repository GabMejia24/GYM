// GitHub Pages has no rewrites: it answers an unknown path with 404.html, so that file is the app.
// Runs after the build, which keeps the copy out of the service worker precache.
import { copyFileSync, existsSync } from 'node:fs';

const dist = new URL('../dist/', import.meta.url);
// The app served before at this address registered sw.js. Only a worker with the same name, at
// the root of the site, takes its place on the devices that have it.
if (!existsSync(new URL('sw.js', dist))) throw new Error('The build has no sw.js at its root.');
copyFileSync(new URL('index.html', dist), new URL('404.html', dist));
