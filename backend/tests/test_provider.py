import json
from unittest import TestCase
from unittest.mock import MagicMock, patch

from routing.providers import _stadia_route, truck_routes


class RoutingProviderTests(TestCase):
    def test_key_is_only_in_authorization_header(self):
        with patch("routing.providers.urlopen") as request_open:
            response = MagicMock()
            response.__enter__.return_value.read.return_value = b'{"trip":{}}'
            request_open.return_value = response
            self.assertEqual(
                _stadia_route('{"costing":"truck"}', "test-only", 1), {"trip": {}}
            )
            request = request_open.call_args.args[0]
            self.assertEqual(request.full_url, "https://api.stadiamaps.com/route/v1")
            self.assertEqual(
                request.get_header("Authorization"), "Stadia-Auth test-only"
            )
            self.assertEqual(request.get_method(), "POST")
            self.assertEqual(json.loads(request.data)["costing"], "truck")

    def test_hosted_missing_key_does_not_fall_back(self):
        with (
            patch.dict("os.environ", {"VERCEL": "1", "STADIA_API_KEY": ""}),
            patch("routing.providers._get") as public,
        ):
            with self.assertRaisesRegex(ValueError, "credentials missing"):
                truck_routes((0, 0), (0, 1))
            public.assert_not_called()
