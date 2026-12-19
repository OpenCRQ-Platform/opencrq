# Observations endpoint

A tool of your own, or a connector someone else wrote, feeds findings to OpenCRQ by posting
observation messages to `POST /api/observations`. Each message is checked by the same schema and
applied by the same service as the observations of the connectors OpenCRQ ships, and each gets its
own answer.

## Before you start

Add the source on the **Integrations** page: **Available**, then **External connector (push)**, then
**Add**. You need the security management capability.

- **Source type**: the name the source carries on findings, rules and filters. 2 to 32 characters,
  lower case letters, digits, dashes and underscores, starting with a letter. A built-in source type
  or the name of a connector OpenCRQ ships is refused, and so is a source type already used in the
  tenant. It cannot be changed later.
- **Closings**: whether the source sends its own closings (each fixed or withdrawn observation sent
  as such), or sends what it sees in a scope (a closing statement closes what that scope no longer
  holds).

The token is shown once. It only posts observations: it opens no other route of OpenCRQ. It never
expires, and is rotated or revoked from the connector's page. A revoked token makes every call fail
until a new one is rotated.

The token is a secret: give it only to the tool it was made for. Its holder can attach findings to
any asset of the tenant it can name by an identifier, and the answers tell whether an asset of that
name exists. Rotate or revoke it from the connector's page as soon as it may have leaked.

## The call

```
POST /api/observations
Authorization: Bearer <token>
Content-Type: application/json

{ "messages": [ <message or closing>, ... ] }
```

The source type is never in the body: it comes from the token. A message that names a `source`, or
any field the schema does not know, is refused.

### A message

