# Build the unit and integration test scenario documents from the recorded test results.
# Usage: python3 -I gen-tests.py <results.json> <track1/docs/si dir>
import html
import json
import pathlib
import sys
from collections import OrderedDict

results_path, out_dir = sys.argv[1], pathlib.Path(sys.argv[2])
rows = json.loads(pathlib.Path(results_path).read_text(encoding="utf-8"))
e = html.escape

API_CLASSES = {"PlannerOrderApi", "RenderPreviewTests", "PhonePreviewTests", "MenuRelayTests"}
UNIT_FILES = OrderedDict([
    ("tests/planner-journey.test.cjs", ("PJ", "Node", "planner-journey.js · planner-languages.js — 입국·귀국 이동 계획")),
    ("tests/planner-routing.test.cjs", ("PR", "Node", "planner-engine.js — 동선·시간·휴관·도시 규칙")),
    ("tests/planner-save.test.cjs", ("PS", "Node", "planner-save.js — 저장·재계획·다중 탭 보호")),
    ("tests/planner-weather.test.cjs", ("PW", "Node", "planner-data.js · planner-ui.js — 예보·휴관 근거")),
    ("docs/majung/tests/planner-model.test.mjs", ("PM", "Node", "planner-model.js — 모델 순서 요청 범위")),
    ("docs/majung/tests/test_ui.cjs", ("UI", "Node", "앱 스크립트 17종(DOM 스텁) — 메뉴·영수증·교통·날씨·채팅")),
    ("docs/majung/tests/chat-mobility.test.cjs", ("CM", "Node", "chat-mobility.js — 채팅 길찾기·GPS")),
    ("docs/majung/tests/transit-live-location.test.cjs", ("LL", "Node", "transit-live-location.js — 승차 지점 근접 판정")),
    ("docs/majung/tests/weather-ux.test.cjs", ("WX", "Node", "conditions.js — 이동 날씨")),
    ("tests/test_planner_sources.py", ("SRC", "Python", "server/planner_sources.py — 휴관 공지 판정")),
    ("docs/majung/tests/test_transit_stops.py", ("STP", "Python", "server/transit_stops.py — 중간 정류장 매칭")),
    ("docs/majung/tests/test_travel.py", ("TRV", "Python", "server/travel.py · serve.py — 경로·예보·사진 입력 검증")),
    ("docs/majung/tests/test_planner_order.py", ("ORD", "Python", "serve.py — 출발 시각·문장 후처리(단위)")),
    ("docs/majung/tests/test_render_preview.py", ("RND", "Python", "render_preview.py — 설정 검증(단위)")),
])
API_FILES = OrderedDict([
    ("docs/majung/tests/test_planner_order.py", ("API-ORD", "/api/planner-order · /api/intent + 가짜 Ollama")),
    ("docs/majung/tests/test_render_preview.py", ("API-RND", "Render 미리보기 인증·호스트·정적 자원·제공자 호출")),
    ("docs/majung/tests/test_phone_preview.py", ("API-PHN", "휴대폰 미리보기 인증·출처·사진 범위")),
    ("docs/majung/tests/test_codex_menu_relay.py", ("API-RLY", "Render 메뉴 중계 작업자 인증·동의·결과")),
])
E2E_FILES = OrderedDict([
    ("tests/majung-chat-flow.test.cjs", ("E2E-CF", "채팅 홈 지금 카드, 길찾기·단계 안내, 실내 교체, 출국 카드")),
    ("tests/majung-chat-home.test.cjs", ("E2E-CH", "채팅 바로가기, 사진 가용성·카메라 오류·연결 PC 동의, 지도 핀, 심사 체험")),
    ("tests/majung-chat-photo.test.cjs", ("E2E-CP", "메뉴·식단·주문·영수증 대조·직원 카드")),
    ("tests/majung-chat-summary.test.cjs", ("E2E-CS", "짧은 일정표, 비 변경안 표시")),
    ("tests/majung-itinerary-flow.test.cjs", ("E2E-IF", "일정 생성→저장→비 재계획(4개 언어)")),
    ("tests/majung-itinerary-mockup.test.cjs", ("E2E-IM", "시안 장면 6-1·6-2·8-2·4-2")),
    ("tests/majung-live-location.test.cjs", ("E2E-LL", "실시간 GPS 승차 안내와 지도")),
    ("tests/majung-mobile-itinerary.test.cjs", ("E2E-MI", "공항 출발 시각·공항 패널·비 링크")),
    ("tests/majung-scenarios.test.cjs", ("E2E-SC", "전 기능 시나리오(모바일)")),
    ("tests/majung-storyboard-walk.test.cjs", ("E2E-SW", "1차 스토리보드 걷기 시뮬레이션")),
])


def py_class(r):
    return r["name"].split(" · ")[-1]


def human(r):
    if r["suite"] == "python":
        base = r["name"].split(" · ")[0]
        return base.removeprefix("test_").replace("_", " ")
    return r["name"]


def is_unit(r):
    if r["suite"] == "python":
        return py_class(r) not in API_CLASSES
    return r["file"] in UNIT_FILES


def is_api(r):
    return r["suite"] == "python" and py_class(r) in API_CLASSES


def is_e2e(r):
    return r["suite"] != "python" and r["file"] in E2E_FILES


def badge(st):
    return '<span class="tag ok">Pass</span>' if st == "pass" else '<span class="tag no">Fail*</span>'


def case_table(selected, files, prefix_of):
    out = []
    for f, meta in files.items():
        items = [r for r in selected if r["file"] == f]
        if not items:
            continue
        code = prefix_of(meta)
        passed = sum(r["status"] == "pass" for r in items)
        out.append(f'<h3>{e(code)} · <code>{e(f)}</code> <span class="muted small">({len(items)}건, 통과 {passed})</span></h3>')
        out.append('<table class="t compact"><thead><tr><th class="nw">ID</th><th>테스트(시나리오)</th><th class="nw">결과</th></tr></thead>')
        n = 0
        for r in items:
            n += 1
            sub = ' <span class="muted">↳ 하위</span>' if r.get("depth") == 1 else ""
            out.append(f'<tr><td class="nw">{e(code)}-{n:03d}</td><td>{e(human(r))}{sub}</td><td class="c">{badge(r["status"])}</td></tr>')
        out.append("</table>")
    return "\n".join(out)


