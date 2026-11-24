"""Small live data sample for the Seoul Museum of History planner card."""
import json
import os
import re
import subprocess
import tempfile
from datetime import date, datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from threading import Event, Lock, Thread
from urllib.request import Request, urlopen

GUIDE = "https://museum.seoul.go.kr/www/guide/vis/infomation.jsp?sso=ok"
BOARD = "https://museum.seoul.go.kr/www/board/NR_boardList.do?bbsCd=1014&sso=ok"
WEEK = 7 * 24 * 3600
snapshot_lock = Lock()
snapshot = None
started = False


def fetch_page(url):
    request = Request(url, headers={"User-Agent": "MajungTravelPrototype/1.0"})
    try:
        with urlopen(request, timeout=3) as response:
            return response.read(2_000_000).decode(response.headers.get_content_charset() or "utf-8")
    except OSError:
        # Some system TLS providers can reach this site when Python's cannot.
        result = subprocess.run(["curl", "--fail", "--silent", "--location", "--max-time", "3",
                                 "--max-filesize", "2000000", url], capture_output=True)
        if result.returncode:
            raise OSError("Museum source unavailable")
        return result.stdout.decode("utf-8")


class MuseumPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.name = ""
        self.address = ""
        self.notices = []
        self.capture = ""
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag == "title" or (tag == "a" and "jsViewAction('1014'" in dict(attrs).get("onclick", "")):
            self.capture = tag
            self.parts = []

    def handle_data(self, text):
        if self.capture:
            self.parts.append(text)
        address = re.search(r"(서울특별시\s+종로구\s+새문안로\s+\d+(?:-\d+)?)\s+서울역사박물관", text)
        if address:
            self.address = " ".join(address[1].split())

    def handle_endtag(self, tag):
        if not self.capture or self.capture != tag:
            return
        text = " ".join(" ".join(self.parts).split())
        if tag == "title":
            self.name = text.rsplit("|", 1)[-1].strip()
        elif text:
            self.notices.append(text)
        self.capture = ""


def page_at(url):
    parsed = MuseumPage()
    parsed.feed(fetch_page(url))
    return parsed


def cache_file():
    return Path(tempfile.gettempdir()) / f"majung-planner-{os.getuid() if hasattr(os, 'getuid') else 'local'}" / "museum.json"


def read_snapshot():
    try:
        value = json.loads(cache_file().read_text(encoding="utf-8"))
        if value["source"] == GUIDE and value["name"] and value["address"]:
            stamp = datetime.fromisoformat(value["fetchedAt"])
            if stamp.tzinfo and stamp <= datetime.now(timezone.utc):
                return value
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None


def collect_basics():
    page = page_at(GUIDE)
    if page.name != "서울역사박물관" or not page.address:
        raise ValueError("Official name or street address unavailable")
    value = {"name": page.name, "address": page.address, "source": GUIDE,
             "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    path = cache_file()
    path.parent.mkdir(mode=0o700, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as pending:
        json.dump(value, pending, ensure_ascii=False)
    os.replace(pending.name, path)
    return value


def catalog_loop():
    global snapshot
    while True:
        with snapshot_lock:
            value = snapshot
        retry = 300
        try:
            age = WEEK if not value else (datetime.now(timezone.utc) - datetime.fromisoformat(value["fetchedAt"])).total_seconds()
            if age >= WEEK:
                value = collect_basics()
                with snapshot_lock:
                    snapshot = value
                age = 0
            retry = max(1, WEEK - age)
        except (OSError, ValueError):
            pass
        Event().wait(retry)


def start_catalog():
    global started, snapshot
    with snapshot_lock:
        if started:
            return
        started = True
        snapshot = read_snapshot()
    Thread(target=catalog_loop, name="planner-place-catalog", daemon=True).start()


# A dated whole-building closure is actionable. A branch, service or room notice
# can never close the main museum. Ambiguous main-building notices remain unknown.
closure = re.compile(r"^(?:\[공지\]\s*)?[\[(]?서울역사박물관(?:\s*본관)?[\])]?\s*(?:전체\s*)?(?:임시\s*)?휴관(?:일|\s|안내|\(|$)")
specific_date = re.compile(r"(?<!\d)(20\d\d)\s*[.년/-]\s*(\d{1,2})\s*[.월/-]\s*(\d{1,2})(?=[.일)\s]|$)")


def notice_status(titles, visit_date):
    if not titles:
        return "unknown"
    undecided = False
    for title in titles:
        if not closure.search(title):
            if "휴관" in title and ("본관" in title or title.startswith("서울역사박물관")):
                undecided = True
            continue
        dates = specific_date.findall(title)
        if len(dates) != 1 or re.search(r"(?:부터|까지|연장|취소|정정|종료|재개|변경|일부|전시실|~|～|…|\.\.\.)", title):
            undecided = True
            continue
        try:
            if date(*(int(v) for v in dates[0])) == visit_date:
                return "closed"
        except ValueError:
            undecided = True
    return "unknown" if undecided else "no_match"


def evidence(day):
    try:
        visit_date = date.fromisoformat(day)
    except (TypeError, ValueError):
        return {"error": "invalid_date"}
    with snapshot_lock:
        base = snapshot
    status, checked = "unknown", None
    try:
        board = page_at(BOARD)
        if board.notices:
            checked = datetime.now(timezone.utc).isoformat(timespec="seconds")
            status = notice_status(board.notices, visit_date)
    except (ValueError, OSError):
        pass
    return {"id": "history", "base": base, "closedIds": ["history"] if status == "closed" else [],
            "notices": {"status": status, "checkedAt": checked, "source": BOARD}}
