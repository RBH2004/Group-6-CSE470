"""Unit tests for the P1 matcher, P3 anomaly detector and P5 forecaster: python -m unittest"""
import unittest

import anomaly
import forecast
import matching


class MatchingTest(unittest.TestCase):
    def test_same_product_different_wording_auto_matches(self):
        s = matching.similarity({'title': 'SAMSUNG Galaxy A15 8 GB / 256 GB Official', 'brand': None},
                                {'title': 'Samsung Galaxy A15 8GB/256GB', 'brand': 'Samsung'})
        self.assertEqual(matching.decide(s['score']), 'auto')

    def test_different_model_is_not_auto(self):
        s = matching.similarity({'title': 'Samsung Galaxy A25 5G 4GB/128GB', 'brand': 'Samsung'},
                                {'title': 'Samsung Galaxy A15 4GB/128GB', 'brand': 'Samsung'})
        self.assertNotEqual(matching.decide(s['score']), 'auto')
        self.assertTrue(s['modelConflict'])

    def test_gtin_wins(self):
        catalog = [{'variantId': 7, 'productId': 3, 'title': 'Teer Soybean Oil 1 L', 'brand': 'Teer', 'gtin': '8900000079193'}]
        self.assertTrue(matching.is_valid_gtin('8900000079193'))
        result = matching.best_match({'title': 'something else', 'gtin': '8900000079193'}, catalog)
        self.assertEqual((result['method'], result['decision'], result['variantId']), ('gtin', 'auto', 7))

    def test_labelled_set_has_100_pairs_and_high_precision(self):
        report = matching.evaluate()
        self.assertGreaterEqual(report['pairs'], 100)
        self.assertGreaterEqual(report['precision'], 0.95)


class AnomalyTest(unittest.TestCase):
    history = [1000, 1010, 990, 1005, 995, 1002, 998, 1001]

    def test_normal_price_is_not_flagged(self):
        self.assertFalse(anomaly.check_price(1003, self.history)['outlier'])

    def test_extreme_price_is_flagged(self):
        result = anomaly.check_price(400, self.history)
        self.assertTrue(result['outlier'])
        self.assertGreater(abs(result['z']), 3)

    def test_needs_five_points(self):
        self.assertFalse(anomaly.check_price(10, [1, 2, 3])['enoughData'])


class ForecastTest(unittest.TestCase):
    def series(self, start, step, n=40):
        return [{'date': '2026-01-%02d' % (i + 1) if i < 31 else '2026-02-%02d' % (i - 30), 'price': start + step * i} for i in range(n)]

    def test_rising_series(self):
        self.assertEqual(forecast.forecast(self.series(100, 2))['direction'], 'likely_to_rise')

    def test_falling_series(self):
        self.assertEqual(forecast.forecast(self.series(300, -2))['direction'], 'likely_to_drop')

    def test_flat_series_is_stable_and_has_low_error(self):
        result = forecast.forecast(self.series(500, 0))
        self.assertEqual(result['direction'], 'stable')
        self.assertEqual(result['mape'], 0.0)

    def test_needs_30_observations(self):
        self.assertFalse(forecast.forecast(self.series(100, 1, n=10))['eligible'])


if __name__ == '__main__':
    unittest.main()
