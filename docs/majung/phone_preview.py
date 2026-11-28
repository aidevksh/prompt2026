"""Run a short, password-protected HTTPS phone preview of transit and weather."""

import argparse
import base64
import getpass
import hmac
import os
import re
import secrets
import shutil
import subprocess
import sys
from http.client import HTTPSConnection, HTTPException
from http.server import ThreadingHTTPServer
from queue import Empty, Queue
from threading import BoundedSemaphore, Thread
from time import monotonic, sleep
from urllib.parse import urlsplit

from serve import App, shared_image_provider, travel


USERNAME = "majung"
TUNNEL_HOST = re.compile(r"https://([a-z0-9-]+\.trycloudflare\.com)(?=[\s|]|$)")
MOBILITY_POSTS = {"/api/transit", "/api/weather"}
PHOTO_POSTS = {"/api/menu", "/api/receipt", "/api/docent", "/api/photo"}


class PhonePreviewServer(ThreadingHTTPServer):
    # A phone loads many same-origin scripts in parallel through the HTTPS proxy.
    request_queue_size = 128

    def __init__(self, password, address=("127.0.0.1", 0), handler=None, *, photos=False):
        self.public_host = ""
        self.photos = photos
        self.photo_slot = BoundedSemaphore(1)
        token = base64.b64encode(f"{USERNAME}:{password}".encode()).decode("ascii")
        self.authorization = ("Basic " + token).encode("ascii")
        super().__init__(address, handler or PhonePreview)


class PhonePreview(App):
    timeout = 15
    microphone_policy = "()"

    def is_public_host(self):
        return bool(self.server.public_host) and self.headers.get("Host") == self.server.public_host

    def local_host(self):
        return self.is_public_host() or super().local_host()

    def request_origin(self):
        if self.is_public_host():
            return "https://" + self.server.public_host
        return super().request_origin()

    def authorized(self):
        if not self.local_host():
            self.send_error(403)
            return False
        header = self.headers.get("Authorization", "").encode("latin-1")
        if hmac.compare_digest(header, self.server.authorization):
            return True
        self.send_response(401)
        self.send_header("WWW-Authenticate", 'Basic realm="Majung phone preview"')
        self.send_header("Content-Length", "0")
        if self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        self.end_headers()
        return False

    def end_headers(self):
        self.send_header("X-Robots-Tag", "noindex, nofollow")
        self.send_header("Referrer-Policy", "no-referrer")
        camera = "(self)" if self.server.photos else "()"
        self.send_header("Permissions-Policy", f"geolocation=(self), camera={camera}, microphone={self.microphone_policy}")
        self.send_header("X-Frame-Options", "DENY")
        # JSON responses already carry no-store through App.reply().
        if not getattr(self, "path", "").startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, format, *args):
        # Paths and request contents can carry location data.
        pass

    def do_GET(self):
        if not self.authorized():
            return
        path = urlsplit(self.path).path
        if path == "/api/status":
            provider = (shared_image_provider() or ("",))[0] if self.server.photos else ""
            return self.reply(200, {"ready": False, "imageProvider": provider, "menuProvider": provider,
                                    "photoAutoAvailable": bool(provider),
                                    "docentProvider": provider, "receiptProvider": provider,
                                    "receiptAvailable": bool(provider)})
        if path not in {"/api/weather", "/api/maps-config"} and not self.static_path(path):
            return self.send_error(404)
        return super().do_GET()

    def do_HEAD(self):
        if self.authorized():
            return super().do_HEAD()

    def do_POST(self):
        if not self.authorized():
            return
        photo = self.server.photos and self.path in PHOTO_POSTS
        if not photo and self.path not in MOBILITY_POSTS:
            return self.send_error(404)
        if self.headers.get("Origin") != self.request_origin():
            return self.reply(403, {})
        length = self.headers.get("Content-Length", "")
        maximum = 6_000_000 if photo else 4096
        if not length.isascii() or not length.isdecimal() or len(length) > len(str(maximum)) or not 1 <= int(length) <= maximum:
            return self.reply(413, {})
        if not photo:
            return super().do_POST()
        if not self.server.photo_slot.acquire(blocking=False):
            return self.reply(429, {"error": "photo_analysis_busy"})
        try:
            return super().do_POST()
        finally:
            self.server.photo_slot.release()


def read_tunnel_host(stream, hosts):
    sent = False
    for line in stream:
        match = TUNNEL_HOST.search(line)
        if match and not sent:
            hosts.put(match[1])
            sent = True
    if not sent:
        hosts.put(None)


