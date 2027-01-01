# Spotter | Weather-aware truck routing

A truck-oriented route comparison tool for the Spotter AI engineering assessment.

## Architecture

Django owns routing-provider access, checkpoint ETAs, weather lookup, and risk scoring. React renders the route comparison and map. No API credentials belong in the frontend.

| Module | Responsibility |
|---|---|
| `backend/routing/providers.py` | External data adapters, unit checks, timeouts and bounded caches |
| `backend/routing/geometry.py` | Decode geometry, sample road miles and interpolate arrival times |
| `backend/routing/risk.py` | Pure risk classification and ranking |
| `backend/routing/service.py` | Deduplicate forecast requests, evaluate intervals, serialize the comparison |
| `backend/spotter/views.py` | Validate requests, enforce reviewer access, return actionable errors |
| `frontend/src/App.tsx` | Trip form and dispatch results |
| `frontend/src/MapView.tsx` | Map lifecycle, layers, interactions and timeline |
| `frontend/src/PlaceInput.tsx` | City search and selection |
| `frontend/src/domain.ts` | Shared response types, labels and display helpers |
| `frontend/src/reviewAccess.ts` | Same-origin reviewer access |

The API supplies the exact UTC forecast-window start. The timeline updates its weather layer independently of route geometry and checkpoints, so scrubbing does not re-upload unchanged route paths to the map worker.

## Assessment decisions
- Stadia Maps (Valhalla) truck routing, up to three distinct routes. No fabricated alternatives if the provider returns fewer.
- Checkpoints are spaced in route miles, not straight-line distance. Maneuver durations are interpolated by decoded geometry distance. ETAs use departure plus cumulative driving time (static routing durations, not traffic predictions or mandatory rest stops).
- Hourly forecasts use UTC and explicit mph/inch units. Rain and showers are combined; hourly precipitation and snowfall totals approximate the requested hourly rates.
- Use the highest applicable wind/rain/snow classification. Shared range endpoints use the more conservative tier, except explicit upper bounds of 1 inch rain and 3 inches snow.
- No Travel is a hard exclusion. Unknown weather is not treated as Low. Among fully evaluated viable routes, prioritize fewest severe miles, fewest high miles, lowest distance-weighted mean risk, then shortest duration.
- Forecasts are guidance and not a substitute for carrier safety procedures, road closures or official weather alerts.
## Local development (Windows or Linux)

Prerequisites: Python 3.12+, Bun, a WebGL-capable browser.

1. From the project root create and activate a Python virtual environment, then `python -m pip install -r requirements.txt`.
2. For long-haul routing add `STADIA_API_KEY=<your key>` to the ignored `backend/.env` file or set it in your environment. In `backend`, run `python manage.py runserver 127.0.0.1:8001`. Without a key local development uses the public Valhalla demo with stricter limits.
3. In a second terminal, go to `frontend`, run `bun install --frozen-lockfile`, then `bun run dev`.
4. Open http://127.0.0.1:5174 and select Compare routes.

Test: from `backend`, run `python -m unittest discover -v` and `python manage.py check`. From `frontend`, run `bun run typecheck` and `bun run build`. For end-to-end browser QA with both local services running: install Playwright Chromium (`bun x playwright install chromium`), then `bun qa/browser-smoke.ts`. Set `QA_CHROMIUM` only to reuse a compatible installed browser executable; `QA_URL` optionally points at a hosted preview. Screenshots stay in the ignored `frontend/qa-artifacts` folder.

## QA record — 2027-01-01

- Live Chicago–Indianapolis route comparison: 185.64, 205.43 and 211.23 miles; 29 checkpoint samples at 25-mile spacing, no missing forecast data. Three distinct route geometries confirmed. Final checkpoints match reported route miles and elapsed seconds. One measured comparison request completed in 2.739 seconds.
- 27 Python unit/service tests passed (including the subsequent code-quality pass), including wind/load boundary cases, precipitation thresholds, weighted scores, unknown data, all blocked, and checkpoint time interpolation.
- TypeScript, Vite production build, Django system check passed. Headless Chromium verified map initialization, route switching, checkpoint detail, forecast scrubber, responsive mobile layout and real city lookup; simulated unavailable provider / all no-travel / fewer routes states correctly shown. Zero page errors.
- During QA a MapLibre worker path failed; explicitly bundled it and verified the fix. Forecast risk categories now have independent heat layers so multiple safe points do not produce a red severe patch.
- The original QA was local; subsequent hosted smoke tests also passed. See Hosted evaluation for provider terms and deployment constraints. Forecast data can change and public API availability is not guaranteed. No Travel is a conservative screening policy, not an official road closure determination.

## Hosted evaluation

Deploy the separate frontend and Django backend together with Vercel Services (the repository includes `vercel.json`). Use the Hobby account only for personal, non-commercial evaluation. Set a randomly generated `REVIEW_TOKEN` and `DJANGO_SECRET_KEY` as production environment variables, plus `STADIA_API_KEY` as a server-only secret. Reviewers receive a private link ending in `#review=<token>` (the fragment is not sent in HTTP requests; the browser retains it in session storage and sends it only to the same-origin API). Do not commit or post the actual token. Local development requires no review token. The hosted API rejects unauthenticated requests before accessing providers; a bounded per-instance rate limiter and short in-memory cache reduce repeated requests. This is not a globally distributed rate limiter, authentication system, or commercial production deployment.

