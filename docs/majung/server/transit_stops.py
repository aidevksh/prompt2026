"""Match route legs to published Seoul transit stop sequences."""

import gzip
import json
import math
import re
import unicodedata
from functools import lru_cache
from pathlib import Path


DATA = Path(__file__).with_name("data")
FILES = {
    "seoul_bus": "seoul_bus_stops.json.gz",
    "seoul_subway": "seoul_subway_stops.json.gz",
}
SUBWAY_VEHICLES = {"SUBWAY", "METRO_RAIL", "RAIL", "HEAVY_RAIL", "COMMUTER_TRAIN"}


@lru_cache(maxsize=len(FILES))
def patterns(source):
    try:
        with gzip.open(DATA / FILES[source], "rt", encoding="utf-8") as file:
            return json.load(file)["lines"]
    except (OSError, UnicodeError, ValueError, KeyError):
        return {}


def normalized(text):
    return unicodedata.normalize("NFKC", text).casefold().strip() if isinstance(text, str) else ""


def route_key(line, source):
    line = re.sub(r"\s+", "", normalized(line))
    if source == "seoul_bus":
        line = re.sub(r"^(?:(?:seoul)?(?:city|blue|green)?bus|서울시내버스|시내버스|버스|간선버스|지선버스|순환버스|심야버스|광역버스)", "", line)
        return re.sub(r"(?:번버스|번)$", "", line)
    match = re.fullmatch(
        r"(?:(?:seoul)?(?:metropolitan)?(?:subway|metro)?line|(?:서울|수도권)?(?:지하철|도시철도|전철)?)"
        r"0?([1-9])(?:호선)?(?:급행|완행|express|local)?", line.replace("(", "").replace(")", ""),
    )
    return match.group(1) if match else ""


def line_patterns(source, line):
    lines = patterns(source)
    if source != "seoul_bus" or line in lines:
        return lines.get(line, ())
    if re.fullmatch(r"\d+[a-z]", line):
        # Seoul publishes a branch as 110A고려대 while Routes can return 110A.
        labels = (label for label in lines if label.startswith(line) and
                  re.fullmatch(r"[가-힣]+", label[len(line):]))
    else:
        labels = (line + suffix for suffix in ("출근", "퇴근", "대", "소"))
    return tuple(trip for label in labels for trip in lines.get(label, ()))


def name_keys(text, subway):
    name = normalized(text)
    candidates = [name, name.split("(", 1)[0]]
    if subway:
        # Match official spellings like Jongno 5(o)ga to Jongno 5-ga.
        plain = re.sub(r"(?<=[0-9])\s*\([a-z]{1,4}\)(?=\s*-?\s*ga\b)", "", name)
        candidates.extend((plain, plain.split("(", 1)[0]))
    keys = {re.sub(r"[\W_]+", "", item) for item in candidates}
    if subway:
        keys |= {re.sub(r"(?:station|역)$", "", key) for key in keys}
    return keys - {""}


def is_seoul_metro(location):
    return not location or (36.68 <= location[0] <= 38 and 126.25 <= location[1] <= 127.95)


def stop_matches(stop, names, location, subway):
    name, latitude, longitude, *alias = stop
    same_name = not names.isdisjoint(name_keys(name, subway) | name_keys(alias[0] if alias else "", subway))
    if subway or not location or latitude is None or longitude is None:
        return same_name
    # In Seoul, one degree is about 111 km north–south and 88 km east–west.
    distance = math.hypot((latitude - location[0]) * 111_000, (longitude - location[1]) * 88_000)
    return distance <= (120 if same_name else 55)


def intermediate_stops(ride):
    count = ride["stopCount"]
    if count is None or count < 1:
        return {}
    vehicle = ride["vehicle"]
    subway = vehicle in SUBWAY_VEHICLES
    if not subway and vehicle not in {"BUS", "TROLLEYBUS"}:
        return {}
    source = "seoul_subway" if subway else "seoul_bus"
    origin, destination = ride["fromLocation"], ride["toLocation"]
    if not is_seoul_metro(origin) or not is_seoul_metro(destination):
        return {}
    line = route_key(ride["line"], source)
    if not line:
        return {}
    origin_names, destination_names = name_keys(ride["from"], subway), name_keys(ride["to"], subway)
    selected = None
    boarding_aliases, alighting_aliases = set(), set()
    for trip in line_patterns(source, line):
        for index, board in enumerate(trip[:-count]):
            if not stop_matches(board, origin_names, origin, subway):
                continue
            end = index + count
            alight = trip[end]
            if not stop_matches(alight, destination_names, destination, subway):
                continue
            stops = [(row[0], row[3] if len(row) > 3 else "") for row in trip[index + 1:end]]
            match = (board[0], alight[0], stops)
            if selected is not None and selected != match:
                return {}
            selected = match
            if len(board) > 3 and board[3]:
                boarding_aliases.add(board[3])
            if len(alight) > 3 and alight[3]:
                alighting_aliases.add(alight[3])
    if selected is None:
        return {}
    boarding, alighting, stops = selected
    return {
        "stopSource": source,
        "fromKorean": boarding,
        "toKorean": alighting,
        **({"fromEnglish": next(iter(boarding_aliases))} if len(boarding_aliases) == 1 else {}),
        **({"toEnglish": next(iter(alighting_aliases))} if len(alighting_aliases) == 1 else {}),
        "intermediateStops": [{"name": name, **({"englishName": alias} if alias else {})} for name, alias in stops],
    }
