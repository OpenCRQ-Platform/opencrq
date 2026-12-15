import { t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import type { CounterpartKind, XtmOneSourced } from '../../xtm/xtm-counterparts';
import { useTRPC } from '../../../lib';
import { XtmPivotEmblems } from '../../xtm/xtm-counterparts';
import { toHttpUrl } from '../../xtm-one/utils/to-http-url';

interface FindingCounterpartsProps {
  evidenceId: string,
  /** How the finding is looked up in OpenCTI and OpenAEV: a CVE finding by its CVE, an observed one by its technique. */
  kind: CounterpartKind,
  objectKey: string | null | undefined,
}

/**
 * The counterparts of a finding, first in its action row: the single XTM One emblem every hero of
 * OpenCRQ draws (`XtmPivotEmblems`), never a text button. Its surface holds the XTM One finding the
 * finding came from, found from its source with the cases it joined, then OpenCTI and OpenAEV looked
 * up by the finding's key, as the CVE page does.
 */
export const FindingCounterparts: FunctionComponent<FindingCounterpartsProps> = ({ evidenceId, kind, objectKey }) => {
  const trpc = useTRPC();
  const { data: links } = useQuery(trpc.xtm.findingLinks.queryOptions({ evidenceId }, { retry: false, meta: { skipErrorToast: true } }));
  const findingUrl = toHttpUrl(links?.findingUrl);
  const xtmOne: XtmOneSourced | undefined = findingUrl ? {
    counterpart: {
      key: evidenceId,
      product: 'xtmone',
      objectId: evidenceId,
      objectType: t`Finding`,
      objectName: null,
      objectUrl: findingUrl,
      facts: [],
    },
    links: (links?.cases ?? []).map((found) => ({ id: found.id, label: found.title, url: toHttpUrl(found.url) ?? '' })),
  } : undefined;
  return <XtmPivotEmblems kind={kind} objectKey={objectKey} xtmOne={xtmOne} />;
};
