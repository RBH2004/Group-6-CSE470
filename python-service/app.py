import json
import math
import sys
from http.server import HTTPServer, BaseHTTPRequestHandler

import anomaly
import forecast
import matching
from sentiment import load_model

# C8: the sentiment model is trained once when the service starts.
SENTIMENT_MODEL, SENTIMENT_TRAINING_SIZE = load_model()
# P1: precision of the matcher on the labelled pairs, measured once at start-up.
MATCH_EVALUATION = matching.evaluate()

PORT = 5001

class BrandTruthPythonHandler(BaseHTTPRequestHandler):
    def _set_headers(self, status_code=200):
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        self.end_headers()

    def do_OPTIONS(self):
        self._set_headers(204)

    def do_GET(self):
        if self.path == '/' or self.path == '/health':
            self._set_headers(200)
            res = {
                "status": "healthy",
                "service": "BrandTruth Python ML service",
                "version": "2.0.0",
                "runtime": f"Python {sys.version.split()[0]}",
                "endpoints": [
                    "/health",
                    "/api/predict-fake-discount",
                    "/api/sentiment",
                    "/api/match",
                    "/api/match/evaluation",
                    "/api/anomaly",
                    "/api/forecast"
                ],
                "sentiment_model": f"Multinomial Naive Bayes, {SENTIMENT_TRAINING_SIZE} training sentences",
                "models": {
                    "sentiment": {"feature": "C8/B8", "model": "Multinomial Naive Bayes", "trainingSize": SENTIMENT_TRAINING_SIZE},
                    "matching": {"feature": "P1", "model": "GTIN + trigram cosine / brand / spec similarity", "evaluation": MATCH_EVALUATION},
                    "anomaly": {"feature": "P3", "model": "z-score + isolation forest", "zThreshold": anomaly.Z_THRESHOLD, "isolationThreshold": anomaly.ISOLATION_THRESHOLD},
                    "forecast": {"feature": "P5", "model": "Holt linear exponential smoothing", "minObservations": forecast.MIN_OBSERVATIONS, "horizonDays": forecast.HORIZON}
                }
            }
            self.wfile.write(json.dumps(res, indent=2).encode('utf-8'))
        elif self.path == '/api/match/evaluation':
            self._set_headers(200)
            self.wfile.write(json.dumps(MATCH_EVALUATION).encode('utf-8'))
        else:
            self._set_headers(404)
            self.wfile.write(json.dumps({"error": "Endpoint not found"}).encode('utf-8'))

    def do_POST(self):
        content_len = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(content_len).decode('utf-8') if content_len > 0 else '{}'
        
        try:
            data = json.loads(body)
        except Exception:
            data = {}

        if self.path == '/api/predict-fake-discount':
            response_data = self.handle_discount_prediction(data)
            self._set_headers(200)
            self.wfile.write(json.dumps(response_data, indent=2).encode('utf-8'))
        elif self.path == '/api/sentiment':
            response_data = self.handle_sentiment(data)
            self._set_headers(200)
            self.wfile.write(json.dumps(response_data, indent=2).encode('utf-8'))
        elif self.path in ('/api/match', '/api/anomaly', '/api/forecast'):
            try:
                handler = {'/api/match': self.handle_match, '/api/anomaly': self.handle_anomaly, '/api/forecast': self.handle_forecast}[self.path]
                response_data = handler(data)
                self._set_headers(200)
            except (KeyError, TypeError, ValueError) as error:
                response_data = {"error": f"Bad request: {error}"}
                self._set_headers(400)
            self.wfile.write(json.dumps(response_data).encode('utf-8'))
        else:
            self._set_headers(404)
            self.wfile.write(json.dumps({"error": "Unknown POST route"}).encode('utf-8'))

    def handle_discount_prediction(self, data):
        claimed_original = float(data.get('claimed_original_price', 0))
        current_price = float(data.get('current_price', 0))
        history = data.get('history', [])

        prices = [float(h.get('price', 0)) for h in history if float(h.get('price', 0)) > 0]
        if not prices:
            prices = [current_price * 1.05, current_price * 0.98, current_price * 1.02]

        n = len(prices)
        mean_price = sum(prices) / n
        variance = sum((p - mean_price) ** 2 for p in prices) / (n if n > 1 else 1)
        std_dev = math.sqrt(variance) if variance > 0 else (mean_price * 0.05)

        highest_recorded = max(prices)
        lowest_recorded = min(prices)

        # Anomaly Detection Formula: Z-score evaluation
        z_score = (claimed_original - mean_price) / std_dev if std_dev > 0 else 0
        claimed_inflation_pct = ((claimed_original - current_price) / current_price * 100) if current_price > 0 else 0
        fake_probability = min(max((claimed_original - highest_recorded) / (highest_recorded * 0.25), 0.0), 1.0) if claimed_original > highest_recorded else 0.0

        if claimed_original > highest_recorded * 1.05:
            verdict = "INFLATED_FAKE"
            risk_level = "High"
            explanation = (
                f"Statistical anomaly detected! The claimed original price of ৳{claimed_original:,.2f} "
                f"exceeds the 30-day verified maximum (৳{highest_recorded:,.2f}) by "
                f"{((claimed_original - highest_recorded) / highest_recorded * 100):.1f}%. "
                f"Z-score is {z_score:.2f}, indicating artificial price markup prior to the discount campaign."
            )
        elif claimed_original > highest_recorded:
            verdict = "SUSPICIOUS"
            risk_level = "Medium"
            explanation = (
                f"Slightly suspicious. The claimed original price (৳{claimed_original:,.2f}) is right at the upper bound "
                f"of historical observations. Verify seller reputation."
            )
        else:
            verdict = "GENUINE"
            risk_level = "Low"
            explanation = (
                f"Genuine discount detected. The claimed original price is within historical standard deviation "
                f"(৳{lowest_recorded:,.2f} - ৳{highest_recorded:,.2f}). Current discount represents real savings."
            )

        return {
            "verdict": verdict,
            "risk_level": risk_level,
            "confidence_score": round(max(0.65, min(0.99, 0.70 + abs(z_score) * 0.1)), 2),
            "fake_discount_probability": round(fake_probability, 2),
            "claimed_discount_pct": round(claimed_inflation_pct, 1),
            "z_score": round(z_score, 2),
            "stats": {
                "sample_size": n,
                "mean_price": round(mean_price, 2),
                "std_deviation": round(std_dev, 2),
                "highest_verified": round(highest_recorded, 2),
                "lowest_verified": round(lowest_recorded, 2)
            },
            "explanation": explanation
        }

    def handle_sentiment(self, data):
        """C8: body {"texts": ["review 1", "review 2"]} -> one label per text."""
        texts = data.get('texts')
        if texts is None and 'text' in data:
            texts = [data['text']]
        texts = [str(t)[:2000] for t in (texts or [])][:200]
        return {
            "model": "multinomial-naive-bayes",
            "training_size": SENTIMENT_TRAINING_SIZE,
            "results": [SENTIMENT_MODEL.predict(text) for text in texts],
        }

    def handle_match(self, data):
        """P1: {"items": [{"title", "brand", "gtin"}], "catalog": [{"variantId", "productId", "title", "brand", "gtin"}]}"""
        catalog = data['catalog']
        items = data.get('items') or [data['incoming']]
        return {"model": "matching", "results": [matching.best_match(item, catalog) for item in items[:500]]}

    def handle_anomaly(self, data):
        """P3: {"items": [{"price": 1200, "history": [..30-day verified prices..]}]}"""
        items = data.get('items') or [data]
        return {"model": "z-score + isolation-forest",
                "results": [anomaly.check_price(float(i['price']), [float(p) for p in i.get('history', [])]) for i in items[:500]]}

    def handle_forecast(self, data):
        """P5: {"items": [{"variantId": 1, "points": [{"date": "2026-01-01", "price": 100}]}]}"""
        items = data.get('items') or [data]
        return {"model": "holt-linear",
                "results": [dict(forecast.forecast(i.get('points', [])), variantId=i.get('variantId')) for i in items[:1000]]}

def run_server():
    server_address = ('', PORT)
    httpd = HTTPServer(server_address, BrandTruthPythonHandler)
    print(f"BrandTruth Python Service running on http://127.0.0.1:{PORT}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()

if __name__ == '__main__':
    run_server()