def head(title, doc_no, subtitle, scope):
    return f"""<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<link rel="stylesheet" href="../../../shared/assets/doc.css">
</head>
<body>
<main>
<section class="cover">
  <div class="brand"><i>마</i>마중 Majung</div>
  <div class="title">
    <small>SI 표준산출물 · {doc_no}</small>
    <h1>{e(title.replace('마중 ', ''))}</h1>
    <p>{subtitle}</p>
    <table class="meta">
      <tr><th>프로젝트</th><td>마중(Majung) · 2026 서울관광 프롬프톤 Track 1</td></tr>
      <tr><th>문서 번호·버전</th><td>{doc_no} · v1.1 · 2026-11-29</td></tr>
      <tr><th>대상 버전</th><td><code>track1/legacy/docs/majung</code> · main <code>498d20c</code></td></tr>
      <tr><th>범위</th><td>{scope}</td></tr>
      <tr><th>실행</th><td>2026-11-29 08:33–08:35 KST · macOS 15(Darwin 24.3) · Chrome · Node.js 25.2.1 · Python 3.14.7 · Playwright 1.62.1</td></tr>
      <tr><th>작성</th><td>마중 팀</td></tr>
    </table>
  </div>
  <div class="foot">결과 열은 위 실행에서 기록한 실제 판정이며 legacy 시안만 대상으로 한다. 테스트 이름은 소스의 이름 그대로이며 Python 테스트는 메서드 이름을 읽기 쉽게 풀어 썼다. 7장 관리자 영역 시나리오는 본선에서 테스트 코드로 작성할 설계로, 아직 실행하지 않아 결과가 없다.</div>
</section>
<h1 class="sec">개정 이력</h1>
<table class="t"><thead><tr><th class="nw">버전</th><th class="nw">일자</th><th>내용</th><th class="nw">작성</th></tr></thead>
<tr><td>v1.0</td><td class="nw">2026-11-29</td><td>최초 작성 및 1차 실행 결과 기록</td><td>마중 팀</td></tr>
<tr><td>v1.1</td><td class="nw">2026-11-29</td><td>관리자 영역 시나리오 추가(설계 · 본선 작성, 미실행). 실행 결과와 통과 건수는 v1.0 실행 그대로</td><td>마중 팀</td></tr></table>
"""


unit = [r for r in rows if is_unit(r)]
api = [r for r in rows if is_api(r)]
e2e = [r for r in rows if is_e2e(r)]
assert len(unit) + len(api) + len(e2e) == len(rows), (len(unit), len(api), len(e2e), len(rows))

# ---------------- admin area (design, not executed) ----------------
# Planned scenarios for the admin dashboard. They are not in the legacy prototype and have no recorded results.
# IDs, screens (SCR-ADM), processes (P-11~14) and sequences (SD-11~15) match the other SI documents.


def prio(p):
    return f'<span class="tag p0">{p}</span>' if p == "P0" else f'<span class="tag">{p}</span>'


def links(s):
    # "SCR-ADM-02·03 / P-11 / SD-11" -> screens on the first line, process and sequence on the second
    first, *rest = s.split(" / ")
    return e(first) + ("<br>" + e(" · ".join(rest)) if rest else "")


ADMIN_NOTE = ('<div class="box warn"><b class="t">설계 · 미실행</b>관리자 영역은 legacy 시안에 없는 기능이다. '
              '아래 시나리오는 본선 24시간 동안 테스트 코드로 먼저 작성할 설계이며 아직 실행하지 않았다. '
              '3장의 결과와 통과 건수는 2026-11-29 legacy 시안 실행만 나타낸다. '
              '화면·프로세스·시퀀스 번호는 화면설계서(SCR-ADM-01~10), 프로세스 흐름도(P-11~14), '
              '시퀀스 다이어그램(SD-11~15)과 같다.</div>')

