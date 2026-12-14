# BidFlow high-level design

## Architecture

~~~mermaid
flowchart LR
    UI[React listing and details] -->|REST JSON| API[FastAPI]
    API --> V[Validation and auction rules]
    V -->|One transaction per bid| DB[(PostgreSQL)]
    Timer[Closure task every 2 seconds] --> DB
    UI -->|Poll every 3 seconds| API
    API -->|Static assets| UI
~~~

React fetches the latest data every three seconds. It displays dates in the browser's time zone and counts down from the last server timestamp. FastAPI checks the database clock on each bid, even if the page still shows time left.

## Data model

~~~mermaid
erDiagram
    AUCTIONS ||--o{ BIDS : receives
    AUCTIONS ||--o{ EVENTS : records
    AUCTIONS {
        int id PK
        text reference UK
        text name
        timestamptz starts
        timestamptz initial_close
        timestamptz closes
        timestamptz forced
        date pickup
        boolean enabled
        int window_minutes
        int extension
        text trigger_type
        boolean closed
    }
    BIDS {
        bigint id PK
        int auction_id FK
        text carrier
        text supplier_key
        numeric freight
        numeric origin
        numeric destination
        numeric total
        int transit
        date validity
        timestamptz placed
    }
    EVENTS {
        bigint id PK
        int auction_id FK
        timestamptz occurred
        text kind
        text message
        timestamptz previous_close
        timestamptz updated_close
    }
~~~

Each auction has an initial close, a current close and a forced close. PostgreSQL adds the three charges using exact decimals. Every accepted quote gets its own row. The events table records what changed and why.

## What happens when a quote arrives?

1. FastAPI locks the auction row and then checks the database time. A second bid for this auction must wait. Other auctions can continue. Bidding starts at the start time and stops exactly at the current close.
2. The server compares carrier names after ignoring case and extra spaces. A repeat quote must beat that carrier's previous total.
3. The server saves the quote and ranks the latest offer from each carrier by total. The earlier accepted quote wins a tie. It compares the old and new positions and logs each existing supplier who moved.
4. The server checks the rule below. If it applies, it adds up to Y minutes to the current close, limited by the time left before forced close. It logs the reason and both deadlines.
5. PostgreSQL saves the bid, events and deadline together. If one write fails, the whole transaction rolls back.

## When do we add time?

Extensions must be enabled. The window starts exactly X minutes before the current close. Each extension moves the window.

| Rule | What qualifies |
|---|---|
| Any bid | Every accepted bid, including the first |
| Rank change | An existing supplier moves up or down |
| L1 change | A different supplier replaces an existing leader |

The first quote establishes the leader. A new supplier at the bottom changes no existing ranks. X and Y each accept 1 to 10,080 whole minutes. Transit takes 1 to 3,650 days. Pickup and validity dates are descriptive.

Every two seconds a background task logs closures, including any missed during downtime. A database index prevents duplicate closure entries. A deadline that reached the forced limit produces Force Closed. Earlier deadlines stay Closed. The status and bid checks work even if the task runs late.

## Cost and limits

For B historical bids and S suppliers, one ranking query scans up to B bids and sorts S offers. If PostgreSQL also needs to sort the history, this costs up to O(B log B + S log S). The server ranks twice per bid and keeps O(S) working data. Checking the time limit takes O(1).

The details page downloads all bids and events on each refresh. For larger auctions, paginate history, store current offers separately and send change notifications. Before opening bidding to real suppliers, require authenticated accounts and check RFQ permissions.
