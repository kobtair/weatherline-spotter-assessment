export type Risk =
  "LOW" | "MODERATE" | "HIGH" | "SEVERE" | "NO_TRAVEL" | "UNKNOWN";
export type Place = { name: string; lat: number; lon: number };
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
};
export const indy = {
  name: "Indianapolis, Indiana, US",
  lat: 39.7684,
  lon: -86.1581,
};
// Common regional starting points, verified against the same US geocoding service.
export const suggestedCities: Place[] = [
  chicago,
  indy,
  { name: "Columbus, Ohio, US", lat: 39.96118, lon: -82.99879 },
  { name: "Detroit, Michigan, US", lat: 42.33143, lon: -83.04575 },
  { name: "St Louis, Missouri, US", lat: 38.62727, lon: -90.19789 },
  { name: "Louisville, Kentucky, US", lat: 38.25424, lon: -85.75941 },
];
export const samePlace = (a: Place, b: Place) =>
  a.name === b.name || (a.lat === b.lat && a.lon === b.lon);
export const duration = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  return Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
};
export const dateLocal = (offset = 15) => {
  const d = new Date(Date.now() + offset * 60000);
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
export const stamp = (s: string) =>
  new Date(s).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