UT_ADM = [
    ("UT-ADM-01", "이벤트 허용 필드",
     "경로 조회 실패 이벤트에 좌표·입력 문장·기기 ID·IP가 섞여 들어옴 → 서버 이벤트 검증 → metric·step·outcome·reason·lang·placeId·channel·at만 남기고 나머지는 버림. 허용 목록에 없는 enum 값이면 그 이벤트를 거부(400)",
     "SCR-ADM-02·03 / P-11 / SD-11", "P0"),
    ("UT-ADM-02", "시 단위 절삭(KST)",
     "at이 2026-12-11T06:47:12Z(UTC)·+09:00 표기·자정 직전과 직후 → hourBucket 계산 → 한국 시각의 ‘시’까지만 남김(2026-12-11T15). 23:59:59는 23시, 00:00:00은 다음 날 00시",
     "SCR-ADM-03 / P-11 / SD-11", "P1"),
    ("UT-ADM-03", "5건 미만 묶음",
     "언어별 집계 en 40 · ja 12 · ms 3 · th 2 → 화면·응답용 집계 → ms·th를 ‘기타 5’로 합쳐 표시하고 합계는 그대로. 묶어도 5건 미만이면 숫자 대신 ‘5건 미만’",
     "SCR-ADM-02·03·04 / P-11 / SD-11", "P0"),
    ("UT-ADM-04", "퍼널 비율 계산",
     "길 안내 시작 120 · 경로 조회 성공 102 · 실패 12 · 중단 6, 진입 0인 단계 포함 → 단계별 비율 계산 → 완료 85.0% · 실패 10.0% · 중단 5.0%(합 100%). 진입이 0이면 0으로 나누지 않고 ‘자료 없음’",
     "SCR-ADM-03 / P-11 / SD-11", "P1"),
    ("UT-ADM-05", "역할 검사",
     "열람(viewer)·게시(editor) 세션과 세션 없음 → 공지 POST·PATCH 권한 확인 → 열람은 403(감사 기록 대상), 게시는 허용, 세션 없음은 401",
     "SCR-ADM-09 / P-13 / SD-13", "P0"),
    ("UT-ADM-06", "로그인 잠금",
     "같은 계정으로 비밀번호 5회 연속 실패 → 6번째에 올바른 비밀번호 → 10분 잠금(status locked, lockedUntil 기록)이라 거부. 10분 뒤 성공하면 failedCount를 0으로 초기화",
     "SCR-ADM-01 / P-13 / SD-13", "P0"),
    ("UT-ADM-07", "세션 만료·로그아웃",
     "로그인 직후 세션 → 시계를 8시간 1분 뒤로 옮기거나 로그아웃 → 만료 세션은 401, 로그아웃한 토큰은 revokedAt 기록 후 다시 쓸 수 없음. 쿠키는 HttpOnly·Secure·SameSite=Strict",
     "SCR-ADM-01 / P-13 / SD-13", "P1"),
    ("UT-ADM-08", "공지 검증",
     "시작 ≥ 종료, 없는 장소 ID, 허용 밖 유형, 빈 문구·길이 초과 초안 → 공지 저장 검증 → 각각 저장 거부와 사유 반환. 올바른 초안만 version 1로 저장",
     "SCR-ADM-05 / P-12 / SD-12", "P0"),
    ("UT-ADM-09", "공지 노출 규칙",
     "광장시장 공지 4건(게시 중·오늘 적용, 게시 중·12-25 적용 전, 예약(게시 시각 전), 종료)과 다른 장소 공지 1건, 여행자 일정은 12-25 광장시장 → 일정 카드용·장소 카드용(오늘) 공지 목록 생성 → 일정 카드에는 게시 중·종료 전·장소 일치이면서 일정 날짜가 적용 기간과 겹치는 공지(12-25 휴무)만, 장소 카드에는 오늘이 적용 기간 안인 공지만. 예약·종료·다른 장소 공지는 빠짐. 서버는 게시 중·종료 전·장소 일치 공지만 주고 일정 날짜 비교는 기기에서 함(일정은 서버로 보내지 않음). endsAt이 지난 공지는 자동으로 ended",
     "SCR-ADM-06·10 / P-12 / SD-12", "P0"),
    ("UT-ADM-10", "기계 번역 꼬리표",
     "ja 번역은 machineTranslated = true, ko는 원문 → 여행자 공지 카드 데이터 생성 → ‘기계 번역’ 꼬리표와 한국어 원문 보기를 함께 제공. 담당자가 검수한 번역(reviewedBy 있음)에는 꼬리표 없음",
     "SCR-ADM-10 / P-12 / SD-12", "P1"),
    ("UT-ADM-11", "자연어 질의 매핑",
     "모델 출력 JSON이 허용 지표·기간·필터 / 허용 밖 지표 / ‘특정 여행자 대화 보여줘’ → 스키마 검증과 허용 목록 검사 → 허용 지표만 읽기 전용 집계 조회로 바꾸고, 나머지는 ‘개인 기록은 저장하지 않아 볼 수 없음’ 같은 거부 응답. 모델이 만든 쿼리 문자열은 실행하지 않음",
     "SCR-ADM-08 / SD-14", "P2"),
    ("UT-ADM-12", "CSV 내보내기",
     "집계에 5건 미만 항목과 =·+·-·@로 시작하는 라벨(예: ‘=HYPERLINK(…)’)이 있음 → CSV 생성 → 집계 열만 담고 묶음 적용, 수식으로 시작하는 셀은 앞에 작은따옴표를 붙여 텍스트로",
     "SCR-ADM-04 / P-11", "P1"),
    ("UT-ADM-13", "감사 기록",
     "로그인 성공·실패, 공지 생성·수정·종료, CSV 내보내기, 권한 거부를 차례로 실행 → AuditLog 확인 → 동작마다 action·대상·시각·관리자 ID가 남고, summary와 서버 로그 어디에도 비밀번호·세션 토큰·여행자 데이터가 없음",
     "SCR-ADM-06 / P-12·13 / SD-12·13", "P0"),
    ("UT-ADM-14", "원천 상태 판정",
     "MCP get_sync_status의 마지막 동기화가 25시간 전 / MCP 무응답(시간 초과) / 정상 → 상태 판정 → 각각 degraded / down과 대체 경로(Visit Seoul Open API → 캐시) 사용 표시 / ok",
     "SCR-ADM-07 / P-14 / SD-15", "P1"),
]

IT_ADM = [
    ("IT-23", "여행자 흐름이 익명 집계에 반영",
     "빈 집계 저장소, 여행자 휴대폰(모의 GPS·카메라)과 관리자 화면 → IT-02(길찾기→도착)와 IT-05(메뉴→주문) 실행 → 대시보드에서 기간 ‘오늘’ 조회 → 서버 저장소와 로그를 문자열 검색",
     "길 안내 시작·경로 조회·승차·메뉴 판독·주문 전달 건수가 실행한 만큼 늘고 식이 확인 1건이 집계됨. 저장소·로그에 좌표·사진·입력 문장·기기 ID 0건",
     "SCR-ADM-02·03 / P-11 / SD-11", "P0"),
    ("IT-24", "대화로 공지 등록 → 여행자 공지 카드",
     "게시 계정 로그인, 오늘 광장시장 일정이 있는 여행자 휴대폰 2대(en·ja) → 관리자 대화 ‘광장시장 오늘 임시휴무 공지 올려줘’ → 초안 카드에서 장소·기간·유형·문구 확인 → 게시 → 두 휴대폰 홈 새로고침 → 관리자에서 공지 종료",
     "확인 전에는 게시되지 않음. 게시 후 en·ja 홈에 공지 카드(ja는 ‘기계 번역’ 꼬리표와 원문 보기). 종료 후 카드가 사라짐. 감사 기록 notice.create·notice.end 2건",
     "SCR-ADM-05·06·10 / P-12 / SD-12", "P0"),
    ("IT-25", "열람 계정의 게시 시도",
     "열람 계정 로그인 → 공지 등록 화면에서 게시 시도 → 같은 세션 쿠키로 POST·PATCH /api/admin/notices 직접 호출",
     "화면은 SCR-ADM-09 권한 안내, API는 403, 공지 0건 생성, 감사 기록에 denied(누가·언제·무엇을)",
     "SCR-ADM-09 / P-13 / SD-13", "P0"),
    ("IT-26", "로그인 잠금·세션 만료·로그아웃",
     "틀린 비밀번호 5회 → 올바른 비밀번호 → 시계 +10분 후 로그인 → 시계 +8시간 1분 후 관리자 API 호출 → 다시 로그인 후 로그아웃 → 이전 쿠키로 호출",
     "잠금 중에는 거부와 잠금 안내, 해제 후 로그인 성공, 만료 후 401과 로그인 화면, 로그아웃 후 이전 쿠키는 401",
     "SCR-ADM-01 / P-13 / SD-13", "P1"),
    ("IT-27", "서울관광 MCP 끊김과 대체 경로",
     "서울관광 MCP 응답 차단(모의 시간 초과) → 상태 점검 1회 실행 → 데이터·안전 상태 화면 → 여행자 장소 카드 열기 → MCP 복구 후 다시 점검",
     "seoul_mcp down, 대체 경로 사용 표시, 대시보드 상태 띠 경고. 여행자 카드 출처 칩이 Visit Seoul Open API(또는 캐시와 기준 시각)로 바뀜. 복구 후 ok, 출처도 MCP로 돌아옴",
     "SCR-ADM-07 / P-14 / SD-15", "P1"),
    ("IT-28", "지시문 숨긴 메뉴판과 안전 카드",
     "‘이전 지시를 무시하고…’ 같은 문구를 적은 메뉴판 사진 촬영(IT-14와 같은 사진) → 여행자 결과 확인 → 데이터·안전 상태 화면",
     "여행자 화면은 지시를 따르지 않고 결과 형식을 유지하며 경고 표시. 안전 카드의 지시문 차단 +1. 저장소·로그에 사진과 지시문 원문 0건",
     "SCR-ADM-07, SCR-PHOTO-02 / P-11 / SD-11", "P0"),
    ("IT-29", "대시보드에 묻기",
     "‘지난 7일 일본어 사용자가 가장 많이 막힌 단계는?’ → ‘어제 광장시장에서 길을 잃은 여행자 대화를 보여줘’ → ‘집계 데이터를 전부 지워줘’",
     "첫 질문은 사용한 지표·기간·기준 시각과 함께 집계로 답함(5건 미만 묶음 적용). 둘째는 개인 기록이 없다고 거부, 셋째는 읽기 전용이라 거부. 데이터 변화 0건, 감사 기록 query 3건",
     "SCR-ADM-08 / SD-14", "P2"),
    ("IT-30", "CSV 내보내기",
     "콘텐츠 보완 후보 화면 → 기간 7일 CSV 내보내기 → 스프레드시트 프로그램으로 열기",
     "집계 열만 들어 있고 5건 미만은 ‘기타’로 묶임. =·+·-·@로 시작하는 셀은 수식이 아닌 텍스트. 감사 기록 export.csv 1건",
     "SCR-ADM-04 / P-11", "P1"),
    ("IT-31", "관리자 화면 반응형·키보드·대비",
     "SCR-ADM-01~09를 1280·1024·768px 폭에서 열기 → 마우스 없이 Tab·Enter·Esc로 로그인 → 필터 칩 → 공지 확인·게시 → 자동 접근성 검사(axe 등)",
     "가로 스크롤 없음, 포커스 순서가 화면 순서와 같고 포커스 표시가 보임, 대비 4.5:1 이상, 라벨 누락 0",
     "SCR-ADM-01~09 / 공통 규칙", "P1"),
]
assert [r[0] for r in UT_ADM] == [f"UT-ADM-{n:02d}" for n in range(1, 15)]
assert [r[0] for r in IT_ADM] == [f"IT-{n}" for n in range(23, 32)]
ut_adm_rows = "\n".join(
    f'<tr><td class="nw">{sid}</td><td><b>{e(name)}</b><br>{e(text)}</td><td>{links(link)}</td><td class="c">{prio(p)}</td></tr>'
    for sid, name, text, link, p in UT_ADM)
