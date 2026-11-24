import base64
import json
import unittest
from collections import OrderedDict
from datetime import datetime
from io import BytesIO
from pathlib import Path
from sys import path
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import URLError

path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import travel
from serve import App, analyze_receipt


SEOUL = (37.5665, 126.978)
NOW = datetime(2026, 12, 10, 9, 30, tzinfo=travel.KST)
SAMPLE = {"temperature": 7, "condition": "rain", "rainChance": 60, "rainMm": 1}


class RequestValidationTests(unittest.TestCase):
    def test_weather_keeps_planner_and_route_response_shapes(self):
        hourly = {"hourly": {"time": ["2026-12-10T10:00"], "precipitation": [0]}}
        route_sample = {"status": "ok", "at": "2026-12-10T10:00", **SAMPLE}
        request = SimpleNamespace(path="/api/weather", local_host=lambda: True,
                                  reply=lambda status, body: (status, body))
        with patch("serve.planner_weather", return_value=hourly) as planner, \
             patch.object(travel, "weather_for", return_value=route_sample) as forecast:
            self.assertEqual(App.do_GET(request), (200, hourly))
            request.path += "?lat=37.57&lon=126.98&at=2026-12-10T10:30"
            self.assertEqual(App.do_GET(request), (200, route_sample))
            planner.assert_called_once_with()
            forecast.assert_called_once_with(37.57, 126.98, datetime(2026, 12, 10, 10, 30, tzinfo=travel.KST))

    def test_malformed_post_bodies_get_a_client_error(self):
        for endpoint in ("menu", "docent", "receipt", "transit"):
            for payload, error in ((b"{", "invalid_json"), (b"\xff", "invalid_json"),
                                   (b"[]", "invalid_request")):
                with self.subTest(endpoint=endpoint, payload=payload):
                    request = SimpleNamespace(
                        path=f"/api/{endpoint}", local_host=lambda: True, rfile=BytesIO(payload),
                        headers={"Host": "localhost", "Origin": "http://localhost",
                                 "Content-Length": str(len(payload))},
                        reply=lambda status, body: (status, body),
                    )
                    self.assertEqual(App.do_POST(request), (400, {"error": error}))

    def test_receipt_does_not_count_the_final_total_as_a_purchased_item(self):
        model_result = {"merchant": "마중 식당", "date": "2026-11-25", "total": 20000,
                        "items": [{"name": "비빔밥", "amount": 20000, "quantity": 1, "unitPrice": 20000},
                                  {"name": "결제 합계", "amount": 20000, "quantity": None, "unitPrice": None}],
                        "adjustments": [], "needsReview": False}
        with patch.dict("os.environ", {}, clear=True), patch("serve.codex_completion", return_value=model_result):
            result = analyze_receipt("synthetic-image")
        self.assertEqual(result["total"], 20000)
        self.assertEqual([row["name"] for row in result["items"]], ["비빔밥"])

    def test_photo_endpoints_use_codex_and_reject_a_mismatched_provider(self):
        models = {
            "menu": {"items": [], "needsRetake": False},
            "receipt": {"merchant": "", "date": "", "items": [], "adjustments": [], "total": None, "needsReview": True},
            "docent": {"sourceText": ""},
        }
        image = base64.b64encode(b"\xff\xd8\xff\xff\xd9").decode()
        for endpoint, result in models.items():
            for provider, expected in (("codex", 200), ("ollama", 409), ("", 503)):
                with self.subTest(endpoint=endpoint, provider=provider), \
                     patch.dict("os.environ", {}, clear=True), patch("serve.shutil.which", return_value="codex" if provider else None), \
                     patch("serve.codex_completion", return_value=result) as codex, patch("serve.completion") as local:
                    payload = json.dumps({"image": image, "lang": "en", "provider": provider}).encode()
                    request = SimpleNamespace(path=f"/api/{endpoint}", local_host=lambda: True, rfile=BytesIO(payload),
                                              headers={"Host": "localhost", "Origin": "http://localhost",
                                                       "Content-Length": str(len(payload))},
                                              reply=lambda status, body: (status, body))
                    self.assertEqual(App.do_POST(request)[0], expected)
                    self.assertEqual(codex.call_count, int(expected == 200))
                    local.assert_not_called()


