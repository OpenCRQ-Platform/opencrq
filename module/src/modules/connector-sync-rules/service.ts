import { newError, StructuredError } from '@app/utils';
import { uuidv7 } from 'uuidv7';
import type { SyncFindingType, SyncRuleSource } from './constants';
import type { SyncRule } from './rule-set';
import type { SyncRuleInput } from './validation';
import { defineService } from '../../registry';
import { originActor, requireTenantId } from '../../security';
import { integrationSettingsService } from '../integration-settings/service';
import { syncRuleCapabilities } from './constants';
import { connectorSyncRulesRepository } from './repository';
import { sameRule, withDefaultRules } from './rule-set';

export const SYNC_RULE_HISTORY_LIMIT = 200;

export interface SyncRuleEvent {
  id: string,
  findingType: SyncFindingType,
  before: Pick<SyncRule, 'enabled' | 'scanners'>,
  after: Pick<SyncRule, 'enabled' | 'scanners'>,
  createdAt: Date,
  userName: string | null,
  serviceAccountId: string | null,
  serviceAccountName: string | null,
}

export class SyncRuleNotOfferedError extends StructuredError {
  override readonly name: string = 'SyncRuleNotOfferedError';

  constructor(findingType: SyncFindingType) {
    super('This connector offers no such rule on this type of finding', { data: { findingType } });
  }
}

export const connectorSyncRulesService = defineService(
  'connectorSyncRules',
  connectorSyncRulesRepository,
).dependsOn(() => [integrationSettingsService]).implement({
  /** The rule of every type the connector offers, a type nobody changed with its default. */
  getRules: async ({ repo, deps }, source: SyncRuleSource): Promise<Array<SyncRule>> => {
    const connectorId = await deps.integrationSettings.getConnectorId(source);
    return withDefaultRules(source, connectorId === null ? [] : await repo.findRules(connectorId));
  },

  /**
   * The rules a sync applies, read once any save under way has committed: a save that comes after is
   * dated after this read, so the next run finds it newer than what this one read.
   */
  getRulesForSync: async ({ atomic, deps }, source: SyncRuleSource): Promise<Array<SyncRule>> => {
    const connectorId = await deps.integrationSettings.getConnectorId(source);
    if (connectorId === null) {
      return withDefaultRules(source, []);
    }
    return atomic(async ({ repo }) => {
      await repo.lockConnectorForUpdate(connectorId);
      return withDefaultRules(source, await repo.findRules(connectorId));
    });
  },

  /** The scanners the source has named so far, per type. */
  getKnownScanners: async ({ repo, deps }, source: SyncRuleSource): Promise<Array<{ findingType: SyncFindingType, scanner: string }>> => {
    const connectorId = await deps.integrationSettings.getConnectorId(source);
    return connectorId === null ? [] : await repo.findScanners(connectorId);
  },

  /** The latest changes first, at most `SYNC_RULE_HISTORY_LIMIT`. */
  getHistory: async ({ repo, deps }, source: SyncRuleSource): Promise<Array<SyncRuleEvent>> => {
    const connectorId = await deps.integrationSettings.getConnectorId(source);
    const rows = connectorId === null ? [] : await repo.findEvents(connectorId, SYNC_RULE_HISTORY_LIMIT);
    return rows.map(({ oldEnabled, oldScanners, newEnabled, newScanners, ...row }) => ({
      ...row,
      before: { enabled: oldEnabled, scanners: oldScanners },
      after: { enabled: newEnabled, scanners: newScanners },
    }));
  },

  /**
   * A partial save: a type left out keeps its rule. Only the rules that change are written and
   * journaled, so a save repeating them makes no sync read anything again. Applied by the next run.
   */
  saveRules: async ({ atomic, deps, eventOrigin }, source: SyncRuleSource, rules: ReadonlyArray<SyncRuleInput>): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    const capabilities = new Map(syncRuleCapabilities(source).map((capability) => [capability.findingType, capability]));
    for (const { findingType, scanners } of rules) {
      const capability = capabilities.get(findingType);
      if (capability === undefined || (scanners !== null && !capability.conditions.includes('scanner'))) {
        throw new SyncRuleNotOfferedError(findingType);
      }
    }
    const connectorId = await deps.integrationSettings.getConnectorId(source);
    if (connectorId === null) {
      throw newError('This connector is not configured for this tenant');
    }
    await atomic(async ({ repo }) => {
      if (!await repo.lockConnectorForUpdate(connectorId)) {
        throw newError('Access Denied');
      }
      const current = new Map(withDefaultRules(source, await repo.findRules(connectorId)).map((rule) => [rule.findingType, rule]));
      const changedAt = new Date();
      const events = [];
      for (const { findingType, enabled, scanners } of rules) {
        const before = current.get(findingType);
        if (before === undefined || sameRule(before, { enabled, scanners })) {
          continue;
        }
        await repo.upsertRule({ tenantId, connectorId, findingType, enabled, scanners, changedAt });
        events.push({
          id: uuidv7(),
          tenantId,
          connectorId,
          findingType,
          ...originActor(eventOrigin),
          oldEnabled: before.enabled,
          oldScanners: before.scanners,
          newEnabled: enabled,
          newScanners: scanners,
          createdAt: changedAt,
        });
      }
      await repo.insertEvents(events);
    });
  },

  /** Remembers the scanners a sync read, for a rule to choose from. Throws `Access Denied` for a connector the caller's tenant does not own. */
  recordScanners: async ({ repo, eventOrigin }, input: {
    connectorId: string,
    scanners: ReadonlyArray<{ findingType: SyncFindingType, scanner: string }>,
  }): Promise<void> => {
    if (input.scanners.length === 0) {
      return;
    }
    const tenantId = requireTenantId(eventOrigin);
    if (!await repo.isConnectorVisible(input.connectorId)) {
      throw newError('Access Denied');
    }
    await repo.insertScanners(input.scanners.map((entry) => ({ ...entry, tenantId, connectorId: input.connectorId })));
  },
});
