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
