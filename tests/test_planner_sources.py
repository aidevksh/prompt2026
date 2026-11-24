"""Offline regression cases for the Seoul Museum of History source adapter."""
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "docs" / "majung"))
from server import planner_sources as source


class MuseumEvidenceTest(unittest.TestCase):
    day = date(2026, 11, 24)

    def test_single_day_main_building_closure(self):
        for notice in ("서울역사박물관 본관 임시휴관 안내(2026.11.24.)",
                       "[공지] 서울역사박물관 전체 휴관 안내 2026년 11월 24일(화)"):
            with self.subTest(notice=notice):
                self.assertEqual(source.notice_status([notice], self.day), "closed")
                self.assertEqual(source.notice_status([notice], date(2026, 11, 25)), "no_match")

    def test_branch_notice_does_not_close_the_main_building(self):
        notice = "(동대문운동장기념관) 임시휴관 안내(2026.11.24.)"
        self.assertEqual(source.notice_status([notice], self.day), "no_match")

    def test_conflicting_or_incomplete_evidence_never_confirms_a_closure(self):
        closed = "서울역사박물관 임시휴관 안내(2026.11.24.)"
        cases = [[], [closed, "서울역사박물관 임시휴관 해제 안내(2026.11.24.)"],
                 ["서울역사박물관 임시휴관 안내(2026.11.24.~11.26.)"],
                 ["서울역사박물관 휴관 안내(2026.11.24. 본관 3층만)"],
                 ["서울역사박물관 임시휴관 안내(2026.13.40.)"]]
        for titles in cases:
            with self.subTest(titles=titles):
                self.assertEqual(source.notice_status(titles, self.day), "unknown")

    def test_page_redesign_does_not_overwrite_last_good_basics(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(source, "cache_file", return_value=Path(folder)/"museum.json"):
            html = "<title>관람안내 | 서울역사박물관</title><p>서울특별시 종로구 새문안로 55 서울역사박물관</p>"
            with patch.object(source, "fetch_page", return_value=html):
                saved = source.collect_basics()
            with patch.object(source, "fetch_page", return_value="<title>점검 중</title>"):
                with self.assertRaises(ValueError):
                    source.collect_basics()
            self.assertEqual(source.read_snapshot(), saved)

    def test_missing_board_has_no_live_confirmation(self):
        with patch.object(source, "page_at", side_effect=OSError("offline")):
            record = source.evidence(self.day.isoformat())
        self.assertEqual(record["closedIds"], [])
        self.assertEqual(record["notices"]["status"], "unknown")
        self.assertIsNone(record["notices"]["checkedAt"])


if __name__ == "__main__":
    unittest.main()
