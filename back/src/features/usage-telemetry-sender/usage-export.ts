import { ValueType } from '@opentelemetry/api';
import { ExportResultCode, hrTime } from '@opentelemetry/core';
import type { GaugeMetricData, PushMetricExporter, ResourceMetrics } from '@opentelemetry/sdk-metrics';
import { AggregationTemporality, DataPointType } from '@opentelemetry/sdk-metrics';
import type { Resource } from '@opentelemetry/resources';
import type { DayValue } from '../../services/usage-telemetry';
import type { InventoryCount } from './usage-inventory';
import { EDITION_GAUGE } from './usage-inventory';

export interface DailySeriesExport {
  name: string,
  description: string,
  /** The attribute a labelled series carries its label under. */
  labelName?: string,
  days: Array<DayValue>,
}

export interface UsageExport {
  resource: Resource,
  isEnterpriseEdition: boolean,
  inventory: Array<InventoryCount>,
  series: Array<DailySeriesExport>,
}

const SCOPE = { name: 'opencrq-telemetry' };

/**
 * One gauge per series. A daily series carries one data point per UTC day, the day as the `date`
 * label: the export is the last days of every series, so one that failed is caught up by the next.
 */
export const buildResourceMetrics = ({ resource, isEnterpriseEdition, inventory, series }: UsageExport): ResourceMetrics => {
  const now = hrTime();
  const gauge = (name: string, description: string, points: Array<{ value: number, attributes?: Record<string, string> }>): GaugeMetricData => ({
    descriptor: { name, description, unit: '', valueType: ValueType.INT },
    aggregationTemporality: AggregationTemporality.DELTA,
    dataPointType: DataPointType.GAUGE,
    dataPoints: points.map(({ value, attributes }) => ({ startTime: now, endTime: now, value, attributes: attributes ?? {} })),
  });

  // A labelled gauge arrives as one entry per combination: one metric holds them all.
  const inventoryGauges = new Map<string, { description: string, points: Array<{ value: number, attributes?: Record<string, string> }> }>();
  for (const { name, description, value, attributes } of inventory) {
    const entry = inventoryGauges.get(name) ?? { description, points: [] };
    entry.points.push({ value, attributes });
    inventoryGauges.set(name, entry);
  }

  return {
    resource,
    scopeMetrics: [{
      scope: SCOPE,
      metrics: [
        gauge(EDITION_GAUGE.name, EDITION_GAUGE.description, [{ value: isEnterpriseEdition ? 1 : 0 }]),
        ...[...inventoryGauges].map(([name, { description, points }]) => gauge(name, description, points)),
        ...series.map(({ name, description, labelName, days }) => gauge(name, description, days.map(({ day, value, label }) => ({
          value,
          attributes: labelName && label !== undefined ? { date: day, [labelName]: label } : { date: day },
        })))),
      ],
    }],
  };
};

/** Whether the collector took the export. */
export const sendMetrics = (exporter: PushMetricExporter, metrics: ResourceMetrics): Promise<boolean> =>
  new Promise((resolve) => {
    exporter.export(metrics, ({ code }) => resolve(code === ExportResultCode.SUCCESS));
  });
