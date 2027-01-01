import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";

dayjs.extend(utc);
dayjs.extend(timezone);

export type Risk =
  "LOW" | "MODERATE" | "HIGH" | "SEVERE" | "NO_TRAVEL" | "UNKNOWN";
export type Place = {
  name: string;
  lat: number;
  lon: number;
  timezone: string;
};
export type Weather = {
  wind_mph: number | null;
  rain_in: number | null;
  snow_in: number | null;
  risk?: Risk;
  hour?: string;
};
export type Checkpoint = {
  mile: number;
  latitude: number;
  longitude: number;
  eta: string;
  weather: Weather;
  risk: Risk;
  reasons: string[];
  forecast: Weather[];
};
export type Trip = {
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
export type Comparison = {
  routes: Trip[];
  recommended_id: number | null;
  warning: string | null;
  provider?: string;
  forecast_start: string;
};
export const labels: Record<Risk, string> = {
  LOW: "Low",
  MODERATE: "Moderate",
  HIGH: "High",
  SEVERE: "Severe",
  NO_TRAVEL: "No travel",
  UNKNOWN: "Unknown",
};
export const colors: Record<Risk, string> = {
  LOW: "#2b9d83",
  MODERATE: "#d9a823",
  HIGH: "#e67e35",
  SEVERE: "#c73b3b",
  NO_TRAVEL: "#692b54",
  UNKNOWN: "#8b98a3",
};
export const routeColors = ["#2458c5", "#52667e", "#856a9f"];
export const chicago = {
  name: "Chicago, Illinois, US",
  lat: 41.8781,
  lon: -87.6298,
  timezone: "America/Chicago",
};
export const indy = {
  name: "Indianapolis, Indiana, US",
  lat: 39.7684,
  lon: -86.1581,
  timezone: "America/Indiana/Indianapolis",
};
// Common regional starting points, verified against the same US geocoding service.
export const suggestedCities: Place[] = [
  chicago,
  indy,
  {
    name: "Columbus, Ohio, US",
    lat: 39.96118,
    lon: -82.99879,
    timezone: "America/New_York",
  },
  {
    name: "Detroit, Michigan, US",
    lat: 42.33143,
    lon: -83.04575,
    timezone: "America/Detroit",
  },
  {
    name: "St Louis, Missouri, US",
    lat: 38.62727,
    lon: -90.19789,
    timezone: "America/Chicago",
  },
  {
    name: "Louisville, Kentucky, US",
    lat: 38.25424,
    lon: -85.75941,
    timezone: "America/Kentucky/Louisville",
  },
];
export const samePlace = (a: Place, b: Place) =>
  a.name === b.name || (a.lat === b.lat && a.lon === b.lon);
export const duration = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  return Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
};
const wallFormat = "YYYY-MM-DDTHH:mm";
export const wallTime = (instant: number, zone: string) =>
  dayjs(instant).tz(zone).format(wallFormat);
export const dateLocal = (zone = chicago.timezone, offset = 15) =>
  wallTime(Date.now() + offset * 60000, zone);
// US wall-clock times in DST gaps and folds must not silently select an instant.
export function departureInstant(wall: string, zone: string): number {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(wall)) return NaN;
  try {
    const instant = dayjs.tz(wall, zone).valueOf();
    if (!Number.isFinite(instant) || wallTime(instant, zone) !== wall)
      return NaN;
    if (
      [-3600000, 3600000].some(
        (shift) => wallTime(instant + shift, zone) === wall,
      )
    )
      return NaN;
    return instant;
  } catch {
    return NaN;
  }
}
export const stamp = (s: string, zone: string) =>
  new Date(s).toLocaleString("en-US", {
    timeZone: zone,
    timeZoneName: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
