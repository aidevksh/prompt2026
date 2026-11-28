"""Use the signed-in local Codex CLI for approved menu photos from Render."""

import argparse
import json
import os
import re
import shutil
from http.client import HTTPSConnection, HTTPException
from subprocess import SubprocessError
from time import sleep
from urllib.parse import urlsplit

from serve import VISION_LANGUAGES, analyze_menu, valid_photo_upload


WORKER_PATH = "/_majung/menu-worker/"


def request(host, token, action, data=None):
    body = b"" if data is None else json.dumps(data).encode("utf-8")
    connection = HTTPSConnection(host, timeout=35)
    try:
        connection.request("POST", WORKER_PATH + action, body=body, headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json",
        })
        response = connection.getresponse()
        raw = response.read(6_000_001)
        if response.status != 200:
            return response.status, {}
        if len(raw) > 6_000_000:
            raise ValueError("Worker reply exceeded its size limit")
        content = json.loads(raw)
        if not isinstance(content, dict):
            raise ValueError("Invalid worker reply")
        return response.status, content
    finally:
        connection.close()


def menu_result(job):
    language, image = job.get("lang"), job.get("image")
    if not isinstance(language, str) or language not in VISION_LANGUAGES or not valid_photo_upload(image):
        return None
    try:
        return analyze_menu(image, language, ("codex", "", ""))
    except (OSError, SubprocessError, ValueError, KeyError, TypeError):
        return None


def run(host, token):
    delay = 2
    connected = False
    while True:
        try:
            status, job = request(host, token, "next")
            if status == 401:
                raise SystemExit("Codex worker verifier does not match this PC.")
            if status != 200:
                if connected:
                    print("Waiting for the Render menu connection.", flush=True)
                connected = False
                sleep(delay)
                delay = min(delay * 2, 30)
                continue
            if not connected:
                print("Render menu connection active.", flush=True)
            connected, delay = True, 2
            if not job:
                continue
            job_id = job.get("id")
            if not isinstance(job_id, str) or not re.fullmatch(r"[0-9a-f]{32}", job_id):
                continue
            result = menu_result(job)
            del job
            status, _ = request(host, token, "result", {"id": job_id, "result": result})
            if status == 401:
                raise SystemExit("Codex worker verifier does not match this PC.")
            if status == 200:
                print("Menu analysis complete." if result is not None else "Menu analysis unavailable.", flush=True)
            else:
                print("Menu request expired before delivery.", flush=True)
        except (OSError, HTTPException, ValueError):
            if connected:
                print("Waiting for the Render menu connection.", flush=True)
            connected = False
            sleep(delay)
            delay = min(delay * 2, 30)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True)
    options = parser.parse_args()
    url = urlsplit(options.url)
    if (url.scheme != "https" or not re.fullmatch(r"[a-z0-9-]+\.onrender\.com", url.netloc)
            or url.path not in {"", "/"} or url.query or url.fragment):
        parser.error("Use the HTTPS address of the authorized Render preview.")
    token = os.environ.pop("MAJUNG_CODEX_WORKER_TOKEN", "")
    if not re.fullmatch(r"[0-9a-zA-Z_-]{32,128}", token):
        parser.error("Start the worker with a configured MAJUNG_CODEX_WORKER_TOKEN.")
    if not shutil.which("codex"):
        parser.error("Install and sign in to the Codex CLI on this PC.")
    try:
        run(url.netloc, token)
    except KeyboardInterrupt:
        print("Codex menu worker stopped.", flush=True)


if __name__ == "__main__":
    main()
