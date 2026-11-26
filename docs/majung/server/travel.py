"""Normalize weather and route data before presenting it to the traveler."""

import json
import math
import os
import re
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from itertools import groupby
from threading import Lock
from time import monotonic
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlencode
from urllib.request import Request, urlopen

from .transit_stops import intermediate_stops


KST = timezone(timedelta(hours=9))
SEOUL = (37.57, 126.98)
KMA_URL = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst"
OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_CUSTOMER_URL = "https://customer-api.open-meteo.com/v1/forecast"
ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes"
ROUTE_FIELDS = ",".join((
    "routes.duration", "routes.warnings", "routes.travelAdvisory.transitFare",
    "routes.polyline.encodedPolyline",
    "routes.legs.startLocation.latLng", "routes.legs.endLocation.latLng",
    "routes.legs.steps.travelMode", "routes.legs.steps.staticDuration",
    "routes.legs.steps.polyline.encodedPolyline",
    "routes.legs.steps.navigationInstruction.instructions",
    "routes.legs.steps.transitDetails.stopDetails",
    "routes.legs.steps.transitDetails.stopCount",
    "routes.legs.steps.transitDetails.headsign",
    "routes.legs.steps.transitDetails.transitLine.name",
    "routes.legs.steps.transitDetails.transitLine.nameShort",
    "routes.legs.steps.transitDetails.transitLine.vehicle.type",
    "routes.legs.steps.transitDetails.transitLine.agencies.name",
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
    }, timeout=6)["response"]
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


def open_meteo_forecast(params):
    key = os.getenv("MAJUNG_OPEN_METEO_API_KEY", "").strip()
    if key:
        return request_json(OPEN_METEO_CUSTOMER_URL, params={**params, "apikey": key}, timeout=6)
    return request_json(OPEN_METEO_URL, params=params, timeout=6)


def ecmwf_forecast(lat, lon):
    hourly = open_meteo_forecast({
        "latitude": lat, "longitude": lon, "timezone": "Asia/Seoul", "forecast_days": 5,
        "hourly": "temperature_2m,precipitation,precipitation_probability,weather_code", "models": "ecmwf_ifs025",
    })["hourly"]
    times = hourly["time"]
    temperatures = hourly["temperature_2m"]
    precipitations = hourly.get("precipitation", [None] * len(times))
    probabilities = hourly.get("precipitation_probability", [None] * len(times))
    codes = hourly.get("weather_code", [None] * len(times))
    slots = {}
    for at, temp, rain, chance, code in zip(times, temperatures, precipitations, probabilities, codes, strict=True):
        temperature = number(temp, -90, 70)
        if temperature is not None:
            slots[at] = {"temperature": temperature, "condition": ecmwf_condition(code),
                         "rainChance": number(chance, 0, 100), "rainMm": number(rain, 0, 1000)}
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


def kma_cache_key(lat, lon, now):
    return ("kma", *kma_grid(lat, lon), kma_base(now))


