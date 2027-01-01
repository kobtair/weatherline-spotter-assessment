import os
from unittest import TestCase
from unittest.mock import patch

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "spotter.settings")
import django

django.setup()
from datetime import UTC

from django.core.cache import cache
from django.test import RequestFactory
from spotter.views import compare, places, review_guard


class DemoAccessTests(TestCase):
    def setUp(self):
        self.factory = RequestFactory()
        cache.clear()

    def test_local_access_without_token(self):
        with patch.dict(os.environ, {"REVIEW_TOKEN": "", "VERCEL": ""}):
            self.assertIsNone(review_guard(self.factory.get("/api/places"), "places"))

    def test_deployed_missing_token_fails_closed(self):
        with patch.dict(os.environ, {"REVIEW_TOKEN": "", "VERCEL": "1"}):
            self.assertEqual(
                review_guard(self.factory.get("/api/places"), "places").status_code, 503
            )

    def test_hosted_wrong_token_rejected_before_provider(self):
        with (
            patch.dict(os.environ, {"REVIEW_TOKEN": "test-only", "VERCEL": "1"}),
            patch("spotter.views.compare_routes") as provider,
        ):
            request = self.factory.post(
                "/api/compare",
                data="{}",
                content_type="application/json",
                HTTP_X_REVIEW_TOKEN="wrong",
            )
            self.assertEqual(compare(request).status_code, 403)
            provider.assert_not_called()

    def test_access_cap(self):
        with patch.dict(os.environ, {"REVIEW_TOKEN": "test-only", "VERCEL": "1"}):
            request = self.factory.post("/api/compare", HTTP_X_REVIEW_TOKEN="test-only")
            for _ in range(8):
                self.assertIsNone(review_guard(request, "compare"))
            self.assertEqual(review_guard(request, "compare").status_code, 429)

    def test_sample_limit_explains_how_to_recover(self):
        import json
        from datetime import datetime, timedelta

        from routing.service import SampleLimitError

        payload = {
            "origin": [41, -87],
            "destination": [39, -86],
            "departure": (datetime.now(UTC) + timedelta(minutes=15)).isoformat(),
            "weight": 32000,
            "interval": 10,
        }
        with (
            patch.dict(os.environ, {"REVIEW_TOKEN": "", "VERCEL": ""}),
            patch(
                "spotter.views.compare_routes",
                side_effect=SampleLimitError("Choose 25 or 50 mi spacing."),
            ),
        ):
            request = self.factory.post(
                "/api/compare",
                data=json.dumps(payload),
                content_type="application/json",
            )
            response = compare(request)
            self.assertEqual(response.status_code, 400)
            self.assertIn("25 or 50", json.loads(response.content)["error"])

    def test_provider_distance_limit_gives_actionable_error(self):
        import io
        import json
        from datetime import datetime, timedelta
        from urllib.error import HTTPError

        payload = {
            "origin": [41.8781, -87.6298],
            "destination": [61.2181, -149.9003],
            "departure": (datetime.now(UTC) + timedelta(minutes=15)).isoformat(),
            "weight": 32000,
            "interval": 25,
        }
        response_body = {
            "error_code": 154,
            "error": "Path distance exceeds the max distance limit: 1500000 meters",
            "status_code": 400,
        }
        provider_error = HTTPError(
            "https://valhalla1.openstreetmap.de/route",
            400,
            "Bad Request",
            None,
            io.BytesIO(json.dumps(response_body).encode()),
        )
        with (
            patch.dict(
                os.environ, {"REVIEW_TOKEN": "", "VERCEL": "", "STADIA_API_KEY": ""}
            ),
            patch("routing.providers._get", side_effect=provider_error),
            patch("routing.service.forecasts") as forecasts,
        ):
            response = compare(
                self.factory.post(
                    "/api/compare",
                    data=json.dumps(payload),
                    content_type="application/json",
                )
            )
            self.assertEqual(response.status_code, 400)
            message = json.loads(response.content)["error"]
            self.assertIn("932 mi", message)
            self.assertIn("shorter legs", message)
            forecasts.assert_not_called()

    def test_invalid_fields_never_call_provider(self):
        import json
        from datetime import UTC, datetime, timedelta

        valid = {
            "origin": [41, -87],
            "destination": [39, -86],
            "departure": (datetime.now(UTC) + timedelta(minutes=15)).isoformat(),
            "weight": 32000,
            "interval": 25,
        }
        invalid = [
            [],
            None,
            {**valid, "interval": 10.5},
            {**valid, "interval": True},
            {**valid, "weight": True},
            {**valid, "origin": [True, -87]},
            {**valid, "weight": float("nan")},
            {**valid, "departure": "invalid"},
        ]
        with (
            patch.dict(os.environ, {"REVIEW_TOKEN": "", "VERCEL": ""}),
            patch("spotter.views.compare_routes") as provider,
        ):
            for payload in invalid:
                with self.subTest(payload=payload):
                    response = compare(
                        self.factory.post(
                            "/api/compare",
                            data=json.dumps(payload),
                            content_type="application/json",
                        )
                    )
                    self.assertEqual(response.status_code, 400)
            provider.assert_not_called()

    def test_malformed_provider_data_returns_recoverable_error(self):
        import json
        from datetime import UTC, datetime, timedelta

        payload = {
            "origin": [41, -87],
            "destination": [39, -86],
            "departure": (datetime.now(UTC) + timedelta(minutes=15)).isoformat(),
            "weight": 32000,
            "interval": 25,
        }
        with (
            patch.dict(os.environ, {"REVIEW_TOKEN": "", "VERCEL": ""}),
            patch(
                "spotter.views.compare_routes",
                side_effect=TypeError("bad provider payload"),
            ),
        ):
            response = compare(
                self.factory.post(
                    "/api/compare",
                    data=json.dumps(payload),
                    content_type="application/json",
                )
            )
            self.assertEqual(response.status_code, 503)
            self.assertNotIn("bad provider payload", response.content.decode())

    def test_places_include_valid_timezones(self):
        import json

        city = {
            "name": "Los Angeles",
            "admin1": "California",
            "country_code": "US",
            "latitude": 34.05,
            "longitude": -118.24,
            "timezone": "America/Los_Angeles",
        }
        with (
            patch.dict(os.environ, {"REVIEW_TOKEN": "", "VERCEL": ""}),
            patch(
                "spotter.views._get",
                return_value={
                    "results": [
                        city,
                        {**city, "timezone": "invalid/zone"},
                        {**city, "timezone": None},
                    ]
                },
            ),
        ):
            response = places(self.factory.get("/api/places", {"q": "Los Angeles"}))
            self.assertEqual(response.status_code, 200)
            matches = json.loads(response.content)["places"]
            self.assertEqual(len(matches), 1)
            self.assertEqual(matches[0]["timezone"], "America/Los_Angeles")
