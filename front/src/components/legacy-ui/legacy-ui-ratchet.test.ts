import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Regression gate of the vendored legacy library: the files importing `components/legacy-ui` are the
 * ones still on it, and no other file may start. The list only shrinks: a file that moves to a
 * Filigran Design System component leaves it in the same commit, and the entry for the library's last
 * component is deleted with the folder.
 */
const PENDING = [
  'components/layout/settings-layout/nav-toolbar-menu.tsx',
  'components/shared/audit-log-table.tsx',
  'components/shared/collapsible-field.tsx',
  'components/shared/date-form-input.tsx',
  'components/shared/metric-info.tsx',
  'components/shared/missing-data-accordion.tsx',
  'components/ui/data-page-layout.test.tsx',
  'components/ui/data-page-layout.tsx',
  'components/ui/data-table-i18n.ts',
  'components/ui/data-table-types.ts',
  'features/asset-dependencies/components/support-to-primary-links-card.tsx',
  'features/asset-dependencies/components/support-to-support-links-card.tsx',
  'features/dashboard/widgets/risk-treatment-scenario-card.tsx',
  'features/dashboard/widgets/scenarios-table-widget.tsx',
  'features/dashboard/widgets/threats-group.tsx',
  'features/dashboard/widgets/treatment-recommendations-group.tsx',
  'features/dashboard/widgets/where-risk-sits-group.tsx',
  'features/financial-profiles/financial-profile-questionnaire-fields.tsx',
  'features/loss-drivers/components/loss-drivers-data-table.tsx',
  'features/notifications/components/notification-bell.tsx',
  'features/onboarding/components/self-assessment-drawer.tsx',
  'features/risk-scenarios/components/crq-technique-breakdown.tsx',
  'features/risk-scenarios/components/risk-scenario-controls.tsx',
  'features/risk-scenarios/components/scenario-loss-estimates-page.tsx',
  'features/service-accounts/components/service-account-tokens.tsx',
  'features/users/components/effective-permissions-view.tsx',
  'features/xtm/xtm-counterparts.tsx',
  'utils/table-sorting-utils.ts',
];

const SRC = resolve(process.cwd(), 'src');
const LEGACY_UI_FOLDER = join(SRC, 'components', 'legacy-ui');
const LEGACY_UI_IMPORT = /(?:from|mock\(|import\()\s*'(?:\.\.?\/)+(?:[^']*\/)?legacy-ui(?:\/[^']*)?'/;

const listSources = (dir: string): Array<string> => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) {
    return path === LEGACY_UI_FOLDER ? [] : listSources(path);
  }
  return /\.tsx?$/.test(entry.name) ? [path] : [];
});

const consumers = (): Array<string> => listSources(SRC)
  .filter((path) => LEGACY_UI_IMPORT.test(readFileSync(path, 'utf8')))
  .map((path) => relative(SRC, path).split(sep).join('/'))
  .sort();

describe('legacy-ui ratchet', () => {
  it('should keep every file but the allowlisted ones off the vendored library, the list shrinking only', () => {
    expect(consumers()).toEqual([...PENDING].sort());
  });
});