def google_route():
    return {
        "duration": "2520s",
        "travelAdvisory": {"transitFare": {"currencyCode": "KRW", "units": "1550"}},
        "legs": [{
            "startLocation": {"latLng": {"latitude": 37.55, "longitude": 126.97}},
            "endLocation": {"latLng": {"latitude": 37.52, "longitude": 126.98}},
            "steps": [
                {"travelMode": "WALK", "staticDuration": "420s"},
                {"travelMode": "TRANSIT", "staticDuration": "1740s", "transitDetails": {
                    "transitLine": {"nameShort": "Line 4", "vehicle": {"type": "SUBWAY"}},
                    "headsign": "Oido",
                    "stopDetails": {
                        "departureTime": "2026-12-11T05:00:00Z", "arrivalTime": "2026-12-11T05:29:00Z",
                        "departureStop": {"name": "Seoul Station"}, "arrivalStop": {"name": "Ichon"},
                    },
                }},
                {"travelMode": "WALK", "staticDuration": "360s"},
            ],
        }],
    }


class WeatherTests(unittest.TestCase):
    def setUp(self):
        cache = patch.object(travel, "weather_cache", OrderedDict())
        cache.start()
        self.addCleanup(cache.stop)

    def test_grid_and_issue_rollover(self):
        self.assertEqual(travel.kma_grid(*SEOUL), (60, 127))
        early = NOW.replace(hour=2, minute=10)
        self.assertEqual(travel.kma_base(early).isoformat(), "2026-12-09T23:00:00+09:00")
        self.assertEqual(travel.kma_base(early.replace(minute=15)).hour, 2)

    def test_kma_parses_rain_and_request_key_once(self):
        def item(category, value):
            return {"category": category, "fcstValue": value, "fcstDate": "20261210", "fcstTime": "0900"}
        answer = {"response": {"header": {"resultCode": "00"}, "body": {"items": {"item": [
            item("TMP", "7"), item("POP", "60"), item("PTY", "1"), item("PCP", "1.0mm"),
        ]}}}}
        with patch.object(travel, "request_json", return_value=answer) as request:
            slots, issued = travel.kma_forecast(*SEOUL, NOW, "demo%2Bkey")
        self.assertEqual(slots["2026-12-10T09:00"], SAMPLE)
        self.assertEqual(issued, "2026-12-10T08:00+09:00")
        self.assertEqual(request.call_args.kwargs["params"]["serviceKey"], "demo+key")

    def test_kma_outage_uses_labeled_ecmwf_sample(self):
        with patch.dict("os.environ", {"MAJUNG_KMA_SERVICE_KEY": "demo"}), \
             patch.object(travel, "kma_forecast", side_effect=URLError("unavailable")), \
             patch.object(travel, "ecmwf_forecast", return_value=({"2026-12-10T09:00": SAMPLE}, None)):
            result = travel.weather_for(*SEOUL, None, NOW)
        self.assertEqual(result["source"], "ecmwf")
        self.assertEqual(result["status"], "ok")
        self.assertFalse(result["stale"])

    def test_kma_success_does_not_call_the_fallback(self):
        with patch.dict("os.environ", {"MAJUNG_KMA_SERVICE_KEY": "demo"}), \
             patch.object(travel, "kma_forecast", return_value=({"2026-12-10T09:00": SAMPLE}, "2026-12-10T08:00+09:00")), \
             patch.object(travel, "ecmwf_forecast") as fallback:
            result = travel.weather_for(*SEOUL, None, NOW)
        fallback.assert_not_called()
        self.assertEqual(result["source"], "kma")
        self.assertEqual(result["issuedAt"], "2026-12-10T08:00+09:00")

    def test_far_date_never_requests_provider(self):
        far = NOW.replace(day=22)
        with patch.object(travel, "request_json") as request:
            result = travel.weather_for(*SEOUL, far, NOW)
        request.assert_not_called()
        self.assertEqual(result["status"], "outside_window")

    def test_missing_weather_fields_stay_missing(self):
        data = {"hourly": {"time": ["2026-12-10T09:00", "2026-12-10T10:00"],
                           "temperature_2m": [0, None], "precipitation": [0, None]}}
        with patch.object(travel, "request_json", return_value=data):
            slots, _ = travel.ecmwf_forecast(*SEOUL)
        self.assertEqual(len(slots), 1)
        self.assertEqual(slots["2026-12-10T09:00"]["rainMm"], 0)
        self.assertIsNone(slots["2026-12-10T09:00"]["rainChance"])

    def test_provider_error_marks_cached_value_stale(self):
        with patch.dict("os.environ", {"MAJUNG_KMA_SERVICE_KEY": ""}), \
             patch.object(travel, "monotonic", return_value=0), \
             patch.object(travel, "ecmwf_forecast", return_value=({"2026-12-10T09:00": SAMPLE}, None)):
            self.assertEqual(travel.weather_for(*SEOUL, None, NOW)["status"], "ok")
        with patch.dict("os.environ", {"MAJUNG_KMA_SERVICE_KEY": ""}), \
             patch.object(travel, "monotonic", return_value=605), \
             patch.object(travel, "ecmwf_forecast", side_effect=URLError("offline")):
            self.assertTrue(travel.weather_for(*SEOUL, None, NOW)["stale"])


