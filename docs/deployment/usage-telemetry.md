# Anonymous Usage Telemetry

OpenCRQ collects **anonymous usage statistics** to help Filigran understand fleet adoption and prioritize product development, like the sibling products OpenCTI, OpenAEV and XTM One.

## Privacy guarantees

- **Aggregate counts only** — cross-tenant totals, never per-tenant breakdowns. Tenant identity is customer data and never leaves the platform.
- **No names, no content** — no user emails, tenant names, framework names, asset names, or any document/assessment content is ever collected.
- **Anonymous instance identity** — the instance is identified by a random UUID generated on first boot (stored in the `platform_metadata` table), with no link to your organization.
- **Self-limiting** — before each export the platform probes the Filigran telemetry endpoint; if it is unreachable (air-gapped deployment, blocked egress), nothing is sent and the next attempt is made one export interval later, with no error noise. The daily figures are kept in the meantime, so the first export that gets through carries the days it missed.

## How to disable telemetry

Set `TELEMETRY__USAGE__ENABLED=false` on the platform and restart it. In the XTM Docker bundle, add it to the `environment` of the `opencrq` service, in a `docker-compose.override.yml` that an update of the bundle leaves alone. The platform then makes no connection to the collector at all: no check, no export, and no daily figure is counted either, so turning telemetry back on never sends a figure counted while it was off. The one exception is `risk_scenarios_quantified_by_day`, which is read back from the stored runs and so also covers those days. The setting belongs to the global configuration: setting `telemetry.usage` under a process of `process_manager` fails the boot. The startup log says `Anonymous usage telemetry is disabled by TELEMETRY__USAGE__ENABLED=false, nothing is counted or sent`.

Blocking outbound access to the collector stops the export too, but the daily figures keep being counted in your database (one row per series and day, and one per page opened, no tenant, no user): set `TELEMETRY__USAGE__ENABLED=false` on a platform that must count nothing. Air-gapped platforms never send telemetry.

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
| `active_users_7d_count` | Users who signed in, or whose session was renewed, in the last 7 days. A pending account, which has never signed in through XTM One, is not counted, and neither is a service account. |
| `active_users_30d_count` | The same over the last 30 days. |
| `running_workers_count` | Processes that run jobs and have a recent heartbeat (`worker` processes, or the single process of the `monolith` profile). A worker that stopped is no longer counted once its heartbeat is stale, and an `http` process is never counted. |
| `opencti_connections_count` | Tenants whose OpenCTI connection is enabled. A connection OpenCTI refused the credentials of is disabled, and is not counted. |

### Counts split by a product dimension

A count that is split carries one value per combination, the dimension as a label. The labels are steps, statuses and duration ranges of the product: never a tenant, a user or a name.

| Metric | Labels | Description |
|:-------|:-------|:------------|
| `get_started_wizards_by_step_count` | `step`, `status` | Get started wizards (one per risk scope) that have a step `done`, and `started` for the three steps made of several answers (`assets`, `defenses`, `finances`), for each of the eight steps: `company`, `assets`, `threats`, `defenses`, `finances`, `tolerance`, `protect`, `scenarios`. The order of the steps is free, so these counts are independent of each other: they show which steps are rarely done, not where people stop. The status is the one the Get started page shows to a member cleared for every marking. A tenant the platform seed created has no wizard. |
| `get_started_wizards_by_steps_done_count` | `steps_done` | Get started wizards by the number of steps done, from `0` to `8`, in whatever order they were done. The wizard has no completion date, so no duration is sent. |
| `tenants_by_time_to_first_scenario_count` | `range` | Tenants by the time from their creation to their first quantified scenario, one a run priced, never per tenant: `under_1h`, `under_1d`, `under_7d`, `under_30d` or `over_30d`. The time includes every wait, such as a synchronisation or the next day. A tenant with no quantified scenario, or created before the creation date was recorded, is not counted. |

### Daily series

Each carries one value per UTC day, the day as its `date` label, for the last 30 days. They count how many times it happened, never who did it or in which tenant.

