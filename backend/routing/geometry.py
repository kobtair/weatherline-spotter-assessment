"""Road-distance and elapsed-time checkpoint samples."""

from bisect import bisect_right
from dataclasses import dataclass
from datetime import datetime, timedelta
from itertools import pairwise
from math import asin, cos, radians, sin, sqrt


def decode_polyline(encoded: str, precision=6):
    coords, index, lat, lon = [], 0, 0, 0
    while index < len(encoded):
        deltas = []
        for _ in range(2):
            result, shift = 0, 0
            while True:
                if index >= len(encoded):
                    raise ValueError("Truncated polyline")
                value = ord(encoded[index]) - 63
                index += 1
                if not 0 <= value <= 63 or shift > 30:
                    raise ValueError("Invalid polyline")
                result |= (value & 31) << shift
                if value < 32:
                    break
                shift += 5
            deltas.append(~(result >> 1) if result & 1 else result >> 1)
        lat += deltas[0]
        lon += deltas[1]
        coords.append((lat / 10**precision, lon / 10**precision))
    return coords


def distance(a, b):
    lat1, lon1, lat2, lon2 = map(radians, (*a, *b))
    h = (
        sin((lat2 - lat1) / 2) ** 2
        + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    )
    return 3958.76 * 2 * asin(sqrt(min(1, h)))


@dataclass(frozen=True)
class Checkpoint:
    mile: float
    latitude: float
    longitude: float
    elapsed_seconds: float
    eta: datetime


def checkpoint_samples(
    shape, maneuvers, total_miles, total_seconds, departure, interval
):
    if interval not in (10, 25, 50):
        raise ValueError("Interval must be 10, 25 or 50 miles")
    if departure.tzinfo is None:
        raise ValueError("Departure timezone required")
    if len(shape) < 2 or total_miles <= 0 or total_seconds <= 0:
        raise ValueError("Invalid route")
    # Geometric cumulative distances within legs; provider-reported route
    # length/time are authoritative, with proportional normalization for rounding.
    cumulative = [0.0]
    for a, b in pairwise(shape):
        cumulative.append(cumulative[-1] + distance(a, b))
    if cumulative[-1] == 0:
        raise ValueError("Zero-length geometry")
    mile_marks = [total_miles * d / cumulative[-1] for d in cumulative]
    time_marks = [None] * len(shape)
    time_marks[0] = 0.0
    elapsed = 0.0
    for m in maneuvers:
        start, end, duration = (
            m["begin_shape_index"],
            m["end_shape_index"],
            float(m["time"]),
        )
        if not 0 <= start <= end < len(shape) or duration < 0:
            raise ValueError("Invalid maneuver")
        span = cumulative[end] - cumulative[start]
        for i in range(start, end + 1):
            fraction = (cumulative[i] - cumulative[start]) / span if span else 0
            time_marks[i] = elapsed + duration * fraction
        elapsed += duration
    if elapsed <= 0 or any(t is None for t in time_marks):
        raise ValueError("Incomplete maneuver timing")
    time_marks = [
        min(total_seconds, max(0, t * total_seconds / elapsed)) for t in time_marks
    ]
    time_marks[0], time_marks[-1] = 0.0, total_seconds
    checkpoints = [
        float(m) for m in range(0, int(total_miles) + 1, interval) if m < total_miles
    ]
    checkpoints.append(float(total_miles))
    out = []
    for mile in checkpoints:
        i = min(len(shape) - 2, max(0, bisect_right(mile_marks, mile) - 1))
        span = mile_marks[i + 1] - mile_marks[i]
        f = (mile - mile_marks[i]) / span if span else 1.0
        a, b = shape[i], shape[i + 1]
        sec = time_marks[i] + f * (time_marks[i + 1] - time_marks[i])
        out.append(
            Checkpoint(
                mile,
                a[0] + f * (b[0] - a[0]),
                a[1] + f * (b[1] - a[1]),
                sec,
                departure + timedelta(seconds=sec),
            )
        )
    return out
