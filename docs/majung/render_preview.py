"""Serve the mobility preview at the HTTPS address assigned by Render."""

import os
import re
from io import BytesIO
from urllib.parse import urlsplit

from phone_preview import PhonePreview, PhonePreviewServer, shared_image_provider
from serve import ROOT


DEMO_FILES = {
    f"/{name}": ROOT.parent / name for name in (
        "majung-round-one-demo.html",
        "majung-demo/storyboard.css",
        "majung-demo/storyboard.js",
        "majung-demo/walk-map.js",
        "majung-demo/audio/bindaetteok.wav",
        "majung-demo/audio/gimbap.wav",
        "majung-demo/audio/tteokbokki.wav",
    )
}
# The same stylesheet runs under the docs root in the local preview.
DEMO_FILES["/majung/assets/photos/market.webp"] = ROOT / "assets" / "photos" / "market.webp"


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
        if not self.health_check():
            return super().do_GET()

    def do_HEAD(self):
        if not self.health_check():
            return super().do_HEAD()


class RenderPreviewServer(PhonePreviewServer):
    def __init__(self, password, public_host, port, *, photos=False):
        super().__init__(password, ("0.0.0.0", port), RenderPreview, photos=photos)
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

    photos = os.getenv("MAJUNG_ENABLE_PHOTOS", "") == "1"
    if photos and (shared_image_provider() or ("",))[0] != "openai":
        raise SystemExit("Set MAJUNG_OPENAI_API_KEY to enable photos in the Render preview.")
    with RenderPreviewServer(password, hostname, port, photos=photos) as server:
        print(f"Majung preview is listening for https://{hostname}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
