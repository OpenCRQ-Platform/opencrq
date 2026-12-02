import { plural, t } from '@lingui/core/macro';
import { Layers } from 'lucide-react';
import type { BusinessResourceRow } from './business-resource-labels';
import { registerGraphEntityType } from '../../components/shared/graph-entity-types';
import { LAYERS_GLYPH } from '../../components/shared/graph-technical-nodes';
import { businessResourceName } from './business-resource-labels';

export const BUSINESS_RESOURCE_TYPE = 'business-resource';

const RESOURCE_INK = { property: '--fds-color-filigran-brand-primary', fallback: '#0079a8' };

export const registerBusinessResourceGraphType = (): void => {
  registerGraphEntityType<BusinessResourceRow>({
    key: BUSINESS_RESOURCE_TYPE,
    label: () => t`Business resource`,
    countLabel: (count) => plural(count, { one: '# business resource', other: '# business resources' }),
    look: { shape: 'disc', icon: Layers, glyph: LAYERS_GLYPH, color: RESOURCE_INK },
    text: (resource) => ({ name: businessResourceName(resource) }),
    facts: () => [],
  });
};
