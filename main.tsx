import { createElement, useState, useEffect, useRef, type SubmitEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  Truck,
  Plus,
  Search,
  ArrowLeft,
  ChevronRight,
  Clock3,
  X,
  Activity,
  ArrowUpRight,
  History,
  type IconNode,
} from "lucide";
import "./style.css";

function Icon({ nodes }: { nodes: IconNode }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true">
      {nodes.map(([tag, attributes], index) =>
        createElement(tag, { ...attributes, key: index }),
      )}
    </svg>
  );
}

type Auction = {
  id: number;
  reference: string;
  name: string;
  starts: string;
  initial_close: string;
  closes: string;
  forced: string;
  pickup: string;
  enabled: boolean;
  window_minutes: number;
  extension: number;
  trigger_type: string;
  status: string;
};
type Summary = Auction & {
  lowest: number | null;
  suppliers: number;
};
type Bid = {
  id: number;
  rank?: number;
  carrier: string;
  freight: number;
  origin: number;
  destination: number;
  total: number;
  placed: string;
  validity: string;
  transit: number;
};
type Log = {
  id: number;
  occurred: string;
  kind: string;
  message: string;
  previous_close: string | null;
  updated_close: string | null;
};
type Detail = Auction & {
  now: string;
  offers: Bid[];
  history: Bid[];
  events: Log[];
};
type Listing = { now: string; items: Summary[] };
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const statuses = ["All", "Active", "Upcoming", "Closed", "Force Closed"];
const money = (n: number) =>
  n.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  });
const stamp = (s: string) =>
  new Date(s).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
