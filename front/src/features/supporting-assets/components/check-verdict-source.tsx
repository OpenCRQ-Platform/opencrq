import { Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent, ReactNode } from 'react';
import { TooltipHint } from '../../../components/shared';
import { EMPTY_VALUE } from '../../../utils';

/** A link out of the app, opened in a new tab without opening the row it sits in. */
export const ExternalLink: FunctionComponent<{ href: string, children: ReactNode, label?: string }> = ({ href, children, label }) => (
  <a
    href={href}
    target="_blank"
    rel="noopener noreferrer"
    aria-label={label}
    onClick={(event) => event.stopPropagation()}
    className="inline-flex min-w-0 items-center gap-1 hover:underline"
  >
    {children}
    <Icon name="external-link" size={16} className="shrink-0" />
  </a>
);

/**
 * How many misconfigurations a run or a control counts on an asset, each named in the hint. `null`
 * when the run that gave the verdict was read before its misconfigurations were kept.
 */
export const MisconfigurationCount: FunctionComponent<{ labels: ReadonlyArray<string> | null }> = ({ labels }) => {
  if (labels === null) {
    return (
      <TooltipHint hint={t`Not recorded for this run`}>
        <span className="text-default-secondary">{EMPTY_VALUE}</span>
      </TooltipHint>
    );
  }
  if (labels.length === 0) {
    return <span className="tabular-nums">0</span>;
  }
  return (
    <TooltipHint hint={<ul>{labels.map((label, index) => <li key={`${label}:${index}`}>{label}</li>)}</ul>}>
      <span className="tabular-nums underline decoration-dotted underline-offset-2">
        {labels.length}
        <span className="sr-only">{`: ${labels.join(', ')}`}</span>
      </span>
    </TooltipHint>
  );
};
