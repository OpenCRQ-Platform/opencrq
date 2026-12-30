/*
Copyright (c) 2026 Filigran SAS

This file is part of the OpenCRQ Enterprise Edition ("EE") and is
licensed under the OpenCRQ Enterprise Edition License (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    https://github.com/OpenCRQ-Platform/opencrq/blob/main/LICENSE

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
*/

import { Alert } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { ComponentProps, FunctionComponent } from 'react';
import type { EntitlementRefusal, LicenseMessage } from '../filigran-license-utils';
import type { XtmOneOutageEdition } from '../xtm-one-outage-consequence';
import { xtmOneOutageConsequence } from '../xtm-one-outage-consequence';

// A Record keyed on the backend's refusal codes: a new code fails type-check until it has a text.
const REFUSALS: Record<EntitlementRefusal, () => { title: string, description: string }> = {
  license_withheld_default_token: () => ({
    title: t`XTM One does not pass on the Filigran license`,
    description: t`The password linking OpenCRQ to XTM One is still the one shipped with the installation. For security, XTM One keeps the license until it is changed. Ask whoever manages the installation to replace it.`,
  }),
  xtm_one_outdated: () => ({
    title: t`XTM One does not pass on the Filigran license`,
    description: t`This version of XTM One reports Enterprise Edition without the signed Filigran license that proves it. Upgrade XTM One to a release that returns it.`,
  }),
  license_withheld: () => ({
    title: t`XTM One does not pass on the Filigran license`,
    description: t`XTM One reports Enterprise Edition without returning the Filigran license that proves it. The backend log gives the reason.`,
  }),
  license_missing: () => ({
    title: t`XTM One does not pass on the Filigran license`,
    description: t`XTM One reports Enterprise Edition without returning the Filigran license that proves it. The backend log gives the reason.`,
  }),
  license_untrusted: () => ({
    title: t`The Filigran license from XTM One cannot be verified`,
    description: t`This instance cannot verify it as signed by Filigran. The backend log gives the reason.`,
  }),
  license_invalid: () => ({
    title: t`The Filigran license from XTM One does not entitle this instance`,
    description: t`It may have expired, not sub-license this instance, or cover another product. The backend log gives the reason.`,
  }),
};

/** For a platform with no XTM One configured, which only an administrator can connect. */
export const connectXtmOneText = (canManagePlatform: boolean): string => (canManagePlatform
  ? t`OpenCRQ takes its Filigran license from XTM One. Connect this instance to XTM One to switch it to Enterprise Edition.`
  : t`OpenCRQ takes its Filigran license from XTM One. Ask an administrator to connect this instance to XTM One to switch it to Enterprise Edition.`);

interface LicenseMessageViewProps {
  message: LicenseMessage,
  outageEdition: XtmOneOutageEdition,
  canManagePlatform: boolean,
  /** The host's to say: 1 on a layer-2 surface, a dialog; the alert's own default anywhere else. */
  elevation?: ComponentProps<typeof Alert>['elevation'],
}

export const LicenseMessageView: FunctionComponent<LicenseMessageViewProps> = ({ message, outageEdition, canManagePlatform, elevation }) => {
  switch (message.kind) {
    case 'xtm-one-outage':
      return outageEdition.kind === 'community'
        ? <Alert elevation={elevation} severity="info" title={t`Ask Ariane and license activation are unavailable.`} />
        : <Alert elevation={elevation} severity={outageEdition.kind === 'xtm-one' ? 'warning' : 'info'} title={xtmOneOutageConsequence(outageEdition)} />;
    case 'refusal': {
      const { title, description } = REFUSALS[message.refusal]();
      return <Alert elevation={elevation} severity="warning" title={title} description={description} />;
    }
    case 'install-in-xtm-one':
      return (
        <Alert
          elevation={elevation}
          severity="info"
          title={canManagePlatform
            ? t`Install the Filigran license in XTM One to switch this instance to Enterprise Edition.`
            : t`Ask an administrator to install the Filigran license in XTM One to switch this instance to Enterprise Edition.`}
        />
      );
  }
};
