import { createFileRoute, redirect } from '@tanstack/react-router';
import { readByAddress, trpcClient } from '../../../../../../lib';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$evidenceId/')({
  // A CVE or misconfiguration finding is tabbed. A technique-expectation finding renders whole at the
  // bare URL, so sending it to a tab would name a page it does not have.
  loader: async ({ params }) => {
    const finding = await readByAddress(trpcClient.supportingAssets.getEvidenceDetail.query({ evidenceId: params.evidenceId }));
    if (finding?.cveId != null || (finding?.misconfigurationCheck != null && finding.misconfigurationKind != null)) {
      throw redirect({ from: '/$tenantId/{-$organizationId}/findings/$evidenceId', to: 'overview' });
    }
  },
});
