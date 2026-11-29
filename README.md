# 마중 Majung

서울에 처음 온 외국인 여행자가 길, 날씨, 메뉴판, 일정 변경 같은 현장 문제를 **대화·음성·사진 한 줄기**로 해결하도록 돕는 AI 여행 비서입니다. 2026 서울관광 프롬프톤 **Track 1. 내 손안의 AI 컨시어지** 출품을 준비하는 저장소입니다.

## 저장소 구성

| 위치 | 내용 |
| --- | --- |
| [`docs/`](docs/) | 대회 준비 산출물. SI 표준산출물 6종(PDF와 HTML 원본), Track 1 신청·본선 전략, 참가 신청서 최종안 |
| [`legacy/`](legacy/) | 대회 전 기획·사용자 검증에 쓴 시안 앱, 테스트, 리서치 자료. 원래 README는 [`legacy/README.md`](legacy/README.md) |
| `render.yaml` | legacy 시안의 Render 미리보기 배포 설정 |
| `.github/workflows/` | 팀원이 연 PR을 `main`에 자동 병합하는 워크플로 |

### 대회 규정과 이 저장소의 관계

대회 FAQ는 사전에 개발한 서비스나 기존 소스코드를 본선에서 그대로 쓰지 못하게 합니다. 그래서 대회 전 자료는 두 갈래로 나눴습니다.

- `docs/`: 설계 산출물입니다. 무엇을 어떻게 만들고 검증할지 정한 문서입니다.
- `legacy/`: 사전 검증에 쓴 시안입니다. 본선 코드에 가져다 쓰지 않습니다.

본선 코드는 2026-12-11 16:00 이후 새 디렉터리에서 첫 커밋부터 작성합니다. 현장 개발 여부는 커밋 시각으로 확인할 수 있습니다.

## 산출물 (`docs/`)

| 문서 | PDF | 원본 |
| --- | --- | --- |
| 화면설계서 | [01-screen-design.pdf](docs/si/01-screen-design.pdf) | [html](docs/si/01-screen-design.html) |
| 프로세스 흐름도 | [02-process-flow.pdf](docs/si/02-process-flow.pdf) | [html](docs/si/02-process-flow.html) |
| ERD (논리 데이터 모델) | [03-erd.pdf](docs/si/03-erd.pdf) | [html](docs/si/03-erd.html) |
| 시퀀스 다이어그램 | [04-sequence-diagrams.pdf](docs/si/04-sequence-diagrams.pdf) | [html](docs/si/04-sequence-diagrams.html) |
| 단위테스트 시나리오 | [05-unit-test-scenarios.pdf](docs/si/05-unit-test-scenarios.pdf) | [html](docs/si/05-unit-test-scenarios.html) |
| 통합테스트 시나리오 | [06-integration-test-scenarios.pdf](docs/si/06-integration-test-scenarios.pdf) | [html](docs/si/06-integration-test-scenarios.html) |
| Track 1 신청·본선 전략 | [track1-application-strategy.pdf](docs/strategy/track1-application-strategy.pdf) | [html](docs/strategy/track1-application-strategy.html) |
| Track 1 참가 신청서 최종안 | [track1-application.pdf](docs/application/track1-application.pdf) | [html](docs/application/track1-application.html) · [칸별 원고](docs/application/track1-form-fields.md) |

SI 산출물은 legacy 시안의 `main` 기준 버전 `498d20c`(2026-11-29)를 대상으로 작성했습니다. HTML 원본은 `docs/assets/doc.css`를 공통으로 씁니다. 다이어그램은 Mermaid 11로 그립니다.

## legacy 시안 실행

저장소 루트에서 실행한 뒤 [http://127.0.0.1:8765/](http://127.0.0.1:8765/)을 엽니다. 광장시장 3분 체험은 [http://127.0.0.1:8765/?judge=market#home](http://127.0.0.1:8765/?judge=market#home)에서 볼 수 있습니다. 키가 없어도 예시 데이터로 끝까지 진행됩니다.

```sh
python3 -B legacy/docs/majung/serve.py
```

실제 경로·지도·날씨·사진 분석이 필요하면 서버를 실행하는 환경에 아래 변수를 설정합니다. 키는 저장소에 넣지 않습니다.

| 기능 | 환경 변수 |
| --- | --- |
| 대중교통 경로 | `MAJUNG_GOOGLE_ROUTES_KEY` |
| 지도와 GPS 핀 | `MAJUNG_GOOGLE_MAPS_BROWSER_KEY` (경로 키와 다른 별도의 브라우저 키) |
| 기상청 예보 (선택) | `MAJUNG_KMA_SERVICE_KEY`. 없으면 ECMWF 예보를 씁니다 |
| 메뉴판·영수증·도슨트 사진 | `MAJUNG_OPENAI_API_KEY` 또는 Codex CLI와 `MAJUNG_IMAGE_PROVIDER=codex` |

팀 공용 미리보기 주소는 [majung-mobility-preview.onrender.com](https://majung-mobility-preview.onrender.com/)이고 사용자 이름은 `majung`입니다. 비밀번호는 저장소에 적지 않고 팀 내부 채널에서 공유합니다. 설정과 배포 절차는 [`legacy/docs/majung-feature-guide.md`](legacy/docs/majung-feature-guide.md)에 있습니다.

## 테스트

Playwright는 임시 폴더에만 설치합니다. 팀에서 확인한 환경은 macOS Chrome, Node.js 25, Python 3.14, Playwright 1.62.1입니다.

```sh
python3 -B -m unittest discover -s legacy/tests
python3 -B -m unittest discover -s legacy/docs/majung/tests
node --test legacy/docs/majung/tests/test_ui.cjs legacy/docs/majung/tests/*.test.cjs

majung_test_tools="$(mktemp -d)"
npm install --prefix "$majung_test_tools" --no-audit --no-fund --package-lock=false --ignore-scripts playwright@1.62.1
NODE_PATH="$majung_test_tools/node_modules" MAJUNG_BROWSER=chrome node --test legacy/tests/*.test.cjs legacy/docs/majung/tests/*.test.mjs
```

2026-11-29 기준 결과는 아래와 같습니다. 자세한 내용은 단위·통합 테스트 시나리오 문서에 있습니다.

- 단위 테스트: 209건 모두 통과 (Node 143건, Python 66건)
- 서버 API 통합 테스트: 34건 모두 통과
- 브라우저 E2E: 149건 중 148건 통과
  - 실패한 1건은 전체 실행 부하에서 생긴 대기 시간 초과입니다. 단독 재실행에서는 3회 모두 통과했습니다.

## 보안 원칙

- **키:** API 키와 비밀값은 실행 환경 변수로만 다룹니다. 2026-11-29에 저장소 전체 기록을 검사했고 키는 없었습니다.
- **위치:** 정밀 위치는 경로 조회에만 씁니다.
- **사진:** 판독이 끝나면 폐기합니다.
- **사진 속 글자:** 분석할 데이터로만 취급하고, 그 안의 지시문은 따르지 않습니다.
- **쓰기 권한:** 팀원 3명에게만 있습니다. 팀원이 연 PR은 워크플로가 `main`에 자동 병합합니다.