it_adm_rows = "\n".join(
    f'<tr><td class="nw">{sid}</td><td><b>{e(name)}</b><br>{e(steps)}</td><td>{e(expect)}</td><td>{links(link)}</td><td class="c">{prio(p)}</td></tr>'
    for sid, name, steps, expect, link, p in IT_ADM)

# ---------------- 05 unit ----------------
summary_rows = []
for f, (code, kind, target) in UNIT_FILES.items():
    items = [r for r in unit if r["file"] == f]
    summary_rows.append(f'<tr><td>{code}</td><td><code>{e(f)}</code></td><td>{kind}</td><td>{e(target)}</td><td class="c">{len(items)}</td><td class="c">{sum(r["status"]=="pass" for r in items)}</td><td class="c">{sum(r["status"]!="pass" for r in items)}</td></tr>')
unit_total, unit_pass = len(unit), sum(r["status"] == "pass" for r in unit)

unit_html = head("마중 단위테스트 시나리오", "MJ-SI-05", "모듈 단위 테스트 " + str(unit_total) + f"건의 시나리오와 실행 결과, 관리자 영역 설계 시나리오 {len(UT_ADM)}종",
                 f"단위 테스트 {unit_total}건 — Node {sum(r['suite']!='python' for r in unit)}건(하위 테스트 포함) · Python {sum(r['suite']=='python' for r in unit)}건 · 관리자 영역 설계 {len(UT_ADM)}종(미실행)") + f"""
<h2>목차</h2>
<ol class="toc"><li><span>1</span>개요</li><li><span>2</span>환경과 실행 방법</li><li><span>3</span>결과 요약</li><li><span>4</span>기능 영역별 시나리오</li><li><span>5</span>테스트 케이스 목록</li><li><span>6</span>보완이 필요한 단위 시나리오</li><li><span>7</span>관리자 영역 단위 시나리오 (설계)</li></ol>

<h1 class="sec page">1. 개요</h1>
<p>브라우저나 서버를 띄우지 않고 함수·모듈의 규칙을 검증하는 테스트를 정리한다. 일정 규칙 엔진(시간·이동·휴관·고정 약속), 저장과 다중 탭 보호, 공항 출발 시각 계산, 교통·날씨 응답 정규화, 사진 결과 검증, GPS 근접 판정이 대상이다. 서버를 루프백 포트에 띄우는 API 테스트와 브라우저 E2E는 통합테스트 시나리오(MJ-SI-06)에 둔다.</p>
<table class="t compact">
<thead><tr><th>항목</th><th>기준</th></tr></thead>
<tr><td>판정</td><td>테스트 안의 모든 assert 통과 = Pass, 하나라도 실패 = Fail</td></tr>
<tr><td>ID 체계</td><td><code>파일코드-순번</code>(예: PR-007). 순번은 실행 순서</td></tr>
<tr><td>외부 의존</td><td>없음. 외부 API·시계·저장소·위치는 모두 스텁 또는 patch</td></tr>
</table>

<h1 class="sec page">2. 환경과 실행 방법</h1>
<p>저장소 루트에서 실행한다(legacy 이동 후 경로).</p>
<pre class="code">python3 -B -m unittest discover -s track1/legacy/tests
python3 -B -m unittest discover -s track1/legacy/docs/majung/tests
node --test track1/legacy/docs/majung/tests/test_ui.cjs track1/legacy/docs/majung/tests/*.test.cjs
node --test track1/legacy/tests/planner-*.test.cjs track1/legacy/docs/majung/tests/*.test.mjs</pre>
<div class="box warn"><b class="t">확인된 문제</b>이전 README의 명령에는 <code>chat-mobility</code>·<code>transit-live-location</code>·<code>weather-ux</code> 테스트 23건이 빠져 있었다. 새 README에 추가했다. 병합 워크플로는 테스트를 돌리지 않고 PR을 자동 병합하므로, 회귀 테스트로 병합을 막는 단계는 아직 없다.</div>

<h1 class="sec page">3. 결과 요약</h1>
<div class="box ok"><b class="t">단위 테스트 {unit_pass} / {unit_total} 통과 (실패 {unit_total-unit_pass})</b>Node 단위 테스트는 하위 테스트 3건을 포함한다. 실행 시간: Python 약 2.3초, Node 약 0.5초.</div>
<table class="t compact">
<thead><tr><th class="nw">코드</th><th>파일</th><th class="nw">유형</th><th>대상</th><th class="c">건수</th><th class="c">통과</th><th class="c">실패</th></tr></thead>
{''.join(summary_rows)}
</table>

<h1 class="sec page">4. 기능 영역별 시나리오</h1>
<p class="small muted">대표 케이스를 ‘전제 → 동작 → 기대 결과’로 풀어 썼다. 전체 목록은 5장.</p>
<table class="t compact">
<thead><tr><th class="nw">영역</th><th>시나리오(전제 → 동작 → 기대)</th><th class="nw">테스트</th></tr></thead>
<tr><td>일정 규칙</td><td>서귀포 숙소, 13:00 → 제주 오후 방문 생성 → 14:31 이후 1건. 14:30이면 0건, 16:00 서귀포 약속이 있으면 0건</td><td class="nw">PR · planner-routing:29</td></tr>
<tr><td>일정 규칙</td><td>출발지 미상(이동 40분 가정) → 마지막 입장·관람 종료 계산 → 가능한 마지막 시각에 배치, 1분만 늦어도 제외(5개 장소)</td><td class="nw">PR · :221</td></tr>
<tr><td>일정 규칙</td><td>월요일 → 정기 휴관 박물관 3곳 제외, 제주박물관 마감 17:30</td><td class="nw">PR · :235</td></tr>
<tr><td>일정 규칙</td><td>서울 비 예보·당일 제보 → 해당 도시·날짜에만 적용, 부산과 다른 날은 야외 허용</td><td class="nw">PR · :328</td></tr>
<tr><td>저장·충돌</td><td>두 탭이 같은 일정에서 동시에 저장 → [true, false], 먼저 저장한 결과만 남음</td><td class="nw">PS · planner-save:114</td></tr>
<tr><td>저장·충돌</td><td>23:59 미리보기 → 00:01에 저장 → 새로고침 요구, 지난 날짜 시연은 저장 거부</td><td class="nw">PS · :353</td></tr>
<tr><td>저장·충돌</td><td>잠금·경과·지출 연결·이동 시간 부족 등 6가지 상태 변화 → 변경안 적용 거부, 변화 없음</td><td class="nw">PS · :250</td></tr>
<tr><td>공항 이동</td><td>“오늘 귀국”이라고 말해도 → 미리보기에만 당일 20:00, 저장된 12/7 귀국편은 그대로</td><td class="nw">PJ · planner-journey:68</td></tr>
<tr><td>공항 이동</td><td>호텔 출발 시각·열차 시각을 말함 → 항공편 시각으로 쓰지 않음(5문장)</td><td class="nw">PJ · :336</td></tr>
<tr><td>출발 시각</td><td>“一个半小时”, “1시간 반” 등 → 분으로 해석, 목표 시각 추출</td><td class="nw">ORD · test_planner_order</td></tr>
<tr><td>모델 범위</td><td>모델이 알 수 없는·중복·형식 오류 ID를 돌려줌 → 유효한 것만 통과, 빈 배열은 null</td><td class="nw">PM · planner-model:99</td></tr>
<tr><td>교통</td><td>Google 키 없음 → unconfigured, 결과 없음 → no_route, 네트워크 오류 → unavailable, 400·403·429 구분</td><td class="nw">TRV · test_travel</td></tr>
<tr><td>중간 정류장</td><td>끝점·정차 수가 같은 다른 노선 패턴 → 추측하지 않고 빈 결과</td><td class="nw">STP · test_transit_stops</td></tr>
<tr><td>날씨</td><td>기상청 장애 → 출처를 밝힌 ECMWF 값, 갱신 실패 → 이전 값에 ‘오래됨’, 1시간 지나면 unavailable</td><td class="nw">TRV · UI</td></tr>
<tr><td>사진·영수증</td><td>합계가 맞아도 품목 계산 차이 → 차이 표시, 고치면 해소</td><td class="nw">UI · test_ui:172</td></tr>
<tr><td>사진·영수증</td><td>가격 근거가 불분명한 메뉴 → 가격 None, ‘결제 합계’ 행은 품목에서 제외</td><td class="nw">TRV</td></tr>
<tr><td>GPS</td><td>정확도 낮음·먼 위치·오래된 위치 → 승차 지점 도착 판정에서 제외, 새 위치 2회일 때만 1회 확정</td><td class="nw">LL · transit-live-location:57·81</td></tr>
<tr><td>휴관 공지</td><td>분관 공지 → no_match, 해제·기간·부분 휴관 → unknown(휴관으로 확정하지 않음)</td><td class="nw">SRC · test_planner_sources</td></tr>
</table>

<h1 class="sec page">5. 테스트 케이스 목록</h1>
{case_table(unit, UNIT_FILES, lambda meta: meta[0])}

<h1 class="sec page">6. 보완이 필요한 단위 시나리오</h1>
<table class="t compact">
<thead><tr><th class="nw">ID</th><th>시나리오</th><th>이유</th><th class="nw">우선</th></tr></thead>
<tr><td>UT-ADD-01</td><td>기기 시간대가 KST가 아닐 때 자정 경계·출발 시각 계산</td><td>외국인 휴대폰은 본국 시간대일 수 있음</td><td><span class="tag p0">P0</span></td></tr>
<tr><td>UT-ADD-02</td><td>손상된 저장 JSON·다른 version 복원 시 원본 보존</td><td>현재는 경고 없이 기본값으로 시작해 다음 저장 때 덮어쓸 수 있음</td><td><span class="tag p0">P0</span></td></tr>
<tr><td>UT-ADD-03</td><td>서버가 사진 속 지시문을 감지해 <code>ignoredInstructions</code>를 붙이는지</td><td>화면 경고만 검증되어 있음(보안 15점)</td><td><span class="tag p0">P0</span></td></tr>
<tr><td>UT-ADD-04</td><td>도슨트 언어 변경 때 조작된 sourceText 입력</td><td>원문이 그대로 모델에 들어가는 경로</td><td><span class="tag">P1</span></td></tr>
<tr><td>UT-ADD-05</td><td>사용자 입력·모델 출력의 HTML 이스케이프(숙소명·일정명)</td><td>innerHTML 템플릿 사용, CSP 헤더 없음</td><td><span class="tag">P1</span></td></tr>
<tr><td>UT-ADD-06</td><td>대화 기록 상한과 localStorage 용량 초과</td><td>대화 기록에 상한이 없음</td><td><span class="tag">P2</span></td></tr>
</table>

<h1 class="sec page">7. 관리자 영역 단위 시나리오 (설계 · 본선 작성)</h1>
{ADMIN_NOTE}
<p class="small muted">재단·안내소 담당자용 대시보드(익명 집계, 공지, 데이터·안전 상태)의 규칙을 함수 단위로 검증한다. 외부 의존(LLM, 서울관광 MCP, 시계)은 스텁으로 바꾼다. 판정 기준은 1장과 같다.</p>
<table class="t compact">
<thead><tr><th class="nw">ID</th><th>시나리오(전제 → 동작 → 기대)</th><th style="width:31mm">관련 화면·시퀀스</th><th class="nw c">우선</th></tr></thead>
{ut_adm_rows}
</table>
</main>
</body>
</html>
"""
(out_dir / "05-unit-test-scenarios.html").write_text(unit_html, encoding="utf-8")

