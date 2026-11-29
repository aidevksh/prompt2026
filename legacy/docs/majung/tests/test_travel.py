import base64
import json
import re
import unittest
from collections import OrderedDict
from datetime import datetime
from io import BytesIO
from pathlib import Path
from sys import path
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import HTTPError, URLError

path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import travel
from serve import ROOT, App, analyze_menu, analyze_receipt


SEOUL = (37.5665, 126.978)
NOW = datetime(2026, 12, 10, 9, 30, tzinfo=travel.KST)
SAMPLE = {"temperature": 7, "condition": "rain", "rainChance": 60, "rainMm": 1}


class RequestValidationTests(unittest.TestCase):
    def photo_request(self, endpoint, **data):
        payload = json.dumps(data).encode()
        return SimpleNamespace(path=f"/api/{endpoint}", local_host=lambda: True, rfile=BytesIO(payload),
                               request_origin=lambda: "http://localhost",
                               headers={"Host": "localhost", "Origin": "http://localhost",
                                        "Content-Length": str(len(payload))},
                               reply=lambda status, body: (status, body))

    def test_every_page_script_and_style_is_served(self):
        # A file the page loads but the server refuses breaks that feature on the server and on Render.
        page = (ROOT / "index.html").read_text(encoding="utf-8")
        local = re.findall(r'(?:src|href)="((?:scripts|styles)/[^"?]+)', page)
        self.assertTrue(local)
        self.assertEqual([name for name in local if not App.static_path(None, "/" + name)], [])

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

    def test_weather_accepts_location_in_post_body(self):
        sample = {"status": "ok", "at": "2026-12-10T09:00", **SAMPLE}
        with patch.object(travel, "weather_for", return_value=sample) as forecast:
            request = self.photo_request("weather", lat=37.57, lon=126.98)
            self.assertEqual(App.do_POST(request), (200, sample))
            request = self.photo_request("weather", lat=37.57, lon=126.98, at="2026-12-10T09:30")
            self.assertEqual(App.do_POST(request), (200, sample))
            for data in ({"lat": 37.57}, {"lat": True, "lon": 126.98}, {"lat": 37.57, "lon": 190},
                         {"lat": 37.57, "lon": 126.98, "at": "2026-12-10T00:30Z"}):
                request = self.photo_request("weather", **data)
                self.assertEqual(App.do_POST(request), (400, {"error": "invalid_weather_request"}))
        self.assertEqual([call.args for call in forecast.call_args_list],
                         [(37.57, 126.98, None), (37.57, 126.98, NOW)])

    def test_malformed_post_bodies_get_a_client_error(self):
        for endpoint in ("menu", "docent", "receipt", "transit", "weather"):
            for payload, error in ((b"{", "invalid_json"), (b"\xff", "invalid_json"),
                                   (b"[]", "invalid_request")):
                with self.subTest(endpoint=endpoint, payload=payload):
                    request = SimpleNamespace(
                        path=f"/api/{endpoint}", local_host=lambda: True, rfile=BytesIO(payload),
                        request_origin=lambda: "http://localhost",
                        headers={"Host": "localhost", "Origin": "http://localhost",
                                 "Content-Length": str(len(payload))},
                        reply=lambda status, body: (status, body),
                    )
                    self.assertEqual(App.do_POST(request), (400, {"error": error}))

    def test_menu_never_offers_a_number_as_a_confirmed_price_if_its_basis_is_unclear(self):
        dish = {"original": "불고기", "translated": "Bulgogi", "korean": "", "price": 12000}
        models = [dish | {"priceBasis": "unclear"}, dish | {"priceBasis": "person"}, dish]
        with patch("serve.image_completion", return_value={"items": models, "needsRetake": False}):
            result = analyze_menu("synthetic-image", "en", ("codex", "", "vision-model"))
        self.assertEqual([(row["price"], row["priceBasis"]) for row in result["items"]],
                         [(None, "unclear"), (12000, "person"), (12000, "unspecified")])

    def test_receipt_does_not_count_the_final_total_as_a_purchased_item(self):
        model_result = {"merchant": "마중 식당", "date": "2026-11-25", "total": 20000,
                        "items": [{"name": "비빔밥", "amount": 20000, "quantity": 1, "unitPrice": 20000},
                                  {"name": "결제 합계", "amount": 20000, "quantity": None, "unitPrice": None}],
                        "adjustments": [], "needsReview": False}
        with patch("serve.windows_ocr_hint", return_value=""), patch("serve.completion", return_value=model_result):
            result = analyze_receipt("synthetic-image", ("ollama", "", "vision-model"))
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
                     patch.dict("os.environ", {"MAJUNG_IMAGE_PROVIDER": "codex"}, clear=True), \
                     patch("serve.shutil.which", return_value="codex" if provider else None), \
                     patch("serve.codex_completion", return_value=result) as codex, patch("serve.completion") as local:
                    request = self.photo_request(endpoint, image=image, lang="en", provider=provider)
                    self.assertEqual(App.do_POST(request)[0], expected)
                    self.assertEqual(codex.call_count, int(expected == 200))
                    local.assert_not_called()

    def test_image_status_preserves_scoped_providers_and_shared_opt_in(self):
        request = SimpleNamespace(path="/api/status", local_host=lambda: True,
                                  reply=lambda status, body: (status, body))
        env = {"MAJUNG_MENU_OPENAI_KEY": "menu-key", "MAJUNG_DOCENT_ANTHROPIC_KEY": "docent-key"}
        with patch.dict("os.environ", env, clear=True), patch("serve.model_name", return_value="model"), \
             patch("serve.shutil.which", return_value="codex"):
            status, data = App.do_GET(request)
            self.assertEqual(status, 200)
            self.assertTrue(data["ready"])
            self.assertIn("ocr", data)
            self.assertEqual(data["imageProvider"], "")
            self.assertEqual((data["menuProvider"], data["docentProvider"], data["receiptProvider"]),
                             ("openai", "claude", "ollama"))
            self.assertTrue(data["receiptAvailable"])
            with patch.dict("os.environ", {"MAJUNG_OPENAI_API_KEY": "shared-key"}):
                _, shared = App.do_GET(request)
                self.assertEqual([shared[key] for key in ("imageProvider", "menuProvider", "docentProvider", "receiptProvider")],
                                 ["openai"] * 4)

    def test_default_menu_uses_legacy_vision_model_even_with_codex_installed(self):
        image = base64.b64encode(b"\xff\xd8\xff\xff\xd9").decode()
        request = self.photo_request("menu", image=image, lang="en")
        with patch.dict("os.environ", {"MAJUNG_VISION_MODEL": "custom-local-vision"}, clear=True), \
             patch("serve.shutil.which", return_value="codex"), patch("serve.codex_completion") as codex, \
             patch("serve.completion", return_value={"items": [], "needsRetake": False}) as local:
            self.assertEqual(App.do_POST(request), (200, {"items": [], "needsRetake": False}))
        self.assertEqual(local.call_args.args[0], "custom-local-vision")
        self.assertEqual(local.call_args.args[2]["maxItems"], 16)
        codex.assert_not_called()

    def test_legacy_menu_claude_configuration_takes_priority_over_scoped_openai(self):
        image = base64.b64encode(b"\xff\xd8\xff\xff\xd9").decode()
        env = {"MAJUNG_MENU_ANTHROPIC_KEY": "claude-key", "MAJUNG_MENU_OPENAI_KEY": "openai-key",
               "MAJUNG_MENU_ANTHROPIC_MODEL": "custom-claude", "MAJUNG_MENU_CODEX_PREVIEW": "1"}
        results = {"items": [], "needsRetake": False}
        with patch.dict("os.environ", env, clear=True), patch("serve.claude_vision", return_value=results) as claude:
            changed = self.photo_request("menu", image=image, lang="en", provider="openai")
            self.assertEqual(App.do_POST(changed), (409, {"error": "menu_provider_changed"}))
            request = self.photo_request("menu", image=image, lang="en", provider="claude")
            self.assertEqual(App.do_POST(request), (200, results))
        self.assertEqual(claude.call_args.args[:4], (image, {"language": "en", "languageName": "English", "maxItems": 40},
                                                    "claude-key", "custom-claude"))
        claude.assert_called_once()

    def test_local_docent_checks_ocr_and_translates_from_its_excerpt(self):
        image = base64.b64encode(b"\xff\xd8\xff\xff\xd9").decode()
        request = self.photo_request("docent", image=image, lang="en")
        excerpt = "백자 달항아리"
        reply = {"title": "Moon Jar", "explanation": "This is a white porcelain moon jar."}
        results = [{"sourceText": excerpt, "needsRetake": True}, reply, {"language": "en", "faithful": True}]
        with patch.dict("os.environ", {}, clear=True), patch("serve.windows_ocr_hint", return_value=excerpt) as ocr, \
             patch("serve.completion", side_effect=results) as local:
            self.assertEqual(App.do_POST(request), (200, {**reply, "sourceText": excerpt, "sourceLanguage": "ko",
                                                          "language": "en", "needsRetake": True, "status": "partial"}))
            ocr.assert_called_once_with(image, "docent")
            reading, translation, validation = local.call_args_list
            self.assertEqual(reading.args[2]["ocrHint"], excerpt)
            self.assertEqual(reading.args[3], image)
            self.assertEqual(translation.args[2], {"sourceText": excerpt})
            self.assertIsNone(translation.args[3])
            self.assertEqual(validation.args[2]["sourceLabel"], excerpt)

    def test_legacy_vision_uses_windows_ocr_without_a_local_model(self):
        image = base64.b64encode(b"\x89PNG\r\n\x1a\n").decode()
        request = self.photo_request("vision", image=image, lang="en", mode="receipt")
        summary = {"original": "합계 12,000", "translation": "", "amount": 12000}
        with patch.dict("os.environ", {}, clear=True), patch("serve.os.name", "nt"), \
             patch("serve.model_name", side_effect=URLError("offline")), \
             patch("serve.windows_ocr", return_value=summary) as ocr:
            self.assertEqual(App.do_POST(request), (200, summary))
            ocr.assert_called_once_with(image, "receipt")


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
                    "headsign": "Oido", "stopCount": 4,
                    "stopDetails": {
                        "departureTime": "2026-12-11T05:00:00Z", "arrivalTime": "2026-12-11T05:29:00Z",
                        "departureStop": {"name": "Seoul Station", "location": {
                            "latLng": {"latitude": 37.553, "longitude": 126.972},
                        }},
                        "arrivalStop": {"name": "Ichon", "location": {
                            "latLng": {"latitude": 37.523, "longitude": 126.974},
                        }},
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

    def test_following_weather_hours_keep_provider_conditions_across_midnight(self):
        now = NOW.replace(hour=23)
        samples = {"2026-12-10T23:00": SAMPLE, "2026-12-11T00:00": {**SAMPLE, "rainChance": 70},
                   "2026-12-11T02:00": {**SAMPLE, "temperature": 4}, "2026-12-11T03:00": SAMPLE}
        with patch.dict("os.environ", {"MAJUNG_KMA_SERVICE_KEY": ""}), \
             patch.object(travel, "ecmwf_forecast", return_value=(samples, None)):
            result = travel.weather_for(*SEOUL, None, now)
        self.assertEqual(result["hours"], [
            {"at": "2026-12-11T00:00", **SAMPLE, "rainChance": 70},
            {"at": "2026-12-11T02:00", **SAMPLE, "temperature": 4},
        ])

    def test_missing_weather_fields_stay_missing(self):
        data = {"hourly": {"time": ["2026-12-10T09:00", "2026-12-10T10:00"],
                           "temperature_2m": [0, None], "precipitation": [0, None]}}
        with patch.object(travel, "request_json", return_value=data):
            slots, _ = travel.ecmwf_forecast(*SEOUL)
        self.assertEqual(len(slots), 1)
        self.assertEqual(slots["2026-12-10T09:00"]["rainMm"], 0)
        self.assertIsNone(slots["2026-12-10T09:00"]["rainChance"])

    def test_ecmwf_returns_probability_and_uses_the_configured_host(self):
        hour = "2026-12-10T09:00"
        data = {"hourly": {"time": [hour], "temperature_2m": [7], "precipitation": [0],
                           "precipitation_probability": [60], "weather_code": [61]}}
        for key, host in (("", travel.OPEN_METEO_URL), ("paid-key", travel.OPEN_METEO_CUSTOMER_URL)):
            with self.subTest(host=host), patch.dict("os.environ", {"MAJUNG_OPEN_METEO_API_KEY": key}), \
                 patch.object(travel, "request_json", return_value=data) as request:
                slots, _ = travel.ecmwf_forecast(*SEOUL)
            self.assertEqual(slots[hour], {**SAMPLE, "rainMm": 0})
            self.assertEqual(request.call_args.args, (host,))
            params = request.call_args.kwargs["params"]
            self.assertEqual(params.get("apikey"), key or None)
            self.assertIn("precipitation_probability", params["hourly"].split(","))

    def test_city_weather_uses_the_direct_kma_feed_when_configured(self):
        hour = "2026-12-10T09:00"
        issued = "2026-12-10T08:00+09:00"
        city = {"hourly": {"time": [hour], "temperature_2m_best_match": [8]}}
        with patch.dict("os.environ", {"MAJUNG_KMA_SERVICE_KEY": "demo"}), \
             patch.object(travel, "open_meteo_forecast", return_value=city) as meteo, \
             patch.object(travel, "kma_forecast", return_value=({hour: SAMPLE}, issued)) as kma:
            result = travel.city_forecast(NOW)
        self.assertEqual(result["hourly"]["temperature_2m_kma_seamless"], [7])
        self.assertEqual(result["hourly"]["precipitation_kma_seamless"], [1])
        self.assertEqual(result["hourly"]["temperature_2m_best_match"], [8])
        self.assertEqual(result["kma"], {"source": "kma", "issuedAt": issued, "stale": False})
        self.assertNotIn("kma_seamless", meteo.call_args.args[0]["models"])
        kma.assert_called_once_with(*travel.SEOUL, NOW, "demo")

    def test_city_weather_can_show_direct_kma_during_an_open_meteo_outage(self):
        hour = "2026-12-10T09:00"
        with patch.dict("os.environ", {"MAJUNG_KMA_SERVICE_KEY": "demo"}), \
             patch.object(travel, "open_meteo_forecast", side_effect=URLError("offline")), \
             patch.object(travel, "kma_forecast", return_value=({hour: SAMPLE}, None)):
            result = travel.city_forecast(NOW)
        index = result["hourly"]["time"].index(hour)
        self.assertEqual(result["hourly"]["temperature_2m_kma_seamless"][index], 7)
        self.assertNotIn("temperature_2m_best_match", result["hourly"])

    def test_city_weather_leaves_unavailable_kma_fields_empty(self):
        city = {"hourly": {"time": ["2026-12-10T09:00"], "temperature_2m_best_match": [8]}}
        with patch.dict("os.environ", {"MAJUNG_KMA_SERVICE_KEY": ""}), \
             patch.object(travel, "open_meteo_forecast", return_value=city), \
             patch.object(travel, "kma_forecast") as kma:
            result = travel.city_forecast(NOW)
        self.assertEqual(result["hourly"]["temperature_2m_kma_seamless"], [None])
        self.assertNotIn("kma", result)
        kma.assert_not_called()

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
        self.assertEqual(result["steps"], [{"mode": "walk", "minutes": 7}, {"mode": "ride", "rideIndex": 0},
                                           {"mode": "walk", "minutes": 6}])
        self.assertEqual(result["rides"][0], {
            "line": "Line 4", "vehicle": "SUBWAY", "headsign": "Oido",
            "from": "Seoul Station", "to": "Ichon", "stopCount": 4,
            "fromLocation": [37.553, 126.972], "toLocation": [37.523, 126.974],
            "boardAt": "2026-12-11T14:00+09:00", "alightAt": "2026-12-11T14:29+09:00",
        })

    def test_walking_steps_appear_in_order_and_only_use_provider_instructions(self):
        walks = [
            {"travelMode": "WALK", "staticDuration": "35s", "navigationInstruction": {"instructions": " Turn right "}},
            {"travelMode": "WALK", "staticDuration": "10s", "navigationInstruction": {"instructions": "  "}},
            {"travelMode": "WALK", "staticDuration": "32s", "navigationInstruction": {"instructions": "Enter the station"}},
        ]
        steps = [*walks, {"travelMode": "TRANSIT"},
                 {"travelMode": "WALK", "staticDuration": "60s", "navigationInstruction": {"instructions": "Walk to Exit 2"}},
                 {"travelMode": "TRANSIT"}, {"travelMode": "WALK", "navigationInstruction": "invalid"}]
        self.assertEqual(travel.traveler_steps(steps, 2), [
            {"mode": "walk", "minutes": 2, "instructions": ["Turn right", "Enter the station"]},
            {"mode": "ride", "rideIndex": 0},
            {"mode": "walk", "minutes": 1, "instruction": "Walk to Exit 2"},
            {"mode": "ride", "rideIndex": 1}, {"mode": "walk", "minutes": None},
        ])

    def test_route_keeps_complete_walking_geometry_in_order(self):
        source = google_route()
        overview = "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
        walk_paths = ["_p~iF~ps|U_ulLnnqC", "_flwFn`faV_ibE_ibE"]
        source["polyline"] = {"encodedPolyline": overview}
        provider_steps = source["legs"][0]["steps"]
        provider_steps.insert(1, {"travelMode": "WALK", "staticDuration": "60s"})
        for step, path in zip(provider_steps, walk_paths):
            step["polyline"] = {"encodedPolyline": path}
        provider_steps[0]["navigationInstruction"] = {"instructions": "Continue to the station"}

        result = travel.normalize_route(source, None)
        self.assertEqual(result["polyline"], overview)
        self.assertEqual(result["steps"][0], {"mode": "walk", "minutes": 8,
                                              "polylines": walk_paths,
                                              "instructions": ["Continue to the station"]})
        self.assertNotIn("polylines", result["steps"][-1])

        provider_steps[1]["polyline"] = {"encodedPolyline": "invalid geometry"}
        source["polyline"] = {"encodedPolyline": []}
        result = travel.normalize_route(source, None)
        self.assertNotIn("polyline", result)
        self.assertNotIn("polylines", result["steps"][0])
        self.assertEqual(result["steps"][0]["instructions"], ["Continue to the station"])

    def test_unavailable_stop_metadata_does_not_hide_the_ride(self):
        for count in (None, True, 0, -1, "4", 1.5):
            with self.subTest(count=count):
                source = google_route()
                details = source["legs"][0]["steps"][1]["transitDetails"]
                if count is None:
                    details.pop("stopCount")
                else:
                    details["stopCount"] = count
                stops = details["stopDetails"]
                stops["departureStop"]["location"] = {"latLng": None}
                stops["arrivalStop"].pop("location")
                stops["departureTime"] = "invalid"
                stops.pop("arrivalTime")
                ride = travel.normalize_route(source, None)["rides"][0]
                self.assertEqual((ride["from"], ride["to"]), ("Seoul Station", "Ichon"))
                for field in ("stopCount", "fromLocation", "toLocation", "boardAt", "alightAt"):
                    self.assertIsNone(ride[field])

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
        fields = request.call_args.kwargs["headers"]["X-Goog-FieldMask"].split(",")
        self.assertIn("routes.legs.steps.transitDetails.stopCount", fields)
        self.assertIn("routes.polyline.encodedPolyline", fields)
        self.assertIn("routes.legs.steps.polyline.encodedPolyline", fields)

    def test_weather_alternative_searches_a_later_departure_in_korea_time(self):
        query = {**self.query, "arrival": "", "departure": "2026-12-11T13:50"}
        with patch.dict("os.environ", {"MAJUNG_GOOGLE_ROUTES_KEY": "demo"}), \
             patch.object(travel, "request_json", return_value={"routes": [google_route()]}) as request:
            self.assertEqual(travel.transit_for(query, "en", NOW)["status"], "ok")
            payload = request.call_args.kwargs["payload"]
            self.assertEqual(payload["departureTime"], "2026-12-11T04:50:00Z")
            self.assertNotIn("arrivalTime", payload)
            self.assertEqual(travel.transit_for({**query, "departure": "2026-12-11T14:01"}, "en", NOW)["status"], "no_route")
            with self.assertRaises(ValueError):
                travel.transit_for({**self.query, "departure": query["departure"]}, "en", NOW)

    def test_transit_response_enriches_each_ride_from_the_official_sequences(self):
        source = google_route()
        subway = source["legs"][0]["steps"][1]["transitDetails"]
        subway["stopDetails"]["departureStop"]["name"] = "서울역"
        subway["stopDetails"]["arrivalStop"]["name"] = "이촌역"
        bus = {
            "transitLine": {"nameShort": "100", "vehicle": {"type": "BUS"}}, "stopCount": 3,
            "stopDetails": {
                "departureStop": {"name": "서울역버스환승센터", "location": {
                    "latLng": {"latitude": 37.555403, "longitude": 126.972592},
                }},
                "arrivalStop": {"name": "삼각지역.전쟁기념관", "location": {
                    "latLng": {"latitude": 37.535985, "longitude": 126.974161},
                }},
            },
        }
        alternate = google_route()
        alternate["legs"][0]["steps"][1]["transitDetails"] = bus
        with patch.dict("os.environ", {"MAJUNG_GOOGLE_ROUTES_KEY": "demo"}), \
             patch.object(travel, "request_json", return_value={"routes": [source, alternate]}):
            result = travel.transit_for(self.query, "ko", NOW)
        rides = {row["rides"][0]["stopSource"]: row["rides"][0] for row in result["routes"]}
        self.assertEqual([stop["name"] for stop in rides["seoul_subway"]["intermediateStops"]], ["숙대입구", "삼각지", "신용산"])
        self.assertEqual([stop["name"] for stop in rides["seoul_bus"]["intermediateStops"]], ["갈월동", "숙대입구.서울시교육청역"])

    def test_gps_origin_requests_departure_now_and_keeps_transit_attribution(self):
        source = google_route()
        source["warnings"] = ["Some station elevators may be closed."]
        line = source["legs"][0]["steps"][1]["transitDetails"]["transitLine"]
        line["agencies"] = [{"name": "서울교통공사"}, {"name": "서울교통공사"}]
        query = {**self.query, "from": "37.55123,126.97234", "arrival": ""}
        with patch.dict("os.environ", {"MAJUNG_GOOGLE_ROUTES_KEY": "demo"}), \
             patch.object(travel, "request_json", return_value={"routes": [source]}) as request:
            result = travel.transit_for(query, "ko", NOW)
        payload = request.call_args.kwargs["payload"]
        self.assertEqual(payload["origin"], {"location": {"latLng": {"latitude": 37.55123, "longitude": 126.97234}}})
        self.assertNotIn("arrivalTime", payload)
        self.assertNotIn("departureTime", payload)
        self.assertEqual(result["provider"], "google_routes")
        self.assertEqual(result["routes"][0]["arrival"], "2026-12-11T14:35+09:00")
        self.assertEqual(result["routes"][0]["warnings"], source["warnings"])
        self.assertEqual(result["routes"][0]["operators"], ["서울교통공사"])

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

    def test_provider_errors_distinguish_credentials_and_rate_limit(self):
        invalid_key = b'{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}'
        for code, body, reason in ((400, invalid_key, "credentials"), (403, b"", "credentials"),
                                    (429, b"", "rate_limit"), (503, b"", "provider_error")):
            error = HTTPError(travel.ROUTES_URL, code, "upstream", None, BytesIO(body))
            with self.subTest(code=code), patch.dict("os.environ", {"MAJUNG_GOOGLE_ROUTES_KEY": "demo"}), \
                 patch.object(travel, "request_json", side_effect=error):
                self.assertEqual(travel.transit_for(self.query, "ko", NOW), {"status": "unavailable", "reason": reason})

    def test_malformed_provider_routes_do_not_hide_a_valid_alternative(self):
        malformed = {**google_route(), "legs": [None]}
        for raw_routes, status in ((None, "unavailable"), ([malformed], "unavailable"),
                                   ([malformed, google_route()], "ok")):
            with self.subTest(status=status), patch.dict("os.environ", {"MAJUNG_GOOGLE_ROUTES_KEY": "demo"}), \
                 patch.object(travel, "request_json", return_value={"routes": raw_routes}):
                result = travel.transit_for(self.query, "ko", NOW)
                self.assertEqual(result["status"], status)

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
        too_late["legs"][0]["steps"][1]["transitDetails"]["stopDetails"]["arrivalTime"] = "2026-12-11T05:39:20.5Z"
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
