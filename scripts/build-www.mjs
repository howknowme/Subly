// Copies the static app into www/ — the folder that GitHub Pages and the Android app both serve.
import { cp, rm, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('..', import.meta.url);
const out = new URL('www/', root);
const files = ['index.html', 'privacy.html', 'sw.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'css', 'js', 'fonts'];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const f of files) await cp(new URL(f, root), new URL(f, out), { recursive: true });

// Give the offline cache a new name on every build, so browsers that already have the
// app drop the old files and pick up the new version instead of serving stale code.
const build = (process.env.GITHUB_SHA || '').slice(0, 7) || Date.now().toString(36);
const swPath = new URL('sw.js', out);
await writeFile(swPath, (await readFile(swPath, 'utf8')).replace(/const VERSION = '[^']*';/, `const VERSION = 'subly-${build}';`));
console.log(`www/ ready (build ${build})`);
