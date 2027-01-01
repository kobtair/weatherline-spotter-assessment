import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import {
  Route,
  Truck,
  Wind,
  CloudRain,
  Snowflake,
  MapPin,
  ArrowRight,
  ShieldCheck,
  Clock3,
  AlertTriangle,
  Compass,
} from "lucide-react";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
maplibregl.setWorkerUrl(workerUrl);
const linkToken = new URLSearchParams(location.hash.slice(1)).get("review");
if (linkToken) {
  sessionStorage.setItem("weatherline-review", linkToken);
  history.replaceState(null, "", location.pathname + location.search);
}
const reviewHeaders = () => ({
  "X-Review-Token": sessionStorage.getItem("weatherline-review") || "",
});

type Risk = "LOW" | "MODERATE" | "HIGH" | "SEVERE" | "NO_TRAVEL" | "UNKNOWN";
type Place = { name: string; lat: number; lon: number };
type Weather = {
  wind_mph: number | null;
  rain_in: number | null;
  snow_in: number | null;
  risk?: Risk;
  hour?: string;
};
type Checkpoint = {
  mile: number;
  latitude: number;
  longitude: number;
  eta: string;
  weather: Weather;
  risk: Risk;
  reasons: string[];
  forecast: Weather[];
};
type Trip = {
  id: number;
  miles: number;
  duration_seconds: number;
  geometry: [number, number][];
  checkpoints: Checkpoint[];
  segments: { miles: number; risk: Risk }[];
  summary: {
    severe_miles: number;
    high_miles: number;
    no_travel_miles: number;
    unknown_miles: number;
    average_risk: number | null;
    eligible: boolean;
  };
};
type Comparison = {
  routes: Trip[];
  recommended_id: number | null;
  warning: string | null;
};
const labels: Record<Risk, string> = {
  LOW: "Low",
  MODERATE: "Moderate",
  HIGH: "High",
  SEVERE: "Severe",
  NO_TRAVEL: "No travel",
  UNKNOWN: "Unknown",
};
const colors: Record<Risk, string> = {
  LOW: "#2b9d83",
  MODERATE: "#d9a823",
  HIGH: "#e67e35",
  SEVERE: "#c73b3b",
  NO_TRAVEL: "#692b54",
  UNKNOWN: "#8b98a3",
};
const routeColors = ["#126e80", "#567fa8", "#8b7b58"];
const chicago = { name: "Chicago, Illinois, US", lat: 41.8781, lon: -87.6298 };
const indy = { name: "Indianapolis, Indiana, US", lat: 39.7684, lon: -86.1581 };
const duration = (seconds: number) =>
  Math.floor(seconds / 3600) + "h " + Math.round((seconds % 3600) / 60) + "m";
