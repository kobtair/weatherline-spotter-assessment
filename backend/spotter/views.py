import hmac
import json
import logging
import math
import os
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.core.cache import cache
from django.http import JsonResponse
from django.views.decorators.http import require_GET, require_POST
from routing.providers import RouteDistanceError, _get
from routing.service import SampleLimitError, compare_routes

log = logging.getLogger(__name__)


def review_guard(request, purpose):
    """Keep hosted live provider access limited to the assessment link.
    Local runs are open by default. In production, fail closed if no token is configured.
    """
    expected = os.getenv("REVIEW_TOKEN", "")
    if not expected and os.getenv("VERCEL"):
        return JsonResponse({"error": "Reviewer access is not configured."}, status=503)
    if expected and not hmac.compare_digest(
        expected.encode(), request.headers.get("X-Review-Token", "").encode()
    ):
        return JsonResponse(
            {"error": "Open the assessment reviewer link to access live routing."},
            status=403,
        )
    if expected:
        key = f"demo:rate:{purpose}:{int(datetime.now(UTC).timestamp()) // 60}"
        cache.add(key, 0, 90)
        try:
            count = cache.incr(key)
        except ValueError:
            cache.set(key, 1, 90)
            count = 1
        limit = 8 if purpose == "compare" else 40
        if count > limit:
            response = JsonResponse(
                {"error": "Demo request limit reached. Try again in a minute."},
                status=429,
            )
            response["Retry-After"] = "60"
            return response
    return None


@require_GET
def health(request):
    return JsonResponse({"status": "ok"})


def valid_timezone(value):
    if not isinstance(value, str) or not value:
        return False
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError):
        return False
    return True


@require_GET
def places(request):
    denied = review_guard(request, "places")
    if denied is not None:
        return denied
    query = request.GET.get("q", "").strip()
    if not 2 <= len(query) <= 100:
        return JsonResponse({"places": []})
    try:
        response = _get(
            "https://geocoding-api.open-meteo.com/v1/search",
            {
                "name": query,
                "count": 8,
                "language": "en",
                "format": "json",
                "countryCode": "US",
            },
        )
        return JsonResponse(
            {
                "places": [
                    {
                        "name": ", ".join(
                            filter(
                                None,
                                [p["name"], p.get("admin1"), p.get("country_code")],
                            )
                        ),
                        "lat": p["latitude"],
                        "lon": p["longitude"],
                        "timezone": p["timezone"],
                    }
                    for p in response.get("results", [])
                    if valid_timezone(p.get("timezone"))
                ]
            }
        )
    except (OSError, ValueError, KeyError, TypeError, IndexError, OverflowError):
        return JsonResponse(
            {"error": "Place lookup unavailable. Try again shortly."}, status=503
        )


def coordinate(value):
    if not isinstance(value, list) or len(value) != 2:
        raise ValueError("Invalid coordinates")
    if any(isinstance(v, bool) for v in value):
        raise ValueError("Invalid coordinates")
    lat, lon = map(float, value)
    if (
        not math.isfinite(lat)
        or not math.isfinite(lon)
        or not -90 <= lat <= 90
        or not -180 <= lon <= 180
    ):
        raise ValueError("Invalid coordinates")
    return lat, lon


@require_POST
def compare(request):
    denied = review_guard(request, "compare")
    if denied is not None:
        return denied
    try:
        b = json.loads(request.body)
        if not isinstance(b, dict):
            raise TypeError("Expected a JSON object")
        origin, destination = coordinate(b["origin"]), coordinate(b["destination"])
        if origin == destination:
            raise ValueError("Choose two different locations")
        departure = datetime.fromisoformat(b["departure"])
        if departure.tzinfo is None:
            raise ValueError("Departure must include timezone")
        now = datetime.now(UTC)
        if not now - timedelta(minutes=5) <= departure <= now + timedelta(hours=48):
            raise ValueError("Departure must be within the next 48 hours")
        if isinstance(b["weight"], bool):
            raise TypeError("Enter a valid load in pounds")
        weight = float(b["weight"])
        if not math.isfinite(weight) or not 0 <= weight <= 100000:
            raise ValueError("Enter a valid load in pounds")
        interval = b["interval"]
        if isinstance(interval, bool) or interval not in (10, 25, 50):
            raise ValueError("Choose 10, 25 or 50 miles")
        interval = int(interval)
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError) as ex:
        return JsonResponse({"error": str(ex)}, status=400)
    try:
        return JsonResponse(
            compare_routes(origin, destination, departure, weight, interval)
        )
    except (SampleLimitError, RouteDistanceError) as ex:
        return JsonResponse({"error": str(ex)}, status=400)
    except (OSError, ValueError, KeyError, TypeError, IndexError, OverflowError) as ex:
        log.warning("Route provider failed: %s", type(ex).__name__)
        return JsonResponse(
            {
                "error": "Could not retrieve complete routing or forecast data. Try another corridor or retry shortly."
            },
            status=503,
        )
