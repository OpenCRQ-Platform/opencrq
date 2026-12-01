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
  'components/shared/capabilities-checklist.tsx',
  'components/shared/collapsible-field.tsx',
  'components/shared/date-form-input.tsx',
  'components/shared/display-drawer.tsx',
  'components/shared/drawer-content.tsx',
  'components/shared/drawer-form-header.tsx',
  'components/shared/form-drawer.tsx',
  'components/shared/health-check.tsx',
  'components/shared/metric-info.tsx',
  'components/shared/missing-data-accordion.tsx',
  'components/shared/ttp-matrix-view.tsx',
  'components/ui/data-page-layout.test.tsx',
  'components/ui/data-page-layout.tsx',
  'components/ui/data-table-i18n.ts',
  'components/ui/data-table-types.ts',
  'components/ui/loader.tsx',
  'features/asset-dependencies/components/dependency-graph-card.tsx',
  'features/asset-dependencies/components/manage-dependencies-drawer.test.tsx',
  'features/asset-dependencies/components/manage-dependencies-drawer.tsx',
  'features/asset-dependencies/components/support-to-primary-link-edit-sheet.tsx',
  'features/asset-dependencies/components/support-to-primary-links-card.tsx',
  'features/asset-dependencies/components/support-to-support-links-card.tsx',
  'features/attack-outcomes/components/attack-outcome-control-list.tsx',
  'features/attack-outcomes/components/attack-outcome-exposure.tsx',
  'features/attack-outcomes/components/attack-outcome-threat-in-the-wild.tsx',
  'features/budget-reviews/components/budget-review-brief-card.tsx',
  'features/budget-reviews/components/budget-review-line-drawer.tsx',
  'features/budget-reviews/components/budget-review-tolerance-section.tsx',
  'features/budget-reviews/components/budget-reviews-kpi-band.tsx',
  'features/compliance-assessments/components/compliance-answer-drawer.test.tsx',
  'features/compliance-assessments/components/compliance-answer-drawer.tsx',
  'features/controls/capability/components/capability-assessment-edit-drawer.tsx',
  'features/controls/capability/components/effectiveness-lifeline.tsx',
  'features/controls/capability/components/measured-lifeline.tsx',
  'features/dashboard/components/slick-primitives.tsx',
  'features/dashboard/remediation-pace-dashboard.tsx',
  'features/dashboard/risk-treatment-dashboard.tsx',
  'features/dashboard/widgets/aggregate-risk-group.tsx',
  'features/dashboard/widgets/asset-mix-card.tsx',
  'features/dashboard/widgets/attack-surface-group.tsx',
  'features/dashboard/widgets/defenses-group.tsx',
  'features/dashboard/widgets/exposure-flow-widget.tsx',
  'features/dashboard/widgets/loss-exceedance-card.tsx',
  'features/dashboard/widgets/remediation-pace-widget.tsx',
  'features/dashboard/widgets/risk-treatment-scenario-card.tsx',
  'features/dashboard/widgets/riskiest-risk-scopes.tsx',
  'features/dashboard/widgets/scenarios-table-widget.tsx',
  'features/dashboard/widgets/slick-estate-widget.tsx',
  'features/dashboard/widgets/slick-moves-widget.tsx',
  'features/dashboard/widgets/slick-timeline-widget.tsx',
  'features/dashboard/widgets/slick-triage-widget.tsx',
  'features/dashboard/widgets/threats-group.tsx',
  'features/dashboard/widgets/tolerance-gap-group.tsx',
  'features/dashboard/widgets/treatment-recommendations-group.tsx',
  'features/dashboard/widgets/where-risk-sits-group.tsx',
  'features/drata/components/drata-requirement-drawer.tsx',
  'features/financial-profiles/financial-profile-questionnaire-fields.tsx',
  'features/finding-score/ui/score-history-lifeline.tsx',
  'features/findings-home/ui/findings-kpi-panel.tsx',
  'features/groups/components/group-update.tsx',
  'features/integrations/components/opencti-configure-form.tsx',
  'features/loss-drivers/components/loss-drivers-data-table.tsx',
  'features/notifications/components/notification-bell.tsx',
  'features/onboarding/components/self-assessment-drawer.tsx',
  'features/organizations/components/risk-scope-wizard.tsx',
  'features/organizations/components/scope-drawer.tsx',
  'features/platform-groups/components/platform-group-update.tsx',
  'features/platform-roles/components/platform-role-update.tsx',
  'features/risk-scenarios/components/changes/run-changes-page.tsx',
  'features/risk-scenarios/components/crq-technique-breakdown.tsx',
  'features/risk-scenarios/components/loss-estimates-drawer.test.tsx',
  'features/risk-scenarios/components/loss-estimates-drawer.tsx',
  'features/risk-scenarios/components/overview/ale-decomposition-card.tsx',
  'features/risk-scenarios/components/overview/findings-summary-card.tsx',
  'features/risk-scenarios/components/overview/most-active-threats-card.tsx',
  'features/risk-scenarios/components/overview/scenario-loss-exceedance-card.tsx',
  'features/risk-scenarios/components/overview/technique-coverage-card.tsx',
  'features/risk-scenarios/components/overview/top-controls-card.tsx',
  'features/risk-scenarios/components/risk-scenario-controls.tsx',
  'features/risk-scenarios/components/risk-scenario-findings.tsx',
  'features/risk-scenarios/components/scenario-loss-estimates-page.tsx',
  'features/risk-scenarios/use-crq-simulation-orchestrator.ts',
  'features/roles/components/role-update.tsx',
  'features/service-accounts/components/service-account-tokens.tsx',
  'features/supporting-assets/components/applicable-findings-lifeline-card.tsx',
  'features/supporting-assets/components/asset-posture-lifeline-card.tsx',
  'features/supporting-assets/components/attach-cve-drawer.tsx',
  'features/threat-event-frequency/components/all-scopes-frequency.tsx',
  'features/threat-event-frequency/components/profile-simulator.tsx',
  'features/threat-event-frequency/components/threat-event-frequency-page.tsx',
  'features/threats/components/targeted-countries-map.tsx',
  'features/threats/components/threat-actions-menu.tsx',
  'features/threats/components/threat-analyses-data-table.tsx',
  'features/threats/components/threat-catalog-kpi-band.tsx',
  'features/threats/components/threat-upload-button.tsx',
  'features/treatment-plans/components/treatment-plan-drawer.tsx',
  'features/treatment-plans/components/treatment-plans-kpi-band.tsx',
  'features/unique-cve-finding/ui/cve-scenarios-card.tsx',
  'features/users/components/effective-permissions-view.tsx',
  'features/users/components/platform-user-details.tsx',
  'features/users/components/user-manage-drawer.tsx',
  'features/xtm-one/components/ask-ariane.tsx',
  'features/xtm-one/components/xtm-one-registration-toast.test.tsx',
  'features/xtm-one/components/xtm-one-registration-toast.tsx',
  'features/xtm/xtm-counterparts.tsx',
  'hooks/utils/use-batch-platform-mutation.ts',
  'providers/event-stream-provider.tsx',
  'providers/trpc-provider.tsx',
  'routes/__root.tsx',
  'routes/_auth/$tenantId/route.tsx',
  'routes/_auth/$tenantId/{-$organizationId}/profile.tsx',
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
