"""Smoke-test the authenticated Render mobility gateway without calling providers."""

import base64
import json
import sys
import threading
import unittest
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from render_preview import RenderPreviewServer, main


PUBLIC_HOST = "majung-test.onrender.com"
PUBLIC_ORIGIN = f"https://{PUBLIC_HOST}"
PASSWORD = "synthetic-long-render-preview-password"
ROUTE_QUERY = {"from": "37.56,126.97", "to": "Seoul Station", "lang": "en"}
GPS_QUERY = {"lat": 37.56, "lon": 126.97}


class RenderPreviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = RenderPreviewServer(PASSWORD, PUBLIC_HOST, 0)
        cls.addClassCleanup(cls.server.server_close)
        thread = threading.Thread(target=cls.server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        thread.start()
        cls.addClassCleanup(thread.join, 2)
        cls.addClassCleanup(cls.server.shutdown)

    def request(self, method, path, *, host=PUBLIC_HOST, origin=None, password=PASSWORD, body=None, byte_range=None):
        headers = {"Host": host}
        if password is not None:
            credential = base64.b64encode(f"majung:{password}".encode()).decode()
            headers["Authorization"] = f"Basic {credential}"
        if origin is not None:
            headers["Origin"] = origin
        if byte_range is not None:
            headers["Range"] = byte_range
        if body is not None:
            body = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        with closing(HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)) as connection:
            connection.request(method, path, body=body, headers=headers)
            response = connection.getresponse()
            return response.status, response.headers, response.read()

    def test_render_binds_publicly_and_probes_health_without_credentials(self):
        self.assertEqual(self.server.server_address[0], "0.0.0.0")
        loopback_host = f"127.0.0.1:{self.server.server_port}"
        for host in [PUBLIC_HOST, loopback_host]:
            with self.subTest(host=host):
                status, headers, body = self.request("GET", "/healthz", host=host, password=None)
                self.assertEqual(status, 200)
                self.assertNotIn("WWW-Authenticate", headers)
                self.assertNotIn(PASSWORD.encode(), body)
        self.assertEqual(self.request("GET", "/", host=loopback_host)[0], 403)

    def test_application_requires_credentials_and_exact_public_hostname(self):
        for password in [None, "incorrect"]:
            with self.subTest(password=password):
                status, headers, body = self.request("GET", "/", password=password)
                self.assertEqual(status, 401)
                self.assertIn("Basic", headers["WWW-Authenticate"])
                self.assertNotIn(PASSWORD.encode(), body)
        self.assertEqual(self.request("GET", "/", host="different.onrender.com")[0], 403)
        status, headers, body = self.request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn("geolocation=(self)", headers["Permissions-Policy"])
        self.assertIn("microphone=(self)", headers["Permissions-Policy"])
        self.assertNotIn(PASSWORD.encode(), body)

    def test_new_design_stylesheets_load_with_the_app(self):
        for name in ("theme", "home", "travel", "images"):
            path = f"/styles/majung-story-{name}.css?v=storyboard"
            with self.subTest(path=path):
                status, headers, body = self.request("GET", path)
                self.assertEqual(status, 200)
                self.assertIn("text/css", headers["Content-Type"])
                self.assertTrue(body.strip())
                self.assertEqual(self.request("HEAD", path)[0], 200)

    def test_live_location_script_is_served_with_the_phone_app(self):
        path = "/scripts/transit-live-location.js"
        status, _, html = self.request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn(b'src="scripts/transit-live-location.js"', html)
        status, headers, script = self.request("GET", path)
        self.assertEqual(status, 200)
        self.assertIn("javascript", headers["Content-Type"])
        self.assertIn(b"function createTransitLiveLocation", script)
        self.assertEqual(self.request("GET", path, password=None)[0], 401)

    def test_demo_assets_are_available_only_after_authentication(self):
        resources = [
            ("/majung-round-one-demo.html", "text/html", b'data-testid="demo-start"'),
            ("/majung-demo/storyboard.css", "text/css", b".route-option"),
            ("/majung-demo/storyboard.js", "javascript", b"function showScene"),
            ("/majung-demo/walk-map.js", "javascript", b"function createStoryboardWalkMap"),
            ("/majung/assets/photos/market.webp", "image/webp", b"WEBP"),
            ("/assets/one-of-these-ko.wav", "audio/wav", b"WAVE"),
            *[(f"/majung-demo/audio/{name}.wav", "audio/wav", b"WAVE")
              for name in ("bindaetteok", "gimbap", "tteokbokki")],
        ]
        for path, content_type, expected_content in resources:
            with self.subTest(path=path):
                status, headers, body = self.request("GET", path)
                self.assertEqual(status, 200)
                self.assertIn(content_type, headers["Content-Type"])
                self.assertIn(expected_content, body)
                self.assertEqual(headers["Cache-Control"], "no-store")
                head_status, head_headers, head_body = self.request("HEAD", path)
                self.assertEqual((head_status, head_headers["Content-Type"], head_body),
                                 (200, headers["Content-Type"], b""))
                for method in ("GET", "HEAD"):
                    self.assertEqual(self.request(method, path, password=None)[0], 401)
        for path in ("/majung-round-one-plan.html", "/majung-demo/", "/majung-demo/audio/unknown.wav"):
            with self.subTest(path=path):
                self.assertEqual(self.request("GET", path)[0], 404)
                self.assertEqual(self.request("HEAD", path)[0], 404)

    def test_demo_audio_supports_single_byte_ranges(self):
        path = "/majung-demo/audio/bindaetteok.wav"
        _, _, clip = self.request("GET", path)
        size = len(clip)
        for requested, start, end in (("bytes=0-1", 0, 1), ("bytes=41-", 41, size - 1), ("bytes=-9", size - 9, size - 1)):
            with self.subTest(requested=requested):
                status, headers, body = self.request("GET", path, byte_range=requested)
                self.assertEqual(status, 206)
                self.assertEqual(headers["Content-Range"], f"bytes {start}-{end}/{size}")
                self.assertEqual(headers["Content-Length"], str(end - start + 1))
                self.assertEqual(headers["Accept-Ranges"], "bytes")
                self.assertEqual(body, clip[start:end + 1])
        status, headers, body = self.request("GET", path, byte_range=f"bytes={size}-")
        self.assertEqual((status, headers["Content-Range"], body), (416, f"bytes */{size}", b""))
        self.assertEqual(self.request("GET", path, byte_range="bytes=0-1", password=None)[0], 401)

    def test_post_requires_the_public_https_origin_before_using_the_provider(self):
        with patch("serve.travel.transit_for") as transit:
            for origin in [None, f"http://{PUBLIC_HOST}", "https://different.onrender.com"]:
                with self.subTest(origin=origin):
                    self.assertEqual(self.request("POST", "/api/transit", origin=origin, body=ROUTE_QUERY)[0], 403)
            transit.assert_not_called()

    def test_map_config_only_serves_the_separate_browser_key_with_authentication(self):
        path = "/api/maps-config"
        routes_key = "synthetic-routes-key"
        for browser_key, expected in [("synthetic-browser-key", "synthetic-browser-key"),
                                      ("", ""), (routes_key, "")]:
            with patch.dict("os.environ", {"MAJUNG_GOOGLE_MAPS_BROWSER_KEY": browser_key,
                                           "MAJUNG_GOOGLE_ROUTES_KEY": routes_key}):
                status, headers, body = self.request("GET", path)
                self.assertEqual(status, 200)
                self.assertEqual(headers["Cache-Control"], "no-store")
                self.assertEqual(json.loads(body), {"browserKey": expected})
                self.assertNotIn(routes_key.encode(), body)
                self.assertEqual(self.request("GET", path, password=None)[0], 401)
                self.assertEqual(self.request("GET", path, host="different.onrender.com")[0], 403)

    def test_preview_does_not_serve_private_apis_or_server_source(self):
        for method, path in [("GET", "/phone_preview.py"),
                             ("POST", "/api/menu"), ("POST", "/api/receipt"),
                             ("POST", "/api/docent"), ("POST", "/api/intent")]:
            with self.subTest(method=method, path=path):
                self.assertEqual(self.request(method, path, origin=PUBLIC_ORIGIN)[0], 404)

    def test_mobility_posts_reach_the_expected_providers_without_caching(self):
        route = {"status": "ok", "provider": "google_routes", "routes": []}
        nearby = {"status": "ok", "source": "ecmwf", "temperature": 8}
        with patch("serve.travel.transit_for", return_value=route) as transit, \
             patch("serve.travel.weather_for", return_value=nearby) as weather:
            for path, body, fixture in [("/api/transit", ROUTE_QUERY, route), ("/api/weather", GPS_QUERY, nearby)]:
                with self.subTest(path=path):
                    status, headers, response = self.request("POST", path, origin=PUBLIC_ORIGIN, body=body)
                    self.assertEqual(status, 200)
                    self.assertIn("no-store", headers["Cache-Control"])
                    self.assertEqual(json.loads(response), fixture)
        transit.assert_called_once_with(ROUTE_QUERY, "en")
        weather.assert_called_once_with(37.56, 126.97, None)


