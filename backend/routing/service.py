"""Compute route comparisons with traceable risk and forecast data."""

from dataclasses import asdict
from datetime import UTC, datetime, timedelta

from routing.geometry import Checkpoint, checkpoint_samples
from routing.providers import at_hour, forecasts, route_provider, truck_routes
from routing.risk import (
    Classification,
    Risk,
    Segment,
    Weather,
    classify,
    recommend,
    summarize,
)


class SampleLimitError(ValueError):
    """The demo cannot fetch this many distinct forecast locations."""


def _point_key(point: Checkpoint) -> tuple[float, float]:
    return round(point.latitude, 5), round(point.longitude, 5)


def _risk_name(classification: Classification) -> str:
    return classification.level.name if classification.level is not None else "UNKNOWN"


def _interval_classification(a: Classification, b: Classification) -> Classification:
    """Use the worse endpoint; an unknown endpoint cannot disguise No Travel."""
    if a.level == Risk.NO_TRAVEL:
        return a
    if b.level == Risk.NO_TRAVEL:
        return b
    if a.level is None or b.level is None:
        return Classification(
            None, ("Incomplete weather forecast at interval endpoint",)
        )
    return max((a, b), key=lambda item: item.level)


def _forecast_window(
    series: dict[datetime, Weather], load_lb: float, start: datetime, end: datetime
):
    return [
        {
            "hour": t.isoformat(),
            **asdict(weather),
            "risk": _risk_name(classify(weather, load_lb)),
        }
        for t, weather in series.items()
        if start <= t <= end
    ]


def compare_routes(origin, destination, departure, load_lb, interval):
    routes = truck_routes(origin, destination)
    if not routes:
        raise ValueError("Routing provider returned no routes")

    checkpoints_by_route = [
        checkpoint_samples(
            route["shape"],
            route["maneuvers"],
            route["miles"],
            route["seconds"],
            departure,
            interval,
        )
        for route in routes
    ]
    unique = list(
        dict.fromkeys(
            _point_key(point)
            for checkpoints in checkpoints_by_route
            for point in checkpoints
        )
    )
    if len(unique) > 300:
        raise SampleLimitError(
            "This trip exceeds the 300-location forecast limit. Choose 25 or 50 mi spacing, or a shorter trip."
        )

    now = datetime.now(UTC)
    horizon = max(
        point.eta for checkpoints in checkpoints_by_route for point in checkpoints
    )
    days = min(7, max(4, (horizon.astimezone(UTC).date() - now.date()).days + 1))
    forecast_by_point = dict(zip(unique, forecasts(unique, days=days), strict=True))
    slider_start = now.replace(minute=0, second=0, microsecond=0)
    slider_end = slider_start + timedelta(hours=48)

    output = []
    scores = []
    for idx, (route, checkpoints) in enumerate(
        zip(routes, checkpoints_by_route, strict=True)
    ):
        samples = []
        classifications = []
        for point in checkpoints:
            series = forecast_by_point[_point_key(point)]
            weather = at_hour(series, point.eta)
            classification = classify(weather, load_lb)
            classifications.append(classification)
            samples.append(
                {
                    **asdict(point),
                    "eta": point.eta.isoformat(),
                    "weather": asdict(weather),
                    "risk": _risk_name(classification),
                    "reasons": classification.reasons,
                    "forecast": _forecast_window(
                        series, load_lb, slider_start, slider_end
                    ),
                }
            )
        segments = [
            Segment(b.mile - a.mile, _interval_classification(ca, cb))
            for a, b, ca, cb in zip(
                checkpoints[:-1],
                checkpoints[1:],
                classifications[:-1],
                classifications[1:],
                strict=True,
            )
        ]
        score = summarize(segments, route["seconds"])
        scores.append(score)
        output.append(
            {
                "id": idx,
                "miles": route["miles"],
                "duration_seconds": route["seconds"],
                "geometry": [[lon, lat] for lat, lon in route["shape"]],
                "checkpoints": samples,
                "segments": [
                    {"miles": segment.miles, "risk": _risk_name(segment.classification)}
                    for segment in segments
                ],
                "summary": {**asdict(score), "eligible": score.eligible},
            }
        )
    return {
        "routes": output,
        "provider": route_provider(),
        "recommended_id": recommend(scores),
        "forecast_start": slider_start.isoformat(),
        "warning": None
        if len(routes) == 3
        else f"Routing service returned {len(routes)} distinct routes.",
    }
