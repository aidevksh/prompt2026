"""Serve the mobility preview at the HTTPS address assigned by Render."""

import json
import os
import re
from io import BytesIO
from urllib.parse import urlsplit

from phone_preview import PHOTO_POSTS, PhonePreview, PhonePreviewServer, shared_image_provider
from serve import ORDER_AUDIO, ROOT, VISION_LANGUAGES, valid_photo_upload
from server.menu_relay import CodexMenuRelay


DEMO_FILES = {
    f"/{name}": ROOT.parent / name for name in (
        "majung-round-one-demo.html",
        "majung-demo/storyboard.css",
        "majung-demo/storyboard.js",
        "majung-demo/walk-map.js",
    )
}
# The same stylesheet runs under the docs root in the local preview.
DEMO_FILES["/majung/assets/photos/market.webp"] = ROOT / "assets" / "photos" / "market.webp"
DEMO_FILES.update(ORDER_AUDIO)


class RenderPreview(PhonePreview):
    microphone_policy = "(self)"

    def local_host(self):
        return self.is_public_host()

    def static_path(self, path):
        return path in DEMO_FILES or super().static_path(path)

    def translate_path(self, path):
        asset = DEMO_FILES.get(urlsplit(path).path)
        return str(asset) if asset is not None else super().translate_path(path)

    def send_head(self):
        asset = DEMO_FILES.get(urlsplit(self.path).path)
        if asset is None or asset.suffix != ".wav":
            return super().send_head()

        # These short clips support the byte-range probes used by mobile Safari.
        try:
            body = asset.read_bytes()
        except OSError:
            self.send_error(404)
            return None
        size = len(body)
        requested = self.headers.get("Range", "") if self.command == "GET" else ""
        match = re.fullmatch(r"bytes=([0-9]{0,20})-([0-9]{0,20})", requested)
        if match and any(match.groups()):
            first, last = match.groups()
            start = int(first) if first else max(0, size - int(last))
            end = min(size - 1, int(last)) if first and last else size - 1
            if not 0 <= start <= end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return None
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            body = body[start:end + 1]
        else:
            self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Accept-Ranges", "bytes")
        self.end_headers()
        return BytesIO(body)

    def health_check(self):
        if self.path != "/healthz":
            return False
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()
        return True

    def do_GET(self):
        if self.health_check():
            return
        relay = self.server.menu_relay
        if relay and urlsplit(self.path).path == "/api/status":
            if not self.authorized():
                return
            return self.reply(200, {"ready": False, "imageProvider": "", "photoAutoAvailable": False,
                                    "menuViaLocalCodex": True, "menuProvider": "codex" if relay.online() else "",
                                    "receiptProvider": "", "receiptAvailable": False, "docentProvider": ""})
        return super().do_GET()

    def do_HEAD(self):
        if not self.health_check():
            return super().do_HEAD()

    def read_menu_json(self, maximum):
        length = self.headers.get("Content-Length", "")
        if not re.fullmatch(r"[0-9]{1,7}", length) or not 1 <= int(length) <= maximum:
            return 413, None
        if self.headers.get_content_type() != "application/json":
            return 400, None
        try:
            data = json.loads(self.rfile.read(int(length)))
        except (ValueError, OSError, RecursionError):
            return 400, None
        return (200, data) if isinstance(data, dict) else (400, None)

    def do_POST(self):
        relay = self.server.menu_relay
        if self.path in {"/_majung/menu-worker/next", "/_majung/menu-worker/result"}:
            if not relay or not self.is_public_host():
                return self.reply(404, {})
            if self.headers.get("Origin") or not relay.authorized(self.headers.get("Authorization", "")):
                return self.reply(401, {})
            if self.path.endswith("/next"):
                if self.headers.get("Content-Length", "0") != "0":
                    return self.reply(400, {})
                return self.reply(*relay.next_job())
            status, data = self.read_menu_json(128_000)
            if data is None:
                return self.reply(status, {})
            job_id, result = data.get("id"), data.get("result")
            if not isinstance(job_id, str) or not re.fullmatch(r"[0-9a-f]{32}", job_id) or "result" not in data:
                return self.reply(400, {})
            if result is not None and not (isinstance(result, dict) and isinstance(result.get("items"), list)):
                return self.reply(400, {})
            return self.reply(*relay.complete(job_id, result))

        if not relay or self.path not in PHOTO_POSTS:
            return super().do_POST()
        if not self.authorized():
            return
        if self.path != "/api/menu":
            return self.reply(404, {})
        if self.headers.get("Origin") != self.request_origin():
            return self.reply(403, {})
        status, data = self.read_menu_json(6_000_000)
        if data is None:
            return self.reply(status, {"error": "invalid_menu_input"})
        language, image = data.get("lang"), data.get("image")
        if data.get("provider") != "codex":
            return self.reply(409, {"error": "image_provider_changed"})
        if (data.get("menuBridgeApproved") is not True or not isinstance(language, str)
                or language not in VISION_LANGUAGES or not valid_photo_upload(image)):
            return self.reply(400, {"error": "invalid_menu_input"})
        return self.reply(*relay.submit(image, language))


class RenderPreviewServer(PhonePreviewServer):
    def __init__(self, password, public_host, port, *, photos=False, menu_relay_verifier=""):
        self.menu_relay = CodexMenuRelay(menu_relay_verifier) if menu_relay_verifier else None
        super().__init__(password, ("0.0.0.0", port), RenderPreview, photos=photos or bool(self.menu_relay))
        self.public_host = public_host


def main():
    hostname = os.getenv("RENDER_EXTERNAL_HOSTNAME", "")
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.onrender\.com", hostname):
        raise SystemExit("Set RENDER_EXTERNAL_HOSTNAME to the service's onrender.com hostname.")

    password = os.getenv("MAJUNG_PREVIEW_PASSWORD", "")
    if not password:
        raise SystemExit("Set MAJUNG_PREVIEW_PASSWORD in the Render service environment.")

    try:
        port = int(os.getenv("PORT", ""))
        if not 1 <= port <= 65535:
            raise ValueError
    except ValueError:
        raise SystemExit("Set PORT to the Render service port.") from None

    menu_relay_verifier = os.getenv("MAJUNG_CODEX_WORKER_TOKEN_SHA256", "").lower()
    if menu_relay_verifier and not re.fullmatch(r"[0-9a-f]{64}", menu_relay_verifier):
        raise SystemExit("Set MAJUNG_CODEX_WORKER_TOKEN_SHA256 to a SHA-256 verifier.")
    photos = not menu_relay_verifier and os.getenv("MAJUNG_ENABLE_PHOTOS", "") == "1"
    if photos and (shared_image_provider() or ("",))[0] != "openai":
        raise SystemExit("Set MAJUNG_OPENAI_API_KEY to enable photos in the Render preview.")
    with RenderPreviewServer(password, hostname, port, photos=photos, menu_relay_verifier=menu_relay_verifier) as server:
        print(f"Majung preview is listening for https://{hostname}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
