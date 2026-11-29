# 2026 서울관광 프롬프톤 — 마중 팀

생성형 AI로 서울관광 서비스를 만드는 **2026 서울관광 프롬프톤**에 두 트랙으로 출품합니다. 이 저장소에는 두 출품작의 설계 산출물, 신청서, 리서치를 트랙별 디렉터리로 나눠 둡니다.

<table>
<tr>
<td width="50%" valign="top">

### Track 1 · 내 손안의 AI 컨시어지
**마중 Majung** — 여행 전·중·후를 하나의 대화로 잇는 서울 AI 컨시어지

<img src="track1/docs/media/home.jpg" width="31%" alt="마중 여행 중 홈"> <img src="track1/docs/media/route-rain.jpg" width="31%" alt="비 오는 날 경로"> <img src="track1/docs/media/menu-halal.jpg" width="31%" alt="할랄 확인">

[`track1/`](track1/) · [신청서](track1/docs/application/track1-application.pdf) · [화면설계서](track1/docs/si/01-screen-design.pdf)

</td>
<td width="50%" valign="top">

### Track 2 · 서울관광 데이터의 재발견
**서울관광 리빙 위키** — 재단 공식 데이터로 LLM이 쓰고, 고치고, 연결하는 다국어 지식베이스

<img src="track2/docs/media/wiki-place.jpg" width="100%" alt="리빙 위키 장소 페이지">

[`track2/`](track2/) · [신청서](track2/docs/application/track2-application.pdf) · [아이디어 리서치](track2/docs/strategy/track2-ideas.pdf)

</td>
</tr>
</table>

> 2026-11-29 오후에 디렉터리를 트랙별로 나눴습니다. Track 1 참가 신청서에 적힌 `docs/`와 `legacy/`는 지금 [`track1/docs/`](track1/docs/)와 [`track1/legacy/`](track1/legacy/)입니다.

## Track 1 — 마중

여행자가 입력칸을 채우지 않아도 되는 서울 여행 비서입니다. 말하거나 사진을 찍으면 LLM이 일정·조건·메뉴를 알아듣고 한 번만 확인받습니다.

- **여행 전·중·후 전체:** 말로 일정과 조건 등록 → 비 예보에 따른 경로 재설계, 메뉴판 식이 확인과 한국어 주문 → 하루 정리와 영수증 확인
- **입력 대신 대화·음성:** 버튼·말·사진 어느 쪽으로 시작해도 같은 대화 카드
- **누구나:** 기기 언어를 따르는 48개 언어, 말 한마디로 켜는 큰 글씨·음성 읽기로 외국인·고령자·장애인이 같은 방식으로 씀
- **재단용 관리자 대시보드:** 개인정보 없이 여행자가 막힌 지점을 보고, 공지를 말로 올림

```mermaid
flowchart LR
  A["여행 전<br>말로 일정·조건 등록"] --> B["여행 중<br>우천 경로 재설계"]
  B --> C["여행 중<br>메뉴판 식이 확인·한국어 주문"]
  C --> D["여행 후<br>하루 정리·영수증 확인"]
  B -. 익명 집계 .-> E["관리자 대시보드<br>막힌 지점·공지"]
  C -. 익명 집계 .-> E
  E -. 공지 카드 .-> B
```

| 여행 중 홈 | 비 오는 날 경로 | 비 변경안 | 할랄 확인 | 한국어 주문 |
| :---: | :---: | :---: | :---: | :---: |
| <img src="track1/docs/media/home.jpg" width="150" alt="여행 중 홈"> | <img src="track1/docs/media/route-rain.jpg" width="150" alt="비 오는 날 경로"> | <img src="track1/docs/media/rain-plan.jpg" width="150" alt="비 변경안"> | <img src="track1/docs/media/menu-halal.jpg" width="150" alt="할랄 확인"> | <img src="track1/docs/media/order.jpg" width="150" alt="한국어 주문"> |
| **일본어 (기기 언어)** | **다크 모드** | **심사 체험** | **재단 공지 카드** | |
| <img src="track1/docs/media/home-ja.jpg" width="150" alt="일본어 홈"> | <img src="track1/docs/media/home-dark.jpg" width="150" alt="다크 모드"> | <img src="track1/docs/media/judge-route.jpg" width="150" alt="심사 체험 경로 선택"> | <img src="track1/docs/media/notice-card.jpg" width="150" alt="여행자 공지 카드"> | |

