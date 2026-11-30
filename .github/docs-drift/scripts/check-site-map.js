/**
 * Checks site-map.yml against a checkout of the documentation site's mirror,
 * without calling any AI: every page that needs an entry has one, every entry's
 * page exists, and every watch matches a file of this repository.
 *
 *   node .github/docs-drift/scripts/check-site-map.js <dir>
 *
 * <dir> holds the mirror, or at least its docs/content.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { gitLines as git, parseMap } from './drift-context.js';

const MAP = '.github/docs-drift/site-map.yml';

// Shared deploy pages the map leaves out on purpose, one `# unaudited: <path>` header line each.
const parseUnaudited = (text) => [...text.matchAll(/^# unaudited: (\S+)/gm)].map(([, doc]) => doc);

/**
 * The pages of the site that a map entry has to cover: every OpenCRQ page, and
 * every deploy page naming OpenCRQ that the map does not list as unaudited.
 */
export const unmapped = (siteDir, mapText) => {
  const mapped = new Set([...parseMap(mapText).map((e) => e.doc), ...parseUnaudited(mapText)]);
  return fs
    .readdirSync(path.join(siteDir, 'docs/content'), { recursive: true })
    .map((f) => `docs/content/${f.split(path.sep).join('/')}`)
    .filter(
      (f) =>
        /^docs\/content\/opencrq\/.+\.md$/.test(f) ||
        (/^docs\/content\/deploy\/.+\.md$/.test(f) &&
          /\bOpenCRQ\b/.test(fs.readFileSync(path.join(siteDir, f), 'utf8'))),
    )
    .filter((f) => !mapped.has(f))
    .sort();
};

const main = (dir) => {
  const site = path.resolve(dir || '');
  if (!dir || !fs.existsSync(path.join(site, 'docs/content'))) {
    console.error(`${dir || '(none)'} is not a checkout of the documentation site's mirror`);
    process.exit(2);
  }
  const mapText = fs.readFileSync(MAP, 'utf8');
  const entries = parseMap(mapText);
  let problems = 0;

  const missing = unmapped(site, mapText);
  if (missing.length > 0) {
    console.log('UNMAPPED  every OpenCRQ page of the site, and every deploy page naming OpenCRQ, has to be in the map or listed as unaudited');
    missing.forEach((f) => console.log(`          ${f}`));
    problems += missing.length;
  }
  for (const { doc, watches } of entries) {
    if (!fs.existsSync(path.join(site, doc))) {
      console.log(`BROKEN  ${doc}  <-- page does not exist on the site`);
      problems++;
      continue;
    }
    const dead = watches.filter((w) => git(['ls-files', '--', `:(glob)${w}`]).length === 0);
    if (dead.length > 0) {
      console.log(`DEAD    ${doc}`);
      dead.forEach((w) => console.log(`          watch matches no tracked file: ${w}`));
      problems++;
    }
  }

  console.log(`\n${entries.length} pages mapped, ${parseUnaudited(mapText).length} left out as unaudited.`);
  console.log(problems === 0 ? 'Map is healthy.' : `${problems} map problem(s) to fix.`);
  process.exit(problems === 0 ? 0 : 1);
};

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]);
}
