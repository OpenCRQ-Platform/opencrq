/** What a control's Assets tab says of an asset: a verdict older than the test result validity has expired. */
export const CONTROL_ASSET_VERDICTS = ['failed', 'expired', 'untested', 'passed'] as const;
export type ControlAssetVerdict = (typeof CONTROL_ASSET_VERDICTS)[number];