<img src="track1/docs/media/admin-dashboard.jpg" width="100%" alt="관리자 대시보드">

<sub>관리자 대시보드(설계 시안 · 예시 데이터). 막힌 지점, 언어별 이용, 유입 채널, 데이터 상태를 한 화면에서 보고, 아래 입력창에 말로 공지를 등록한다.</sub>

## Track 2 — 서울관광 리빙 위키

재단 공식 관광 데이터를 ‘조회하는 목록’에서 ‘쌓이고 스스로 점검하는 지식’으로 바꿉니다. 안드레 카파시의 [LLM 위키 패턴](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)(2026-04)을 재단 데이터에 적용했습니다.

```mermaid
flowchart LR
  subgraph RAW["① 원천 · 데이터 레이크"]
    M["서울관광 MCP<br>5분류 · 7개 언어"]
    S["샘플 데이터셋 · 공공데이터"]
  end
  O["② 스키마 · 온톨로지<br>8가지 타입과 관계"]
  W["③ 위키 · LLM 위키<br>문장마다 출처"]
  L["④ 점검 · BI<br>공백 · 모순 · 낡은 정보"]
  X["⑤ 배포 · MCP 서버<br>다른 AI가 재사용"]
  M --> W
  S --> W
  O --> W
  W --> L
  L -- 검토 대기열 --> W
  W --> X
```

| 층 | 무엇을 하나 |
| --- | --- |
| ① 원천 = 데이터 레이크 | 서울관광 MCP·Open API·샘플 데이터를 고치지 않고 스냅샷으로 쌓는다(DuckLake). 무엇이 언제 바뀌었는지 남는다 |
| ② 스키마 = 온톨로지 | 장소·행사·지역·테마·코스·언어판·사실·출처의 관계와 작성 규칙 |
| ③ 위키 = LLM 위키 | 사실(Claim)을 인용해 문장을 쓰는 다국어 페이지. 인용 없는 숫자·날짜는 게시되지 않는다 |
| ④ 점검 = BI | 언어판 공백·끝난 행사·언어 간 모순을 수요 순으로 검토 대기열에 보낸다 |
| ⑤ 배포 = MCP | `wiki_search` · `wiki_page` · `graph_neighbors` · `lint_report` 읽기 전용 도구 |

| 장소 페이지 (출처 각주) | 점검 대시보드 |
| :---: | :---: |
| <img src="track2/docs/media/wiki-place.jpg" width="100%" alt="장소 페이지"> | <img src="track2/docs/media/wiki-lint.jpg" width="100%" alt="점검 대시보드"> |
| **관계 그래프 (온톨로지)** | **질의와 ‘페이지로 저장’** |
| <img src="track2/docs/media/wiki-graph.jpg" width="100%" alt="관계 그래프"> | <img src="track2/docs/media/wiki-query.jpg" width="100%" alt="질의와 페이지 저장"> |

<sub>Track 2는 설계 단계라 화면은 기능 없는 정적 시안(예시 데이터)입니다. 본선 코드는 현장에서 새로 작성합니다.</sub>

## 저장소 구성

| 디렉터리 | 내용 |
| --- | --- |
| [`track1/`](track1/) | Track 1 마중. 설계 산출물(`track1/docs/`), 대회 전 시안(`track1/legacy/`), 생성 도구(`track1/tools/`) |
| [`track2/`](track2/) | Track 2 서울관광 리빙 위키. 설계 산출물(`track2/docs/`), 시안 캡처 도구(`track2/tools/`) |
| [`shared/`](shared/) | 문서 스타일(`shared/assets/`)과 PDF 변환·원고 추출 도구(`shared/tools/`) |
| `.github/workflows/` | 팀원이 연 PR을 `main`에 자동 병합하는 워크플로 |