def city_forecast(now=None):
    now = now or datetime.now(KST)
    key = os.getenv("MAJUNG_KMA_SERVICE_KEY", "").strip()
    latitude, longitude = SEOUL
    open_meteo_error = None
    try:
        forecast = open_meteo_forecast({
            "latitude": latitude, "longitude": longitude, "timezone": "Asia/Seoul",
            "hourly": "temperature_2m,precipitation,precipitation_probability,weather_code",
            "models": "ecmwf_ifs025,best_match", "forecast_days": 2,
        })
        times = forecast["hourly"]["time"]
        if not isinstance(times, list) or not times:
            raise ValueError("forecast hours unavailable")
    except PROVIDER_ERRORS as error:
        if not key:
            raise
        open_meteo_error = error
        midnight = now.replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=None)
        times = [(midnight + timedelta(hours=hour)).isoformat(timespec="minutes") for hour in range(48)]
        forecast = {"timezone": "Asia/Seoul", "utc_offset_seconds": 32400, "hourly": {"time": times}}

    slots, issued, stale = {}, None, False
    if key:
        try:
            (slots, issued, _), stale = cached_forecast(kma_cache_key(latitude, longitude, now),
                                                       lambda: kma_forecast(latitude, longitude, now, key))
        except PROVIDER_ERRORS:
            if open_meteo_error:
                raise open_meteo_error from None
    forecast["hourly"]["temperature_2m_kma_seamless"] = [slots.get(hour, {}).get("temperature") for hour in times]
    forecast["hourly"]["precipitation_kma_seamless"] = [slots.get(hour, {}).get("rainMm") for hour in times]
    forecast["hourly"]["precipitation_probability_kma_seamless"] = [slots.get(hour, {}).get("rainChance") for hour in times]
    forecast["hourly"]["condition_kma_seamless"] = [slots.get(hour, {}).get("condition") for hour in times]
    if issued:
        forecast["kma"] = {"source": "kma", "issuedAt": issued, "stale": stale}
    return forecast


def weather_for(lat, lon, at, now=None):
    now = now or datetime.now(KST)
    start = (at or now).replace(minute=0, second=0, microsecond=0)
    hour = start.isoformat(timespec="minutes")[:16]
    if at and (at.date() < now.date() or at.date() >= now.date() + timedelta(days=5)):
        return {"status": "outside_window", "at": hour}
    key = os.getenv("MAJUNG_KMA_SERVICE_KEY", "").strip()
    providers = []
    if key and 33 <= lat <= 39 and 124 <= lon <= 132:
        providers.append((kma_cache_key(lat, lon, now), lambda: kma_forecast(lat, lon, now, key)))
    approx_lat, approx_lon = round(lat, 2), round(lon, 2)
    providers.append((("ecmwf", approx_lat, approx_lon), lambda: ecmwf_forecast(approx_lat, approx_lon)))
    stale_result = None
    available = False
    for cache_key, load in providers:
        try:
            (slots, issued, checked), stale = cached_forecast(cache_key, load)
        except PROVIDER_ERRORS:
            continue
        available = True
        sample = slots.get(hour)
        if sample is not None:
            upcoming = [(start + timedelta(hours=offset)).isoformat(timespec="minutes")[:16] for offset in range(1, 4)]
            result = {"status": "ok", "source": cache_key[0], "at": hour, "issuedAt": issued,
                      "checkedAt": checked, "stale": stale, **sample,
                      "hours": [{"at": next_hour, **slots[next_hour]} for next_hour in upcoming if next_hour in slots]}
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


def route_timestamp(value):
    if value is None:
        return None
    return value.isoformat(timespec="auto" if value.second or value.microsecond else "minutes")


def location_of(location):
    point = location.get("latLng") if isinstance(location, dict) else None
    if not isinstance(point, dict):
        return None
    try:
        return list(coordinates(point.get("latitude"), point.get("longitude")))
    except ValueError:
        return None


def encoded_polyline(route_or_step):
    polyline = route_or_step.get("polyline")
    encoded = polyline.get("encodedPolyline") if isinstance(polyline, dict) else None
    if isinstance(encoded, str) and 2 <= len(encoded) <= 65536 and re.fullmatch(r"[?-~]+", encoded):
        return encoded
    return None


def traveler_steps(steps, ride_count):
    ordered = []
    ride_index = 0
    for mode, group in groupby(steps, key=lambda step: step.get("travelMode")):
        if mode == "TRANSIT":
            for _ in group:
                if ride_index >= ride_count:
                    return ordered
                ordered.append({"mode": "ride", "rideIndex": ride_index})
                ride_index += 1
        elif mode == "WALK":
            walks = list(group)
            durations = [seconds(step.get("staticDuration")) for step in walks]
            minutes = math.ceil(sum(durations) / 60) if all(value is not None for value in durations) else None
            segment = {"mode": "walk", "minutes": minutes}
            polylines = [encoded_polyline(step) for step in walks]
            if all(polylines):
                segment["polylines"] = polylines
            instructions = []
            for step in walks:
                navigation = step.get("navigationInstruction")
                instruction = navigation.get("instructions") if isinstance(navigation, dict) else None
                if isinstance(instruction, str) and instruction.strip():
                    instructions.append(instruction.strip()[:240])
            if instructions:
                if len(walks) == 1:
                    segment["instruction"] = instructions[0]
                else:
                    segment["instructions"] = instructions
            ordered.append(segment)
    return ordered


