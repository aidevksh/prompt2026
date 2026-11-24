"""Normalize weather and route data before presenting it to the traveler."""

import json
import math
import os
import re
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Lock
from time import monotonic
from urllib.error import URLError
from urllib.parse import unquote, urlencode
from urllib.request import Request, urlopen


KST = timezone(timedelta(hours=9))
SEOUL = (37.57, 126.98)
KMA_URL = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst"
ECMWF_URL = "https://api.open-meteo.com/v1/forecast"
ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes"
ROUTE_FIELDS = ",".join((
    "routes.duration", "routes.travelAdvisory.transitFare",
    "routes.legs.startLocation.latLng", "routes.legs.endLocation.latLng",
    "routes.legs.steps.travelMode", "routes.legs.steps.staticDuration",
    "routes.legs.steps.transitDetails.stopDetails",
    "routes.legs.steps.transitDetails.headsign",
    "routes.legs.steps.transitDetails.transitLine.name",
    "routes.legs.steps.transitDetails.transitLine.nameShort",
    "routes.legs.steps.transitDetails.transitLine.vehicle.type",
))
PROVIDER_ERRORS = (URLError, TimeoutError, ValueError, KeyError, TypeError, AttributeError, OSError)
weather_cache = OrderedDict()
weather_lock = Lock()


def request_json(url, *, params=None, payload=None, headers=None, timeout=8):
    if params:
        url += "?" + urlencode(params)
    request = Request(
        url, data=json.dumps(payload).encode() if payload is not None else None,
        headers={"User-Agent": "MajungTravel/1.0", **(headers or {})},
    )
    with urlopen(request, timeout=timeout) as response:
        return json.load(response)


def number(value, low, high):
    if type(value) not in (str, int, float):
        return None
    try:
        value = float(value)
    except ValueError:
        return None
    return value if math.isfinite(value) and low <= value <= high else None


def coordinates(lat, lon):
    latitude, longitude = number(lat, -90, 90), number(lon, -180, 180)
    if latitude is None or longitude is None:
        raise ValueError("invalid coordinates")
    return latitude, longitude


def korea_datetime(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}", value):
        raise ValueError("invalid local time")
    return datetime.strptime(value, "%Y-%m-%dT%H:%M").replace(tzinfo=KST)


def kma_grid(lat, lon):
    # KMA DFS Lambert conformal conic projection, one unit per five-kilometer grid cell.
    first, second = math.radians(30), math.radians(60)
    scale = math.log(math.cos(first) / math.cos(second)) / math.log(
        math.tan(math.pi / 4 + second / 2) / math.tan(math.pi / 4 + first / 2)
    )
    factor = math.tan(math.pi / 4 + first / 2) ** scale * math.cos(first) / scale
    radius = 6371.00877 / 5
    origin = radius * factor / math.tan(math.pi / 4 + math.radians(38) / 2) ** scale
    distance = radius * factor / math.tan(math.pi / 4 + math.radians(lat) / 2) ** scale
    theta = math.radians(lon - 126) * scale
    return math.floor(distance * math.sin(theta) + 43.5), math.floor(origin - distance * math.cos(theta) + 136.5)


def kma_base(now):
    ready = now - timedelta(minutes=15)
    hours = (2, 5, 8, 11, 14, 17, 20, 23)
    if ready.hour < hours[0]:
        return (ready - timedelta(days=1)).replace(hour=23, minute=0, second=0, microsecond=0)
    return ready.replace(hour=max(hour for hour in hours if hour <= ready.hour),
                         minute=0, second=0, microsecond=0)


def kma_condition(fields):
    precipitation = {"1": "rain", "2": "sleet", "3": "snow", "4": "rain",
                     "5": "rain", "6": "sleet", "7": "snow"}
    return precipitation.get(fields.get("PTY")) or {
        "1": "clear", "3": "cloudy", "4": "overcast",
    }.get(fields.get("SKY"))


def kma_forecast(lat, lon, now, key):
    base = kma_base(now)
    x, y = kma_grid(lat, lon)
    result = request_json(KMA_URL, params={
        "serviceKey": unquote(key), "pageNo": 1, "numOfRows": 1000, "dataType": "JSON",
        "base_date": base.strftime("%Y%m%d"), "base_time": base.strftime("%H%M"),
        "nx": x, "ny": y,
    })["response"]
    if str(result["header"]["resultCode"]) not in {"0", "00"}:
        raise ValueError("KMA forecast unavailable")
    amounts = {}
    for item in result["body"]["items"]["item"]:
        category = item["category"]
        if category in {"TMP", "POP", "PTY", "SKY", "PCP"}:
            at = datetime.strptime(item["fcstDate"] + item["fcstTime"], "%Y%m%d%H%M")
            amounts.setdefault(at.isoformat(timespec="minutes"), {})[category] = str(item["fcstValue"])
    slots = {}
    for at, fields in amounts.items():
        temperature = number(fields.get("TMP"), -90, 70)
        if temperature is None:
            continue
        rain = fields.get("PCP", "")
        slots[at] = {
            "temperature": temperature, "condition": kma_condition(fields),
            "rainChance": number(fields.get("POP"), 0, 100),
            "rainMm": 0 if rain == "강수없음" else number(rain.removesuffix("mm"), 0, 1000),
        }
    return slots, base.isoformat(timespec="minutes")


