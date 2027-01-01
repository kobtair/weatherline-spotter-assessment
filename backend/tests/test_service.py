from datetime import datetime, timezone, timedelta
from unittest import TestCase
from unittest.mock import patch
from routing.risk import Weather
from routing.service import compare_routes
from routing.providers import at_hour

class ServiceTests(TestCase):
    departure = datetime(2027,1,1,12,tzinfo=timezone.utc)
    def setUp(self):
        self.routes=[{"shape":[(0,0),(0,1)], "maneuvers":[{"begin_shape_index":0,"end_shape_index":1,"time":3600}], "miles":50,"seconds":3600},
                     {"shape":[(0,0),(1,0)], "maneuvers":[{"begin_shape_index":0,"end_shape_index":1,"time":7200}], "miles":50,"seconds":7200}]
    def run_comparison(self, weather):
        def sample(points, days=4):
            result=[]
            for lat,lon in points:
                w=weather(lat,lon)
                result.append({self.departure+timedelta(hours=i):w for i in range(3)})
            return result
        with patch("routing.service.truck_routes",return_value=self.routes),patch("routing.service.forecasts",side_effect=sample) as f:
            result=compare_routes((0,0),(0,1),self.departure,32000,25)
            self.assertEqual(f.call_count,1)
            self.assertEqual(len(f.call_args.args[0]),5) # shared origin requested once
            return result
    def test_heavy_wind_avoids_faster_route(self):
        result=self.run_comparison(lambda lat,lon:Weather(50 if lon>0 else 0,0,0))
        self.assertEqual(result["recommended_id"],1)
        self.assertEqual(result["routes"][0]["summary"]["no_travel_miles"],50)
        self.assertEqual(result["routes"][1]["summary"]["unknown_miles"],0)
        self.assertEqual(result["routes"][0]["checkpoints"][-1]["eta"],(self.departure+timedelta(hours=1)).isoformat())
    def test_all_unsafe_no_recommendation(self):
        result=self.run_comparison(lambda lat,lon:Weather(56,None,None))
        self.assertIsNone(result["recommended_id"])
        self.assertEqual(result["routes"][0]["summary"]["no_travel_miles"],50)
    def test_missing_forecast_is_unknown(self):
        result=self.run_comparison(lambda lat,lon:Weather(None,0,0))
        self.assertIsNone(result["recommended_id"])
        self.assertEqual(result["routes"][0]["summary"]["unknown_miles"],50)
    def test_forecast_uses_utc_hour_not_departure(self):
        t=self.departure+timedelta(minutes=30)
        self.assertEqual(at_hour({self.departure:Weather(15,0,0)},t).wind_mph,15)
        self.assertIsNone(at_hour({},t).wind_mph)

    def test_long_haul_extends_forecasts_and_keeps_timeline_bounded(self):
        now=datetime.now(timezone.utc).replace(minute=0,second=0,microsecond=0)
        departure=now+timedelta(hours=47)
        route={"shape":[(0,0),(0,1)],"maneuvers":[{"begin_shape_index":0,"end_shape_index":1,"time":60*3600}],"miles":3500,"seconds":60*3600}
        def sample(points,days=4):
            self.assertGreaterEqual(days,5)
            midnight=now.replace(hour=0)
            return [{midnight+timedelta(hours=i):Weather(0,0,0) for i in range(days*24)} for _ in points]
        with patch("routing.service.truck_routes",return_value=[route]),patch("routing.service.forecasts",side_effect=sample):
            result=compare_routes((0,0),(0,1),departure,32000,25)
        trip=result["routes"][0]
        self.assertEqual(trip["summary"]["unknown_miles"],0)
        self.assertEqual(trip["checkpoints"][-1]["eta"],(departure+timedelta(hours=60)).isoformat())
        self.assertEqual(len(trip["checkpoints"][0]["forecast"]),49)
