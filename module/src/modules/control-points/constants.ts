import type { MisconfigurationCheck, MisconfigurationDefectKind } from '../supporting-assets/constants';
import { MEASURED_CONTROLS, TLS_PQC_INJECTOR_TYPE } from '../controls/capability/measured-coverage';
import { NUCLEI_INJECTOR_TYPE, SCAN_EVIDENCED_CAPABILITY_EXTERNAL_ID } from '../controls/capability/scan-reading';

/** How an OpenAEV scenario came to measure a control or a layer: a person attached it, or a measurement rule matched it. */
export const CONTROL_POINT_ATTACHMENT_ORIGINS = ['manual', 'rule'] as const;
export type ControlPointAttachmentOrigin = (typeof CONTROL_POINT_ATTACHMENT_ORIGINS)[number];

/**
 * What a measurement rule attaches to a control or a layer: the OpenAEV scenarios matching its
 * conditions, or one kind of misconfiguration a source reports, which then counts against it.
 */
export const MEASUREMENT_RULE_TYPES = ['openaev_scenario', 'misconfiguration'] as const;
export type MeasurementRuleType = (typeof MEASUREMENT_RULE_TYPES)[number];

export const MEASUREMENT_RULE_NAME_MAX_LENGTH = 200;
export const MEASUREMENT_RULE_PATTERN_MAX_LENGTH = 500;
export const MEASUREMENT_RULE_PREVIEW_LIMIT = 50;

/** The catalogue id every tenant's default rule derives its own from, with the tenant's id. */
export const DEFAULT_MEASUREMENT_RULE_CATALOG_ID = '41b8ca13-93d2-40ef-8bbd-b73e4939144c';

export const DEFAULT_MEASUREMENT_RULE = {
  name: 'Scenarios running the tls-pqc check',
  injectorType: TLS_PQC_INJECTOR_TYPE,
  capabilityExternalId: 'DIT-PQC',
} as const;

/** The default rule naming the scans that measure patch management: no other injector's VULNERABILITY expectation does. */
export const DEFAULT_SCAN_MEASUREMENT_RULE = {
  name: 'Scenarios running the Nuclei scanner',
  injectorType: NUCLEI_INJECTOR_TYPE,
  capabilityExternalId: SCAN_EVIDENCED_CAPABILITY_EXTERNAL_ID,
} as const;

/**
 * The misconfiguration rules every tenant starts with. A failed handshake and a port not checked have
 * none: the check could not see the key exchange, so they read as untested.
 */
export const DEFAULT_MISCONFIGURATION_RULES: ReadonlyArray<{
  readonly name: string,
  readonly check: MisconfigurationCheck,
  readonly kind: MisconfigurationDefectKind,
  readonly capabilityExternalId: string,
}> = [
  { name: 'tls-pqc: no hybrid key exchange', check: 'tls-pqc', kind: 'no_hybrid_key_exchange', capabilityExternalId: 'DIT-PQC' },
  { name: 'tls-pqc: legacy protocol accepted', check: 'tls-pqc', kind: 'legacy_protocol', capabilityExternalId: 'DIT' },
  { name: 'tls-pqc: no TLS 1.3', check: 'tls-pqc', kind: 'no_tls13', capabilityExternalId: 'DIT' },
  { name: 'tls-pqc: certificate authority on P-256', check: 'tls-pqc', kind: 'ca_on_p256', capabilityExternalId: 'PKI' },
  { name: 'tls-pqc: key below the transition floor', check: 'tls-pqc', kind: 'key_below_transition_floor', capabilityExternalId: 'PKI' },
  { name: 'tls-pqc: weak certificate', check: 'tls-pqc', kind: 'weak_certificate', capabilityExternalId: 'PKI' },
];

/**
 * The controls and layers a control point may measure: those an injector reads asset by asset, and
 * patch management, whose scans count only through the scenarios attached to it. Patch management
 * stays out of `MEASURED_CONTROLS`, which would price it asset by asset.
 */
export const isMeasurableCapability = (capabilityExternalId: string): boolean =>
  capabilityExternalId === SCAN_EVIDENCED_CAPABILITY_EXTERNAL_ID
  || MEASURED_CONTROLS.some((control) => control.capabilityExternalId === capabilityExternalId);
