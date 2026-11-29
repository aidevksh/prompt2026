# Track 1 — 마중 Majung

**Track 1. 내 손안의 AI 컨시어지** 출품작입니다. 마중은 여행 전·중·후를 하나의 대화로 잇는 서울 AI 컨시어지입니다. 입력칸 대신 말·사진·한 번의 확인으로 움직이고, 48개 언어와 큰 글씨·음성 안내로 외국인·고령자·장애인이 같은 방식으로 씁니다. 재단 담당자는 관리자 대시보드에서 개인정보 없이 여행자가 막힌 지점을 봅니다.

| 여행 중 홈 | 비 오는 날 경로 | 할랄 확인 | 한국어 주문 | 일본어 (기기 언어) | 다크 모드 |
| :---: | :---: | :---: | :---: | :---: | :---: |
| <img src="docs/media/home.jpg" width="130" alt="여행 중 홈"> | <img src="docs/media/route-rain.jpg" width="130" alt="비 오는 날 경로"> | <img src="docs/media/menu-halal.jpg" width="130" alt="할랄 확인"> | <img src="docs/media/order.jpg" width="130" alt="한국어 주문"> | <img src="docs/media/home-ja.jpg" width="130" alt="일본어 홈"> | <img src="docs/media/home-dark.jpg" width="130" alt="다크 모드"> |

<img src="docs/media/admin-notice.jpg" width="100%" alt="관리자 공지 등록">

<sub>관리자 콘솔의 공지 등록(설계 시안 · 예시 데이터). “광장시장 12월 25일 휴무 공지 올려줘” 한 문장으로 초안을 만들고, 확인 한 번으로 게시하면 그날 일정이 있는 여행자의 카드에 바로 나타난다.</sub>

```mermaid
flowchart LR
  A["여행 전<br>말로 일정·조건 등록"] --> B["여행 중<br>우천 경로 재설계"]
  B --> C["여행 중<br>메뉴판 식이 확인·한국어 주문"]
  C --> D["여행 후<br>하루 정리·영수증 확인"]
  B -. 익명 집계 .-> E["관리자 대시보드"]
  C -. 익명 집계 .-> E
  E -. 공지 카드 .-> B
```

| 위치 | 내용 |
| --- | --- |
| [`docs/application/`](docs/application/) | 참가 신청서 최종안(칸별 원고, 반영 위치, 제출 체크리스트) |
| [`docs/strategy/`](docs/strategy/) | 신청·본선 전략 |
| [`docs/si/`](docs/si/) | SI 표준산출물 6종 |
| [`docs/media/`](docs/media/) | README용 화면 이미지(번호 표시 없는 캡처) |
| [`tools/`](tools/) | Track 1 전용 생성 도구(화면 캡처, 테스트 문서 생성) |
| [`legacy/`](legacy/) | 대회 전 기획·사용자 검증에 쓴 시안 앱, 테스트, 리서치. 본선 코드에 쓰지 않음 |

## 산출물

| 문서 | PDF | 원본 |
| --- | --- | --- |
| 참가 신청서 최종안 | [track1-application.pdf](docs/application/track1-application.pdf) | [html](docs/application/track1-application.html) · [칸별 원고](docs/application/track1-form-fields.md) |
| 신청·본선 전략 | [track1-application-strategy.pdf](docs/strategy/track1-application-strategy.pdf) | [html](docs/strategy/track1-application-strategy.html) |
| 화면설계서 (여행자 30종 + 관리자 10종) | [01-screen-design.pdf](docs/si/01-screen-design.pdf) | [html](docs/si/01-screen-design.html) |
| 프로세스 흐름도 | [02-process-flow.pdf](docs/si/02-process-flow.pdf) | [html](docs/si/02-process-flow.html) |
| ERD (논리 데이터 모델) | [03-erd.pdf](docs/si/03-erd.pdf) | [html](docs/si/03-erd.html) |
| 시퀀스 다이어그램 | [04-sequence-diagrams.pdf](docs/si/04-sequence-diagrams.pdf) | [html](docs/si/04-sequence-diagrams.html) |
| 단위테스트 시나리오 | [05-unit-test-scenarios.pdf](docs/si/05-unit-test-scenarios.pdf) | [html](docs/si/05-unit-test-scenarios.html) |
| 통합테스트 시나리오 | [06-integration-test-scenarios.pdf](docs/si/06-integration-test-scenarios.pdf) | [html](docs/si/06-integration-test-scenarios.html) |

