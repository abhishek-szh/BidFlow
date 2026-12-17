# BidFlow

BidFlow runs freight auctions. A buyer opens a request for quotation (RFQ), and carriers compete by lowering their prices. The buyer chooses which late bids add time and sets a deadline that bidding cannot pass.

## Features

- Create RFQs and track active, upcoming and closed auctions.
- Compare ranked bids, submit lower quotes and review price history.
- Extend bidding for any late bid, a rank change or a new leader. The forced deadline always applies.

## Technology

React, TypeScript and Vite power the frontend. FastAPI serves the built UI and REST API. PostgreSQL stores bids and activity history. Tests use pytest and Playwright.

## Run on Windows

Use Python 3.13 and Node.js 22.12+ with npm. The default setup needs no environment variables. Leave `DATABASE_URL` unset and run these commands from the project folder in PowerShell.

    python -m venv .venv
    .venv\Scripts\python -m pip install -r requirements.txt
    npm.cmd ci
    npm.cmd run build
    npm.cmd run db

Leave that terminal open. When PostgreSQL is ready, open another terminal in the same folder. The first command adds six sample auctions. Skip it for an empty database.

    .venv\Scripts\python seed.py
    .venv\Scripts\python -m uvicorn app:app --port 8140

Open [BidFlow](http://127.0.0.1:8140) or [API docs](http://127.0.0.1:8140/docs). On later runs, start only the database and Uvicorn. Rebuild after editing React. The demo auctions use real deadlines and eventually close. Rerunning the seed skips existing reference IDs.

## Try an auction

Create a new RFQ with the default dates. Set the trigger window to 45 minutes and choose **Any bid**. Submit freight of 100, origin charges of 50 and destination charges of 20 for a single carrier. The total should be ₹170 and the deadline should move by five minutes. Submit a lower freight charge for the same carrier. Rankings should show one current offer, while All bids keeps both submissions.

For a second experiment, choose **L1 change** on a new RFQ. The first bid establishes the leader. A later bid must replace that leader inside the window to extend the auction.

## Tests

With PostgreSQL running and the frontend built, run the following. The browser test uses Microsoft Edge. Each test uses a separate PostgreSQL schema.

    .venv\Scripts\python -m pytest -q

To run just the browser workflow, activate the virtual environment first with `.\.venv\Scripts\Activate.ps1`, then run `npm.cmd test`.

## Linux and macOS setup (reviewed, untested)

Use a non-root account. From the project directory, run:

    python3 -m venv .venv
    source .venv/bin/activate
    python -m pip install -r requirements.txt
    npm ci
    npm run build
    npm run db

In a second terminal, run `source .venv/bin/activate`, optionally run `python seed.py`, then run `python -m uvicorn app:app --port 8140`. For tests, use `npx playwright install chromium` and `python -m pytest -q` with the environment active. Linux may also need Chromium system libraries. If the embedded database package does not support your system, use an existing PostgreSQL server as described below.

## Local configuration

Embedded PostgreSQL uses port 55449. Keep `data/` and `.db-password` private and together. For an existing UTF-8 database, skip the database startup command and set `DATABASE_URL` in each Python terminal using [.env.example](.env.example) as a template. The app reads the process environment. Tests require permission to create schemas.

Keep the app on localhost. Carrier names identify bidders without authentication.

[Design and ER diagram](HLD.md) · [Schema](schema.sql) · [API examples](API.md) · [Test report](TEST_REPORT.md)