def wait_for_login(host):
    deadline = monotonic() + 20
    while monotonic() < deadline:
        connection = HTTPSConnection(host, timeout=4)
        try:
            connection.request("GET", "/")
            response = connection.getresponse()
            if response.status == 401 and response.getheader("WWW-Authenticate", "").startswith("Basic "):
                return
        except (OSError, HTTPException):
            pass
        finally:
            connection.close()
        sleep(1)
    raise RuntimeError("HTTPS 주소에서 휴대폰 테스트 로그인 화면을 확인하지 못했습니다.")


def run_preview(cloudflared, minutes, *, photos=False):
    password = secrets.token_urlsafe(18)
    with PhonePreviewServer(password, photos=photos) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            command = [cloudflared, "tunnel", "--no-autoupdate", "--protocol", "http2", "--url",
                       f"http://127.0.0.1:{server.server_port}"]
            child_env = {name: value for name, value in os.environ.items() if not name.upper().startswith("MAJUNG_")}
            with subprocess.Popen(command, env=child_env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  text=True, encoding="utf-8", errors="replace") as tunnel:
                try:
                    hosts = Queue()
                    Thread(target=read_tunnel_host, args=(tunnel.stdout, hosts), daemon=True).start()
                    try:
                        host = hosts.get(timeout=35)
                    except Empty:
                        host = None
                    if not host:
                        raise RuntimeError("Cloudflare에서 임시 HTTPS 주소를 받지 못했습니다.")
                    server.public_host = host
                    wait_for_login(host)
                    if photos:
                        print(f"이미지 바로가기  https://{host}/#images", flush=True)
                    print(f"휴대폰 주소  https://{host}/#transit?compare=1", flush=True)
                    print(f"이동 날씨 바로가기  https://{host}/#transit?compare=1&weather=1", flush=True)
                    print(f"사용자 이름  {USERNAME}")
                    print(f"비밀번호  {password}")
                    print(f"이 창을 열어 두면 {minutes}분 동안 접속할 수 있습니다. Ctrl+C로 종료합니다.", flush=True)
                    try:
                        tunnel.wait(timeout=minutes * 60)
                    except subprocess.TimeoutExpired:
                        return
                    raise RuntimeError("HTTPS 터널이 종료됐습니다.")
                finally:
                    if tunnel.poll() is None:
                        tunnel.terminate()
                        try:
                            tunnel.wait(timeout=5)
                        except subprocess.TimeoutExpired:
                            tunnel.kill()
        finally:
            server.shutdown()
            thread.join()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cloudflared", default=shutil.which("cloudflared"))
    parser.add_argument("--minutes", default=30, type=int, choices=range(5, 61), metavar="5-60")
    parser.add_argument("--images", action="store_true", help="Allow menu, receipt, and docent photo analysis.")
    options = parser.parse_args()
    if not options.cloudflared:
        parser.error("cloudflared를 PATH에 등록하거나 --cloudflared로 위치를 지정하세요.")
    if options.images and (shared_image_provider() or ("",))[0] not in {"codex", "openai"}:
        parser.error("Set MAJUNG_IMAGE_PROVIDER=codex with a signed-in CLI, or configure MAJUNG_OPENAI_API_KEY.")
    key = os.getenv("MAJUNG_GOOGLE_ROUTES_KEY", "").strip()
    if not key and not options.images:
        if not sys.stdin.isatty():
            parser.error("키를 가려서 입력할 수 있는 PowerShell 창에서 실행하세요.")
        key = getpass.getpass("Google Maps Demo Key 또는 Routes API 키 (화면에 표시되지 않음): ").strip()
        if not key:
            parser.error("Google Routes 키가 필요합니다.")
    if key:
        os.environ["MAJUNG_GOOGLE_ROUTES_KEY"] = key
        print("서울역에서 국립중앙박물관까지 Google Routes 연결을 확인합니다.", flush=True)
        result = travel.transit_for({"from": "서울역", "to": "국립중앙박물관"}, "ko")
        if result["status"] == "no_route":
            print("Google 요청은 성공했습니다. 현재 출발 시각의 경로는 휴대폰에서 다시 확인하세요.", flush=True)
        elif result["status"] != "ok":
            parser.exit(1, f"Google Routes 확인 실패 ({result.get('reason', result['status'])}). 키와 사용 한도를 확인하세요.\n")
        else:
            print(f"Google Routes 확인 완료 ({len(result['routes'])}개 경로).", flush=True)
    else:
        print("Google Routes 키 없이 시작합니다. 사진·날씨를 확인하고 길찾기는 Google 지도에서 열 수 있습니다.", flush=True)
    try:
        run_preview(options.cloudflared, options.minutes, photos=options.images)
    except (OSError, RuntimeError) as error:
        parser.exit(1, str(error) + "\n")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("휴대폰 테스트를 종료했습니다.")
