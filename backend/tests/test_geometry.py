from datetime import UTC, datetime, timedelta
from unittest import TestCase

from routing.geometry import checkpoint_samples, decode_polyline


class GeometryTests(TestCase):
    def test_polyline(self):
        self.assertEqual(
            decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5),
            [(38.5, -120.2), (40.7, -120.95), (43.252, -126.453)],
        )

    def test_checkpoints_road_distance_and_eta(self):
        shape = [(0, 0), (0, 1), (0, 2)]
        maneuvers = [
            {"begin_shape_index": 0, "end_shape_index": 1, "time": 100},
            {"begin_shape_index": 1, "end_shape_index": 2, "time": 300},
        ]
        start = datetime(2027, 1, 1, tzinfo=UTC)
        points = checkpoint_samples(shape, maneuvers, 100, 400, start, 25)
        self.assertEqual([p.mile for p in points], [0, 25, 50, 75, 100])
        self.assertEqual([p.elapsed_seconds for p in points], [0, 50, 100, 250, 400])
        self.assertEqual(points[-1].eta, start + timedelta(seconds=400))
        self.assertEqual(points[-1].longitude, 2)

    def test_short_tail(self):
        points = checkpoint_samples(
            [(0, 0), (0, 1)],
            [{"begin_shape_index": 0, "end_shape_index": 1, "time": 100}],
            21,
            100,
            datetime.now(UTC),
            10,
        )
        self.assertEqual([p.mile for p in points], [0, 10, 20, 21])