def ecmwf_condition(code):
    if code in (0, 1):
        return "clear"
    if code in (2, 3):
        return "cloudy" if code == 2 else "overcast"
    if code in (45, 48):
        return "fog"
    if code in (71, 73, 75, 77, 85, 86):
        return "snow"
    if code in (95, 96, 99):
        return "storm"
    if code in (51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82):
        return "rain"
    return None


def ecmwf_forecast(lat, lon):
    hourly = request_json(ECMWF_URL, params={
        "latitude": lat, "longitude": lon, "timezone": "Asia/Seoul", "forecast_days": 5,
        "hourly": "temperature_2m,precipitation,weather_code", "models": "ecmwf_ifs025",
    })["hourly"]
    times = hourly["time"]
    temperatures = hourly["temperature_2m"]
    precipitations = hourly.get("precipitation", [None] * len(times))
    codes = hourly.get("weather_code", [None] * len(times))
    slots = {}
    for at, temp, rain, code in zip(times, temperatures, precipitations, codes, strict=True):
        temperature = number(temp, -90, 70)
        if temperature is not None:
            slots[at] = {"temperature": temperature, "condition": ecmwf_condition(code),
                         "rainChance": None, "rainMm": number(rain, 0, 1000)}
    return slots, None


def cached_forecast(cache_key, load):
    with weather_lock:
        old = weather_cache.get(cache_key)
        if old and monotonic() - old[0] < 600:
            weather_cache.move_to_end(cache_key)
            return old[1], False
    try:
        result = load()
        if not result[0]:
            raise ValueError("empty forecast")
    except PROVIDER_ERRORS:
        if old and monotonic() - old[0] < 3600:
            return old[1], True
        raise
    entry = (*result, datetime.now(KST).isoformat(timespec="minutes"))
    with weather_lock:
        weather_cache[cache_key] = (monotonic(), entry)
        weather_cache.move_to_end(cache_key)
        if len(weather_cache) > 64:
            weather_cache.popitem(last=False)
    return entry, False


def weather_for(lat, lon, at, now=None):
    now = now or datetime.now(KST)
    hour = (at or now).replace(minute=0, second=0, microsecond=0).isoformat(timespec="minutes")[:16]
    if at and (at.date() < now.date() or at.date() >= now.date() + timedelta(days=5)):
        return {"status": "outside_window", "at": hour}
    lat, lon = round(lat, 2), round(lon, 2)
    key = os.getenv("MAJUNG_KMA_SERVICE_KEY", "").strip()
    providers = []
    if key and 33 <= lat <= 39 and 124 <= lon <= 132:
        providers.append(("kma", (*kma_grid(lat, lon), kma_base(now)), lambda: kma_forecast(lat, lon, now, key)))
    providers.append(("ecmwf", (lat, lon), lambda: ecmwf_forecast(lat, lon)))
    stale_result = None
    available = False
    for source, location, load in providers:
        try:
            (slots, issued, checked), stale = cached_forecast((source, *location), load)
        except PROVIDER_ERRORS:
            continue
        available = True
        sample = slots.get(hour)
        if sample is not None:
            result = {"status": "ok", "source": source, "at": hour, "issuedAt": issued,
                      "checkedAt": checked, "stale": stale, **sample}
            if not stale:
                return result
            if stale_result is None:
                stale_result = result
    return stale_result or {"status": "outside_window" if available else "unavailable", "at": hour}


def waypoint(text):
    if not isinstance(text, str) or not 1 <= len(text.strip()) <= 120 or any(ord(c) < 32 for c in text):
        raise ValueError("invalid waypoint")
    text = text.strip()
    if re.fullmatch(r"[-+]?[0-9.]+\s*,\s*[-+]?[0-9.]+", text):
        lat, lon = coordinates(*text.split(","))
        return {"location": {"latLng": {"latitude": lat, "longitude": lon}}}
    return {"address": text}


def seconds(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]+(?:\.[0-9]+)?s", value):
        return None
    return number(value[:-1], 0, 24 * 3600)


def route_time(value):
    try:
        parsed = datetime.fromisoformat(value)
        return parsed.astimezone(KST) if parsed.tzinfo else None
    except (TypeError, ValueError):
        return None


def location_of(location):
    point = location.get("latLng", {})
    try:
        return list(coordinates(point.get("latitude"), point.get("longitude")))
    except ValueError:
        return None


