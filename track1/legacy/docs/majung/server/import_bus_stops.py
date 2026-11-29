"""Convert Seoul's OA-1095 stop-order XLSX into the Majung bus snapshot.

Download the dated workbook at SOURCE_URL, then run this file with its path,
data date (--as-of), and publication date (--published).
"""

import argparse
import gzip
import json
import unicodedata
from collections import defaultdict
from datetime import date
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile


SOURCE_URL = "https://data.seoul.go.kr/dataList/OA-1095/L/1/datasetView.do"
OUTPUT_PATH = Path(__file__).with_name("data") / "seoul_bus_stops.json.gz"
XML = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
HEADERS = ("ROUTE_ID", "노선명", "순번", "NODE_ID", "ARS_ID", "정류소명", "X좌표", "Y좌표")


def workbook_rows(path):
    with ZipFile(path) as workbook:
        strings_root = ElementTree.fromstring(workbook.read("xl/sharedStrings.xml"))
        strings = ["".join(value.text or "" for value in item.iter(f"{XML}t")) for item in strings_root]
        with workbook.open("xl/worksheets/sheet1.xml") as sheet:
            for _, row in ElementTree.iterparse(sheet, events=("end",)):
                if row.tag != f"{XML}row":
                    continue
                cells = {}
                for cell in row.findall(f"{XML}c"):
                    column = cell.attrib["r"].rstrip("0123456789")
                    value = cell.findtext(f"{XML}v")
                    if cell.get("t") == "s" and value is not None:
                        value = strings[int(value)]
                    cells[column] = value
                yield tuple(cells.get(column) for column in "ABCDEFGH")
                row.clear()


def snapshot(workbook, as_of, published):
    rows = workbook_rows(workbook)
    if next(rows, ()) != HEADERS:
        raise ValueError("unexpected Seoul bus workbook columns")

    by_id = defaultdict(list)
    for route_id, label, sequence, _, _, name, longitude, latitude in rows:
        if not any((route_id, label, sequence, name)):
            continue
        if not all((route_id, label, sequence, name)):
            raise ValueError(f"incomplete stop for route {route_id}")
        order = int(sequence)
        if order < 1:
            raise ValueError(f"invalid stop order for route {route_id}")
        name = name.strip()
        key = "".join(unicodedata.normalize("NFKC", label).casefold().split())
        if not name or not key:
            raise ValueError(f"empty stop or label for route {route_id}")
        stop = [name, None, None]
        if latitude and longitude:
            lat, lon = float(latitude), float(longitude)
            if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                raise ValueError(f"invalid coordinates for route {route_id}")
            stop[1:] = [round(lat, 6), round(lon, 6)]
        by_id[route_id].append((order, key, stop))

    lines = defaultdict(list)
    for route_id, entries in sorted(by_id.items()):
        if len({order for order, _, _ in entries}) != len(entries):
            raise ValueError(f"duplicate stop order for route {route_id}")
        if len({key for _, key, _ in entries}) != 1:
            raise ValueError(f"multiple labels for route {route_id}")
        # Keep repeated stops in the published order. A gap cannot establish a
        # complete list between the stops on either side, so split at that gap.
        variant = []
        previous_order = None
        for order, key, stop in sorted(entries):
            if previous_order is not None and order != previous_order + 1:
                lines[key].append(variant)
                variant = []
            variant.append(stop)
            previous_order = order
        lines[key].append(variant)
    if not lines:
        raise ValueError("no Seoul bus routes found")
    return {"sourceUrl": SOURCE_URL, "asOf": as_of.isoformat(), "published": published.isoformat(), "lines": lines}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    parser.add_argument("--as-of", required=True, type=date.fromisoformat)
    parser.add_argument("--published", required=True, type=date.fromisoformat)
    parser.add_argument("--output", type=Path, default=OUTPUT_PATH)
    args = parser.parse_args()
    data = snapshot(args.workbook, args.as_of, args.published)
    packed = json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(gzip.compress(packed, mtime=0))


if __name__ == "__main__":
    main()