| Metric | Description |
|:-------|:------------|
| `user_sign_ins_by_day` | Sign-ins. A sign-in that arrives with a session cookie is a renewal, which the browser does on its own shortly before a session ends, and is not counted. A cookie expires with its session, so coming back after a session ended is a sign-in. |
| `risk_scenarios_created_by_day` | Risk scenarios created. |
| `risk_scenarios_updated_by_day` | Risk scenario edit requests, one per request whatever the number of fields it changes: an edit of a scenario's name, description, owner, assets or business value categories, a change of its risk tolerance, a switch of its frequency estimate between automatic and manual, and a hand-entered frequency or loss estimate. A request counts once the platform accepts it for a scenario the caller can read, even when it leaves the scenario unchanged. |
| `risk_scenarios_quantified_by_day` | Risk scenarios whose first CRQ run that priced them was stored that day: a run with no figure, as when a scenario has no frequency or loss estimate yet, quantifies nothing, and the Get started Scenarios step counts it the same way. It is read back from the runs, so after the telemetry is turned back on the export covers the days it was off. A later run of the same scenario adds nothing. |
| `crq_simulations_launched_by_day` | CRQ simulations launched. The simulation the interface starts by itself the first time a scenario is opened is left out. |
| `connector_syncs_launched_by_day` | Connector syncs launched, counting each click on *Sync now*, including one that folds into a run already queued or running. |
| `xtm_one_calls_by_day` | Requests authenticated by an XTM One token, a batch of procedures sent in one request counting once, and a request counting once it is authenticated, whatever the procedures then answer. Only the number of requests is kept, nothing about what they asked or returned. A call made with a service account token is not counted. |
| `pages_opened_by_day` | Pages opened in the interface, with the `page` label naming the page by its route in the front's router, for example `/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/overview`, without a trailing slash: a list and its index route are one page. The route names its parameters and never holds their values. |

### Pages opened

Only the browser sees which page is open, so it counts the pages and sends them in batches, on a timer and when the page is hidden, to the platform, which adds them to the day's counters. What leaves the browser is a page identifier from a closed list of the interface's routes and a count: no URL, no identifier of an object, no text typed, no third party contacted, no cookie, nothing per session or per user. The platform refuses a page outside the list, adds at most 200 opens to a page and refuses a batch of more than 50 pages. A page is counted once the user is signed in, so the sign-in and join pages are not, and the platform refuses them. The batch is sent as the tab is hidden, so a reload or a closed tab keeps its last pages; one the browser never got to send, such as a killed browser or a lost connection, is lost. A signed-in user can still inflate the counts of their own instance, as with any analytics counted in the browser. Only a signed-in user's session can send them: a service account token or an XTM One token cannot. While the telemetry is turned off, the browser sends nothing and the platform drops what it receives.

## Status in the settings

The usage telemetry card of **Settings > Parameters** shows whether the telemetry is on and when it last reached the collector, and no figure it counts. It reads one of six states:

| State | Meaning |
|:------|:--------|
| Disabled | The configuration turns the telemetry off (`TELEMETRY__USAGE__ENABLED=false`). This follows the configuration as soon as the platform restarts, whatever the sender last wrote. |
| Not sent yet | The sender has made no attempt yet. |
| Late | The last attempt is older than the export interval plus 15 minutes: no process that runs jobs is sending. |
| Enabled | The last attempt reached the collector. A series that could not be read is left out of the export and logged by the worker, so this state does not guarantee that every series was in it. |
| Collector unreachable | The last attempt could not reach the collector. The next one is made an export interval later. |
| Export failed | The last export failed inside OpenCRQ before it could be delivered, not because of the collector. The next attempt is made an export interval later, and the worker logs hold the error. |

The card also shows the date of the last export that reached the collector. It asks again every minute while it stays open, and a browser that cannot read the status counts nothing and retries each minute.

## Deployment tags

Set `TELEMETRY__USAGE__TAGS` to attach deployment dimensions to every metric, e.g.:

```bash
TELEMETRY__USAGE__TAGS=saas,eu-west
```

Tags are freeform, comma-separated, and normalized before export. They allow Filigran to slice fleet analytics by deployment dimension (SaaS vs on-prem, region, ...).
