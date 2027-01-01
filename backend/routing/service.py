"""Compute a complete route comparison with traceable risk and forecast data."""
from dataclasses import asdict
from datetime import datetime, timezone, timedelta
from routing.geometry import checkpoint_samples
from routing.providers import truck_routes, forecasts, at_hour, route_provider
from routing.risk import classify, Segment, summarize, recommend


class SampleLimitError(ValueError):
    """The demo cannot fetch this many distinct forecast locations."""


def compare_routes(origin, destination, departure, load_lb, interval):
    routes=truck_routes(origin,destination)
    output=[]
    scores=[]
    checkpoints_by_route=[checkpoint_samples(r["shape"],r["maneuvers"],r["miles"],r["seconds"],departure,interval) for r in routes]
    def key(p):
        return round(p.latitude,5), round(p.longitude,5)
    unique=list(dict.fromkeys(key(p) for checkpoints in checkpoints_by_route for p in checkpoints))
    if len(unique)>300:
        raise SampleLimitError("This trip exceeds the 300-location forecast limit. Choose 25 or 50 mi spacing, or a shorter trip.")
    # Cover actual arrival times even for cross-country trips departing in 48h.
    now=datetime.now(timezone.utc)
    horizon=max(p.eta for checkpoints in checkpoints_by_route for p in checkpoints)
    days=min(7,max(4,(horizon.astimezone(timezone.utc).date()-now.date()).days+1))
    forecast_by_point=dict(zip(unique,forecasts(unique, days=days),strict=True))
    # The map timeline only exposes the next 48 hours. Arrival evaluation still
    # uses the entire fetched series, avoiding unnecessarily large responses.
    slider_start=now.replace(minute=0,second=0,microsecond=0)
    slider_end=slider_start+timedelta(hours=48)
    for idx, (route, checkpoints) in enumerate(zip(routes,checkpoints_by_route,strict=True)):
        series=[forecast_by_point[key(p)] for p in checkpoints]
        samples=[]
        for pt, weather_series in zip(checkpoints,series,strict=True):
            weather=at_hour(weather_series,pt.eta)
            classification=classify(weather,load_lb)
            samples.append({**asdict(pt),"eta":pt.eta.isoformat(),"weather":asdict(weather),"risk":classification.level.name if classification.level is not None else "UNKNOWN","reasons":classification.reasons,"classification":classification,
                            "forecast":[{"hour":t.isoformat(),**asdict(w),"risk":c.level.name if c.level is not None else "UNKNOWN"} for t,w in weather_series.items() if slider_start<=t<=slider_end for c in (classify(w,load_lb),)]})
        # Assign each interval its more conservative endpoint. Missing forecasts
        # remain unknown unless the other endpoint already proves No Travel.
        from routing.risk import Risk, Classification
        segments=[]
        for a,b in zip(samples,samples[1:]):
            ca,cb=a["classification"],b["classification"]
            if Risk.NO_TRAVEL in (ca.level,cb.level):
                c=ca if ca.level==Risk.NO_TRAVEL else cb
            elif None in (ca.level,cb.level):
                c=Classification(None,("Incomplete weather forecast at interval endpoint",))
            else:
                c=max((ca,cb),key=lambda x:x.level)
            segments.append(Segment(b["mile"]-a["mile"], c))
        score=summarize(segments,route["seconds"])
        scores.append(score)
        for s in samples:
            del s["classification"]
        output.append({"id":idx,"miles":route["miles"],"duration_seconds":route["seconds"],"geometry":[[lon,lat] for lat,lon in route["shape"]],"checkpoints":samples,"segments":[{"miles":s.miles,"risk":s.classification.level.name if s.classification.level is not None else "UNKNOWN"} for s in segments],"summary":{**asdict(score),"eligible":score.eligible}})
    return {"routes":output,"provider":route_provider(),"recommended_id":recommend(scores),"warning":None if len(routes)==3 else f"Routing service returned {len(routes)} distinct routes."}