function local(t: number) {
  const d = new Date(t);
  return new Date(t - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function duration(ms: number) {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(secs / 3600), Math.floor(secs / 60) % 60, secs % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
function Badge({ s }: { s: string }) {
  return <span className={"badge s" + statuses.indexOf(s)}>{s}</span>;
}
async function request(path: string, body?: object) {
  const r = await fetch(
    "/api/auctions" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!r.headers.get("content-type")?.includes("application/json"))
    throw Error("Server unavailable");
  const value = await r.json();
  if (!r.ok)
    throw Error(
      Array.isArray(value.detail)
        ? value.detail
            .map(
              (e: { loc: string[]; msg: string }) =>
                e.loc.slice(1).join(" ") + " " + e.msg,
            )
            .join(", ")
        : value.detail,
    );
  return value;
}
function Directory({
  items,
  create,
}: {
  items: Summary[];
  create: () => void;
}) {
  const [tab, setTab] = useState("All"),
    [search, setSearch] = useState("");
  const rows = items.filter(
    (auction) =>
      (tab === "All" || tab === auction.status) &&
      (auction.name + " " + auction.reference)
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
  );
  return (
    <>
      <div className="title">
        <div>
          <h1>Auctions</h1>
          <small>Manage freight RFQs and track supplier bids.</small>
        </div>
        <button onClick={create}>
          <Icon nodes={Plus} />
          Create RFQ
        </button>
      </div>
      <div className="panel">
        <div className="tools">
          <div className="tabs">
            {statuses.map((s) => (
              <button
                key={s}
                aria-pressed={s === tab}
                onClick={() => setTab(s)}
              >
                {s}{" "}
                <b>
                  {s === "All"
                    ? items.length
                    : items.filter((auction) => auction.status === s).length}
                </b>
              </button>
            ))}
          </div>
          <label className="search">
            <Icon nodes={Search} />
            <input
              type="search"
              aria-label="Search RFQs"
              placeholder="Search RFQ or ID"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "RFQ / Reference",
                  "Status",
                  "Lowest bid",
                  "Bid close",
                  "Forced close",
                  "",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((auction) => (
                <tr key={auction.id}>
                  <td>
                    <a href={"#" + auction.id}>
                      <span className="truck">
                        <Icon nodes={Truck} />
                      </span>
                      <div>
                        {auction.name}
                        <small>{auction.reference}</small>
                      </div>
                    </a>
                  </td>
                  <td>
                    <Badge s={auction.status} />
                  </td>
                  <td>
                    <strong>
                      {auction.lowest == null ? "—" : money(auction.lowest)}
                    </strong>
                    <small>
                      {auction.suppliers} supplier
                      {auction.suppliers === 1 ? "" : "s"}
                    </small>
                  </td>
                  <td>{stamp(auction.closes)}</td>
                  <td>{stamp(auction.forced)}</td>
                  <td>
                    <a
                      aria-label={"Open " + auction.reference}
                      href={"#" + auction.id}
                    >
                      <Icon nodes={ChevronRight} />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <p className="empty">
            {items.length
              ? "No matching RFQs"
              : "Create your first RFQ to start receiving quotes."}
          </p>
        )}
        <footer>
          {rows.length} RFQs · Times in {timeZone}
        </footer>
      </div>
    </>
  );
}
function Details({
  data,
  now,
  bid,
}: {
  data: Detail;
  now: number;
  bid: () => void;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const rows = showHistory ? data.history : data.offers;
  const active = data.status === "Active",
    upcoming = data.status === "Upcoming";
  const remaining = Date.parse(upcoming ? data.starts : data.closes) - now;
  return (
    <>
      <a className="back" href="#">
        <Icon nodes={ArrowLeft} />
        All auctions
      </a>
      <div className="title">
        <div>
          <small>{data.reference}</small>
          <h1>
            {data.name} <Badge s={data.status} />
          </h1>
        </div>
        <button disabled={!active || remaining <= 0} onClick={bid}>
          <Icon nodes={Plus} />
          Submit quote
        </button>
      </div>
      <div className="panel facts">
        {[
          [
            "Lowest bid",
            data.offers.length ? money(data.offers[0].total) : "—",
          ],
          [upcoming ? "Starts in" : "Time remaining", duration(remaining)],
          ["Current close", stamp(data.closes)],
          ["Forced close", stamp(data.forced)],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <div className="panel">
        <div className="tabs">
          <button
            aria-pressed={!showHistory}
            onClick={() => setShowHistory(false)}
          >
            Rankings <b>{data.offers.length}</b>
          </button>
          <button
            aria-pressed={showHistory}
            onClick={() => setShowHistory(true)}
          >
            All bids <b>{data.history.length}</b>
          </button>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  showHistory ? "Bid" : "Rank",
                  "Carrier",
                  "Total",
                  "Freight",
                  "Origin",
                  "Destination",
                  "Transit",
                  "Valid until",
                  "Submitted",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td>
                    <b className={!showHistory && b.rank === 1 ? "winner" : ""}>
                      {showHistory ? "#" + b.id : "L" + b.rank}
                    </b>
                  </td>
                  <td>{b.carrier}</td>
                  <td>
                    <strong>{money(b.total)}</strong>
                  </td>
                  <td>{money(b.freight)}</td>
                  <td>{money(b.origin)}</td>
                  <td>{money(b.destination)}</td>
                  <td>{b.transit} days</td>
                  <td>{b.validity}</td>
                  <td>{stamp(b.placed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p className="empty">No quotes submitted yet.</p>}
      </div>
      <div className="columns">
        <div className="panel">
          <h2>
            <Icon nodes={Clock3} />
            Auction configuration
          </h2>
          <dl>
            {[
              ["Bid start", stamp(data.starts)],
              ["Initial close", stamp(data.initial_close)],
              ["Pickup / service", data.pickup],
              ["British auction", data.enabled ? "Enabled" : "Disabled"],
              ["Trigger", data.enabled ? data.trigger_type : "—"],
              ["Trigger window", data.window_minutes + " min"],
              ["Extension", data.extension + " min"],
              ["Time zone", timeZone],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="panel">
          <h2>
            <Icon nodes={History} />
            Activity history
          </h2>
          <div className="log">
            {data.events.map((e) => (
              <article key={e.id}>
                <small>{stamp(e.occurred)}</small>
                <strong>{e.kind}</strong> · {e.message}
                {e.previous_close && e.updated_close && (
                  <div>
                    {stamp(e.previous_close)} → {stamp(e.updated_close)}
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
function Form({
  auction,
  now,
  close,
  done,
}: {
  auction?: Detail;
  now: number;
  close: () => void;
  done: (id: number) => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [enabled, setEnabled] = useState(true),
    [total, setTotal] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const start = useRef(now).current;
  const fields = ["freight", "origin", "destination"];
  async function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      if (!auction)
        for (const key of ["starts", "initial_close", "forced"])
          data[key] = new Date(String(data[key])).toISOString();
      const result = await request(
        auction ? "/" + auction.id + "/bids" : "",
        auction ? data : { window_minutes: 10, extension: 5, ...data, enabled },
      );
      done(auction?.id ?? result.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="form-title"
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else close();
      }}
    >
      <form
        onSubmit={save}
        onInput={(e) => {
          if (auction) {
            const data = new FormData(e.currentTarget);
            setTotal(
              fields.reduce(
                (t, f) => t + Math.round(Number(data.get(f)) * 100),
                0,
              ) / 100,
            );
          }
        }}
      >
        <div className="between">
          <h2 id="form-title">{auction ? "Submit quote" : "Create RFQ"}</h2>
          <button
            type="button"
            className="plain"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <Icon nodes={X} />
          </button>
        </div>
        {auction ? (
          <>
            <small>
              {auction.reference} · {auction.name}
            </small>
            <label>
              Carrier name
              <input required name="carrier" list="carriers" maxLength={100} />
            </label>
            <datalist id="carriers">
              {auction.offers.map((b) => (
                <option key={b.id}>{b.carrier}</option>
              ))}
            </datalist>
            <div className="grid">
              {fields.map((f) => (
                <label key={f}>
                  {f[0].toUpperCase() + f.slice(1)} charges
                  <input
                    name={f}
                    type="number"
                    required
                    min="0"
                    step=".01"
                    defaultValue={f === "freight" ? "" : 0}
                  />
                </label>
              ))}
              <label>
                Transit time (days)
                <input
                  name="transit"
                  type="number"
                  min={1}
                  max={3650}
                  required
                />
              </label>
            </div>
            <label>
              Quote valid until
              <input
                name="validity"
                type="date"
                required
                defaultValue={auction.pickup}
              />
            </label>
            <div className="between sum">
              Total quote<strong>{money(total)}</strong>
            </div>
            <small>
              Use the same carrier name to improve your previous price.
            </small>
          </>
        ) : (
          <>
            <div className="grid">
              <label>
                RFQ name
                <input
                  required
                  name="name"
                  maxLength={100}
                  placeholder="Mumbai to Delhi"
                />
              </label>
              <label>
                Reference ID
                <input
                  required
                  name="reference"
                  maxLength={40}
                  placeholder="RFQ-001"
                />
              </label>
              {[
                ["starts", "Bid start", 0],
                ["initial_close", "Initial close", 30],
                ["forced", "Forced close", 60],
                ["pickup", "Pickup / service date", 4320],
              ].map(([key, label, minutes]) => (
                <label key={key}>
                  {label}
                  <input
                    name={String(key)}
                    required
                    type={key === "pickup" ? "date" : "datetime-local"}
                    defaultValue={local(start + Number(minutes) * 60000).slice(
                      0,
                      key === "pickup" ? 10 : 16,
                    )}
                  />
                </label>
              ))}
            </div>
            <small>Local time · {timeZone}</small>
            <label className="check">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              British auction extensions
            </label>
            <div hidden={!enabled}>
              <div className="grid">
                <label>
                  Trigger window (min)
                  <input
                    type="number"
                    name="window_minutes"
                    disabled={!enabled}
                    required
                    min={1}
                    max={10080}
                    defaultValue={10}
                  />
                </label>
                <label>
                  Extension (min)
                  <input
                    name="extension"
                    disabled={!enabled}
                    type="number"
                    required
                    min={1}
                    max={10080}
                    defaultValue={5}
                  />
                </label>
              </div>
              <label>
                Extend on
                <select name="trigger_type">
                  <option>Any bid</option>
                  <option>Rank change</option>
                  <option>L1 change</option>
                </select>
              </label>
            </div>
          </>
        )}
        {error && <div role="alert">{error}</div>}
        <button disabled={busy}>
          {busy ? "Saving…" : auction ? "Submit quote" : "Create RFQ"}
        </button>
      </form>
    </dialog>
  );
}
function App() {
  const [id, navigate] = useState(location.hash.slice(1)),
    [modal, show] = useState(false),
    [version, reload] = useState(0);
  const [data, setData] = useState<Detail | Listing>(),
    [error, setError] = useState(""),
    [now, setNow] = useState(Date.now());
  useEffect(() => {
    function route() {
      show(false);
      setData(undefined);
      setError("");
      navigate(location.hash.slice(1));
    }
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, []);
  useEffect(() => {
    let cancelled = false,
      timer = 0,
      ticker = 0;
    async function sync() {
      try {
        if (id && !/^\d+$/.test(id)) throw Error("Unknown RFQ");
        const next = await request(id ? "/" + id : "");
        if (cancelled) return;
        setData(next);
        const serverTime = Date.parse(next.now);
        const receivedAt = performance.now();
        setNow(serverTime);
        // Measure elapsed time since the last response, even if the tab was sleeping.
        clearInterval(ticker);
        if (id)
          ticker = window.setInterval(
            () => setNow(serverTime + performance.now() - receivedAt),
            1000,
          );
        setError("");
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
      if (!cancelled) timer = window.setTimeout(sync, 3000);
    }
    sync();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearInterval(ticker);
    };
  }, [id, version]);
  const detail = data && "offers" in data ? data : undefined;
  return (
    <>
      <header>
        <nav>
          <a href="#" className="logo">
            <Icon nodes={Layers} />
            BidFlow
          </a>
          <a className="selected" href="#">
            Auctions
          </a>
          <span className="live">
            <Icon nodes={Activity} />
            {error ? "Offline" : data ? "Live updates" : "Connecting"}
          </span>
          <a href="/docs" target="_blank" rel="noopener">
            API docs
            <Icon nodes={ArrowUpRight} />
          </a>
        </nav>
      </header>
      <main>
        {error && <p role="alert">{error}</p>}
        {data &&
          ("items" in data ? (
            <Directory items={data.items} create={() => show(true)} />
          ) : (
            <Details data={data} now={now} bid={() => show(true)} />
          ))}
      </main>
      {modal && (
        <Form
          auction={detail}
          now={now}
          close={() => show(false)}
          done={(n) => {
            show(false);
            if (id) reload((x) => x + 1);
            else location.hash = String(n);
          }}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
