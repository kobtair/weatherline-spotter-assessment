import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  MantineProvider,
  createTheme,
  Input,
  InputBase,
  Button,
  SegmentedControl,
  Combobox,
  Group,
  Text,
  useCombobox,
  Loader,
  Badge,
  Paper,
  UnstyledButton,
  CloseButton,
  Table,
  Slider,
  Alert,
  Accordion,
  NumberInput,
  ThemeIcon,
  Anchor,
  Progress,
  List,
} from "@mantine/core";
import "@mantine/core/styles.css";
import { DateTimePicker } from "@mantine/dates";
import "@mantine/dates/styles.css";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import {
  Route,
  Wind,
  CloudRain,
  Snowflake,
  MapPin,
  Search,
  Check,
  ArrowRight,
  ShieldCheck,
  Clock3,
  AlertTriangle,
  Compass,
  Focus,
} from "lucide-react";
import "maplibre-gl/dist/maplibre-gl.css";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-sans/latin-700.css";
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
  provider?: string;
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
const routeColors = ["#2458c5", "#52667e", "#856a9f"];
const chicago = { name: "Chicago, Illinois, US", lat: 41.8781, lon: -87.6298 };
const indy = { name: "Indianapolis, Indiana, US", lat: 39.7684, lon: -86.1581 };
// Common regional starting points, verified against the same US geocoding service.
const suggestedCities: Place[] = [
  chicago,
  indy,
  { name: "Columbus, Ohio, US", lat: 39.96118, lon: -82.99879 },
  { name: "Detroit, Michigan, US", lat: 42.33143, lon: -83.04575 },
  { name: "St Louis, Missouri, US", lat: 38.62727, lon: -90.19789 },
  { name: "Louisville, Kentucky, US", lat: 38.25424, lon: -85.75941 },
];
const samePlace = (a: Place, b: Place) =>
  a.name === b.name || (a.lat === b.lat && a.lon === b.lon);