- [Stadia Maps](https://stadiamaps.com/pricing): standard truck routing, non-commercial evaluation, 200,000 shared monthly credits (20 per route request); the hosted API does not fall back to a public demo if its key is missing. [Valhalla public demo](https://valhalla.github.io/valhalla/start/introduction/): fair-use evaluation only, identified with X-Client-Id, no public promotion. A public end-user product should contact the project per their demo guidance or use a dedicated routing provider/instance.
- [Open-Meteo](https://open-meteo.com/en/pricing): free non-commercial evaluation; forecasts may be unavailable. Data licensed CC BY 4.0, geocoding via GeoNames.
- [OpenFreeMap](https://openfreemap.org/): basemap includes OpenStreetMap attribution.
- There is no persistent user/location database. Upstream geographic input is necessary to fetch routes and forecasts. No route is a dispatch clearance; forecasts are estimates.
- Stadia Maps standard truck routing supports endpoints up to 5,000 km apart in a straight line; distance limits remain provider-enforced. Chicago–Anchorage returned 3,577 road miles; New York–Los Angeles returned 2,846. The provider may return fewer than three alternatives. Forecasts expand to cover estimated arrival times (maximum seven days), while the interactive map timeline remains 48 hours. Long routes requiring more than 300 unique forecast locations are rejected in this bounded demo; widen checkpoint spacing.

## First-use UX refinement

User feedback identified unclear interaction affordances and permitted input ranges. The trip form now gives inline constraints, city-selection and search feedback, and a one-click example reset. Route results are prioritized ahead of the map; a linked input snapshot distinguishes stale results from newly edited values. Forecast controls are unavailable until there is data; route and checkpoint controls have visible selection states and keyboard access. The app returns a specific recovery suggestion for trips over the forecast sample limit. Browser tests verify invalid city, weight and date, stale-result recovery, keyboard checkpoint selection and the existing live-route and mobile workflows.

## Map navigation and live adverse-weather QA

Desktop: wheel or trackpad zoom directly over the map, drag to pan, double-click to zoom, keyboard navigation, fit all routes, fullscreen and an imperial scale. Mobile: two-finger gestures interact with the map while one-finger gestures scroll the document. Run bun qa/map-interactions.ts from frontend to verify these behaviors.

Snapshot, January 1, 2027 (live forecasts change): Fresno to Bakersfield, departing 18:00 UTC with 32,000 lb and 25-mile checkpoint spacing. Three routes returned: 108.7 mi and 122.0 mi with severe rainfall (maximum 0.583 in/h); 131.6 mi with no severe checkpoints, recommended despite longer distance (maximum 0.268 in/h). Flagstaff to Phoenix, departing January 2 at 07:00 UTC: high-risk snow (1.13 in/h) and wind (39.3 mph). Chicago to Anchorage at the checked departure: all 145 checkpoints low, maximum wind 13.9 mph, no rain or snow. No thresholds changed to manufacture these outcomes.

Route selection: wider line targets, nearest projected route selection, and a persistent A/B/C switcher inside the map provide alternatives even on shared road segments. Only the selected route displays checkpoint markers; all sampled forecasts remain in the heatmap. The browser test verifies a real click near an inactive line, button/keyboard selection, and map navigation gestures.

## Code quality checks

Install the development-only linter with `python -m pip install -r backend/requirements-dev.txt` from the repository root. Run `python -m ruff check backend` and `python -m ruff format --check backend`. Formatting and lint configuration are checked in. From frontend, run `bun run format:check`, `bun run typecheck` and `bun run build`. The strict TypeScript check also rejects unused locals and parameters.

The deterministic backend suite now tests malformed request fields, malformed provider responses, the server-owned forecast-hour window, an empty route response, and a known No Travel endpoint combined with missing data. These are regression cases, not additional product features. The risk thresholds and recommendation order remain unchanged.

## Interface motion

Route cards use a 280 ms entrance with a 45 ms stagger; selecting routes and inspecting checkpoints uses short opacity and outline transitions. An indeterminate loading bar communicates work without inventing a completion percentage. Existing successful results remain visible while a fresh comparison is pending. Map routes, risk values, and forecast categories are never animated or interpolated, so the data always describes the selected route and hour. CSS honors reduced-motion preferences. Run `bun qa/motion.ts` from frontend (with both services running) for live-route, delayed-response, selection, repeated comparisons, rapid submissions, slider dragging, mobile and reduced-motion checks.

## Departure and display timezones

Each city has an IANA timezone from the geocoder. The planner displays the origin wall-clock time, preserves the selected instant when changing origins, and sends ISO UTC timestamps to the backend. Checkpoints and the forecast timeline show the **compared origin** timezone consistently, including abbreviations, even on cross-timezone trips; this is not the local clock at each individual checkpoint. Ambiguous or nonexistent daylight-saving times are rejected. Run `bun test qa/timezones.test.ts` inside frontend.
