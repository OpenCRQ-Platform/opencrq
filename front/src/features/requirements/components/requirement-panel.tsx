import { Button, Chip, IconButton } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { ChevronRight, ExternalLink, Pencil } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import { useState } from 'react';
import type { BreakingScenario, GraphRequirement } from '../requirements-graph-utils';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTenant } from '../../../providers/tenant-provider';
import { CloseButton, Panel, PropertyRow, SECTION_RULE } from '../../asset-dependencies/components/primary-asset-graph-panels';
import { businessResourceName } from '../../business-value-categories';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { protectedCriteria } from '../requirements-utils';
import { RequirementDrawer } from './requirement-drawer';
import { BROKEN_INK_PROPERTY } from './requirements-graph';

const Section: FunctionComponent<{ title: string, children: ReactNode }> = ({ title, children }) => (
  <div className="flex flex-col gap-1.5 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
    <span className="txt-category text-default-primary">{title}</span>
    {children}
  </div>
);

export interface RequirementPanelProps {
  /** A row of `requirements.getRequirements`. */
  requirement: GraphRequirement,
  /** Empty when no scenario of the risk scope breaks it. */
  breakingScenarios: ReadonlyArray<BreakingScenario>,
  /** The primary assets of the risk scope, which say what each business resource target stands for. */
  primaryAssets: ReadonlyArray<{ id: string, name: string, businessValueCategories: ReadonlyArray<{ id: string }> }>,
  organizationId: string,
  /** Left out, the primary asset targets are plain text. */
  onSelectPrimaryAsset?: (primaryAssetId: string) => void,
  /** Over several selected nodes, which one this panel shows. */
  preview?: SelectionPreviewProps,
  onClose: () => void,
}

/** A requirement as a side panel over a graph: absolutely placed, so its parent is the positioned graph area. */
export const RequirementPanel: FunctionComponent<RequirementPanelProps> = ({
  requirement,
  breakingScenarios,
  primaryAssets,
  organizationId,
  onSelectPrimaryAsset,
  preview,
  onClose,
}) => {
  const { tenantId } = useTenant();
  const [isEditing, setIsEditing] = useState(false);
  const carriersOf = (categoryId: string): string => {
    const names = primaryAssets
      .filter((asset) => asset.businessValueCategories.some((category) => category.id === categoryId))
      .map((asset) => asset.name);
    return names.length === 0 ? t`Carried by no primary asset` : names.join(', ');
  };

  return (
    <Panel label={t`Selected requirement`} preview={preview}>
      <div className="flex items-start gap-2 p-3.5">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="txt-sub-content text-default-secondary"><Trans>Requirement</Trans></span>
          <span className="break-words txt-subtitle text-default-primary">{requirement.name}</span>
        </span>
        <CloseButton onClose={onClose} />
      </div>
      {breakingScenarios.length > 0 && (
        <div
          className="mx-3.5 mb-3 flex flex-col gap-1.5 rounded-[var(--fds-radius-sm)] px-3 py-2.5"
          style={{ border: `1px solid var(${BROKEN_INK_PROPERTY})` }}
        >
          <span className="txt-category" style={{ color: `var(${BROKEN_INK_PROPERTY})` }}><Trans>Broken by</Trans></span>
          <ul aria-label={t`Scenarios breaking this requirement`} className="m-0 flex list-none flex-col gap-1 p-0">
            {breakingScenarios.map((scenario) => (
              <li key={scenario.id}>
                <Link
                  to="/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId"
                  params={{ tenantId, organizationId, riskScenarioId: scenario.id }}
                  className="txt-sub-content text-primary hover:underline"
                >
                  {scenario.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <dl className="m-0 flex flex-col px-3.5 pb-3">
        <PropertyRow label={t`Interested parties`}>
          <span className="inline-flex flex-wrap justify-end gap-1">
            {requirement.interestedParties.map((party) => <Chip key={party.id} label={party.name} />)}
          </span>
        </PropertyRow>
        <PropertyRow label={t`Protects`}>
          <span className="inline-flex flex-wrap justify-end gap-1">
            {protectedCriteria(requirement).map((criterion) => <Chip key={criterion} label={securityCriterionLabel(criterion)} />)}
          </span>
        </PropertyRow>
      </dl>
      {requirement.description !== null && (
        <p className="m-0 whitespace-pre-line px-3.5 pb-3 txt-sub-content text-default-secondary">{requirement.description}</p>
      )}
      <Section title={t`Targets`}>
        <ul aria-label={t`Targets`} className="m-0 flex list-none flex-col gap-1.5 p-0">
          {requirement.primaryAssets.map((asset) => (
            <li key={asset.id}>
              {onSelectPrimaryAsset === undefined
                ? (
                  <span className="flex flex-col px-2 py-1.5">
                    <span className="txt-sub-content font-medium text-default-primary">{asset.name}</span>
                    <span className="txt-sub-content text-default-secondary"><Trans>Primary asset</Trans></span>
                  </span>
                )
                : (
                  <button
                    type="button"
                    className="flex w-full flex-col items-start rounded-[var(--fds-radius-sm)] border-0 bg-transparent px-2 py-1.5 text-left hover:bg-hover"
                    onClick={() => onSelectPrimaryAsset(asset.id)}
                  >
                    <span className="txt-sub-content font-medium text-default-primary">{asset.name}</span>
                    <span className="txt-sub-content text-default-secondary"><Trans>Primary asset</Trans></span>
                  </button>
                )}
            </li>
          ))}
          {requirement.businessValueCategories.map((category) => (
            <li key={category.id} className="flex flex-col px-2 py-1.5">
              <span className="txt-sub-content font-medium text-default-primary">{businessResourceName(category)}</span>
              <span className="txt-sub-content text-default-secondary">
                <Trans>Business resource</Trans>
                {' · '}
                {carriersOf(category.id)}
              </span>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t`Loss drivers opened when broken`}>
        {requirement.lossDrivers.length === 0
          ? <EmptyValue />
          : (
            <span className="flex flex-wrap gap-1">
              {requirement.lossDrivers.map((driver) => <Chip key={driver.id} label={driver.name} />)}
            </span>
          )}
      </Section>
      <div className="flex flex-col gap-2 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
        <div className="flex items-center gap-2">
          <Button asChild priority="primary" className="min-w-0 flex-1">
            <Link
              to="/$tenantId/{-$organizationId}/requirements/$requirementId"
              params={{ tenantId, organizationId, requirementId: requirement.id }}
            >
              <Trans>Open the requirement</Trans>
              <ChevronRight className="size-3.5" aria-hidden />
            </Link>
          </Button>
          <IconButton asChild priority="secondary" aria-label={t`Open in a new tab`} icon={<ExternalLink className="size-4" aria-hidden />}>
            <Link
              to="/$tenantId/{-$organizationId}/requirements/$requirementId"
              params={{ tenantId, organizationId, requirementId: requirement.id }}
              target="_blank"
              rel="noopener noreferrer"
            />
          </IconButton>
        </div>
        <Button priority="secondary" className="w-full" onClick={() => setIsEditing(true)}>
          <Pencil className="size-3.5" aria-hidden />
          <Trans>Edit</Trans>
        </Button>
      </div>
      {isEditing && (
        <RequirementDrawer organizationId={organizationId} requirement={requirement} open onClose={() => setIsEditing(false)} />
      )}
    </Panel>
  );
};
