# 드럼 연습 플레이어

종이 드럼 악보를 온라인 악보로 옮겨서, 원하는 구간만 반복하고 속도를 바꿔 가며 연습하는 웹 앱이에요. 폰과 PC 브라우저에서 모두 동작해요.

## 기능 (1단계: 플레이어)
- 악보 표시 (VexFlow)
- 실제 어쿠스틱 드럼 소리 재생 (SM Drums 샘플, 퍼블릭 도메인 · `sounds/LICENSE.md`) + 재생 커서
- 악보를 드래그해서 구간 선택, 탭하면 한 박 선택, 반복 재생
- 속도 조절 (30~240 BPM, 원곡 대비 % 프리셋), 메트로놈
- 스페이스바 재생/정지

## 기능 (2단계)
- **악보 가져오기**: PDF 전체, 사진, 화면 캡처(붙여넣기)를 올리면 AI(Claude)가 읽어서 연습용 악보로 만들어요
- 쪽 선택, 드래그로 일부만 자르기 (폰은 '폰에서 자르기'를 켜고 드래그)
- AI가 확실하지 않은 부분과 길이가 맞지 않는 마디를 알려줘요
- **악보 고치기**: 한 줄에 한 마디씩 텍스트로 고치고 저장
- 변환한 곡은 이 브라우저에 저장되고, 위쪽 목록에서 골라요

### AI 변환 API 키
변환은 쓰는 사람 각자의 Anthropic API 키로 해요(서버 없음). 키는 `악보 가져오기` 화면에 넣으면 그 브라우저의 localStorage에만 저장되고, 브라우저에서 Anthropic API로 바로 보내요.
키는 https://console.anthropic.com/settings/keys 에서 만들 수 있어요. 모델은 `claude-opus-5-5`를 써요 (`js/convert.js`).

### 원드라이브에서 가져오기
`js/config.js`의 `ONEDRIVE_CLIENT_ID`에 Microsoft Entra 앱의 클라이언트 ID를 넣으면 "원드라이브에서 가져오기" 버튼이 나타나요(github.io 버전에서만). 앱 등록 때 플랫폼은 SPA, 리디렉션 URI는 `https://klimbim12.github.io/drum-player/`, 권한은 `Files.Read`예요.

### 구글 드라이브에서 가져오기
`js/config.js`의 `GOOGLE_CLIENT_ID`, `GOOGLE_API_KEY`, `GOOGLE_APP_ID`(프로젝트 번호)를 넣으면 버튼이 나타나요(github.io 버전에서만). Google Picker API와 Drive API를 켜고, 권한은 `drive.file`(고른 파일만)을 써요.

## 실행
빌드 과정이 없어요. `index.html`을 브라우저로 열거나, GitHub Pages에 올리면 바로 동작해요.

## 곡 추가하기
`js/song.js`의 형식을 따라 적어요. 형식 설명은 파일 맨 위 주석에 있어요.

## 다음 단계
3. 곡을 다른 사람과 공유하기 (지금은 각자 브라우저에만 저장)
4. 기타·베이스 버전 (TAB 기본, 오선보 선택)
