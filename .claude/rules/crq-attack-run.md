---
paths:
  - "module/src/modules/crq-indicators/**"
  - "module/src/modules/entry-openings/**"
  - "module/src/modules/attack-surfaces/entry-applicability*"
  - "module/src/modules/finding-score/technique-scores*"
  - "module/src/modules/controls/capability/constants.ts"
  - "module/src/modules/attack-outcomes/data/attack-paths-data*"
---

<!-- Generated from .agents/instructions/crq-attack-run.md by scripts/render-agent-files.mjs. Edit the source, not this file. -->

The CRQ attack run engine: worlds, the initial access door, the data path behind it, the attack paths after it, what-ifs, invariants, calibration and known limits. The conventions below apply to the file being read.

# The CRQ attack run engine

The engine prices one risk scenario: how often an attacker gets in, how far the attack run goes
against the declared controls, and what each stop costs. It is a closed-form law evaluated on
stratified worlds, with no simulation of individual attackers. This is the reference for whoever
changes it; read the sections your change touches, and section 7 whatever it touches.

## 1. What the engine computes

Per world `w`, per attacker `a` (one per actor class present in the scenario):

```
ALE(w) = SUM_a  TEF(w) x share_a x magnitude(w) x pricedFraction(outcomes_a(w))
```

| Term | Source |
| --- | --- |
| `TEF(w)` | the scenario's PERT range (manual, or the open-data catalogue's read for the risk scope's countries, sector and size: the employee count's class, else the classes a revenue band spans, else every class alike, and several countries mixed alike), one stratified column. It counts **attack campaigns** per year, not exposure |
| `share_a` | the sum of the admitted actors' shares of the class |
| `magnitude(w)` | the sum of one stratified PERT column per loss driver |
| `outcomes_a(w)` | `blocked`, `evicted`, `impactDetected`, `impactUndetected`, summing to 1: the mixture of the paths an attack takes after the door, below |
| `pricedFraction` | `evicted x RESPONSE_COST_FRACTION + impactDetected x DETECTED_MAGNITUDE_FACTOR + impactUndetected` |

The vulnerability is `impactDetected + impactUndetected`: the probability that one attack
lands an impact. `LEF = TEF x vulnerability`. `ALE` is therefore TEF x vulnerability x magnitude
only when every impact is undetected; the price fractions are what make a detected impact and an
eviction cheaper.

**The outcomes are a mixture of paths.** After the door an attack takes one of three chains of
obstacles (section 4), and `mixAttackPaths` weights them:

```
outcomes_a(w) = (1 - g) x [direct part + long part] + g x [path around the door]
```

`g` is the share of the scenario outcome's attacks that bypass initial access, `blocked` is what the
other three leave. The same split is kept as four path shares summing to 1, `evaluateAttackRun`
returning them as `paths`:

| Share | Value |
| --- | --- |
| stopped at initial access | `(1 - g) x (1 - D_T - D_O)` |
| direct | `(1 - g) x D_T` |
| long | `(1 - g) x D_O` |
| without initial access | `g` |

`D_T` and `D_O` are the door's two clears (section 2). A run stores the shares mixed over actors like
`outcomes` (`crq_indicator_runs.path_share_stopped_at_initial_access`, `path_share_direct`,
`path_share_long`, `path_share_without_initial_access`), and `no_target` when no asset of the scope
is linked to a primary asset of the scenario.

**A world draws only what holds for a whole year, nothing about the attack.** It fixes the TEF, the
loss magnitudes, which CVE exploits circulate, which asset families hold an unknown flaw, how many
assets each kind declared as a range counts (section 3), the uniforms that decide sabotage
knockouts, the year a quantum computer able to decrypt today's key exchange arrives, and, for a
measured control a test reached, what its tests did not prove (section 4). A control reads its declared strength and coverage
in every world, audited by OpenAEV's results on a technique they tested (section 4), and the reaction time is read as a probability (section 4): an
incident's own variability drawn per world would leave the mean where it is and widen the spread,
since a world prices the expected loss of its year, linear in the campaigns. Every attacker is
evaluated inside every world, so a cross-attacker comparison and every what-if are paired
differences with no simulation noise. The number of worlds is capped by `MAX_CRQ_ITERATIONS` and
the run seed is the risk scenario id.

**The decryption arrival is drawn, and read by the harvest outcome alone.** `decryptionArrivalYear`, keyed
`decryption-arrival`, inverts the default distribution of `decryption-horizon.ts`: the Global Risk
Institute's Quantum Threat Timeline Report 2025, whose experts' raw answers at 5, 10, 15, 20 and 30
years are averaged at the top and at the bottom of each likelihood bin, each timeframe reading the
middle of the two, linear between timeframes from the survey year (2025). The share past 30 years
(about 13 %), "more than 30 years, if ever" in the survey, names no year and reads `Infinity`. A
primary asset's `sensitivity_lifetime_years` (1 to 100 whole years) is the figure it is compared with,
by Encrypted Data Exfiltration only, in its loss and in its decrypt-later step (section 4, **The harvest
step**). `worldDrawAt` hands it to the evaluation as `decryptionArrivalYear`; every other outcome
prices every world as before.

**Every draw is keyed by id, never by position.** Each quantity owns a shuffled permutation of the
`N` cell centres of the unit interval, seeded by `deriveSeed(seed, key)`; world `i` reads cell `i`.
The key names what is drawn (a control's capability and obstacle for a knockout, a CVE's row id, a family, a declared kind), see
`buildAttackRunWorlds`. This gives exact marginals (the share of worlds where a CVE's exploit
circulates is exactly its threat) and shared worlds: removing a control or a CVE from the run shifts no other draw, so a
baseline and a what-if differ by the perturbation alone. Anything new that needs a draw gets its
own keyed column in `buildAttackRunWorlds`; a draw taken from a shared stream or by iteration order
breaks this, and with it every what-if.

**One attacker per actor class** (`resolveAttackRunInputs`): the class's repertoire is the pool of
its actors' parent techniques that are playable on the estate and contestable by the catalogue (plus the techniques of the path around the
door, which the catalogue does not narrow, section 4), and
each technique's `prevalence` is the share of the class's actor weight holding it. Capability, stealth, patience and attack-run days come from the class
preset (`ACTOR_CLASS_PRESETS`, `ATTACK_RUN_DAYS_BY_CLASS`), never per actor. An actor's class is the
one its producer states, which only the Default Threats file does, else the one its STIX labels and
resource level give (`deriveActorClass`), else `default`. A manual class (`actor_class_override`)
wins over all of them (`resolveEffectiveActorClass`), and a resync leaves it in place.

**The admitted actors are stored, never computed by the run.** The attacker mixture of an
(organization, attack outcome) pair, the admitted actors and their shares of the pair's targeting
profile, is written by the observed, daily job `attack-outcome-mixture-recompute`
(`recomputeAttackOutcomeMixtures`) into `attack_outcome_mixtures` and `attack_outcome_mixture_groups`
for every pair carrying a risk scenario, against the start of the UTC day (`mixtureClockOf`). The
job runs `getAttackerMixtureEvidenceByProfile` then `computeAttackerMixture` once per targeting
profile and keeps no selection rule of its own, and a pair whose result did not move is not
rewritten. Every reader takes the stored rows: the scenario page and the TTP tab
(`getMitreTechniquesForOutcome`, `getRepertoireTechniquesForOutcome`), the control links
(`getActiveTechniqueIdsByOrganization`), the engine, the price pass and the platform seed, which runs
the job's service method before it seeds simulations. The technique weights are not stored: they are
recomputed on read from the stored actors' repertoires (`linksOfMixture`). A pair with no stored row
answers `evidenceMode: 'mixture-pending'` when it carries a scenario and `'no-scenario'`, with the
outcome's curated techniques at their editorial levels, when it does not; the engine throws
`InputsNotReadyError` for a pending pair, so a `crq-simulation` waits in the queue for the mixture
job and prices the scenario in its own run, while the price pass lists the scenario among its
refusals and reprices it once the job has written the row. The scenario page holds its Run CRQ
meanwhile.

**An actor holds what the vendored ATT&CK plays.** A feed keeps citing the ids it was written
against, and a revoked id has no family and no control edge, so it would leave the repertoire. The
actors' techniques are read through `playedTechniquesOf` (`threat-analyses/played-techniques.ts`),
which reads a revoked technique as its `replaced_by_technique_id`, at the cited grain and before the
fold to the parent, since ATT&CK split some revoked parents across several new ones (T1562.001 to
T1685, T1562.004 to T1686). A revoked id with no successor stays as cited and leaves the run. The
scenario's controls list reads the same function, so a control priced on a successor has its row,
and the TTP tab weighs a revoked citation under the same successor (`techniqueSuccessorsOf`,
`mitre-attack/technique-successors.ts`). The tab applies the tenant's confidence gate, which the run
does not, so a citation under the gate counts in the run and not on the tab.

The threat list's technique counts, a CVE's actors' counts and the actor's page read the same
successors: T1070.001 plays T1685.005 and counts under T1685, no longer under its cited parent
T1070. The successor is keyed on the catalogue side, so a claim still joins on its own two indexed
columns: comparing the claim's successor would put an expression on the side no index serves.

**The actors a scenario admits come from a stored probability, not from its techniques.** The
offline outcome counter (`threat-analyses/outcome-counter/`) scores each actor at ingestion and
stores one probability per attack outcome (`threat_analysis_outcome_probabilities`). A default
threat the Default Threats file judges stores the judged probabilities instead, dated by
`outcome_judged_at`, and the counter fills only the outcomes the judgment leaves out. The counter
recompute leaves default threats to the connector's sync, which reloads the file on a new app
version. An actor weighs on an outcome only above 50 % on a record with enough evidence, by
`((p - 0.5) / 0.5)^2` (`effectiveOutcomeWeight`), and the weight is read in SQL, so no claim of the
tenant is read to select. The organization's targeting then only scales that weight: x2.5 for a
matching country and x4 for a matching sector, x10 for both (`computeTau`; `MAX_TAU` brings a
relevance back into [0, 1]), read for the selected actors alone. The actors the Relevant Threats tab
lists are exactly those the run draws from.

