"""Serve the mobility preview at the HTTPS address assigned by Render."""

import os
import re

from phone_preview import PhonePreview, PhonePreviewServer, shared_image_provider


class RenderPreview(PhonePreview):
    def local_host(self):
        return self.is_public_host()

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
