import { Button, Icon } from '@filigran/design-system';
import { plural } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { useTRPC } from '../../../lib';
import { toHttpUrl } from '../../xtm-one/utils/to-http-url';

interface XtmOneFindingLinksProps {
  evidenceId: string,
}

const openInNewTab = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');

/**
 * The pivots of a finding XTM One pushed, beside its state actions: its XTM One page, and the XTM One
 * case it joined (a menu when it joined several). Nothing for a finding no XTM One source reports.
 */
export const XtmOneFindingLinks: FunctionComponent<XtmOneFindingLinksProps> = ({ evidenceId }) => {
  const trpc = useTRPC();
  const { data: links } = useQuery(trpc.xtm.findingLinks.queryOptions({ evidenceId }, { retry: false, meta: { skipErrorToast: true } }));

  const findingUrl = toHttpUrl(links?.findingUrl);
  if (!links || !findingUrl) {
    return null;
  }
  const cases = links.cases.flatMap((found) => {
    const url = toHttpUrl(found.url);
    return url ? [{ ...found, url }] : [];
  });

  return (
    <>
      <Button
        size="sm"
        priority="tertiary"
        startIcon={<Icon name="external-link" size={16} />}
        onClick={() => openInNewTab(findingUrl)}
      >
        <Trans>Open in XTM One</Trans>
      </Button>
      {cases.length === 1 && (
        <Button
          size="sm"
          priority="tertiary"
          startIcon={<Icon name="briefcase" size={16} />}
          onClick={() => openInNewTab(cases[0].url)}
        >
          <Trans>Open case</Trans>
        </Button>
      )}
      {cases.length > 1 && (
        <IconActions
          label={<span className="text-default-secondary">{plural(cases.length, { one: '# case', other: '# cases' })}</span>}
          icon={<Icon name="briefcase" size={16} className="text-filigran-brand-primary" />}
        >
          {cases.map((found) => (
            <IconActionsItem key={found.id} onClick={() => openInNewTab(found.url)}>
              {found.title}
            </IconActionsItem>
          ))}
        </IconActions>
      )}
    </>
  );
};