- SI 산출물은 legacy 시안의 `main` 기준 버전 `498d20c`(2026-11-29)를 대상으로 작성했습니다.
- 관리자 영역(재단·관광안내소 담당자용 콘솔)은 legacy 코드에 없는 **설계안**이고 본선에서 구현합니다. 화면은 `docs/si/mock/admin-mock.html`(기능 없는 정적 시안)에서 캡처했습니다.
- SI 문서 속 Render 관련 내용(SD-05 메뉴 중계, SD-10 미리보기 로그인, 서버 API 테스트의 Render 항목)은 `498d20c` 당시 구성을 기록한 것입니다. Render 배포는 2026-11-29에 중단했습니다.

## legacy 시안 실행

저장소 루트에서 실행한 뒤 [http://127.0.0.1:8765/](http://127.0.0.1:8765/)을 엽니다. 광장시장 3분 체험은 [http://127.0.0.1:8765/?judge=market#home](http://127.0.0.1:8765/?judge=market#home)에서 볼 수 있습니다. 키가 없어도 예시 데이터로 끝까지 진행됩니다.

```sh
python3 -B track1/legacy/docs/majung/serve.py
```

실제 경로·지도·날씨·사진 분석이 필요하면 서버를 실행하는 환경에 아래 변수를 설정합니다. 키는 저장소에 넣지 않습니다.

| 기능 | 환경 변수 |
| --- | --- |
| 대중교통 경로 | `MAJUNG_GOOGLE_ROUTES_KEY` |
| 지도와 GPS 핀 | `MAJUNG_GOOGLE_MAPS_BROWSER_KEY` (경로 키와 다른 별도의 브라우저 키) |
| 기상청 예보 (선택) | `MAJUNG_KMA_SERVICE_KEY`. 없으면 ECMWF 예보를 씁니다 |
| 메뉴판·영수증·도슨트 사진 | `MAJUNG_OPENAI_API_KEY` 또는 Codex CLI와 `MAJUNG_IMAGE_PROVIDER=codex` |

환경 변수 설명은 [`legacy/docs/majung-feature-guide.md`](legacy/docs/majung-feature-guide.md)에 있습니다. 그 문서의 Render 배포 절차는 기록으로만 남깁니다.

## 테스트

Playwright는 임시 폴더에만 설치합니다. 팀에서 확인한 환경은 macOS Chrome, Node.js 25, Python 3.14, Playwright 1.62.1입니다.

```sh
python3 -B -m unittest discover -s track1/legacy/tests
python3 -B -m unittest discover -s track1/legacy/docs/majung/tests
node --test track1/legacy/docs/majung/tests/test_ui.cjs track1/legacy/docs/majung/tests/*.test.cjs

majung_test_tools="$(mktemp -d)"
npm install --prefix "$majung_test_tools" --no-audit --no-fund --package-lock=false --ignore-scripts playwright@1.62.1
NODE_PATH="$majung_test_tools/node_modules" MAJUNG_BROWSER=chrome node --test track1/legacy/tests/*.test.cjs track1/legacy/docs/majung/tests/*.test.mjs
```

2026-11-29 기준 결과입니다. 자세한 내용은 단위·통합 테스트 시나리오 문서에 있습니다.

- 단위 테스트: 209건 모두 통과 (Node 143건, Python 66건)
- 서버 API 통합 테스트: 34건 모두 통과
- 브라우저 E2E: 149건 중 148건 통과. 실패한 1건은 전체 실행 부하에서 생긴 대기 시간 초과이고, 단독 재실행에서는 3회 모두 통과했습니다.
