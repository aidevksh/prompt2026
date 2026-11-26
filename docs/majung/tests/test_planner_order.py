"""Planner model API checks against a fake local Ollama.

Run from docs/majung: PYTHONDONTWRITEBYTECODE=1 python3 -m unittest tests/test_planner_order.py
"""
import json
import sys
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import serve  # noqa: E402


class FakeOllama(BaseHTTPRequestHandler):
    capabilities = ["completion", "thinking"]
    delay = 0.0
    chats = []
    reply = "ok"

    def log_message(self, *args):
        pass

    def send(self, body):
        data = json.dumps(body).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.send({"models": [{"name": "fake-model", "capabilities": FakeOllama.capabilities}]})

    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        FakeOllama.chats.append(payload)
        time.sleep(FakeOllama.delay)
        if payload["format"] == "json":
            # The chat concierge (/api/intent) asks for free-form JSON.
            reply = FakeOllama.reply if isinstance(FakeOllama.reply, dict) else {"action": None, "message": FakeOllama.reply}
            return self.send({"message": {"content": json.dumps(reply)}})
        ids = payload["format"]["properties"]["order"]["items"]["enum"]
        # A model that also tries an unknown place and repeats an approved one.
        self.send({"message": {"content": json.dumps({"order": ["lotteWorld", *reversed(ids), ids[0]]})}})


class KoreanQuestionParagraph(unittest.TestCase):
    """A Hangul question for staff must be its own paragraph so the page can mark it lang=ko."""

    def test_trailing_question_moves_to_its_own_paragraph(self):
        cases = [
            ("en", "Accessibility is unverified. Please ask staff on site. 휠체어로 들어갈 수 있는 입구가 있나요?",
             "Accessibility is unverified. Please ask staff on site.\n\n휠체어로 들어갈 수 있는 입구가 있나요?"),
            ("zh", "信息未经验证。例如：유모차로 안까지 다닐 수 있나요?",
             "信息未经验证。例如：\n\n유모차로 안까지 다닐 수 있나요?"),
            ("en", "Please ask staff. You can show them: \"기저귀 교환대가 있나요?\"",
             "Please ask staff. You can show them:\n\n기저귀 교환대가 있나요?"),
            ("ko", "덕수궁의 휠체어 접근성은 미확인이에요. 현장 직원에게 물어보세요. 휠체어로 들어갈 수 있는 입구가 있나요?",
             "덕수궁의 휠체어 접근성은 미확인이에요. 현장 직원에게 물어보세요.\n\n휠체어로 들어갈 수 있는 입구가 있나요?"),
        ]
        for lang, message, expected in cases:
            self.assertEqual(serve.korean_question_paragraph(message, lang), expected, message)
            self.assertEqual(serve.korean_question_paragraph(expected, lang), expected, "must be idempotent")

    def test_other_messages_stay_as_they_are(self):
        for lang, message in [
            ("en", "Please ask staff. Baby changing table이 있나요?"),  # Mixed script: not a Hangul-only question
            ("ko", "내일은 비가 와요. 실내로 바꿀까요?"),  # Ordinary Korean reply without accessibility words
            ("en", "Your itinerary for December 4-7 is ready."),
            ("ko", "휠체어로 들어갈 수 있는 입구가 있나요?"),  # Nothing before the question
        ]:
            self.assertEqual(serve.korean_question_paragraph(message, lang), message)


