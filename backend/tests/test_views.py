import os
from unittest import TestCase
from unittest.mock import patch
os.environ.setdefault("DJANGO_SETTINGS_MODULE","spotter.settings")
import django
django.setup()
from django.test import RequestFactory
from django.core.cache import cache
from spotter.views import review_guard, compare


class DemoAccessTests(TestCase):
    def setUp(self):
        self.factory=RequestFactory()
        cache.clear()
    def test_local_access_without_token(self):
        with patch.dict(os.environ,{"REVIEW_TOKEN":"","VERCEL":""}):
            self.assertIsNone(review_guard(self.factory.get("/api/places"),"places"))
    def test_deployed_missing_token_fails_closed(self):
        with patch.dict(os.environ,{"REVIEW_TOKEN":"","VERCEL":"1"}):
            self.assertEqual(review_guard(self.factory.get("/api/places"),"places").status_code,503)
    def test_hosted_wrong_token_rejected_before_provider(self):
        with patch.dict(os.environ,{"REVIEW_TOKEN":"test-only","VERCEL":"1"}),patch("spotter.views.compare_routes") as provider:
            request=self.factory.post("/api/compare",data="{}",content_type="application/json",HTTP_X_REVIEW_TOKEN="wrong")
            self.assertEqual(compare(request).status_code,403)
            provider.assert_not_called()
    def test_access_cap(self):
        with patch.dict(os.environ,{"REVIEW_TOKEN":"test-only","VERCEL":"1"}):
            request=self.factory.post("/api/compare",HTTP_X_REVIEW_TOKEN="test-only")
            for _ in range(8):
                self.assertIsNone(review_guard(request,"compare"))
            self.assertEqual(review_guard(request,"compare").status_code,429)