def normalize_route(route, target):
    if not isinstance(route, dict):
        return None
    duration = seconds(route.get("duration"))
    legs = route.get("legs", [])
    if duration is None or not legs:
        return None
    steps = [step for leg in legs for step in leg.get("steps", [])]
    if not steps:
        return None
    walking = [seconds(step.get("staticDuration")) for step in steps if step.get("travelMode") == "WALK"]
    rides = []
    operators = {}
    depart, arrive = None, None
    transfer_count = sum(step.get("travelMode") == "TRANSIT" for step in steps)
    for index, step in enumerate(steps):
        if step.get("travelMode") != "TRANSIT":
            continue
        details = step.get("transitDetails", {})
        stops = details.get("stopDetails", {})
        boarding = stops.get("departureStop", {})
        alighting = stops.get("arrivalStop", {})
        board_at = route_time(stops.get("departureTime"))
        alight_at = route_time(stops.get("arrivalTime"))
        stop_count = details.get("stopCount")
        line = details.get("transitLine", {})
        for agency in line.get("agencies", []):
            name = agency.get("name")
            if isinstance(name, str) and name.strip():
                operators[name.strip()] = None
        ride = {
            "line": str(line.get("nameShort") or line.get("name") or "")[:80],
            "vehicle": line.get("vehicle", {}).get("type", ""),
            "headsign": str(details.get("headsign") or "")[:100],
            "from": str(boarding.get("name") or "")[:100],
            "to": str(alighting.get("name") or "")[:100],
            "fromLocation": location_of(boarding.get("location")),
            "toLocation": location_of(alighting.get("location")),
            "boardAt": route_timestamp(board_at),
            "alightAt": route_timestamp(alight_at),
            "stopCount": stop_count if type(stop_count) is int and stop_count > 0 else None,
        }
        rides.append(ride)
        if len(rides) == 1:
            before = [seconds(item.get("staticDuration")) for item in steps[:index]]
            if board_at and all(value is not None for value in before):
                depart = board_at - timedelta(seconds=sum(before))
        if len(rides) == transfer_count:
            after = [seconds(item.get("staticDuration")) for item in steps[index + 1:]]
            if alight_at and all(value is not None for value in after):
                arrive = alight_at + timedelta(seconds=sum(after))
    timed = bool(depart and arrive and depart < arrive)
    if not timed and target:
        arrive = target
        depart = target - timedelta(seconds=duration)
    elif not timed:
        if depart and not arrive:
            arrive = depart + timedelta(seconds=duration)
        elif arrive and not depart:
            depart = arrive - timedelta(seconds=duration)
        else:
            depart = arrive = None
    fare = route.get("travelAdvisory", {}).get("transitFare", {})
    fare_won = None
    if fare.get("currencyCode") == "KRW" and not fare.get("nanos"):
        units = number(fare.get("units", 0), 0, 99_999_999)
        if units is not None and units.is_integer():
            fare_won = int(units)
    warnings = route.get("warnings", [])
    if not isinstance(warnings, list):
        warnings = []
    normalized = {
        "minutes": math.ceil(duration / 60),
        "walkMinutes": math.ceil(sum(walking) / 60) if all(value is not None for value in walking) else None,
        "transfers": max(0, transfer_count - 1), "fareKrw": fare_won, "rides": rides[:8],
        "steps": traveler_steps(steps, min(8, len(rides))),
        "departure": route_timestamp(depart), "arrival": route_timestamp(arrive), "timed": timed,
        "warnings": [warning.strip() for warning in warnings if isinstance(warning, str) and warning.strip()],
        "operators": list(operators),
        "origin": location_of(legs[0].get("startLocation", {})),
        "destination": location_of(legs[-1].get("endLocation", {})),
    }
    polyline = encoded_polyline(route)
    if polyline:
        normalized["polyline"] = polyline
    return normalized


