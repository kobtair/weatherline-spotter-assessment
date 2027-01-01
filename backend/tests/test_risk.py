from unittest import TestCase

from routing.risk import (
    Classification,
    Risk,
    Segment,
    Weather,
    classify,
    recommend,
    summarize,
)


class RiskTests(TestCase):
    def test_wind_boundaries(self):
        for wind, risk in [
            (0, Risk.LOW),
            (24.99, Risk.LOW),
            (25, Risk.MODERATE),
            (35, Risk.HIGH),
            (45, Risk.SEVERE),
            (55, Risk.NO_TRAVEL),
        ]:
            with self.subTest(wind=wind):
                self.assertEqual(classify(Weather(wind, 0, 0), 0).level, risk)

    def test_weight_thresholds(self):
        for wind, weight, risk in [
            (50, 30000, Risk.SEVERE),
            (50, 30001, Risk.NO_TRAVEL),
            (40, 40000, Risk.HIGH),
            (40, 40001, Risk.SEVERE),
        ]:
            self.assertEqual(classify(Weather(wind, 0, 0), weight).level, risk)

    def test_rain_snow_boundaries(self):
        for rain, risk in [
            (0.09, Risk.LOW),
            (0.1, Risk.MODERATE),
            (0.25, Risk.HIGH),
            (0.5, Risk.SEVERE),
            (1, Risk.SEVERE),
            (1.01, Risk.NO_TRAVEL),
        ]:
            self.assertEqual(classify(Weather(0, rain, 0), 0).level, risk)
        for snow, risk in [
            (0.49, Risk.LOW),
            (0.5, Risk.MODERATE),
            (1, Risk.HIGH),
            (2, Risk.SEVERE),
            (3, Risk.SEVERE),
            (3.01, Risk.NO_TRAVEL),
        ]:
            self.assertEqual(classify(Weather(0, 0, snow), 0).level, risk)

    def test_max_or_unknown(self):
        self.assertEqual(classify(Weather(0, 0, 3.1), 0).level, Risk.NO_TRAVEL)
        self.assertIsNone(classify(Weather(None, 0, 0), 0).level)

    def test_rank_and_hard_exclusions(self):
        def route(cl, miles, time=100):
            return summarize([Segment(miles, Classification(cl, ()))], time)

        routes = [
            route(Risk.NO_TRAVEL, 1),
            route(None, 1),
            route(Risk.SEVERE, 1),
            route(Risk.HIGH, 50),
            route(Risk.LOW, 100, 500),
        ]
        self.assertEqual(recommend(routes), 4)
        self.assertIsNone(recommend(routes[:2]))

    def test_weighted_score(self):
        score = summarize(
            [
                Segment(9, Classification(Risk.LOW, ())),
                Segment(1, Classification(Risk.HIGH, ())),
            ],
            100,
        )
        self.assertAlmostEqual(score.average_risk, 0.2)
