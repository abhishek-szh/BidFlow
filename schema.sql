CREATE TABLE IF NOT EXISTS auctions (
 id serial PRIMARY KEY,
 name text NOT NULL, reference text UNIQUE NOT NULL,
 starts timestamptz NOT NULL, initial_close timestamptz NOT NULL,
 closes timestamptz NOT NULL, forced timestamptz NOT NULL, pickup date NOT NULL,
 enabled boolean NOT NULL, window_minutes int NOT NULL CHECK(window_minutes BETWEEN 1 AND 10080),
 extension int NOT NULL CHECK(extension BETWEEN 1 AND 10080),
 trigger_type text NOT NULL CHECK(trigger_type IN ('Any bid','Rank change','L1 change')),
 closed boolean NOT NULL DEFAULT false,
 CHECK(starts < initial_close AND initial_close < forced AND initial_close <= closes AND closes <= forced)
);
CREATE INDEX IF NOT EXISTS pending ON auctions(closes) WHERE NOT closed;
CREATE TABLE IF NOT EXISTS bids (
 id bigserial PRIMARY KEY, auction_id int NOT NULL REFERENCES auctions,
 carrier text NOT NULL, supplier_key text NOT NULL,
 freight numeric(14,2) NOT NULL CHECK(freight>=0),
 origin numeric(14,2) NOT NULL CHECK(origin>=0),
 destination numeric(14,2) NOT NULL CHECK(destination>=0),
 total numeric(15,2) GENERATED ALWAYS AS (freight+origin+destination) STORED,
 transit int NOT NULL CHECK(transit>0), validity date NOT NULL, placed timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS offers ON bids(auction_id,supplier_key,id DESC);
CREATE TABLE IF NOT EXISTS events (
 id bigserial PRIMARY KEY, auction_id int NOT NULL REFERENCES auctions,
 occurred timestamptz NOT NULL, kind text NOT NULL, message text NOT NULL,
 previous_close timestamptz, updated_close timestamptz
);
CREATE INDEX IF NOT EXISTS timeline ON events(auction_id,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS one_closure ON events(auction_id) WHERE kind='Closure';
