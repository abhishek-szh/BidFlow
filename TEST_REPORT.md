# BidFlow v4 test report

15 December 2026 · Windows x64 · Python 3.13.2 · Node 26.13.0 · PostgreSQL 19 · Edge

## Results

| Check | Observed result |
|---|---|
| Python dependency consistency | pip check passed |
| Python import scan | No unused imports found in app.py, seed.py or test_app.py |
| npm install | 42 packages audited, zero reported vulnerabilities |
| npm run build | TypeScript checks and Vite 7.3.8 passed. Bundle built in 1.63 seconds with no warnings. |
| python -B -m pytest -p no:cacheprovider -W error -q | 14 passed in 23.30 seconds. No warnings. |
| Independent temp copy | 14 passed in 23.15 seconds with warnings treated as errors |
| Startup from outside the project directory | Uvicorn on port 8141 returned HTTP 200 for /, /docs, /openapi.json and /api/auctions |

Tests used isolated schemas in the running PostgreSQL instance. The suite covers bid validation, ties, rankings, all three triggers, disabled extensions, repeated extensions, deadline limits, concurrency, persistence, rollback and the Edge workflow. The browser test checks two open pages and a narrow viewport.

## Warning investigation

The original Starlette TestClient warned when it fell back to httpx. FastAPI 0.168.1 and Starlette 1.10.0 passed with httpx2 and httpcore2 2.18.1. The requirements replace the old client stack and remove its unused certifi dependency.

Vite reported use-client directives in the React icon wrapper. A Vite 8 trial also reported them. The final version retains Vite 7 and renders the corresponding Lucide SVG data directly. A before-and-after Edge comparison checked SVG contents, width, stroke color, viewBox and stroke width on the list, creation dialog and details page. All matched. No warning filters were added.

npm separately reported that the embedded PostgreSQL and esbuild installation scripts are outside its allowScripts list. No automatic approvals were added.

## Local concurrency and load check

A temporary test started one Uvicorn server and used eight HTTP workers on one RFQ in an isolated schema. Each row describes one batch in the final run. Times include local HTTP and database work. The 95th percentile is the nearest-rank value.

| Batch | Outcome | Requests/s | Median | 95th percentile |
|---|---|---:|---:|---:|
| 32 different carriers | 32 accepted | 63.5 | 100.2 ms | 168.0 ms |
| 8 identical bids from one carrier | 1 accepted, 7 expected conflicts | 43.4 | 93.3 ms | 178.3 ms |
| 80 detail reads | 80 successful | 50.1 | 144.1 ms | 206.1 ms |

The server recorded 33 bids, 33 distinct ranks, the expected leader and exactly three extensions up to the forced close. The final detail response contained 560 events, including rank changes. Repeated full-history reads can become expensive as participation grows. The auction lock also serializes writes for the same RFQ.

## Scope

Only Windows was executed. Linux and macOS paths, environment variables, startup commands and browser selection were reviewed but not run. The temporary Python environment was created for the dependency trials. The final working directory used an incremental install. This run did not verify a fresh database bootstrap, operating-system shutdown signals, a clean-machine installation, sustained production capacity or multi-server deployment.
