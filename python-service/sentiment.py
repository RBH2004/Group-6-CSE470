"""
C8 review sentiment: a Multinomial Naive Bayes text classifier written with the
Python standard library only (no pip install needed).

How it works (for the viva):
  1. Training: data/sentiment_train.csv holds labelled review sentences
     (positive / neutral / negative). Each sentence is split into tokens.
  2. For every label we count how often each token appears (the "bag of words").
  3. Prediction: for a new review we add up log P(label) + log P(token | label)
     for every token, with Laplace (+1) smoothing so unseen words do not give 0.
  4. The label with the highest score wins; softmax of the scores gives a confidence.
  Negation: "not good" becomes the single token "not_good", so it is not read as "good".
"""
import csv
import math
import os
import re
from collections import Counter, defaultdict

LABELS = ("positive", "neutral", "negative")
NEGATIONS = {"not", "no", "never", "dont", "don't", "isnt", "isn't", "wasnt", "wasn't", "didnt", "didn't", "cannot", "cant"}
STOPWORDS = {"the", "a", "an", "and", "is", "it", "this", "for", "of", "to", "i", "my", "was", "at", "in", "on", "with", "than", "here", "that", "be", "after"}


def tokenize(text):
    words = re.findall(r"[a-z']+", text.lower())
    tokens = []
    negate = False
    for word in words:
        if word in NEGATIONS:
            negate = True
            continue
        if word in STOPWORDS:
            continue
        tokens.append(f"not_{word}" if negate else word)
        negate = False
    return tokens


class NaiveBayesSentiment:
    def __init__(self):
        self.label_counts = Counter()
        self.token_counts = defaultdict(Counter)
        self.vocabulary = set()

    def train(self, rows):
        for label, text in rows:
            self.label_counts[label] += 1
            for token in tokenize(text):
                self.token_counts[label][token] += 1
                self.vocabulary.add(token)
        return self

    def scores(self, text):
        total_docs = sum(self.label_counts.values())
        vocab_size = len(self.vocabulary) or 1
        tokens = tokenize(text)
        result = {}
        for label in LABELS:
            log_prob = math.log(self.label_counts[label] / total_docs)
            label_total = sum(self.token_counts[label].values())
            for token in tokens:
                log_prob += math.log((self.token_counts[label][token] + 1) / (label_total + vocab_size))
            result[label] = log_prob
        return result, tokens

    def predict(self, text):
        log_scores, tokens = self.scores(text)
        top = max(log_scores.values())
        exp = {label: math.exp(score - top) for label, score in log_scores.items()}
        total = sum(exp.values())
        probabilities = {label: round(value / total, 3) for label, value in exp.items()}
        known = [t for t in tokens if t in self.vocabulary]
        label = max(probabilities, key=probabilities.get)
        if not known:
            label = "neutral"  # nothing we have seen before: do not guess
        return {"label": label, "confidence": probabilities[label], "probabilities": probabilities, "known_tokens": len(known)}


def load_model(path=None):
    path = path or os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "sentiment_train.csv")
    with open(path, newline="", encoding="utf-8") as handle:
        rows = [(row["label"], row["text"]) for row in csv.DictReader(handle) if row["label"] in LABELS]
    return NaiveBayesSentiment().train(rows), len(rows)


if __name__ == "__main__":
    model, size = load_model()
    print(f"Trained on {size} sentences")
    for sample in ["Great value, cheaper than my local shop", "The discount was fake and overpriced", "It is okay, nothing special", "not good at all"]:
        print(sample, "->", model.predict(sample))
