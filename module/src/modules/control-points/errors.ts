import { StructuredError } from '@app/utils';

export class ControlPointNotFoundError extends StructuredError {
  override readonly name: string = 'ControlPointNotFoundError';

  override readonly reason: string = 'CONTROL_POINT_NOT_FOUND';

  constructor(controlPointId: string) {
    super('No control point has this id', { data: { controlPointId } });
  }
}

/** A control point measures only a control or layer an OpenAEV injector can read. */
export class CapabilityNotMeasurableError extends StructuredError {
  override readonly name: string = 'CapabilityNotMeasurableError';

  override readonly reason: string = 'CAPABILITY_NOT_MEASURABLE';

  constructor(capabilityId: string) {
    super('No OpenAEV injector reads this control or layer', { data: { capabilityId } });
  }
}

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
