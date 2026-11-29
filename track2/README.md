# Track 2 — 서울관광 리빙 위키 (가칭)

**Track 2. 서울관광 데이터의 재발견** 출품작입니다. 재단 공식 관광 데이터로 LLM이 쓰고, 고치고, 연결하는 다국어 서울관광 지식베이스입니다. 안드레 카파시의 LLM 위키 패턴(2026-04)을 재단 데이터에 적용합니다.

<img src="docs/media/wiki-place.jpg" width="100%" alt="리빙 위키 장소 페이지">

<sub>장소 페이지(설계 시안 · 예시 데이터). 사실마다 각주로 원천 레코드와 동기화 시각이 붙고, 언어판 상태와 관계(지역·근처·행사·테마)가 함께 보인다.</sub>

```mermaid
flowchart LR
  subgraph RAW["① 원천 · 데이터 레이크"]
    M["서울관광 MCP<br>5분류 · 7개 언어"]
    S["샘플 데이터셋 · 공공데이터"]
  end
  O["② 스키마 · 온톨로지"]
  W["③ 위키 · LLM 위키"]
  L["④ 점검 · BI"]
  X["⑤ 배포 · MCP 서버"]
  M --> W
  S --> W
  O --> W
  W --> L
  L -- 검토 대기열 --> W
  W --> X
```

| 점검 대시보드 | 관계 그래프 | 질의와 ‘페이지로 저장’ |
| :---: | :---: | :---: |
| <img src="docs/media/wiki-lint.jpg" width="100%" alt="점검 대시보드"> | <img src="docs/media/wiki-graph.jpg" width="100%" alt="관계 그래프"> | <img src="docs/media/wiki-query.jpg" width="100%" alt="질의와 페이지 저장"> |

| 층 | 역할 |
| --- | --- |
| 원천 = 데이터 레이크 | 서울관광 MCP·Visit Seoul Open API·재단 샘플 데이터셋·실태조사 공개 표를 고치지 않고 스냅샷으로 쌓는다(DuckLake) |
| 스키마 = 온톨로지 | 장소·행사·지역·테마·코스·언어판·사실·출처 8가지 타입과 관계, 작성 규칙 |
| 위키 = LLM 위키 | 문장마다 출처와 동기화 시각이 붙는 다국어 페이지, 전체 목록과 변경 기록 |
| 점검 = BI | 언어판 공백·끝난 행사·빠진 정보·언어 간 모순을 찾아 보강 우선순위와 검토 대기열로 |
| 배포 = MCP 서버 | wiki_search · wiki_page · graph_neighbors · lint_report 읽기 전용 도구 |

> **설계 단계입니다.** Track 2에는 구현 코드가 없습니다. 본선 코드는 2026-12-11 16:00 이후 `track2/` 아래 새 디렉터리에서 첫 커밋부터 작성합니다. 화면 캡처는 기능 없는 정적 시안(`docs/si/mock/`)에서 만들었고, 시안은 본선 코드에 복사하지 않습니다.

## 산출물

| 구분 | 문서 | PDF | HTML·원본 |
| --- | --- | --- | --- |
| 신청 | 참가 신청서 최종안 | [docs/application/track2-application.pdf](docs/application/track2-application.pdf) | [track2-application.html](docs/application/track2-application.html) · [칸별 원고](docs/application/track2-form-fields.md) |
| 리서치 | 아이디어 리서치 (BI·온톨로지·LLM 위키·레이크 비교, 추천안) | [docs/strategy/track2-ideas.pdf](docs/strategy/track2-ideas.pdf) | [track2-ideas.html](docs/strategy/track2-ideas.html) |
| SI 01 | 화면설계서 (위키 화면 10종) | [docs/si/01-screen-design.pdf](docs/si/01-screen-design.pdf) | [01-screen-design.html](docs/si/01-screen-design.html) |
| SI 02 | 프로세스 흐름도 (P-01~P-08) | [docs/si/02-process-flow.pdf](docs/si/02-process-flow.pdf) | [02-process-flow.html](docs/si/02-process-flow.html) |
| SI 03 | ERD (원천·온톨로지·위키·점검·접근) | [docs/si/03-erd.pdf](docs/si/03-erd.pdf) | [03-erd.html](docs/si/03-erd.html) |
| SI 04 | 시퀀스 다이어그램 (SD-01~SD-09) | [docs/si/04-sequence-diagrams.pdf](docs/si/04-sequence-diagrams.pdf) | [04-sequence-diagrams.html](docs/si/04-sequence-diagrams.html) |
| SI 05 | 단위테스트 시나리오 (UT-01~20, 계획) | [docs/si/05-unit-test-scenarios.pdf](docs/si/05-unit-test-scenarios.pdf) | [05-unit-test-scenarios.html](docs/si/05-unit-test-scenarios.html) |
| SI 06 | 통합테스트 시나리오 (IT-01~12, 계획) | [docs/si/06-integration-test-scenarios.pdf](docs/si/06-integration-test-scenarios.pdf) | [06-integration-test-scenarios.html](docs/si/06-integration-test-scenarios.html) |
| SI 자료 | 화면 캡처 · 정적 시안 | — | [docs/si/img/](docs/si/img/) · [docs/si/mock/wiki-mock.html](docs/si/mock/wiki-mock.html) |
| README 이미지 | 번호 표시 없는 시안 캡처 | — | [docs/media/](docs/media/) |
| 도구 | 위키 화면 시안 캡처 | — | [tools/shot-wiki.cjs](tools/shot-wiki.cjs) |

## 쓰는 데이터와 도구

- **재단 데이터:** 서울관광 공식 MCP(PlayMCP, `search_contents` · `get_content_detail` · `get_sync_status`, 5분류 · 7개 언어). 본선에서 받는 재단 비식별 샘플 데이터셋.
- **공공데이터:** Visit Seoul Open API(대체 경로), 서울관광 실태조사 공개 표(표본 조사 한계를 함께 표시).
- **오픈소스:** DuckDB·DuckLake·qmd(MIT), Oxigraph(Apache-2.0), RDFLib(BSD-3). GPL·AGPL은 쓰지 않습니다.
