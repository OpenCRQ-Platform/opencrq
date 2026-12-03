import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import type { GraphRiskScenario } from './scenario-graph-utils';
import { Text } from '@filigran/design-system';
import { GraphEntityPanelHeader } from '../../../components/shared/graph-entity-panel-header';
import { Panel, SECTION_RULE } from '../../asset-dependencies/components/primary-asset-graph-panels';
import { RISK_SCENARIO_TYPE } from './scenario-entity-type';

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
export const ScenarioPanel: FunctionComponent<ScenarioPanelProps> = ({ scenario, linked, organizationId, onSelectNode, preview, onClose }) => (
  <Panel label={t`Selected risk scenario`} preview={preview}>
    <GraphEntityPanelHeader node={{ id: scenario.id, type: RISK_SCENARIO_TYPE, data: scenario }} place={{ surface: 'scenario-panel', organizationId }} onClose={onClose} />
    {linked.assets.length > 0 && (
      <LinkedList title={t`Targets`} items={linked.assets} onSelect={onSelectNode} />
    )}
    {linked.requirements.length > 0 && (
      <LinkedList title={t`Breaks`} items={linked.requirements} onSelect={onSelectNode} />
    )}
  </Panel>
);

const LinkedList: FunctionComponent<{ title: string, items: ReadonlyArray<{ id: string, name: string }>, onSelect?: (nodeId: string) => void }> = ({ title, items, onSelect }) => (
  <div className="flex flex-col gap-1.5 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
    <Text as="span" variant="title-xs" className="text-default-primary">{title}</Text>
    <ul aria-label={title} className="m-0 flex list-none flex-col gap-1 p-0">
      {items.map((item) => (
        <li key={item.id}>
          {onSelect === undefined
            ? <Text as="span" variant="content-compact" className="text-default-primary">{item.name}</Text>
            : (
              <Text
                as="button"
                variant="content-compact"
                type="button"
                className="w-full rounded-[var(--fds-radius-sm)] border-0 bg-transparent px-2 py-1 text-left text-default-primary hover:bg-hover"
                onClick={() => onSelect(item.id)}
              >
                {item.name}
              </Text>
            )}
        </li>
      ))}
    </ul>
  </div>
);
