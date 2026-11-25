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
        for method, path in [("GET", "/api/status"), ("GET", "/api/places"), ("GET", "/api/reviews"),
                             ("GET", "/serve.py"), ("POST", "/api/menu"), ("POST", "/api/intent")]:
            with self.subTest(method=method, path=path):
                self.assertEqual(self.request(method, path, origin=PUBLIC_ORIGIN, body={} if method == "POST" else None)[0], 404)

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
