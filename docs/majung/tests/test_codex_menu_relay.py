"""Exercise the menu-only relay over loopback with a synthetic visitor and worker."""

import base64
import hashlib
import json
import sys
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from render_preview import RenderPreviewServer


HOST = "fixture-menu.onrender.com"
ORIGIN = "https://" + HOST
PASSWORD = "synthetic-preview-password"
WORKER_TOKEN = "synthetic-test-worker-token-with-no-real-credentials"
NEXT = "/_majung/menu-worker/next"
RESULT = "/_majung/menu-worker/result"
# A 4×4 white JPEG generated from a blank canvas.
JPEG = ("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a"
        "HBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAEAAQBAREA/8QAFAABAAAAAAAAAAAA"
        "AAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8Af3//2Q==")
MENU_REQUEST = {"provider": "codex", "lang": "en", "image": JPEG, "menuBridgeApproved": True}
MENU_RESULT = {"needsRetake": False, "items": [
    {"original": "김밥", "korean": "김밥", "translated": "Gimbap",
     "price": 4000, "priceBasis": "unspecified"},
]}


class MenuRelayTests(unittest.TestCase):
    def setUp(self):
        verifier = hashlib.sha256(WORKER_TOKEN.encode("ascii")).hexdigest()
        self.server = RenderPreviewServer(PASSWORD, HOST, 0, menu_relay_verifier=verifier)
        self.addCleanup(self.server.server_close)
        thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 2)
        self.addCleanup(self.server.shutdown)

    def request(self, method, path, *, token=None, body=None, origin=ORIGIN):
        headers = {"Host": HOST}
        if token is None:
            credentials = base64.b64encode(("majung:" + PASSWORD).encode()).decode()
            headers["Authorization"] = "Basic " + credentials
            headers["Origin"] = origin
        else:
            headers["Authorization"] = "Bearer " + token
        if body is not None:
            headers["Content-Type"] = "application/json"
            if not isinstance(body, bytes):
                body = json.dumps(body).encode()
        with closing(HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)) as connection:
            connection.request(method, path, body=body, headers=headers)
            response = connection.getresponse()
            payload = response.read()
            if payload and response.getheader("Content-Type", "").startswith("application/json"):
                payload = json.loads(payload)
            return response.status, payload

    def test_worker_state_menu_only_and_authentication(self):
        status, data = self.request("GET", "/api/status")
        self.assertEqual(status, 200)
        self.assertIs(data["menuViaLocalCodex"], True)
        self.assertEqual(data["menuProvider"], "")
        self.assertEqual(self.request("POST", "/api/receipt", body=MENU_REQUEST)[0], 404)
        for path in (NEXT, RESULT):
            with self.subTest(path=path):
                self.assertEqual(self.request("POST", path, token="incorrect")[0], 401)

    def test_visitor_approval_origin_and_image_validation(self):
        self.assertEqual(self.request("POST", "/api/menu", origin="https://elsewhere.example", body=MENU_REQUEST)[0], 403)
        without_approval = {key: val for key, val in MENU_REQUEST.items() if key != "menuBridgeApproved"}
        for label, body in (
                ("no approval", without_approval),
                ("approval declined", {**MENU_REQUEST, "menuBridgeApproved": False}),
                ("invalid JSON", b"{"),
                ("not a JPEG", {**MENU_REQUEST, "image": base64.b64encode(b"no image").decode()})):
            with self.subTest(case=label):
                self.assertEqual(self.request("POST", "/api/menu", body=body)[0], 400)

    def test_worker_receives_one_approved_image_and_only_its_result_reaches_the_visitor(self):
        with ThreadPoolExecutor(max_workers=2) as pool:
            worker = pool.submit(self.request, "POST", NEXT, token=WORKER_TOKEN)
            # The public status is the same readiness signal used by the mobile client.
            deadline = time.monotonic() + 3
            while True:
                status, data = self.request("GET", "/api/status")
                self.assertEqual(status, 200)
                if data["menuProvider"] == "codex":
                    break
                self.assertLess(time.monotonic(), deadline, "Worker never became available")
                time.sleep(0.01)
            self.assertIs(data["menuViaLocalCodex"], True)
            self.assertEqual([data[key] for key in ("imageProvider", "receiptProvider", "docentProvider")], ["", "", ""])
            visitor = pool.submit(self.request, "POST", "/api/menu", body=MENU_REQUEST)
            status, job = worker.result(timeout=5)
            self.assertEqual(status, 200)
            self.assertTrue(job["id"])
            self.assertEqual(job, {"id": job["id"], "image": JPEG, "lang": "en"})
            self.assertEqual(self.request("POST", "/api/menu", body=MENU_REQUEST)[0], 429)
            other_id = job["id"][:-1] + ("0" if job["id"][-1] != "0" else "1")
            self.assertEqual(self.request("POST", RESULT, token=WORKER_TOKEN,
                                          body={"id": other_id, "result": MENU_RESULT})[0], 409)
            self.assertEqual(self.request("POST", RESULT, token=WORKER_TOKEN,
                                          body={"id": job["id"], "result": MENU_RESULT}), (200, {}))
            self.assertEqual(visitor.result(timeout=5), (200, MENU_RESULT))

            # A second photo gets its own ID. A failed analysis cannot reuse the previous menu.
            worker = pool.submit(self.request, "POST", NEXT, token=WORKER_TOKEN)
            visitor = pool.submit(self.request, "POST", "/api/menu", body=MENU_REQUEST)
            status, next_job = worker.result(timeout=5)
            self.assertEqual(status, 200)
            self.assertNotEqual(next_job["id"], job["id"])
            self.assertEqual(self.request("POST", RESULT, token=WORKER_TOKEN,
                                          body={"id": next_job["id"], "result": None}), (200, {}))
            self.assertEqual(visitor.result(timeout=5)[0], 503)


if __name__ == "__main__":
    unittest.main()
