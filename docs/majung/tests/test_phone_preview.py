"""Exercise the phone preview over loopback with forecast and routing providers mocked."""
import base64
import json
import sys
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from phone_preview import PhonePreviewServer


PUBLIC_HOST = "unit-test.trycloudflare.com"
PUBLIC_ORIGIN = f"https://{PUBLIC_HOST}"
PASSWORD = "synthetic-test-password"
ROUTE_QUERY = {"from": "Seoul Station", "to": "Gwanghwamun", "lang": "en"}
GPS_QUERY = {"lat": 37.56, "lon": 126.97}


class PhonePreviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = PhonePreviewServer(PASSWORD)
        cls.server.public_host = PUBLIC_HOST
        cls.addClassCleanup(cls.server.server_close)
        thread = threading.Thread(target=cls.server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        thread.start()
        cls.addClassCleanup(thread.join, 2)
        cls.addClassCleanup(cls.server.shutdown)

    def request(self, method, path, *, host=PUBLIC_HOST, origin=None, password=PASSWORD, body=None):
        headers = {"Host": host}
        if password is not None:
            credential = base64.b64encode(f"majung:{password}".encode()).decode()
            headers["Authorization"] = f"Basic {credential}"
        if origin is not None:
            headers["Origin"] = origin
        if isinstance(body, dict):
            body = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        connection = HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        try:
            connection.request(method, path, body=body, headers=headers)
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def test_each_supported_method_requires_authentication(self):
        for method, path in [("GET", "/"), ("HEAD", "/index.html"), ("POST", "/api/transit")]:
            for password in [None, "incorrect"]:
                with self.subTest(method=method, password=password):
                    status, headers, _ = self.request(method, path, origin=PUBLIC_ORIGIN, password=password)
                    self.assertEqual(status, 401)
                    self.assertIn("Basic", headers["WWW-Authenticate"])

    def test_only_registered_public_host_and_its_https_origin_are_allowed(self):
        self.assertEqual(self.request("GET", "/", host="unregistered.trycloudflare.com")[0], 403)
        with patch("serve.travel.transit_for") as transit:
            for origin in [None, f"http://{PUBLIC_HOST}", "https://other.trycloudflare.com"]:
                with self.subTest(origin=origin):
                    status, _, _ = self.request("POST", "/api/transit", origin=origin, body=ROUTE_QUERY)
                    self.assertEqual(status, 403)
            transit.assert_not_called()

    def test_scope_keeps_static_assets_and_excludes_other_api_routes(self):
        for method, path in [("GET", "/"), ("HEAD", "/scripts/transit.js")]:
            self.assertEqual(self.request(method, path)[0], 200)
        for method, path in [("GET", "/api/places"), ("GET", "/api/reviews"),
                             ("GET", "/serve.py"), ("POST", "/api/menu"), ("POST", "/api/photo"), ("POST", "/api/intent")]:
            with self.subTest(method=method, path=path):
                self.assertEqual(self.request(method, path, origin=PUBLIC_ORIGIN, body={} if method == "POST" else None)[0], 404)

    def test_disabled_photos_report_availability_before_capture(self):
        self.assertEqual(self.request("GET", "/api/status", password=None)[0], 401)
        with patch("phone_preview.shared_image_provider") as provider:
            status, headers, body = self.request("GET", "/api/status")
        provider.assert_not_called()
        self.assertEqual(status, 200)
        self.assertIn("no-store", headers["Cache-Control"])
        self.assertIn("camera=()", headers["Permissions-Policy"])
        self.assertFalse(any(json.loads(body).values()))

    def test_authorized_transit_reuses_server_provider_with_no_store(self):
        fixture = {"status": "ok", "provider": "google_routes", "routes": []}
        with patch("serve.travel.transit_for", return_value=fixture) as transit:
            status, headers, body = self.request("POST", "/api/transit", origin=PUBLIC_ORIGIN, body=ROUTE_QUERY)
        self.assertEqual(status, 200)
        self.assertIn("no-store", headers["Cache-Control"])
        self.assertEqual(json.loads(body), fixture)
        transit.assert_called_once_with(ROUTE_QUERY, "en")

    def test_authorized_weather_accepts_city_and_gps_queries(self):
        city = {"hourly": {"time": ["2026-11-25T10:00"], "temperature_2m_ecmwf_ifs025": [8]}}
        nearby = {"status": "ok", "source": "ecmwf", "temperature": 8}
        with patch("serve.planner_weather", return_value=city) as planner, \
             patch("serve.travel.weather_for", return_value=nearby) as weather:
            status, headers, body = self.request("GET", "/api/weather")
            self.assertEqual(status, 200)
            self.assertIn("no-store", headers["Cache-Control"])
            self.assertEqual(json.loads(body), city)
            status, headers, body = self.request("POST", "/api/weather", origin=PUBLIC_ORIGIN, body=GPS_QUERY)
            self.assertEqual(status, 200)
            self.assertIn("no-store", headers["Cache-Control"])
            self.assertEqual(json.loads(body), nearby)
        planner.assert_called_once_with()
        weather.assert_called_once_with(37.56, 126.97, None)

    def test_loopback_preserves_same_origin_post_and_preview_rejects_large_bodies(self):
        local_host = f"127.0.0.1:{self.server.server_port}"
        with patch("serve.travel.weather_for", return_value={"status": "ok"}) as weather:
            status, _, _ = self.request("POST", "/api/weather", host=local_host, origin=f"http://{local_host}", body=GPS_QUERY)
            self.assertEqual(status, 200)
            status, _, _ = self.request("POST", "/api/weather", origin=PUBLIC_ORIGIN, body=b" " * 4097)
            self.assertEqual(status, 413)
        weather.assert_called_once_with(37.56, 126.97, None)

    def test_photo_opt_in_enables_only_authenticated_same_origin_photo_routes(self):
        photo = base64.b64encode(b"\xff\xd8\xff" + b"fixture" * 1000 + b"\xff\xd9").decode()
        payload = {"image": photo, "provider": "codex", "lang": "en"}
        with patch.object(self.server, "photos", True), \
             patch("phone_preview.shared_image_provider", return_value=("codex", "", "")), \
             patch("serve.shared_image_provider", return_value=("codex", "", "")), \
             patch("serve.analyze_menu", return_value={"items": [], "needsRetake": True}) as analyze:
            self.assertEqual(self.request("GET", "/api/status", password=None)[0], 401)
            status, headers, body = self.request("GET", "/api/status")
            self.assertEqual(status, 200)
            self.assertIn("camera=(self)", headers["Permissions-Policy"])
            self.assertEqual(json.loads(body)["imageProvider"], "codex")
            self.assertEqual(self.request("POST", "/api/menu", origin=PUBLIC_ORIGIN, password=None, body=payload)[0], 401)
            self.assertEqual(self.request("POST", "/api/menu", origin="https://other.trycloudflare.com", body=payload)[0], 403)
            self.assertEqual(self.request("POST", "/api/vision", origin=PUBLIC_ORIGIN, body=payload)[0], 404)
            status, headers, body = self.request("POST", "/api/menu", origin=PUBLIC_ORIGIN, body=payload)
            self.assertEqual(status, 200)
            self.assertIn("no-store", headers["Cache-Control"])
            self.assertTrue(json.loads(body)["needsRetake"])
            with self.server.photo_slot:
                self.assertEqual(self.request("POST", "/api/menu", origin=PUBLIC_ORIGIN, body=payload)[0], 429)
            analyze.assert_called_once_with(photo, "en", ("codex", "", ""))

    def test_chat_photo_requires_explicit_provider_and_dispatches_one_specialist(self):
        photo = base64.b64encode(b"\xff\xd8\xffexample\xff\xd9").decode()
        config = ("codex", "", "")
        payload = {"image": photo, "provider": "codex", "lang": "en"}
        with patch.object(self.server, "photos", True), \
             patch("serve.shared_image_provider", return_value=config), \
             patch("serve.image_completion") as classify, patch("serve.analyze_menu") as menu, \
             patch("serve.analyze_receipt") as receipt, patch("serve.analyze_docent") as docent:
            self.assertEqual(self.request("POST", "/api/photo", origin=PUBLIC_ORIGIN, password=None, body=payload)[0], 401)
            self.assertEqual(self.request("POST", "/api/photo", origin="https://elsewhere.example", body=payload)[0], 403)
            self.assertEqual(self.request("POST", "/api/photo", origin=PUBLIC_ORIGIN, body={**payload, "provider": "openai"})[0], 409)
            classify.assert_not_called()
            for kind, specialist in (("menu", menu), ("receipt", receipt), ("docent", docent), ("unknown", None)):
                with self.subTest(kind=kind):
                    classify.return_value = {"kind": kind}
                    if specialist:
                        specialist.return_value = {"test": kind}
                    status, _, body = self.request("POST", "/api/photo", origin=PUBLIC_ORIGIN, body=payload)
                    self.assertEqual(status, 200)
                    self.assertEqual(json.loads(body), {"kind": kind, "result": {"test": kind}} if specialist else {"kind": kind})
            menu.assert_called_once_with(photo, "en", config)
            docent.assert_called_once_with(photo, "en", config)
            receipt.assert_called_once_with(photo, config)
            with patch("serve.shared_image_provider", return_value=None):
                self.assertEqual(self.request("POST", "/api/photo", origin=PUBLIC_ORIGIN, body=payload)[0], 503)