def google_routes_error(error):
    with error:
        if error.code == 400:
            try:
                details = json.loads(error.read(8192))["error"]["details"]
                if any(detail.get("reason") == "API_KEY_INVALID" for detail in details):
                    return "credentials"
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                pass
    return {401: "credentials", 403: "credentials", 429: "rate_limit"}.get(error.code, "provider_error")


def transit_for(data, language, now=None):
    origin, destination = waypoint(data.get("from")), waypoint(data.get("to"))
    arrival_input = data.get("arrival", "")
    departure_input = data.get("departure", "")
    if not isinstance(arrival_input, str) or not isinstance(departure_input, str) or (arrival_input and departure_input):
        raise ValueError("invalid travel time")
    arrival = korea_datetime(arrival_input) if arrival_input else None
    departure = korea_datetime(departure_input) if departure_input else None
    buffer = data.get("buffer", 15)
    if type(buffer) is not int or not 0 <= buffer <= 60 or origin == destination:
        raise ValueError("invalid route options")
    target = arrival - timedelta(minutes=buffer) if arrival else None
    now = now or datetime.now(KST)
    requested = target or departure
    if requested and not now < requested <= now + timedelta(days=100):
        return {"status": "outside_window"}
    key = os.getenv("MAJUNG_GOOGLE_ROUTES_KEY", "").strip()
    if not key:
        return {"status": "unconfigured"}
    payload = {"origin": origin, "destination": destination, "travelMode": "TRANSIT", "computeAlternativeRoutes": True,
               "languageCode": {"tl": "fil", "zh": "zh-CN"}.get(language, language), "regionCode": "KR"}
    # With neither time supplied, Google plans departure at request time.
    if target:
        payload["arrivalTime"] = target.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    if departure:
        payload["departureTime"] = departure.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")

    try:
        response = request_json(ROUTES_URL, payload=payload,
                                headers={"Content-Type": "application/json", "X-Goog-Api-Key": key,
                                         "X-Goog-FieldMask": ROUTE_FIELDS}, timeout=10)
    except HTTPError as error:
        return {"status": "unavailable", "reason": google_routes_error(error)}
    except PROVIDER_ERRORS:
        return {"status": "unavailable", "reason": "provider_error"}
    raw_routes = response.get("routes", []) if isinstance(response, dict) and "error" not in response else None
    if not isinstance(raw_routes, list):
        return {"status": "unavailable", "reason": "provider_error"}
    routes = []
    has_normalized_route = False
    for raw_route in raw_routes:
        try:
            route = normalize_route(raw_route, target)
        except (AttributeError, TypeError, ValueError):
            continue
        if route is None:
            continue
        has_normalized_route = True
        if target and route["timed"] and route_time(route["arrival"]) > target:
            continue
        if departure and (not route["timed"] or route_time(route["departure"]) < departure):
            continue
        if route not in routes:
            routes.append(route)
    if raw_routes and not has_normalized_route:
        return {"status": "unavailable", "reason": "provider_error"}
    if not routes:
        return {"status": "no_route"}
    routes.sort(key=lambda row: (route_time(row["arrival"]).timestamp() if not target and row["timed"] else math.inf,
                                 row["minutes"], row["transfers"],
                                 row["walkMinutes"] if row["walkMinutes"] is not None else math.inf))
    for route in routes:
        for ride in route["rides"]:
            ride.update(intermediate_stops(ride))
    return {"status": "ok", "provider": "google_routes", "routes": routes}
