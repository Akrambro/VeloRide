# VeloRide Delhi NCR Pilot: Production Roadmap

## Mission and pilot scope

Prepare VeloRide for a controlled rider-and-driver pilot in Delhi, Noida,
Gurugram, and Faridabad. The pilot uses Supabase for identity and data, requires
operations review before a driver can carry rides, and does not enable live
payments. The roadmap prioritizes safety, correctness, operational recovery, and
clear launch gates over feature count.

“Production version” is a release target, not a claim that the current prototype
is ready to carry real riders. This repository still contains demo-only state,
simulated workflows, and unconfigured production data. Do not enable public
ride booking until the launch gates below have passed.

## Current implementation record

This implementation slice:

- Added a deterministic dispatch selection core with explicit driver eligibility,
  location freshness, capacity, radius, and fairness tie-break checks. It is not
  connected to production ride APIs; durable candidate queries and transactional
  offers remain launch blockers.
- Replaced the Google Maps browser map with Leaflet and OpenStreetMap tiles.
  The map shows Delhi NCR, routes and stops already supplied by the app, driver
  locations, demand zones, and map-pin selection.
- Replaced Google Places autocomplete with local saved/popular-place filtering.
  Custom locations can be set with the map pin; no third-party geocoder is
  called.
- Removed Google map-key delivery to the browser. The public map includes
  OpenStreetMap attribution.
- Removed populated credentials from the tracked `.env.example`. Existing
  local values were copied to the ignored `.env` with restrictive file
  permissions if a local `.env` did not already exist. Never commit `.env` or
  put service-role credentials in frontend variables.
- Added the initial Supabase schema and server-side auth/document workflow in
  the linked Supabase project. The foundation and driver-review migrations
  have both been applied through the Supabase CLI and the remote dry run
  reports no pending migrations.
- Added an operations-only pending application queue, 5-minute signed links
  for private verification documents, and transactional approve/reject
  functions. Approval changes the profile to `driver` and creates an offline
  driver profile; it does not set the driver online or enable dispatch.
- Enabled Delhi, Noida, Gurugram, and Faridabad in the city directory for
  controlled driver-onboarding tests only. Their service areas and fare rules
  remain inactive, and production ride APIs remain blocked.
- Restricted production HTTP APIs to implemented authentication, onboarding,
  and operations routes. Ride, wallet, and demo-backed endpoints fail closed;
  production auth snapshots no longer include shared in-memory demo data.
- Restricted production account registration to the server-side
  `PILOT_INVITED_EMAILS` allowlist. Keep this value in deployment secrets,
  maintain it through the approved invite process, and do not put email
  addresses in the browser bundle.
- Ride, wallet, and operational ride requests still use demo-oriented
  in-memory state and production ride APIs remain disabled. Applying the
  schema does not make those workflows production-ready.

### Supabase setup and operations account

