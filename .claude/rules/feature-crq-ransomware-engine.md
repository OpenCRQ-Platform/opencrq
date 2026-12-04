---
paths:
  - "module/src/modules/crq-indicators/ransomware-engine/**"
  - "module/src/modules/crq-indicators/run-engine*"
  - "module/src/modules/crq-indicators/family-runs.ts"
  - "module/src/modules/crq-indicators/run-profile.ts"
  - "front/src/features/risk-scenarios/ransomware-engine-utils*"
  - "front/src/features/risk-scenarios/components/crq-entry-technique-card*"
---

<!-- Generated from .agents/instructions/feature-crq-ransomware-engine.md by scripts/render-agent-files.mjs. Edit the source, not this file. -->

The ransomware-only CRQ engine behind the crq-ransomware-engine flag: what it computes, how it is wired next to the attack run engine, the no-mixing rule, its configurations, departures and parameters. The conventions below apply to the file being read.

# The ransomware engine (behind a flag)

A second CRQ engine, for the ransomware scenario only. It is a proof of concept, merged behind
the `crq-ransomware-engine` flag, which is off by default. The flag is temporary. Once the engine
is validated it replaces the attack run engine for this scenario, and the flag is removed.
Everything not listed here (the loss model, the scenario, the estate, the control catalogue) is
the attack run engine's, reused unchanged: see the [attack run engine](.github/instructions/crq-attack-run.instructions.md).

## 1. What it computes

For each entry technique (initial access: T1190, T1133, T1078, T1566, T1199, T1189, T1195), the
annual loss is the product of:
- attempts per year, times the technique's share of attempts;
- the chance to enter;
- the chance to go all the way to encryption: the passes of the rights, reach and encrypt steps,
  then not being contained;
- the cost of one encryption.

It is computed for two attacker classes, `middle` and `state`, mixed by `stateShare`. The worlds
are stratified, one column per key (`deriveSeed`), so a what-if redraws only the columns of the
control it moves.

- `evaluate.ts`: one point, with a trace of the controls applied at each step.
- `worlds.ts`: the draws.
- `run.ts`: the Monte Carlo run, the levers and the plans.
- `levers.ts`: control what-ifs and plan what-ifs, with the same offer rules as the attack run
  engine.

## 2. Configurations, departures and parameters

`REFERENCE_CONFIG` reproduces the reference model the engine was built from. A test pins its
centre at 11 870.52 €, and its 20 000-world mean, p10 and p90 within ±2 %
(`run.reference.test.ts`). `POC_CONFIG` turns every departure on, and the product runs it.

| Departure | What it changes |
| --- | --- |
| `splitRemoteEntry` | T1190 and T1133 become two lines. T1133 enters through an open flaw, or through a valid credential that faces IDP and ZTNA. |
| `firewallOnce` | NGFW acts once. At entry it acts on T1190 and T1133. In the reach step it acts only through its catalogue prevent edges on lateral movement. |
| `judgmentRanges` | Judgment shares are drawn as ranges instead of fixed values. |
| `logNormalAttempts` | Attempts are a log-normal on the catalogue's P5/P95 instead of a PERT. |
| `stepsFromEdges` | Step passes come from the scenario's step techniques and the controls' prevent edges, instead of fixed shares. |
| `entrySharesFromTenant` | Entry shares come from the tenant's attacker mixture instead of fixed counts. |

The parameters are `attemptPoint` (`initial-access` | `reached-device`), `uncoveredTechniques`
(`spread` | `default-entry`) and `stepCombination` (`product` | `strongest`).

Each constant carries a `kind`:
- `reference`: the reference model's value;
- `judgment`: no source yet;
- `sourced`: a published figure.

A new number without a source is a named `judgment`, never a bare literal. A judgment is replaced
as soon as a source exists.

`patchRemediationDays` is a judgment read from publications, one range per Patch Management rung:
a mean window with its tail, never a median. Its JSDoc names the sources of each rung, and only
sources whose terms allow citing them with attribution.

Two rules hold, and a test pins each:
- PATCH acts only through the remediation days, never on the entry chance. The open share already
  is the remediation delay.
- NGFW is never applied twice to the same technique.

## 3. Wiring and the no-mixing rule

- **`module` never reads the flag.** `back` reads it (`crq-simulation-handler.ts`,
  `crq-price-recompute-handler.ts`) and passes `engine` to `runScenarioEngine`. `engineFor` in
  `run-engine.ts` switches only the ransomware outcome. `runAttackRunEngine` stays as a wrapper
  that always uses the attack run engine.
- **Storage.** A run records its engine in `crq_indicator_runs.engine` (`attack-run` |
  `ransomware-v4`). The breakdown per entry technique goes to `crq_indicator_run_entry_techniques`,
  read by `crqIndicators.getEntryTechniqueBreakdown`. That table has no foreign key to the
  technique catalogue, because of the grouped `T1190+T1133` line.
- **Never mix engines.** `familyRunsQuery` and `familyRunOwnership` keep only the runs of the
  latest run's engine. A ransomware engine run always prices its levers and plans, so no card falls
  back to an attack run figure.
- **The front.** It picks its cards from the run's `engine`, never from the flag
  (`ransomware-engine-utils.ts`). Under a ransomware engine run:
  - the entry technique card replaces actors, reach gaps and technique what-ifs;
  - the TTP Value reading and the Findings Fix gain column are hidden;
  - budget reviews read "not computed yet";
  - the outcome card reads three outcomes: stopped before encryption, contained, encrypted. An
    encryption is stored as an unnoticed impact, so it is priced in full, but it is never shown as
    the attack run's lower bound;
  - the ALE card explains the ransomware pricing and leaves out the detection accumulator, which
    the engine does not have.
- **No declared estate.** The engine prices the declared estate alone. A scope that declares none
  is skipped with `no-declared-estate`, and the CRQ tab says so with a link to the questionnaire
  (`crqIndicators.getRunSkipReason`, computed from the state, since a skip leaves no trace).
- **Flag off.** Nothing changes: every run is `attack-run`.

## 4. Known limits

- The reference posture behind `attemptPoint: 'reached-device'` is a placeholder. It is not
  sourced yet.
- Budget reviews are not priced by this engine.
