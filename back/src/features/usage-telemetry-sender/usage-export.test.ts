import { ExportResultCode } from '@opentelemetry/core';
import type { PushMetricExporter } from '@opentelemetry/sdk-metrics';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { describe, expect, it } from 'vitest';
import { buildResourceMetrics, sendMetrics } from './usage-export';

const resource = resourceFromAttributes({ 'service.name': 'opencrq-telemetry' });

describe('buildResourceMetrics', () => {
  const metrics = buildResourceMetrics({
    resource,
    isEnterpriseEdition: true,
    inventory: [{ name: 'total_users_count', description: 'Total number of users', value: 12 }],
    series: [{
      name: 'user_sign_ins_by_day',
      description: 'Sign-ins',
      days: [{ day: '2026-11-30', value: 4 }, { day: '2026-12-01', value: 7 }],
    }],
  }).scopeMetrics[0]?.metrics ?? [];
  const byName = Object.fromEntries(metrics.map((metric) => [metric.descriptor.name, metric.dataPoints]));

  it('sends one value per UTC day, the day as the date label', () => {
    expect(byName.user_sign_ins_by_day?.map(({ value, attributes }) => [value, attributes])).toEqual([
      [4, { date: '2026-11-30' }],
      [7, { date: '2026-12-01' }],
    ]);
  });

  it('keeps the edition and the inventory counts as plain gauges', () => {
    expect(byName.is_enterprise_edition?.map(({ value, attributes }) => [value, attributes])).toEqual([[1, {}]]);
    expect(byName.total_users_count?.map(({ value, attributes }) => [value, attributes])).toEqual([[12, {}]]);
  });

  it('carries no label but the date', () => {
    const labels = new Set(metrics.flatMap(({ dataPoints }) => dataPoints.flatMap(({ attributes }) => Object.keys(attributes))));

    expect([...labels]).toEqual(['date']);
  });

  it.each(['user_login_count', 'risk_scenario_created_count', 'crq_simulation_launched_count', 'connector_sync_launched_count'])(
    'no longer sends %s',
    (name) => {
      expect(Object.keys(byName)).not.toContain(name);
    },
  );
});

describe('buildResourceMetrics with labelled figures', () => {
  const metrics = buildResourceMetrics({
    resource,
    isEnterpriseEdition: false,
    inventory: [
      { name: 'get_started_wizards_by_step_count', description: 'Wizards by step', value: 2, attributes: { step: 'profile', status: 'done' } },
      { name: 'get_started_wizards_by_step_count', description: 'Wizards by step', value: 1, attributes: { step: 'profile', status: 'todo' } },
      { name: 'total_users_count', description: 'Total number of users', value: 3 },
    ],
    series: [{
      name: 'pages_opened_by_day',
      description: 'Pages opened',
      labelName: 'page',
      days: [{ day: '2026-12-01', value: 5, label: '/platform/security' }, { day: '2026-12-01', value: 2, label: '/platform/jobs' }],
    }],
  }).scopeMetrics[0]?.metrics ?? [];
  const byName = Object.fromEntries(metrics.map((metric) => [metric.descriptor.name, metric.dataPoints]));

  it('sends a labelled series as one point per day and label, under the series own label name', () => {
    expect(byName.pages_opened_by_day?.map(({ value, attributes }) => [value, attributes])).toEqual([
      [5, { date: '2026-12-01', page: '/platform/security' }],
      [2, { date: '2026-12-01', page: '/platform/jobs' }],
    ]);
  });

  it('groups the combinations of a labelled count into one gauge, each with its attributes', () => {
    expect(metrics.filter(({ descriptor }) => descriptor.name === 'get_started_wizards_by_step_count')).toHaveLength(1);
    expect(byName.get_started_wizards_by_step_count?.map(({ value, attributes }) => [value, attributes])).toEqual([
      [2, { step: 'profile', status: 'done' }],
      [1, { step: 'profile', status: 'todo' }],
    ]);
  });

  it('leaves a plain count without attributes', () => {
    expect(byName.total_users_count?.map(({ attributes }) => attributes)).toEqual([{}]);
  });
});

describe('sendMetrics', () => {
  const exporterAnswering = (code: ExportResultCode): PushMetricExporter => ({
    export: (_metrics, callback) => callback({ code }),
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  });
  const empty = buildResourceMetrics({ resource, isEnterpriseEdition: false, inventory: [], series: [] });

  it('says the export reached the collector', async () => {
    expect(await sendMetrics(exporterAnswering(ExportResultCode.SUCCESS), empty)).toBe(true);
  });

  it('says it did not when the collector is unreachable', async () => {
    expect(await sendMetrics(exporterAnswering(ExportResultCode.FAILED), empty)).toBe(false);
  });
});
