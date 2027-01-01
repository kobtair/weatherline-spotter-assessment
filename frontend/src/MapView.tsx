import { useEffect, useRef, useState } from "react";
import { Button, Group, Paper } from "@mantine/core";
import { Focus } from "lucide-react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import {
  type Risk,
  type Trip,
  type Checkpoint,
  colors,
  routeColors,
} from "./domain";

maplibregl.setWorkerUrl(workerUrl);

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

export function MapView({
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
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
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
    } catch {
      // GPU initialization can fail on remote desktops or restricted browsers.
      // Keep the trip planner, route cards and checkpoint table usable.
      setMapError(true);
      return;
    }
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
  }, [ready, routes, active]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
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
  }, [ready, routes, hour, base]);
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
          Interactive map unavailable in this browser. You can still compare
          routes and review forecast checkpoints below.
        </div>
      )}
    </div>
  );
}
