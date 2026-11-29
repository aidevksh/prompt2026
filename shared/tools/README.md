# shared/tools — 산출물 다시 만들기

두 트랙의 문서를 다시 만들 때 쓰는 공통 도구와, 트랙별 도구의 위치를 정리합니다. 명령은 모두 저장소 루트에서 실행합니다. Playwright와 Mermaid는 임시 폴더에만 설치합니다.

```sh
tools="$(mktemp -d)"
npm install --prefix "$tools" --no-audit --no-fund --package-lock=false --ignore-scripts playwright@1.62.1 mermaid@11.17.2
```

## 공통 도구

| 작업 | 명령 |
| --- | --- |
| HTML → A4 PDF | `PW_DIR="$tools" MM_DIR="$tools" node shared/tools/render-pdf.cjs track1/docs/*/*.html track2/docs/*/*.html` |
| 신청서 칸별 원고 추출 | `python3 -I shared/tools/extract-fields.py track1/docs/application/track1-application.html track1/docs/application/track1-form-fields.md` (Track 2는 경로만 바꿈) |

- **render-pdf.cjs:** 시스템 Chrome으로 A4 PDF를 만듭니다. Mermaid는 로컬 복사본으로 그립니다. 페이지의 `<meta name="doc-track">` 값이 바닥글의 트랙 표기가 됩니다(없으면 Track 1).
- **extract-fields.py:** 신청서 HTML의 `<pre class="paste">` 블록을 칸별 Markdown으로 뽑습니다. 화면에만 보이는 표시는 빠지므로 ‘복사’ 버튼 결과와 같습니다.
- **스타일:** 모든 문서는 `shared/assets/doc.css`와 `shared/assets/mermaid-init.js`를 씁니다.

## Track 1 도구 (`track1/tools/`)

| 작업 | 명령 |
| --- | --- |
| 화면설계서 캡처 30종 | `PW_DIR="$tools" SNAP=track1/legacy node track1/tools/shot-spec.cjs track1/docs/si/img` |
| 관리자 화면 시안 캡처 10종 | `PW_DIR="$tools" node track1/tools/shot-admin.cjs <임시폴더>` 후 `sips`로 JPEG 변환(데스크톱 `-Z 1600`, SCR-ADM-10은 `-Z 1360`) |
| 테스트 문서 HTML 생성 | `python3 -I track1/tools/gen-tests.py track1/docs/si/data/test-results-2026-11-29.json track1/docs/si` |

- **shot-spec.cjs:** legacy 앱 파일을 브라우저에 직접 제공하고 상태·교통·날씨·사진 API는 모의 응답으로 대신합니다. 화면 390×844, 시각 2026-11-28 14:05 KST로 고정합니다. 저장소의 이미지는 `sips -Z 1360 -s format jpeg -s formatOptions 80`으로 줄인 JPEG입니다.
- **shot-admin.cjs:** `track1/docs/si/mock/admin-mock.html`(정적 시안)의 `#adm-01`~`#adm-10`을 찍고, `data-m="n"` 요소에 빨간 번호를 그립니다.
- **README 이미지:** 두 캡처 도구 모두 `NOMARK=1`을 주면 빨간 번호 없이 찍습니다. README용 이미지는 `track1/docs/media/`에 둡니다(휴대폰 `sips -Z 760`, 데스크톱 `-Z 1400`, JPEG 품질 78).
- **테스트 결과 데이터:** `track1/docs/si/data/test-results-2026-11-29.json`은 2026-11-29 실행 결과 392건입니다. 테스트를 다시 실행했다면 같은 형식으로 갱신한 뒤 `gen-tests.py`를 다시 돌립니다.

## Track 2 도구 (`track2/tools/`)

| 작업 | 명령 |
| --- | --- |
| 리빙 위키 화면 시안 캡처 | `PW_DIR="$tools" node track2/tools/shot-wiki.cjs <임시폴더>` 후 `sips`로 JPEG 변환 |

- Track 2는 구현 코드가 없는 설계 단계입니다. 화면은 `track2/docs/si/mock/`의 정적 시안에서 캡처합니다. README용 번호 없는 이미지는 `track2/docs/media/`에 둡니다.