**The actors that harvest weigh the counter against a rule and an analyst's label.** The counter has a
Encrypted Data Exfiltration head (keyed `Harvest Now, Decrypt Later` in its model files), trained on MITRE ATT&CK alone with documented bulk collection of traffic
as the positive signal (`calibration.json`'s `notes`), but each ingestion stores that outcome's
probability through `harvestProbabilityOf` (`threat-analyses/harvest-admission.ts`): a judgment set's when it states one;
else `HARVEST_LABEL_PROBABILITY`, judged, when the threat carries the OpenCTI label `HARVEST_LABEL` or a
campaign attributed to it does (`judged_by_label`); else, for a state-sponsored actor whose Espionage
probability is above 50 % on a record with enough evidence and which uses one of
`HARVEST_COLLECTION_TECHNIQUES`, the larger of its Espionage probability and the counter's; else the
counter's. The head has no parent feature: a parent's percentages are read on the other outcomes only
(`OUTCOME_COUNTER_PARENT_OUTCOMES`). A judged row is its own evidence in
the selection, and the label leaves the threat's evidence flag, and so its other outcomes, to the
counter, which never reads the label. A campaign that gains or loses the label, or is retracted holding
it, has the threats it is attributed to ingested again by the mirror. The quantum-vulnerable
certificate labels of OpenCTI are not read: a certificate shows a signature, not the key exchange. The
Relevant Threats tab of a harvest scenario names the step behind each actor (`harvestAdmissionReason`,
read back from the stored row: an unjudged probability equal to the stored Espionage one is the rule's)
and every row its source kind, since an import and the OpenCTI mirror can each hold an actor of one name.

**A renders-unusable edge is a block for every outcome but the harvest, which weighs its duration.** The catalogue's edges carry a third
function, `renders_unusable`: the attack takes the data, which stays unreadable for the edge's
`unusableDuration`. An attacker who uses the data at once is stopped by any encryption, so every
reader but the harvest run takes an edge through `readEdgeFunction` (`controls/capability/edge-reading.ts`,
and its SQL twins in the repositories): a `classical` one reads as the `prevent` edge the catalogue
recorded before it had the effect (DIT and WIFI on sniffing and interposition, DAR on a stored copy taken without its key), and a
`beyond_quantum_horizon` one, a post-quantum layer's, is read by nobody, the run, the reach of
`CATALOGUE_CONTESTED_FAMILIES`, the technique screens and the finding score alike: a post-quantum
layer lowers no other outcome. Its control's Prevention lists it with a badge, and a tenant cannot
remove it (`isTechniqueInCatalogue` finds no read edge to remove). Encrypted Data Exfiltration records the data whether encryption leaves
it readable or not, so its capture reads no renders-unusable edge (`findAttackRunControlInputs` with
`rendersUnusableBlocks: false`, through `isBlockOrDetectEdge`): DIT and WIFI on T1040 and T1557, DAR on T1530, block
nothing there. The same read hands each control its renders-unusable edges on the repertoire's
techniques with their duration (`rendersUnusable`), which only the decrypt-later step reads (section 4);
a tenant's removal of a classical edge, shown everywhere else as a block, removes it there too. A
`prevent` edge the catalogue records beside them stays a block: DIT's on T1557 is the parent fold of
its T1557.001 block, relay prevented by signing, which is no encryption link.

**The obstacles** are derived, not written down: the walk table (`attack-walk.ts`) is walked from
the empty state to the terminal tactic of the outcome, and tactics granting the same fact pool into
one obstacle. An outcome whose objective no tactic fits ends on `HARVEST_STEP` instead, a pseudo-tactic
with its own rule (`HARVEST_STEP_RULE`, foothold required, nothing granted), outside the table: its
walk is the door then the harvest (section 4). For an Impact scenario (TA0040) the chain is `foothold` (the door), `credentials`,
`knowledge`, `deep_access`, then the terminal tactic. Five support functions (tooling, discretion,
sabotage, persistence, channel) each read the repertoire's techniques of one tactic.

## 2. Initial access: the door

The first obstacle is **one campaign over the whole risk scope**. It is not a per-asset step
weighted by exposure and criticality like the later ones, and the scenario's primary resources do
not weight it: it counts every asset of the scope, whatever its family. They only split what falls
(below).

**Which techniques.** The door plays the repertoire's techniques of tactic TA0001 for which
`isPlayedAtInitialAccess` holds, which excludes those with no asset a campaign can land on (the
last row of the table below). T1078 is among them, although the walk asks for held credentials
before it anywhere else (`TECHNIQUE_WALK_EXCEPTIONS` still applies at the other obstacles). One
attempt picks a technique by prevalence **normalised over the class's door techniques only**: it
never renormalises onto the techniques the estate happens to open, so an estate with no exposed
service resists T1190 campaigns instead of seeing them move onto phishing. A technique is in the
repertoire only when some family of the estate carries it and the catalogue can contest it there;
one outside that leaves the run. A class left with no door technique has an unplayable first
obstacle and never gets in.

**Where each technique applies**: `entryTechniqueApplies` in
`module/src/modules/attack-surfaces/entry-applicability.ts`, on the parent technique (`T1566.002`
follows `T1566`), crossed by callers with the technique families table.

| Technique | Applies to |
| --- | --- |
| T1190, T1133 | assets whose effective exposure is `internet_facing`; `unknown` follows the tenant setting `unknownExposureCountsAs` (default `internal`); any family the families table carries |
| T1566, T1189 | `host` workstations, laptops or with no subcategory; the `mobile_device` family; enabled `identity/user_account`; whatever the exposure. Never servers, VMs, hypervisors, thin clients, `generic_asset` |
| T1078 | enabled `identity` of subcategory `user_account`, `service_account` or `non_human_identity`; `cloud_resource/iam_principal` |
| T1091, T1200, T1669, T1195, T1199, T1659 | never |

An identity is disabled only when **every** observation that fills `is_enabled` says false; no
observation counts as enabled. T1190 and T1133 never apply to an `internal` asset: the setting only
decides for `unknown` ones.

**The rule is the same for T1566, but the door reads its cells differently.** An enabled
`identity/user_account` is a person, the one thing a phishing campaign needs; a device is where a
person's client-side flaws sit, so it opens phishing only through its primary user (below). T1189
keeps reading the devices as assets of the door.

**The same function gates the asset TTP tab.** `findingOpenings` in
`finding-score/technique-scores.ts` filters every TA0001 technique (`isInitialAccessTechnique`)
through it, so a technique the door cannot play on an asset is no cell on that asset's TTP tab, and
an internal workstation carries phishing and drive-by cells. One rule for the screen and the
engine; a second copy of it is a defect. Changing the unknown exposure setting moves both. Its
exposure test, `isEffectivelyExposed`, is also the one the path around the door reads (section 4).

An enabled user account carries no finding, so its T1566 cell is computed on read by
`susceptibilityCell`, with no stored row: the declared simulation rate while it is fresh (section 3),
else `PHISHING_CONSTANTS.defaultSusceptibility`, before any control, and it takes the technique over a
finding cell. A device keeps the cell its findings open.

**How an asset falls.** For a technique `t` other than T1566 (which leaves the per-asset path, see
**Phishing is carried by people** below), a family `f` and a world, with `LT` the share of
attempts the deployed prevent controls covering `(t, f)` let through (after any knockout the
obstacle applied) and `cap = coupleSuccessCap`:

| Case | Probability the asset falls to `t` |
| --- | --- |
| the world drew the family's **unknown flaw floor** | `min(cap, LT)`, for every asset of `f` the technique applies to; an asset with openings is counted here and never a second time |
| otherwise, the asset carries findings whose exploit circulates in this world | `min(cap, LT x [1 - PROD(1 - opening_c)])` over its drawn CVEs `c` that open `t` |
| otherwise | 0 |

- **The exploit is drawn once per CVE per world** against that CVE's threat: it circulates when
  `cveUniform < threat`. All findings and assets carrying the CVE see the same outcome. A CVE has
  one threat per run, the highest stored among its findings.
- **A finding's opening** on a technique is the CVSS access term times the worse of
  confidentiality and integrity, normalised so that a High on either is 1 (`entryImpact`).
  Availability gives no foothold. Exposure is not in it: exposure counts once, in the applicability
  above.
- **The unknown flaw floor** stands for the flaws no finding lists: per world and per family, the
  family holds one when `familyUniform < unknownFlawFloorScale x class capability`
  (`unknownFlawFloor`). It is the **only** place the class capability
  reaches the door, and one draw per family covers every door technique of that family. The floor is
  drawn per world like an exploit, so in a world that holds it the family is open to every campaign
  of the year: the mean is that of a per-campaign draw, the spread is wider.
- Per technique, `P_t = 1 - PROD_assets (1 - fall)`: **at least one asset falls**, computed in log
  space so thousands of assets keep their precision. Cost is linear in the openings plus families x
  techniques.
- The door clears with `SUM_t q_t x P_t`, `q_t` being the class's normalised prevalence; the
  evaluation computes it as the sum of two clears, `D_T + D_O` (below).

**Phishing is carried by people** (`engine/attack-run-phishing.ts`, `phishingPass`). A client-side
flaw does not make anyone open an email, so T1566 is read on the people of the scope, not on the
assets a flaw sits on: the enabled `identity/user_account` assets, and nothing else. A disabled
account, a group, a role, a shared mailbox or a service account is no person, and a host never stands
in for one: an estate with no enabled user account has no person, `DoorEstate.phishing` is null, T1566
clears nothing at the door however many workstations the estate holds, and its campaign sends no email:
nothing for detection to see, and no noise for the obstacles after the door. Its prevalence is not renormalised onto the other door techniques, as for any
technique the estate offers nothing to. `DoorEstate.phishing` holds the people, the
law's `CompiledPhishing` resolves their families once, and `doorClearOf` replaces the T1566 entry of
`doorPassByTechnique` with `phishingPass`; the rest of the door is untouched. A campaign sends
`n = min(people, campaign size of the class)` emails (`PHISHING_CAMPAIGN_BY_CLASS`, section 7), each to
one person, and a person acts on one email with

```
q = min(cap, L x s x [c x B_cred + (1 - c) x B_exec x ((1 - kappa) + kappa x o)])
```

- **`L`, `B_cred`, `B_exec`** are the let-through of the three stages, one per family:
  delivery (prevent edges on T1566, read on the people's family), credential (T1078, `identity`) and
  payload (T1204 and T1203), the techniques of `PHISHING_STAGE_TECHNIQUES` and their
  sub-techniques, whose prevent edges `findAttackRunControlInputs` reads whatever the repertoire plays.
  The payload stage is read per person, on the family of each of their paired devices, flawed or not
  (`cleanPersons` counts the people whose devices carry no flaw, by family): a person counts for the device
  that favours the attacker most, so UEM, which protects `mobile_device`, acts for a person whose device is a
  phone. A person with no paired device, and a person the door does not list, read the `host` family.
  A control acts at the first stage that holds one of its edges, in that order, so email filtering
  and awareness count once at delivery and are not applied again downstream. `L` is the one filter of the campaign, shared
  by all its recipients: the declared let-through, with no per-world draw of a novel campaign.
  Phishing-resistant MFA is IDP declared at L3, read through its T1078 edges: an edge on T1566 would
  credit the L1 push and OTP rungs too, which a relay defeats. The catalogue's own T1566 prevent edges of
  EDR, OSH, IDP, FRAUD and IDV are removed by the generator for that reason, each acting downstream of
  the email's delivery.
- **Anchors at the stage.** SEG (email security) at delivery and IDP (its multi-factor authentication) at the credential stage read
  `PHISHING_STAGE_ANCHORS` (section 7), a judged effectiveness per declared rung, in place of the shared rung
  scale `LAYER_BLOCK_RATE`, at that stage only. Coverage applies as for any control, the
  strength lever reads the next rung's anchor, and every other reading of the control (per-technique
  products, the obstacles after the door) and every other control (SAT, SWG, IGA, UEM) stays on the shared scale.
  The two controls' level descriptions, written in the defense catalogue converter, must keep naming the
  mechanism each rung's value stands for (SEG's filtering generations, IDP's MFA factor types), or the anchors
  are chosen again: `attack-run-phishing-anchor-labels.test.ts` pins them.
- **`s`**, the susceptibility without training, is `PHISHING_CONSTANTS.defaultSusceptibility` until
  the tenant declares a simulation rate (section 3). The declared rate is read as measured under the
  awareness declared now, so the law backs the training out, `s = min(1, rate / LT_training)`, and
  applies it again at delivery: at the declared posture the rate comes back, and the awareness levers
  keep their gain. `s` is fixed for the run: a what-if that moves awareness moves `L`, never `s`.
- **`c`** (`credentialShare`) splits the branches; **`kappa`** is the share of the payload branch that
  needs a client-side exploit on the person's device, and **`o`** the chance the device has one: 1 in
  a world that draws the unknown flaw floor of the device's family, else `1 - PROD(1 - opening)` over the
  device's T1566 openings whose exploit circulates, and 0 for a device with none. A person reads each of
  their devices on its own family's floor, openings and payload controls, and counts for the most favourable
  one; an unlisted person reads the `host` floor. A flaw on a device with no user is worth exactly 0 on
  phishing, and a flaw adds to it by `kappa x (1 - c)` of the payload branch at most.
- **Target and other.** A person is a target when their account is depended on by a primary asset of
  the scenario. Each group receives `n x group / people` of the emails, each landing at the group's
  mean `q`, closed in log space like the door; with no target, `other` is the whole campaign to the
  bit.

The three terms of the door then read as for any technique: `P_T(T1566)` and `P_O(T1566)` enter
`D_T` and `D_O` below.

**Targets and other assets.** A target is an asset of the scope linked by
`support_to_primary_links` to a primary asset of the scenario; every other asset is an other.
`doorPassByTechnique` returns `{ target, other }`, per technique `P_T(t)`, the chance that at least
one target falls, and `P_O(t)`, the chance that at least one other asset falls, each the formula
above over its own assets: the floor case splits `applicable[t][f]` by `targetApplicable[t][f]`, the
openings case reads `DoorAsset.target`. Assets fall independently within a world, so the two
recompose the whole door, and `doorClearOf` reads them as

```
D_T = SUM_t q_t x P_T(t)                      a campaign lands on a target
D_O = SUM_t q_t x (1 - P_T(t)) x P_O(t)       it lands only elsewhere
```

`D_T + D_O` is the whole door `SUM_t q_t x P_t`, and `clearByObstacle[0]` stays that sum. With no
target `P_T` is 0 and `D_O` is `SUM_t q_t x P_O(t)` to the bit, the whole door, which the product
form `1 - (1 - P_T)(1 - P_O)` would not keep (it rounds a pass of 1e-20 to 0).

**The door still does not single out the target for the attacker**: a campaign picks a technique by
prevalence and lands where it lands. The split only decides which path follows, `D_T` the direct one
and `D_O` the long one (section 4).

Because "at least one" over dozens of assets approaches 1, the door saturates fast: once a flaw sits
on many assets, strong controls barely move it. Controls bite at the door only while few assets are
open.

**What the door does not read**: the class capability (except through the floor, and the campaign size
of the class, which only phishing reads), the tooling
factor, the visits (`visitQuota`), the actors' exploited-CVE floor (`actorExploitedCveFloor`, which
only the later obstacles keep), the scenario group boost and, on its success side, the exposure and
criticality step weights. A door family that no group of the law holds reads no control at all (`LT = 1`).

**Detection at the door** keeps the per-group reading every obstacle has, with its own constant:
for a population-scoped technique (T1566 and its sub-techniques, T1189, T1195) the opportunities
are `min(populationDetectionCap, sqrt(assets x (1 - reached)))`, independent of `visitQuota`. For T1566
`assets` is the campaign size `n`, the emails a detector can see, not the assets of the group; on an
estate with no person it is 0 and the technique emits no signal. Only the success side of the door is the estate-wide law above; `reached`
in the detection term is still the group's ordinary success, capability included. The campaign's
noise is spread over the groups by their step weight at depth 0, exposure alone, so the unknown
exposure setting reaches the door's detection, never its success (section 4).

## 3. The data path behind the door

```
finding-score recompute -> entry_openings -> findEntryOpenings ----+
asset counts by (category, subcategory, exposure, enabled)         |
                                         -> findDoorEstateCounts --+-> buildDoorEstate -> DoorEstate -> engine
primary_user_of pairs, enabled user accounts -> findPrimaryUsers --+
```

- **`entry_openings`** (module `entry-openings`, schema only) holds one row per finding and entry
  technique: `opening` (above) and `threat` (the finding's stored threat factor), both before any
  control. It is written by the
  `finding-score` recompute, in the transaction that writes the scores, so it is fresh whenever the
  scores are and the observed job re-runs it when an input changes. A row exists for a finding
  with a parsable CVSS 2.0, 3.x or 4.0 vector, a positive opening and a technique the finding claims,
  its family carries and `entryTechniqueApplies` accepts **with an unknown exposure counted as
  internet-facing**, the widest reading of the setting: the table also holds the T1190 and T1133
  rows of unknown-exposure assets, whatever the tenant holds. A dismissed finding keeps its rows
  too, so dismissing or reopening it leaves the table untouched and wakes the price pass once, on
  `asset_evidence`, whose stored state the dismissal moves. Rows no longer
  produced are deleted at the end of the run, and an unchanged row is not rewritten, so a settled
  estate rings no doorbell. A finding without a row is no data, never a safe finding.
- **What the run reapplies.** The recompute may trail what the run reads, so `findEntryOpenings`
  reads the asset's subcategory and exposure beside each row, and the finding's stored state
  (`asset_evidence.current_state`; a dismissed finding is left out). `buildDoorEstate` then
  keeps a row only if its family carries the technique in the families table and
  `entryTechniqueApplies` accepts it under the setting the run holds, with the identity enabled as
  for any finding. The counts and the openings therefore read one setting, one
  exposure and one state, whatever the recompute has caught up with.
- **The `target` flag.** Both reads carry it, `findDoorEstateCounts(tenantId, estate,
  primaryAssetIds)` and `findEntryOpenings(tenantId, estate, primaryAssetIds)`. The counts split each
  (category, subcategory, exposure, enabled) tuple into a target row and an other row, `count` staying
  a count of assets. Both left-join `targetAssetsOf`, a `select distinct` of the linked assets, so an
  asset linked to two primary assets counts once. `buildDoorEstate` carries the flag into
  `DoorAsset.target` and `DoorEstate.targetApplicable` (the targets among `applicable`, never above
  it). A target no door technique applies to leaves no trace in the door, so `no_target` is read from
  the counts and enters the run's input fingerprint.
- **`findPrimaryUsers(tenantId, estate, primaryAssetIds)`** reads the pairs phishing files a device's
  flaws under: a `select distinct` of the `primary_user_of` relations whose `from` end is an enabled
  `identity/user_account`, both ends in the estate, with the account's `identityTarget` flag from
  `targetAssetsOf`. The enabled state comes from `enabledIdentitiesOf`
  (`supporting-assets/enabled-identities.ts`), the one definition shared with the finding score and the
  counts, so a disabled account is no person in any of them. `buildDoorEstate` counts the people on the
  counts' enabled `identity/user_account` rows, target apart, and on nothing else, files each device's
  T1566 openings under its primary users, dedups the pairs
  on `(identity, device)` and drops T1566 from `applicable` and from every `DoorAsset.openings`; the
  openings of a device with no user stay for T1189. A person paired only with devices that carry no
  flaw is counted in `cleanPersons`, by the families of those devices and target apart, within the
  people counts, so a device's family is read whether or not it is flawed.
- **The declared phishing simulation** is a pair in `crq_indicator_settings`,
  `phishing_failure_rate` in [0, 1] and `phishing_failure_measured_on`, given or cleared together
  (two CHECK constraints, the service and the router enforce it, the date is not after today in UTC).
  The rules live once in `crq-indicator-settings/phishing-declaration.ts`, which the front form imports
  too. The rate is fresh while its campaign is within `measuredValidityDays`, the validity window of a
  measured result, counted in whole UTC days (`freshPhishingFailureRate`): past it the default stands
  in, and with the window off the rate counts however old. The run reads the fresh rate as
  `AttackRunLawInputs.phishing.declaredSusceptibility` and the TTP cell as the susceptibility of an
  account (`susceptibilityCell`, `expired` when a declaration gave way), so it enters the input
  fingerprint and a change reprices the scenarios. Expiry itself changes no table: a scenario reprices
  on the next run that reads it.
- **A CVE is read by its row id, never from the `cve` catalogue.** The threat travels in
  `entry_openings`, and the price pass wakes on every table the run reads: a join on `cve` for the
  CVE's name would reprice every scenario on each EPSS, NVD or CISA sync, for a figure that only
  moves once the recompute rewrites `entry_openings`. The draw and `crq_cve_what_if_results` both
  key on `cve.id`.
- **Why a separate table and module.** `asset_technique_scores` cannot serve: it bakes the threat
  in, combines C, I and A, keeps only the worst finding per cell and rounds to an integer. The
  engine must never read a score that already carries controls (it models them itself), and
  `crq-indicators/finding-score-isolation.test.ts` forbids any mention of `finding-score`,
  `finding_scores` or `asset_technique_scores` in the engine's sources. A neutral module is how the
  threat reaches the engine without breaking that guard. Keeping every finding (the engine needs
  each CVE's own exploit draw) is why the table is per finding and not per cell.
- **`buildDoorEstate`** (`crq-indicators/attack-run-door-estate.ts`) is pure and order-independent:
  techniques, families, CVEs and assets are sorted and the reductions are integer sums and maxima.
  Sub-techniques fold to their parent (keeping an asset's strongest opening per CVE), and a family
  or an opening counts for a technique only when the families table carries it and
  `entryTechniqueApplies` accepts it. It does not apply the catalogue's `uncontestableByCatalogue` exclusion: a family no control can
  contest still falls, with nothing held back. One door per run, shared by every attacker.
- **The threat is shared with the finding score.** `threatFactor` (`finding-score/engine.ts`) is the
  highest floor among the signals received (the base `SILENT_FLAW_THREAT`, a citation by an active
  threat, the EPSS probability, a CISA listing; floors in `finding-score/constants.ts`), lifted by a
  third of the distance to 1 when two independent families agree, damped by CVSS attack complexity
  and never below the base.
  **Listed means CISA dated it.** `isCisaListed` and `cisaListedSql` (`cve/cisa-listing.ts`) read
  `kev_updated_at is not null` and are the only definition; every reader (score, dashboard, CVE
  catalogue, finding rows, the unique findings list, the scenario Findings tab) goes through them.
  The `kev` flag is not read: connectors also set it for "an exploit is available".
- **The tenant setting `unknownExposureCountsAs`** (`crq_indicator_settings`, `internal` or
  `internet_facing`) is read by the recompute for the TTP cells, by the run for the
  `buildDoorEstate` counts and openings, by the law for the step weights, the door's detection
  included, and the path around the door (section 4), and by the finding score, which gives an unknown-exposure
  asset the weight of that exposure, in the reachability and in the families' shares, and the
  techniques the topology rule gives that exposure, in the score, its explanation, the TTP cells, a
  unique CVE finding's techniques and the technique filter of the findings list.
  `entry_openings` does not depend on it: it is written under the widest reading and the run narrows
  it. It is the single lever for assets whose exposure nobody declared.
- **The tenant setting `unknownCriticalityCountsAs`** (`crq_indicator_settings`, a criticality
  band, `low` by default) is read by the finding score, which weighs an unknown-criticality asset as
  that band, and by the law for the step weights (section 4). It is the single lever for assets
  whose criticality nobody declared. The engine holds no value of its own for an unknown exposure or
  criticality: `EXPOSURE_SCALARS` and `CRITICALITY_SCALARS` have no `unknown` entry, and the law
  reads the setting before it reads a scalar.
- **The declared estate completes the measured one** (module `declared-estate`), and is the one
  place a scope's numbers of assets live: the financial questionnaire asks none. A risk scope
  answers, per kind of asset (twelve kinds grouping the categories, `host` and `identity` split by
  subcategory, `DECLARED_ESTATE_KINDS`), a low and a high bound and, for the kinds that can be
  exposed, whether at least one is reachable from the Internet. `completeDeclaredEstate`
  (`crq-indicators/declared-estate-completion.ts`, pure) measures each kind on the door's counts,
  every family included, with `declaredEstateKindOf` (a host with no subcategory is a workstation,
  a disabled account no person, groups, roles, shared mailboxes and `generic_asset` no kind), and
  adds the virtual assets the low bound asks beyond them: `internal`, of unknown criticality, never a
  target, with the kind's `virtualSubcategory` so the applicability rule reads them as real ones (a
  virtual person is an enabled `identity/user_account`, which phishing counts). A "yes" with no real
  asset of the kind effectively exposed makes one of them `internet_facing`, or adds one when the
  measure already reaches the low bound. `resolveAttackRunInputs` adds them to the estate counts,
  restricted to the walked families as the measured ones are, and to the door's counts, so a family
  only declared makes its techniques playable, and virtual assets matched by no scenario group can
  turn the group boost on in a scope whose real assets all were. `estateAssetCount` and
  `unscannedAssetCount` stay the real assets: the virtual ones are reported apart
  (`reach.declared`, stored as `crq_indicator_runs.declared_asset_count` and
  `declared_asset_share`). A closed scope that maps no asset is priced when it declares something.
  A scope with no answer adds nothing and leaves `reach` without the `declared` key, so its run and
  its digest are what they were. The run reads the answers through
  the declared estate service, which the price pass then observes, without the `users` join the
  screens make. The screens compare each kind's measure with its bounds
  (`getDeclaredEstateComparison`, `declared-estate/comparison.ts`) counting through the same
  `declaredEstateKindOf` and enabled test over the estate the run resolves, so a kind measured below
  its low bound is exactly one the completion adds virtual assets to in every world.
- **Each world draws a declared range again.** A kind whose high bound passes both its low bound and
  what it already holds (its measured assets and the exposed virtual one a "yes" adds) is a drawn
  kind (`DeclaredEstateCompletion.kinds`, `AttackRunDeclaredKind`), with its own keyed column
  `declared:<kind>`. A world reads it uniform on a log scale between the bounds, a range starting at 0
  uniformly, rounded to an integer (`declaredVirtualCount`), and the kind's internal virtual assets are
  the draw less what it holds, never below zero: each world takes the larger of the draw and the
  measure, and the exposed virtual asset stays outside the draw. The compiled inputs hold every drawn
  kind at its low bound, the completion keeping its internal row even at a count of 0 so its family
  stays in the estate: the unmatched plain group of `(family, internal, unknown)` names it
  (`AttackRunGroup.declaredKinds`, the per-CVE groups alike), and the door names the techniques whose
  `applicable` row counts it and whether it is people (`DoorEstate.declared`). `refreshWorld` moves
  them by the world's draw (`refreshCounts`, keyed on the draw's identity): the groups' assets, the
  door's rows and people on a copy of the law's, and the phishing campaign size. Only an obstacle
  holding such a group (`CompiledObstacle.varies`) recomputes its shares per world, from each group's
  step weight per asset, and leaves out a group the world draws empty; the others keep their compiled
  shares. An exact number, or a range the measure already fills, is no drawn kind, so its run is the
  one the low bound always gave, bit for bit.
- **The declared workstations and servers also price two losses**, incident response (D1.1) and
  restoration (D2.1), outside the engine (`deriveSystemsInScope`, `loss-drivers`). Each driver
  prices its amount at the low bound, the middle and the high bound: minimum = amount(low) × the
  low spread ratio, likely = amount(middle), maximum = amount(high) × the high ratio, so an exact
  number gives one amount and a range widens the triplet. The middle is read on a log scale (1,001
  to 5,000 gives 2,237), a range starting at 0 linearly. An undeclared side keeps its proxy
  (headcount × 0.9 workstations, servers by size class), and the low-confidence flag stays until
  both sides are declared, however wide. The "answers changed" notice reads `lossAnswersVersion`
  (`financial-profiles/answers-version.ts`): the latest of the profile's date and the two kinds'
  rows and journal, so a change to another kind never raises it. With no financial profile nothing
  is derived.

## 4. After the door

**Three chains, all cut from the full walk.** The walk of section 1 gives the full chain; the paths
an attack takes after the door are:

| Chain | Obstacles | Door clears at | Played |
| --- | --- | --- | --- |
| long | the full walk | `D_O` | always |
| direct | the door, then the resource-touching obstacles (`resourceTouching`: gathered data then exfiltration, or the Impact tactic alone) | `D_T` | when `D_T > 0` |
| around the door | the terminal obstacle alone, its techniques restricted to the path's | none | when `g > 0` |

A direct chain equal to the full walk is not played twice: `chains.direct` is null and the long chain
takes the whole door. Each chain is folded by `foldChain` with **its own detection accumulator and
its own length for `remainingHours`**, so a shorter chain leaves each obstacle a larger share of the
attack run's time. The door is evaluated once, and every chain through it starts from the same
emission and detection, the campaign's noise. A short chain reads each obstacle's knockout uniform
by its index in the full chain, never by its position in the short one.

There is **no fall-back**: a direct path that fails does not replay the long chain, which the
mixture formula of section 1 already says. A scenario with no target has `D_T = 0`, so no direct
path: every campaign that lands takes the long chain, and the run stores `no_target`. No path
reaches the target through an account already held (a mailbox, a SaaS, a cloud console): the estate
records no entitlement on the target.

**The path around the door** is data of the outcome, `PATHS_WITHOUT_INITIAL_ACCESS` in
`attack-outcomes/data/attack-paths-data.ts`, read by the service per catalogue outcome:

| Outcome | Path | `g` | Techniques | Why |
| --- | --- | --- | --- | --- |
| Service Disruption | `outside_perimeter` | 1 | T1498, T1499 | its TEF counts DDoS incidents, which need no foothold |
| Financial Fraud & Funds Theft | `access_held_or_outside_perimeter` | 0.05 | T1657 | a floor: the cases that start from a spoofed domain or an insider |

Any other outcome sends no attack around the door. The step plays the path's techniques the
terminal tactic admits and some family the surface admits holds (`pathFamilies`), **not narrowed by
the catalogue's reach**: an outcome opens this path, no control inventory closes it. Among them the
class's held techniques play at their prevalence; when it holds none, the shares are equal. A
technique at prevalence 0 is played on no other chain: only the path around the door plays it, and
it keeps its technique what-if row and its place in the run's technique count while that path plays
it (`playedTechniques`); one no chain plays has neither. The chain has one obstacle, so no anchoring and an eviction of 0:
nothing is left to react in. At a share of 1 the door, the long and the direct chains weigh 0 and
are not folded: the evaluation keeps the door's clear and the path shares, and the fields of the
long chain alone read 0.

**The harvest step.** Encrypted Data Exfiltration, the outcome the harvest now, decrypt later method leads to, declares no terminal tactic: its terminal step
(`terminalStep` in `attack-outcomes-data.ts`, stored as `harvest` in `attack_outcomes.terminal_tactic`)
is a set of techniques whatever their tactic, T1040, T1557, T1020.001, T1530, T1039, T1602, T1599,
T1600 and T1689, played at the parent grain the engine prices (T1020 for T1020.001). No tactic fits
them all, and the decryption is no technique: it happens off the estate. Its walk is two obstacles,
the door then `harvest`, so an attack reaches it from a foothold, with no lateral movement and no
gathered data; the direct chain equals the long one. The step:

- plays the set's techniques the class holds at their prevalence, the whole set at equal shares when
  it holds none, on the families the surface admits, not narrowed by the catalogue, like the path
  around the door (`stepTechniques`, `pathFamilies`); its noise is the loudest of each technique's own
  tactics;
- plays only on the groups the scenario matches, and for this outcome a matched asset is one linked to
  a primary asset of the scenario under a harvest target role, never `unknown` alone (`targetLinkRoles`
  of `harvestEntryOf`, read by the scenario group counts and the CVE claims alike). A scenario with none
  names `harvest` among its unplayable obstacles;
- **from a foothold, captures traffic alone.** An intruder reading data in clear is Espionage, so the
  harvest adds risk only where clear text is out of reach: mirrored traffic, encrypted backups and
  storage. The model cannot tell an encrypted store from a clear one, so on the door chain (any or a
  chosen initial access) and already inside, the step plays only the traffic captures of the set
  (`TRAFFIC_CAPTURE_TECHNIQUES`: T1040, T1557, T1020) on the assets linked `transmits`
  (`INSIDE_HARVEST_TARGET_LINK_ROLES`). Outside the perimeter and with the access assumed, the step plays
  the whole set on the assets linked `transmits` or `stores` (`HARVEST_TARGET_LINK_ROLES`). An entry
  whose step keeps no technique refuses the run;
- is contested like any obstacle after the door, the renders-unusable edges apart (section 1);
- is followed by the decrypt-later step, below.

The scenario chooses its entry path and its framing (`risk_scenarios.entry_path`, `framing` and, for a
chosen initial access, `initial_access_technique_external_id`), which only an outcome ending on a
harvest reads (`harvestEntryOf`, `crq-indicators/harvest-entry.ts`). An outcome offers the choice by
declaring it (`scenarioProposals` of its catalogue entry), and the service refuses a choice away from
the defaults for an outcome that does not (`ScenarioProposalRefusedError`). A chosen initial access is
one the door plays (`PLAYED_INITIAL_ACCESS_TECHNIQUES`). Assuming the access sets the scenario's TEF by
hand, from the estimate it had, since it then counts captures rather than campaigns; any change of the
entry reprices the scenario.

A harvest that succeeds is never detected, so no incident count measures this outcome and the TEF
catalogue has no row for it. It borrows the frequency of Espionage (`frequencyBorrowedFrom` of its
catalogue entry, `frequencyCatalogOutcomeId`): the auto estimate reads the risk scope's Espionage row,
and the hand-set TEF above starts from it. A catalogue that measures no Espionage leaves the scenario
nothing to suggest (`TefSuggestionUnavailableError`): it cannot return to auto, a switch to manual
leaves the TEF empty, and an auto scenario runs unpriced until one is entered. `getTefSuggestion` tells
the scenario's TEF card which outcome it reads and why.

| Choice | Engine |
| --- | --- |
| any initial access (default), full chain (default) | the door, then the step capturing traffic, then decrypt later |
| a chosen initial access | the door plays that technique alone, at the parent grain, held by the class or not (`doorTechniqueExternalIds`), then the step capturing traffic |
| already inside | `already_inside`, share 1, `held_foothold`: the step capturing traffic alone, with the visits of an obstacle after the door, contested |
| outside the perimeter | `outside_perimeter`, share 1, `uncontested`: the traffic is recorded on the wire, so the capture succeeds, unseen, whenever a target is internet-facing (an unknown exposure by the tenant setting) or a third-party endpoint receives the data (`getThirdPartyEndpointsOfPrimaryAsset`, `transmits` or `stores`, counted as `endpointsOutsideEstate`), and no control contests it |
| access to the traffic assumed, whatever the entry path | `access_assumed`, share 1, `given`: the capture succeeds, unseen, whatever the estate holds, and decrypt later is the only step played |

The path key `outside_perimeter` asks an exposed group of every technique it plays, which is what
T1498 and T1499 already asked, so Service Disruption is unchanged. Every row ends on the decrypt-later
step.

**Decrypt later is the last step of a harvest, on the likelihood.** A successful harvest is a
decryption: data that stays unreadable is a failed attack, not a cheaper one, so the step moves the
vulnerability, not the loss amount, which would leave the likelihood still whatever the post-quantum
effort. It happens off the estate and plays no technique. A renders-unusable edge protects the data in
a world when its protection lasts beyond the end of the data's sensitivity (`outlastsSensitivity`,
`crq-indicators/engine/decrypt-later.ts`): a `classical` one holds until the world's drawn arrival, so
it counts only where `decryptedWhileSensitive` is false (the data's value ends first, or the arrival
never comes), a `beyond_quantum_horizon` one in every world. The step is contested like any step, each
counted defense leaving `1 - θ x c` of what its technique took readable, a control and its layers
being one defense on a technique (below):

```
decrypted = 1 - SUM_t share_t x (1 - PROD_{defenses d on t} (1 - MAX_{edges of d on t counted in the world} θ x c))
```

`share_t` is the capture's choice of technique `t`: the obstacle's techniques at the class's
prevalence, or, when the capture has no group of the estate to play on (given, or taken on a
third party's endpoint), the step's techniques the class holds, all of them when it holds none. An edge is
read whatever the families its control protects, since a measured control's coverage is already
counted on the scenario's own data carriers. The compiled step is `CompiledDecryptLater`
(`decryptLater` of the law, `throughDoor` for the long and direct chains, `aroundDoor` for the path
around the door); `evaluate` reads it from the world's control states after each chain is folded and
before `mixAttackPaths`, moving `(1 - decrypted)` of the impacts to `blocked` (`afterDecryptLater`) and
leaving the evictions, which came before the capture. A technique no edge contests leaves its share
whole, so a step with nothing to read answers 1 exactly and the chain's outcomes are returned as they
were. A control whose only edges the step reads reaches the run (`contested`), so its levers, plans
and baskets are priced; a what-if on it replays every obstacle from the baseline, since none plays one
of its techniques. No knockout applies: sabotage on the estate does not undo an encryption already
recorded.

**Encryption is two controls, each with its post-quantum layer.** A layer is a catalogue row with a
parent control (`control_capabilities.parent_id`, one level only, `isLayer` in
`controls/capability/layers.ts`). It keeps its own edges, rung labels, assessment, scope overrides and
measured coverage, so the run reads it as any control, keyed by its own row and external id:
`DIT-PQC` (layer of `DIT`, data in transit encryption) carries the traffic links, `DAR-PQC` (layer of
`DAR`, data at rest encryption) the links of a stored copy taken without its key (T1530, T1537 and
T1578 on storage, databases and compute, T1567 on exported backups), each at its own posture. `DAR`
itself renders that copy unusable for a classical duration on T1530, T1537 and T1578, and keeps its
blocks where the attacker acts on the live system, which decrypts for him. Lists and counts of
controls leave layers out; every screen naming one beside other controls labels it with its control
(`controlLabel`, "DIT · Post-Quantum Key Exchange").

**A layer reads within its control.** A layer is a part of its control's device, not a device of its
own, so three rules tie it to its control. They read `parent_id` alone, never a layer's id:
`findAttackRunControlInputs` hands every layer of the run its control's scope posture (`parent`),
whether or not the run reads the control.

- **Its declared coverage counts at most at its control's.** A hybrid key exchange only exists inside
  a TLS session, so the layer's declared part reads `min(c_layer, c_control)`, and a control at `L0`
  or at coverage 0 closes it (`layerCoverageCap`, `controls/capability/layers.ts`). The cap is on
  coverage, never on strength. A measured pass still counts as protected: the check saw the session,
  hence the control, on that asset. For a measured layer the cap therefore reaches the declared part
  of its score alone, `d = min(coefficient(bucket), cap)` in the per-asset score below, and
  `getScenarioMeasuredControls` serves that coefficient as `declaredCoverage`, with `cappedByControl`
  when the cap binds. A lever on the layer stops at the cap (its coverage lever there reads
  `already-maximal`); a lever on the control leaves the layer's cap where it was, since a lever moves
  one control; a plan or a basket moving the control moves its layers' cap to the control's target,
  moved layer or not (`planPasses`, `engine-run.ts`).
- **A control and its layers on one technique are one defense.** On one asset the classical and the
  hybrid exchange are the same session, so where the decrypt-later step counts links of both on a
  technique in a world, it reads the best of them, `1 - max(θ x c)`, never their product. The links of
  distinct controls still multiply, and a layer whose control the run does not read stands alone.
- **A knockout of a control takes its layers down in the same world.** A layer is impaired by every
  technique that takes its control down and reads its control's knockout draw
  (`knockout:<obstacle>:<control>`), so its knockout is never less likely than its control's, on the
  same uniform: whenever the control falls, the layer falls. No figure moves through it today: the
  post-quantum layers act in the decrypt-later step alone, where no knockout applies.

A run whose controls carry no `parent` reads exactly as before, the same inputs, draws and figures, so
an outcome where no layer plays never moves with these rules.

With the levels of `DIT-PQC` (`Hybrid offered, classical fallback accepted` at `L1`, `classical
fallback limited to listed legacy clients` at `L2`, `Hybrid enforced` at `L3`, named by its rung
labels) and its measured coverage, raising either lowers a harvest's likelihood in every world, up to
the coverage `DIT` declares. A classical edge lowers it only in worlds that already price no loss, so a
lever on `DIT` never moves the ALE, while the declaration of `DIT` does, through the cap of its layer.

**The loss of a harvest is all or nothing per world.** The run hands the engine `decryptLater`: the
harvest year, the UTC year of the run, and the scenario's sensitivity lifetime, the longest of its
primary assets', none (sensitive forever) when one of them sets none or it names none. A world whose
drawn arrival comes before the harvest year plus that lifetime (`decryptedWhileSensitive`) prices its
loss in full; any other world, and a world whose arrival never comes, prices 0:
its magnitude is set to 0, so the ALE, the what-ifs and the annual loss read it. The vulnerability and
the LEF count the decryptions the decrypt-later step leaves, whatever the arrival. The scenario's own lifetime and horizon fields of the
earlier scaling are not read for this outcome. The run stores the share of its worlds that price the
loss (`crq_indicator_runs.decrypted_while_sensitive_share`, null for any other outcome), which the
scenario's overview shows beside the loss: the post-quantum layers move the likelihood, never
that share.

**The loss counts in the year of the capture, never again in the year of the decryption.** The loss
event of Encrypted Data Exfiltration is this year's capture that will be decrypted while the data is
still sensitive. Its loss belongs to the year of the capture, whenever it materializes, and is not
discounted: an annual loss exposure is not a cash flow. The decryption year counts no loss of its own,
or one capture would be priced twice. When that loss is expected is told beside the amount, which it
never moves: over the worlds pricing the loss, the run stores the calendar year of the arrival at its
10th, 50th and 90th percentiles (`lossYear` of the result, `crq_indicator_runs.loss_year_p10`, `_p50`
and `_p90`, null for any other outcome and when no world prices the loss), and the overview shows it
under the scenario's annual loss exposure as "Loss expected around 2039 (2034 to 2045)".

**One attempt, "at least one exposed asset falls", and the door's exposure rule.** The TEF counts
campaigns and a campaign has no door to retry, so this obstacle is one attempt and clears like the
door, when at least one exposed asset falls:

```
clear = 1 - PROD_g (1 - pass_g)^(assets_g x w_g)      w_g = 1 matched by the scenario, 1 / SCENARIO_GROUP_BOOST_G otherwise
```

`pass_g` is the group's choice-weighted success of one attempt, computed in log space like the door.
A population-scoped technique already reaches its whole group in one move, so it counts once for the
group (`(1 - pass)^w_g`), not once per asset again. The weight is fixed, with or without a matched
group: renormalising it on the targets present would let exposing a target lower the vulnerability. Exposing
one more group can therefore only raise the clear, and a better defended group never dilutes a weaker
one; spreading load is the `DDOS` capability's job (prevent on T1498 and T1499), never the asset
count. The detection side keeps its weighted reading. The long and direct chains keep
`1 - (1 - pass)^visits` with `visits = min(visitQuota, assets)`.

The noticed share of the impacts on this chain is the detect posture itself,
`undetected = reachedUnseen / reach x (1 - detectPosture)`, and not the post-detection term below,
whose `postDetectionRate` was fitted for a stealthy intrusion found later and caps at 66 %: with no
monitoring an outage is noticed late by its users and priced in full, with full monitoring it is
noticed.

T1498 and T1499 are floods launched at an exposed service,
so they play only on groups whose effective exposure is internet-facing, `unknown` following the
tenant setting `unknownExposureCountsAs`, which the law is always handed, by the door's own
test, `isEffectivelyExposed`; `needsExposureOutsidePerimeter` names these techniques, both in
`attack-surfaces/entry-applicability.ts`. T1657 asks nothing of the exposure, like T1566. An outcome
whose path has no eligible exposed group is unplayable and clears 0: the setting's consequence, not a
defect. The run names it among its unplayable obstacles by the path's own key (`outside_perimeter`,
`access_held_or_outside_perimeter`) when its share is above 0, never by the terminal tactic, which
the long chain's last obstacle already carries. At a share of 1 the run names no obstacle of the
long chain, which no attack plays. The setting enters the law inputs, so a change of it
reprices through the run's input fingerprint.

The later obstacles keep the per-group law. For an obstacle, a group (family, exposure, criticality
weighted by depth, an unknown exposure or criticality read as its tenant setting,
`unknownExposureCountsAs` and `unknownCriticalityCountsAs`), and a technique: success is
`clamp(capability x prevented x toolFactor, 0, coupleSuccessCap)`, raised toward
`actorExploitedCveFloor` for the share of actors citing a CVE the group carries in an applicable
finding (`findActorCveClaimsOnAssets` reads the stored state, as the door does). The floor holds in
every world, not drawn: an actor citing a CVE is known to exploit it, whatever the circulation of
the exploit the draw measures. The reference groups carry that mask and nothing else: the CVE
what-if reads the estate as its dismissal leaves it (section 5). The group's pass is the
prevalence-weighted sum, a population-scoped technique reaches its whole group with
`1 - (1 - p)^assets`, and the obstacle clears with `1 - (1 - pass)^visits`,
`visits = min(visitQuota, assets)` (the path around the door clears by its own law, above).

**The step weights are shares, and an unknown reads the setting.** Where an obstacle spreads the
attacker over groups, a group weighs `assets x exposure scalar ^ (1 - depth) x criticality scalar ^
depth` (`stepWeight`, times `resourceStepWeight` on the resource-touching steps), divided by the
sum over the groups eligible at that obstacle: `weightShare`, summing to 1. An unknown exposure
or criticality has no scalar of its own: the group is read as the exposure `unknownExposureCountsAs`
counts it as (`countedExposure`) and the criticality `unknownCriticalityCountsAs` names
(`countedCriticality`, `supporting-assets/constants.ts`, which the finding score reads too), so the
weight routes the attack and carries no caution of the engine's. Both settings are required inputs of
the law and of the run, so a caller that forgets one does not compile instead of reading a default. The shares are normalised per
obstacle, so an estate whose groups are all unknown does not move when a setting changes: only the
split between unknown and declared groups does, at the obstacles where both are eligible. With
the defaults (`internal`, `low`) an unknown group weighs as a declared internal, low-criticality
one, the reading the finding score and the door already have.

**A control acts with efficacy `θ x c` at every attempt, in every world**: its declared
strength (the anchor of its rung at its own phishing stage, section 2) and coverage, at the door as after it, with no spread drawn around them (a measured control's unproven share aside, below): the
run is not linear in strength (several visits, one success suffices), so a width nobody declares
would move the risk on its own. Coverage is the share of the assets the control
protects, never the chance it exists: folding it in equals an independent presence per asset, exact
for attempts on distinct assets, so a partly covered estate offers the attacker its uncovered
machines on every visit. A control is present when its coverage is positive; one declared at
coverage 0 is absent and contributes nothing. The confidence a tenant's derivation carries on the strength or the coverage is not read.

**A technique OpenAEV tested audits the declaration.** OpenAEV tests whether a host is protected
against a technique, which an absent control and a present one letting it through answer alike, so
its rate `T` estimates `D = θ x c` itself and never multiplies it. Per (control, function, technique)
of the scenario's risk scope, `control_technique_test_results` (module `control-validation`) holds
`T`, its tests and held tests (`T` = held / tests), the hosts tested `n` and the scope's hosts `N`,
and the engine reads

```
efficacy = min(D, (1 - α) x D + α x T) = D - α x max(0, D - T)       α = n / N
```

(`testedEfficacy`, `controls/capability/tested-efficacy.ts`). The declaration is the ceiling: a test
validates a promise and cannot create coverage nobody declared, so a rate at or above `D` keeps it,
and a rate below pulls it down as far as the scope was tested. `E <= D` keeps every product
divisible. The law compiles the results per control (`testedPrevent`, `testedDetect` keyed by
repertoire technique, and `testedStage` for the phishing stage, every technique of the stage the
control has an edge under and was tested on, of which the stage reads the weakest efficacy
(`lowestTestedEfficacy`): a failure on any technique the stage models is one it lets through), and
`applyControl` multiplies one efficacy per technique into every
family the control protects: the world's state still carries the declaration, so a lever, a plan move
or a basket moves `D` and the audited value follows with the same `T`, `n` and `N` (in full where
`D <= T`, for `1 - α` of its size above). An estate-grain read (`estateProduct`: the sabotage
establishment and the anchoring) reads the same per-technique value. No row, `N = 0` or a declaration
at 0 reads the declaration exactly, and a control at no coverage stays absent. The phishing
training's back-out reads the audited delivery efficacy too, so the declared simulation rate still
comes back at the declared posture.

**A finding counts against a control through the mapping of its definition.** The controls a finding
lowers or measures are the rows of `finding_definition_mappings` its definition carries
(`decidingMappingRow`, `control-points/check-runs.ts`), read as `apply_mapping_rules()` wrote them from
the definition's open observations alone: the effects a source's message asserts
(`asset_evidence_source_effects`) and the values the tenant's enabled mapping rules added to the
observation when its message entered (`observation_rule_effects`, `matchMappingRules`), each with its
rule's id and name. A rule reads the message and its sender, never another observation; an observation
a `replace` rule entered on asserts its source's values for nothing. Creating, editing, disabling or
deleting a rule writes no mapping: it applies to the messages entering after it, and an older message
changes nothing. A row a removal drops counts for nothing. An attack simulation is recognized by the cell it tests
(a control, a function, a technique), and the row naming its cell's control, or a rule's row, is a
vote in tested efficacy that decides no asset alone; any other row of it decides as a defect's does. No tenant starts with a rule: the OpenAEV
connector and the platform seed declare in each message what it touches, through one
function (`tlsPqcCheckDeclaration`, `supporting-assets/openaev-effects.ts`), and the platform writes an attack's cell control itself: no
hybrid key exchange and no TLS 1.3 (which rules out a hybrid key exchange) against `DIT-PQC`, legacy
protocol and weak certificate against `DIT`, every `tls-pqc` check checking `DIT-PQC` in its
`compliance.controls`, so the six checks all decide the layer, and a technique test the control of its cell, one message per control its OpenAEV platform type stands for (`openaevPlatformTypeControls`).
A compliance check is filed under its name whatever its source, one finding
per asset with one observation per port, passed or failed (`buildTlsPqcMessages`); a failed handshake
and a port not checked are no checks and leave the port's checks as they were, and a
definition no row names moves no figure. The mapping is read at every reading
(`findAssetFindingVerdicts`), so a rule reaches the figures with the next message its observation
sends. For any control the
mapping does not measure, the run counts the estate's assets of the families the control protects
whose result for it is failed (`findMisconfiguredAssetCounts`, `withMisconfigurations`), and reads them
as that many failed tests over all the estate's assets of those families, `misconfigured = { rate: 0,
n, N }`: the same ceiling as a tested technique, `D x (1 - n / N)`, applied on every technique and
function the control acts on, on its phishing stage and on its decrypt-later links, the weaker of the
two where a technique's
own result also speaks (`auditedEfficacy`). It enters the input fingerprint; with none, every
product reads the declaration to the bit.

**A measured control reads its coverage on the scenario's own assets.** A control or layer is
measured where a row of the mapping measures it, with a reach and no technique (`findMeasuredControls`;
`DIT-PQC` today), so only through an open observation. A harvest now, decrypt later scenario counts the assets its harvest targets, those linked to
its primary assets with a role of `HARVEST_TARGET_LINK_ROLES` (third-party endpoints included), each at
its result read from its findings (`findScenarioDataCarrierVerdicts`, `findAssetFindingVerdicts`), never
stored: the rows the layer's Findings tab lists, the findings whose definition the mapping counts
against the layer, on an asset of a family it protects (`findCountedFindings`). Only an Applicable,
Undetermined or Passed finding counts (`STANDING_TEST_LIST_STATES`), through its open observations: a test's (an attack simulation or a compliance check) fails on a `fail` result,
passes on a `pass` and counts for nothing on a `warning`, a defect's always fails, and a Resolved or Set aside finding counts for nothing. An
observation of a compliance check counts only for the controls it credits (`observationCredits`,
`control-points/check-runs.ts`): those its rules added when it entered, and those its source declared
unless a `replace` rule entered on it, so two checks from two tools filed under one name never credit
each other's controls. An
asset of a family the layer does not protect is neither scored nor counted, so it leaves `assets`.
Whatever produced a finding (an OpenAEV scenario, a simulation, an atomic testing, another source)
decides nothing.
The control's coverage is the mean of a score per asset.
Patch management (`PATCH`) reads OpenAEV's vulnerability scans, never asset by asset: a scan
measurement counts for its coverage and its clean share when a vulnerability scanner reported it
(`VULNERABILITY_SCANNER_PLATFORM_TYPE`), whatever scenario ran it, and no check wrote a verdict on its
asset in the same simulation (`countScanCoverage`): the post-quantum check registers as a vulnerability
scanner too, and its VULNERABILITY expectation never reads as a patch scan.

**The per-asset score.** With `d = min(coefficient(bucket), cap)` the declared share of an asset and
`r` the reach of a pass, read from the mapping: one definition's is the lowest a rule gives it, else the
lowest a source gives, and the control's the largest of its definitions' (0.8 for the `tls-pqc`
checks the connector declares, `TLS_PQC_REACH`: the check negotiates with the asset's TLS services and
never sees its SSH or IKE flows):

| The asset | Score |
| --- | --- |
| no fresh verdict: no counted observation, or every one a test's last seen longer ago than the tenant's `measuredValidityDays` (each ages on its own, `decidingChecks`, `allExpired`; a defect never ages; null never expiring), which the Findings tab says on the row | `d` |
| passed | `r + (1 - r) x d` |
| failed: a fresh observation the mapping counts against the layer fails | `0` |

```
c = (passed x (r + (1 - r) x d) + untested x d) / assets          0 when the scenario links no asset
```

Every fresh observation counted for the layer on an asset decides it together, whatever check, port
or injector sent it: the latest failing one fails the asset, since one harvestable flow is enough,
else the latest passes it (`assetFindingVerdictsOf`, `countMeasuredCarriers`). With no test at all `c`
is `d`, the declaration, exactly as an unmeasured control reads it.

**What no test proved is drawn per world.** The untested assets and the share of each passing asset
beyond its reach are not a fixed `d`: each world draws how many untested assets are protected,
`Binomial(untested, d)`, and how many passing assets are protected beyond their reach,
`Binomial(passed, d)`, each from a stratified column keyed by the control (`measured-untested:<id>`,
`measured-beyond-reach:<id>`), read through the binomial's quantile, its cumulative table built once per trials and probability and held by the run (`createBinomialTables`):

```
c_world = (passed x r + (1 - r) x protectedBeyondReach + protectedUntested) / assets
```

Its mean over the worlds is `c`, and the p10 to p90 range of the scenario's figures widens as fewer
assets are tested. A control no test reached draws nothing (`measuredDraw` absent), so a layer with
no test returns the figures it had before. Its range is therefore narrower than with one tested asset,
whose fellow untested assets are drawn: the draw starts with the first fresh verdict. A lever, plan or basket moving the bucket moves `d` on
the same uniforms, never lowering a world's coverage, and a fix lever reads its fixed counts on them
too (`controlStateAt` and `targetStateAt` with the world).

This reverses the audit ceiling for that control alone: a passing test is the value up to its reach,
and a pass lifts a strength declared `L0` to `L1`. `withMeasuredCoverage` puts the counts and their
reach on the run's control (`measured`), `controlWorldSpec` reads `c` in place of the bucket's
coefficient, and a lever, plan or basket moving the bucket moves the declared part only
(`targetStateAt`). The counts enter the input fingerprint. Every other control, and every scenario of another outcome, is untouched. The
post-quantum layer enters the run through its renders-unusable edges alone, which the decrypt-later
step reads at this coverage. `crqIndicators.getScenarioMeasuredControls` serves the same
reading to the scenario's Controls tab, with every data carrier and its latest verdict (`carriers`, a
stale one null and marked `stale`, the finding that decided it as `finding`), the coefficient an untested one counts at (`declaredCoverage`),
the reach (`reach`), the p10 and p90 of the coverage the worlds draw (`measuredCoverageRange`, read
off the exact distribution of the two binomial draws), so
the measure drawer spells out the computation. On that tab the layer is a row of the levers table like
every control, its Coverage the declared bucket; a "Measured on" column says what each figure is
counted over: the layer's data carriers and how many a test reached, opening the drawer, or for every
other control the scope's estate and how many of its assets an OpenAEV attack has a result on for one
of the control's techniques or their sub-techniques (`crqIndicators.getScenarioControlsMeasuredOn`). `crqIndicators.getMeasuredControlTests`
gives the tenant-wide passed, failed and tested counts within the validity of a test result, the assets
the check targeted and the injector's reach, which the layer's row and drawer on its control's page show. `getScenarioMeasuredControls` also gives, as
`assetsToComplete`, how many assets the Assets tab of the measured control (a layer's own control) has
to complete in the scenario's scope, read by `getControlAssets` itself so the measure drawer linking
there shows the same count. Nothing acts on them by itself. Each asset gets at most one action
(`controlAssetToComplete`, `crq-indicators/control-assets.ts`), in this order: a tested
internet-facing asset no primary asset is linked to is linked, to any of the tenant's primary assets; a
link with the role `unknown` to a primary asset of a harvest scenario the control or its layers act
on, from an asset that is no harvest target of that scenario, gets `transmits` or `stores`; a tenant's
own harvest target of such a scenario whose exposure is unknown has it set (`carriersToExpose`,
`crq-indicators/harvest-reach.ts`). A link left `unknown` never counts as a target. An asset synced from OpenAEV usually
arrives with an unknown exposure, which the tenant setting counts as internal by default, so a
scenario outside the perimeter can price nothing: `getScenarioOutsideHarvestReach` tells the
scenario's annual loss figure, which says so, and the engine's rule stays as it is.

**A measured control with a failing asset has a fourth lever, "fix every failing asset"**, the
tenant's own: the control at the counts `withFailingFixed` gives for its own failing assets, a
third party's endpoints left out (`ownFailingAssets`; a fixed asset passing at the passing assets' mean reach, `withFailingFixed`, the untested assets held at the declared bucket, a
strength declared `L0` lifted as a pass lifts it), through `targetStateAt` with the counts on the
target. A third party's endpoints are not the tenant's to fix: each third party with a failing endpoint
carrying the data gets its own lever, "ask the third party", the same move on its endpoints alone
(`failedByThirdParty` of the counts, `countMeasuredCarriers`). Both are priced with the control's
levers and stored in `crq_failing_fix_what_if_results` with the failing count they fixed, the
third party's id on a third party's row and null on the tenant's. No finding is priced a share of
a lever: a check's finding states its result, and the unique finding of a kind lists the scenarios
whose data its assets carry with their loss (`crqIndicators.getMisconfigurationFixLevers`).

**A measured control above `L0` and below its top rung has a fifth lever, the top rung**: the control
at `L3`, its coverage and verdicts held, through `targetStateAt`; for the post-quantum layer, to
`Hybrid enforced`. It is priced with the control's levers and stored in
`crq_top_rung_what_if_results`. `measuredLeversOf` reads both measured levers from the newest run
owning the control's levers; `crqIndicators.getScenarioMeasuredLevers` serves them to the scenario's
Controls tab and to its top controls, where a strength lever making the same step gives way to it.
The Controls tab's levers table, and so a treatment plan, holds posture moves only: the layer's
one-notch moves from `getWhatIfResults` and its top rung (`measuredPostureSteps`), a strength step
making the top rung's very move standing for it. Fixing the failing assets and asking a third party
are priced advice in the measure drawer, never a row of that table nor a plan move.
Each row carries the control's scope posture: a control acting through renders-unusable edges alone
reaches no technique of the scenario, so it is missing from `getControlCapabilitiesForRiskScenario`,
and the top controls read it, and its ordinary levers, from the measured levers instead.
`crqIndicators.getScenarioPriorityMisconfigurations` lists the misconfiguration findings not dismissed
on the tenant's own data carriers, ordered by the asset's share of the lever
(`comparePriorityMisconfigurations`), those of an asset passing the check last and without a share.
Every failing asset has the same share, so the value of the
data the asset carries breaks the tie, for the order only (`carriedDataValueOf`): the highest
confidentiality need of the primary assets it transmits or stores, then their longest sensitivity
lifetime (none reading as forever), then the harvest scenarios it counts in. Beside them it lists the
third parties to ask, each with its failing endpoints and its "ask the third party" lever. The
scenario's overview counts them.

The Findings tab of a scenario reads them otherwise. Its findings list holds the misconfiguration
findings on the assets the scenario reaches beside the CVE findings, unscored, each with the third
parties operating its asset (`riskScenarios.listFindingsForRiskScenario`). Its "By fix" view ranks
every fix by gain in one table (`riskScenarios.listFixesForRiskScenario`): the CVEs of the risk scope,
and per measured control the tenant's failing carriers and each third party's failing endpoints, with
the "fix every failing asset" or "ask the third party" lever (`crqIndicators.getScenarioFixLevers`).
The levers, a handful, are placed among the CVEs a page reads without reading every CVE
(`pageOfFixes`). The gains are separate what-ifs and never add up.

**A shorter retention is read off the baseline, with no evaluation.** A world that a shorter lifetime
still prices reads decrypted while sensitive under the run's lifetime too, and the decrypt-later step
weighs its links alike under both, so its loss is the run's own: the saving of a lifetime `L` is the
run's ALE in the worlds whose arrival comes at or after the harvest year plus `L`
(`retentionSavingsOf`). Every priced harvest run stores one row per whole year from 1 up to the first
lifetime past every finite arrival its worlds drew, below its own (`shorterLifetimesOf`), in
`crq_retention_what_if_results`; a shorter lifetime past the last row saves nothing. The rows are part
of the result fingerprint whatever the profile. `crqIndicators.getScenarioRetentionWhatIf` reads them
from the latest run; the primary assets are never changed.

The capability derivation job counts the rows (`controlValidation.measureTechniqueTestResults`),
daily and after each sync, outside its write transaction. The counting happens in Postgres
(`countTechniqueTests`: tests, held tests and distinct hosts per control, expectation type, technique
and grain), never on the tests loaded one by one, which on the large estate are some 400,000 rows.
`N` is every `host` asset of the scope's estate, through `estateFilter`, whatever its `last_seen_at`
and whichever sources report it, a lab VM only OpenAEV knows included. A test is one observation
of a host of that population: the finding is the cell (control, function, technique or sub-technique),
each source's test in each scenario one of its observations (`viewsByTestRun`,
`supporting-assets/test-runs.ts`), read at its latest result, so a replay of the scenario refreshes
the test rather than adding one, and every open observation is one vote. Only an open observation carrying a `pass` or a `fail`, of a finding still
standing, votes (`standingVote`, `control-validation/repository.ts`): Applicable, Undetermined or Passed. A `warning`, a test that ran
and could not tell, casts no vote, so the pass it replaced stops counting, and the replay reads its logged verdict the same way. A Resolved or Set aside finding and
one whose observations are all retired, fixed or withdrawn cast none. Every vote counts in `T`, none
deduplicated per host: a host tested on two sub-techniques, or by two scenarios, weighs two tests,
and a failure on one is never hidden by a success on the other. `n` counts the distinct hosts among
those tests. A test votes for the controls its definition's mapping names as voting
(`votingDefinitionControls`, `control-points/check-runs.ts`: an attack's row naming its cell's control
or written by a rule, measuring nothing, no removal dropping it), whatever the control covers and
whatever source reported it: the cell names the control, and a rule the tenant adds, disables
or points at another control moves the vote once the observation's next message entered. It is filed under the
parent technique, the only one the engine prices. With a validation validity window
(`measuredValidityDays`), an observation last seen before it casts no vote; without one, a scenario no
longer run keeps its last result, with no age weight. Every other reader of these results counts the
same standing set: the fleet folds and their host count (`findFleetCoverage`, which carries the
definition, so one that does not vote for the control adds no host), a technique's expectation
tallies (`findExpectationEstateTallies`) and the findings missing an expectation
(`findMissingExpectationPlatforms`). The proven posture's replay (`evidenceAsOf`,
`proven-posture-history.ts`) counts a finding on a past day only if it stood then, by its history's
`state_changed_at`, with an observation open that day, closed at its `observed_at` or `withdrawn_at`,
and seen within the window ending that day. It replays one test per scenario, as the present reads
them: a verdict belongs to the scenario of the observation it came from, a change of state to the
observation a merge marked it with (`asset_evidence_history.asset_evidence_source_id`), an unmarked one
to every scenario of its finding. The replay cannot date an observation closed and reopened
since, which it reads as open throughout. The engine reads a row only
on a cell `testedCellReader` (`attack-run-law.ts`) names: a technique the control has an edge on for
that function, and on prevent a technique of its phishing stage it has an edge under. Elsewhere the
control declares nothing, so the row is stored for the screens and never read: the law drops it when
it compiles the control, and the rebook check below reads its rows through the same function, storing
the others unbooked.
A test on a sub-technique also counts in that sub-technique's own row, its tests and its hosts
alone, which only the screens read; a test on the parent counts in the parent's row alone. `grain`
tells the two apart (`technique`, `sub_technique`): `findAttackRunControlInputs` and the rebook
check below read `technique` rows only, and a `sub_technique` row is never booked. `E` is never stored, since `D` moves without an import. It writes the tenant level
on the open estate and every risk scope on its own estate, as a diff. Only a risk scope prices levers,
so the tenant level is stored unbooked. A scope whose technique, read at
the scope's declaration, moves by `TESTED_REBOOK_STEP` (5 points) from the result its levers were last
priced on (`booked_*`) books that control's levers again, through a `PostureCrossing` naming the scope.
The declaration is read as the engine reads it: on the shared rung scale and, on a prevent technique of
the phishing stage a control with a `PHISHING_STAGE_ANCHORS` entry acts at, on that anchor too, either
reading moving enough. The posture crossings the same job derived advance `booked_*` only in the scopes
they reprice, by `crossingRepricesScope`, the rule `getScenariosRepricedByCrossings` reads: a scope
whose own declaration pins every moved axis keeps the result its levers were priced on.
`N` takes every host whatever the technique's OS.

A technique's page shows the same figure (`controlValidation.getTechniqueTestReadings`,
`control-validation/technique-test-readings.ts`): per control and function, the stored tests, held
tests, `T`, `n` and `N` of the selected level and `testedEfficacy` computed on the server from that
level's resolved posture, beside `D` and its two factors. A reading is `covered` exactly where the
engine reads the control's family row, `engineReads` on `testedCellReader`, the one predicate the
lever booking uses too: an edge on that parent technique for the function, or on prevent a technique
of the control's phishing stage it has an edge under. A technique reads its `technique` row; a
sub-technique reads its own `sub_technique` row and an efficacy on its own `T` and `α` with the
control's `D`, the declaration alone without one, and carries its parent's efficacy
(`parentEfficacy`), which its dialog names as the one the engine prices. Both figures read θ x c, so
L2 / L2 shows about 50%, never the screens' effectiveness, which divides strength by L3's.

On prevent, a technique of a control's phishing stage that `PHISHING_STAGE_ANCHORS` anchors (SEG's
T1566 at delivery, IDP's T1078 at the credential stage, and their sub-techniques) reads `D` as the
engine prices that stage: the declared rung's anchor times the coverage, audited by the
stage's result. `stageAnchorAt` in `control-validation/service.ts` decides it from the readers
`findEngineReaders` builds, the one test `declaredReadings` reads for the rebook, and `declarationAt`
puts the anchor in the declaration's `strength`, naming the stage in `phishingStage`. The stage's
result is the first of its techniques the control was tested on (`testedStage`); an anchored stage
holds one technique, so it is that technique's own row, which `technique-test-readings.test.ts` pins.
The dialog then writes the strength as "Stage anchor for" the rung, with the stage it applies at,
and drops the shared scale's ceiling of one control, which the anchor exceeds (SEG L2 /
L2 reads 67.9%, not 50.3%). IDP's T1078 is also read on the shared scale by the per-technique products
(the door's valid accounts, the obstacles after it), which the screens do not show.

Every other control with an edge there or a stored row of that grain reads `covered: false`, its
result alone (`tested`, none for an untested edge) and no engine figure: an edge removed, an edge on
the sub-technique alone, whose parent the engine does not read for it, and a control a test there
votes for through the mapping with no edge at all. The page lists them after the covered ones, an
edge it does not read, then the removed ones, then the ones only tested, by catalogue id
(`controlRowsForFunction`), with the control's own rungs in the declared posture column
(`capabilityRungs`) and "Not covered" in place of the efficacy. The card's chip counts the controls
covering the technique, edges the tenant has not removed, and the other rows it lists after them,
"3 + 2 not covered" (`controlCounts`), the plain count where it lists none. A not-covered row's dialog says the engine does not
count these tests, naming the parent it prices for a sub-technique, and leads to their evidence; with
no active edge, the row warns "Tested, not declared" and leads to where the technique is linked.

Every engine figure on both pages, their matrix cells, tooltips and the dialog is written as a whole
percent (`ENGINE_FIGURE_DECIMALS` at 0, `formatEnginePercent`), and the verdict is read at that same
precision: lowered only where `E` written is below `D` written (`isLoweredAsShown`), so a cell, a
filter's count and the dialog never disagree, and moving the constant moves all of them. T1055.012's
50.27% beside a declared 50.3% reads 50%, confirmed. The result reads "held tests of tests (`T`)" over
"on `n` of the `N` hosts". The "i" beside the figure opens its derivation
(`engine-efficacy-explanation.tsx`): the declaration, the result, then `D - T` taken off in proportion
to `alpha` (`displayedCalculation`), every figure in percent. The gap is the written `D` less the
written `T`, and the removal the written `D` less the written `E`, so both lines hold as written and
the last ends on the cell's own figure: "50% − 17% = 33%", "33% × 50% ≈ 16%", "50% − 16% = 34%". `≈`
marks only the weighting, where `gap × share` as written approximates the removal, and the
declaration's product where `strength × coverage` as written approximates it ("97% × 70% ≈ 68%"). A confirmed reading claims the tests did at least as well as the
declaration only where `T ≥ D`; below it, too small a share to move the figure, it states the tests
and the efficacy alone (`efficacyReadingOf`). A detection row reads its efficacy as the `detected`
term of the signal below, never as a chance of stopping the technique.

A control's Prevention and Detection tabs read the converse on the same path
(`controlValidation.getControlTechniqueTestReadings`): one control and function, every technique it
has an edge on and every technique it has a stored row on, each a row of its own read at its own
grain as above, sub-techniques included. A sub-technique row with no edge whose family the engine
reads is left to the family's row; a parent the engine reads with no edge, a phishing stage reached
through a sub-technique, is a covered row of its own. The three verdict filters (confirmed, lowered,
not tested, `efficacyVerdict`) partition the techniques the engine reads (`pricedTechniqueIds`), and
"Tested, not covered" holds the tested ones it does not, a removed one included, each a row with a
Link action where it has no active edge. A tested matrix cell carries the efficacy, the declared bar
and the OpenAEV bar, opening the same dialog; a tested one the engine does not read is a dashed cell
of its own with the OpenAEV bar alone, in the warning tone ("Tested, not declared") where no active
edge links it, its dialog then offering the link beside the evidence. The technique page warns the
same way and leads to the control's function tab, where the link is made. A sub-technique keeps
the neutral reading: the engine prices it on its parent, so linking it alone would not count its tests.

A threat's TTP tab reads its techniques in one call on the threat's id,
`controlValidation.getTechniquesCoverage`, which takes the catalogue techniques the threat plays as
its detail matches them, builds every technique's readings with the same
functions as the technique page and ranks each function's into the best control and the others
(`coverageOfReadings`): highest efficacy, then highest declaration, then catalogue id by code point. A control
the level does not assess, or declares at coverage 0, is absent to the engine and never the best
one. The cell, the dialog and the verdict filters are the control page's, read on that best
control; a technique none covers shows the first control tested there that the engine does not read,
as "Tested, not declared" with the link where no active edge ties it (each reading carries `linked`,
so a control linked on a sub-technique alone, which the engine prices on its parent, reads "Not
covered" with no link), else the first linked one tested there by why the engine
reads it as absent ("Declared at no coverage" or "Not assessed", no link), else "Not covered". It is a floor of the layered defense, not the product the engine multiplies.

On both pages, a reading with a result leads from its dialog to the control's Validation tab
(`evidenceLinkOf`), filtered on an ATT&CK id (`?technique=T1055`): a covered sub-technique's parent, or
the technique itself. `listControlValidationEvidence` keeps the lines filed on that id and on the ids
under it, so a parent whose result comes from its sub-techniques' tests lands on their lines. The tab
also lists the tests on a technique the control does not score but holds a stored result on, each
filed on its own technique, so a "Tested, not declared" reading has its evidence to show. The link needs the
tenant's OpenAEV connector, as the tab does; a control holding a result is one a simulation reaches.

Detection is a hazard with memory: `p = clamp(detectionScale x signal x (1 + signalGain x acc))`
with `signal = noise x detected x (1 - stealth x discretion)`, and the accumulator decays by the
class patience and gains what each obstacle emitted. The door is evaluated with the accumulator
read before it emits, so it is never amplified. A first detection leads to an eviction weighted by
the probability that the reaction time is shorter than the time left (`remainingHours`), read from
the reaction time's PERT (`inTimeByPosition`, once per chain length the law plays, each chain
reading the window against its own length), conditioned on the attack run otherwise reaching; the
share of windows exceeded a run reports is the probability of missing even the door's window, the
long chain's, the widest of every chain; an actor whose attacks all go around the door reports none.
Undetected impacts are discovered later with `1 - exp(-postDetectionRate x
detectPosture)`. Sabotage (Defense Impairment techniques, TA0112) can knock a control out per
obstacle, decided against the intact posture. One attempt plays the class's impairment techniques
by prevalence, normalised over those the obstacle's estate admits (`estateDraw`), as every obstacle
plays its own (`choiceOf`): the class impairs the way its documented actors do on average. A
technique entering the repertoire takes its share of that attempt from the others, so one that is
better contested, louder or takes down less than they do lowers the knockouts and can lower the
ALE. The ordering inside `evaluateObstacle` is the law and is documented there.

## 5. What-ifs

Every what-if is an extra evaluation of the same worlds, so each is exact against the baseline.

| What-if | How | Stored in |
| --- | --- | --- |
| technique | per attacker and repertoire technique: prevent interdiction (its let-through is 0 everywhere, the door included, and so is the phishing stage it names: T1566 delivery, T1078 credential, T1204 or T1203 payload, so a technique's row is never worth less than a perfect control on it) and detect interdiction (its detection fully covered, still through the hazard) | `crq_technique_what_if_results` |
| control levers | `strength`, `coverage`, `deploy` (the anchor step for a control declared at coverage 0 and no rung). Each is a direct evaluation of the control moved on the run's own worlds, every other control held: `coverage` at the upgraded coverage, `strength` at the declared coverage, `deploy` at the upgraded rung and coverage. The upgraded arm is the next rung's or bucket's value, as plain as the declaration. A tested technique keeps its rate and counts, so the move lands there in full up to `T`, then for `1 - α` of its size (section 4) | `crq_control_what_if_results` |
| fix every failing asset | a measured control with a failing asset: the control at every failure passing (section 4), the untested assets held | `crq_failing_fix_what_if_results` |
| top rung | a measured control above `L0` and below `L3`: the control at `L3`, its coverage and verdicts held (section 4) | `crq_top_rung_what_if_results` |
| shorter retention | a priced harvest: the run's ALE in the worlds a shorter lifetime no longer prices, read off the baseline with no evaluation (section 4) | `crq_retention_what_if_results` |
| treatment plan | the whole plan at once on the same world (not the sum of its moves), each move's target rung and coverage read at their values (`targetStateAt`) | `crq_plan_what_if_results` |
| CVE | `ALE(as declared) - ALE(this flaw forgone)`: the exploit at the door in the worlds where it is drawn, and the floor each group keeps for the CVE, in every world. A flaw never drawn and floored by no group is worth exactly 0. A CVE the door lists no opening of has the floor alone | `crq_cve_what_if_results` |

- **Every what-if inherits the mixture**, because each is an `evaluateAttackRun`: a lever moves the
  long, the direct and the around-the-door chain alike, and a forgone exploit is forgone at the
  door for the targets and the other assets alike.
- **The CVE what-if is the `cves` family of the run profile.** A full run computes it; a price run
  (`PRICE_RUN_PROFILE`) does not, so it evaluates the baseline and its memoryless replay only and
  stores no `crq_cve_what_if_results` row. A scenario with no TEF or no loss estimate runs as a full
  run whatever it was booked for. The baseline does not depend on it. The screens (the scenario's
  "Unique findings" view, the unique CVE page's "Risk scenarios" card) read it from the newest run
  holding the `cves` token, date it like the levers when that run is older than the latest
  (`getFigureFamilyDates`), and recompute it alone with `cvesRunProfile`. A CVE with no amount reads "not
  computed" when no run of the scenario computed the family, or when that run had no ALE (no TEF or no
  loss estimate: its rows hold no amount), "changed since" when that run is older than the latest and the
  CVE meets the pricing condition today (an approximation: the CVE's state at the time of the run is not
  stored; the stored openings are narrowed by the applicability rule under the tenant's unknown exposure
  setting at read time, and a dismissed finding counts for nothing), else "not priced" (`cveGainState`).
- The per-CVE what-if is **priced only for a CVE whose threat is above `SILENT_FLAW_THREAT`**: a
  CISA listing, an EPSS above the base or a cited threat. The others still count in the door. A CVE an
  admitted actor cites and the estate carries through a finding that is not dismissed is priced too
  when the door does not price it, whether it lists none of its openings (`EngineRunInputs.floorCves`)
  or lists them under `SILENT_FLAW_THREAT`, as long as the CVE has a law of its own for some actor:
  see below. The rows overlap across flaws: they are a ranking and a ceiling, never a decomposition
  of the ALE.
- **The CVE what-if forgoes the flaw wherever it acts.** It removes the exploit at the door, in the
  worlds where it is drawn, and the floor each group keeps for that CVE after the door; a floor a
  second CVE still gives stays. The floor holds in every world, so the evaluation is not bound to
  the worlds where the exploit is drawn.
- **A CVE some group loses its floor to has a law of its own, the estate as its dismissal leaves it.**
  `prepareCollapse(...).groups` holds the reference groups, built from the masks alone, identical
  whichever CVEs the run prices. For each priced or cited CVE the door does not price, whose removal
  changes the mask of some asset, `EngineRunActor.cveGroups` holds
  `prepareCollapse(...).without(cve)`: each asset that changes is regrouped by the mask it keeps,
  into the group of that mask or, with no floor left, into the plain group of its key, which is the
  partition a rerun after the dismissal builds (two plain hosts and two hosts losing their only
  floor are one group of 4, not two of 2). The run compiles a law and a `PreparedWorld` from them.
  Its what-if is evaluated once in every world on that law, forgoing the exploit at the door when
  the CVE is the door's (an unpriced door CVE included), and the series gets `baselineAle - scale x
  pricedFraction(forgone)`. The groups are the rerun's, so the figure equals the ALE drop of a rerun
  to the rounding of a different group order, about 1e-15 relative: a result within
  `CVE_WHAT_IF_EXACT_BAND` (1e-12, relative to the world's baseline) of zero is that rounding and
  the series gets exactly 0, with no second evaluation: a flaw that moves nothing prices exactly 0
  and the order of the groups leaves no residue. The one effect lost is a real one smaller than
  1e-12 of the world's ALE. The cost of an evaluation follows the group count, so the reference
  groups are never split by every cited CVE; one CVE at a time stays near the reference count. Only
  a run that prices the CVE what-ifs builds these groups (`computesCveWhatIfs`), and the input
  fingerprint leaves them out, so a price run and a full run over the same state share it.
- **A cited CVE that opens no entry at the door is priced by its floor alone.**
  `resolveAttackRunInputs` lists, sorted, the cited CVEs the door does not list whose removal changes
  the mask of some group of some actor (`floorCves`, left out of the fingerprint like the groups). They
  take the indexes after the door's in the what-if rows, and the evaluation forgoes no exploit, since
  the door lists none. Each is evaluated like a door CVE with a law of its own, in every world, and a
  floor-only CVE with no law of its own for an actor does nothing for that actor. Its row reads
  `ALE - ALE(same run with that CVE's floor gone)`, and dismissing its findings drops the ALE by it.
- **A cited CVE the door lists but does not price gets a row when it has a law of its own.** A door
  CVE at or under `SILENT_FLAW_THREAT` that an admitted actor cites, and whose removal changes the
  mask of some asset for some actor, is priced for the what-if like a priced door CVE: evaluated on
  its own law in every world, forgoing its exploit at the door too. The door itself still prices
  nothing new, since `priced` gates only the what-if. An unpriced door CVE with no law of its own for
  any actor keeps no row.
- **A door CVE with no law of its own is evaluated on the reference law**, only in the worlds where its
  exploit is drawn and the actor's door plays a technique it opens. Elsewhere forgoing it moves no
  pass the door weighs and no floor, so the evaluation would equal the baseline and add exactly 0; the
  skip is precomputed per actor and changes no result.
- **Cost.** One baseline and one memoryless evaluation per attacker and world, two per repertoire
  technique, one per lever of a reaching control (up to three, five for a measured control with a failing asset below its top rung, each differenced against the
  baseline), one per plan, one per priced CVE and world where the exploit is drawn and the actor's door can play it,
  and, for each CVE with a law of its own, one per world. The door is
  computed once per attacker and world and reused by every evaluation that leaves its let-through
  and drawn exploits unchanged (a memo on the `PreparedWorld` holding the
  target and the other pass, exact by input equality); a CVE what-if recomputes it only where it
  removes a drawn exploit, so in the worlds where the exploit is not drawn the memo is reused,
  forgoing an undrawn exploit leaving the door unchanged. A flaw's own world shares the memo of the
  actor's baseline world: its law is compiled from the same inputs, groups apart, so only the family
  indexes the let-through is read through can differ, and `prepareWorld` checks them once. It adds
  no door pass there either. A door CVE on the reference law whose exploit is drawn is first read
  against the memo, which the baseline wrote: one door pass on the memo's let-through with the
  exploit forgone (`forgoneExploitLeavesDoor`). The forgone exploit is read by the door alone, so
  when every pass comes back bit for bit the evaluation would answer the baseline, and it is skipped
  with a saving of exactly 0. On the large estate's closed scope that is 39,462 of the 41,727 such
  evaluations, about 16 % of a full run. The baseline also records its door head and each
  obstacle's outcome on the long and the direct chain (`evaluateBaseline`), and a technique
  interdiction or a control lever resumes after the obstacles it cannot change (`evaluateWhatIf`, at
  the obstacle `resumePointsOf` names): an interdiction at the first obstacle playing its technique,
  a lever at the first one playing a technique its control prevents or detects, and none for what
  the door or the anchoring reads (a door technique, a support technique, a prevent interdiction
  naming a phishing stage, a control covering any of them or acting at a stage). The obstacles
  before are read back with the door and the fold replays their outcomes, so the accumulator it
  resumes with is the one a whole evaluation reaches, bit for bit; on the large estate's closed
  scope this skips about a fifth of the evaluation time, nearly all of it on the interdictions.
  The resumption is read off the world, never passed in: the world knows whether its controls sit
  at the draw, have one control moved by `refreshWorld` or one moved in place by `setControlState`,
  and only the first two resume, an interdiction on the first and a lever on the second.
  What costs on a large estate is the control
  lever and technique what-ifs over the obstacles after the door, against the job's time
  budget: re-measure run time on a large estate after any change that makes the door or an
  evaluation more expensive. The direct chain is folded only when a target fell and the
  around-the-door chain only when `g > 0`, the long and the direct chains only when `g < 1`, so a
  scenario with neither costs and prices exactly as the long chain alone.
- The loop yields to the event loop every `ENGINE_SLICE_MS`, inside a world as much as
  between two, and reads the abort signal there: the job shares its process with the HTTP server and
  its lease renewal. Do not turn it into a synchronous loop.

## 6. Invariants a change must keep

1. **TEF counts campaigns and exposure counts once, in the entry conditions.** The door is the
   chance a campaign gets in; the TEF carries no exposure term (the catalogue's rows have no
   exposure dimension, and none is to be added). A second exposure term double counts.
2. **The engine never reads a score that already carries controls**: no `finding_scores`,
   `asset_technique_scores`, nor `finding-score` import in `crq-indicators`. The guard test enforces
   it; threat and openings arrive through `entry_openings` only.
3. **One applicability rule** (`entryTechniqueApplies`) for the TTP tab, `entry_openings` and the
   door. One definition of "listed" (`isCisaListed`) and one threat (`threatFactor`) for the score
   and the door.
4. **Draws are keyed by id** (section 1). No shared stream, no iteration-order dependence; every
   collection reaching a float reduction is canonicalised in `resolveAttackRunInputs` and
   `buildDoorEstate`.
5. **The door prices what the estate exposes**: no capability, tooling, visits or CVE floor in it.
   Capability enters through the floor only, which the calibration guards.
6. **`visitQuota` and `populationDetectionCap` stay apart**, so refitting the visits does not move
   the door's detection.
7. **Evaluations are exact differences on shared worlds.** A what-if rebuilds the world from the
   draw (`refreshWorld`) rather than unwinding the previous state, or a flaw that moves nothing
   reads a rounding error instead of exactly 0. An obstacle undoes its knockouts by copying the
   products back, never by multiplying the knocked controls back in, so an evaluation leaves the
   world at the bits it found and an interdiction needs no rebuild.
   A world's draw is never written in place, since the door memo and the baseline record are keyed
   on its identity.
8. **A change that moves a calibrated behaviour says so in its pull request** (section 7): the
   calibration is replayed by the maintainers with their own tooling, so the pull request names what
   it moves, and measures run time on a large estate.
9. **A short chain reads its knockout draws by the full-chain index** of each obstacle (section 4).
   Reading them by position keys a draw to another obstacle and breaks the shared worlds.
10. **With no reachable target and no share around the door, the evaluation equals the long chain
    bit for bit**: `mixAttackPaths` returns the long partition as is, and the long chain takes the
    whole door.
11. **T1566 is carried by people, never by an asset's flaws.** `applicable`, `targetApplicable` and
    `DoorAsset.openings` hold no T1566, and a flaw reaches phishing only through the person whose device
    carries it, bounded by `kappa`: a flaw on a device with no user is worth exactly 0, the CVE what-if
    included.
12. **A control acts once along a phishing branch**, at the first of delivery, credential and payload
    that holds one of its edges: a control with edges on T1566 and T1204 is counted at delivery only,
    and applying then removing it returns the stage let-through to its starting bits, knockouts included.
13. **A resumed what-if reads back only what none of its inputs reach.** `resumePointsOf` holds what
    the door, the anchoring and each obstacle read of a technique and of a control's state. A new read
    of either in `evaluateObstacle`, `headOf` or what they call is added to it in the same change, or
    a resumed what-if answers from a prefix it moved; `attack-run-prefix-reuse.test.ts` compares
    every resumed evaluation with a whole one, bit for bit, on every fixture, and checks that the
    obstacles before the resumption are read back rather than evaluated.

## 7. Calibration

The shipped constants are OpenCRQ's own calibration. A surface that displays a figure names the
vintage (`ATTACK_RUN_CALIBRATION_VINTAGE`, recorded on each run), `replay-2026-10-12`. The
maintainers replay the calibration with their own tooling, outside this repository: the product
ships the constants it landed and the vintage it records, and a change moves neither by itself.

**Coverage.** The detection scale was fitted while coverage was still drawn as a per-world presence,
and it is not refitted since coverage is folded in per attempt, until the engine is calibrated on
observed data. Every control is read at its declared strength and the reaction time as a probability,
as the engine does: the constants are checked at the point production runs at.

**The shipped constants** and their nature. **Swept** means the calibration measured a window rather
than a point, **fitted** that it landed a value against the engine's closed forms, **judgment** that
OpenCRQ's calibration chose it and a security officer is entitled to hear it named as an argument,
**read** that a shipped surface owns it.

| Constant | Value | Nature |
| --- | --- | --- |
| `LAYER_BLOCK_RATE` (`controls/capability/constants.ts`) | 0.47 | Swept: the sweep's one knob. A rung is that many layers of the same control, so `L1/L2/L3 = 1 - (1 - rate)^1..3`. It also sets what the **finding score and the controls screen** read for a rung: moving it moves both, so measure how many findings change band |
| `visitQuota` | 16 | Swept, with no observed anchor: below the window the weakest classes are stopped on an estate that declares nothing, above it the stronger classes overrun their ceilings |
| `populationDetectionCap` | 7 | Judgment; kept apart from `visitQuota` |
| `unknownFlawFloorScale` | 0.04 | Judgment: the top of NIST's very low band, scaled by the class capability |
| `detectionScale` | 0.0403 | Fitted, at the shipped gain and rate |
| `signalGain` | 0.3 | Judgment: gain and scale are not separately identifiable, so the gain is decided and the scale fitted at it; each run reports its ALE with the accumulator off |
| `execFloor` | 0.7 | Judgment: the share of an intrusion that runs without tooling its attacker had to establish, since many intrusions use no malware at all |
| `postDetectionRate` | 1.071 | Fitted |
| `coupleSuccessCap`, `actorExploitedCveFloor` | 0.98, 0.9 | Read: arithmetic guards (`engine-constants.ts`) |
| class capabilities (`ACTOR_CLASS_PRESETS`) | 0.3 / 0.3 / 0.5 / 0.55 / 0.9 | Not moved by the calibration; the unknown flaw floor follows them |
| `ATTACK_RUN_DAYS_BY_CLASS` | 1 / 5 / 2 / 14 / 90 days | Judgment on every row |
| `RESPONSE_COST_FRACTION`, `DETECTED_MAGNITUDE_FACTOR` | 0.15, 0.75 | Judgment, not fitted; the prevent-versus-detect exchange rate, so they belong in a sensitivity run |
| `PHISHING_CONSTANTS.defaultSusceptibility` (`DEFAULT_PHISHING_SUSCEPTIBILITY`, `attack-surfaces/phishing.ts`, shared with the TTP cell) | 0.07 | Judgment, read as untrained: a middle value across click rates, whose lures move it from 2 % to 22 % |
| `PHISHING_CONSTANTS.credentialShare` | 0.7 | Judgment: the share of phishing that harvests credentials, the rest delivering a payload |
| `HARVEST_LABEL_PROBABILITY` (`threat-analyses/harvest-admission.ts`) | 0.9 | Judgment, revisable: the Encrypted Data Exfiltration probability of an actor an analyst labelled `HARVEST_LABEL`, a provisional name |
| `PHISHING_CONSTANTS.clientExploitShare` (κ) | 0.2 | Judgment: the share of the payload branch that needs a client-side flaw on the person's device, so it bounds what such flaws add to phishing |
| `PHISHING_STAGE_ANCHORS` | SEG at delivery L1 0.89 / L2 0.97 / L3 0.98; IDP at the credential stage L1 0.76 / L2 0.90 / L3 0.99 | Judgment per rung, not fitted: replace the rung scale at that stage only, uncapped by `ATTACK_RUN_THETA_CAP` |
| `PHISHING_CAMPAIGN_BY_CLASS` | state, default, hacktivist 10 recipients; ransomware 30 % of the workforce, at least 10; opportunistic 1 %, at least 1 | Judgment, weak on the shares; the hacktivist row reads the state values as a stated assumption |

**The rule: a change that moves a calibrated behaviour says so in its pull request, and does not
refit.** That means any change to the door, the obstacle law, detection, the walk or noise tables,
the repertoire resolution, the class presets, how a control's declaration reaches its efficacy, or
`LAYER_BLOCK_RATE`. The maintainers replay the calibration with their own tooling and decide whether
a constant moves. A refit lands the reference posture back in its band by construction, so it cannot
arbitrate between two readings of a law, and a figure that moves is read and explained, never
loosened. The change also measures run time on a large estate before review. A real calibration, on
observed estates, postures and incident outcomes, is still to come.

## 8. Known limits

- **`kappa` has no source.** The 0.2 share of the payload branch that needs a client-side exploit is
  a judgment; it only bounds what a person's device flaws add to phishing, and no published split
  of payloads says more.
- **Blocking client-side exploitation closes the whole payload branch.** A control whose only payload
  edge is T1203, or an interdiction of T1203, acts on every payload a phishing email delivers, although
  only `kappa` of them needs a client-side flaw.
- **The filter is the declared let-through, with no novel-campaign draw.** Email filtering is read as
  the controls' declared posture, shared by the whole campaign: a campaign the filter has never seen
  is not drawn, because no source gives its share and a per-world draw would widen the spread
  without moving the mean.
- **The phishing entry grows with the campaign size.** A campaign sends `n` emails to independent
  recipients, so the entry is "at least one of n" and tends to 1 as `n` grows. The fixed ten recipients of
  the targeted classes do not grow with the workforce, a share does (ransomware 30 %, opportunistic 1 %), and
  no ceiling is set on the recipients. With the flaws unchanged and only the people more numerous,
  the ransomware entry saturates within a few hundred people and the opportunistic one keeps growing,
  while the fixed-ten classes stay where they are. Controls then bite little: at a few thousand people
  even multi-factor at L3 leaves about half of the ransomware entry open.
- **A person with several devices counts for the most favourable one**, the device with the highest chance
  of acting, where the real campaign lands on whichever the person opens it on; this slightly favours the
  attacker.
- **The target and other split by people is exact only when both groups share a mean `q`.** The
  emails go to each group in proportion to its people and land at the group's mean, so the two recompose
  the whole campaign only then; with no target the split is exact to the bit.
- **An estate with no user account has no phishing.** No account known, no phishing target known: a
  tenant whose directory is not synced prices no T1566, however many workstations it holds, and its
  figures read lower than its workforce warrants until its people are known.
- **The declared rate lags when the training changed after the measurement.** The rate is read as
  measured under the awareness declared now; a rate measured under an older posture is backed out of
  the wrong training.
- **Detection at the door counts the campaign's recipients**, fewer than the assets the group holds,
  and fewer campaigns clear the door: the detection scale fitted before this reading is not refitted
  here.
- **Valid accounts sit at the floor.** T1078 is opened by the unknown flaw floor alone: no finding
  sits on an identity, and the identity's own evidence (Entra risk, leaked credentials, MFA at
  sign-in, legacy authentication, guest, directory flags) is unread. A default or hard-coded
  credential (CWE-798) on an exposed asset is to open it there. Its share of the successful
  entries stays low, which is why T1190's share reads high beside phishing's.
- **Detection at the door reads the campaign's noise**, the per-group reading of every family of the
  law, not the assets that fell, and both paths through the door share it.
  Switching it off entirely raises vulnerability by under 1 % on a two-asset scope and by 3.5 to 5 %
  on a 2,600-asset one, the door, the blocked share and the path shares unchanged, which bounds what reading
  it on the fallen assets alone could take away.
- **No path goes through an account already held.** Reading the data or taking the control plane
  from an account needs that account's entitlements on a target, which the estate does not record.
- **A harvest plays parents.** T1020.001, traffic duplication, is played as T1020, so an actor documented
  for automated exfiltration counts as holding it, although the harvest rule admits no actor on T1020
  alone.
- **A campaign's harvest label reaches an uploaded group only through the same upload.** The mirror
  ingests the group again when the label moves; a group an earlier upload wrote keeps its probability
  until it is uploaded again.
- **The decrypt-later step reads shares fixed at compile time.** A capture's share of each technique
  is the obstacle's choice, not the share of the successful captures each technique took, and a drawn
  kind moving a group's weight leaves it where it is; an edge counts on every family, its control's
  protected families aside.
- **The capture outside the perimeter reads no class capability.** Recorded on the wire, it succeeds
  wherever a target is exposed, so only the TEF and the decryption arrival weigh that path.
- **Access already held has a share of 0 for the data and destruction outcomes**: no source gives it
  per outcome, and an employee is not an external campaign.
- **Service Disruption prices denial of service alone, on exposed groups.** Its TEF counts DDoS
  incidents, so all its attacks go around the door on T1498 and T1499, one attempt each and only on
  internet-facing groups (unknown ones by the tenant setting, `internal` by default): an estate that
  declares nothing exposed prices it at 0. Its intrusion-led disruptions have no frequency in the
  catalogue and weigh 0.
- **Host and cloud detect controls read nothing on the exposed web application and AI target families.** The
  protection map gives EDR and CNAPP neither family, and the groups carry no hosting dimension, so a
  denial of service on such an asset is read as unmonitored by whatever watches the hosts behind it:
  only a SIEM or a SOC watches a web application, and only the AI gateway an AI target.
- **A held machine reads an independent presence.** The steps played on a machine the attacker
  already holds (credentials, discovery) fold the coverage in like any other, where the real
  presence is shared with the step that took the machine, and biased toward the uncovered machine
  that let the attacker in. This slightly favours the defender.
- **A knockout lifts a control on the whole estate.** It is decided once per obstacle, on the
  families the obstacle spans, not the ones the control protects, so a Defense Impairment success
  on one family takes the control down on all of them: T1685 on a workstation lifts FIM, CWPP and
  DAM on the servers and workloads too, as it does SIEM. This favours the attacker, and the
  impairment relation cannot narrow it.
- **The visit count is fixed** (`visitQuota`), a calibration constant with no observed anchor. An
  attacker who retries until success, detection or abandonment is to replace it, measured against
  the calibration.
- **Only the baseline follows the estate.** The price pass (`crq-price-recompute`, an observed
  job) runs `PRICE_RUN_PROFILE` over every scenario when a table the run reads changes, and writes
  a run only for a scenario whose inputs moved: it compares a digest of the baseline's inputs, the
  app version included, with the latest run's `inputs_fingerprint`. The digest leaves out
  what only some profiles compute (what-ifs, plans, budget review baskets), so the pass that
  follows a full simulation writes nothing; a scenario with no TEF or loss estimate runs in full
  and keeps its plans in it. An input can move without moving the result (an NVD page giving a
  vector to a CVE the estate carries): past the engine, the pass compares a digest of the result
  (`resultFingerprintOf`, `crq_indicator_runs.result_fingerprint`: the run's figures and the rows
  every profile writes, the app version included) with the latest run's, and when they match it
  stores no run and moves that run's `inputs_fingerprint` to what it read, so the next pass stops
  before the engine. The run keeps its `created_at` and `read_at`: the result has held since them.
  A priced latest run holding figure families is never stood in for, since its digest leaves them
  out and only a price run past it dates them older: the first moved pass after it stores one.
  A manual simulation always stores its run. The run history is bounded by the daily
  `jobs-retention` job (`purgeExpiredRuns`): every run of the last `CRQ_RUN_DETAIL_RETENTION_DAYS`
  (366, the longest window a page reads finer than a day), and past it the last run of each UTC day
  (and the last with an ALE and with a LEF), the two latest runs of each scenario, the newest run
  carrying each profile token (for `techniques`, every one a kept run reads its technique values
  from) and every run holding a budget review figure at the review's current version. The recompute
  dispatcher routes none of the job's deletes (`UNROUTED_ORIGINS`), so a purge wakes no price pass.
  The actors' activity decays against the start of the UTC day, in the stored attacker mixture
  (section 1), so the digest holds until the mixture job rewrites it, and the pass, which reads that
  table, reprices the scenarios of a moved pair. A moved finding, exposure, identity state, unknown
  exposure setting or stored threat reaches the ALE once the recompute has rewritten
  `entry_openings`. The what-ifs, the CVE's among them, still quote the last full run until one is
  asked, and EPSS drifts daily, so a threshold on it is part of the design.
- **The connector's exploit-available flag is read nowhere.** Its findings fall to the base threat
  until the flag moves to its own column and its floor is decided; only `isCisaListed` and
  `cisaListedSql` change then.
- **What nobody declared widens nothing.** An estate where nearly every asset has an unknown
  exposure or criticality reads the tenant setting for all of them at once, in every world, so its
  ALE spread is as narrow as a fully classified estate's.
- **A control and its layers are one defense in the decrypt-later step only.** A layer that blocked
  or detected a technique of the attack itself would multiply with its control in the obstacle
  products, as two controls do. No layer carries such an edge today.
- **A layer's cap reads the control's declared coverage as a share of the same assets.** The control's
  coverage is declared over the scope, the layer's measured on the scenario's data carriers, and the
  cap takes one for the other.

Two more: a finding with no usable CVSS vector opens nothing at the door; and
the door saturates under "at least one" (section 2).

## 9. Key files

| Concern | File (under `module/src/modules/`) |
| --- | --- |
| entry point, run storage, what-if storage | `crq-indicators/service.ts` (`runAttackRunEngine`, `storeEngineRun`) |
| tenant rows to law inputs, the one attacker per class | `crq-indicators/attack-run-inputs.ts` |
| an actor's techniques, revoked ids read as their successors | `threat-analyses/played-techniques.ts` (`playedTechniquesOf`), on `mitre-attack/technique-successors.ts` (`techniqueSuccessorsOf`) |
| the actors an outcome selects, with their weight | `threat-analyses/repository.ts` (`findSelectedThreats`), `threat-analyses/outcome-counter/outcome-weight.ts` (`effectiveOutcomeWeight`, `computeTau`) |
| the actors that harvest: the rule and the analyst's label | `threat-analyses/harvest-admission.ts` (`harvestProbabilityOf`, `HARVEST_LABEL`, `HARVEST_COLLECTION_TECHNIQUES`), read by `threatAnalysesService.ingestBundle` |
| door estate builder | `crq-indicators/attack-run-door-estate.ts` |
| the declared estate, its kinds, the virtual assets completing the measured estate, the per-world draw | `declared-estate/constants.ts` (`DECLARED_ESTATE_KINDS`, `declaredEstateKindOf`), `crq-indicators/declared-estate-completion.ts` (`completeDeclaredEstate`), `crq-indicators/engine/attack-run-worlds.ts` (`declaredVirtualCount`) |
| door reads | `crq-indicators/repository.ts` (`findDoorEstateCounts`, `findEntryOpenings`, `findPrimaryUsers`) |
| enabled identities, shared by the counts, the pairs and the finding score | `supporting-assets/enabled-identities.ts` (`enabledIdentitiesOf`) |
| the door's law | `crq-indicators/engine/attack-run-door.ts` (`doorPassByTechnique`, `unknownFlawFloor`) |
| the phishing law, on people | `crq-indicators/engine/attack-run-phishing.ts` (`phishingPass`, `phishingSusceptibility`), read by `doorClearOf`; stages and compiled form in `attack-run-law.ts` (`CompiledPhishing`) |
| compiled law, door techniques | `crq-indicators/engine/attack-run-law.ts` (`compileAttackRunLaw`, `isDoorTechnique`) |
| one world evaluated | `crq-indicators/engine/attack-run-evaluation.ts` (`evaluateAttackRun`, `foldChain`, `doorClearOf`; `evaluateBaseline`, `evaluateWhatIf`, `resumePointsOf` for the resumed what-ifs) |
| the admitted actors of a pair, stored; written by the job `attack-outcome-mixture-recompute` (`back/src/features/attack-outcome-mixture/`) | `attack-outcomes/schema.ts` (`attackOutcomeMixtures`, `attackOutcomeMixtureGroups`), `attack-outcomes/stored-mixture.ts` (`mixtureToRows`, `mixtureFromRows`, `linksOfMixture`, `mixtureClockOf`), `attack-outcomes/service.ts` (`recomputeAttackOutcomeMixtures`, `getMitreTechniquesForOutcome`) |
| the mixture of the paths | `crq-indicators/engine/attack-paths-mix.ts` (`mixAttackPaths`) |
| the path around the door, as data | `attack-outcomes/data/attack-paths-data.ts` (`PATHS_WITHOUT_INITIAL_ACCESS`) |
| worlds, keyed draws | `crq-indicators/engine/attack-run-worlds.ts` |
| the decryption arrival's default distribution | `crq-indicators/engine/decryption-horizon.ts` |
| the harvest step, its entry paths and framings, its loss | `attack-outcomes/data/attack-outcomes-data.ts` (`terminalStep`), `crq-indicators/engine/attack-walk.ts` (`HARVEST_STEP`), `crq-indicators/harvest-entry.ts` (`harvestEntryOf`, `TRAFFIC_CAPTURE_TECHNIQUES`, `INSIDE_HARVEST_TARGET_LINK_ROLES`, `HARVEST_TARGET_LINK_ROLES`), `crq-indicators/engine/decrypt-later.ts` (`decryptedWhileSensitive`, `outlastsSensitivity`, `afterDecryptLater`) |
| the decrypt-later step | `crq-indicators/engine/attack-run-law.ts` (`CompiledDecryptLater`), `crq-indicators/engine/attack-run-evaluation.ts` (`decryptedShareOf`), `crq-indicators/repository.ts` (`findAttackRunControlInputs`, `rendersUnusable`) |
| the run, what-ifs | `crq-indicators/engine/engine-run.ts` |
| walk, obstacles | `crq-indicators/engine/attack-walk.ts`, `attack-run-obstacles.ts` |
| constants | `crq-indicators/engine/attack-run-constants.ts`, `engine-constants.ts`, `controls/capability/constants.ts` |
| applicability | `attack-surfaces/entry-applicability.ts` |
| phishing technique and default susceptibility, shared by the engine and the TTP cell | `attack-surfaces/phishing.ts` |
| openings table and its writer | `entry-openings/schema.ts`, `finding-score/service.ts` (`entryOpeningsOf`), `finding-score/repository.ts` (`upsertEntryOpeningBatch`) |
| TTP cells | `finding-score/technique-scores.ts` (`findingOpenings`, `susceptibilityCell`) |
| threat, listing | `finding-score/engine.ts` (`threatFactor`), `finding-score/constants.ts`, `cve/cisa-listing.ts`, `cve/silent-flaw-threat.ts` |
| CVSS access and entry impact | `cve/cvss-vector.ts` (`entryImpact`) |
| topology rule (which techniques a flaw claims) | `technique-mapping/topology-rule.ts` |
| a measured control's per-asset score, its reach, freshness and per-world draw | `control-points/check-runs.ts` (`findMeasuredControls`, `decidingChecks`, `allExpired`, `assetFindingVerdictsOf`), `controls/capability/measured-coverage.ts` (`countedCarriers`, `countMeasuredCarriers`, `measuredCoverage`, `measuredCoverageOfWorld`), `crq-indicators/measured-controls.ts` (`withMeasuredCoverage`, `readMeasuredCarriers`), `crq-indicators/engine/attack-run-worlds.ts` (`measuredDraw`), `crq-indicators/engine/binomial-quantile.ts` |
| OpenAEV's results per technique, the audit, the counting | `controls/capability/tested-efficacy.ts` (`testedEfficacy`), `control-validation/technique-test-results.ts` (`techniqueTestResultsOf`), `control-validation/repository.ts` (`countTechniqueTests`, `standingVote`, `countScopeHosts`), `control-points/check-runs.ts` (`votingDefinitionControls`, `findVotableControlIds`), `control-validation/service.ts` (`measureTechniqueTestResults`, `getTechniqueTestReadings`, `getControlTechniqueTestReadings`), `control-validation/technique-test-readings.ts` (`readTechniqueTests`, `readUncoveredTests`) |
| step weights | `crq-indicators/engine/asset-scalars.ts` (`stepWeight`), read by `compileAttackRunLaw` with `countedExposure` (`attack-surfaces/entry-applicability.ts`) and `countedCriticality` (`supporting-assets/constants.ts`) |
| tenant settings | `crq-indicator-settings/` (`unknownExposureCountsAs`, `unknownCriticalityCountsAs`, `phishingFailureRate`, `phishingFailureMeasuredOn`) |
| the paths' tests | `crq-indicators/engine/attack-run-paths.test.ts` |
| isolation guard | `crq-indicators/finding-score-isolation.test.ts` |