class RenderPreviewConfigTests(unittest.TestCase):
    def test_invalid_configuration_exits_before_binding(self):
        settings = {"PORT": "10000", "RENDER_EXTERNAL_HOSTNAME": PUBLIC_HOST, "MAJUNG_PREVIEW_PASSWORD": PASSWORD}
        invalid = [("PORT", "not-a-port"), ("PORT", "65536"),
                   ("RENDER_EXTERNAL_HOSTNAME", ""), ("RENDER_EXTERNAL_HOSTNAME", PUBLIC_ORIGIN),
                   ("MAJUNG_PREVIEW_PASSWORD", ""), ("MAJUNG_CODEX_WORKER_TOKEN_SHA256", "invalid")]
        for key, value in invalid:
            with self.subTest(key=key, value=value), patch.dict("os.environ", {**settings, key: value}, clear=True), \
                 patch("render_preview.RenderPreviewServer") as listener:
                with self.assertRaises(SystemExit) as result:
                    main()
                self.assertNotEqual(result.exception.code, 0)
                self.assertNotIn(PASSWORD, str(result.exception))
                listener.assert_not_called()

    def test_photo_opt_in_requires_a_server_gpt_key(self):
        settings = {"PORT": "10000", "RENDER_EXTERNAL_HOSTNAME": PUBLIC_HOST,
                    "MAJUNG_PREVIEW_PASSWORD": PASSWORD, "MAJUNG_ENABLE_PHOTOS": "1"}
        with patch.dict("os.environ", settings, clear=True), patch("render_preview.RenderPreviewServer") as listener:
            with self.assertRaisesRegex(SystemExit, "MAJUNG_OPENAI_API_KEY"):
                main()
            listener.assert_not_called()
        with patch.dict("os.environ", {**settings, "MAJUNG_OPENAI_API_KEY": "synthetic-server-key"}, clear=True), \
             patch("render_preview.RenderPreviewServer") as listener, patch("builtins.print"):
            main()
            listener.assert_called_once_with(PASSWORD, PUBLIC_HOST, 10000, photos=True, menu_relay_verifier="")

    def test_codex_worker_uses_the_verifier_without_an_openai_key(self):
        verifier = "a" * 64
        settings = {"PORT": "10000", "RENDER_EXTERNAL_HOSTNAME": PUBLIC_HOST,
                    "MAJUNG_PREVIEW_PASSWORD": PASSWORD, "MAJUNG_ENABLE_PHOTOS": "1",
                    "MAJUNG_CODEX_WORKER_TOKEN_SHA256": verifier}
        with patch.dict("os.environ", settings, clear=True), patch("render_preview.RenderPreviewServer") as listener, \
             patch("builtins.print"):
            main()
            listener.assert_called_once_with(PASSWORD, PUBLIC_HOST, 10000, photos=False, menu_relay_verifier=verifier)
