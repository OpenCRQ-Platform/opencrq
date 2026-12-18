import { describe, expect, it } from 'vitest';
import type { CapabilityFunction, EffectiveEdgeState } from '../controls/capability/constants';
import type { EffectiveEdge } from '../controls/capability/effective-coverage';
import type {
  DefinitionControl,
  FoldedValidationResults,
  ValidationDerivationContext,
  ValidationDerivationInput,
  ValidationEvidenceRow,
} from './engine';
import { deriveControlValidation } from './engine';

const CAP_EDR = 'capability-edr';
const CAP_NDR = 'capability-ndr';
const CAP_ESP = 'capability-esp';
const CAP_MFA = 'capability-mfa';

const T1078 = 'technique-t1078';
const T1078_004 = 'technique-t1078-004';
const T1003 = 'technique-t1003';

const EXTERNAL_IDS = new Map([
  [T1078, 'T1078'],
  [T1078_004, 'T1078.004'],
  [T1003, 'T1003'],
]);

const XDR_DEFINITION = 'definition-xdr';
const EDR_DEFINITION = 'definition-edr';

// The XDR definition votes for three controls, the EDR one for one.
const DEFINITION_CONTROLS: Array<DefinitionControl> = [
  { definitionId: XDR_DEFINITION, capabilityId: CAP_EDR },
  { definitionId: XDR_DEFINITION, capabilityId: CAP_NDR },
  { definitionId: XDR_DEFINITION, capabilityId: CAP_ESP },
  { definitionId: EDR_DEFINITION, capabilityId: CAP_EDR },
];

const NOW = new Date('2026-08-19T12:00:00Z');
const DAY_MS = 86_400_000;
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * DAY_MS);

const edge = (
  capabilityId: string,
  techniqueId: string,
  fn: CapabilityFunction = 'prevent',
  state: EffectiveEdgeState = 'recommended',
): EffectiveEdge => ({
  capabilityId,
  techniqueId,
  function: fn,
  source: state === 'added' ? 'tenant' : 'catalogue',
  state,
});

const row = (overrides: Partial<ValidationEvidenceRow> = {}): ValidationEvidenceRow => ({
  definitionId: XDR_DEFINITION,
  supportingAssetId: 'asset-1',
  mitreTechniqueId: T1078,
  parentTechniqueId: null,
  expectationType: 'prevention',
  securityPlatformType: 'XDR',
  sourceScenarioId: 'scenario-1',
  evaluatedAt: daysAgo(1),
  runVerdict: 'dismissed',
  runAt: daysAgo(1),
  onHost: true,
  ...overrides,
});

const derive = (
  input: Partial<ValidationDerivationInput>,
  context: ValidationDerivationContext = { policy: { measuredValidityDays: null }, now: NOW },
) => deriveControlValidation({
  rows: [],
  edges: [],
  definitionControls: DEFINITION_CONTROLS,
  techniqueExternalIds: EXTERNAL_IDS,
  ...input,
}, context);

const capabilityIds = (controls: ReturnType<typeof derive>): Array<string> =>
  controls.map((control) => control.capabilityId);

