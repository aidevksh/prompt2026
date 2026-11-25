"""Build the ordered stop index from the Seoul Metro public CSV downloads."""

import argparse
from collections import defaultdict
import csv
import gzip
import json
from pathlib import Path
import re


TIMETABLE_URL = "https://www.data.go.kr/data/15098251/fileData.do"
STATION_NAMES_URL = "https://www.data.go.kr/data/15044232/fileData.do"
TRAIN_COLUMNS = ("호선", "주중주말", "방향", "급행여부", "열차코드", "출발역", "도착역")
STOP_COLUMNS = ("역사코드", "역사명", "열차도착시간", "열차출발시간")


def subway_line(value):
    match = re.fullmatch(r"0?([1-9])(?:호선)?", value.strip())
    return match[1] if match else ""


def time_in_service_day(value):
    match = re.fullmatch(r"(\d{1,2}):([0-5]\d):([0-5]\d)", value)
    if match is None:
        return None
    hours, minutes, seconds = map(int, match.groups())
    # 서울교통공사 표준은 익일 00:00을 24:00으로 제공한다.
    return (hours * 60 + minutes) * 60 + seconds


def base_station_name(name):
    return re.split(r"[（(]", name, maxsplit=1)[0].strip()


def english_names(path):
    if path is None:
        return {}
    aliases = defaultdict(set)
    with path.open(encoding="utf-8-sig", newline="") as source:
        rows = csv.DictReader(source)
        if not {"호선", "한글", "영문"} <= set(rows.fieldnames or []):
            raise ValueError("Invalid Seoul Metro station names CSV header")
        for row in rows:
            line = subway_line(row["호선"])
            name = base_station_name(row["한글"])
            english = row["영문"].strip()
            if line and name and english:
                aliases[(line, name)].add(english)
    return {key: next(iter(names)) for key, names in aliases.items() if len(names) == 1}


def trip_patterns(csv_path, aliases):
    trips = defaultdict(set)
    incomplete = set()
    with csv_path.open(encoding="cp949", newline="") as source:
        rows = csv.DictReader(source)
        if not set(TRAIN_COLUMNS + STOP_COLUMNS) <= set(rows.fieldnames or []):
            raise ValueError("Invalid Seoul Metro timetable CSV header")
        for row in rows:
            line = subway_line(row["호선"])
            if not line:
                continue
            key = (line, *(row[field].strip() for field in TRAIN_COLUMNS[1:]))
            code, name, arrival, departure = (row[field].strip() for field in STOP_COLUMNS)
            when = time_in_service_day(arrival or departure)
            if not code or not name or when is None:
                incomplete.add(key)
                continue
            trips[key].add((when, code, name))

    lines = defaultdict(set)
    for key, points in trips.items():
        if key in incomplete or len(points) < 2 or len({point[0] for point in points}) != len(points):
            continue
        line = key[0]
        stops = tuple((name, None, None, aliases.get((line, base_station_name(name)), "")) for _, _, name in sorted(points))
        lines[line].add(stops)
    if not lines:
        raise ValueError("No timetable stop sequences compiled")
    return {line: sorted(patterns) for line, patterns in sorted(lines.items())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("timetable", type=Path, help="Official CP949 timetable CSV")
    parser.add_argument("output", type=Path, help="Output JSON gzip path")
    parser.add_argument("--published", default="2026-09-01", help="Timetable snapshot date (YYYY-MM-DD)")
    parser.add_argument("--station-names", type=Path, help="Official UTF-8 multilingual station names CSV")
    args = parser.parse_args()
    data = {
        "sourceUrl": TIMETABLE_URL,
        "published": args.published,
        "lines": trip_patterns(args.timetable, english_names(args.station_names)),
    }
    if args.station_names:
        data["stationNamesSourceUrl"] = STATION_NAMES_URL
    content = json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(gzip.compress(content.encode("utf-8"), mtime=0))


if __name__ == "__main__":
    main()