## 산출물 경로

문서는 모두 HTML 원본과 PDF를 함께 둡니다. 다시 만드는 방법은 [`shared/tools/README.md`](shared/tools/README.md)에 있습니다.

### Track 1 — 마중 (`track1/`)

| 구분 | 문서 | PDF | HTML·원본 |
| --- | --- | --- | --- |
| 신청 | 참가 신청서 최종안 | [track1/docs/application/track1-application.pdf](track1/docs/application/track1-application.pdf) | [track1-application.html](track1/docs/application/track1-application.html) |
| 신청 | 칸별 붙여 넣기 원고 | — | [track1/docs/application/track1-form-fields.md](track1/docs/application/track1-form-fields.md) |
| 전략 | 신청·본선 전략 | [track1/docs/strategy/track1-application-strategy.pdf](track1/docs/strategy/track1-application-strategy.pdf) | [track1-application-strategy.html](track1/docs/strategy/track1-application-strategy.html) |
| SI 01 | 화면설계서 (여행자 30종 + 관리자 10종) | [track1/docs/si/01-screen-design.pdf](track1/docs/si/01-screen-design.pdf) | [01-screen-design.html](track1/docs/si/01-screen-design.html) |
| SI 02 | 프로세스 흐름도 | [track1/docs/si/02-process-flow.pdf](track1/docs/si/02-process-flow.pdf) | [02-process-flow.html](track1/docs/si/02-process-flow.html) |
| SI 03 | ERD (논리 데이터 모델) | [track1/docs/si/03-erd.pdf](track1/docs/si/03-erd.pdf) | [03-erd.html](track1/docs/si/03-erd.html) |
| SI 04 | 시퀀스 다이어그램 | [track1/docs/si/04-sequence-diagrams.pdf](track1/docs/si/04-sequence-diagrams.pdf) | [04-sequence-diagrams.html](track1/docs/si/04-sequence-diagrams.html) |
| SI 05 | 단위테스트 시나리오 | [track1/docs/si/05-unit-test-scenarios.pdf](track1/docs/si/05-unit-test-scenarios.pdf) | [05-unit-test-scenarios.html](track1/docs/si/05-unit-test-scenarios.html) |
| SI 06 | 통합테스트 시나리오 | [track1/docs/si/06-integration-test-scenarios.pdf](track1/docs/si/06-integration-test-scenarios.pdf) | [06-integration-test-scenarios.html](track1/docs/si/06-integration-test-scenarios.html) |
| SI 자료 | 화면 캡처 · 관리자 화면 정적 시안 · 테스트 실행 결과 | — | [track1/docs/si/img/](track1/docs/si/img/) · [track1/docs/si/mock/admin-mock.html](track1/docs/si/mock/admin-mock.html) · [track1/docs/si/data/test-results-2026-11-29.json](track1/docs/si/data/test-results-2026-11-29.json) |
| 시안 앱 | 대회 전 사용자 검증 시안(본선 미사용) | — | [track1/legacy/](track1/legacy/) |
| README 이미지 | 번호 표시 없는 화면 캡처 | — | [track1/docs/media/](track1/docs/media/) |
| 도구 | 화면 캡처·테스트 문서 생성 | — | [track1/tools/](track1/tools/) |

### Track 2 — 서울관광 리빙 위키 (`track2/`)