| Field | Required | Meaning | Kept |
| --- | --- | --- | --- |
| `version` | yes | `"1.0"`. | Checked, kept nowhere. |
| `id` | yes | The source's own id for this observation, stable across calls. Sending the same id again updates the observation rather than adding one, and for another subject (another code or name) closes it as `not_reported`, or `retired` for a test, and files the observation under the new subject. | On the observation, as its key with `provenance.campaign.id`. |
| `observedAt` | no | When the source made the observation, ISO 8601 with an offset. The time of the call when absent. | On the observation. |
| `status` | no | `open` (default), `fixed`, `withdrawn` or `not_reported` for a vulnerability or a misconfiguration, `open` or `retired` for an attack simulation or a compliance check. | On the observation. |
| `asset` | yes | The asset the observation is on, named one of two ways: see [Naming the asset](#naming-the-asset). | To find the asset. A `sourceAssetId` is kept as the pairing it makes, the hints nowhere. |
| `kind` | yes | `vulnerability`, `misconfiguration`, `attack_simulation` (an attack played against a defence) or `compliance_check` (a check that a control is in place). The last two are tests: see [The four kinds](#the-four-kinds). | On the definition, from the first message. |
| `subject.code`, `subject.name` | at least one, `name` for a compliance check, none on an attack simulation | A vulnerability's `code` is a CVE id. A misconfiguration is filed under its `code`, else its `name`: two external connectors sending the same code make one finding with two sources. A compliance check is filed under its `name` alone, case and runs of spaces aside, whatever its source: two tools naming a check alike meet on one finding, and its `code` is a label. An attack simulation is named after its `test`, and its subject is ignored. | On the definition, from the first message. |
| `subject.description` | no | What the finding is. | On the observation, and the latest of each source on the definition. |
| `subject.cwe` | no | The CWE ids of the weakness, up to 10. | On the observation. |
| `result` | for a test | `pass`, `fail`, or `warning` for a test that ran and could not tell; refused on any other kind. | On the observation. |
| `severity.level` | no | `critical`, `high`, `medium`, `low` or `info`. | On the observation. |
| `severity.reported` | no | The severity in the source's own words. | On the observation. |
| `severity.cvss` | no | A CVSS score, 0 to 10. | On the observation. |
| `scope` | no | The part of the asset this observation belongs to, for a source that sends closing statements. | On the observation. |
| `effects` | no | The cells a defect or a failure weakens, and the techniques it plays a role in: see [Effects](#effects). | On the observation, whose cells write the definition's mapping. |
| `metadata` | no | Whatever else the source says about the observation, up to 64 entries, each `{ "label", "value", "type" }`: a port, a protocol, an agent, a plugin id. See [Metadata](#metadata). | On the observation, shown as sent. Nothing names, groups or counts a finding by it. |
| `software` | no | The products, as `vendor`, `name` and `version`, that carry the finding. | On the observation. |
| `versions` | no | `installed`, `fixed`, `fixAvailable`, and `read` when the source reads installed versions. | On the observation. |
| `evidence` | no | Why the source reports it, naming no campaign: `provenance.campaign.name` names it. | On the observation, and in the history line the observation writes on its finding. |
| `remediation` | no | How to fix it, in the source's words. | On the observation. |
| `tags` | no | The source's own labels. | On the observation. Its finding carries the tags of its open observations, and its unique finding those of its findings. |
| `test` | for an attack simulation | The cell the attack tests: `control`, the external id of a control of the catalogue, `function`, `prevent` or `detect`, `technique`, an ATT&CK technique id, which needs its function, and `procedure`, which needs its technique: `id`, the tool's id prefixed by the tool (`openaev:7ae7102c`), and `name`. See [Attacks](#attacks). | On the definition, as its identity. |
| `compliance` | no, on a compliance check only | What the check checks: see [Compliance](#compliance). | On the observation. |
| `provenance.campaign.id` | with a campaign | The plan a test was played in, whatever the source calls it. One `id` sent in two campaigns is two observations of one finding. | On the observation, as part of its key, and on its verdicts. |
| `provenance.campaign.name` | no | The campaign's name. | On the observation, and in the history line the observation writes on its finding: see below. |
| `provenance.link` | no | The web address of the result at the source. Every link to the source on OpenCRQ's pages is this one; a link that is no `http` or `https` address is kept and not shown as a link. | On the observation. |
| `subSource` | no | The tool behind the source. | On the observation. |

The observation keeps what the latest message sent for it says: a later message without a field
clears it, `effects`, `metadata` and `software` included, so a message lists everything the source
knows of the observation each time. An empty list and a missing key both mean none. A
message that closes the observation with a status other than `fixed` changes its status and dates
alone. A message older than the one the observation holds is answered `ignored` and changes nothing it says:
it only moves two dates, the source's last report and, when it is earlier, the first sighting. A
definition keeps what its first message said: a later message naming it otherwise changes nothing on
it. An empty `tags` list is kept as no tags, and read back as none rather than as an empty list.
The finding's **Observations** tab lists each observation, and a row opens what it holds: its severity,
`subject.description`, `evidence`, versions, software, `remediation`, tags, campaign, metadata, the cell or
the controls it credits, and the history of what its messages changed, each line with the account that
sent it. A change of `subject.description` is a line of that history. An `evidence` OpenCRQ's own
connectors word themselves when their source gives none is not shown there.

When an observation changes the state of its finding, the line it adds to the finding's history reads
its `evidence` followed by `in campaign` and its `provenance.campaign.name`, or its `evidence` alone when
it gives no name or a blank one: the campaign identifier never enters the line. The line is worded when
it is written: a later message naming the campaign otherwise changes the observation, never a line
already written.

### Attacks

An `attack_simulation` is recognized by the cell it tests, never by its `id`, its campaign or its
subject: two tools sending the same cell on the same asset make one finding with two observations, and
one test played in two campaigns is two observations of that finding. Each open observation is one
vote with its latest result, and the finding is in the worst state its open observations give.

A `warning` is a test that ran and could not tell. It counts for no control and no technique, the
pass it replaces stops counting, and a finding whose worst open result is a warning reads
**Undetermined, to check**. The worst result is `fail`, then `warning`, then `pass`, on an asset and
across the assets of a finding.

```json
{ "version": "1.0", "id": "dc01:T1003.001:prevent:EDR", "kind": "attack_simulation", "status": "open",
  "asset": { "assetId": "019edb28-0038-7000-8000-000000000000" },
  "test": { "control": "EDR", "function": "prevent", "technique": "T1003.001" },
  "result": "fail", "provenance": { "campaign": { "id": "S3", "name": "Credential theft" } } }
```

The control may be left out when the source does not know it, and the test then counts for no control
until a mapping rule files it; it still names a technique. A procedure, the precise way the technique
was played, belongs to the identity: two procedures are two findings, both counted in their technique's cell. The technique may be left out too, for a
test of a control and a function alone (a phishing exercise that only says the mail was blocked): it
is kept and shown, and votes in no technique. A message carries one result: a source whose
tool reports for several controls sends one message per control. The finding is named after its
procedure, else its technique, else its control and its function.

### Metadata

Each entry of `metadata` is a `label`, up to 128 characters, which is also the entry's id within the
message, a `value` and the `type` the value reads as:

| `type` | `value` |
| --- | --- |
| `text` | A string, not blank, up to 2048 characters. |
| `number` | A JSON number. |
| `boolean` | `true` or `false`. |
| `date` | An ISO 8601 date (`2026-12-16`) or date and time with an offset. |
| `url` | An `http` or `https` address, up to 2048 characters. |

```json
"metadata": [ { "label": "Port", "value": 445, "type": "number" }, { "label": "Protocol", "value": "smb", "type": "text" } ]
```

OpenCRQ knows no label: two checks of one asset on two ports are one finding with two
observations, each showing its own port.

### Naming the asset

An external connector never creates an asset: it names one the tenant already holds, in either of
two ways.

- **By what the connector knows of it**:
  `{ "sourceAssetId": "<the connector's own id>", "hints": { ... } }`. The first time OpenCRQ meets a
  `sourceAssetId`, it looks for the asset the hints name, with the identity matching it applies to
  the connectors it ships. When exactly one asset matches, the `sourceAssetId` is paired with it:
  later messages with that `sourceAssetId` land on the same asset, hints or not, even when their hints
  would match another one. The asset's **Sources** card lists the connector with its id.
- **By OpenCRQ's id**: `{ "assetId": "<OpenCRQ asset id>" }`, as shown on the asset's page.

| Hint | Matched against |
| --- | --- |
| `hostname`, `fqdn` | A machine's fully qualified host name, whole, case and a trailing dot ignored. A short name such as `web` names no asset alone. |
| `cloudId` | A machine's cloud VM id or cloud resource id. |
| `hardwareUuid` | A machine's hardware UUID. |
| `directoryDeviceId` | A machine's device id in the directory. |
| `macAddresses` | A machine's MAC addresses, any separator, up to 16. |
| `defenderMachineId` | The machine id Microsoft Defender for Endpoint gives the machine. |
| `endpointUrl` | An AI target's endpoint URL. |
| `directoryObjectId` | An identity's object id in the directory. |
| `sid` | An identity's security identifier. |

Every hint sent is read. An asset whose stronger identifier disagrees with the one sent is ruled
out, in the order of this table from `defenderMachineId` and `hardwareUuid` down to the host names.
When the hints left name two different assets, none is picked. An IP address is never a hint, since
it never identifies an asset on its own.

When no asset matches, nothing is written and the message is answered `asset_unknown`. The answer
carries a detail when the reason is known:

- `several_assets_match`: the hints name more than one asset.
- `hints_too_weak`: the hints hold nothing that names one asset alone, such as a short host name
  only. Send a fully qualified name or another identifier.

The connector's page shows each of them with the `sourceAssetId` and the hints sent. A message whose
asset was found but whose subject the tenant does not hold (a CVE or a technique OpenCRQ does not
know) is answered `asset_unknown` too, pairs nothing, and shows on that page as such rather than as
an unmatched asset. A merge of duplicate assets keeps the pairings on the asset that remains.
Deleting an asset forgets the pairings on it. Deleting the connector forgets its pairings, and keeps
the findings it sent.

### A closing statement

Only from a source that sends what it sees in a scope:

```json
{ "asset": { "sourceAssetId": "dmz-web-01" }, "scope": "dmz", "asOf": "2026-12-13T02:10:00Z" }
```

The asset is named as in a message, either way. A closing statement never pairs a `sourceAssetId`:
its hints name the asset for that statement only.

It closes the observations of this source on that asset and in that scope that were not sent again
since `asOf`, and no others. It changes their status and dates alone: each keeps what its last message said.
A source that sends its own closings gets it refused with `closing_not_allowed`.

## The answer

`200` with one answer per item, in the order sent:

```json
{ "answers": [
  { "id": "dmz-web-01:CVE-2024-38063", "outcome": "accepted" },
  { "id": "dmz-web-01:tls-weak-cipher", "outcome": "refused", "reason": "subject_not_cve" },
  { "id": "dmz-db-03:CVE-2025-1094", "outcome": "asset_unknown" },
  { "id": "web:CVE-2025-1094", "outcome": "asset_unknown", "detail": "several_assets_match" }
] }
```

| Outcome | Meaning |
| --- | --- |
| `accepted` | Applied. Carries `ignoredEffects` when `effects` named ids OpenCRQ does not know, and `"notes": ["no_control"]` when an attack simulation names no control the catalogue holds: it counts for no control until a mapping rule files it. |
| `ignored` | Changed nothing the observation says: a message older than what the observation already holds, which still dates its last report and an earlier first sighting, or than another copy in the call (`older`), a closing status for an id never sent open (`never_opened`), or one the observation already holds (`already_closed`). |
| `asset_unknown` | The asset named is not one this tenant holds, or the hints match no asset, several (`"detail": "several_assets_match"`) or are too weak to name one (`"detail": "hints_too_weak"`). Nothing is written. |
| `refused` | Not applied, with a `reason`. The other items of the call are applied. |

| Refusal reason | Meaning |
| --- | --- |
| `invalid_message` | Not a valid observation message: a field missing, unknown or of the wrong type, `compliance` on a kind other than a compliance check, a `sourceAssetId` over 2048 bytes, or a message over 64 KiB. |
| `unknown_version` | A `version` other than `1.0`. |
| `result_not_allowed`, `result_missing` | A `result` on a kind that takes none, or a test without one. |
| `status_not_allowed` | A status the kind does not take. |
| `subject_missing` | Neither a code nor a name, or a compliance check with no name. |
| `subject_not_cve` | A vulnerability whose code is not a CVE id. |
| `metadata_invalid` | Two entries of `metadata` with the same label, whatever its case, a blank label, or a value that does not read as its type. |
| `tests_contradict_kind` | An `attack_simulation` whose cell names neither a control nor a technique, or a `compliance_check` sent with a `test`. |
| `moved_asset` | The id was first sent on another asset, by a sender that is not a connector. Send a new id instead. |
| `closing_not_allowed` | A closing statement from a source that sends its own closings. |

## The four kinds

A source sends what it knows in one of four kinds. Two are defects, a fact the source states:

- a `vulnerability`, a CVE on the asset, filed under its CVE id;
- a `misconfiguration`, any other weakness, filed under its code, else its name.

Two are tests, which pass or fail and carry a `result`:

- an `attack_simulation`, an attack played against a defence, filed under the cell it tests;
- a `compliance_check`, a check that a control is in place, filed under its name.

A defect takes the statuses `open`, `fixed`, `withdrawn` and `not_reported`, and no `result`. A test
takes the statuses `open` and `retired`, and a `result`.

### A vulnerability

```json
{
  "version": "1.0",
  "id": "dmz-web-01:CVE-2024-38063",
  "kind": "vulnerability",
  "status": "open",
  "observedAt": "2026-12-16T09:21:00Z",
  "asset": { "sourceAssetId": "dmz-web-01", "hints": { "fqdn": "web01.acme.example" } },
  "subSource": "network-scanner",
  "subject": {
    "code": "CVE-2024-38063",
    "name": "Windows TCP/IP Remote Code Execution",
    "description": "An IPv6 packet handling flaw lets a remote attacker run code.",
    "cwe": [ "CWE-191" ]
  },
  "severity": { "level": "critical", "reported": "Critical", "cvss": 9.8 },
  "software": [ { "vendor": "Microsoft", "name": "Windows Server 2019", "version": "10.0.17763.5820" } ],
  "versions": { "installed": "10.0.17763.5820", "fixed": "10.0.17763.6189", "fixAvailable": true, "read": true },
  "evidence": "Patch KB5041578 missing.",
  "remediation": "Install the August 2024 cumulative update.",
  "metadata": [ { "label": "Plugin", "value": "205454", "type": "text" } ],
  "tags": [ "dmz" ],
  "provenance": { "link": "https://scanner.acme.example/findings/205454" },
  "effects": {
    "degrades":   [ { "control": "PATCH", "function": "prevent" } ],
    "techniques": [ { "id": "T1190", "role": "exploitation" }, { "id": "T1059", "role": "primary_impact" } ]
  },
  "scope": "network-scan"
}
```

`subject.code` is required and must be a CVE id.

### A misconfiguration

```json
{
  "version": "1.0",
  "id": "dc01:smb-signing",
  "kind": "misconfiguration",
  "status": "open",
  "observedAt": "2026-12-16T09:21:00Z",
  "asset": { "assetId": "019edb28-0038-7000-8000-000000000000" },
  "subSource": "cloud-scanner",
  "subject": {
    "code": "cs:SMB-001",
    "name": "SMB signing not required",
    "description": "The server accepts unsigned SMB sessions, which allows relaying.",
    "cwe": [ "CWE-311" ]
  },
  "severity": { "level": "high", "reported": "HIGH" },
  "evidence": "RequireSecuritySignature = 0",
  "remediation": "Set the policy Microsoft network server: Digitally sign communications (always).",
  "metadata": [ { "label": "Port", "value": 445, "type": "number" }, { "label": "Protocol", "value": "smb", "type": "text" } ],
  "tags": [ "pci" ],
  "provenance": { "link": "https://cloud-scanner.acme.example/issues/smb-001" },
  "effects": {
    "degrades":   [ { "control": "OSH", "function": "prevent", "technique": "T1557.001" } ],
    "techniques": [ { "id": "T1557.001", "role": "exploitation" }, { "id": "T1003", "role": "primary_impact" } ]
  }
}
```

A misconfiguration is filed under its `subject.code`, else its `subject.name`: two external
connectors sending the same code make one finding with two sources.

### An attack simulation

```json
{
  "version": "1.0",
  "id": "dc01:T1003.001:prevent:EDR:mimikatz",
  "kind": "attack_simulation",
  "status": "open",
  "observedAt": "2026-12-16T09:21:00Z",
  "asset": { "assetId": "019edb28-0038-7000-8000-000000000000" },
  "subSource": "openaev",
  "test": {
    "control": "EDR",
    "function": "prevent",
    "technique": "T1003.001",
    "procedure": { "id": "openaev:7ae7102c", "name": "Mimikatz sekurlsa::logonpasswords" }
  },
  "result": "fail",
  "evidence": "Credentials dumped from LSASS, no block.",
  "metadata": [ { "label": "Agent", "value": "dc01-agent-2", "type": "text" } ],
  "tags": [ "tier0" ],
  "provenance": {
    "campaign": { "id": "S3", "name": "Credential theft: Mimikatz" },
    "link": "https://openaev.acme.example/results/S3"
  },
  "effects": {
    "degrades":   [ { "control": "PAM", "function": "prevent", "technique": "T1078.002" } ],
    "techniques": [ { "id": "T1078.002", "role": "secondary_impact" } ]
  }
}
```

| Field | Required | Identity | Role |
| --- | --- | --- | --- |
| `test.control` | no | yes | The control tested, by its external id in the catalogue. Without it the test counts nowhere until a mapping rule files it. |
| `test.function` | no | yes | `prevent` or `detect`. |
| `test.technique` | no, needs a function | yes | The ATT&CK technique played. |
| `test.procedure` | no, needs a technique | yes | The precise way the technique was played: `id`, the tool's id prefixed by the tool, and `name`. |
| `result` | yes | no | `pass`: prevented or detected, by the function tested. `fail`: it went through. `warning`: no result. |
| `id` | yes | no | The source's key to update or close this observation. |
| `provenance.campaign` | no | no | The plan played, `id` and `name`. Tells observations apart. |
| `provenance.link` | no | no | The result at the source. |

A cell names a control or a technique. An attack simulation takes no `subject`: its name comes from
its cell, the procedure first, else the technique, else the control and the function. A phishing
simulation runs on an identity and gives up to three messages per person:
`{ "control": "SEG", "function": "prevent", "technique": "T1566.002" }` (the mail blocked at the
gateway), `{ "control": "SAT", "function": "prevent", "technique": "T1566.002" }` (no click) and
`{ "control": "SAT", "function": "detect", "technique": "T1566.002" }` (the mail reported).

### A compliance check

```json
{
  "version": "1.0",
  "id": "portal:443:tls13_supported",
  "kind": "compliance_check",
  "status": "open",
  "observedAt": "2026-12-16T09:21:00Z",
  "asset": { "assetId": "019edb28-0038-7000-8000-000000000000" },
  "subSource": "openaev",
  "subject": {
    "code": "tls13_supported",
    "name": "TLS 1.3 supported",
    "description": "The service negotiates TLS 1.3."
  },
  "result": "pass",
  "compliance": {
    "controls":  [ { "control": "DIT-PQC", "reach": 0.8 } ],
    "standards": [ { "name": "CIS", "id": "9.1.1", "version": "1.0.0" }, { "name": "STIG", "id": "V-63399", "version": null } ]
  },
  "evidence": "Negotiated TLSv1.3 with TLS_AES_256_GCM_SHA384.",
  "remediation": "Enable TLS 1.3 on the listener.",
  "metadata": [ { "label": "Port", "value": 443, "type": "number" } ],
  "tags": [ "pci", "dmz" ],
  "provenance": { "campaign": { "id": "S9", "name": "TLS posture" }, "link": "https://openaev.acme.example/results/S9" },
  "effects": {
    "degrades":   [ { "control": "DIT", "function": "prevent", "technique": "T1557" } ],
    "techniques": []
  }
}
```

| Level | Key | Example |
| --- | --- | --- |
| The check (unique finding) | the tenant, `compliance_check` and the name, case and runs of spaces aside | "tls 1.3 supported" |
| The finding | the asset and the check | "TLS 1.3 supported" on PORTAL |
| The observation | the source and the `id` | `portal:443:…` and `portal:8443:…` |

`subject.name` is required and is what the check is recognized by, its `code` a label. Two ports of
one asset are one finding and two observations, the worst result winning. Two tools naming a check
alike meet, and a renamed check moves its observation under the new name.

## Effects

`effects` says which cells of the OpenCRQ catalogue a defect or a failed test weakens, and which
ATT&CK techniques it plays a role in. The cells are written on the mapping of the finding's
definition, with the connector as origin: the unique finding's **Mapping** tab shows them, without
any rule. A value stays while an open observation of the connector carries it, and falls when none
does.

```json
"effects": {
  "degrades": [
    { "control": "OSH", "function": "prevent", "technique": "T1557.001" }
  ],
  "techniques": [
    { "id": "T1557.001", "role": "exploitation" },
    { "id": "T1003", "role": "primary_impact" }
  ]
}
```

- `degrades[].control`: a control's id in the catalogue.
- `degrades[].function`: `prevent`, `detect` or `renders_unusable`, the function of the control the
  defect weakens.
- `degrades[].technique`: the technique the control acts on for this finding. It needs a `function`.
  A cell naming no technique weakens its control whole, whatever its `function`.
- `techniques[].id` and `techniques[].role`: a technique the finding plays a role in, `exploitation`,
  `primary_impact` or `secondary_impact`. Kept on the observation and listed on its finding's
  **Observations** tab; no risk figure reads it.

An id OpenCRQ does not know is written nowhere and comes back in the answer:

```json
{ "id": "dmz-web-02:SMB-SIGNING-OFF", "outcome": "accepted", "ignoredEffects": { "controls": ["NOT-A-CONTROL"], "techniques": ["T9999"] } }
```

A misconfiguration an external connector sends shows on the asset and its unique finding, but the
risk figures do not count it yet.

## Compliance

A compliance check says which controls it checks and which standards it covers:

```json
"compliance": {
  "controls":  [ { "control": "DIT-PQC", "reach": 0.8 } ],
  "standards": [ { "name": "CIS", "id": "9.1.1", "version": "1.0.0" }, { "name": "STIG", "id": "V-63399", "version": null } ]
}
```

- `controls[].control`: a control's id in the catalogue, the control a pass of this check proves in
  place on its asset.
- `controls[].reach`: 0 to 1, the share of the control on the asset a pass speaks for, 1 when absent.
- Each observation credits only the controls it declares, and those a tenant's mapping rule added
  when it entered: two checks from two tools filed under one name never credit each other's
  controls. The check's unique finding lists the union of what its observations declare.
- `standards[]`: the recommendations of a standard the check covers, each a `name`, an `id` and a
  `version`, null or absent when the source names none. Kept on the observation and listed on its
  finding's **Observations** tab; no figure reads them, since a new version of a standard renumbers
  its recommendations without changing the check.

What a failed check weakens elsewhere is said in `effects.degrades`, as for any test. Two observations
of one check on one asset, two ports for instance, are one finding with two observations: the worst
result wins.

## Bounds

| Bound | Answer |
| --- | --- |
| No token, or a token unknown, revoked or expired | `401` |
| A token of an account that is no external connector | `403` |
| A body that is not JSON, or not `{ "messages": [...] }` | `400` |
| A content type other than `application/json` | `415` |
| More than 200 messages | `400` |
| A body over 1 MiB | `413` |
| More than 60 calls a minute for one connector | `429` with `Retry-After`, in seconds |
| More than 4 calls at once for one connector | `429` with `Retry-After: 1` |
| A message over 64 KiB | that message alone is refused with `invalid_message` |

A call is safe to retry: sending the same messages again changes nothing a first call did not.

The connector's page on **Integrations** shows, over the last 7 days, the messages accepted, those
whose asset is unknown, those refused, and the messages not applied with their reason: the first 20
of each call, while the figures count them all. A call refused as a whole (rate, size, count or
format) shows as one row.

## Example

```sh
curl -X POST https://opencrq.example.com/api/observations \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"messages": [{
    "version": "1.0",
    "id": "dmz-web-01:CVE-2024-38063",
    "observedAt": "2026-12-13T02:10:00Z",
    "asset": { "sourceAssetId": "dmz-web-01", "hints": { "hostname": "dmz-web-01", "fqdn": "dmz-web-01.corp.example" } },
    "kind": "vulnerability",
    "subject": { "code": "CVE-2024-38063" },
    "severity": { "level": "critical" }
  }, {
    "version": "1.0",
    "id": "dmz-web-02:SMB-SIGNING-OFF",
    "observedAt": "2026-12-13T02:10:00Z",
    "asset": { "assetId": "0193f1c2-5b7e-7d2a-9c41-2f6a8e0b4d17" },
    "kind": "misconfiguration",
    "subject": { "code": "SMB-SIGNING-OFF", "name": "SMB signing not required" },
    "severity": { "level": "high" }
  }]}'
```
