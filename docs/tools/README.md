# docs/tools — 산출물 다시 만들기

`docs/` 산출물을 다시 만들 때 쓰는 스크립트입니다. 명령은 모두 저장소 루트에서 실행합니다. Playwright와 Mermaid는 임시 폴더에만 설치합니다.

```sh
tools="$(mktemp -d)"
npm install --prefix "$tools" --no-audit --no-fund --package-lock=false --ignore-scripts playwright@1.62.1 mermaid@11.17.2
```

| 작업 | 명령 |
| --- | --- |
| 화면설계서 캡처 30종 | `PW_DIR="$tools" SNAP=legacy node docs/tools/shot-spec.cjs docs/si/img` |
| 테스트 문서 HTML 생성 | `python3 -I docs/tools/gen-tests.py docs/si/data/test-results-2026-11-29.json docs/si` |
| HTML → A4 PDF | `PW_DIR="$tools" MM_DIR="$tools" node docs/tools/render-pdf.cjs docs/si/*.html docs/strategy/*.html` |

## 화면설계서 캡처 (`shot-spec.cjs`)

- **동작 방식:** 앱 파일을 브라우저에 직접 제공하고 상태·교통·날씨·사진 API는 모의 응답으로 대신합니다. 저장소의 브라우저 테스트와 같은 방식입니다. 그래서 API 키가 없어도 같은 화면이 나옵니다.
- **고정 조건:** 화면 크기 390×844, 시각 2026-11-28 14:05 KST.
- **출력 형식:** PNG로 저장됩니다. 저장소의 이미지는 macOS `sips`로 줄인 JPEG입니다(`sips -Z 1360 -s format jpeg -s formatOptions 80`).

## 테스트 결과 데이터

`docs/si/data/test-results-2026-11-29.json`은 2026-11-29 실행 결과 392건입니다. 각 건에는 suite, 파일, 이름, 결과가 들어 있습니다. 테스트를 다시 실행했다면 결과를 같은 형식으로 갱신한 뒤 `gen-tests.py`를 다시 돌립니다.
