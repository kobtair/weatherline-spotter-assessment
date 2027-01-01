"""Minimal, replaceable provider adapters with explicit units and timeout."""

import json
import os
import re
import time
from datetime import UTC, datetime
from functools import lru_cache
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from routing.geometry import decode_polyline
from routing.risk import Weather


def _get(base, params):
    ttl = 900 if "valhalla" in base else 600
    return _cached_get(base, tuple(params.items()), int(time.time()) // ttl)


@lru_cache(maxsize=128)
def _cached_get(base, pairs, bucket):
    params = dict(pairs)
    request = Request(
        base + "?" + urlencode(params),
        headers={
            "User-Agent": "SpotterAssessment/0.1",
            "X-Client-Id": "weatherline-spotter-assessment-review",
        },
    )
    with urlopen(request, timeout=35) as result:
        return json.load(result)


@lru_cache(maxsize=64)
def _stadia_route(payload, key, bucket):
    # Keep the credential in an authorization header, not in a URL or browser.
    request = Request(
        "https://api.stadiamaps.com/route/v1",
        data=payload.encode(),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Stadia-Auth " + key,
            "User-Agent": "WeatherlineAssessment/1.0",
        },
    )
    with urlopen(request, timeout=35) as result:
        return json.load(result)


def route_provider():
    return "Stadia Maps" if os.getenv("STADIA_API_KEY") else "Valhalla public demo"


class RouteDistanceError(ValueError):
    """The routing provider rejected the trip distance."""


def truck_routes(origin, destination):
    payload = {
        "locations": [
            {"lat": origin[0], "lon": origin[1]},
            {"lat": destination[0], "lon": destination[1]},
        ],
        "costing": "truck",
        "alternates": 2,
        "units": "miles",
        "shape_format": "polyline6",
    }
    try:
        serialized = json.dumps(payload, separators=(",", ":"))
        key = os.getenv("STADIA_API_KEY")
        if key:
            result = _stadia_route(serialized, key, int(time.time()) // 900)
        elif os.getenv("VERCEL"):
            raise ValueError("Hosted routing credentials missing")
        else:
            result = _get(
                os.getenv("VALHALLA_URL", "https://valhalla1.openstreetmap.de/route"),
                {"json": serialized},
            )
    except HTTPError as ex:
        if ex.code == 400:
            try:
                details = json.loads(ex.read(4096))
            except (ValueError, OSError):
                details = {}
            if isinstance(details, dict) and details.get("error_code") == 154:
                distance = re.search(r"(\d+)\s*meters", str(details.get("error", "")))
                limit = (
                    f" (about {int(distance.group(1)) / 1609.344:,.0f} mi)"
                    if distance
                    else ""
                )
                raise RouteDistanceError(
                    f"This trip exceeds the routing provider's distance limit{limit}. Choose closer cities or compare shorter legs separately."
                ) from ex
        raise
    seen = set()
    routes = []
    for trip in [
        result["trip"],
        *(alt["trip"] for alt in result.get("alternates", [])),
    ]:
        leg = trip["legs"][0]
        if leg["shape"] in seen:
            continue
        seen.add(leg["shape"])
        routes.append(
            {
                "shape": decode_polyline(leg["shape"]),
                "maneuvers": leg["maneuvers"],
                "miles": trip["summary"]["length"],
                "seconds": trip["summary"]["time"],
            }
        )
    return routes


def forecasts(points, days=4):
    """Request in batches of 30; return UTC-hour-indexed series in input order."""
    output = []
    for start in range(0, len(points), 30):
        chunk = points[start : start + 30]
        response = _get(
            os.getenv("WEATHER_URL", "https://api.open-meteo.com/v1/forecast"),
            {
                "latitude": ",".join(str(round(p[0], 5)) for p in chunk),
                "longitude": ",".join(str(round(p[1], 5)) for p in chunk),
                "hourly": "wind_speed_10m,rain,showers,snowfall",
                "wind_speed_unit": "mph",
                "precipitation_unit": "inch",
                "timezone": "GMT",
                "forecast_days": days,
            },
        )
        if isinstance(response, dict):
            response = [response]
        if len(response) != len(chunk):
            raise ValueError("Forecast count differs from requested locations")
        for series in response:
            units = series["hourly_units"]
            if units["wind_speed_10m"] not in ("mp/h", "mph") or any(
                units[k] != "inch" for k in ("rain", "showers", "snowfall")
            ):
                raise ValueError("Unexpected units")
            hourly = series["hourly"]
            output.append(
                {
                    datetime.fromisoformat(t).replace(tzinfo=UTC): Weather(
                        w, r + s if r is not None and s is not None else None, n
                    )
                    for t, w, r, s, n in zip(
                        hourly["time"],
                        hourly["wind_speed_10m"],
                        hourly["rain"],
                        hourly["showers"],
                        hourly["snowfall"],
                        strict=True,
                    )
                }
            )
    return output


def at_hour(series, eta):
    hour = eta.astimezone(UTC).replace(minute=0, second=0, microsecond=0)
    return series.get(hour, Weather(None, None, None))