The server reads `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and
`SUPABASE_SERVICE_ROLE_KEY` from its environment. Keep the service-role value
server-only. Production account creation is restricted to email addresses in
`PILOT_INVITED_EMAILS`, a comma-separated server-side allowlist. Keep it in the
deployment secret store, not source control; an empty list disables
registration. This is a controlled pilot gate, not a self-service invitation
management workflow. The linked project has applied
[`20261127000000_pilot_foundation.sql`](../supabase/migrations/20261127000000_pilot_foundation.sql)
and
[`20261127010000_driver_application_review.sql`](../supabase/migrations/20261127010000_driver_application_review.sql).
Use `npx supabase db push --remote --dry-run` before future changes and
`npx supabase db push --remote` to apply them; prefer the CLI so remote
migration history stays synchronized.

Operations access is deliberately not self-service. A trusted project owner
must create the operator's Auth account, verify its identity, then set the
matching `public.profiles.role` to `ops` through the Supabase dashboard's
SQL Editor (substitute the operator's verified email):

```sql
update public.profiles
set role = 'ops', updated_at = now()
where id = (
  select id from auth.users
  where email = lower('operator@example.com')
)
and role = 'rider';
```

Confirm exactly one profile was updated and test the operator's sign-in. Do
not add a public role-change endpoint or expose the service-role key. Review
the private bucket and operations flow using separate rider, driver, and
operations test accounts. The four city directory entries are enabled for
onboarding tests only; do not enable service areas or fare rules until the
boundaries, pricing, and support coverage are approved.

### Mapping limits for zero-cost testing

The current map uses `tile.openstreetmap.org`. OpenStreetMap data is free, but
the public tile service is donation-funded, best-effort, and has no availability
SLA. It requires visible attribution and must not be used for bulk/offline tile
downloads. It is suitable only for low-volume development and a deliberately
small test; before a real public pilot, select a provider with appropriate
service terms/SLA or operate a properly sized tile service. See the
[OSMF tile policy](https://operations.osmfoundation.org/policies/tiles/).

This version does not provide address autocomplete or road-snapped navigation.
Place search only filters saved and seeded NCR places; map pins provide
coordinates for other locations. The existing route fallback is an estimate,
not a safe navigation instruction. Do not present it as turn-by-turn routing.
Before launch, choose and test a routing/geocoding service or operate suitable
OSM-based infrastructure, including motorcycle/auto route suitability,
coverage, attribution, rate limits, privacy, and fallback behavior.
The public Nominatim service is not used; its
[usage policy](https://operations.osmfoundation.org/policies/nominatim/)
prohibits client-side autocomplete.

Zero-cost testing is a goal, not a production-cost guarantee. Hosting, SMS,
maps/routing capacity, monitoring, backups, support, and payment services can
incur cost or have free-tier limits.

## Workstreams and release gates

### 0. Foundation and local validation — in progress

- Keep all credentials in local ignored `.env` or the deployment secret store;
  keep `.env.example` blank of secrets.
- Verify RLS, storage policies, signup, session refresh, driver-document
  upload, and operations review using separate test accounts in a
  non-production project.
- Configure and verify the production invite-email allowlist before inviting
  any pilot riders; an empty allowlist intentionally disables registration.
- Keep demo auth and seeded users confined to local development.
- Keep all pilot service areas and fare rules inactive until operations
  configures and validates boundaries, pricing, and support coverage. City
  directory visibility is currently enabled only for driver onboarding tests.
- Use the OpenStreetMap-backed map for low-volume testing only.

**Exit gate:** a clean checkout builds and tests; no secret is present in git;
the Supabase migration applies to a disposable project; production readiness
continues to fail closed while required services/configuration are incomplete.

### 1. Durable ride domain and authorization — launch blocker

- Move ride, driver availability, location, offer, event, fare, and idempotency
  state from process memory/files into Supabase/Postgres.
- Implement state changes as transactional database functions or equivalent
  transactions with explicit allowed transitions and concurrency protection.
- Add narrowly scoped RLS and server authorization for riders, assigned
  drivers, operations, and public trip-sharing views. Never trust a client
  supplied ride/driver ID as authorization.
- Replace global WebSocket broadcasts with authenticated, ride/driver-scoped
  updates; persist events and support reconnect/snapshot recovery.
- Add schema migrations, rollback guidance, backups, retention, and restore
  drills.

**Exit gate:** concurrent booking/accept/cancel tests prove no duplicate
assignment or double charge; users cannot read or mutate another account’s
data; restart/redeploy does not lose rides or offers.

### 2. Driver onboarding and city operations — launch blocker

- Exercise the implemented reviewed driver application workflow: private
  document validation, operations-only manual review, approval/rejection, and
  reviewer attribution. Driver suspension, explicit online activation, and
  dispatch authorization remain unimplemented; only approved and explicitly
  activated drivers may eventually receive offers.
- Configure and validate Delhi, Noida, Gurugram, and Faridabad polygons and
  cross-city boundaries; reject out-of-area pickup/drop-off requests.
- Establish operations procedures for document access/retention, driver
  suspension, complaints, lost property, refunds/adjustments, and incident
  escalation.
- Confirm vehicle, permit, insurance, identity, and local transport compliance
  with qualified local counsel and operations before activation.

**Exit gate:** an unapproved, expired, suspended, or out-of-area driver cannot
receive or accept a ride; every review and activation is attributable and
auditable.

### 3. Dispatch and ride-handling engine — launch blocker

- Replace the in-memory nearest-driver helper with PostGIS candidate search
  constrained by city, vehicle type, active/verified status, fresh location,
  driver capacity, and current assignment.
- Build deterministic matching with configurable pickup radius, ETA, distance,
  acceptance/reliability, rider preferences, and fairness constraints. Keep
  the score explainable and versioned; do not make unsupported safety claims.
- Create expiring offers atomically; handle accept/decline/timeout, retries,
  cancellation, no-driver outcomes, scheduled dispatch, and driver/rider
  disconnects idempotently.
- Define and validate every ride-state transition (requested, offered,
  accepted, arrived, started, completed, cancelled, failed) and record an
  immutable event/audit history.
- Add operational queues and dashboards for stuck rides, stale drivers,
  unmatched demand, and failed jobs.
- The standalone dispatch selector now enforces eligibility and deterministic
  proximity/fairness ordering in tests. It does not read persistent driver
  state, calculate road ETAs, create offers, or serve booking requests.

**Exit gate:** automated tests cover races, duplicate requests, stale offers,
driver disconnect, cancellation/refund policy, and no-driver recovery; load
tests meet agreed dispatch latency and concurrency targets.

### 4. Routing, geocoding, and location privacy — launch blocker

- Select a supported routing/geocoding provider or self-hosted OSM stack with
  coverage and terms appropriate for a commercial Delhi NCR mobility service.
- Validate route distance/ETA and instructions separately for bikes, autos,
  and cars; support multi-stop routes, rerouting, avoidances, and meaningful
  degraded-mode behavior.
- Validate coordinates and city boundaries on the server. Minimize location
  precision and retention; require clear driver location permission/status;
  never expose driver coordinates to unrelated users.
- Add provider quotas, caching within license terms, timeouts, health
  monitoring, graceful errors, and a fallback that is not mistaken for
  accurate navigation.

**Exit gate:** field validation against representative NCR routes, provider
terms and attribution reviewed, and no estimated straight-line route is shown
as navigable guidance.

### 5. INR fare policy and payments — launch blocker

- Replace demo USD/cents display and inconsistent seed data with a single
  integer-paise INR model from quote through trip receipt and reporting.
- Store versioned, effective-dated fare rules by city and vehicle type; have
  operations review fees, taxes, surge, cancellation, waiting, discounts, and
  driver earnings.
- Keep live payment processing, card storage, wallet top-ups, passes, refunds,
  and payouts disabled for the no-live-payments pilot. Do not fabricate payment
  authorizations or successful ledger entries in production.
- Decide and document the pilot collection/settlement process, refund and
  cancellation handling, and accounting controls before accepting paid rides.
- Add a real payment provider only after compliance, webhook verification,
  idempotency, reconciliation, refunds, and support runbooks are tested.

**Exit gate:** quotes and receipts are INR and reproducible; all disabled
payment actions fail closed; no production response reports a simulated
payment as captured or settled.

### 6. Safety, support, and customer experience — launch blocker

- Define an operational SOS workflow, emergency contact escalation, trip
  sharing, incident handling, and support coverage before any ride is offered.
- Verify OTPs and sensitive ride actions server-side; protect trip-share
  tokens with expiry/revocation and minimal public data.
- Review chat abuse controls, rate limits, phone privacy, location access,
  cancellation protections, accessibility, and driver/rider communication.
- Add user-visible service limitations and reliable recovery for network loss,
  app reload, and delayed realtime updates.

**Exit gate:** tabletop safety exercises and end-to-end incident tests pass;
public trip links reveal only the minimum required information and can be
revoked.

### 7. Reliability, security, and release engineering — launch blocker

- Add structured redacted logs, error tracking, metrics, alerts, uptime checks,
  and runbooks for authentication, database, storage, realtime, and maps.
- Add request validation, abuse/rate limiting, CSRF/session controls, secure
  headers, dependency scanning, secret scanning, and least-privilege service
  access.
- Establish privacy notices, consent, data-retention/deletion, incident
  response, backup/restore, and applicable India data-protection obligations.
- Add CI for formatting/type checks, unit/integration tests, migration checks,
  production build, and dependency/security review; add staged deploy and
  rollback.
- Set measurable SLOs and alert thresholds with operations before launch.

**Exit gate:** production readiness checks dependencies instead of returning a
constant; restore and rollback are rehearsed; critical test, security, and
operational checks pass.

### 8. Controlled four-city pilot

1. Internal staff-only exercise with synthetic riders/drivers.
2. Invite-only driver onboarding and operations validation city by city.
3. Limited rider cohort in one configured service area; monitor daily.
4. Expand sequentially to the remaining pilot cities only after safety,
   reliability, supply, support, and unit-economics review.

Set cohort size, operating hours, service boundaries, support staffing, and
stop/rollback thresholds with the pilot owner before opening each stage. Do not
enable all four cities merely because their names exist in the database.

## Current launch blockers to track

- [ ] Supabase ride, wallet, and operational persistence/RLS are not integrated.
- [x] Unimplemented production APIs are blocked and auth snapshots exclude
      shared demo data.
- [ ] Configure and test the production invite-email allowlist and invitation
      process before onboarding riders.
- [ ] Pilot city boundaries and INR fare rules are not configured.
- [ ] Operations accounts still need secure manual provisioning; driver
      suspension, online activation, and dispatch authorization are not
      implemented.
- [ ] Ride matching/state handling is still process-local and not concurrency
      safe across server instances.
- [ ] Public OSM tiles and estimated routes are not a production routing
      service.
- [ ] Live payments are intentionally unavailable; demo money and USD-facing
      UI must not reach a production pilot.
- [ ] Safety operations, monitoring, backups, and release gates need owner
      sign-off.
