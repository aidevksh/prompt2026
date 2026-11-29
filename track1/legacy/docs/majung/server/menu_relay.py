"""One expiring menu request at a time for an authenticated Codex worker."""

from dataclasses import dataclass
from hashlib import sha256
from hmac import compare_digest
from secrets import token_hex
from threading import Condition
from time import monotonic


@dataclass
class MenuJob:
    id: str
    language: str
    image: str
    claimed: bool = False
    done: bool = False
    result: dict | None = None


class CodexMenuRelay:
    poll_seconds = 18
    wait_seconds = 85
    reconnect_seconds = 8

    def __init__(self, verifier):
        self.verifier = verifier
        self.condition = Condition()
        self.last_poll = float("-inf")
        self.waiting = False
        self.job = None

    def authorized(self, authorization):
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() != "bearer" or not 32 <= len(token) <= 128 or not token.isascii():
            return False
        return compare_digest(sha256(token.encode("ascii")).hexdigest(), self.verifier)

    def online(self):
        with self.condition:
            return self.waiting or monotonic() - self.last_poll < self.reconnect_seconds or bool(self.job and self.job.claimed)

    def submit(self, image, language):
        with self.condition:
            if self.job is not None:
                return 429, {"error": "photo_analysis_busy"}
            if not self.online():
                return 503, {"error": "codex_worker_offline"}
            deadline = monotonic() + self.wait_seconds
            job = self.job = MenuJob(token_hex(16), language, image)
            self.condition.notify_all()
            try:
                if not self.condition.wait_for(lambda: job.claimed, timeout=self.reconnect_seconds):
                    return 503, {"error": "codex_worker_offline"}
                self.condition.wait_for(lambda: job.done, timeout=max(0, deadline - monotonic()))
                if job.result is None:
                    return 503, {"error": "codex_menu_unavailable"}
                return 200, job.result
            finally:
                self.job = None

    def next_job(self):
        with self.condition:
            if self.waiting:
                return 409, {"error": "worker_already_polling"}
            self.waiting = True
            try:
                if not self.condition.wait_for(lambda: self.job is not None and not self.job.claimed, timeout=self.poll_seconds):
                    return 200, {}
                job = self.job
                job.claimed = True
                image, job.image = job.image, ""
                self.condition.notify_all()
                return 200, {"id": job.id, "image": image, "lang": job.language}
            finally:
                self.waiting = False
                self.last_poll = monotonic()

    def complete(self, job_id, result):
        with self.condition:
            job = self.job
            if job is None or job.id != job_id or not job.claimed or job.done:
                return 409, {"error": "job_expired"}
            job.done, job.result = True, result
            self.condition.notify_all()
            return 200, {}
