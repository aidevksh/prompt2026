# docs — 마중 대회 준비 산출물

legacy 시안의 `main` 기준 버전 `498d20c`(2026-11-29)를 대상으로 작성한 산출물입니다. 각 문서는 HTML 원본과 PDF로 함께 둡니다. PDF는 HTML을 Chrome으로 A4 인쇄해 만듭니다.

SI 산출물 v1.1에는 관리자 영역(재단·관광안내소 담당자용 콘솔)이 들어 있습니다. 관리자 영역은 legacy 코드에 없는 **설계안**이고 본선에서 구현합니다. 화면은 `si/mock/admin-mock.html`(기능 없는 정적 시안)에서 캡처했으며, 이 시안은 본선 코드에 쓰지 않습니다.

SI 문서 속 Render 관련 내용(시퀀스 SD-05의 메뉴 중계, SD-10의 미리보기 로그인, 서버 API 테스트의 Render 미리보기 항목)은 `498d20c` 당시 구성을 기록한 것입니다. Render 배포는 2026-11-29에 중단했습니다.

| 구분 | 문서 | 파일 |
| --- | --- | --- |
| SI 표준산출물 | 화면설계서 (여행자 30종 + 관리자 10종) | [si/01-screen-design.pdf](si/01-screen-design.pdf) |
| | 프로세스 흐름도 | [si/02-process-flow.pdf](si/02-process-flow.pdf) |
| | ERD (논리 데이터 모델) | [si/03-erd.pdf](si/03-erd.pdf) |
| | 시퀀스 다이어그램 | [si/04-sequence-diagrams.pdf](si/04-sequence-diagrams.pdf) |
| | 단위테스트 시나리오 | [si/05-unit-test-scenarios.pdf](si/05-unit-test-scenarios.pdf) |
| | 통합테스트 시나리오 | [si/06-integration-test-scenarios.pdf](si/06-integration-test-scenarios.pdf) |
| 전략 | Track 1 신청·본선 전략 | [strategy/track1-application-strategy.pdf](strategy/track1-application-strategy.pdf) |
| 신청 | Track 1 참가 신청서 최종안 (칸별 원고, 반영 위치, 제출 체크리스트) | [application/track1-application.pdf](application/track1-application.pdf) |
| | 칸별 붙여 넣기 원고 (텍스트만) | [application/track1-form-fields.md](application/track1-form-fields.md) |

- `assets/doc.css`: 모든 문서가 함께 쓰는 인쇄용 스타일
- `si/img/`: 화면설계서에 넣은 화면 캡처. 빨간 번호는 화면설계서 표의 항목 번호입니다.
- 다이어그램은 HTML 안의 Mermaid 11 코드로 그립니다. 원본 HTML을 브라우저에서 열면 같은 그림이 다시 그려집니다. 이때 인터넷 연결이 필요합니다.