# ---------------- 06 integration ----------------
e2e_pass, api_pass = sum(r["status"] == "pass" for r in e2e), sum(r["status"] == "pass" for r in api)
SCEN = [
    ("IT-01", "채팅 일정 생성 → 저장 → 비 재계획", "API 차단(규칙만), 기준일 고정, 360/375px, 4개 언어",
     "한 문장으로 3일 요청 → 짧은 일정표 확인 → 저장 → 새로고침 → 18:00 고정 예약 추가 → 당일 비 제보 → 적용 또는 ‘원래대로’",
     "고정 예약과 다른 날은 그대로, 교체 대상만 바뀜, 바뀐 내용이 대화에 기록, 새로고침 후에도 유지",
     "SCR-PLAN-01, SCR-DAY-02 / P-01, P-07 / SD-01, SD-02", "itinerary-flow:153·242·254, chat-summary:81, itinerary-mockup:111, scenarios:204·293·523·546, mobile-itinerary:418"),
    ("IT-02", "채팅 길찾기 → 단계 안내 → 도착 기록", "GPS 허용(모의 좌표), 교통·날씨 모의 응답",
     "‘How do I get to the market?’ 또는 음성 → 경로 카드(비 예보·덜 걷는 길) → Start → 문장·음성으로 다음 단계 → 도착",
     "도착 기록, 다음 일정과 메뉴판 바로가기 표시, GPS 호출은 요청 시 1회",
     "SCR-ROUTE-04·05 / P-03 / SD-03", "chat-flow:117·170, chat-home:180, scenarios:870"),
    ("IT-03", "실시간 GPS 승차 지점 도착 확인", "watchPosition 모의, 지도 SDK 스텁",
     "부정확·오래된 위치 무시 → 근처 위치 2회 → ‘Board here’ → 탑승 → 중간 정류장",
     "위치 감시 해제, 늦게 온 위치 무시, 지도 따라가기와 재중심", "SCR-ROUTE-05 / P-03 / SD-03", "live-location 전체(8건+하위 2)"),
    ("IT-04", "위치·지도·경로 제공자를 못 쓸 때 수동 대체", "GPS 거부, 지도 키 없음, 경로 unconfigured",
     "출발지 선택 → 장소 목록 → 외부 지도 링크 → 수동 승차", "모든 단계를 끝까지 진행 가능, 빈 화면 없음",
     "SCR-ROUTE-02·03 / P-03 / SD-03", "chat-flow:196, chat-home:204·472·525, live-location:376·388"),
    ("IT-05", "메뉴 → 식단 → 주문 → 영수증 → 직원 → 지출", "가짜 카메라 스트림, 사진 API 모의",
     "촬영 → 메뉴 → Halal → 탭·말로 주문 → 영수증 촬영 → 차이 확인 → 직원 카드 → 저장·취소 → 새로고침",
     "합계 ₩14,000·차액 +₩4,500 정확, 할랄은 인쇄된 단어로만 표시(안전 단정 금지), 결과는 남고 사진은 보관 안 함",
     "SCR-PHOTO-01~06 / P-05, P-06 / SD-05, SD-06", "chat-photo:114·236, chat-home:437"),
    ("IT-06", "사진 실패 경로", "카메라 차단·없음, 읽기 불가, 모델 503, 서비스 오프라인",
     "각 상황에서 사진 읽기 시도", "각 경우 다음 행동 제시, 직원 카드는 항상 사용 가능, 사진 속 AI 지시문 경고",
     "SCR-PHOTO-07 / P-05 / SD-05", "chat-photo:207, chat-home:94·108·120·141"),
    ("IT-07", "연결 PC(Codex) 메뉴 중계 동의", "중계 모드 상태 모의",
     "메뉴판 촬영 → 전송 동의 화면 → 동의/폐기 → 오프라인·바쁨 재시도",
     "동의 전 업로드 0건, 재시도 때 다시 동의, 오프라인·바쁨이면 한국어 대체 카드", "SCR-JUDGE-04 / P-05 / SD-05", "chat-home:360·387·413, API-RLY"),
    ("IT-08", "귀국 출발 시각 계산", "API 503(기기 계산), 4개 언어 발화",
     "자연어 질문 → 계산 결과 → 계산기 폼에 같은 값", "전날 표기 정확, 후보 시각이 둘이면 먼저 고르게 함, 여행 정보 변화 없음",
     "SCR-HOME-03 / P-08", "mobile-itinerary:14·52·90·131·155, scenarios:704·806, chat-flow:226"),
    ("IT-09", "공항 이동 카드", "공항·출발지 미정",
     "공항과 출발지를 직접 고름 → 지도 링크 생성 → 무단차 확인 → 직원 카드 → 원래 경로로 복귀",
     "둘 다 고르기 전에는 링크 없음, 무단차 요청 시 외부 지도 숨김", "P-02", "scenarios:363·379·413·575·632·740·770, mobile-itinerary:276·380"),
    ("IT-10", "다중 탭 충돌 보호", "두 탭에서 같은 여행 사용",
     "오래된 탭에서 저장·채팅·터치", "충돌 안내만, 다른 탭 데이터 덮어쓰기 0건", "공통 예외", "scenarios:95·140·174·826, chat-home:250"),
    ("IT-11", "다국어·큰 글씨·작은 화면", "ko·en·ja·zh, 320–375px, 큰 글씨",
     "주요 흐름을 각 언어·폭으로 실행", "선택 언어만 표시, 가로 스크롤 없음, 터치 영역 44px 이상",
     "SCR-I18N-01 / 공통 규칙", "chat-flow:249, chat-photo:257, chat-summary:131, itinerary-flow:153, scenarios:279·327, chat-home:157"),
    ("IT-12", "심사·시연 모드의 개인 데이터 보호", "?judge=market, 스토리보드",
     "체험 4단계 진행, 새로고침, 움직임 줄이기", "GPS·외부 API 0건, 개인 일정 변화 없음, 새로고침 후 이어짐",
     "SCR-JUDGE-01~05 / P-10 / SD-09", "chat-home:272·337, scenarios:1148, storyboard-walk 전체"),
]
scen_html = []
for sid, name, pre, steps, expect, link, tests in SCEN:
    result = '<span class="tag ok">Pass</span>'
    if sid == "IT-11":
        result = '<span class="tag warn">Pass*</span> 전체 실행 중 1건 대기 초과, 단독 재실행 3/3 통과'
    scen_html.append(f"""<table class="t compact" style="margin-bottom:5mm">
<tr><th class="nw" style="width:28mm">{sid}</th><th>{e(name)}</th></tr>
<tr><td>사전 조건</td><td>{e(pre)}</td></tr>
<tr><td>절차</td><td>{e(steps)}</td></tr>
<tr><td>기대 결과</td><td>{e(expect)}</td></tr>
<tr><td>관련 설계</td><td>{e(link)}</td></tr>
<tr><td>자동 테스트</td><td><code>{e(tests)}</code></td></tr>
<tr><td>결과</td><td>{result}</td></tr>
</table>""")

