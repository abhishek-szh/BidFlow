# REST API

Base URL http://127.0.0.1:8140/api. Use application/json. [Swagger UI](http://127.0.0.1:8140/docs) provides executable requests. [OpenAPI](http://127.0.0.1:8140/openapi.json) provides the machine-readable schema.

| Method and path | Result |
|---|---|
| GET /auctions | 200 with now and items including status, lowest and suppliers |
| POST /auctions | 201 with the created RFQ, numeric id and current closes |
| GET /auctions/{id} | 200 with configuration, status, now, offers, history and events |
| POST /auctions/{id}/bids | 201 with the recorded quote, generated total and placed timestamp |

Use the numeric id from creation. The reference is a unique uppercased business identifier of 1–40 letters, digits, hyphens or underscores. You can send charges as decimal strings. The API returns totals as JSON numbers. Send time-zone-aware timestamps. Update the dates in the example so bidding is open when you submit a quote.

## Create an RFQ

~~~json
{
  "name": "Pune to Surat",
  "reference": "RFQ-3001",
  "starts": "2030-04-02T09:00:00+05:30",
  "initial_close": "2030-04-02T10:00:00+05:30",
  "forced": "2030-04-02T10:30:00+05:30",
  "pickup": "2030-04-04",
  "enabled": true,
  "window_minutes": 10,
  "extension": 5,
  "trigger_type": "L1 change"
}
~~~

Trigger values are Any bid, Rank change and L1 change. Start must precede initial close and forced close must follow it.

## Submit an offer during the active interval

~~~json
{
  "carrier": "Atlas Freight",
  "freight": "16000.00",
  "origin": "450.00",
  "destination": "500.00",
  "transit": 2,
  "validity": "2030-04-04"
}
~~~

The computed total is 16950.00. Read the detail endpoint for new ranks and close time. Event history is newest insertion first. All bids are sorted by total and ID. A subsequent offer from Atlas must total less than 16950.00.

Errors carry a detail field. 404 indicates an unknown RFQ, 409 a duplicate reference, inactive auction or non-improving offer, 422 invalid fields and 503 a database failure. Review history before retrying a request whose result was lost.