class MissingKoreanQuestion(unittest.TestCase):
    """An accessibility answer without a Korean question gets one for the topic that was asked."""

    def test_topic_question_is_added_when_the_model_left_it_out(self):
        cases = [
            ("en", "Is Gwangjang Market okay with a wheelchair?",
             "Accessibility is unverified in this app. Please ask staff on site.", "휠체어로 들어갈 수 있는 입구가 있나요?"),
            ("ja", "ベビーカーで広蔵市場の中を回れますか", "ベビーカー対応状況は未確認です。", "유모차로 안까지 다닐 수 있나요?"),
            ("zh", "德寿宫有尿布台吗？", "相关设施信息未经验证。", "기저귀 교환대가 있나요?"),
            ("en", "Are there stairs at the museum entrance?", "This is unverified.", "계단 없이 들어갈 수 있는 입구가 있나요?"),
            ("ko", "덕수궁에 엘리베이터 있어?", "엘리베이터 정보는 미확인이에요. 현장 직원에게 물어보세요.", "엘리베이터가 있나요?"),
        ]
        for lang, query, message, question in cases:
            self.assertEqual(serve.korean_question_reply(message, query, lang), message + "\n\n" + question, query)

    def test_replies_that_already_have_a_question_or_are_not_about_access_stay(self):
        for lang, query, message in [
            ("en", "Is Gwangjang Market okay with a wheelchair?",
             "Unverified. Please ask staff.\n\n휠체어로 들어갈 수 있는 입구가 있나요?"),
            ("ko", "휠체어로 덕수궁 들어갈 수 있어?", "미확인이에요. '휠체어 이용 가능한가요?'라고 물어보세요."),
            ("en", "What should I eat near Anguk?", "Try the market stalls."),
            ("ja", "明日は雨ですか", "明日の予報は未確認です。"),
        ]:
            self.assertEqual(serve.korean_question_reply(message, query, lang), message, query)