| 구분 | 문서 | PDF | HTML·원본 |
| --- | --- | --- | --- |
| 신청 | 참가 신청서 최종안 | [track2/docs/application/track2-application.pdf](track2/docs/application/track2-application.pdf) | [track2-application.html](track2/docs/application/track2-application.html) |
| 신청 | 칸별 붙여 넣기 원고 | — | [track2/docs/application/track2-form-fields.md](track2/docs/application/track2-form-fields.md) |
| 리서치 | 아이디어 리서치 (BI·온톨로지·LLM 위키·레이크 비교) | [track2/docs/strategy/track2-ideas.pdf](track2/docs/strategy/track2-ideas.pdf) | [track2-ideas.html](track2/docs/strategy/track2-ideas.html) |
| SI 01 | 화면설계서 (위키 화면 10종) | [track2/docs/si/01-screen-design.pdf](track2/docs/si/01-screen-design.pdf) | [01-screen-design.html](track2/docs/si/01-screen-design.html) |
| SI 02 | 프로세스 흐름도 | [track2/docs/si/02-process-flow.pdf](track2/docs/si/02-process-flow.pdf) | [02-process-flow.html](track2/docs/si/02-process-flow.html) |
| SI 03 | ERD (논리 데이터 모델) | [track2/docs/si/03-erd.pdf](track2/docs/si/03-erd.pdf) | [03-erd.html](track2/docs/si/03-erd.html) |
| SI 04 | 시퀀스 다이어그램 | [track2/docs/si/04-sequence-diagrams.pdf](track2/docs/si/04-sequence-diagrams.pdf) | [04-sequence-diagrams.html](track2/docs/si/04-sequence-diagrams.html) |
| SI 05 | 단위테스트 시나리오 (계획) | [track2/docs/si/05-unit-test-scenarios.pdf](track2/docs/si/05-unit-test-scenarios.pdf) | [05-unit-test-scenarios.html](track2/docs/si/05-unit-test-scenarios.html) |
| SI 06 | 통합테스트 시나리오 (계획) | [track2/docs/si/06-integration-test-scenarios.pdf](track2/docs/si/06-integration-test-scenarios.pdf) | [06-integration-test-scenarios.html](track2/docs/si/06-integration-test-scenarios.html) |
| SI 자료 | 화면 캡처 · 위키 화면 정적 시안 | — | [track2/docs/si/img/](track2/docs/si/img/) · [track2/docs/si/mock/wiki-mock.html](track2/docs/si/mock/wiki-mock.html) |
| README 이미지 | 번호 표시 없는 시안 캡처 | — | [track2/docs/media/](track2/docs/media/) |
| 도구 | 위키 화면 시안 캡처 | — | [track2/tools/shot-wiki.cjs](track2/tools/shot-wiki.cjs) |

### 공통 (`shared/`)

| 구분 | 경로 |
| --- | --- |
| 문서 스타일 | [shared/assets/doc.css](shared/assets/doc.css) · [shared/assets/mermaid-init.js](shared/assets/mermaid-init.js) |
| 도구 | [shared/tools/render-pdf.cjs](shared/tools/render-pdf.cjs)(HTML → A4 PDF) · [shared/tools/extract-fields.py](shared/tools/extract-fields.py)(신청서 칸별 원고 추출) · [shared/tools/README.md](shared/tools/README.md) |

## 대회 규정과 이 저장소의 관계

대회 FAQ는 사전에 개발한 서비스나 기존 소스코드를 본선에서 그대로 쓰지 못하게 합니다. 그래서 대회 전 자료를 이렇게 나눴습니다.

- `track*/docs/`: 설계 산출물입니다. 무엇을 어떻게 만들고 검증할지 정한 문서입니다.
- `track1/legacy/`: Track 1 사전 사용자 검증에 쓴 시안입니다. 본선 코드에 가져다 쓰지 않습니다.
- `track*/docs/si/mock/`: 화면설계서 캡처용 정적 시안입니다. 기능이 없고 본선 코드에 복사하지 않습니다.

본선 코드는 2026-12-11 16:00 이후 해당 트랙 아래 새 디렉터리에서 첫 커밋부터 작성합니다. 현장 개발 여부는 커밋 시각으로 확인할 수 있습니다.

## 보안 원칙

- **키:** API 키와 비밀값은 실행 환경 변수로만 다룹니다. 2026-11-29에 저장소 전체 기록을 검사했고 키는 없었습니다.
- **개인정보:** 팀원의 이름·연락처는 저장소에 넣지 않습니다. 신청 양식에서 직접 입력합니다.
- **오픈소스:** MIT·Apache-2.0·BSD 같은 허용 라이선스만 씁니다. GPL·AGPL은 쓰지 않습니다.
- **쓰기 권한:** 팀원 3명에게만 있습니다. 팀원이 연 PR은 워크플로가 `main`에 자동 병합합니다.
