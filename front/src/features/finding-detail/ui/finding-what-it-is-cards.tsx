import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import type { CheckRef } from '../check-ref';
import type { EvidenceObservations, Observation } from './observation-cells';
import { formatFractionAsPercent } from '../../../utils';
import { isCheckNameRef } from '../check-ref';
import { isPostedWeakness } from '../misconfiguration-vocabulary';
import { distinctById } from '../three-blocks-utils';
import { standardText } from '../observations-utils';
import { uniqueCheckLink } from './unique-check-link';
import { dossierLinkClassName } from './configuration-check-cards';
import { DossierCard } from './dossier-card';
import { DossierField } from './dossier-field';
import { MonoChip } from './mono-chip';
import { testedFunctionLabel } from './observation-labels';

const WhatItIsGrid: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <div className="grid grid-cols-2 gap-x-6 gap-y-4">{children}</div>
);

const configurationLabel = (checkRef: CheckRef): string => {
  if (isCheckNameRef(checkRef)) {
    return t`Check`;
  }
  return isPostedWeakness(checkRef.check) ? t`Reported weakness` : t`Misconfiguration`;
};

interface ConfigurationWhatItIsProps {
  tenantId: string,
  checkRef: CheckRef,
  /** A compliance check's definition name, a misconfiguration's wording or kind. */
  name: string,
  /** The first description a source sent, which the other sources' own stay with their lines. */
  description: string | null,
  observations: ReadonlyArray<Observation> | undefined,
}

export const ConfigurationWhatItIs: FunctionComponent<ConfigurationWhatItIsProps> = ({ tenantId, checkRef, name, description, observations }) => {
  const held = observations ?? [];
  const weaknesses = [...new Set(held.flatMap((observation) => observation.cweIds))];
  const techniques = [...new Set(held.flatMap((observation) => observation.techniques.filter(({ role }) => role === 'exploitation').map(({ techniqueExternalId }) => techniqueExternalId)))];
  const controls = distinctById(held.flatMap((observation) => observation.checks.map((check) => ({
    id: check.controlId,
    externalId: check.controlExternalId,
    name: check.controlName,
    reach: check.reach,
  }))));
  const standards = [...new Set(held.flatMap((observation) => observation.standards.map(standardText)))];
  return (
    <DossierCard label={t`What it is`}>
      <WhatItIsGrid>
        <DossierField label={configurationLabel(checkRef)} className="col-span-2">
          {uniqueCheckLink(checkRef, { className: dossierLinkClassName }, name)}
        </DossierField>
        {description !== null && (
          <DossierField label={t`Description`} className="col-span-2">
            <Text as="span" variant="content-base" className="whitespace-pre-line">{description}</Text>
          </DossierField>
        )}
        {weaknesses.length > 0 && (
          <DossierField label={t`Weakness classes (CWE)`}>
            {weaknesses.map((cwe) => <MonoChip key={cwe}>{cwe}</MonoChip>)}
          </DossierField>
        )}
        {techniques.length > 0 && (
          <DossierField label={t`Exploited through`}>
            {techniques.map((technique) => <MonoChip key={technique}>{technique}</MonoChip>)}
          </DossierField>
        )}
        {controls.length > 0 && (
          <DossierField label={t`Controls it checks`} className="col-span-2">
            {controls.map((control) => {
              const reach = control.reach === null ? null : formatFractionAsPercent(control.reach, 0);
              return (
                <span key={control.id} className="inline-flex items-baseline gap-1.5">
                  <Link
                    to="/$tenantId/{-$organizationId}/controls/$controlId"
                    params={{ tenantId, controlId: control.id }}
                    className={dossierLinkClassName}
                  >
                    {`${control.externalId} ${control.name}`.trim()}
                  </Link>
                  {reach !== null && (
                    <Text as="span" variant="content-caption" className="text-default-secondary">{t`reach ${reach}`}</Text>
                  )}
                </span>
              );
            })}
          </DossierField>
        )}
        {standards.length > 0 && (
          <DossierField label={t`Standards`} className="col-span-2">
            <span>{standards.join(', ')}</span>
          </DossierField>
        )}
      </WhatItIsGrid>
    </DossierCard>
  );
};

export const AttackWhatItIs: FunctionComponent<{ tenantId: string, cell: EvidenceObservations['attackCell'] | undefined }> = ({ tenantId, cell }) => (
  <DossierCard label={t`What it is`}>
    {cell !== undefined && cell !== null && (
      <WhatItIsGrid>
        {cell.controlId !== null && (
          <DossierField label={t`Control`}>
            <Link
              to="/$tenantId/{-$organizationId}/controls/$controlId"
              params={{ tenantId, controlId: cell.controlId }}
              className={dossierLinkClassName}
            >
              {`${cell.controlExternalId ?? ''} ${cell.controlName ?? ''}`.trim()}
            </Link>
          </DossierField>
        )}
        {cell.function !== null && <DossierField label={t`Function`}><span>{testedFunctionLabel(cell.function)}</span></DossierField>}
        {cell.techniqueExternalId !== null && (
          <DossierField label={t`Technique`}>
            <MonoChip>{cell.techniqueExternalId}</MonoChip>
            {cell.techniqueName !== null && <span>{cell.techniqueName}</span>}
          </DossierField>
        )}
        {cell.procedureName !== null && <DossierField label={t`Procedure`}><span>{cell.procedureName}</span></DossierField>}
      </WhatItIsGrid>
    )}
  </DossierCard>
);
