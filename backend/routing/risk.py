"""Pure, independently testable assessment policy."""

from dataclasses import dataclass
from enum import IntEnum
from math import isfinite


class Risk(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4


@dataclass(frozen=True)
class Weather:
    wind_mph: float | None
    rain_in: float | None
    snow_in: float | None


@dataclass(frozen=True)
class Classification:
    level: Risk | None
    reasons: tuple[str, ...]


def _valid(value):
    return value is not None and isfinite(value) and value >= 0


def classify(weather: Weather, load_lb: float) -> Classification:
    if not _valid(load_lb):
        raise ValueError("Load must be nonnegative and finite.")
    if not all(
        _valid(value) for value in (weather.wind_mph, weather.rain_in, weather.snow_in)
    ):
        # A known hard exclusion remains decisive even if another forecast field is missing.
        wind, rain, snow = weather.wind_mph, weather.rain_in, weather.snow_in
        if _valid(wind) and (wind >= 55 or (45 <= wind < 55 and load_lb > 30000)):
            return Classification(Risk.NO_TRAVEL, ("Wind exceeds travel threshold",))
        if _valid(rain) and rain > 1:
            return Classification(Risk.NO_TRAVEL, ("Rain exceeds travel threshold",))
        if _valid(snow) and snow > 3:
            return Classification(Risk.NO_TRAVEL, ("Snow exceeds travel threshold",))
        return Classification(None, ("Incomplete weather forecast",))
    wind, rain, snow = weather.wind_mph, weather.rain_in, weather.snow_in
    wind_risk = (
        Risk.NO_TRAVEL
        if wind >= 55
        else Risk.SEVERE
        if wind >= 45
        else Risk.HIGH
        if wind >= 35
        else Risk.MODERATE
        if wind >= 25
        else Risk.LOW
    )
    rain_risk = (
        Risk.NO_TRAVEL
        if rain > 1
        else Risk.SEVERE
        if rain >= 0.50
        else Risk.HIGH
        if rain >= 0.25
        else Risk.MODERATE
        if rain >= 0.10
        else Risk.LOW
    )
    snow_risk = (
        Risk.NO_TRAVEL
        if snow > 3
        else Risk.SEVERE
        if snow >= 2
        else Risk.HIGH
        if snow >= 1
        else Risk.MODERATE
        if snow >= 0.5
        else Risk.LOW
    )
    reasons = {"Wind": wind_risk, "Rain": rain_risk, "Snow": snow_risk}
    if load_lb > 30000 and 45 <= wind < 55:
        reasons["Load over 30,000 lb in severe wind"] = Risk.NO_TRAVEL
    if load_lb > 40000 and 35 <= wind < 45:
        reasons["Load over 40,000 lb in high wind"] = Risk.SEVERE
    level = max(reasons.values())
    return Classification(
        level, tuple(name for name, risk in reasons.items() if risk == level)
    )


@dataclass(frozen=True)
class Segment:
    miles: float
    classification: Classification


@dataclass(frozen=True)
class RouteRisk:
    severe_miles: float
    high_miles: float
    no_travel_miles: float
    unknown_miles: float
    average_risk: float | None
    duration_seconds: float

    @property
    def eligible(self):
        return self.no_travel_miles == 0 and self.unknown_miles == 0

    @property
    def rank(self):
        return (
            self.severe_miles,
            self.high_miles,
            self.average_risk,
            self.duration_seconds,
        )


def summarize(segments: list[Segment], duration_seconds: float) -> RouteRisk:
    if not segments or not _valid(duration_seconds):
        raise ValueError("Valid route duration and segments required.")
    if any(not _valid(s.miles) or s.miles == 0 for s in segments):
        raise ValueError("Every segment needs positive miles.")
    miles = {
        level: sum(s.miles for s in segments if s.classification.level == level)
        for level in (*Risk, None)
    }
    known = sum(miles[r] for r in Risk)
    average = sum(miles[r] * int(r) for r in Risk) / known if known else None
    return RouteRisk(
        miles[Risk.SEVERE],
        miles[Risk.HIGH],
        miles[Risk.NO_TRAVEL],
        miles[None],
        average,
        duration_seconds,
    )


def recommend(routes: list[RouteRisk]) -> int | None:
    candidates = [i for i, route in enumerate(routes) if route.eligible]
    return min(candidates, key=lambda i: routes[i].rank) if candidates else None
