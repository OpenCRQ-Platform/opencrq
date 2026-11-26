import { createFileRoute, Outlet, redirect, linkOptions } from '@tanstack/react-router';
import { Button, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PrimaryAssetUpdateSheet } from '../../../../../features';
import { riskScopeHref } from '../../../../../features/organizations/scope-path-utils';
import { trpcClient } from '../../../../../lib';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId')({
  loader: async ({ params, location }) => {
    const primaryAsset = await trpcClient.primaryAssets.getPrimaryAsset.query({ id: params.primaryAssetId });
    if (!primaryAsset) {
      throw redirect({
        to: '/$tenantId/{-$organizationId}/primary-assets',
        params: { tenantId: params.tenantId, organizationId: params.organizationId },
      });
    }
    // A tenant address is left to the parent route, which sends it to the tenant home.
    if (params.organizationId !== undefined && primaryAsset.organizationId !== params.organizationId) {
      throw redirect({ href: riskScopeHref(location, params.tenantId, params.organizationId, primaryAsset.organizationId) });
    }
    return { primaryAsset, crumb: primaryAsset.name };
  },
  component: Outlet,
});