describe('control validation derivation', () => {
  describe('attribution', () => {
    it('marks every control the definition votes for and that covers the technique', () => {
      const controls = derive({
        rows: [row()],
        edges: [edge(CAP_EDR, T1078), edge(CAP_NDR, T1078), edge(CAP_ESP, T1078)],
      });

      expect(capabilityIds(controls)).toEqual([CAP_EDR, CAP_ESP, CAP_NDR]);
    });

    it('leaves out a control the definition votes for but whose coverage misses the technique', () => {
      const controls = derive({
        rows: [row()],
        edges: [edge(CAP_EDR, T1078), edge(CAP_NDR, T1003)],
      });

      expect(capabilityIds(controls)).toEqual([CAP_EDR]);
    });

    it('leaves out a control that covers the technique on the other function only', () => {
      const controls = derive({
        rows: [row({ expectationType: 'prevention' })],
        edges: [edge(CAP_EDR, T1078, 'detect')],
      });

      expect(controls).toEqual([]);
    });

    it('files a detection result in a detect cell', () => {
      const controls = derive({
        rows: [row({ expectationType: 'detection' })],
        edges: [edge(CAP_EDR, T1078, 'detect'), edge(CAP_EDR, T1078, 'prevent')],
      });

      expect(controls[0].cells).toEqual([expect.objectContaining({ function: 'detect' })]);
    });

    it('drops a result whose definition votes for no control, whatever its platform', () => {
      const controls = derive({
        rows: [row({ definitionId: 'definition-unmapped' }), row({ definitionId: 'definition-unmapped', securityPlatformType: 'EDR' })],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls).toEqual([]);
    });

    it('reads the controls from the definition, not from the platform that ran the test', () => {
      const controls = derive({
        rows: [row({ definitionId: EDR_DEFINITION, securityPlatformType: 'HOMEGROWN' })],
        edges: [edge(CAP_EDR, T1078), edge(CAP_NDR, T1078), edge(CAP_ESP, T1078)],
      });

      expect(capabilityIds(controls)).toEqual([CAP_EDR]);
    });
  });

  describe('technique matching', () => {
    it('files a sub-technique result in the parent cell when only the parent is covered', () => {
      const controls = derive({
        rows: [row({ mitreTechniqueId: T1078_004, parentTechniqueId: T1078 })],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells).toEqual([
        expect.objectContaining({ techniqueId: T1078, techniqueExternalId: 'T1078' }),
      ]);
    });

    it('prefers the exact sub-technique edge over the parent one', () => {
      const controls = derive({
        rows: [row({ mitreTechniqueId: T1078_004, parentTechniqueId: T1078 })],
        edges: [edge(CAP_EDR, T1078), edge(CAP_EDR, T1078_004)],
      });

      expect(controls[0].cells).toEqual([
        expect.objectContaining({ techniqueId: T1078_004, techniqueExternalId: 'T1078.004' }),
      ]);
    });
  });

  describe('tenant coverage edits', () => {
    it('stops attributing to an edge the tenant removed', () => {
      const controls = derive({
        rows: [row()],
        edges: [edge(CAP_EDR, T1078, 'prevent', 'removed')],
      });

      expect(controls).toEqual([]);
    });

    it('attributes to an edge the tenant added', () => {
      const controls = derive({
        rows: [row()],
        edges: [edge(CAP_EDR, T1078, 'prevent', 'added')],
      });

      expect(capabilityIds(controls)).toEqual([CAP_EDR]);
    });
  });

  describe('vote semantics', () => {
    it('counts one vote per row and contradicts the cell as soon as one voted so', () => {
      const controls = derive({
        rows: [
          row({ supportingAssetId: 'asset-1', runVerdict: 'dismissed' }),
          row({ supportingAssetId: 'asset-2', runVerdict: 'applicable' }),
        ],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells[0]).toMatchObject({
        state: 'contradicted',
        validatedVotes: 1,
        totalVotes: 2,
      });
    });

    it('counts every row of a scenario as a vote of its own', () => {
      const controls = derive({
        rows: [
          row({ supportingAssetId: 'asset-1', runVerdict: 'dismissed' }),
          row({ supportingAssetId: 'asset-2', runVerdict: 'dismissed' }),
          row({ supportingAssetId: 'asset-3', runVerdict: 'applicable' }),
        ],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells[0]).toMatchObject({
        state: 'contradicted',
        validatedVotes: 2,
        totalVotes: 3,
      });
    });

    it('validates the cell when every vote held', () => {
      const controls = derive({
        rows: [
          row({ supportingAssetId: 'asset-1' }),
          row({ supportingAssetId: 'asset-2' }),
        ],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells[0]).toMatchObject({
        state: 'validated',
        validatedVotes: 2,
        totalVotes: 2,
      });
    });

    it('votes each row that names no scenario on its own', () => {
      const controls = derive({
        rows: [
          row({ sourceScenarioId: null, supportingAssetId: 'asset-1' }),
          row({ sourceScenarioId: null, supportingAssetId: 'asset-2' }),
        ],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells[0]).toMatchObject({ totalVotes: 2, validatedVotes: 2 });
    });

    it('lets two campaigns vote apart, so one failure does not erase the other', () => {
      const controls = derive({
        rows: [
          row({ sourceScenarioId: 'campaign-1' }),
          row({ sourceScenarioId: 'campaign-2', runVerdict: 'applicable' }),
        ],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells[0]).toMatchObject({ totalVotes: 2, validatedVotes: 1 });
    });

    it('counts a result naming no platform type like any other', () => {
      const controls = derive({
        rows: [row({ securityPlatformType: null })],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells[0]).toMatchObject({ totalVotes: 1, validatedVotes: 1 });
    });

    it('dates the cell on its latest counted result, not on whichever row was read first', () => {
      const controls = derive({
        rows: [
          row({ sourceScenarioId: 'scenario-1', evaluatedAt: daysAgo(30), runAt: daysAgo(30) }),
          row({ sourceScenarioId: 'scenario-2', evaluatedAt: daysAgo(3), runAt: daysAgo(3) }),
          row({ sourceScenarioId: 'scenario-3', evaluatedAt: daysAgo(12), runAt: daysAgo(12) }),
        ],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells[0].latestProofAt).toEqual(daysAgo(3));
    });

    it('carries no date on a cell whose counted results were all undated', () => {
      const controls = derive({
        rows: [row({ evaluatedAt: null, runAt: null })],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells[0].latestProofAt).toBeNull();
    });

    it('dates each function of one technique on its own results', () => {
      const controls = derive({
        rows: [
          row({ expectationType: 'prevention', evaluatedAt: daysAgo(20), runAt: daysAgo(20) }),
          row({ expectationType: 'detection', evaluatedAt: daysAgo(2), runAt: daysAgo(2) }),
        ],
        edges: [edge(CAP_EDR, T1078, 'prevent'), edge(CAP_EDR, T1078, 'detect')],
      });
      const dates = new Map(controls[0].cells.map((cell) => [cell.function, cell.latestProofAt]));

      expect(dates.get('prevent')).toEqual(daysAgo(20));
      expect(dates.get('detect')).toEqual(daysAgo(2));
    });
  });

  describe('measured validity window', () => {
    const policy = { measuredValidityDays: 30 };

    it('reverts a cell whose every result has aged out to never tested', () => {
      const controls = derive(
        {
          rows: [row({ evaluatedAt: daysAgo(90), runAt: daysAgo(90) })],
          edges: [edge(CAP_EDR, T1078)],
        },
        { policy, now: NOW },
      );

      expect(controls).toEqual([]);
    });

    it('keeps only the fresh rows in the ratio', () => {
      const controls = derive(
        {
          rows: [
            row({ sourceScenarioId: 'scenario-1', runVerdict: 'applicable', evaluatedAt: daysAgo(90), runAt: daysAgo(90) }),
            row({ sourceScenarioId: 'scenario-2', runVerdict: 'dismissed' }),
          ],
          edges: [edge(CAP_EDR, T1078)],
        },
        { policy, now: NOW },
      );

      expect(controls[0].cells[0]).toMatchObject({ state: 'validated', validatedVotes: 1, totalVotes: 1 });
    });

    it('counts a result of any age when the window is off', () => {
      const controls = derive({
        rows: [row({ evaluatedAt: daysAgo(900), runAt: daysAgo(900) })],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells[0]).toMatchObject({ totalVotes: 1 });
    });

    it('reads the freshness off the later of the evaluation and the state change', () => {
      // The connector appends history only when the state flips, so a replay that changed nothing
      // leaves an old history date behind a recent evaluation.
      const controls = derive(
        {
          rows: [row({ evaluatedAt: daysAgo(1), runAt: daysAgo(400) })],
          edges: [edge(CAP_EDR, T1078)],
        },
        { policy, now: NOW },
      );

      expect(controls[0].cells[0]).toMatchObject({ totalVotes: 1 });
    });
  });

  describe('verdict source', () => {
    it('ignores a row no connector ever spoke about', () => {
      const controls = derive({
        rows: [row({ runVerdict: null, runAt: null })],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls).toEqual([]);
    });
  });

  describe('roll-ups', () => {
    it('contradicts the technique when either of its function cells was contradicted', () => {
      const controls = derive({
        rows: [
          row({ expectationType: 'prevention', runVerdict: 'dismissed' }),
          row({ expectationType: 'detection', runVerdict: 'applicable' }),
        ],
        edges: [edge(CAP_EDR, T1078, 'prevent'), edge(CAP_EDR, T1078, 'detect')],
      });

      expect(controls[0].summary).toMatchObject({
        testedTechniques: 1,
        validatedTechniques: 0,
        contradictedTechniques: 1,
      });
      expect(controls[0].state).toBe('contradicted');
    });

    it('counts each technique once and reports the latest proof', () => {
      const controls = derive({
        rows: [
          row({ mitreTechniqueId: T1078, evaluatedAt: daysAgo(5), runAt: daysAgo(5) }),
          row({ mitreTechniqueId: T1003, evaluatedAt: daysAgo(2), runAt: daysAgo(2), runVerdict: 'applicable' }),
        ],
        edges: [edge(CAP_EDR, T1078), edge(CAP_EDR, T1003)],
      });

      expect(controls[0].summary).toEqual({
        testedTechniques: 2,
        validatedTechniques: 1,
        contradictedTechniques: 1,
        latestProofAt: daysAgo(2),
      });
      expect(controls[0].state).toBe('contradicted');
    });

    it('validates the control when every cell held', () => {
      const controls = derive({
        rows: [row({ mitreTechniqueId: T1078 }), row({ mitreTechniqueId: T1003 })],
        edges: [edge(CAP_EDR, T1078), edge(CAP_EDR, T1003)],
      });

      expect(controls[0].state).toBe('validated');
      expect(controls[0].summary).toMatchObject({ validatedTechniques: 2, contradictedTechniques: 0 });
    });

    it('never reports a control nothing was attributed to', () => {
      const controls = derive({ rows: [row()], edges: [edge(CAP_MFA, T1003)] });

      expect(controls).toEqual([]);
    });
  });

  describe('tests', () => {
    it('counts every host result as a test, held where it held, as it counts it as a vote', () => {
      const controls = derive({
        rows: [
          row({ supportingAssetId: 'asset-1', runVerdict: 'dismissed' }),
          row({ supportingAssetId: 'asset-2', runVerdict: 'applicable' }),
          row({ supportingAssetId: 'asset-3', runVerdict: 'applicable' }),
        ],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells[0]).toMatchObject({ validatedVotes: 1, totalVotes: 3, tests: 3, heldTests: 1 });
    });

    it('lets a result off a host vote without counting it as a test', () => {
      const controls = derive({
        rows: [row({ supportingAssetId: 'asset-1' }), row({ supportingAssetId: 'web-app', onHost: false })],
        edges: [edge(CAP_EDR, T1078)],
      });

      expect(controls[0].cells[0]).toMatchObject({ totalVotes: 2, tests: 1, heldTests: 1 });
    });

    it('counts a sub-technique test in one cell only', () => {
      const controls = derive({
        rows: [row({ mitreTechniqueId: T1078 }), row({ mitreTechniqueId: T1078_004, parentTechniqueId: T1078, runVerdict: 'applicable' })],
        edges: [edge(CAP_EDR, T1078), edge(CAP_EDR, T1078_004)],
      });

      expect(controls[0].cells.map(({ techniqueId, tests, heldTests }) => ({ techniqueId, tests, heldTests }))).toEqual([
        { techniqueId: T1078, tests: 1, heldTests: 1 },
        { techniqueId: T1078_004, tests: 1, heldTests: 0 },
      ]);
    });

    it('counts no test of a result past the validity window', () => {
      const controls = derive(
        {
          rows: [row({ sourceScenarioId: 'scenario-1' }), row({ sourceScenarioId: 'scenario-2', evaluatedAt: daysAgo(90), runAt: daysAgo(90) })],
          edges: [edge(CAP_EDR, T1078)],
        },
        { policy: { measuredValidityDays: 30 }, now: NOW },
      );

      expect(controls[0].cells[0]).toMatchObject({ tests: 1, heldTests: 1 });
    });
  });

  describe('folded results', () => {
    it('derives results folded across their assets as it derives their rows', () => {
      const rows = [
        row({ supportingAssetId: 'asset-1', evaluatedAt: daysAgo(3), runAt: daysAgo(3) }),
        row({ supportingAssetId: 'asset-2', runVerdict: 'applicable', evaluatedAt: daysAgo(1), runAt: daysAgo(2) }),
      ];
      const { supportingAssetId: _, onHost: __, ...shared } = rows[0];
      const folded: FoldedValidationResults = { ...shared, runVerdict: 'applicable', evaluatedAt: daysAgo(1), runAt: null, tests: 2, heldTests: 1, votes: 2, heldVotes: 1 };
      const edges = [edge(CAP_EDR, T1078)];

      expect(derive({ rows: [folded], edges })).toEqual(derive({ rows, edges }));
    });

    it('counts the votes and the held votes a folded row carries, whatever its own verdict', () => {
      const { supportingAssetId: _, onHost: __, ...shared } = row();
      const folded: FoldedValidationResults = { ...shared, runVerdict: 'applicable', evaluatedAt: daysAgo(1), runAt: null, tests: 4, heldTests: 3, votes: 4, heldVotes: 3 };

      const controls = derive({ rows: [folded, row()], edges: [edge(CAP_EDR, T1078)] });

      expect(controls[0].cells[0]).toMatchObject({ state: 'contradicted', validatedVotes: 4, totalVotes: 5 });
    });
  });
});
