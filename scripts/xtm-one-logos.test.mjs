/**
 * The copy of XTM One's integration logos against the pin, and the pin against XTM One at its commit.
 * Run with `yarn test:scripts`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CONSTANTS_FILE, LOGO_DIR, parseProviderLogos, PIN_FILE } from './xtm-one-logos.mjs';

const pin = JSON.parse(fs.readFileSync(PIN_FILE, 'utf8'));
const CACHE_DIR = fileURLToPath(new URL(`../node_modules/.cache/xtm-one-logos/${pin.commit}/`, import.meta.url));

describe('parseProviderLogos', () => {
  it('reads the keys of PROVIDER_LOGOS only, quoted or not, sorted', () => {
    const source = [
      'export const OTHER_LOGOS = assetPaths({ slack: "/logos/other.svg" });',
      'export const PROVIDER_LOGOS: Record<string, string> = assetPaths({',
      '  // scanners',
      '  wiz: "/logos/wiz.svg",',
      '  "prisma_cloud": "/logos/prisma-cloud.svg",',
      '  aikido: "/logos/aikido.svg",',
      '});',
      'export const PROVIDER_LOGOS_LIGHT = assetPaths({ wiz: "/logos/wiz-light.svg" });',
    ].join('\n');

    assert.deepEqual(parseProviderLogos(source), { aikido: 'aikido.svg', prisma_cloud: 'prisma-cloud.svg', wiz: 'wiz.svg' });
  });

  it('refuses an entry it cannot read as a key and a logo file', () => {
    const source = 'export const PROVIDER_LOGOS = assetPaths({\n  wiz: "/logos/wiz.svg",\n  Prisma-Cloud: "/logos/prisma-cloud.svg",\n});';

    assert.throws(() => parseProviderLogos(source), /2 PROVIDER_LOGOS entries, 1 of them/);
  });
});

describe('the copied logos', () => {
  it('hold every file the pin names, and nothing else', () => {
    assert.deepEqual(fs.readdirSync(LOGO_DIR).toSorted(), [...new Set(Object.values(pin.logos))].toSorted());
  });

  it('name the integrations XTM One maps at the pinned commit', async () => {
    const cached = path.join(CACHE_DIR, 'constants.ts');
    if (!fs.existsSync(cached)) {
      const url = `https://raw.githubusercontent.com/${pin.repository}/${pin.commit}/${CONSTANTS_FILE}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch((error) => {
        throw new Error(`${url} could not be downloaded`, { cause: error });
      });
      assert.ok(response.ok, `${url} answered HTTP ${response.status}`);
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(`${cached}.part`, await response.text());
      fs.renameSync(`${cached}.part`, cached);
    }

    assert.deepEqual(pin.logos, parseProviderLogos(fs.readFileSync(cached, 'utf8')), 'run node scripts/xtm-one-logos.mjs --pinned');
  });
});