const duration = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  return Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
};
const dateLocal = (offset = 15) => {
  const d = new Date(Date.now() + offset * 60000);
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
  issue,
}: {
  label: string;
  value: Place | null;
  onChange: (v: Place | null) => void;
  issue?: string;
}) {
  const id = label.toLowerCase();
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [status, setStatus] = useState("idle");
  const combobox = useCombobox({
    onDropdownOpen: () => combobox.focusSearchInput(),
    onDropdownClose: () => {
      combobox.resetSelectedOption();
      setQuery("");
      combobox.focusTarget();
    },
  });
  useEffect(() => {
    if (query.trim().length < 2) {
      setSuggestions([]);
      setStatus("idle");
      return;
    }
    const controller = new AbortController();
    setSuggestions([]);
    setStatus("pending");
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(
          "/api/places?q=" + encodeURIComponent(query.trim()),
          {
            signal: controller.signal,
            headers: reviewHeaders(),
          },
        );
        if (!r.ok) throw Error("Search unavailable");
        const j = await r.json();
        if (!controller.signal.aborted) {
          setSuggestions(j.places || []);
          setStatus(j.places?.length ? "ready" : "empty");
        }
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  const browsing = query.trim().length < 2;
  const quick = [
    ...(value ? [value] : []),
    ...suggestedCities.filter((p) => !value || !samePlace(p, value)),
  ].slice(0, 5);
  const options = browsing ? quick : status === "ready" ? suggestions : [];
  const hint = value ? "Location selected" : "Select a matching US city.";
  return (
    <div className="place">
      <Combobox
        store={combobox}
        withinPortal
        radius="md"
        shadow="md"
        onOptionSubmit={(index) => {
          const choice = options[Number(index)];
          if (choice) onChange(choice);
          combobox.closeDropdown();
        }}
      >
        <Combobox.Target targetType="button" withExpandedAttribute>
          <InputBase
            component="button"
            type="button"
            label={label}
            description={issue || hint}
            inputWrapperOrder={["label", "input", "description", "error"]}
            classNames={{
              description:
                "field-help " +
                (issue ? "field-error" : value ? "field-valid" : ""),
            }}
            id={id}
            aria-label={label}
            aria-invalid={!!issue}
            error={!!issue}
            leftSection={<MapPin size={16} aria-hidden="true" />}
            rightSection={<Combobox.Chevron />}
            rightSectionPointerEvents="none"
            onClick={() => combobox.toggleDropdown()}
            pointer
          >
            {value?.name || (
              <Input.Placeholder>Select a US city</Input.Placeholder>
            )}
          </InputBase>
        </Combobox.Target>
        <Combobox.Dropdown>
          <Combobox.Search
            value={query}
            aria-label={"Search " + label.toLowerCase() + " cities"}
            placeholder="Search any US city"
            leftSection={<Search size={15} aria-hidden="true" />}
            onChange={(e) => {
              setQuery(e.currentTarget.value);
              setSuggestions([]);
              setStatus(
                e.currentTarget.value.trim().length >= 2 ? "pending" : "idle",
              );
              combobox.resetSelectedOption();
            }}
          />
          <Combobox.Options mah={260} style={{ overflowY: "auto" }}>
            {browsing ? (
              <Combobox.Group label="Suggested cities">
                {options.map((p, i) => (
                  <Combobox.Option
                    value={String(i)}
                    key={p.name}
                    aria-label={p.name}
                    active={!!value && samePlace(p, value)}
                  >
                    <Group gap="xs" wrap="nowrap" justify="space-between">
                      <Group gap={8} wrap="nowrap">
                        <MapPin size={15} color="var(--mantine-color-dimmed)" />
                        <Text size="sm">{p.name.replace(", US", "")}</Text>
                      </Group>
                      {value && samePlace(p, value) && (
                        <Check
                          size={16}
                          color="var(--mantine-primary-color-filled)"
                        />
                      )}
                    </Group>
                  </Combobox.Option>
                ))}
              </Combobox.Group>
            ) : status === "pending" ? (
              <Combobox.Empty>
                <Group justify="center" gap="xs">
                  <Loader size={14} />
                  Searching cities...
                </Group>
              </Combobox.Empty>
            ) : status === "error" ? (
              <Combobox.Empty>Search unavailable. Try again.</Combobox.Empty>
            ) : status === "empty" ? (
              <Combobox.Empty>No matching US cities.</Combobox.Empty>
            ) : (
              <Combobox.Group label="Search results">
                {options.map((p, i) => (
                  <Combobox.Option
                    value={String(i)}
                    key={p.name + p.lat}
                    aria-label={p.name}
                  >
                    <Group gap={8} wrap="nowrap">
                      <MapPin size={15} color="var(--mantine-color-dimmed)" />
                      <Text size="sm">{p.name.replace(", US", "")}</Text>
                    </Group>
                  </Combobox.Option>
                ))}
              </Combobox.Group>
            )}
          </Combobox.Options>
          {value && browsing && (
            <Combobox.Footer>
              <Button
                variant="subtle"
                size="compact-xs"
                fullWidth
                color="gray"
                onClick={() => {
                  onChange(null);
                  combobox.closeDropdown();
                }}
              >
                Clear selected city
              </Button>
            </Combobox.Footer>
          )}
        </Combobox.Dropdown>
      </Combobox>
    </div>
  );
}

function fitRoutes(map: maplibregl.Map, routes: Trip[]) {
  if (!routes.length) return;
  const bounds = new maplibregl.LngLatBounds();
  routes.forEach((r) => r.geometry.forEach((p) => bounds.extend(p)));
  map.fitBounds(bounds, {
    padding: 65,
    maxZoom: 10,
    duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 750,
  });
}

function routeDistance(
  map: maplibregl.Map,
  route: Trip,
  point: maplibregl.Point,
) {
  let closest = Infinity;
  let previous = map.project(route.geometry[0]);
  for (const coordinate of route.geometry.slice(1)) {
    const current = map.project(coordinate);
    const dx = current.x - previous.x,
      dy = current.y - previous.y;
    const length = dx * dx + dy * dy;
    const fraction = length
      ? Math.max(
          0,
          Math.min(
            1,
            ((point.x - previous.x) * dx + (point.y - previous.y) * dy) /
              length,
          ),
        )
      : 0;
    closest = Math.min(
      closest,
      Math.hypot(
        point.x - previous.x - fraction * dx,
        point.y - previous.y - fraction * dy,
      ),
    );
    previous = current;
  }
  return closest;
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
  const shell = useRef<HTMLDivElement>(null);
  const node = useRef<HTMLDivElement>(null),
    mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false),
    [mapError, setMapError] = useState(false);
  const callbacks = useRef({ onSelect, onCheckpoint, routes, active });
  callbacks.current = { onSelect, onCheckpoint, routes, active };
  useEffect(() => {
    if (!node.current) return;
    const map = new maplibregl.Map({
      container: node.current,
      style: "https://tiles.openfreemap.org/styles/positron",
      center: [-87.2, 40.8],
      zoom: 6,
      scrollZoom: true,
      dragPan: true,
      doubleClickZoom: true,
      touchZoomRotate: true,
      keyboard: true,
      // Desktop map-first; touch devices preserve document scroll until expanded.
      cooperativeGestures: window.matchMedia("(pointer: coarse)").matches,
    });
    mapRef.current = map;
    const recordCamera = () => {
      if (!shell.current) return;
      shell.current.dataset.mapZoom = String(map.getZoom());
      shell.current.dataset.mapCenter = JSON.stringify(
        map.getCenter().toArray(),
      );
    };
    recordCamera();
    map.on("moveend", recordCamera);
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: true }),
      "top-right",
    );
    map.addControl(
      new maplibregl.FullscreenControl({ container: shell.current! }),
      "top-right",
    );
    map.addControl(
      new maplibregl.ScaleControl({ unit: "imperial" }),
      "bottom-left",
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
          "line-width": ["case", ["get", "active"], 11, 8],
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
          "line-width": ["case", ["get", "active"], 7, 5],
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
      // One click handler avoids a route line and overlapping checkpoint competing.
      const lineHits = (point: maplibregl.Point) => {
        const radius = 12;
        return map.queryRenderedFeatures(
          [
            [point.x - radius, point.y - radius],
            [point.x + radius, point.y + radius],
          ],
          { layers: ["route-lines"] },
        );
      };
      map.on("click", (e) => {
        const { routes, active, onSelect, onCheckpoint } = callbacks.current;
        const prop = map
          .queryRenderedFeatures(e.point, { layers: ["checkpoint-dots"] })
          .find((feature) => feature.properties?.id === active)?.properties;
        if (prop) {
          const checkpoint = routes.find((r) => r.id === prop.id)?.checkpoints[
            prop.index
          ];
          if (checkpoint) {
            onCheckpoint(checkpoint);
            return;
          }
        }
        const candidates = new Set(
          lineHits(e.point).map((feature) => feature.properties?.id),
        );
        const ranked = routes
          .filter((r) => candidates.has(r.id))
          .map((r) => ({ id: r.id, distance: routeDistance(map, r, e.point) }))
          .filter((r) => r.distance <= 15)
          .sort(
            (a, b) =>
              a.distance - b.distance ||
              Number(b.id === active) - Number(a.id === active),
          );
        if (ranked.length) onSelect(ranked[0].id);
      });
      map.on("mousemove", (e) => {
        map.getCanvas().style.cursor =
          lineHits(e.point).length ||
          map.queryRenderedFeatures(e.point, { layers: ["checkpoint-dots"] })
            .length
            ? "pointer"
            : "";
      });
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
    fitRoutes(mapRef.current, routes);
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
      features: ordered
        .filter((r) => r.id === active)
        .flatMap((r) =>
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
    <div className="map-shell" ref={shell} data-map-ready={ready}>
      <div className="map" ref={node} />
      {ready && routes.length > 0 && (
        <div className="map-tools">
          {routes.length > 1 && (
            <Paper withBorder radius="sm" p={4} shadow="sm">
              <Group gap={4} wrap="nowrap" aria-label="Map route selector">
                {routes.map((route) => (
                  <Button
                    key={route.id}
                    size="sm"
                    variant={route.id === active ? "filled" : "subtle"}
                    color={routeColors[route.id]}
                    aria-label={
                      "Select map route " + String.fromCharCode(65 + route.id)
                    }
                    aria-pressed={route.id === active}
                    onClick={() => onSelect(route.id)}
                  >
                    {String.fromCharCode(65 + route.id)}
                  </Button>
                ))}
              </Group>
            </Paper>
          )}
          <Button
            className="map-fit"
            size="sm"
            variant="white"
            color="dark"
            leftSection={<Focus size={15} />}
            onClick={() => mapRef.current && fitRoutes(mapRef.current, routes)}
          >
            Fit routes
          </Button>
        </div>
      )}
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
    <Badge
      className="risk-badge"
      variant="light"
      color="gray"
      radius="sm"
      size="sm"
      leftSection={<i style={{ background: colors[risk] }} />}
    >
      {labels[risk]}
    </Badge>
  );
}
function App() {
  const [origin, setOrigin] = useState<Place | null>(chicago),
    [destination, setDestination] = useState<Place | null>(indy),
    [departure, setDeparture] = useState(dateLocal),
    [weight, setWeight] = useState("32000"),
    [interval, setInterval] = useState(25);
  const [result, setResult] = useState<Comparison | null>(null),
    [checkedAt, setCheckedAt] = useState<Date | null>(null),
    [compared, setCompared] = useState<{
      key: string;
      origin: string;
      destination: string;
      departure: string;
      weight: string;
      interval: number;
    } | null>(null),
    [issues, setIssues] = useState<Record<string, string>>({}),
    [active, setActive] = useState(0),
    [hour, setHour] = useState(0),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [point, setPoint] = useState<Checkpoint | null>(null),
    [base, setBase] = useState(Math.floor(Date.now() / 3600000) * 3600000);
  const chosen = result?.routes.find((r) => r.id === active);
  const best = result?.routes.find((r) => r.id === result.recommended_id);
  const tripKey = JSON.stringify([
    origin,
    destination,
    departure,
    weight,
    interval,
  ]);
  const stale = !!compared && tripKey !== compared.key;
  const reason =
    best && result
      ? (() => {
          const others = result.routes.filter(
            (r) => r.id !== best.id && r.summary.eligible,
          );
          if (!others.length)
            return "Only route without No Travel or unknown segments.";
          if (
            others.every(
              (r) => r.summary.severe_miles > best.summary.severe_miles,
            )
          )
            return "Fewer severe-weather miles than every eligible alternative.";
          const tiedSevere = others.filter(
            (r) => r.summary.severe_miles === best.summary.severe_miles,
          );
          if (
            tiedSevere.length &&
            tiedSevere.every(
              (r) => r.summary.high_miles > best.summary.high_miles,
            )
          )
            return "Among routes tied on severe miles, this has fewer high-risk miles.";
          const tiedHigh = tiedSevere.filter(
            (r) => r.summary.high_miles === best.summary.high_miles,
          );
          if (
            tiedHigh.length &&
            tiedHigh.every(
              (r) =>
                (r.summary.average_risk ?? Infinity) >
                (best.summary.average_risk ?? Infinity),
            )
          )
            return "Lowest average risk among routes tied on severe and high miles.";
          return "Shortest travel time among routes tied on the safety criteria.";
        })()
      : "";

  const plannerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = plannerRef.current;
    const form = panel?.querySelector("form");
    if (!panel || !form) return;
    const measure = () => {
      // Pin the whole panel when it fits; on a shorter desktop allow its
      // introductory text to scroll away, but only pin if every field fits.
      const formTop =
        form.getBoundingClientRect().top - panel.getBoundingClientRect().top;
      const top = panel.offsetHeight + 24 <= window.innerHeight ? 12 : -formTop;
      const fits =
        panel.offsetHeight + top + 12 <= window.innerHeight &&
        formTop + top >= 0 &&
        formTop + form.offsetHeight + top <= window.innerHeight;
      panel.style.setProperty("--planner-top", top + "px");
      panel.dataset.sticky = String(fits);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(form);
    window.addEventListener("resize", measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  const resultsRef = useRef<HTMLHeadingElement>(null);
  function resetExample() {
    setOrigin({ ...chicago });
    setDestination({ ...indy });
    setDeparture(dateLocal());
    setWeight("32000");
    setInterval(25);
    setIssues({});
    setError("");
  }
  function validate() {
    const next: Record<string, string> = {};
    if (!origin) next.origin = "Select an origin from the US city matches.";
    if (!destination)
      next.destination = "Select a destination from the US city matches.";
    if (origin && destination && samePlace(origin, destination))
      next.destination = "Choose a different city from the origin.";
    const when = Date.parse(departure);
    if (
      !Number.isFinite(when) ||
      when < Date.now() - 60000 ||
      when > Date.now() + 48 * 3600000
    )
      next.departure = "Choose a departure from now through the next 48 hours.";
    if (
      !weight.trim() ||
      !Number.isFinite(Number(weight)) ||
      Number(weight) < 0 ||
      Number(weight) > 100000
    )
      next.weight = "Enter a load from 0 to 100,000 lb.";
    setIssues(next);
    const first = Object.keys(next)[0];
    if (first) document.getElementById(first)?.focus();
    return !first;
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!validate() || !origin || !destination || loading) return;
    const snapshot = {
      key: tripKey,
      origin: origin.name,
      destination: destination.name,
      departure,
      weight,
      interval,
    };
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
      setCheckedAt(new Date());
      setCompared(snapshot);
      if (window.matchMedia("(max-width: 680px)").matches)
        requestAnimationFrame(() =>
          resultsRef.current?.scrollIntoView({
            behavior: "instant",
            block: "start",
          }),
        );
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
      <header className="app-toolbar">
        <Group className="toolbar-workspace" gap={12} wrap="nowrap">
          <Group className="toolbar-brand" gap={7} wrap="nowrap">
            <ThemeIcon variant="transparent" color="blue" size={24}>
              <Route size={21} strokeWidth={2.15} aria-hidden="true" />
            </ThemeIcon>
            <h1>Weatherline</h1>
          </Group>
          <span className="toolbar-divider" aria-hidden="true" />
          <Text component="span" size="sm" fw={500} className="toolbar-section">
            Route planner
          </Text>
        </Group>
        <Group
          className="toolbar-forecast"
          gap={10}
          wrap="wrap"
          aria-live="polite"
        >
          <Text component="span" size="xs" c="dimmed">
            Forecast:{" "}
            <Anchor
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
              size="xs"
            >
              Open-Meteo
            </Anchor>
          </Text>
          <span className="toolbar-divider" aria-hidden="true" />
          <Text
            component="span"
            size="xs"
            c="dimmed"
            title="Time of the last successful comparison; provider forecasts may be cached."
          >
            {loading ? (
              "Checking forecast…"
            ) : checkedAt ? (
              <>
                Checked{" "}
                <time dateTime={checkedAt.toISOString()}>
                  {new Intl.DateTimeFormat("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "UTC",
                    hourCycle: "h23",
                  }).format(checkedAt)}{" "}
                  UTC
                </time>
              </>
            ) : (
              "Not yet checked"
            )}
          </Text>
        </Group>
      </header>
      <div className="workspace">
        <aside>
          <div ref={plannerRef} className="planner-panel">
            <div className="eyebrow">1. Plan your trip</div>
            <h2>Compare truck routes</h2>
            <p className="sub">Up to 3 US routes with arrival-time weather.</p>
            <Paper className="example-strip" withBorder>
              <span>Try a sample trip</span>
              <Button
                variant="subtle"
                size="compact-xs"
                type="button"
                onClick={resetExample}
                disabled={loading}
              >
                Reset example
              </Button>
            </Paper>
            <form onSubmit={submit} noValidate aria-busy={loading}>
              <fieldset disabled={loading} className="form-fields">
                <PlaceInput
                  label="Origin"
                  value={origin}
                  onChange={(v) => {
                    setOrigin(v);
                    setIssues((i) => ({ ...i, origin: "" }));
                  }}
                  issue={issues.origin}
                />
                <div className="connector" />
                <PlaceInput
                  label="Destination"
                  value={destination}
                  onChange={(v) => {
                    setDestination(v);
                    setIssues((i) => ({ ...i, destination: "" }));
                  }}
                  issue={issues.destination}
                />
                <DateTimePicker
                  id="departure"
                  label={
                    <>
                      {" "}
                      Departure <span className="muted">local time</span>{" "}
                    </>
                  }
                  description={
                    issues.departure ||
                    "Now to +48 hours · " +
                      Intl.DateTimeFormat().resolvedOptions().timeZone
                  }
                  inputWrapperOrder={["label", "input", "description", "error"]}
                  classNames={{
                    description:
                      "field-help " + (issues.departure ? "field-error" : ""),
                  }}
                  name="departure"
                  minDate={dateLocal(0).slice(0, 10)}
                  maxDate={dateLocal(48 * 60).slice(0, 10)}
                  value={departure ? departure.replace("T", " ") + ":00" : null}
                  valueFormat="DD MMM YYYY, hh:mm A"
                  timePickerProps={{ format: "12h", withDropdown: true }}
                  submitButtonProps={{
                    "aria-label": "Apply departure date and time",
                  }}
                  popoverProps={{ withinPortal: true }}
                  clearable
                  clearButtonProps={{ "aria-label": "Clear departure" }}
                  disabled={loading}
                  aria-invalid={!!issues.departure}
                  error={!!issues.departure}
                  onChange={(value) => {
                    setDeparture(
                      value ? value.replace(" ", "T").slice(0, 16) : "",
                    );
                    setIssues((i) => ({ ...i, departure: "" }));
                  }}
                  required
                />

                <NumberInput
                  id="weight"
                  label={
                    <>
                      {" "}
                      Cargo weight <span className="muted">lb</span>{" "}
                    </>
                  }
                  description={
                    issues.weight ||
                    "0–100,000 lb. Heavier loads can increase wind risk."
                  }
                  inputWrapperOrder={["label", "input", "description", "error"]}
                  classNames={{
                    description:
                      "field-help " + (issues.weight ? "field-error" : ""),
                  }}
                  name="weight"
                  inputMode="decimal"
                  min={0}
                  max={100000}
                  clampBehavior="none"
                  hideControls
                  value={weight}
                  aria-invalid={!!issues.weight}
                  error={!!issues.weight}
                  onChange={(value) => {
                    setWeight(String(value));
                    setIssues((i) => ({ ...i, weight: "" }));
                  }}
                  required
                />

                <label id="spacing-label">Weather sampling interval</label>
                <SegmentedControl
                  fullWidth
                  size="xs"
                  name="sampling"
                  aria-labelledby="spacing-label"
                  aria-describedby="spacing-help"
                  value={String(interval)}
                  onChange={(value) => setInterval(Number(value))}
                  disabled={loading}
                  data={[10, 25, 50].map((n) => ({
                    label: n + " mi",
                    value: String(n),
                  }))}
                />
                <small id="spacing-help" className="field-help">
                  {interval === 10
                    ? "Most detail. Long trips may need wider spacing."
                    : interval === 25
                      ? "Balanced detail. Recommended for most trips."
                      : "Fewer samples. Useful for longer trips."}
                </small>
              </fieldset>
              <Button
                className="compare-action"
                fullWidth
                size="md"
                loading={loading}
                disabled={loading}
                type="submit"
                rightSection={<ArrowRight size={18} aria-hidden="true" />}
                justify="space-between"
              >
                {loading
                  ? "Calculating routes."
                  : stale
                    ? "Recompare routes"
                    : "Compare routes"}
              </Button>
            </form>
            {error && (
              <Alert
                className="notice"
                color="red"
                icon={<AlertTriangle size={16} />}
                role="alert"
              >
                {error}
                {result && " Showing last successful comparison."}
              </Alert>
            )}
            <Alert
              className="rules"
              title="Safety-first ranking"
              icon={<ShieldCheck size={21} />}
              variant="light"
            >
              No-travel conditions exclude a route. Then compare severe miles,
              high miles, average risk and time.
            </Alert>
            <Accordion
              className="limits"
              variant="contained"
              chevronPosition="right"
            >
              <Accordion.Item value="limits">
                <Accordion.Control>What can I compare?</Accordion.Control>
                <Accordion.Panel>
                  <List size="xs" spacing="xs">
                    <List.Item>
                      US cities only. Choose a city from search. Long-haul
                      routes are supported up to the routing provider’s distance
                      limit.
                    </List.Item>
                    <List.Item>
                      Depart within 48 hours. Arrival weather uses up to seven
                      forecast days; unavailable forecasts are marked unknown.
                    </List.Item>
                    <List.Item>
                      Up to three distinct routes, depending on the provider.
                    </List.Item>
                    <List.Item>
                      Long trips at 10 mi may exceed the 300-sample limit. Use
                      25 or 50 mi.
                    </List.Item>
                    <List.Item>
                      No Travel and missing weather exclude a recommendation.
                      Severe risk still needs judgment.
                    </List.Item>
                  </List>
                </Accordion.Panel>
              </Accordion.Item>
            </Accordion>
            <div className="aside-footer">
              Weather forecasts are advisory. Verify road conditions and carrier
              requirements before departure.
            </div>
          </div>
        </aside>
        <section className="content">
          <div className="title-row">
            <div>
              <div className="eyebrow">2. Review your routes</div>
              <h2 ref={resultsRef} id="results">
                Route overview
              </h2>
            </div>
            <Badge
              className="tag"
              variant="light"
              radius="sm"
              size="lg"
              leftSection={<Compass size={15} />}
            >
              Arrival-based risk
            </Badge>
          </div>
          {compared ? (
            <Paper
              withBorder
              className={"trip-context " + (stale ? "stale" : "")}
              role="status"
            >
              <strong>
                {stale ? "Inputs changed · previous results" : "Compared trip"}
              </strong>
              <span>
                {compared.origin} → {compared.destination} ·{" "}
                {stamp(compared.departure)} ·{" "}
                {Number(compared.weight).toLocaleString()} lb · every{" "}
                {compared.interval} mi
              </span>
              {stale && (
                <span>
                  Recompare routes to apply changes. The map and ranking still
                  show the previous trip.
                </span>
              )}
            </Paper>
          ) : (
            <Paper withBorder className="trip-context">
              <span>
                Start with the sample trip or enter your own, then choose{" "}
                <strong>Compare routes</strong>.
              </span>
            </Paper>
          )}
          {result?.warning && (
            <Alert
              className="notice"
              color="yellow"
              icon={<AlertTriangle size={16} />}
            >
              {result.warning}
            </Alert>
          )}
          {result && result.recommended_id === null && (
            <Alert
              className="notice"
              color="red"
              icon={<AlertTriangle size={16} />}
              role="alert"
            >
              No fully evaluated, safe route is available. Review no-travel and
              unknown-weather segments before dispatch.
            </Alert>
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
            <Alert
              className="decision"
              role="status"
              icon={<ShieldCheck size={17} />}
            >
              <strong>
                Recommended: Route {String.fromCharCode(65 + best.id)}.
              </strong>{" "}
              {reason} {best.summary.severe_miles.toFixed(1)} severe mi ·{" "}
              {best.summary.high_miles.toFixed(1)} high mi · mean risk{" "}
              {best.summary.average_risk?.toFixed(2) ?? "—"}/4 ·{" "}
              {duration(best.duration_seconds)}. Ranked by severe miles, high
              miles, average risk, then travel time. This is not a guarantee of
              safe travel.
            </Alert>
          )}
          {result ? (
            <div className="route-cards">
              {result.routes.map((r) => (
                <UnstyledButton
                  key={r.id}
                  aria-pressed={r.id === active}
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
                      <Badge
                        className="recommended"
                        size="sm"
                        variant="light"
                        radius="sm"
                        leftSection={<ShieldCheck size={13} />}
                      >
                        Recommended
                      </Badge>
                    ) : !r.summary.eligible ? (
                      <span className="blocked">Excluded from ranking</span>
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
                  <div className="route-detail-label">
                    {r.id === active
                      ? "Selected · checkpoints below"
                      : "View route & checkpoints"}
                  </div>
                  <Progress.Root
                    className="risk-bar"
                    size="sm"
                    aria-label="Risk distribution by distance"
                  >
                    {r.segments.map((s, i) => (
                      <Progress.Section
                        key={i}
                        value={(s.miles / r.miles) * 100}
                        color={colors[s.risk]}
                        title={
                          labels[s.risk] + " " + s.miles.toFixed(1) + " mi"
                        }
                      />
                    ))}
                  </Progress.Root>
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
                </UnstyledButton>
              ))}
            </div>
          ) : (
            <Alert
              className="empty"
              variant="light"
              color="dispatch"
              icon={<Route size={24} />}
              title="Start with a real route."
            >
              Chicago to Indianapolis is prefilled. Compare routes to discover
              live checkpoint forecasts.
            </Alert>
          )}
          <Paper className="map-card" withBorder radius="md">
            <div className="map-instructions">
              <strong>
                {result ? "Explore the map" : "Your routes will appear here"}
              </strong>
              <span>
                {result
                  ? "Click a route or use A, B, C on the map to switch routes, even where paths overlap. Checkpoints show the selected route. Scroll or pinch to zoom and drag to pan."
                  : "Compare routes to load forecasts and checkpoints. Scroll or pinch to zoom; drag to pan."}
              </span>
            </div>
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
              <Paper
                className="checkpoint-overlay"
                shadow="md"
                withBorder
                role="status"
              >
                <CloseButton
                  aria-label="Close checkpoint"
                  size="sm"
                  onClick={() => setPoint(null)}
                />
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
              </Paper>
            )}
            <div className="map-legend">
              <strong>Weather risk</strong>
              {(Object.keys(labels) as Risk[]).map((r) => (
                <RiskBadge key={r} risk={r} />
              ))}
            </div>
            {loading && (
              <div className="map-loading" role="status">
                <Loader size="xs" /> Matching routes to hourly weather…
              </div>
            )}
            <div className="timeline">
              <div>
                <strong>Explore forecast by hour</strong>
                <small>
                  {result
                    ? "Move the slider to see forecast at sampled locations. Route ranking and dots stay fixed at each truck's arrival time."
                    : "Available once routes are compared."}
                </small>
              </div>
              <div className="slider">
                <Slider
                  min={0}
                  max={48}
                  value={hour}
                  thumbLabel="Forecast hour"
                  disabled={!result || loading}
                  thumbValueText={(value) =>
                    result
                      ? "Forecast " +
                        stamp(new Date(base + value * 3600000).toISOString())
                      : "Compare routes first"
                  }
                  label={(value) => "+" + value + "h"}
                  marks={[
                    { value: 0, label: "Now" },
                    { value: 24, label: "+24h" },
                    { value: 48, label: "+48h" },
                  ]}
                  onChange={setHour}
                />
              </div>
              <div className="time-value">
                <Clock3 size={15} /> +{hour}h<br />
                <small>
                  {result
                    ? stamp(new Date(base + hour * 3600000).toISOString())
                    : "No forecast yet"}
                </small>
                {result && hour !== 0 && (
                  <Button
                    variant="subtle"
                    size="compact-xs"
                    type="button"
                    onClick={() => setHour(0)}
                  >
                    Reset to now
                  </Button>
                )}
              </div>
            </div>
          </Paper>
          {chosen && (
            <>
              <div className="section-title">
                <h3>Route {String.fromCharCode(65 + chosen.id)} checkpoints</h3>
                <span>
                  {chosen.checkpoints.length} samples · arrival weather
                </span>
              </div>
              {point && (
                <Alert
                  className="notice"
                  color="yellow"
                  icon={<MapPin size={17} />}
                  withCloseButton
                  closeButtonLabel="Close checkpoint detail"
                  onClose={() => setPoint(null)}
                >
                  Mile {point.mile.toFixed(1)} · {stamp(point.eta)} ·{" "}
                  {point.reasons.join(", ")}{" "}
                </Alert>
              )}
              <p className="table-help">
                Select a mile to inspect why its weather risk was assigned.
                Times are in your local timezone.
              </p>
              <div
                className="table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Scrollable checkpoint table"
              >
                <Table
                  withRowBorders
                  highlightOnHover
                  verticalSpacing="xs"
                  horizontalSpacing="sm"
                >
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Mile</Table.Th>
                      <Table.Th>ETA (local)</Table.Th>
                      <Table.Th>
                        <Wind size={14} /> Wind mph
                      </Table.Th>
                      <Table.Th>
                        <CloudRain size={14} /> Rain in/h
                      </Table.Th>
                      <Table.Th>
                        <Snowflake size={14} /> Snow in/h
                      </Table.Th>
                      <Table.Th>Risk</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {chosen.checkpoints.map((p) => (
                      <Table.Tr
                        key={p.mile}
                        onClick={() => setPoint(p)}
                        className={point === p ? "selected-point" : ""}
                      >
                        <Table.Td>
                          <Button
                            variant="subtle"
                            size="compact-xs"
                            type="button"
                            className="mile-button"
                            aria-pressed={point === p}
                            onClick={() => setPoint(p)}
                            aria-label={"Inspect mile " + p.mile.toFixed(1)}
                          >
                            {p.mile.toFixed(1)}
                          </Button>
                        </Table.Td>
                        <Table.Td>{stamp(p.eta)}</Table.Td>
                        <Table.Td>{p.weather.wind_mph ?? "—"}</Table.Td>
                        <Table.Td>
                          {p.weather.rain_in?.toFixed(2) ?? "—"}
                        </Table.Td>
                        <Table.Td>
                          {p.weather.snow_in?.toFixed(2) ?? "—"}
                        </Table.Td>
                        <Table.Td>
                          <RiskBadge risk={p.risk} />
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </div>
            </>
          )}
          <footer>
            Routing:{" "}
            {result?.provider === "Valhalla public demo" ? (
              "Valhalla public demo"
            ) : (
              <Anchor
                size="xs"
                href="https://stadiamaps.com/attribution/"
                rel="noreferrer"
                target="_blank"
              >
                Stadia Maps
              </Anchor>
            )}{" "}
            / OpenStreetMap · Forecast:{" "}
            <Anchor
              size="xs"
              href="https://open-meteo.com/"
              rel="noreferrer"
              target="_blank"
            >
              Open-Meteo
            </Anchor>{" "}
            (CC BY 4.0) · GeoNames · ETAs are estimated driving times, excluding
            rest stops.
          </footer>
        </section>
      </div>
    </main>
  );
}
const theme = createTheme({
  fontFamily: '"IBM Plex Sans", "Segoe UI", system-ui, sans-serif',
  headings: {
    fontFamily: '"IBM Plex Sans", "Segoe UI", system-ui, sans-serif',
  },
  defaultRadius: "md",
  primaryColor: "dispatch",
  primaryShade: 7,
  colors: {
    dispatch: [
      "#eef8ff",
      "#dcefff",
      "#bce2fd",
      "#95d0f7",
      "#6ab9ec",
      "#419adb",
      "#237cbf",
      "#1261a6",
      "#104b88",
      "#103654",
    ],
  },
  components: {
    Input: Input.extend({ defaultProps: { size: "sm", radius: "md" } }),
  },
});
createRoot(document.getElementById("root")!).render(
  <MantineProvider theme={theme} forceColorScheme="light">
    <App />
  </MantineProvider>,
);
