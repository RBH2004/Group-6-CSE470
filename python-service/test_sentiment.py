"""Run with:  python -m unittest python-service/test_sentiment.py  (or from python-service/: python -m unittest)"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sentiment import load_model, tokenize  # noqa: E402


class SentimentTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model, cls.size = load_model()

    def test_training_data_loaded(self):
        self.assertGreaterEqual(self.size, 60)

    def test_negation_becomes_one_token(self):
        self.assertEqual(tokenize("Not good at all"), ["not_good", "all"])

    def test_clear_reviews(self):
        self.assertEqual(self.model.predict("Great value, very happy and cheaper than other shops")["label"], "positive")
        self.assertEqual(self.model.predict("Fake discount, overpriced and poor quality")["label"], "negative")
        self.assertEqual(self.model.predict("It is okay, average, nothing special")["label"], "neutral")

    def test_unknown_words_are_neutral(self):
        self.assertEqual(self.model.predict("zzzz qqqq")["label"], "neutral")

    def test_probabilities_sum_to_one(self):
        probs = self.model.predict("good price")["probabilities"]
        self.assertAlmostEqual(sum(probs.values()), 1.0, places=2)


if __name__ == "__main__":
    unittest.main()
