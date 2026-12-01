# Anonymous Usage Telemetry

OpenCRQ collects **anonymous usage statistics** to help Filigran understand fleet adoption and prioritize product development, like the sibling products OpenCTI, OpenAEV and XTM One.

## Privacy guarantees

- **Aggregate counts only** — cross-tenant totals, never per-tenant breakdowns. Tenant identity is customer data and never leaves the platform.
- **No names, no content** — no user emails, tenant names, framework names, asset names, or any document/assessment content is ever collected.
- **Anonymous instance identity** — the instance is identified by a random UUID generated on first boot (stored in the `platform_metadata` table), with no link to your organization.
- **Self-limiting** — before each export the platform probes the Filigran telemetry endpoint; if it is unreachable (air-gapped deployment, blocked egress), nothing is sent and the next attempt is made one export interval later, with no error noise. The daily figures are kept in the meantime, so the first export that gets through carries the days it missed.

## How to disable telemetry

Set `TELEMETRY__USAGE__ENABLED=false` on the platform and restart it. In the XTM Docker bundle, add it to the `environment` of the `opencrq` service, in a `docker-compose.override.yml` that an update of the bundle leaves alone. The platform then makes no connection to the collector at all: no check, no export, and no daily figure is counted either, so turning telemetry back on never sends figures from the period it was off. The setting belongs to the global configuration: setting `telemetry.usage` under a process of `process_manager` fails the boot. The startup log says `Anonymous usage telemetry is disabled by TELEMETRY__USAGE__ENABLED=false, nothing is counted or sent`.

Blocking outbound access to the collector stops the export too, but the daily figures keep being counted in your database (a few rows a day, no tenant, no user): set `TELEMETRY__USAGE__ENABLED=false` on a platform that must count nothing. Air-gapped platforms never send telemetry.

## Transport

Metrics are exported using the OpenTelemetry protocol (OTLP/HTTP), by one process per installation: the `worker` process, or the single process of the `monolith` profile. The `http` process only counts. The edition an export reports is the exporting process's own: XTM One's grant reaches the `worker` through the process manager that runs it beside the `http` process (the `split` profile), so a `worker` started on its own reports Community Edition. However many processes and pods run, a lease held in the platform database lets one export through per interval, so each figure reaches the collector once. When the application environment resolves to `development`, the interval is 3 hours; in all other environments it is 6 hours. The collector endpoint is `https://telemetry.ocrq.filigran.io`, for an explicit `NODE_ENV=production` only (set by the official Docker image); any other value — including unset — reports to a separate non-production collector, so non-production data can never pollute fleet analytics. This pipeline is fully separate from the operator observability settings (`TELEMETRY__OBSERVABILITY__*`), which target your own collector.

Counts that are totals (users, scenarios, ...) are read from the database just before each export. Activity is counted per day in the database as it happens, whichever process records it, and every export sends the last 30 days of each daily series, so a failed or missed export is caught up by the next one. **A day is a UTC day, for every series**: an event at 23:30 UTC counts on that day, whatever the time zone of the server or of the database. A day without an event has no value. The daily figures are cross-tenant totals; they are kept for 40 days.

## Resource attributes

Attached to every export:

| Attribute | Description |
|:----------|:------------|
| `service.name` | Always `opencrq-telemetry`. |
| `service.version` | The platform version: `0.YYMMDD.z` for a release, `0.YYMMDD.0-dev.<sha>` for any other image, `0.0.0-dev` from source. |
| `service.instance.id` | The anonymous instance UUID. |
| `service.instance.creation` | First-boot timestamp of the instance. |
| `filigran.telemetry.tags` | Optional deployment tags from `TELEMETRY__USAGE__TAGS` (comma-separated, normalized: trimmed, lowercased, deduplicated, sorted). Omitted when unset. |

## Collected metrics

| Metric | Description |
|:-------|:------------|
| `is_enterprise_edition` | `1` when the platform is Enterprise Edition entitled, `0` otherwise. The entitlement is platform-wide. |
| `total_users_count` | Total number of users. |
| `service_accounts_count` | Total number of service accounts. |
| `total_tenants_count` | Total number of tenants. |
| `organizations_count` | Total number of organizations. |
| `groups_count` | Total number of groups. |
| `roles_count` | Total number of tenant roles. |
| `platform_roles_count` | Total number of platform roles. |
| `control_capabilities_count` | Total number of control capabilities. |
| `control_capability_assessments_count` | Total number of capability assessments. |
| `findings_count` | Total number of findings. |
| `risk_scenarios_count` | Total number of risk scenarios. |
| `crq_indicator_runs_count` | Number of CRQ indicator runs stored. A pass whose result equals the latest run stores none, and the daily retention thins the history past a year, so the series drops after the first purge. |
| `loss_drivers_count` | Total number of loss drivers. |
| `attack_outcomes_count` | Total number of attack outcomes. |
| `scenario_loss_estimates_count` | Total number of scenario loss estimates. |
| `primary_assets_count` | Total number of primary assets. |
| `supporting_assets_count` | Total number of supporting assets. |
| `attack_surfaces_count` | Total number of attack surfaces. |
| `support_to_primary_links_count` | Total number of supporting-to-primary asset dependencies. |
| `support_to_support_links_count` | Total number of supporting-to-supporting asset dependencies. |
| `integration_settings_count` | Total number of configured connector integrations. |
| `integration_<source>_count` | Number of configured integrations of one connector source, one metric per source: `first`, `nist`, `cisa`, `microsoft_graph`, `openaev`, `drata`. |

### Daily series

Each carries one value per UTC day, the day as its `date` label, for the last 30 days. They count how many times it happened, never who did it or in which tenant.

| Metric | Description |
|:-------|:------------|
| `user_sign_ins_by_day` | Sign-ins. A sign-in that arrives with a session cookie is a renewal, which the browser does on its own shortly before a session ends, and is not counted. A cookie expires with its session, so coming back after a session ended is a sign-in. |
| `risk_scenarios_created_by_day` | Risk scenarios created. |
| `crq_simulations_launched_by_day` | CRQ simulations launched. The simulation the interface starts by itself the first time a scenario is opened is left out. |
| `connector_syncs_launched_by_day` | Connector syncs launched, counting each click on *Sync now*, including one that folds into a run already queued or running. |

## Deployment tags

Set `TELEMETRY__USAGE__TAGS` to attach deployment dimensions to every metric, e.g.:

```bash
TELEMETRY__USAGE__TAGS=saas,eu-west
```

Tags are freeform, comma-separated, and normalized before export. They allow Filigran to slice fleet analytics by deployment dimension (SaaS vs on-prem, region, ...).
