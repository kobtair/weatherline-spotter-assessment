import React, { useEffect, useRef, useState } from "react";
import {
  Button,
  Loader,
  SegmentedControl,
  Group,
  Text,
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
import { DateTimePicker } from "@mantine/dates";
import {
  Route,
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
import {
  type Risk,
  type Place,
  type Checkpoint,
  type Comparison,
  labels,
  colors,
  routeColors,
  chicago,
  indy,
  samePlace,
  duration,
  dateLocal,
  departureInstant,
  wallTime,
  stamp,
} from "./domain";
import { PlaceInput } from "./PlaceInput";
import { MapView } from "./MapView";
import { reviewHeaders } from "./reviewAccess";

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
export function App() {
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
      timezone: string;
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
  const inFlight = useRef(false);
  const originZone = origin?.timezone ?? chicago.timezone;
  const resultZone = compared?.timezone ?? originZone;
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
    const when = departureInstant(departure, originZone);
    if (
      !Number.isFinite(when) ||
      when < Date.now() - 60000 ||
      when > Date.now() + 48 * 3600000
    )
      next.departure =
        departure && !Number.isFinite(when)
          ? "Choose an unambiguous origin-local time (avoid daylight-saving clock changes)."
          : "Choose a departure from now through the next 48 hours.";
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
    if (inFlight.current) return;
    setError("");
    if (!validate() || !origin || !destination) return;
    const snapshot = {
      key: tripKey,
      origin: origin.name,
      destination: destination.name,
      departure: new Date(
        departureInstant(departure, originZone),
      ).toISOString(),
      timezone: originZone,
      weight,
      interval,
    };
    setError("");
    inFlight.current = true;
    setLoading(true);
    setPoint(null);
    try {
      const response = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...reviewHeaders() },
        body: JSON.stringify({
          origin: [origin.lat, origin.lon],
          destination: [destination.lat, destination.lon],
          departure: snapshot.departure,
          weight: Number(weight),
          interval,
        }),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => ({}));
        throw Error(failure.error || "Route planning failed");
      }
      const data: Comparison = await response.json();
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
      setBase(Date.parse(data.forecast_start));
      setHour(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to calculate routes.");
    } finally {
      inFlight.current = false;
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
                    const instant = departureInstant(departure, originZone);
                    if (!v) {
                      setDeparture("");
                    } else if (!origin || v.timezone !== originZone) {
                      setDeparture(
                        Number.isFinite(instant)
                          ? wallTime(instant, v.timezone)
                          : dateLocal(v.timezone),
                      );
                    }
                    setOrigin(v);
                    setIssues((i) => ({ ...i, origin: "", departure: "" }));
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
                      Departure <span className="muted">origin time</span>{" "}
                    </>
                  }
                  description={
                    issues.departure ||
                    "Now to +48 hours · " +
                      (origin?.timezone ?? "Select origin")
                  }
                  inputWrapperOrder={["label", "input", "description", "error"]}
                  classNames={{
                    description:
                      "field-help " + (issues.departure ? "field-error" : ""),
                  }}
                  name="departure"
                  minDate={dateLocal(originZone, 0).slice(0, 10)}
                  maxDate={dateLocal(originZone, 48 * 60).slice(0, 10)}
                  value={departure ? departure.replace("T", " ") + ":00" : null}
                  valueFormat="DD MMM YYYY, hh:mm A"
                  timePickerProps={{ format: "12h", withDropdown: true }}
                  submitButtonProps={{
                    "aria-label": "Apply departure date and time",
                  }}
                  popoverProps={{ withinPortal: true }}
                  clearable
                  clearButtonProps={{ "aria-label": "Clear departure" }}
                  disabled={loading || !origin}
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
                {stamp(compared.departure, compared.timezone)} ·{" "}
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
              {loading
                ? "Calculating routes..."
                : result
                  ? result.routes.length + " distinct alternatives"
                  : "Awaiting trip calculation"}
            </span>
          </div>
          <div
            className="comparison-progress"
            data-loading={loading}
            aria-hidden="true"
          />
          {loading && (
            <Text size="xs" c="dimmed" mb="xs" role="status">
              Fetching truck routes and arrival-time weather.
              {result &&
                " Keeping the last comparison visible until the new one is ready."}
            </Text>
          )}
          {best && (
            <Alert
              key={`decision:${checkedAt?.getTime()}`}
              className="decision motion-result"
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
            <div className="route-cards" key={`routes:${checkedAt?.getTime()}`}>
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
                className="checkpoint-overlay motion-detail"
                key={`${active}:${point.mile}:${point.eta}`}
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
                  Mile {point.mile.toFixed(1)} · {stamp(point.eta, resultZone)}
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
              <div className="map-loading motion-loading" aria-hidden="true">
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
                        stamp(
                          new Date(base + value * 3600000).toISOString(),
                          resultZone,
                        )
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
                    ? stamp(
                        new Date(base + hour * 3600000).toISOString(),
                        resultZone,
                      )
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
                  className="notice motion-detail"
                  key={`${active}:${point.mile}:${point.eta}`}
                  color="yellow"
                  icon={<MapPin size={17} />}
                  withCloseButton
                  closeButtonLabel="Close checkpoint detail"
                  onClose={() => setPoint(null)}
                >
                  Mile {point.mile.toFixed(1)} · {stamp(point.eta, resultZone)}{" "}
                  · {point.reasons.join(", ")}{" "}
                </Alert>
              )}
              <p className="table-help">
                Select a mile to inspect why its weather risk was assigned. All
                times use the compared origin timezone ({resultZone}).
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
                  <Table.Tbody
                    key={`${chosen.id}:${checkedAt?.getTime()}`}
                    className="motion-checkpoints"
                  >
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
                        <Table.Td>{stamp(p.eta, resultZone)}</Table.Td>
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
