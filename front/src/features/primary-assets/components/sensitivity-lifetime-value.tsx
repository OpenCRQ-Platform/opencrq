import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';

export const SensitivityLifetimeValue: FunctionComponent<{ years: number | null }> = ({ years }) => (
  years === null
    ? <span className="text-default-secondary">{t`Not set`}</span>
    : <span>{plural(years, { one: '# year', other: '# years' })}</span>
);