def normalize_route(route, preference, target):
    duration = seconds(route.get("duration"))
    legs = route.get("legs", [])
    if duration is None or not legs:
        return None
    steps = [step for leg in legs for step in leg.get("steps", [])]
    if not steps:
        return None
    walking = [seconds(step.get("staticDuration")) for step in steps if step.get("travelMode") == "WALK"]
    rides = []
    depart, arrive = None, None
    transfer_count = sum(step.get("travelMode") == "TRANSIT" for step in steps)
    for index, step in enumerate(steps):
        if step.get("travelMode") != "TRANSIT":
            continue
        details = step.get("transitDetails", {})
        stops = details.get("stopDetails", {})
        line = details.get("transitLine", {})
        ride = {
            "line": str(line.get("nameShort") or line.get("name") or "")[:80],
            "vehicle": line.get("vehicle", {}).get("type", ""),
            "headsign": str(details.get("headsign") or "")[:100],
            "from": str(stops.get("departureStop", {}).get("name") or "")[:100],
            "to": str(stops.get("arrivalStop", {}).get("name") or "")[:100],
        }
        rides.append(ride)
        if len(rides) == 1:
            first = route_time(stops.get("departureTime"))
            before = [seconds(item.get("staticDuration")) for item in steps[:index]]
            if first and all(value is not None for value in before):
                depart = first - timedelta(seconds=sum(before))
        if len(rides) == transfer_count:
            last = route_time(stops.get("arrivalTime"))
            after = [seconds(item.get("staticDuration")) for item in steps[index + 1:]]
            if last and all(value is not None for value in after):
                arrive = last + timedelta(seconds=sum(after))
    timed = bool(depart and arrive and depart < arrive)
    if not timed:
        arrive = target
        depart = target - timedelta(seconds=duration) if target else None
    fare = route.get("travelAdvisory", {}).get("transitFare", {})
    fare_won = None
    if fare.get("currencyCode") == "KRW" and not fare.get("nanos"):
        units = number(fare.get("units", 0), 0, 99_999_999)
        if units is not None and units.is_integer():
            fare_won = int(units)
    return {
        "preference": preference, "minutes": math.ceil(duration / 60),
        "walkMinutes": math.ceil(sum(walking) / 60) if all(value is not None for value in walking) else None,
        "transfers": max(0, transfer_count - 1), "fareKrw": fare_won, "rides": rides[:8],
        "departure": depart.isoformat(timespec="minutes") if depart else None,
        "arrival": arrive.isoformat(timespec="minutes") if arrive else None, "timed": timed,
        "origin": location_of(legs[0].get("startLocation", {})),
        "destination": location_of(legs[-1].get("endLocation", {})),
    }


def transit_for(data, language, now=None):
    origin, destination = waypoint(data.get("from")), waypoint(data.get("to"))
    arrival_input = data.get("arrival", "")
    if not isinstance(arrival_input, str):
        raise ValueError("invalid arrival")
    arrival = korea_datetime(arrival_input) if arrival_input else None
    buffer = data.get("buffer", 15)
    if type(buffer) is not int or not 0 <= buffer <= 60 or origin == destination:
        raise ValueError("invalid route options")
    target = arrival - timedelta(minutes=buffer) if arrival else None
    now = now or datetime.now(KST)
    if target and not now < target <= now + timedelta(days=99):
        return {"status": "outside_window"}
    key = os.getenv("MAJUNG_GOOGLE_ROUTES_KEY", "").strip()
    if not key:
        return {"status": "unconfigured"}
    payload = {"origin": origin, "destination": destination, "travelMode": "TRANSIT",
               "languageCode": {"tl": "fil", "zh": "zh-CN"}.get(language, language), "regionCode": "KR"}
    if target:
        payload["arrivalTime"] = target.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")

    def fetch(preference):
        try:
            response = request_json(ROUTES_URL, payload={**payload, "transitPreferences": {"routingPreference": preference}},
                                    headers={"Content-Type": "application/json", "X-Goog-Api-Key": key,
                                             "X-Goog-FieldMask": ROUTE_FIELDS}, timeout=10)
            for route in response.get("routes", []):
                normalized = normalize_route(route, preference, target)
                if normalized:
                    return normalized
            return None
        except PROVIDER_ERRORS:
            return "unavailable"

    with ThreadPoolExecutor(max_workers=2) as executor:
        outcomes = list(executor.map(fetch, ("LESS_WALKING", "FEWER_TRANSFERS")))
    routes = []
    for route in outcomes:
        if not isinstance(route, dict):
            continue
        signature = {key: value for key, value in route.items() if key != "preference"}
        if not any(signature == {key: value for key, value in entry.items() if key != "preference"} for entry in routes):
            routes.append(route)
    if not routes:
        return {"status": "unavailable" if "unavailable" in outcomes else "no_route"}
    return {"status": "ok", "routes": routes, "partial": "unavailable" in outcomes}