class DepartureTimeWithoutFlight(unittest.TestCase):
    """A leave-time answer must not carry a clock time the traveler never gave (06:45 from defaults)."""
    copied = [{"role": "user", "text": "공항에 몇 시에 가야 돼?"},
              {"role": "assistant", "text": "숙소에서 06:45에 출발하세요.\n공항 도착 목표 08:30 · 이동 75분, 여유 30분"}]

    def reply(self, query, lang, message, history=None, trip=None):
        return serve.departure_time_reply(message, {"query": query, "lang": lang, "history": self.copied if history is None else history,
                                                    "context": {"trip": trip or {"departure": "2026-12-07", "flight": ""}}})

    def test_copied_default_time_becomes_a_flight_question(self):
        for lang, query, message in [
            ("ko", "귀국날 몇 시에 호텔에서 나가?", "숙소에서 06:45에 출발하세요."),
            ("en", "So what time do I leave the hotel on my last day?", "You should leave the hotel at 06:45."),
            ("ja", "帰国日はホテルを何時に出ればいい？", "6時45分にホテルを出てください。"),
            ("zh", "回国那天我几点离开酒店？", "根据之前的计算，您需要在早上 06:45 离开酒店。"),
        ]:
            self.assertEqual(self.reply(query, lang, message), serve.ASK_FLIGHT[lang], query)

    def test_answers_with_the_travelers_own_time_or_without_times_stay(self):
        # With the travel time given too, a computed leave time is grounded in what the traveler said.
        self.assertEqual(self.reply("My flight is at 19:50 from Incheon and it takes 60 minutes. When should I leave the hotel?",
                                    "en", "Leave around 16:20."), "Leave around 16:20.")
        self.assertEqual(self.reply("귀국날 몇 시에 호텔에서 나가? 공항까지 1시간 걸려.", "ko", "16:20에 나가세요.",
                                    trip={"departure": "2026-12-07", "departureTime": "19:50"}), "16:20에 나가세요.")
        # A saved flight time alone: acknowledged, and the missing travel time is asked for.
        self.assertEqual(self.reply("귀국날 몇 시에 호텔에서 나가?", "ko", "16:20에 나가세요.",
                                    trip={"departure": "2026-12-07", "departureTime": "19:50"}), serve.ASK_TARGET["ko"])
        self.assertEqual(self.reply("귀국날 몇 시에 호텔에서 나가?", "ko", "항공편 시각을 알려 주세요."), "항공편 시각을 알려 주세요.")
        # Not a leave-time question: opening hours may carry times.
        self.assertEqual(self.reply("공항철도 매표소가 지금 영업 중이야?", "ko", "보통 06:00~22:00이지만 미확인이에요."),
                         "보통 06:00~22:00이지만 미확인이에요.")

    def test_a_given_flight_time_is_acknowledged_not_asked_again(self):
        # Hotel and travel time are unknown, so a computed leave time is a guess: ask for the missing parts.
        for lang, query, message in [
            ("en", "My flight is at 6pm from Incheon. When should I leave the hotel?", "Leave the hotel around 2:30 PM."),
            ("zh", "我的航班是晚上7点，几点从酒店出发？", "建议您下午4点左右从酒店出发。"),
            ("ja", "フライトは18時、仁川空港です。ホテルは何時に出ればいい？", "14時半ごろにホテルを出てください。"),
            ("ko", "비행기가 오후 6시 인천 출발이야. 호텔에서 몇 시에 나가?", "공항 도착 목표 08:30으로 계산할게요."),
        ]:
            self.assertEqual(self.reply(query, lang, message, history=[]), serve.ASK_TARGET[lang], query)
        # Repeating the traveler's own time in another form is fine.
        for query, message in [("My flight is at 6pm from Incheon. When should I leave the hotel?", "Your flight is at 18:00 from Incheon."),
                               ("비행기가 오후 6시 인천 출발이야. 호텔에서 몇 시에 나가?", "18:00 인천 출발 항공편이군요.")]:
            self.assertEqual(self.reply(query, "en", message, history=[]), message)

    def test_travel_time_in_every_written_form(self):
        for text, minutes in [("去机场要一个半小时", 90), ("一个小时", 60), ("两个小时", 120), ("半小时", 30), ("六十分钟", 60),
                              ("1시간 반", 90), ("1時間半", 90), ("1 hour 20 minutes", 80), ("45分かかります", 45)]:
            self.assertEqual(serve.stated_depart_values([text]).get("minutes"), minutes, text)
        self.assertEqual(serve.stated_target(["去机场要一个半小时，我想下午3点前到机场。我几点从酒店出发？"]), "15:00")
        # A flight and the arrival target in one Japanese sentence joined by 、 (t1b9's case): 22:30, not the flight.
        self.assertEqual(serve.stated_target(["明日の00:35の便で、22:30に空港に着きたいです。空港まで50分です。何時に出ればいいですか？"]), "22:30")

    def test_clock_minutes_reads_every_written_form(self):
        for text, minutes in [("6pm", [1080]), ("7 a.m.", [420]), ("晚上7点", [1140]), ("下午4点半", [990]), ("18時", [1080]),
                              ("오후 6시 반", [1110]), ("8시 30분", [510]), ("06:45", [405]), ("十八時", [1080]), ("午後3時", [900])]:
            self.assertEqual(serve.clock_minutes(text), minutes, text)

    def test_hour_only_answers_without_a_given_time_are_also_blocked(self):
        for lang, query, message in [
            ("zh", "回国那天我几点离开酒店？", "建议您下午4点左右离开酒店。"),
            ("en", "So what time do I leave the hotel on my last day?", "Leave around 7am."),
            ("ko", "귀국날 몇 시에 호텔에서 나가?", "보통 오전 7시에 나가면 돼요."),
        ]:
            self.assertEqual(self.reply(query, lang, message), serve.ASK_FLIGHT[lang], query)


class QuietApp(serve.App):
    def log_message(self, *args):
        pass


def start(handler):
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


class PlannerOrderApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ollama = start(FakeOllama)
        cls.app = start(QuietApp)
        serve.PORT = cls.app.server_address[1]
        cls.base = f"http://127.0.0.1:{serve.PORT}"

    @classmethod
    def tearDownClass(cls):
        cls.app.shutdown()
        cls.ollama.shutdown()

    def setUp(self):
        serve.OLLAMA = f"http://127.0.0.1:{self.ollama.server_address[1]}"
        serve.PLANNER_TIMEOUT = 5
        FakeOllama.capabilities = ["completion", "thinking"]
        FakeOllama.delay = 0.0
        FakeOllama.chats = []
        FakeOllama.reply = "ok"

    def post(self, body):
        request = Request(self.base + "/api/planner-order", data=json.dumps(body).encode(), headers={
            "Content-Type": "application/json", "Origin": self.base})
        try:
            with urlopen(request, timeout=20) as response:
                return response.status, json.load(response)
        except HTTPError as error:
            return error.code, json.load(error)

    def test_regional_camel_case_ids_reach_the_model(self):
        status, body = self.post({"days": 3, "candidates": [{"id": "busanMuseum"}, {"id": "busanBeach"}]})
        self.assertEqual(status, 200, body)
        self.assertEqual(body["order"], ["busanBeach", "busanMuseum"])
        enum = FakeOllama.chats[0]["format"]["properties"]["order"]["items"]["enum"]
        self.assertEqual(enum, ["busanMuseum", "busanBeach"])

    def test_invalid_ids_are_rejected(self):
        for place in ["../serve", "busan museum", "9tower", "x" * 41]:
            status, _ = self.post({"candidates": [{"id": place}]})
            self.assertEqual(status, 400, place)
        self.assertEqual(FakeOllama.chats, [])

    def test_only_stated_preferences_and_bounded_rain_days_are_sent(self):
        status, _ = self.post({"days": 3, "rainDays": 9, "rain": "yes", "companion": "male", "hotel": "명동",
                               "interests": ["religion", "art"], "candidates": [{"id": "sema", "type": "museums"}]})
        self.assertEqual(status, 200)
        sent = json.loads(FakeOllama.chats[0]["messages"][1]["content"])
        self.assertEqual(set(sent), {"candidates", "companion", "pace", "interests", "rain", "rainDays", "days"})
        self.assertEqual((sent["companion"], sent["interests"], sent["rain"], sent["rainDays"]), ("any", ["art"], None, 3))

    def test_think_false_only_for_thinking_models(self):
        self.post({"candidates": [{"id": "sema"}]})
        FakeOllama.capabilities = ["completion"]
        self.post({"candidates": [{"id": "history"}]})
        self.assertIs(FakeOllama.chats[0].get("think"), False)
        self.assertNotIn("think", FakeOllama.chats[1])

    def test_chat_turns_thinking_off_so_it_does_not_hold_the_shared_model(self):
        request = Request(self.base + "/api/intent", data=json.dumps({
            "query": "My parents get tired easily", "lang": "en", "history": [], "context": {}, "catalog": []}).encode(),
            headers={"Content-Type": "application/json", "Origin": self.base})
        with urlopen(request, timeout=20) as response:
            self.assertEqual(response.status, 200)
        FakeOllama.capabilities = ["completion"]
        with urlopen(request, timeout=20) as response:
            self.assertEqual(response.status, 200)
        self.assertIs(FakeOllama.chats[0].get("think"), False)
        self.assertNotIn("think", FakeOllama.chats[1])
        # Accessibility answers must stay unverified and come with a Korean question to ask on site.
        system = FakeOllama.chats[0]["messages"][0]["content"]
        # Departure times copied from earlier default-based replies must not come back as facts.
        self.assertIn("Earlier assistant replies and form default values are not the traveler's facts", system)
        # The reply language is a rule for every answer, stated before the topic rules.
        self.assertLess(system.index("never in English unless lang is en"), system.index("Earlier assistant replies"))
        self.assertIn("in any form (6pm, 晚上7点, 18時, 오후 6시) counts as given", system)
        self.assertIn("An airport or city they named (Incheon, Gimpo, 仁川, 인천) is the departure airport", system)
        for words in ("wheelchairs, strollers, baby-changing tables", "never say you checked",
                      "written only in Hangul", "유모차로 안까지 다닐 수 있나요?", "own last paragraph"):
            self.assertIn(words, system)

    def test_form_values_copied_from_field_defaults_are_dropped(self):
        depart = {"id": "form/depart", "label": "Departure", "fields": [
            {"key": "target", "type": "time", "value": "08:30"}, {"key": "minutes", "type": "number", "value": "75"},
            {"key": "buffer", "type": "number", "value": "30"}]}
        page = {"id": "go/depart", "label": "Departure"}
        FakeOllama.reply = {"action": "form/depart", "values": {"target": "08:30", "minutes": 75, "buffer": 30},
                            "message": "18時のフライトですね。"}

        def ask(query):
            request = Request(self.base + "/api/intent", data=json.dumps({
                "query": query, "lang": "ja", "history": [], "context": {}, "catalog": [page, depart]}).encode(),
                headers={"Content-Type": "application/json", "Origin": self.base})
            with urlopen(request, timeout=20) as response:
                return json.load(response)

        self.assertEqual(ask("フライトは18時、仁川空港です。ホテルは何時に出ればいい？")["values"], {"target": "", "minutes": ""})
        # Values the traveler actually said stay, in any written form.
        self.assertEqual(ask("공항에 8시 30분까지 가고 이동은 75분 걸려")["values"], {"target": "08:30", "minutes": 75, "buffer": 30})
        # The flight time is never the airport arrival target.
        FakeOllama.reply = {"action": "form/depart", "values": {"target": "18:00"}, "message": ""}
        self.assertEqual(ask("My flight is at 6pm from Incheon. When should I leave the hotel?")["values"], {"target": "", "minutes": ""})
        FakeOllama.reply = {"action": "form/depart", "values": {"target": "15:00"}, "message": ""}
        self.assertEqual(ask("My flight is at 6pm and I want to be at the airport by 3pm.")["values"], {"target": "15:00"})

        # The travel time the traveler said fills minutes; an unmentioned buffer is the calculator's saved one.
        FakeOllama.reply = {"action": "form/depart", "values": {"target": "15:00", "minutes": 75, "buffer": 30}, "message": ""}
        for query, expected in [
            ("My flight is at 6pm from Incheon, it takes 60 minutes to get there, and I want to be at the airport "
             "by 3pm. When should I leave?", {"target": "15:00", "minutes": 60, "buffer": 30}),
            ("비행기는 오후 6시고 숙소에서 공항까지 1시간 30분, 공항엔 오후 3시까지 가고 싶어", {"target": "15:00", "minutes": 90, "buffer": 30}),
            ("It takes 60 minutes to the airport and I want a 20 minute buffer, arriving by 3pm.",
             {"target": "15:00", "minutes": 60, "buffer": 20}),
            ("空港まで45分かかります。15時までに着きたいです。", {"target": "15:00", "minutes": 45, "buffer": 30}),
            ("It takes 45 minutes, no buffer please, and I must be at the airport by 3pm.", {"target": "15:00", "minutes": 45, "buffer": 0}),
        ]:
            self.assertEqual(ask(query)["values"], expected, query)

        # Opening the calculator page would show the stored 75/30 result next to a correct answer, so the
        # stated numbers go into the form instead, with the target read from the traveler's own words.
        FakeOllama.reply = {"action": "go/depart", "values": {}, "message": "Leave at 2:00 PM."}
        for query, target in [
            ("My flight is at 6pm from Incheon, it takes 60 minutes to get there, and I want to be at the airport by 3pm.", "15:00"),
            ("비행기는 오후 6시 인천이고 숙소에서 공항까지 1시간, 공항엔 오후 3시까지 가고 싶어", "15:00"),
        ]:
            body = ask(query)
            self.assertEqual((body["action"], body["values"]), ("form/depart", {"target": target, "minutes": 60, "buffer": 30}))
        body = ask("When should I leave for the airport?")  # Nothing stated: the page stays as chosen.
        self.assertEqual((body["action"], body["values"]), ("go/depart", {}))

    def test_stated_numbers_give_the_computed_leave_time_not_the_models_arithmetic(self):
        depart = {"id": "form/depart", "label": "Departure", "fields": [
            {"key": "target", "type": "time", "value": "08:30"}, {"key": "minutes", "type": "number", "value": "75"},
            {"key": "buffer", "type": "number", "value": "30"}]}

        def ask(query, lang):
            request = Request(self.base + "/api/intent", data=json.dumps({
                "query": query, "lang": lang, "history": [], "context": {}, "catalog": [depart]}).encode(),
                headers={"Content-Type": "application/json", "Origin": self.base})
            with urlopen(request, timeout=20) as response:
                return json.load(response)

        # The model subtracted the travel time from the flight time (17時), with or without an action.
        for reply in ({"action": None, "values": {}, "message": "17時にホテルを出発してください。"},
                      {"action": "form/depart", "values": {"target": "15:00"}, "message": "17時に出発。"}):
            FakeOllama.reply = reply
            body = ask("フライトは18時に仁川から出発します。ホテルから空港まで60分かかり、15時までに空港に着きたいです。"
                       "ホテルは何時に出ればいいですか？", "ja")
            self.assertEqual(body["action"], "form/depart")
            self.assertEqual(body["values"], {"target": "15:00", "minutes": 60, "buffer": 30})
            self.assertEqual(body["message"], serve.depart_sentence("ja", "15:00", 60, 30, True))
            self.assertIn("13:30", body["message"])
            self.assertIn("出発計算の設定", body["message"])  # The 30 minutes are the saved setting, not the traveler's words.
        FakeOllama.reply = {"action": None, "values": {}, "message": "You should leave at 1:40 PM."}
        body = ask("My flight is at 6pm, it takes 1 hour 20 minutes and I want a 30 minute buffer, at the airport by 3pm. "
                   "When should I leave?", "en")
        self.assertEqual(body["message"], serve.depart_sentence("en", "15:00", 80, 30, False))
        self.assertIn("13:10", body["message"])
        self.assertNotIn("calculator setting", body["message"])
        # A flight time alone: the model asked for the hotel name, the flight again or a buffer. The answer
        # always names the two missing numbers and opens the form with them empty.
        for lang, query, model_text in [
            ("en", "My flight leaves tomorrow at 2 am. What time should I leave my hotel for the airport?",
             "Please provide your hotel name, flight number and departure airport."),
            ("ko", "비행기가 내일 새벽 2시야. 숙소에서 몇 시에 출발해야 해?", "숙소와 공항 이름을 알려 주시면 계산해 드릴게요."),
        ]:
            FakeOllama.reply = {"action": None, "values": {}, "message": model_text}
            body = ask(query, lang)
            self.assertEqual((body["action"], body["values"], body["message"]),
                             ("form/depart", {"target": "", "minutes": ""}, serve.ASK_TARGET[lang]), query)

        # A statement with the target and travel time, no question word, gets the same computed sentence.
        for lang, query, reply in [
            ("zh", "我想明天00:20到机场，从酒店到机场要50分钟。",
             {"action": "form/depart", "values": {"target": "00:20", "minutes": 50}, "message": "已为您计算。请确认航班号及出发机场。"}),
            ("en", "I want to get to the airport tomorrow at 00:20. It takes 50 minutes from my hotel.",
             {"action": "form/depart", "values": {"target": "04:15"}, "message": "Please confirm your flight number."}),
            ("ko", "공항에는 내일 00:20에 도착하고 싶어. 숙소에서 공항까지는 50분 걸려.",
             {"action": None, "values": {}, "message": "항공편 번호를 알려 주세요."}),
        ]:
            FakeOllama.reply = reply
            body = ask(query, lang)
            self.assertEqual((body["action"], body["values"], body["message"]),
                             ("form/depart", {"target": "00:20", "minutes": 50, "buffer": 30},
                              serve.depart_sentence(lang, "00:20", 50, 30, True)), query)
            self.assertIn("23:00", body["message"])
        # Not about the airport, even when the model picks the departure form: no airport sentence is made up.
        FakeOllama.reply = {"action": "form/depart", "values": {}, "message": "명동까지는 지하철로 갈 수 있어요."}
        body = ask("경복궁 관람은 60분 걸린대. 오후 3시까지 명동에 가야 해.", "ko")
        self.assertEqual(body["message"], "명동까지는 지하철로 갈 수 있어요.")
        FakeOllama.reply = {"action": None, "values": {}, "message": "空港に何時までに着きたいか教えてください。"}
        body = ask("明日の00:35の便で、22:30に空港に着きたいです。空港まで50分です。何時に出ればいいですか？", "ja")
        self.assertEqual((body["values"], body["message"]),
                         ({"target": "22:30", "minutes": 50, "buffer": 30}, serve.depart_sentence("ja", "22:30", 50, 30, True)))
        self.assertIn("21:10", body["message"])
        # A travel time written in Chinese numerals reaches the same computed answer.
        FakeOllama.reply = {"action": None, "values": {}, "message": "请在下午1点半出发。"}
        body = ask("我的航班是晚上6点，去机场要一个半小时，我想下午3点前到机场。我几点从酒店出发？", "zh")
        self.assertEqual((body["values"], body["message"]),
                         ({"target": "15:00", "minutes": 90, "buffer": 30}, serve.depart_sentence("zh", "15:00", 90, 30, True)))
        self.assertIn("13:00", body["message"])
        # Past midnight the leave time is on the previous day, and the answer says so.
        FakeOllama.reply = {"action": None, "values": {}, "message": "Leave at 23:15."}
        for lang, query, leave in [
            ("en", "It takes 60 minutes to get there, no buffer, and I need to be at the airport by 00:15. When should I leave the hotel?",
             "23:15 the previous day"),
            ("ko", "공항까지 60분 걸리고 여유 없이 공항에 00:15까지 가야 해. 호텔에서 몇 시에 나가?", "전날 23:15"),
        ]:
            body = ask(query, lang)
            self.assertEqual(body["message"], serve.depart_sentence(lang, "00:15", 60, 0, False))
            self.assertIn(leave, body["message"])
        # Travel time without an arrival target: ask only for the target, never leave at flight minus travel.
        FakeOllama.reply = {"action": None, "values": {}, "message": "下午5点从酒店出发。"}
        body = ask("我的航班是晚上6点，去机场要60分钟。我几点从酒店出发？", "zh")
        self.assertEqual((body["action"], body["values"], body["message"]),
                         ("form/depart", {"target": "", "minutes": 60, "buffer": 30}, serve.ASK_ARRIVAL["zh"]))
        # The empty target keeps the form from showing the saved 08:30 as if it were theirs.

    def test_evening_airport_arrival_before_a_morning_flight(self):
        text = "My flight is at 2am, and I want to be at the airport by 11pm."
        self.assertEqual(serve.stated_target([text]), "23:00")
        self.assertFalse(serve.flight_time_as_target("target", "23:00", [text]))
        self.assertTrue(serve.flight_time_as_target("target", "02:00", [text]))
        self.assertIsNone(serve.stated_target(["I can arrive at the airport by 2am or 3am."]))
        inbound = "I want to be at my hotel by 3pm. The ride from the airport takes 50 minutes."
        self.assertIsNone(serve.stated_target([inbound], require_airport=True))

    def test_a_new_flight_question_does_not_reuse_numbers_from_an_earlier_one(self):
        depart = {"id": "form/depart", "label": "Departure", "fields": [
            {"key": "target", "type": "time", "value": "08:30"}, {"key": "minutes", "type": "number", "value": "75"},
            {"key": "buffer", "type": "number", "value": "30"}]}
        earlier = [{"role": "user", "text": "我明天凌晨2点的飞机，想在前一天晚上11点到机场，从酒店到机场要50分钟。我几点从酒店出发？"},
                   {"role": "assistant", "text": "请在21:40从酒店出发。"}]
        # The model filled in the earlier 23:00 and 50 minutes; this question gives only the flight time.
        FakeOllama.reply = {"action": "form/depart", "values": {"target": "23:00", "minutes": 50},
                            "message": "21:40にホテルを出発してください。"}
        for lang, query in [("ja", "明日の深夜2時の便です。ホテルを何時に出ればいいですか？"),
                            ("zh", "我明天凌晨两点的飞机。需要几点从酒店出发去机场？"),
                            ("en", "My plane leaves at 2 am tomorrow. When should I leave the hotel?")]:
            request = Request(self.base + "/api/intent", data=json.dumps({
                "query": query, "lang": lang, "history": earlier, "context": {}, "catalog": [depart]}).encode(),
                headers={"Content-Type": "application/json", "Origin": self.base})
            with urlopen(request, timeout=20) as response:
                body = json.load(response)
            self.assertEqual((body["action"], body["values"], body["message"]),
                             ("form/depart", {"target": "", "minutes": ""}, serve.ASK_TARGET[lang]), query)

        # One turn later, adding only the new travel time must not restore the old target.
        later = earlier + [{"role": "user", "text": "My plane leaves at 2 am tomorrow."}]
        query = "It takes 40 minutes. When should I leave the hotel for the airport?"
        request = Request(self.base + "/api/intent", data=json.dumps({
            "query": query, "lang": "en", "history": later, "context": {}, "catalog": [depart]}).encode(),
            headers={"Content-Type": "application/json", "Origin": self.base})
        with urlopen(request, timeout=20) as response:
            body = json.load(response)
        self.assertEqual(body["values"], {"target": "", "minutes": 40, "buffer": 30})
        self.assertEqual(body["message"], serve.ASK_ARRIVAL["en"])
        later.append({"role": "user", "text": query})
        own = serve.current_flight_texts({"query": "Same flight. I want to be at the airport by 11pm.", "history": later})
        self.assertEqual(serve.stated_depart_values(own), {"minutes": 40})
        self.assertEqual(serve.stated_target(own), "23:00")

    def test_chat_reply_keeps_the_korean_question_in_its_own_paragraph(self):
        FakeOllama.reply = "Please ask staff on site about wheelchair access. 휠체어로 들어갈 수 있는 입구가 있나요?"
        request = Request(self.base + "/api/intent", data=json.dumps({
            "query": "Is Gwangjang Market okay with a wheelchair?", "lang": "en", "history": [], "context": {},
            "catalog": []}).encode(), headers={"Content-Type": "application/json", "Origin": self.base})
        with urlopen(request, timeout=20) as response:
            message = json.load(response)["message"]
        self.assertEqual(message.split("\n\n")[-1], "휠체어로 들어갈 수 있는 입구가 있나요?")

    def test_rapid_requests_only_run_the_latest_waiting_one(self):
        FakeOllama.delay = 0.4
        results = {}

        def send(index):
            results[index] = self.post({"candidates": [{"id": "sema"}, {"id": "history"}], "days": index + 1})

        threads = []
        for index in range(5):
            threads.append(threading.Thread(target=send, args=(index,)))
            threads[-1].start()
            time.sleep(0.05)
        for thread in threads:
            thread.join()
        self.assertEqual(results[4][0], 200, results)
        self.assertLessEqual(len(FakeOllama.chats), 2, "stale taps still reached the model")
        self.assertTrue(all(results[i][0] in {200, 409} for i in range(4)), results)

    def test_unreachable_model_and_time_limit_fail_closed(self):
        FakeOllama.delay = 1.0
        serve.PLANNER_TIMEOUT = 0.3
        status, _ = self.post({"candidates": [{"id": "sema"}]})
        self.assertEqual(status, 503)
        serve.OLLAMA = "http://127.0.0.1:9"
        status, _ = self.post({"candidates": [{"id": "sema"}]})
        self.assertEqual(status, 503)


if __name__ == "__main__":
    unittest.main()
