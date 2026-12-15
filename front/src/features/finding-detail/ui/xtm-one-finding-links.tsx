import { Button, Icon, Menu, MenuContent, MenuGroup, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useTRPC } from '../../../lib';
import { toHttpUrl } from '../../xtm-one/utils/to-http-url';

interface XtmOneFindingLinksProps {
  evidenceId: string,
}

/**
 * The pivot of a finding XTM One pushed, beside its state actions: one "Open in XTM One" control, a link
 * to its XTM One page, or a menu holding that page and the XTM One cases it joined. One control keeps
 * the title line wide enough for the finding's name. Nothing for a finding no XTM One source reports.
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

  if (cases.length === 0) {
    return (
      <Button size="sm" priority="tertiary" asChild>
        <a href={findingUrl} target="_blank" rel="noopener noreferrer">
          {t`Open in XTM One`}
          <Icon name="external-link" size={16} aria-hidden />
        </a>
      </Button>
    );
  }

  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          size="sm"
          priority="tertiary"
          endIcon={<Icon name="chevron-down" size={16} aria-hidden />}
        >
          {t`Open in XTM One`}
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem asChild startIcon={<Icon name="bug" size={16} />}>
          <a href={findingUrl} target="_blank" rel="noopener noreferrer">{t`Finding`}</a>
        </MenuItem>
        <MenuSeparator />
        <MenuGroup>
          <MenuLabel>{plural(cases.length, { one: '# case', other: '# cases' })}</MenuLabel>
          {cases.map((found) => (
            <MenuItem key={found.id} asChild startIcon={<Icon name="briefcase" size={16} />}>
              <a href={found.url} target="_blank" rel="noopener noreferrer">{found.title}</a>
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuContent>
    </Menu>
  );
};
