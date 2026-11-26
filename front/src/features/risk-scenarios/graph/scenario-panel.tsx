import { Button, Chip } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import type { FunctionComponent } from 'react';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import type { GraphRiskScenario } from './scenario-graph-utils';
import { useTenant } from '../../../providers/tenant-provider';
import { CloseButton, Panel, PropertyRow, SECTION_RULE } from '../../asset-dependencies/components/primary-asset-graph-panels';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { annualLossText } from './scenario-graph-labels';

interface ScenarioPanelProps {
  scenario: GraphRiskScenario,
  /** Names the primary assets and requirements the scenario is linked to in the drawing. */
  linked: { assets: ReadonlyArray<{ id: string, name: string }>, requirements: ReadonlyArray<{ id: string, name: string }> },
  organizationId: string,
  onSelectNode?: (nodeId: string) => void,
  preview?: SelectionPreviewProps,
  onClose: () => void,
}

/** A scenario as a side panel over a graph: absolutely placed, so its parent is the positioned graph area. */
export const ScenarioPanel: FunctionComponent<ScenarioPanelProps> = ({ scenario, linked, organizationId, onSelectNode, preview, onClose }) => {
  const { tenantId } = useTenant();
  return (
    <Panel label={t`Selected risk scenario`} preview={preview}>
      <div className="flex items-start gap-2 p-3.5">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="txt-sub-content text-default-secondary"><Trans>Risk scenario</Trans></span>
          <span className="break-words txt-subtitle text-default-primary">{scenario.name}</span>
        </span>
        <CloseButton onClose={onClose} />
      </div>
      <dl className="m-0 flex flex-col px-3.5 pb-3">
        <PropertyRow label={t`Attack outcome`}>{scenario.attackOutcome.name}</PropertyRow>
        <PropertyRow label={t`Reaches`}>
          <span className="inline-flex flex-wrap justify-end gap-1">
            {scenario.reachedCriteria.length === 0
              ? t`No criterion`
              : scenario.reachedCriteria.map((criterion) => <Chip key={criterion} label={securityCriterionLabel(criterion)} />)}
          </span>
        </PropertyRow>
        <PropertyRow label={t`Annual loss`}>{annualLossText(scenario)}</PropertyRow>
      </dl>
      {linked.assets.length > 0 && (
        <LinkedList title={t`Targets`} items={linked.assets} onSelect={onSelectNode} />
      )}
      {linked.requirements.length > 0 && (
        <LinkedList title={t`Breaks`} items={linked.requirements} onSelect={onSelectNode} />
      )}
      <div className="flex flex-col gap-2 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
        <Button asChild priority="primary" className="w-full">
          <Link
            to="/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId"
            params={{ tenantId, organizationId, riskScenarioId: scenario.id }}
          >
            <Trans>Open the risk scenario</Trans>
            <ChevronRight className="size-3.5" aria-hidden />
          </Link>
        </Button>
      </div>
    </Panel>
  );
};

const LinkedList: FunctionComponent<{ title: string, items: ReadonlyArray<{ id: string, name: string }>, onSelect?: (nodeId: string) => void }> = ({ title, items, onSelect }) => (
  <div className="flex flex-col gap-1.5 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
    <span className="txt-category text-default-primary">{title}</span>
    <ul aria-label={title} className="m-0 flex list-none flex-col gap-1 p-0">
      {items.map((item) => (
        <li key={item.id}>
          {onSelect === undefined
            ? <span className="txt-sub-content text-default-primary">{item.name}</span>
            : (
              <button
                type="button"
                className="w-full rounded-[var(--fds-radius-sm)] border-0 bg-transparent px-2 py-1 text-left txt-sub-content text-default-primary hover:bg-hover"
                onClick={() => onSelect(item.id)}
              >
                {item.name}
              </button>
            )}
        </li>
      ))}
    </ul>
  </div>
);
