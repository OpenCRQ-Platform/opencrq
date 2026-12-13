import { plural } from '@lingui/core/macro';
import type { ObservationSource } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { KpiTile } from '../../../components/shared';
import { SourceStack } from '../../integrations/components/source-stack';
import { observationStackSources } from '../observations-utils';

/** The header's last tile: one source per observation, the count matching the Observations tab's rows, and the way to it. */
export const ObservationsTile: FunctionComponent<{ observationSources: ReadonlyArray<ObservationSource> }> = ({ observationSources }) => (
  <Link
    from="/$tenantId/{-$organizationId}/findings/$evidenceId"
    to="observations"
    className="flex rounded-[var(--radius-sm)] hover:bg-elevation-highlight"
  >
    <KpiTile
      isLast
      mark={<SourceStack sources={observationStackSources(observationSources)} />}
      caption={plural(observationSources.length, { one: '# observation', other: '# observations' })}
    />
  </Link>
);
