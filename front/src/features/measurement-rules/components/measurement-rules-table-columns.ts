/**
 * The column widths of Settings > Engine > Measurement Rules, laid out fixed (`DataPageLayout`
 * `fixedColumnWidths`) so that they add up to the settings pane at a 1080 px screen and the table
 * never scrolls sideways (Design standards s.3); a longer value is cut and shown whole in a tooltip.
 */
export const MEASUREMENT_RULE_COLUMN_SIZES = {
  name: 104,
  type: 88,
  conditions: 120,
  target: 120,
  matchCount: 72,
  enabled: 80,
  actions: 56,
} as const;
