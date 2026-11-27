import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import transit_stops


def subway_ride(**changes):
    return {"vehicle": "SUBWAY", "line": "Seoul Metropolitan Subway Line 9 (Express)", "from": "김포공항역",
            "to": "당산역", "fromLocation": None, "toLocation": None, "stopCount": 4, **changes}


def station(name, english=""):
    return [name, None, None, english]


class TransitStopsTests(unittest.TestCase):
    def test_bundled_seoul_bus_stops_match_the_published_order(self):
        result = transit_stops.intermediate_stops({
            "vehicle": "BUS", "line": "100", "from": "Seoul Station Bus Transfer Center",
            "to": "Samgakji Station. War Memorial", "fromLocation": [37.555403, 126.972592],
            "toLocation": [37.535985, 126.974161], "stopCount": 3,
        })
        self.assertEqual(result, {"stopSource": "seoul_bus", "fromKorean": "서울역버스환승센터",
                                  "toKorean": "삼각지역.전쟁기념관", "intermediateStops": [
            {"name": "갈월동"}, {"name": "숙대입구.서울시교육청역"},
        ]})

    def test_bundled_bus_short_code_matches_its_published_branch(self):
        ride = {
            "vehicle": "BUS", "line": "110A", "from": "Jeongneung Sanjang Apartments",
            "to": "Jeongneung Market Entrance", "fromLocation": [37.616712, 127.003343],
            "toLocation": [37.608465, 127.009821], "stopCount": 4,
        }
        result = transit_stops.intermediate_stops(ride)
        self.assertEqual(result.get("stopSource"), "seoul_bus")
        self.assertEqual((result["fromKorean"], result["toKorean"]), ("정릉산장아파트", "정릉시장입구"))
        self.assertEqual([stop["name"] for stop in result["intermediateStops"]], [
            "정릉4동주민센터.경국사", "북한산보국문역2번출구", "성북청수도서관.정릉4동성당",
        ])
        self.assertEqual(transit_stops.intermediate_stops({**ride, "line": "110"}), {})
        self.assertEqual(transit_stops.intermediate_stops({**ride, "line": "110-A"}), {})
        self.assertEqual(transit_stops.intermediate_stops({**ride, "stopCount": 3}), {})

    def test_bundled_bus_stops_to_gwangjang_market(self):
        ride = {
            "vehicle": "BUS", "line": "150", "from": "Seoul Station Bus Transfer Center",
            "to": "Jongno 5-ga Station. Gwangjang Market", "fromLocation": [37.555411, 126.972926],
            "toLocation": [37.570786, 126.99906], "stopCount": 7,
        }
        result = transit_stops.intermediate_stops(ride)
        self.assertEqual(result.get("stopSource"), "seoul_bus")
        self.assertEqual((result["fromKorean"], result["toKorean"]),
                         ("서울역버스환승센터.강우규의거터", "종로5가역.광장시장"))
        self.assertEqual([stop["name"] for stop in result["intermediateStops"]], [
            "북창동.소공동주민센터건너", "청계광장.광화문역5번출구", "종로1가.종각역", "종로2가",
            "종로3가역.탑골공원", "종로4가.종묘",
        ])

    def test_bundled_subway_stops_match_the_published_order(self):
        result = transit_stops.intermediate_stops(subway_ride(**{
            "line": "4호선", "from": "서울역", "to": "이촌역", "stopCount": 4,
        }))
        self.assertEqual(result.get("stopSource"), "seoul_subway")
        self.assertEqual([item["name"] for item in result["intermediateStops"]], ["숙대입구", "삼각지", "신용산"])
        reverse = transit_stops.intermediate_stops(subway_ride(**{
            "line": "Line 4", "from": "Ichon", "to": "Seoul Station", "stopCount": 4,
        }))
        self.assertEqual([item["name"] for item in reverse["intermediateStops"]], ["신용산", "삼각지", "숙대입구"])

    def test_numbered_english_station_name_matches_official_pronunciation(self):
        ride = subway_ride(**{
            "line": "1", "from": "Seoul Station", "to": "Jongno 5-ga", "stopCount": 4,
            "fromLocation": [37.5556, 126.9724], "toLocation": [37.57097, 127.00192],
        })
        result = transit_stops.intermediate_stops(ride)
        self.assertEqual(result.get("stopSource"), "seoul_subway")
        self.assertEqual((result["fromKorean"], result["toKorean"]), ("서울역", "종로5가"))
        self.assertEqual([stop["name"] for stop in result["intermediateStops"]], ["시청", "종각", "종로3가"])
        self.assertEqual(transit_stops.intermediate_stops({**ride, "stopCount": 3}), {})

    def test_express_and_local_stop_counts_choose_the_published_sequences(self):
        board, arrive = station("김포공항", "Gimpo Airport"), station("당산", "Dangsan")
        express = [board, station("마곡나루", "Magongnaru"), station("가양", "Gayang"), station("염창", "Yeomchang"), arrive]
        local = [board, station("공항시장"), station("신방화"), express[1], station("양천향교"), express[2],
                 station("증미"), station("등촌"), express[3], station("신목동"), station("선유도"), arrive]
        with patch.object(transit_stops, "patterns", return_value={"9": [local, express, express[::-1]]}):
            express_result = transit_stops.intermediate_stops(subway_ride(**{"from": "Gimpo Airport Station", "to": "Dangsan"}))
            self.assertEqual(express_result, {"stopSource": "seoul_subway", "fromKorean": "김포공항",
                                              "fromEnglish": "Gimpo Airport", "toKorean": "당산", "toEnglish": "Dangsan", "intermediateStops": [
                {"name": "마곡나루", "englishName": "Magongnaru"}, {"name": "가양", "englishName": "Gayang"},
                {"name": "염창", "englishName": "Yeomchang"},
            ]})
            reverse = transit_stops.intermediate_stops(subway_ride(**{"from": "당산역", "to": "김포공항역"}))
            self.assertEqual([item["name"] for item in reverse["intermediateStops"]], ["염창", "가양", "마곡나루"])
            self.assertEqual(transit_stops.intermediate_stops(subway_ride(stopCount=5)), {})

    def test_bus_matches_an_english_endpoint_by_coordinates_and_preserves_direction(self):
        route = [["서울역", 37.5550, 126.9707], ["첫 정류장", 37.558, 126.971],
                 ["두 번째 정류장", 37.56, 126.972], ["시청", 37.566, 126.977]]
        ride = {"vehicle": "BUS", "line": "버스 N16번", "from": "Seoul Station", "to": "City Hall",
                "fromLocation": [37.5551, 126.97075], "toLocation": [37.566, 126.9771], "stopCount": 3}
        with patch.object(transit_stops, "patterns", return_value={"n16": [route]}):
            result = transit_stops.intermediate_stops(ride)
            self.assertEqual(result, {"stopSource": "seoul_bus", "fromKorean": "서울역", "toKorean": "시청", "intermediateStops": [
                {"name": "첫 정류장"}, {"name": "두 번째 정류장"},
            ]})
            self.assertEqual(transit_stops.intermediate_stops({**ride, "fromLocation": [37.57, 126.97]}), {})
            self.assertEqual(transit_stops.intermediate_stops({**ride, "line": "N17"}), {})

    def test_adjacent_stops_still_include_confirmed_korean_and_english_signs(self):
        with patch.object(transit_stops, "patterns", return_value={"9": [[station("김포공항", "Gimpo Airport"), station("당산", "Dangsan")]]}):
            result = transit_stops.intermediate_stops(subway_ride(stopCount=1, **{"from": "Gimpo Airport", "to": "Dangsan"}))
        self.assertEqual(result, {"stopSource": "seoul_subway", "fromKorean": "김포공항", "fromEnglish": "Gimpo Airport",
                                  "toKorean": "당산", "toEnglish": "Dangsan", "intermediateStops": []})

    def test_ambiguous_english_sign_does_not_hide_a_confirmed_korean_route(self):
        first = [station("김포공항", "Gimpo Airport"), station("당산", "Dangsan")]
        second = [station("김포공항", "Gimpo Int'l Airport"), station("당산", "Dangsan")]
        with patch.object(transit_stops, "patterns", return_value={"9": [first, second]}):
            result = transit_stops.intermediate_stops(subway_ride(stopCount=1))
        self.assertEqual(result, {"stopSource": "seoul_subway", "fromKorean": "김포공항",
                                  "toKorean": "당산", "toEnglish": "Dangsan", "intermediateStops": []})

    def test_different_patterns_with_the_same_endpoints_and_count_do_not_guess(self):
        board, arrive = station("김포공항"), station("당산")
        choices = [[board, station("다른 역"), arrive], [board, station("다른 경유역"), arrive]]
        with patch.object(transit_stops, "patterns", return_value={"9": choices}):
            for changes in ({"stopCount": 2}, {"stopCount": None}, {"stopCount": 1},
                            {"stopCount": 2, "fromLocation": [35.1, 129]}):
                with self.subTest(changes=changes):
                    self.assertEqual(transit_stops.intermediate_stops(subway_ride(**changes)), {})
