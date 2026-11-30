/**
 * Pins which pages of the documentation site the site map has to cover. Run with `yarn test:scripts`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { unmapped } = await import(pathToFileURL(path.join(ROOT, '.github/docs-drift/scripts/check-site-map.js')));

describe('docs drift site map', () => {
  it('requires a map entry for every OpenCRQ page and every deploy page naming OpenCRQ not listed as unaudited', () => {
    const site = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-drift-site-'));
    const page = (p, text) => {
      fs.mkdirSync(path.join(site, path.dirname(p)), { recursive: true });
      fs.writeFileSync(path.join(site, p), text);
    };
    const doc = 'docs/content/opencrq/use/search.md';
    page(doc, '# Search\n');
    page('docs/content/opencrq/index.md', '# OpenCRQ\n');
    page('docs/content/deploy/plan/sizing.md', 'OpenCRQ needs 4 GB.\n');
    page('docs/content/deploy/index.md', 'OpenCTI, OpenAEV, OpenCRQ.\n');
    page('docs/content/deploy/plan/network.md', 'OpenCTI only.\n');
    page('docs/content/reference/opencrq/configuration.md', 'OpenCRQ settings.\n');
    const map = `# unaudited: docs/content/deploy/index.md  the platform overview\n\n- doc: ${doc}\n  watches:\n    - src/**\n`;
    assert.deepEqual(unmapped(site, map), ['docs/content/deploy/plan/sizing.md', 'docs/content/opencrq/index.md']);
  });
});
