import { and, eq, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';
import type { SeedFunction } from '../../../../seed-registry';
import { notInUuids } from '../../../../db/uuid-array';
import { chunk, dedupeBy } from '../../../../seed-batch';
import { registerSeed } from '../../../../seed-registry';
import { isReadEdge, readEdgeFunctionSql, readEffectFunctionSql } from '../edge-reading';
import {
  controlCapabilities,
  controlCapabilityCrosswalk,
  controlCapabilityEdges,
  controlCapabilityStrengthRungLabels,
  controlCapabilityTechniqueOverrides,
} from '../schema';
import {
  controlCapabilitiesData,
  controlCapabilityCrosswalkData,
  controlCapabilityEdgesData,
  controlCapabilityStrengthRungLabelsData,
} from './capabilities.generated';

// `setWhere` only writes rows that actually diverged, avoiding a rewrite of every row on each boot.
const capabilityUpdate = {
  externalId: sql`excluded.external_id`,
  name: sql`excluded.name`,
  description: sql`excluded.description`,
  domain: sql`excluded.domain`,
  position: sql`excluded.position`,
};

const rungUpdate = { label: sql`excluded.label` };

const idUpdate = { id: sql`excluded.id` };

const edgeUpdate = {
  id: sql`excluded.id`,
  techniqueExternalId: sql`excluded.technique_external_id`,
  unusableDuration: sql`excluded.unusable_duration`,
};

// Platform reference seed for the defensive-capability catalogue. Idempotent
// upserts on deterministic ids, then a prune of what the catalogue no longer carries: a control taking
// another over keeps its row, and would otherwise keep its predecessor's edges and crosswalk. Its rung
// labels are rewritten, every control carrying all four, so only a control left out of the catalogue
// keeps labels for the prune to remove.
// Tenant assessments are NOT pre-seeded: an absent assessment is the L0/L0 baseline, created on first edit.
// The divergence predicates read schema columns, so they are built here rather than at module
// scope: `../schema` reaches this file back through the security policies, and a table read at
// import time would then be undefined depending on which module the process loaded first.
export const seedControlCapabilities: SeedFunction = async (db) => {
  const capabilityDiverged = sql`${controlCapabilities.externalId} IS DISTINCT FROM excluded.external_id
    OR ${controlCapabilities.name} IS DISTINCT FROM excluded.name
    OR ${controlCapabilities.description} IS DISTINCT FROM excluded.description
    OR ${controlCapabilities.domain} IS DISTINCT FROM excluded.domain
    OR ${controlCapabilities.position} IS DISTINCT FROM excluded.position`;
  const rungDiverged = sql`${controlCapabilityStrengthRungLabels.label} IS DISTINCT FROM excluded.label`;
  const edgeDiverged = sql`${controlCapabilityEdges.id} IS DISTINCT FROM excluded.id
    OR ${controlCapabilityEdges.techniqueExternalId} IS DISTINCT FROM excluded.technique_external_id
    OR ${controlCapabilityEdges.unusableDuration} IS DISTINCT FROM excluded.unusable_duration`;
  const crosswalkDiverged = sql`${controlCapabilityCrosswalk.id} IS DISTINCT FROM excluded.id`;

  for (const rows of chunk(dedupeBy(controlCapabilitiesData, (cap) => cap.id))) {
    await db
      .insert(controlCapabilities)
      .values(rows)
      .onConflictDoUpdate({ target: controlCapabilities.id, set: capabilityUpdate, setWhere: capabilityDiverged });
  }

  const rungs = dedupeBy(controlCapabilityStrengthRungLabelsData, (rung) => `${rung.capabilityId}|${rung.rung}`);
  for (const rows of chunk(rungs)) {
    await db.insert(controlCapabilityStrengthRungLabels).values(rows).onConflictDoUpdate({
      target: [controlCapabilityStrengthRungLabels.capabilityId, controlCapabilityStrengthRungLabels.rung],
      set: rungUpdate,
      setWhere: rungDiverged,
    });
  }

  const edges = dedupeBy(
    controlCapabilityEdgesData,
    (edge) => `${edge.capabilityId}|${edge.mitreTechniqueId}|${edge.effect}`,
  );
  for (const rows of chunk(edges)) {
    await db.insert(controlCapabilityEdges).values(rows).onConflictDoUpdate({
      target: [controlCapabilityEdges.capabilityId, controlCapabilityEdges.mitreTechniqueId, controlCapabilityEdges.effect],
      set: edgeUpdate,
      setWhere: edgeDiverged,
    });
  }

  // On the natural key: a taken-over control's row for the same reference carries its predecessor's id.
  const crosswalk = dedupeBy(controlCapabilityCrosswalkData, (cross) => `${cross.capabilityId}|${cross.framework}|${cross.externalId}`);
  for (const rows of chunk(crosswalk)) {
    await db.insert(controlCapabilityCrosswalk).values(rows).onConflictDoUpdate({
      target: [controlCapabilityCrosswalk.capabilityId, controlCapabilityCrosswalk.framework, controlCapabilityCrosswalk.externalId],
      set: idUpdate,
      setWhere: crosswalkDiverged,
    });
  }

  // Every kept row now carries the catalogue's id, so whatever else remains is no longer in it.
  await db.delete(controlCapabilityEdges).where(notInUuids(controlCapabilityEdges.id, edges.map((edge) => edge.id)));
  await db.delete(controlCapabilityCrosswalk).where(notInUuids(controlCapabilityCrosswalk.id, crosswalk.map((cross) => cross.id)));
  const rungKeys = rungs.map((rung) => sql`(${rung.capabilityId}::uuid, ${rung.rung})`);
  await db.delete(controlCapabilityStrengthRungLabels).where(rungKeys.length === 0
    ? sql`true`
    : sql`(${controlCapabilityStrengthRungLabels.capabilityId}, ${controlCapabilityStrengthRungLabels.rung}) NOT IN (${sql.join(rungKeys, sql`, `)})`);

  const overrides = controlCapabilityTechniqueOverrides;
  const stranded = and(
    eq(overrides.kind, 'removed'),
    notExists(db.select({ id: controlCapabilityEdges.id }).from(controlCapabilityEdges).where(and(
      eq(controlCapabilityEdges.capabilityId, overrides.capabilityId),
      eq(controlCapabilityEdges.mitreTechniqueId, overrides.mitreTechniqueId),
      eq(controlCapabilityEdges.effect, overrides.effect),
      isReadEdge(controlCapabilityEdges),
    ))),
  );
  // A removal outlives a catalogue that reclassifies its link: it moves onto the effects now read as its
  // function. One whose function the catalogue no longer reads at all removes nothing; an added one still adds it.
  const linked = alias(controlCapabilityEdges, 'linked');
  const rekeyed = await db
    .select({ tenantId: overrides.tenantId, capabilityId: overrides.capabilityId, mitreTechniqueId: overrides.mitreTechniqueId, effect: linked.effect })
    .from(overrides)
    .innerJoin(linked, and(
      eq(linked.capabilityId, overrides.capabilityId),
      eq(linked.mitreTechniqueId, overrides.mitreTechniqueId),
      isReadEdge(linked),
      eq(readEdgeFunctionSql(linked), readEffectFunctionSql(overrides.effect)),
    ))
    .where(stranded);
  for (const rows of chunk(rekeyed)) {
    await db.insert(overrides).values(rows.map((row) => ({ ...row, id: uuidv7(), kind: 'removed' as const }))).onConflictDoNothing();
  }
  await db.delete(overrides).where(stranded);
};

registerSeed(seedControlCapabilities);