const dateLocal = () => {
  const d = new Date(Date.now() + 15 * 60000);
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
const stamp = (s: string) =>
  new Date(s).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

function PlaceInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Place | null;
  onChange: (v: Place | null) => void;
}) {
  const [query, setQuery] = useState(value?.name || "");
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (value?.name === query || query.length < 2) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setPending(true);
      try {
        const r = await fetch("/api/places?q=" + encodeURIComponent(query), {
          signal: controller.signal,
          headers: reviewHeaders(),
        });
        const j = await r.json();
        setSuggestions(j.places || []);
      } catch {
      } finally {
        if (!controller.signal.aborted) setPending(false);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, value]);
  return (
    <div className="place">
      <label>{label}</label>
      <div className="input-icon">
        <MapPin size={16} />
        <input
          aria-label={label}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            onChange(null);
          }}
          placeholder="Search US city"
        />
        {pending && <span className="spinner" />}
      </div>
      {suggestions.length > 0 && (
        <div className="suggestions">
          {suggestions.map((p) => (
            <button
              type="button"
              key={p.name + p.lat}
              onClick={() => {
                setQuery(p.name);
                onChange(p);
                setSuggestions([]);
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function MapView({
  routes,
  active,
  hour,
  base,
  onSelect,
  onCheckpoint,
}: {
  routes: Trip[];
  active: number;
  hour: number;
  base: number;
  onSelect: (id: number) => void;
  onCheckpoint: (p: Checkpoint) => void;
}) {
  const node = useRef<HTMLDivElement>(null),
    mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false),
    [mapError, setMapError] = useState(false);
  const callbacks = useRef({ onSelect, onCheckpoint, routes });
  callbacks.current = { onSelect, onCheckpoint, routes };
  useEffect(() => {
    if (!node.current) return;
    const map = new maplibregl.Map({
      container: node.current,
      style: "https://tiles.openfreemap.org/styles/positron",
      center: [-87.2, 40.8],
      zoom: 6,
    });
    mapRef.current = map;
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: true }),
      "top-right",
    );
    map.on("load", () => {
      map.addSource("routes", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addSource("points", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addSource("forecast", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      // One heat layer per risk category: overlapping low-risk samples cannot falsely appear severe.
      for (const risk of [
        "LOW",
        "MODERATE",
        "HIGH",
        "SEVERE",
        "NO_TRAVEL",
      ] as Risk[]) {
        map.addLayer({
          id: "forecast-heat-" + risk,
          type: "heatmap",
          source: "forecast",
          filter: ["==", ["get", "risk"], risk],
          paint: {
            "heatmap-weight": 0.8,
            "heatmap-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              4,
              24,
              9,
              55,
            ],
            "heatmap-opacity": 0.55,
            "heatmap-color": [
              "interpolate",
              ["linear"],
              ["heatmap-density"],
              0,
              "rgba(0,0,0,0)",
              0.2,
              colors[risk],
              1,
              colors[risk],
            ],
          },
        });
      }
      map.addLayer({
        id: "route-casing",
        type: "line",
        source: "routes",
        paint: {
          "line-color": "#fff",
          "line-width": ["case", ["get", "active"], 9, 6],
          "line-opacity": 0.9,
        },
        layout: { "line-join": "round", "line-cap": "round" },
      });
      map.addLayer({
        id: "route-lines",
        type: "line",
        source: "routes",
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["get", "active"], 6, 3.5],
          "line-opacity": ["case", ["get", "active"], 1, 0.75],
        },
        layout: { "line-join": "round", "line-cap": "round" },
      });
      map.addLayer({
        id: "checkpoint-dots",
        type: "circle",
        source: "points",
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": ["case", ["get", "active"], 6.8, 3.8],
          "circle-stroke-color": "#fff",
          "circle-stroke-width": 1.8,
        },
      });
      map.on("click", "route-lines", (e) => {
        const id = e.features?.[0]?.properties.id;
        if (typeof id === "number") callbacks.current.onSelect(id);
      });
      map.on("click", "checkpoint-dots", (e) => {
        const prop = e.features?.[0]?.properties;
        if (prop) {
          const p = callbacks.current.routes.find((r) => r.id === prop.id)
            ?.checkpoints[prop.index];
          if (p) {
            callbacks.current.onSelect(prop.id);
            callbacks.current.onCheckpoint(p);
          }
        }
      });
      for (const layer of ["route-lines", "checkpoint-dots"]) {
        map.on(
          "mouseenter",
          layer,
          () => (map.getCanvas().style.cursor = "pointer"),
        );
        map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
      }
      setReady(true);
      setMapError(false);
    });
    map.once("error", () => setMapError(true));
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(node.current);
    return () => {
      observer.disconnect();
      map.remove();
    };
  }, []);
  useEffect(() => {
    if (!ready || !mapRef.current || !routes.length) return;
    const bounds = new maplibregl.LngLatBounds();
    routes.forEach((r) => r.geometry.forEach((p) => bounds.extend(p)));
    mapRef.current.fitBounds(bounds, {
      padding: 65,
      maxZoom: 10,
      duration: 750,
    });
  }, [ready, routes]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const ordered = [...routes].sort(
      (a, b) => Number(a.id === active) - Number(b.id === active),
    );
    (map.getSource("routes") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: ordered.map((r) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: r.geometry },
        properties: {
          id: r.id,
          active: r.id === active,
          color: routeColors[r.id],
        },
      })),
    });
    (map.getSource("points") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: ordered.flatMap((r) =>
        r.checkpoints.map((p, index) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
          properties: {
            id: r.id,
            index,
            active: r.id === active,
            color: colors[p.risk],
          },
        })),
      ),
    });
    const target = base + hour * 3600000;
    (map.getSource("forecast") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: routes.flatMap((r) =>
        r.checkpoints.flatMap((p) => {
          const f = p.forecast.find(
            (w) => w.hour && Date.parse(w.hour) === target,
          );
          return f && f.risk && f.risk !== "UNKNOWN"
            ? [
                {
                  type: "Feature" as const,
                  geometry: {
                    type: "Point" as const,
                    coordinates: [p.longitude, p.latitude],
                  },
                  properties: { risk: f.risk },
                },
              ]
            : [];
        }),
      ),
    });
  }, [ready, routes, active, hour, base]);
  return (
    <div className="map-shell" data-map-ready={ready}>
      <div className="map" ref={node} />
      {mapError && !ready && (
        <div className="map-error">
          Basemap temporarily unavailable. Route data can still be reviewed in
          the checkpoint table.
        </div>
      )}
    </div>
  );
}
function RiskBadge({ risk }: { risk: Risk }) {
  return (
    <span className="risk-badge" style={{ color: colors[risk] }}>
      <i style={{ background: colors[risk] }} />
      {labels[risk]}
    </span>
  );
}
function App() {
  const [origin, setOrigin] = useState<Place | null>(chicago),
    [destination, setDestination] = useState<Place | null>(indy),
    [departure, setDeparture] = useState(dateLocal),
    [weight, setWeight] = useState("32000"),
    [interval, setInterval] = useState(25);
  const [result, setResult] = useState<Comparison | null>(null),
    [active, setActive] = useState(0),
    [hour, setHour] = useState(0),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [point, setPoint] = useState<Checkpoint | null>(null),
    [base, setBase] = useState(Math.floor(Date.now() / 3600000) * 3600000);
  const chosen = result?.routes.find((r) => r.id === active);
  const best = result?.routes.find((r) => r.id === result.recommended_id);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!origin || !destination) {
      setError("Select both cities from the search results.");
      return;
    }
    setError("");
    setLoading(true);
    setPoint(null);
    try {
      const response = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...reviewHeaders() },
        body: JSON.stringify({
          origin: [origin.lat, origin.lon],
          destination: [destination.lat, destination.lon],
          departure: new Date(departure).toISOString(),
          weight: Number(weight),
          interval,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Route planning failed");
      setResult(data);
      setActive(data.recommended_id ?? data.routes[0]?.id ?? 0);
      setBase(Math.floor(Date.now() / 3600000) * 3600000);
      setHour(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to calculate routes.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <main>
      <header>
        <div className="brand">
          <div className="mark">
            <Route size={25} />
          </div>
          <div>
            <h1>
              weatherline<span>.</span>
            </h1>
            <p>TRUCK ROUTE INTELLIGENCE</p>
          </div>
        </div>
        <div className="header-right">
          <span className="live-dot" /> Live forecast · US corridors{" "}
          <span className="header-divider" /> <Truck size={19} /> Dispatcher
          view
        </div>
      </header>
      <div className="workspace">
        <aside>
          <div className="eyebrow">01 / TRIP CONFIGURATION</div>
          <h2>Plan the safe way.</h2>
          <p className="sub">
            Compare routes with weather at the time your truck reaches each
            checkpoint.
          </p>
          <form onSubmit={submit}>
            <PlaceInput label="Origin" value={origin} onChange={setOrigin} />
            <div className="connector" />
            <PlaceInput
              label="Destination"
              value={destination}
              onChange={setDestination}
            />
            <label>Departure (your local time)</label>
            <input
              type="datetime-local"
              value={departure}
              onChange={(e) => setDeparture(e.target.value)}
              required
            />
            <label>
              Load weight <span className="muted">lb</span>
            </label>
            <input
              type="number"
              min="0"
              max="100000"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              required
            />
            <label>Checkpoint spacing</label>
            <div className="segmented">
              {[10, 25, 50].map((n) => (
                <button
                  className={interval === n ? "selected" : ""}
                  type="button"
                  key={n}
                  onClick={() => setInterval(n)}
                >
                  {n} mi
                </button>
              ))}
            </div>
            <button className="primary" disabled={loading} type="submit">
              {loading ? (
                <>
                  <span className="spinner" /> Calculating routes…
                </>
              ) : (
                <>
                  Compare routes <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>
          {error && (
            <div className="notice error">
              <AlertTriangle size={16} />
              {error}
              {result && " Showing last successful comparison."}
            </div>
          )}
          <div className="rules">
            <ShieldCheck size={21} />
            <div>
              <strong>Safety-first ranking</strong>
              <p>
                No-travel conditions exclude a route. Then compare severe miles,
                high miles, average risk and time.
              </p>
            </div>
          </div>
          <div className="aside-footer">
            Weather forecasts are advisory. Verify road conditions and carrier
            requirements before departure.
          </div>
        </aside>
        <section className="content">
          <div className="title-row">
            <div>
              <div className="eyebrow">02 / ROUTE OVERVIEW</div>
              <h2>See the road ahead.</h2>
            </div>
            <div className="tag">
              <Compass size={16} /> Arrival-based risk
            </div>
          </div>
          <div className="map-card">
            <MapView
              routes={result?.routes || []}
              active={active}
              hour={hour}
              base={base}
              onSelect={(id) => {
                setActive(id);
                setPoint(null);
              }}
              onCheckpoint={setPoint}
            />
            {point && (
              <div className="checkpoint-overlay" role="status">
                <button
                  aria-label="Close checkpoint"
                  onClick={() => setPoint(null)}
                >
                  ×
                </button>
                <strong>
                  Mile {point.mile.toFixed(1)} · {stamp(point.eta)}
                </strong>
                <RiskBadge risk={point.risk} />
                <div className="point-weather">
                  <span>
                    <Wind size={14} />
                    {point.weather.wind_mph ?? "—"} mph
                  </span>
                  <span>
                    <CloudRain size={14} />
                    {point.weather.rain_in?.toFixed(2) ?? "—"} in/h
                  </span>
                  <span>
                    <Snowflake size={14} />
                    {point.weather.snow_in?.toFixed(2) ?? "—"} in/h
                  </span>
                </div>
                <small>{point.reasons.join(", ")}</small>
              </div>
            )}
            <div className="map-legend">
              {(Object.keys(labels) as Risk[]).map((r) => (
                <RiskBadge key={r} risk={r} />
              ))}
            </div>
            {loading && (
              <div className="map-loading">
                <span className="spinner" /> Matching routes to hourly weather…
              </div>
            )}
            <div className="timeline">
              <div>
                <strong>Forecast heatmap</strong>
                <small>
                  Conditions at selected hour, separate from arrival risk
                </small>
              </div>
              <div className="slider">
                <input
                  type="range"
                  min={0}
                  max={48}
                  value={hour}
                  aria-label="Forecast hour"
                  onChange={(e) => setHour(Number(e.target.value))}
                />
                <div>
                  <span>Now</span>
                  <span>+24h</span>
                  <span>+48h</span>
                </div>
              </div>
              <div className="time-value">
                <Clock3 size={15} /> +{hour}h<br />
                <small>
                  {stamp(new Date(base + hour * 3600000).toISOString())}
                </small>
              </div>
            </div>
          </div>
          {result?.warning && <div className="notice">{result.warning}</div>}
          {result && result.recommended_id === null && (
            <div className="notice error">
              No fully evaluated, safe route is available. Review no-travel and
              unknown-weather segments before dispatch.
            </div>
          )}
          <div className="section-title">
            <h3>Route comparison</h3>
            <span>
              {result
                ? result.routes.length + " distinct alternatives"
                : "Awaiting trip calculation"}
            </span>
          </div>
          {best && (
            <div className="decision">
              <ShieldCheck size={17} />
              <div>
                <strong>
                  Route {String.fromCharCode(65 + best.id)} leads on
                  safety-first ranking.
                </strong>{" "}
                {best.summary.severe_miles.toFixed(1)} severe mi ·{" "}
                {best.summary.high_miles.toFixed(1)} high mi · mean risk{" "}
                {best.summary.average_risk?.toFixed(2) ?? "—"}/4 ·{" "}
                {duration(best.duration_seconds)}.
              </div>
            </div>
          )}
          {result ? (
            <div className="route-cards">
              {result.routes.map((r) => (
                <button
                  key={r.id}
                  onClick={() => {
                    setActive(r.id);
                    setPoint(null);
                  }}
                  className={"route-card " + (r.id === active ? "active" : "")}
                  style={
                    { "--route": routeColors[r.id] } as React.CSSProperties
                  }
                >
                  <div className="route-top">
                    <strong>Route {String.fromCharCode(65 + r.id)}</strong>
                    {result.recommended_id === r.id ? (
                      <span className="recommended">
                        <ShieldCheck size={14} /> Recommended
                      </span>
                    ) : !r.summary.eligible ? (
                      <span className="blocked">Review required</span>
                    ) : (
                      <span>Alternative</span>
                    )}
                  </div>
                  <div className="route-metrics">
                    <b>
                      {Math.round(r.miles)} <small>mi</small>
                    </b>
                    <b>{duration(r.duration_seconds)}</b>
                  </div>
                  <div className="risk-bar">
                    {r.segments.map((s, i) => (
                      <div
                        key={i}
                        style={{
                          flexGrow: s.miles,
                          background: colors[s.risk],
                        }}
                        title={
                          labels[s.risk] + " " + s.miles.toFixed(1) + " mi"
                        }
                      />
                    ))}
                  </div>
                  <div className="card-footer">
                    <span>{r.summary.severe_miles.toFixed(1)} severe mi</span>
                    <span>{r.summary.high_miles.toFixed(1)} high mi</span>
                  </div>
                  {!r.summary.eligible && (
                    <div className="blocked-reason">
                      {r.summary.no_travel_miles > 0 && (
                        <span>
                          {r.summary.no_travel_miles.toFixed(1)} no-travel mi
                        </span>
                      )}
                      {r.summary.unknown_miles > 0 && (
                        <span>
                          {r.summary.unknown_miles.toFixed(1)} unknown mi
                        </span>
                      )}
                    </div>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <div className="empty">
              <Route size={26} />
              <div>
                <strong>Start with a real route.</strong>
                <p>
                  Chicago to Indianapolis is prefilled. Compare routes to
                  discover live checkpoint forecasts.
                </p>
              </div>
            </div>
          )}
          {chosen && (
            <>
              <div className="section-title">
                <h3>Route {String.fromCharCode(65 + chosen.id)} checkpoints</h3>
                <span>
                  {chosen.checkpoints.length} samples · arrival weather
                </span>
              </div>
              {point && (
                <div className="notice">
                  <MapPin size={17} /> Mile {point.mile.toFixed(1)} ·{" "}
                  {stamp(point.eta)} · {point.reasons.join(", ")}{" "}
                  <button onClick={() => setPoint(null)}>Close</button>
                </div>
              )}
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Mile</th>
                      <th>ETA (local)</th>
                      <th>
                        <Wind size={14} /> Wind mph
                      </th>
                      <th>
                        <CloudRain size={14} /> Rain in/h
                      </th>
                      <th>
                        <Snowflake size={14} /> Snow in/h
                      </th>
                      <th>Risk</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chosen.checkpoints.map((p) => (
                      <tr key={p.mile} onClick={() => setPoint(p)}>
                        <td>{p.mile.toFixed(1)}</td>
                        <td>{stamp(p.eta)}</td>
                        <td>{p.weather.wind_mph ?? "—"}</td>
                        <td>{p.weather.rain_in?.toFixed(2) ?? "—"}</td>
                        <td>{p.weather.snow_in?.toFixed(2) ?? "—"}</td>
                        <td>
                          <RiskBadge risk={p.risk} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <footer>
            Routing: Valhalla / OpenStreetMap · Forecast:{" "}
            <a href="https://open-meteo.com/" rel="noreferrer" target="_blank">
              Open-Meteo
            </a>{" "}
            (CC BY 4.0) · GeoNames · ETAs are estimates based on typical
            truck-route travel times.
          </footer>
        </section>
      </div>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