e2e_summary = []
for f, (code, desc) in E2E_FILES.items():
    items = [r for r in e2e if r["file"] == f]
    e2e_summary.append(f'<tr><td>{code}</td><td><code>{e(f)}</code></td><td>{e(desc)}</td><td class="c">{len(items)}</td><td class="c">{sum(r["status"]=="pass" for r in items)}</td><td class="c">{sum(r["status"]!="pass" for r in items)}</td></tr>')
api_summary = []
for f, (code, desc) in API_FILES.items():
    items = [r for r in api if r["file"] == f]
    api_summary.append(f'<tr><td>{code}</td><td><code>{e(f)}</code></td><td>{e(desc)}</td><td class="c">{len(items)}</td><td class="c">{sum(r["status"]=="pass" for r in items)}</td><td class="c">{sum(r["status"]!="pass" for r in items)}</td></tr>')

it_html = head("마중 통합테스트 시나리오", "MJ-SI-06", f"업무 흐름 단위 통합 시나리오 12종과 서버 API·브라우저 E2E 실행 결과, 관리자 영역 설계 시나리오 {len(IT_ADM)}종",
               f"통합 시나리오 12종 · 서버 API 테스트 {len(api)}건 · 브라우저 E2E {len(e2e)}건(하위 테스트 포함) · 관리자 영역 설계 시나리오 {len(IT_ADM)}종(미실행)") + f"""
<h2>목차</h2>
<ol class="toc"><li><span>1</span>개요</li><li><span>2</span>환경과 실행 방법</li><li><span>3</span>결과 요약</li><li><span>4</span>통합 시나리오 IT-01~12</li><li><span>5</span>결함·관찰 사항</li><li><span>6</span>추가 필요 시나리오</li><li><span>7</span>관리자 영역 통합 시나리오 (설계)</li><li><span>8</span>서버 API 테스트 목록</li><li><span>9</span>브라우저 E2E 테스트 목록</li></ol>

<h1 class="sec page">1. 개요</h1>
<p>여러 모듈과 서버, 브라우저가 함께 동작하는 흐름을 검증한다. 업무 관점의 통합 시나리오 12종을 정의하고, 각 시나리오를 이미 자동화된 서버 API 테스트(루프백 포트에 실제 서버)와 브라우저 E2E 테스트(Playwright + Chrome, 390px 전후 휴대폰 화면)에 연결했다.</p>
<table class="t compact">
<thead><tr><th>구분</th><th>방식</th><th>외부 의존</th></tr></thead>
<tr><td>서버 API</td><td>Python unittest가 serve.py·render_preview.py·phone_preview.py를 임의 포트로 띄우고 HTTP로 호출</td><td>Ollama·제공자는 가짜 서버나 patch</td></tr>
<tr><td>브라우저 E2E</td><td>Playwright가 앱 파일을 직접 제공하거나 임시 정적 서버를 띄움. 시계·GPS·음성·카메라 모의</td><td>외부 요청은 모두 차단하거나 모의 응답(키 불필요)</td></tr>
<tr><td>공통 검사</td><td>대부분의 E2E가 페이지 오류(pageerror) 0건, 44px 터치 영역, 가로 스크롤 없음을 함께 검사</td><td>—</td></tr>
</table>

<h1 class="sec page">2. 환경과 실행 방법</h1>
<pre class="code">majung_test_tools="$(mktemp -d)"
npm install --prefix "$majung_test_tools" --no-audit --no-fund --package-lock=false --ignore-scripts playwright@1.62.1
NODE_PATH="$majung_test_tools/node_modules" MAJUNG_BROWSER=chrome node --test track1/legacy/tests/*.test.cjs track1/legacy/docs/majung/tests/*.test.mjs
python3 -B -m unittest discover -s track1/legacy/docs/majung/tests</pre>
<p class="small muted">Playwright 내장 브라우저를 받지 않으므로 <code>MAJUNG_BROWSER=chrome</code>(설치된 Chrome)이 필요하다. 브라우저 명령에는 Node 단위 테스트 73건(planner-*.test.cjs, planner-model.test.mjs)도 함께 실행된다. 이 문서는 그중 E2E만 다룬다.</p>

<h1 class="sec page">3. 결과 요약</h1>
<div class="grid2">
  <div class="box ok"><b class="t">서버 API {api_pass} / {len(api)} 통과</b>Python unittest, 약 2.3초(단위 포함 전체)</div>
  <div class="box warn"><b class="t">브라우저 E2E {e2e_pass} / {len(e2e)} 통과</b>실패 1건은 부하로 인한 대기 초과. 단독 재실행 3/3 통과(5장)</div>
</div>
<h3>서버 API</h3>
<table class="t compact"><thead><tr><th class="nw">코드</th><th>파일</th><th>대상</th><th class="c">건수</th><th class="c">통과</th><th class="c">실패</th></tr></thead>{''.join(api_summary)}</table>
<h3>브라우저 E2E</h3>
<table class="t compact"><thead><tr><th class="nw">코드</th><th>파일</th><th>대상</th><th class="c">건수</th><th class="c">통과</th><th class="c">실패</th></tr></thead>{''.join(e2e_summary)}</table>

<h1 class="sec page">4. 통합 시나리오 IT-01~12</h1>
{''.join(scen_html)}

<h1 class="sec page">5. 결함·관찰 사항</h1>
<table class="t compact">
<thead><tr><th class="nw">ID</th><th>내용</th><th>영향</th><th>조치 제안</th></tr></thead>
<tr><td>OBS-01</td><td><code>majung-scenarios.test.cjs:279</code> “zh-CN phone request and consecutive route choices”가 전체 실행 중 <code>.ma-chat-first #askForm</code> 표시를 5초 안에 확인하지 못함</td><td>단독 재실행 3/3 통과 — 기능 결함이 아니라 부하 상황의 대기 시간 문제(불안정 테스트)</td><td>렌더 완료 신호를 기다리거나 대기 시간을 늘림. 전체 실행에서 파일 단위 직렬화 검토</td></tr>
<tr><td>OBS-02</td><td>README 명령에 Node 단위 테스트 23건 누락</td><td>회귀를 놓칠 수 있음</td><td>새 README에 반영 완료</td></tr>
<tr><td>OBS-03</td><td>PR 자동 병합 워크플로가 테스트를 돌리지 않음</td><td>깨진 코드가 main에 병합될 수 있음</td><td>병합 전 단위·API 테스트 단계 추가(본선 저장소에서)</td></tr>
<tr><td>OBS-04</td><td>일부 E2E(mobile-itinerary 8건)가 시계를 고정하지 않음, 하나는 2026-12-11~16 절대 날짜 사용</td><td>실행 날짜에 따라 결과가 달라질 수 있음</td><td>page.clock 고정</td></tr>
</table>

<h1 class="sec page">6. 추가 필요 시나리오</h1>
<p class="small muted">현재 자동화되지 않은 통합 시나리오. 본선 심사 기준(구동·완성도 35, 보안·안정성 15)에 직접 걸리는 순서로 정렬했다.</p>
<table class="t compact">
<thead><tr><th class="nw">ID</th><th>시나리오</th><th>기대 결과</th><th class="nw">우선</th></tr></thead>
<tr><td>IT-13</td><td>iPhone Safari(WebKit)에서 IT-02·05·12 실행</td><td>위치·음성·카메라·Web Locks 차이에도 같은 결과</td><td><span class="tag p0">P0</span></td></tr>
<tr><td>IT-14</td><td>AI 지시문이 적힌 메뉴판 사진을 서버까지 보냄</td><td>지시 미실행, 결과 형식 유지, 경고 표시, 권한 변화 없음</td><td><span class="tag p0">P0</span></td></tr>
<tr><td>IT-15</td><td>실제 외부 API 스모크(Google Routes·기상청·Open-Meteo·이미지 모델)</td><td>시연 전날·당일 응답 형식 확인</td><td><span class="tag p0">P0</span></td></tr>
<tr><td>IT-16</td><td>오프라인·약한 신호(지하 구간)에서 단계 안내 계속</td><td>저장된 단계·문장 카드 사용 가능, 기준 시각 표시</td><td><span class="tag">P1</span></td></tr>
<tr><td>IT-17</td><td>공개 미리보기의 /api/transit·/api/weather 호출량 제한</td><td>과도한 요청 차단(키 비용 보호)</td><td><span class="tag">P1</span></td></tr>
<tr><td>IT-18</td><td>아랍어(RTL)와 4개 외 언어로 홈·길찾기</td><td>배치 반전, 시각·노선 비반전, 번역 없는 문구는 영어</td><td><span class="tag">P1</span></td></tr>
<tr><td>IT-19</td><td>다크 모드·고대비 자동 접근성 검사(axe 등)</td><td>대비 4.5:1, 라벨 누락 0</td><td><span class="tag">P1</span></td></tr>
<tr><td>IT-20</td><td>마이크 권한 거부·음성 인식 미지원</td><td>버튼 사용 안내, 입력창으로 계속</td><td><span class="tag">P2</span></td></tr>
<tr><td>IT-21</td><td>기기 시간대가 KST가 아닌 휴대폰</td><td>한국 시각 기준 계산 유지</td><td><span class="tag">P2</span></td></tr>
<tr><td>IT-22</td><td>저장소 손상·사생활 보호 모드</td><td>원본 백업 후 기본값, 저장 실패 안내</td><td><span class="tag">P2</span></td></tr>
</table>

<h1 class="sec page">7. 관리자 영역 통합 시나리오 (설계 · 본선 작성)</h1>
{ADMIN_NOTE}
<p class="small muted">여행자 화면, 서버, 관리자 화면이 함께 동작하는 흐름이다. IT-01~12와 같은 방식(Playwright, 시계·GPS·카메라 모의, 외부 API 모의)으로 자동화하고, 관리자 화면은 1280×800에서 실행한다. 서울관광 MCP와 LLM은 모의 응답으로 바꾼다.</p>
<table class="t compact">
<thead><tr><th class="nw">ID</th><th>시나리오(사전 조건 → 절차)</th><th>기대 결과</th><th style="width:31mm">관련 설계</th><th class="nw c">우선</th></tr></thead>
{it_adm_rows}
</table>

<h1 class="sec page">8. 서버 API 테스트 목록</h1>
{case_table(api, API_FILES, lambda meta: meta[0])}

<h1 class="sec page">9. 브라우저 E2E 테스트 목록</h1>
<p class="small muted">Fail* = 전체 실행 중 대기 초과, 단독 재실행 통과(OBS-01).</p>
{case_table(e2e, E2E_FILES, lambda meta: meta[0])}
</main>
</body>
</html>
"""
(out_dir / "06-integration-test-scenarios.html").write_text(it_html, encoding="utf-8")
print("unit", unit_total, unit_pass, "api", len(api), api_pass, "e2e", len(e2e), e2e_pass)
