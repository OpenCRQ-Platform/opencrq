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

| Field | Required | Meaning |
| --- | --- | --- |
| `version` | yes | `"1.0"`. |
| `id` | yes | The source's own id for this observation, stable across calls. Sending the same id again updates the observation rather than adding one. |
| `observedAt` | no | When the source made the observation, ISO 8601 with an offset. The time of the call when absent. |
| `status` | no | `open` (default), `fixed`, `withdrawn` or `not_reported` for a vulnerability or a misconfiguration, `open` or `retired` for an expectation. |
| `asset` | yes | `{ "assetId": "<OpenCRQ asset id>" }`. An asset this tenant does not hold is answered `asset_unknown`. |
| `kind` | yes | `vulnerability`, `misconfiguration` or `expectation`. |
| `subject` | yes | `code` and or `name`, at least one. A vulnerability's `code` is a CVE id. |
| `result` | for an expectation | `pass` or `fail`; refused on any other kind. |
| `severity` | no | `{ "level": "critical" \| "high" \| "medium" \| "low" \| "info", "reported": "...", "cvss": 0 to 10 }`. |
| `scope` | no | The part of the asset this observation belongs to, for a source that sends closing statements. |
| `location`, `software`, `versions`, `evidence`, `remediation`, `tags`, `tests`, `effects`, `provenance` | no | Details shown with the observation. |

### A closing statement

Only from a source that sends what it sees in a scope:

```json
{ "asset": { "assetId": "<OpenCRQ asset id>" }, "scope": "dmz", "asOf": "2026-12-13T02:10:00Z" }
```

It closes the observations of this source on that asset and in that scope that were not sent again
since `asOf`, and no others. A source that sends its own closings gets it refused with
`closing_not_allowed`.

## The answer

`200` with one answer per item, in the order sent:

```json
{ "answers": [
  { "id": "dmz-web-01:CVE-2024-38063", "outcome": "accepted" },
  { "id": "dmz-web-01:tls-weak-cipher", "outcome": "refused", "reason": "subject_not_cve" },
  { "id": "dmz-db-03:CVE-2025-1094", "outcome": "asset_unknown" }
] }
```

| Outcome | Meaning |
| --- | --- |
| `accepted` | Applied. |
| `ignored` | Changed nothing: a message older than what the observation already holds or than another copy in the call (`older`), a closing status for an id never sent open (`never_opened`), or one the observation already holds (`already_closed`). |
| `asset_unknown` | The tenant holds no asset with that id. Nothing is written. |
| `refused` | Not applied, with a `reason`. The other items of the call are applied. |

| Refusal reason | Meaning |
| --- | --- |
| `invalid_message` | Not a valid observation message: a field missing, unknown or of the wrong type, or a message over 64 KiB. |
| `unknown_version` | A `version` other than `1.0`. |
| `result_not_allowed`, `result_missing` | A `result` on a kind that takes none, or an expectation without one. |
| `status_not_allowed` | A status the kind does not take. |
| `subject_missing` | Neither a code nor a name. |
| `subject_not_cve` | A vulnerability whose code is not a CVE id. |
| `location_invalid` | A port outside 1 to 65535, or a location field too long. |
| `moved_asset`, `moved_subject` | The id was first sent on another asset, or for another finding. Send a new id instead. |
| `closing_not_allowed` | A closing statement from a source that sends its own closings. |
| `kind_not_accepted` | A misconfiguration, which an external connector cannot send. |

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
    "asset": { "assetId": "0193f1c2-5b7e-7d2a-9c41-2f6a8e0b4d17" },
    "kind": "vulnerability",
    "subject": { "code": "CVE-2024-38063" },
    "severity": { "level": "critical" }
  }]}'
```
