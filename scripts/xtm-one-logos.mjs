/**
 * Copies the integration logos of XTM One, the names it pushes findings under, into OpenCRQ.
 *
 * Usage: node scripts/xtm-one-logos.mjs [--ref <ref> | --pinned]
 *   --ref     branch, tag or commit of the XTM One repository to copy from (default: main)
 *   --pinned  the commit the pin already names, after Renovate moved it
 *
 * XTM One's `PROVIDER_LOGOS` maps each integration's key, which is the `subSource` its push names, to
 * a file of `frontend/public/logos/`. The files land in `front/public/img/sources/`, a folder this
 * script owns whole, and the map with the commit in `xtm-one-logos.json`, which Renovate moves as XTM
 * One's main moves.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PIN_FILE = path.join(ROOT, 'module/src/modules/finding-sources/xtm-one-logos.json');
export const LOGO_DIR = path.join(ROOT, 'front/public/img/sources');
export const CONSTANTS_FILE = 'frontend/src/lib/constants.ts';
const LOGOS_DIR = 'frontend/public/logos';

/**
 * Logos whose notice names a license GDL-XTM-0002 does not list, and which mark no source of
 * findings: never copied.
 */
const LEFT_OUT = new Set(['google_search.svg', 'vuln_intel.svg']);

/** The `key: "/logos/<file>"` entries of `PROVIDER_LOGOS` in XTM One's constants, sorted by key. */
export const parseProviderLogos = (source) => {
  const start = source.indexOf('export const PROVIDER_LOGOS');
  if (start === -1) {
    throw new Error(`${CONSTANTS_FILE} declares no PROVIDER_LOGOS`);
  }
  const block = source.slice(source.indexOf('\n', start), source.indexOf('});', start));
  const entries = [...block.matchAll(/^\s*(?:"([^"]+)"|([a-z0-9_]+)):\s*"\/logos\/([^"/]+)"/gm)];
  // A mark XTM One serves from elsewhere than its logos folder (its own emblem) is not one of them.
  const elsewhere = [...block.matchAll(/^\s*(?:"[^"]+"|[a-z0-9_]+):\s*"(?!\/logos\/)/gm)].length;
  // An entry in a shape this reading misses would leave its integration without a logo, unnoticed.
  const written = [...block.matchAll(/^\s*[^\s/][^:\n]*:\s*\S/gm)].length;
  if (written !== entries.length + elsewhere) {
    throw new Error(`${CONSTANTS_FILE} holds ${written} PROVIDER_LOGOS entries, ${entries.length} of them read as a key and a logo file`);
  }
  const logos = {};
  for (const [, quoted, bare, file] of entries) {
    if (!LEFT_OUT.has(file)) {
      logos[quoted ?? bare] = file;
    }
  }
  return Object.fromEntries(Object.entries(logos).toSorted(([a], [b]) => a.localeCompare(b)));
};

const raw = async (repository, commit, file) => {
  const url = `https://raw.githubusercontent.com/${repository}/${commit}/${file}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) {
    throw new Error(`${url} answered HTTP ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
};

export const fetchProviderLogos = async (repository, commit) =>
  parseProviderLogos((await raw(repository, commit, CONSTANTS_FILE)).toString('utf8'));

const main = async () => {
  const pin = JSON.parse(fs.readFileSync(PIN_FILE, 'utf8'));
  const args = process.argv.slice(2);
  let ref = 'main';
  let pinned = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--ref' && args[i + 1] && !args[i + 1].startsWith('--')) {
      ref = args[++i];
    } else if (args[i] === '--pinned') {
      pinned = true;
    } else {
      console.error('usage: node scripts/xtm-one-logos.mjs [--ref <ref> | --pinned]');
      process.exit(2);
    }
  }
  let commit = pin.commit;
  if (!pinned) {
    const answer = await fetch(`https://api.github.com/repos/${pin.repository}/commits/${encodeURIComponent(ref)}`, { headers: { Accept: 'application/vnd.github.sha' } });
    if (!answer.ok) {
      throw new Error(`${pin.repository} answered HTTP ${answer.status} for the ref ${ref}`);
    }
    commit = (await answer.text()).trim();
  }

  const logos = await fetchProviderLogos(pin.repository, commit);
  const files = new Set(Object.values(logos));
  const downloaded = [];
  for (const file of files) {
    downloaded.push([file, await raw(pin.repository, commit, `${LOGOS_DIR}/${file}`)]);
  }
  fs.mkdirSync(LOGO_DIR, { recursive: true });
  for (const [file, bytes] of downloaded) {
    fs.writeFileSync(path.join(LOGO_DIR, file), bytes);
  }
  for (const held of fs.readdirSync(LOGO_DIR)) {
    if (!files.has(held)) {
      fs.rmSync(path.join(LOGO_DIR, held));
    }
  }
  fs.writeFileSync(PIN_FILE, `${JSON.stringify({ repository: pin.repository, commit, logos }, null, 2)}\n`);
  console.log(`${files.size} logos for ${Object.keys(logos).length} integrations, from ${pin.repository}@${commit}`);
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
