import { StructuredError } from '@app/utils';

export class MeasurementRuleRefusedError extends StructuredError {
  override readonly name: string = 'MeasurementRuleRefusedError';

  override readonly reason: string = 'MEASUREMENT_RULE_REFUSED';

  constructor(message: string) {
    super(message, { data: {} });
  }
}

export class CapabilityNotFoundError extends StructuredError {
  override readonly name: string = 'CapabilityNotFoundError';

  override readonly reason: string = 'CAPABILITY_NOT_FOUND';

  constructor(capabilityId: string) {
    super('No control or layer has this id', { data: { capabilityId } });
  }
}

export class MeasurementRuleNotFoundError extends StructuredError {
  override readonly name: string = 'MeasurementRuleNotFoundError';

  override readonly reason: string = 'MEASUREMENT_RULE_NOT_FOUND';

  constructor(ruleId: string) {
    super('No measurement rule has this id', { data: { ruleId } });
  }
}

export class FindingDefinitionNotFoundError extends StructuredError {
  override readonly name: string = 'FindingDefinitionNotFoundError';

  override readonly reason: string = 'FINDING_DEFINITION_NOT_FOUND';

  constructor(definitionId: string) {
    super('No finding definition has this id', { data: { definitionId } });
  }
}

/** A rule write that could not take the tenant's mapping in time: a sync holds it. */
export class MappingRulesBusyError extends StructuredError {
  override readonly name: string = 'MappingRulesBusyError';

  override readonly reason: string = 'MAPPING_RULES_BUSY';

  constructor() {
    super('Findings are being written for this tenant: try again in a moment', { data: {} });
  }
}

/** A condition PostgreSQL could not evaluate on the tenant's definitions in time. */
export class MappingRuleTooSlowError extends StructuredError {
  override readonly name: string = 'MappingRuleTooSlowError';

  override readonly reason: string = 'MAPPING_RULE_TOO_SLOW';

  constructor() {
    super('The condition takes too long to evaluate: narrow it and try again', { data: {} });
  }
}
