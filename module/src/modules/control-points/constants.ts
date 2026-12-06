import { MEASURED_CONTROLS, TLS_PQC_INJECTOR_TYPE } from '../controls/capability/measured-coverage';

/** How an OpenAEV scenario came to measure a control or a layer: a person attached it, or a measurement rule matched it. */
export const CONTROL_POINT_ATTACHMENT_ORIGINS = ['manual', 'rule'] as const;
export type ControlPointAttachmentOrigin = (typeof CONTROL_POINT_ATTACHMENT_ORIGINS)[number];

/** What a measurement rule attaches to a control or a layer. */
export const MEASUREMENT_RULE_TYPES = ['openaev_scenario'] as const;
export type MeasurementRuleType = (typeof MEASUREMENT_RULE_TYPES)[number];

export const MEASUREMENT_RULE_NAME_MAX_LENGTH = 200;
export const MEASUREMENT_RULE_PATTERN_MAX_LENGTH = 500;

/** The catalogue id every tenant's default rule derives its own from, with the tenant's id. */
export const DEFAULT_MEASUREMENT_RULE_CATALOG_ID = '41b8ca13-93d2-40ef-8bbd-b73e4939144c';

export const DEFAULT_MEASUREMENT_RULE = {
  name: 'Scenarios running the tls-pqc check',
  injectorType: TLS_PQC_INJECTOR_TYPE,
  capabilityExternalId: 'TLS-PQC',
} as const;

/** The controls and layers a control point may measure: those an injector reads. */
export const isMeasurableCapability = (capabilityExternalId: string): boolean =>
  MEASURED_CONTROLS.some((control) => control.capabilityExternalId === capabilityExternalId);
