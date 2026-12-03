import { Button, Chip, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { Pencil } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import { useState } from 'react';
import type { BreakingScenario, GraphRequirement } from '../requirements-graph-utils';
import type { RequirementEntity } from '../requirement-entity-type';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTenant } from '../../../providers/tenant-provider';
import { GraphEntityPanelHeader } from '../../../components/shared/graph-entity-panel-header';
import { Panel, SECTION_RULE } from '../../asset-dependencies/components/primary-asset-graph-panels';
import { businessResourceName } from '../../business-value-categories';
import { protectedCriteria } from '../requirements-utils';
import { REQUIREMENT_TYPE } from '../requirement-entity-type';
import { RequirementDrawer } from './requirement-drawer';

const BROKEN_INK_PROPERTY = '--fds-color-feedback-error-primary';

const Section: FunctionComponent<{ title: string, children: ReactNode }> = ({ title, children }) => (
  <div className="flex flex-col gap-1.5 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
    <Text as="span" variant="title-xs" className="text-default-primary">{title}</Text>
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

  const entity: RequirementEntity = {
    id: requirement.id,
    name: requirement.name,
    interestedParties: requirement.interestedParties,
    criteria: protectedCriteria(requirement),
    broken: breakingScenarios.length > 0,
    targetCount: requirement.primaryAssets.length + requirement.businessValueCategories.length,
  };

  return (
    <Panel label={t`Selected requirement`} preview={preview}>
      <GraphEntityPanelHeader node={{ id: requirement.id, type: REQUIREMENT_TYPE, data: entity }} place={{ surface: 'requirement-panel', organizationId }} onClose={onClose} />
      {breakingScenarios.length > 0 && (
        <div
          className="mx-3.5 mb-3 flex flex-col gap-1.5 rounded-[var(--fds-radius-sm)] px-3 py-2.5"
          style={{ border: `1px solid var(${BROKEN_INK_PROPERTY})` }}
        >
          <Text as="span" variant="title-xs" style={{ color: `var(${BROKEN_INK_PROPERTY})` }}><Trans>Broken by</Trans></Text>
          <ul aria-label={t`Scenarios breaking this requirement`} className="m-0 flex list-none flex-col gap-1 p-0">
            {breakingScenarios.map((scenario) => (
              <li key={scenario.id}>
                <Link
                  to="/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId"
                  params={{ tenantId, organizationId, riskScenarioId: scenario.id }}
                  className="text-primary hover:underline"
                >
                  <Text as="span" variant="content-compact">{scenario.name}</Text>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {requirement.description !== null && (
        <Text variant="content-compact" className="m-0 whitespace-pre-line px-3.5 pb-3 text-default-secondary">{requirement.description}</Text>
      )}
      <Section title={t`Targets`}>
        <ul aria-label={t`Targets`} className="m-0 flex list-none flex-col gap-1.5 p-0">
          {requirement.primaryAssets.map((asset) => (
            <li key={asset.id}>
              {onSelectPrimaryAsset === undefined
                ? (
                  <span className="flex flex-col px-2 py-1.5">
                    <Text as="span" variant="content-compact" className="font-medium text-default-primary">{asset.name}</Text>
                    <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Primary asset</Trans></Text>
                  </span>
                )
                : (
                  <button
                    type="button"
                    className="flex w-full flex-col items-start rounded-[var(--fds-radius-sm)] border-0 bg-transparent px-2 py-1.5 text-left hover:bg-hover"
                    onClick={() => onSelectPrimaryAsset(asset.id)}
                  >
                    <Text as="span" variant="content-compact" className="font-medium text-default-primary">{asset.name}</Text>
                    <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Primary asset</Trans></Text>
                  </button>
                )}
            </li>
          ))}
          {requirement.businessValueCategories.map((category) => (
            <li key={category.id} className="flex flex-col px-2 py-1.5">
              <Text as="span" variant="content-compact" className="font-medium text-default-primary">{businessResourceName(category)}</Text>
              <Text as="span" variant="content-compact" className="text-default-secondary">
                <Trans>Business resource</Trans>
                {' · '}
                {carriersOf(category.id)}
              </Text>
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
