# 마중 이미지·교통·날씨 사용 및 개발 가이드

홈의 대화에서 길찾기·내 주변 날씨·사진 읽기를 버튼으로 시작합니다. **이동 안내**에서 다음 일정까지 가는 방법과 도착 무렵의 예보를 함께 확인합니다. 실제 사진·경로·예보를 조회하려면 해당 공급자를 설정합니다.

## 처음 열기

개발 PC에서 저장소 루트 기준으로 아래 명령을 실행하고, 같은 PC의 브라우저에서 [마중 앱](http://127.0.0.1:8765/)을 엽니다. 서버가 실행 중이라면 주소를 바로 열면 됩니다.

```sh
python docs/majung/serve.py
```

홈의 카메라로 사진을 찍거나 선택한 뒤 **보내고 분석하기**를 누르면 메뉴판·영수증·전시 설명판 결과가 대화에 나타납니다. 아래의 전용 사진 화면은 **내 여행 → 여행 도구 → 이미지**에서도 열 수 있습니다. 안내의 버튼 이름은 한국어 화면을 기준으로 했습니다. 앱 언어는 **설정**에서 바꿀 수 있고, 메뉴 번역 언어와 도슨트 해설 언어는 각 화면에서 고를 수 있습니다. 음성 재생 가능 여부는 기기와 브라우저의 지원 언어에 따라 달라집니다.

로그인된 Codex CLI로 사진을 분석하려면 PowerShell에서 서버를 다음과 같이 실행합니다.

```powershell
$env:MAJUNG_IMAGE_PROVIDER = 'codex'
python docs/majung/serve.py
```

## 이미지 일반 화면

### 메뉴판을 읽고 한국어로 주문하기

1. **이미지 → 메뉴판**에서 **번역 언어**를 고릅니다. **메뉴판 촬영** 또는 **사진 선택**으로 메뉴판을 올립니다. 사진을 준비하기 어려우면 **직접 입력**에서 메뉴 이름·번역·단가를 넣어 주문 카드를 열 수 있습니다.
2. 선택한 언어로 표시된 메뉴 목록에서 음식, 가격, 메뉴판에 적힌 1인당·한 접시당 단위를 확인합니다. 가격이나 번역을 확인해야 할 때 **사진 보며 수정**을 누르면 선택한 메뉴 항목과 원본을 함께 볼 수 있습니다. **사진 확대**로 글자를 읽고 확인한 값을 수정합니다.
3. 음식을 누르면 큰 한국어 주문 문장이 열립니다. 수량과 확인한 단가를 조정하고 **한국어 듣기**를 누르거나 문장을 직원에게 보여 줍니다.
4. **이번 주문에 추가**를 누릅니다. 여러 종류를 시킨 경우 품목별로 반복하면 영수증 대조에 필요한 품목·수량·단가가 주문 목록에 쌓입니다.

### 영수증을 대조하고 여행 지갑에 저장하기

1. **이미지 → 영수증**에서 가게명부터 결제 합계까지 보이도록 찍거나 사진을 고릅니다. 사진 없이 시작하려면 **직접 입력**을 엽니다. 같은 탭에 진행 중인 내역이 있으면 **초안 이어서 확인**으로 돌아갈 수 있습니다.
2. **사진에서 확인할 항목**에 값이 비었거나 계산·주문과 다른 항목이 표시됩니다. 수정할 항목을 누르고 원본 사진을 보면서 값을 고칩니다. 주문 이름과 영수증 이름이 다르면 **주문 품목 연결**에서 짝지을 수 있습니다.
3. **주문·결제 확인**에서 주문 기록과 영수증 청구 내역을 대조하고, 품목과 할인·추가 요금의 합이 적힌 총액과 맞는지도 확인합니다. 품목의 수량에 단가를 곱한 값이 청구 금액과 다르면 **품목 계산 차이**에 건수가 표시됩니다. 차이가 있으면 **직원에게 보여주기**에서 함께 확인해 달라는 한국어 문장을 열 수 있습니다.
4. **지출 저장**을 누르면 **내 여행 → 여행 지갑**에 반영됩니다. 이 결제로 주문 기록을 끝내려면 저장 전에 **저장하고 이번 주문 마무리**를 선택합니다. 같은 내역이 이미 있을 때는 별도 결제인지 확인하는 창이 표시됩니다.

### 전시 설명판을 읽고 해설 듣기

1. **이미지 → 도슨트**에서 **해설 언어**를 고르고 **설명판 촬영** 또는 **사진 선택**을 누릅니다. 제목과 설명이 모두 들어오고 반사가 적을수록 판독하기 쉽습니다.
2. **짧은 해설**을 읽거나 **해설 듣기**를 누릅니다. **자세한 해설과 문장별 다시 듣기**를 펼치면 문장별로 재생할 수 있습니다. 글자 크기와 재생 속도를 바꿀 수 있고, 기기에 해당 언어 음성이 없으면 읽기 쉬운 큰 글씨가 표시됩니다. **설명판 원문 일부**에서 원문을 확인할 수 있습니다.
3. 같은 화면에서 해설 언어를 바꾸면 먼저 읽어 둔 원문으로 새 해설을 만듭니다. 사진이 흐려 읽기 어려우면 다시 촬영합니다. 원문은 읽었지만 해설 검증을 통과하지 못한 경우 원문을 보여 주고 해설을 다시 시도할 수 있게 합니다.

## 다음 일정의 이동 안내

1. 홈에서 **길 안내 받기** 또는 **길찾기**를 누릅니다. 다음 일정이 있으면 그 장소를 목적지로 자동 선택합니다. 일정이 비어 있으면 주요 역·관광지 등 화면의 목적지 후보를 누릅니다. 위치를 허용하면 대화에 총 이동 시간과 첫 승차 지점이 표시됩니다. **단계별 길 안내**를 눌러 상세 화면을 엽니다.
2. 위치를 확인하기 어렵다면 직전 방문지나 숙소를 예상 출발지로 삼습니다. 다른 출발지나 목적지는 버튼 또는 목록에서 고릅니다. 주소·시각을 바꿔야 할 때는 펼쳐서 직접 입력할 수 있습니다. 시각과 여유 시간은 한국 기준입니다.
   서울 시내버스와 도시철도 1~9호선은 공공데이터에서 노선·승하차 지점·정차 횟수가 일치하는 경우 중간 역·정류장 이름을 순서대로 보여줍니다. 이름을 확정할 수 없는 구간은 Google이 제공한 정차 횟수로 안내합니다. [서울시 버스 노선 자료](https://data.seoul.go.kr/dataList/OA-1095/L/1/datasetView.do) · [서울교통공사 열차운행시각표](https://www.data.go.kr/data/15098251/fileData.do)
3. 추천 경로에서 타는 곳, 환승할 곳, 내리는 곳과 중간 정차 수를 확인합니다. **이 경로로 이동 → 단계별 길 안내**를 선택하고, 승차한 뒤 **탔어요**를 누르면 내릴 곳이 크게 표시됩니다. 그 아래에 확인된 중간 역·정류장이 순서대로 나옵니다. 현장 표지판과 비교하고, 하차하면 **내렸어요**를 누릅니다. 버스는 **버스 정류장 지도 보기**에서 승하차 핀을 확인할 수 있습니다. **도착했어요**를 누르면 방문을 기록하고 다음 일정으로 이동합니다.
4. 출발지를 아직 고르지 않았거나 앱 안에서 경로를 가져오지 못하면 화면 위쪽의 **Google 지도에서 길찾기**를 사용합니다. 선택한 목적지가 입력되고 출발지를 지정한 경우에는 그곳도 전달됩니다. **엘리베이터·출구 확인**에서는 승강장, 환승 통로, 도착 출구와 입구의 확인 항목을 봅니다.

## 이동 화면의 날씨

1. **이동 안내**에 도착 시간대의 예보가 표시됩니다. 경로가 준비되지 않아도 위치를 아는 목적지는 일정 시각의 예보를 보여주며, 일정 시각이 없으면 **목적지 현재 날씨**를 표시합니다. **날씨 자세히**를 펼치면 지금·출발·도착의 예보와 제공되는 시간별 정보, °C/°F, 출처, 기상청 특보를 확인할 수 있습니다. 먼 일정에는 확인 가능한 예보 범위를 안내합니다.
2. 도착 시간대에 비가 예상되면 예정대로 출발하는 경로, 도보가 적은 경로, 늦게 출발하는 경로의 도착 시각과 도보 시간을 비교합니다. 일정 시작 전에 도착하는 이동 계획은 사용자가 저장을 확인한 뒤 **내 여행**에 표시됩니다.

## 실제 API와 휴대폰 위치 사용

### 공급자 설정

| 기능 | 서버 설정 | 확인 방법 |
| --- | --- | --- |
| 대중교통 | Google Cloud에서 결제 계정을 연결하고 Routes API를 활성화합니다. 서버용 키를 `MAJUNG_GOOGLE_ROUTES_KEY`에 넣습니다. 운영 키는 Routes API와 서버의 송신 IP로 제한합니다. | **이동 안내**에서 서울역과 국립중앙박물관을 골라 조회합니다. 지하철과 버스 등 탑승 순서, 운영사와 경로 주의사항은 Google에서 제공할 때 표시합니다. 키가 없거나 조회를 못 하면 **Google 지도에서 길찾기**를 사용합니다. |
| 기상청 | 공공데이터포털에서 단기예보 조회서비스의 활용을 신청하고 API 키를 `MAJUNG_KMA_SERVICE_KEY`에 넣습니다. | **이동 안내 → 날씨 자세히**에서 해당 시각의 기상청 자료가 있으면 출처가 기상청으로 표시됩니다. |
| ECMWF 예보 | 시연·평가 환경은 Open-Meteo의 공개 호스트를 사용합니다. 상용 서비스에서 Open-Meteo를 쓰려면 계약에 맞는 키를 `MAJUNG_OPEN_METEO_API_KEY`에 넣어 전용 호스트를 사용합니다. | 기상청 자료를 가져오지 못하는 시간대에 `ECMWF IFS · Open-Meteo` 출처와 예보 시각을 확인합니다. |

키는 서버 실행 환경에 등록합니다. 값을 바꿨으면 로컬 서버를 다시 실행하거나 Render에서 재배포합니다. 키 값은 Git에 올리지 않습니다. 배포할 때 Google의 출처 표시, 이용약관·개인정보처리방침 요구사항과 Open-Meteo 이용 조건을 확인합니다. [Google Routes 설정](https://developers.google.com/maps/documentation/routes/get-api-key) · [Google 키 제한](https://developers.google.com/maps/api-security-best-practices) · [Google Routes 정책](https://developers.google.com/maps/documentation/routes/policies) · [기상청 단기예보 API](https://www.data.go.kr/data/15084084/openapi.do) · [Open-Meteo 이용 조건](https://open-meteo.com/en/terms)

### Render 팀 공용 미리보기

공용 서비스 `majung-mobility-preview`는 GitHub `main`에 연결돼 있습니다. 사용자 이름은 `majung`이고, 비밀번호는 팀에서 **‘어려운패스워드’**로 공유한 값을 사용합니다. 별도 서버가 필요하면 README의 **`main`에서 별도 Render 서비스 배포하기**를 참고합니다. [공용 길찾기 화면](https://majung-mobility-preview.onrender.com/#transit?compare=1) · [README](../README.md)

1. 운영자가 키를 교체할 때는 Render의 **Environment → Edit**에서 해당 변수의 **Value**를 바꿉니다. `MAJUNG_GOOGLE_ROUTES_KEY`는 서버 길찾기에 쓰고, `MAJUNG_GOOGLE_MAPS_BROWSER_KEY`는 지도와 GPS 핀에 쓰는 별도의 키입니다. 앱 로그인 비밀번호를 바꿀 때는 `MAJUNG_PREVIEW_PASSWORD`를 수정합니다. [공용 서비스 환경 변수](https://dashboard.render.com/web/srv-dc37aqm8bjmc73er0u6g/env)
2. 환경 변수 변경을 바로 적용하려면 **Save and deploy**를 선택합니다. 코드 변경은 서비스의 **Settings**에서 **Branch**를 `main`, **Auto-Deploy**를 **On Commit**으로 설정하면 푸시할 때마다 배포됩니다. **Deploys**에서 GitHub의 커밋 SHA와 **Live** 상태를 확인하고, `/healthz`가 200으로 응답하는지 확인합니다. [환경 변수 저장 옵션](https://render.com/docs/configure-environment-variables) · [공용 서비스 배포 기록](https://dashboard.render.com/web/srv-dc37aqm8bjmc73er0u6g/deploys)
3. **이동 안내**에서 목적지로 **광장시장**, 출발지로 **서울역**을 선택해 실제 경로를 확인합니다. **날씨 자세히**에서 예보 출처와 시각을 확인합니다. GPS는 아래 절차로 휴대폰에서 검증합니다.

첫 `main` 배포 `28355d5`에서 서울역 → 광장시장 1호선 경로를 확인했습니다. 별도 브라우저 키를 저장한 뒤 커밋 `6852da1`을 재배포했고, 공용 주소의 `/healthz`가 200인 것을 확인했습니다. 실제 지도 표시와 휴대폰 GPS 핀 이동은 아래 절차로 확인합니다. [첫 main 배포](https://dashboard.render.com/web/srv-dc37aqm8bjmc73er0u6g/deploys/dep-dc4j4rm1egvs738khs8g) · [브라우저 키 설정 후 재배포](https://dashboard.render.com/web/srv-dc37aqm8bjmc73er0u6g/deploys/dep-dc4jrhd6e07s73fhhisg)

### 지도와 GPS 설정

마중 서버를 실행하는 환경의 `MAJUNG_GOOGLE_MAPS_BROWSER_KEY`에 Maps JavaScript API용 키를 설정합니다. `MAJUNG_GOOGLE_ROUTES_KEY`에도 같은 값이 설정되면 서버가 키 노출을 막기 위해 지도 설정을 비웁니다. Git에서 코드를 받아 새로 실행하거나 배포할 때에는 그 환경에 두 설정을 각각 등록합니다. Google의 별도 데모키로 지도 로딩을 시험할 수도 있습니다. [Maps Demo Key](https://developers.google.com/maps/documentation/javascript/demo-key)

일반 브라우저 키의 애플리케이션 제한은 **웹사이트**, API 제한은 **Maps JavaScript API**로 지정합니다. 허용 사이트에는 실제 접속 주소의 출처만 등록합니다. 기존 Render 미리보기라면 `https://majung-mobility-preview.onrender.com`입니다. Render에서는 **Environment**에 변수를 저장하고 새로 배포해 적용합니다. [Google Maps JavaScript API 키 설정](https://developers.google.com/maps/documentation/javascript/get-api-key) · [지도 요청의 출처 제한](https://developers.google.com/maps/documentation/javascript/load-maps-js-api#direct-script-loading-url-parameters)

휴대폰에서 **현재 위치를 출발지로 → 이 경로로 이동 → 단계별 길 안내**를 누르고 위치를 허용합니다. 첫 승차 지점이나 환승 정류장까지 걷는 동안 파란 핀이 GPS 위치를 따라 움직입니다. 승차 지점 근처에서 충분히 정확한 위치가 두 번 확인되면 승차 안내가 열립니다. **탔어요**로 승차를 확인하고, GPS 오차가 크거나 권한이 꺼진 경우 **타는 곳에 도착했어요**로 진행합니다. **GPS 추적 끄기**를 누르거나 안내 화면을 벗어나면 위치 구독을 해제합니다.

**지도 보기 → 현재 위치**를 누르면 파란 핀을 중심으로 확대하고 이동에 맞춰 지도도 움직입니다. 지도를 직접 움직이거나 **경로 보기**를 누르면 화면 따라가기가 잠시 멈춥니다. **현재 위치**를 다시 누르면 따라갑니다. 단계별 안내를 시작하기 전에도 지도에서 **현재 위치**를 누를 수 있습니다.

Routes가 도보 경로 좌표를 제공하면 지도에 경로선을 표시합니다. 광장시장 체험은 서울역 광장 예시 위치로 동작합니다. [Google Routes 경로 좌표](https://developers.google.com/maps/documentation/routes/traffic_on_polylines)

무료 인스턴스는 유입이 없으면 쉬고 첫 접속에서 다시 시작할 수 있습니다. [Render 무료 플랜](https://render.com/docs/free)

### Render에서 Codex로 메뉴판 읽기

운영 PC에 Codex CLI와 Python을 설치하고 Codex에 로그인합니다. 저장소 루트에서 PowerShell로 아래 명령을 실행합니다. Windows 계정으로 암호화된 연결 토큰은 이 PC에 보관하고, 출력된 SHA-256 해시만 사용합니다.

```powershell
& .\docs\majung\start_codex_menu_worker.ps1 -Initialize
```

1. Render 서비스의 **Environment**에 `MAJUNG_CODEX_WORKER_TOKEN_SHA256`를 추가하고 출력된 해시를 저장해 배포합니다.
2. 같은 Windows 계정으로 `& .\docs\majung\start_codex_menu_worker.ps1`을 실행합니다. Python 실행 파일이 기본 PATH에 없다면 `-Python`으로 경로를 지정합니다. 서비스 주소가 다른 팀 미리보기라면 `-Url`로 해당 Render HTTPS 주소를 지정합니다.
3. **Render menu connection active.**가 표시되면 휴대폰에서 메뉴판을 촬영합니다. 사진과 전송 대상을 확인하고 **보내고 분석하기**를 눌러 메뉴명과 가격을 확인합니다. 메뉴를 고른 뒤 **한국어로 듣기**를 누릅니다.

이 연결은 메뉴판만 처리합니다. 사진은 한 번에 한 장씩 전달하고, Render는 분석 요청을 메모리에서 최대 85초 동안 보관합니다. 운영 PC가 꺼지거나 절전 상태가 되면 앱에는 사진 서비스 대신 한국어 주문 카드가 표시됩니다. 작업자 연결은 Render 무료 서비스의 유휴 종료를 막을 수 있으니 시연이 끝나면 작업자를 종료하세요. [Render 무료 인스턴스 동작](https://render.com/docs/free#spinning-down-on-idle)

### main 배포 시 실제 사진 분석 설정

서버에서 OpenAI API로 메뉴판·영수증·도슨트를 직접 분석하려면 Codex 메뉴판 연결의 `MAJUNG_CODEX_WORKER_TOKEN_SHA256`를 서비스 환경에서 제거하고 다음 절차를 사용합니다.

1. 사진 분석을 켤 Render 서비스가 GitHub `main` 브랜치에 연결돼 있는지 확인합니다.
2. 대상 서비스의 **Environment**에 `MAJUNG_ENABLE_PHOTOS=1`과 비밀 변수 `MAJUNG_OPENAI_API_KEY`를 함께 저장합니다. `MAJUNG_IMAGE_PROVIDER`는 비워 두거나 `openai`를 지정합니다. 사진 분석이 활성화된 서버는 OpenAI 키가 있어야 시작합니다. [Render 환경 변수](https://render.com/docs/configure-environment-variables)
3. **Save and deploy**로 새 환경 변수를 적용합니다. **Save only**로 저장했다면 **Manual Deploy → Deploy latest commit**을 누릅니다. 배포가 **Live**가 되면 `/healthz`가 200인지 확인하고, 미리보기 계정으로 로그인해 `/api/status`의 사진 공급자들이 `openai`인지 확인합니다. [Render 환경 변수 저장 옵션](https://render.com/docs/configure-environment-variables)
4. 휴대폰에서 배포 HTTPS 주소의 `/#images`를 엽니다. **메뉴판 촬영 → 항목 선택 → 한국어 주문 음성**까지 확인하고, 영수증과 전시 설명판 사진도 각각 분석해 봅니다.

### 임시 주소로 다른 네트워크의 휴대폰에서 테스트

1. 개인 Google 계정으로 **Get a Demo Key**를 누르고 테스트 키를 발급받습니다. Google의 데모 키는 결제 정보 없이 Routes의 `computeRoutes`를 쓸 수 있고 하루 사용 한도가 있습니다. 결제 연결 프로젝트가 있다면 **Routes API**를 활성화하고 API 제한에서 **Routes API**만 선택한 일반 키를 사용할 수 있습니다. [Maps Demo Key](https://developers.google.com/maps/demo-key) · [Routes API 활성화](https://console.cloud.google.com/apis/library/routes.googleapis.com) · [키 발급 화면](https://console.cloud.google.com/apis/credentials)
2. `cloudflared`를 설치해 `PATH`에 등록한 뒤 저장소 루트에서 아래 명령을 실행합니다. macOS·Linux에서는 `python3`를 사용합니다. `cloudflared`가 `PATH`에 없다면 `--cloudflared` 옵션으로 실행 파일 경로를 지정합니다. `MAJUNG_GOOGLE_ROUTES_KEY`가 이미 설정되어 있으면 그 값을 사용하고, 값이 없으면 입력창에 키를 붙여넣습니다. 입력한 키는 실행 중인 프로세스에서만 사용합니다.

   ```powershell
   python -B docs/majung/phone_preview.py
   ```

3. 서울역에서 국립중앙박물관까지의 Google 요청을 확인한 뒤, 실행기가 비밀번호로 보호된 임시 HTTPS 주소와 로그인 정보를 출력합니다. PowerShell 창을 열어 둡니다. 기본 테스트 시간은 30분이며 `Ctrl+C`로 일찍 종료할 수 있습니다. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)
4. 휴대폰에서 Wi-Fi를 끄고 LTE 또는 5G로 전환합니다. Safari나 Chrome에서 **휴대폰 주소**를 열고 출력된 계정으로 들어갑니다. 목적지를 등록한 일정 또는 직접 입력에서 고르고 **현재 위치를 출발지로**를 누릅니다. 위치를 허용한 뒤 노선과 환승이 표시되는지 확인합니다. 실제 위치에서 추천 경로가 나오지 않으면 서울역과 국립중앙박물관도 직접 입력해 공급자 응답을 확인합니다.
5. **이동 날씨 바로가기**에서 출발지와 목적지의 예보 시각과 공급자를 확인합니다. 위치를 거부한 상태에서도 등록한 일정이나 장소를 이용할 수 있습니다.

Codex CLI에 로그인된 PC에서 휴대폰 사진을 테스트하려면 저장소 루트의 PowerShell에서 아래 명령을 실행합니다. **이미지 바로가기**에서 로그인한 뒤 사진을 선택합니다. 분석 중에는 사진 미리보기와 취소 버튼이 표시되고, 연결 오류 뒤에는 같은 사진으로 다시 시도할 수 있습니다. Google 키를 생략하면 사진과 날씨를 쓸 수 있으며, 교통에서 Google 지도를 직접 열 수 있습니다.

```powershell
$env:MAJUNG_IMAGE_PROVIDER = 'codex'
python -B docs/majung/phone_preview.py --images --minutes 60
```

### 모바일 웹에서 GPS를 사용하는 흐름

1. **같은 HTTPS 주소에서 웹과 API를 제공**합니다. 운영 웹과 같은 출처로 `/api/transit`과 `/api/weather`를 연결합니다. 현재 `serve.py`는 로컬 개발용이므로, 운영 API나 HTTPS 프록시에서 실제 서비스 도메인의 `Origin`을 검증하고 호출량 제한을 적용합니다. 휴대폰 브라우저에서 주소를 직접 열어 권한을 확인합니다. 개발 PC의 `127.0.0.1` 주소는 같은 PC에서만 열립니다. [W3C Geolocation](https://www.w3.org/TR/geolocation/) · [보안 컨텍스트](https://www.w3.org/TR/secure-contexts/)
2. **오늘의 이동 안내를 열 때 이미 허용한 위치를 한 번만 확인**합니다. 아직 권한이 없으면 **현재 위치를 출발지로**를 누를 때 요청합니다. 정확한 좌표는 교통 경로에 쓰고, 위치 기반 예보에는 좌표를 소수점 둘째 자리로 줄여 `POST /api/weather` 본문으로 보냅니다. 위치를 사용할 수 없으면 저장한 출발지를 고르거나 직접 입력할 수 있습니다.
3. **위치를 해당 조회에만 사용**합니다. 정밀 GPS 좌표는 탭 메모리와 교통 요청에서 사용하며, 여행 기록과 LLM 요청에는 포함하지 않습니다. 사용자가 Google 지도 버튼을 누르면 지정한 출발 위치를 Google 지도에 전달합니다. 운영 프록시에서는 요청 본문과 위치가 포함된 매개변수 기록을 끄고, 위치가 공급자에게 전달되는 범위를 권한 요청 전에 안내합니다. [W3C 위치정보 처리 지침](https://www.w3.org/TR/geolocation/#privacy)
4. **이동 중 자동 재탐색이 필요하면 별도 동작으로 추가**합니다. 사용자가 **안내 시작**을 누른 동안만 화면이 열려 있을 때 위치를 갱신합니다. 정확도와 이동 거리, 이전 조회 이후 경과 시간으로 갱신을 제한합니다. **안내 종료**나 화면 이동 시 추적을 중지합니다. 운영 전에는 iOS Safari와 Android Chrome에서 권한 허용·거부·재허용, 약한 신호, 지하철 환승, 네트워크 끊김과 수동 입력을 실제 기기로 확인합니다. [W3C 위치 감시](https://www.w3.org/TR/geolocation/#watchposition-method)

## 개발 흐름

### 화면과 상태

브라우저는 빌드 단계 없이 HTML·CSS와 JavaScript를 로드합니다. 주소의 `#` 뒤 페이지와 매개변수를 [`app.js`](majung/scripts/app.js)의 `readRoute()`가 읽습니다. 페이지 구성은 [`studio.js`](majung/scripts/studio.js)의 `drawWorkspace()`와 [`records.js`](majung/scripts/records.js)의 화면 등록을 통해 연결합니다.

| 데이터 | 사용하는 위치와 수명 |
| --- | --- |
| 실제 일정·마지막 메뉴·주문 품목·지출 | `state`에 두고 `localStorage`의 `majung.travel.v1`에 저장합니다. 브라우저에서 **이번 주문에 추가**, **지출 저장** 등의 행위가 쓰기 시점입니다. |
| 영수증 검토 데이터 | `startReceiptReview()`가 주문 목록을 복제해 초안을 만들고 `sessionStorage`의 `majung.receipt-drafts.v1`에 저장합니다. 편집 중에는 대조 결과를 다시 계산합니다. 저장 시 현재 주문과 초안이 같은지 확인한 뒤 해당 주문만 마무리합니다. |
| 촬영 원본과 분석 요청 | `menuScan`, `receiptScan`, `docentScan`에 브라우저 객체 URL과 요청 상태를 둡니다. 사진은 화면에서 확인하는 동안만 유지되고 지출에 들어가는 값은 검토한 텍스트와 숫자입니다. 취소·화면 이탈 때 요청을 중단하고 사용이 끝난 객체 URL을 해제합니다. |
| 실제 교통 조회와 날씨 | `transitLookup`, `weatherSamples`, `weatherRequests`에 임시 보관합니다. 일정 버전과 요청 식별자로 이전 경로가 새 일정에 섞이지 않게 하고, 날씨는 좌표와 한국 시간대별로 요청 및 캐시를 구분합니다. |
| 비 예보에 맞춘 이동 계획 | 사용자가 선택을 확인한 뒤 일정의 `weatherMove`에 출발·도착 시각과 선택 이유를 저장합니다. 일정 자체의 방문 시각은 유지합니다. |

### 이미지 분석과 결과 검증

`사진 선택 → 브라우저 전처리 → 로컬 서버 입력 검증 → GPT 구조화 응답 → 화면 표시 및 검토` 순서입니다. [`vision.js`](majung/scripts/vision.js)의 `photoJpeg()`가 캔버스로 이미지 크기와 JPEG 품질을 조절합니다. [`serve.py`](majung/serve.py)는 허용된 Origin·요청 크기·Base64·JPEG 형식과 요청한 분석 공급자를 검증합니다.

| 서버 경로 | 주요 입력 | 처리와 출력 |
| --- | --- | --- |
| `GET /api/status` | 앱 시작 시 공급자 확인 | `imageProvider`를 보고 촬영 버튼과 사진 전송 안내를 표시합니다. |
| `POST /api/menu` | `image`, `lang`, `provider` | 메뉴별 `original`, `korean`, `translated`, `price`와 다시 촬영이 필요한지를 전달합니다. 불확실한 가격은 `null`로 유지합니다. [`menu.js`](majung/scripts/menu.js)가 표시 언어, 구분된 원문, 주문 문장과 수량을 처리합니다. |
| `POST /api/receipt` | `image`, `provider` | 가게명, 날짜, 품목, 조정액, 총액을 정리합니다. 결제 합계가 품목에도 반복되면 보정합니다. [`records.js`](majung/scripts/records.js)의 `receiptComparison()`이 수량·단가·금액과 영수증 자체 합계를 따로 계산합니다. |
| `POST /api/docent` | `image` 또는 `sourceText`, `lang`, `provider` | 해설 제목, 설명과 원문을 분리합니다. 대상 언어와 원문 일치 여부를 확인하고 결과에 따라 해설, 부분 해설, 원문과 재시도를 표시합니다. 언어 변경은 추출한 `sourceText`를 재사용합니다. |

공통 `image_completion()`은 지정된 공급자로 요청을 보내고, `/api/status`는 기능별 공급자를 알려줍니다. 기본 공급자는 각 기능의 기존 설정을 따릅니다. `MAJUNG_OPENAI_API_KEY`로 세 기능에 OpenAI API를 사용하거나 `MAJUNG_IMAGE_PROVIDER=codex`로 로그인된 Codex CLI를 사용합니다. OpenAI API 모델은 `MAJUNG_OPENAI_MODEL`로 지정합니다. [`codex_menu.py`](majung/server/codex_menu.py)는 임시 폴더와 JSON 스키마를 사용하고, 읽기 전용 실행과 도구 비활성화를 적용합니다. 앱에서 음성으로 읽는 과정은 브라우저 `speechSynthesis`가 담당합니다.

### 교통 조회와 날씨 계산

- **교통 요청.** 기본 교통 안내는 지정한 구간을 Google 지도 링크로 엽니다. 일정 경로 비교에서는 [`transit.js`](majung/scripts/transit.js)의 `currentTransitQuery()`가 저장된 일정과 사용자가 지정한 출발지를 조합합니다. `POST /api/transit`에는 `from`, `to`, `arrival`, `buffer`, `lang`을 보냅니다. [`travel.py`](majung/server/travel.py)는 한국 시간으로 입력을 해석하고 목표 시각에서 여유 시간을 뺀 뒤, Google Routes의 대중교통 후보를 요청합니다. GPS 출발 때는 `arrival`을 비워 지금 출발하는 경로를 받고 도착 예상과 일정 목표를 화면에서 비교합니다. `normalize_route()`가 이동·도보 시간, 환승 횟수, 탑승 구간, 예상 요금과 좌표를 공통 형태로 정리합니다.
- **중간 정차 데이터.** [`transit_stops.py`](majung/server/transit_stops.py)는 Google의 승하차 지점과 정차 수를 배포에 포함한 공공데이터의 노선 순서와 비교합니다. 시간표나 노선 원본이 갱신되면 [`import_bus_stops.py`](majung/server/import_bus_stops.py)와 [`import_subway_stops.py`](majung/server/import_subway_stops.py)의 `--help`를 확인해 스냅샷을 다시 생성하고 배포합니다. 전철 역명 영문은 서울교통공사 자료를 사용합니다. [다국어 역명](https://www.data.go.kr/data/15044232/fileData.do)
- **예보 조회.** 기본 서울 날씨는 매개변수 없이 `GET /api/weather`를 호출합니다. 이동 중 날씨의 일반 조회에는 `GET`을 쓰고, 내 주변 날씨와 교통에서 가져온 GPS 출발지 주변에는 `POST`를 씁니다. [`conditions.js`](majung/scripts/conditions.js)는 두 경우 모두 `lat`, `lon`, `at`를 보내며 GPS 좌표를 보낼 때는 소수점 둘째 자리로 줄입니다. [`travel.py`](majung/server/travel.py)는 `MAJUNG_KMA_SERVICE_KEY`로 조회 가능한 기상청 단기예보를 우선 사용하고, 해당 자료가 없을 때 ECMWF IFS를 확인합니다. 브라우저는 좌표와 시간 단위로 중복 요청을 줄이고, 조회 실패 시 남아 있는 이전 응답에 갱신 상태를 표시합니다.

## 검증과 운영 범위

저장소 루트에서 자동 테스트를 실행할 수 있습니다.

```sh
python -B -m unittest discover -s docs/majung/tests
node --test docs/majung/tests/test_ui.cjs
```

모바일 검증은 **이미지**에서 테스트용 메뉴판으로 주문을 만든 뒤 영수증을 대조하고, 설명판으로 해설과 음성을 확인하는 순서로 진행합니다. **이동 안내**에서는 위치를 허용하거나 출발지를 고른 뒤 경로, 중간 정차와 도착 예보를 확인합니다. 이 가이드의 `127.0.0.1` 주소는 서버가 실행 중인 PC에서 엽니다.
