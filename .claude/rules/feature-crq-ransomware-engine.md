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
| `sourcedEntryStrength` | At initial access a control reads its cell of `entryStrength` (per control, entry key and rung, each cell `sourced` or `judgment` with the key of the source grid it comes from; a `sourced` cell names its publications in `sources`, held by the registry `ransomware-engine/sources.ts`, which cites only open-licence or public-domain works) instead of the common strength scale; a key with no cell keeps the common scale. Awareness (SAT) lowers the click, intrusion prevention (IPS) the exploitation of exposed services and of remote access flaws, and IDP and PAM act on trusted relationships. Each (control, key) is drawn in its own column, `entry-strength:<control>:<key>`. |
| `entryTargets` | Each entry technique lands on a target (`ENTRY_TARGETS`: mailboxes, employee and privileged accounts, remote access, exposed web applications and servers, supplier accounts), exposed by the declared kinds answered internet facing (an exposed server also stands for remote access). A control acts at its coverage of that target, read from `targetCoverage` when the control declares one, else from its coverage. Remote access counts one multi-factor, the stronger of IDP's and ZTNA's. NGFW plays no part at initial access: the web application firewall acts on exposed web applications, intrusion prevention on exposed servers and on remote access flaws, and the exploitation of exposed services is split between the two by `exploitedWebAppShare` when both are exposed. It implies the split remote entry. |
| `patchMeasuredDelays` | With at least `patchMeasuredMinCves` fixed critical flaws (a first sync sees only the open ones), the empirical p10, p50 and p90 of their remediation delays (an open flaw at its age, a lower bound) replace the rung's `patchRemediationDays` range. The run reports `patchOperatingEffectiveness` (the share fixed within the declared rung's likely window) and `patchConfidence` (the flaws observed), which multiply nothing. A higher rung lever never lengthens the measured window. |
| `recoveryFromBackups` | Backups (control `BKP`) change the cost of an encryption, never its frequency. The declared downtime loss drivers (lost margin from downtime, incremental operating cost) already assume intact backups, so they are the restored case, and BKP acts on the share that does not restore: the downtime of an encryption is multiplied by `restored + (1 - restored) x unrestoredDowntimeRatio`, where `restored` blends BKP's rung (`backupRestoredShare`) with the no-backup rung by its coverage. Containment cost and every entry and step pass are untouched. The reported `magnitude` is then the encrypted one. |

The run's `entryContributions` tell what each control takes off each entry line, computed once at the mean point of the worlds and mixed over the attacker classes. A line's drop (its entry chance with no entry control, less with every control as declared) is shared in proportion to the log of the entry chance each control's removal alone brings back, so the shares sum to the drop and do not depend on any order of the controls. A lever's `explanation` names the grid cell of its upgraded rung (`sourceKey`, `kind`, likely effect) on the entry key and technique where the control contributes most, and for PATCH and BKP the remediation or restored-share cell; a control with no such cell has none. The stored entry-control rows carry the same `sourceKey` and `kind`: the cell the control read on that line at its declared rung, null when it has none there.

The optional `operatingEffectiveness` config field gives a control a range multiplying its drawn strength, at entry and after it; no shipped configuration sets it.

The parameters are `attemptPoint` (`initial-access` | `reached-device`), `uncoveredTechniques`
(`spread` | `default-entry`) and `stepCombination` (`product` | `strongest`).

Each constant carries a `kind`:
- `reference`: the reference model's value;
- `judgment`: no source yet;
- `sourced`: a published figure.

A new number without a source is a named `judgment`, never a bare literal. A judgment is replaced
as soon as a source exists.

`patchRemediationDays` is a judgment read from publications, one range per Patch Management rung:
a mean window with its tail, never a median. Its JSDoc names the sources of each rung. The registry
`ransomware-engine/sources.ts` holds every citation of the engine, and only works under an open
licence or in the public domain are cited: a cell without such a source is a `judgment`.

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
