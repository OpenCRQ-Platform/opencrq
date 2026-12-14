import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { getConnectorNameBySource } from '../../integrations/components/connectors-list';
import { SourceStack } from '../../integrations/components/source-stack';
import { productName } from '../../xtm/xtm-counterparts';
import { sourceSlugOf } from '../measurement-rules-utils';

/** A source type as a person reads it: the connector's name, XTM One, a person, or the type an outside source registered. */
export const ruleSourceName = (source: string): string => {
  if (source === 'xtm_one') {
    return productName('xtmone');
  }
  if (source === 'manual') {
    return t`Set by user`;
  }
  return getConnectorNameBySource(source) ?? source;
};

/** A source type as its connector icon, titled with its name. */
export const RuleSourceMark: FunctionComponent<{ source: string }> = ({ source }) => (
  <SourceStack sources={sourceSlugOf(source)} />
);