class TransitTests(unittest.TestCase):
    query = {"from": "Seoul Station", "to": "National Museum of Korea", "arrival": "2026-12-11T15:00", "buffer": 15}

    def test_route_schedule_includes_walking(self):
        result = travel.normalize_route(google_route(), None)
        self.assertEqual(result["departure"], "2026-12-11T13:53+09:00")
        self.assertEqual(result["arrival"], "2026-12-11T14:35+09:00")
        self.assertEqual(result["walkMinutes"], 13)
        self.assertEqual(result["transfers"], 0)
        self.assertEqual(result["fareKrw"], 1550)

    def test_transit_applies_buffer_and_removes_duplicate_routes(self):
        with patch.dict("os.environ", {"MAJUNG_GOOGLE_ROUTES_KEY": "demo"}), \
             patch.object(travel, "request_json", return_value={"routes": [google_route(), google_route()]}) as request:
            result = travel.transit_for(self.query, "en", NOW)
        self.assertEqual(len(result["routes"]), 1)
        request.assert_called_once()
        payload = request.call_args.kwargs["payload"]
        self.assertEqual(payload["arrivalTime"], "2026-12-11T05:45:00Z")
        self.assertTrue(payload["computeAlternativeRoutes"])
        self.assertNotIn("transitPreferences", payload)

    def test_google_key_or_route_can_be_missing(self):
        with patch.dict("os.environ", {"MAJUNG_GOOGLE_ROUTES_KEY": ""}), \
             patch.object(travel, "request_json") as request:
            self.assertEqual(travel.transit_for(self.query, "ko", NOW)["status"], "unconfigured")
            request.assert_not_called()
        with patch.dict("os.environ", {"MAJUNG_GOOGLE_ROUTES_KEY": "demo"}), \
             patch.object(travel, "request_json", return_value={}):
            self.assertEqual(travel.transit_for(self.query, "ko", NOW)["status"], "no_route")

    def test_provider_failure_is_available_to_the_map_fallback(self):
        with patch.dict("os.environ", {"MAJUNG_GOOGLE_ROUTES_KEY": "demo"}), \
             patch.object(travel, "request_json", side_effect=URLError("unavailable")):
            result = travel.transit_for(self.query, "en", NOW)
        self.assertEqual(result["status"], "unavailable")

    def test_alternatives_keep_bus_and_rail_segments_in_order(self):
        mixed = google_route()
        steps = mixed["legs"][0]["steps"]
        steps[1]["transitDetails"]["stopDetails"]["arrivalTime"] = "2026-12-11T05:15:00Z"
        for index, vehicle in enumerate(("INTERCITY_BUS", "BUS")):
            steps.insert(index + 2, {"travelMode": "TRANSIT", "transitDetails": {
                "transitLine": {"nameShort": str(index + 1), "vehicle": {"type": vehicle}},
                "stopDetails": {"arrivalTime": "2026-12-11T05:29:00Z"},
            }})
        mixed["duration"] = "2400s"
        too_late = google_route()
        too_late["legs"][0]["steps"][1]["transitDetails"]["stopDetails"]["arrivalTime"] = "2026-12-11T05:44:00Z"
        with patch.dict("os.environ", {"MAJUNG_GOOGLE_ROUTES_KEY": "demo"}), \
             patch.object(travel, "request_json", return_value={"routes": [google_route(), mixed, too_late]}):
            result = travel.transit_for(self.query, "en", NOW)
        self.assertEqual([row["minutes"] for row in result["routes"]], [40, 42])
        self.assertEqual([ride["vehicle"] for ride in result["routes"][0]["rides"]], ["SUBWAY", "INTERCITY_BUS", "BUS"])
        self.assertEqual(result["routes"][0]["transfers"], 2)

    def test_fare_and_walk_duration_are_optional(self):
        source = google_route()
        del source["travelAdvisory"]
        del source["legs"][0]["steps"][0]["staticDuration"]
        target = travel.korea_datetime("2026-12-11T14:45")
        result = travel.normalize_route(source, target)
        self.assertIsNone(result["fareKrw"])
        self.assertIsNone(result["walkMinutes"])
        self.assertFalse(result["timed"])
        self.assertEqual(result["departure"], "2026-12-11T14:03+09:00")

    def test_reject_invalid_coordinates_and_arrival(self):
        for fields in ({"from": "91,126"}, {"arrival": "2026-02-30T15:30"}, {"arrival": None}, {"buffer": True}):
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                travel.transit_for({**self.query, **fields}, "en", NOW)


if __name__ == "__main__":
    unittest.main()
