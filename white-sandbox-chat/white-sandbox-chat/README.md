# 💬 챗룸 · 3D 아바타 채팅

3D 공간(화이트 · 숲 · 도시 · 바다 등)에서 미니미 또는 `.glb` · `.vrm` 캐릭터로 만나 **말풍선 채팅 · 보이스 · 영상(얼굴 화면) · 화면 공유**를 하고,
**이모트 · 리액션 · 앉기 · 블록 쌓기 · 모션 트래킹**으로 함께 노는 웹 앱입니다.
**Firebase Auth(구글 로그인) + Realtime Database + WebRTC** 구조라 여러 사람이 실제로 동시에 접속할 수 있어요.

- 빌드 도구가 필요 없습니다. Three.js · Firebase SDK · VRM · MediaPipe 는 CDN(ES 모듈)에서 **필요할 때만** 불러오므로 폴더를 그대로 정적 호스팅에 올리면 됩니다.
- PC(키보드·마우스)와 스마트폰(터치·조이스틱·핀치 줌) 모두 지원합니다.
- 마이크만 / 채팅만 / 저사양 / 모바일 사용자가 **같은 방에서 함께** 쓸 수 있도록, 카메라 · 트래킹 · 화면 공유는 모두 선택 기능이고 없으면 자연스럽게 빠져요.

---

## 1. 파일 구조

```
white-sandbox-chat/            (폴더 · 저장소 이름은 그대로 유지)
├── index.html              # 화면 구성 (로그인 · 로비 · 3D 방 · 모달)
├── css/style.css           # 디자인 시스템, 반응형 레이아웃 (왼쪽 아래 반투명 채팅창 포함)
├── public/models/          # ★ 공용 아바타 · 맵 소품 .glb (CC0)
├── js/
│   ├── firebase-config.js  # ★ Firebase 설정 + ICE(STUN) + TURN 자격 증명 주소 + 공유 저장소 설정
│   ├── firebase.js         # Firebase 초기화, 구글 로그인, 에뮬레이터 연결
│   ├── app.js              # 진입점: 로그인 → 프로필 → 로비 → 방
│   ├── room.js             # 방 세션: 위치(Y축 물리)·채팅·블록·권한 동기화, 입력, 각 모듈 연결
│   ├── world.js            # 3D 맵: 테마 · 소품 · 블록 · Y축 충돌(getGroundY/blocked/liftOut) · 앉을 자리 · 그래픽 옵션
│   ├── avatar.js           # 미니미 / .glb / .vrm 아바타, 포즈 · 이모트 · 앉기 · 얼굴 화면 적용
│   ├── vrm-avatar.js       # VRM 로딩 · 기본 애니메이션
│   ├── posing.js           # 포즈 프레임 · 뼈대 리그(VRM/일반 .glb) · DataChannel 포즈 인코딩/검증
│   ├── emotes.js           # 이모트(1~6) · 리액션 파티클 · 상태 배지 · 채팅 명령
│   ├── facecam.js          # 아바타 얼굴 앞 동그란 카메라 화면 (텍스처 갱신 주기 조절 · dispose)
│   ├── chatbox.js          # 반투명 채팅창 (자동 스크롤 · 새 메시지 버튼) + 도배 방지
│   ├── voice.js            # WebRTC 풀 메시: 마이크 · 카메라 · 화면(영상+소리) · 포즈 DataChannel, 백오프 재연결
│   ├── media.js            # 장치 목록 · 마이크 노이즈 게이트 · 카메라 공유 소스 · TURN 자격 증명
│   ├── spatial.js          # 공간 오디오(PannerNode) · 개인 볼륨 0~200% · 스피커 선택
│   ├── screen.js           # 화면 공유: 방 안 큰 스크린 + 크게 보기/전체 화면 + 공유 잠금
│   ├── tracking.js         # MediaPipe 얼굴 · 상체 · 손 트래킹 (켤 때만 동적 로딩)
│   ├── track-core.js / track-worker.js  # 트래킹 추론 (워커에서 실행, 못 쓰면 메인 스레드)
│   ├── joystick.js         # 모바일 이동 조이스틱
│   ├── i18n.js / i18n-ja.js  # 화면 언어 (한국어 원문이 키, 일본 지역이면 일본어)
│   ├── storage.js          # 아바타 공유 저장소 어댑터 (Firebase Storage / R2) + 로컬 폴백
│   ├── presets.js          # 개인 프리셋 (최대 5개)
│   ├── blocktools.js       # 블록 실행 취소 · JSON 내보내기/불러오기 검증 · 슬롯
│   ├── prefs-ui.js         # 설정 창 (오디오·비디오 / 트래킹 / 그래픽 / 프리셋)
│   ├── report.js           # 신고하기
│   ├── admin.js            # 관리자 신고함
│   ├── settings.js         # localStorage 설정 (카메라 · AV · 볼륨 · 숨김 · 트래킹 · 그래픽 · 슬롯)
│   ├── camera.js           # 3인칭 추적 카메라 + 1인칭
│   ├── library.js / library-ui.js  # 내 3D 파일 보관함(IndexedDB) + 모달
│   ├── assets.js / rig-static.js   # 에셋 카탈로그 · 로더 · 간이 리그
│   └── ui.js               # XSS 방지 도우미(esc · safePhotoUrl · safeColor) · 토스트 · 모달 등
├── privacy.html / privacy-ja.html  # 개인정보처리방침 (문의처 · 시행일 확인 후 사용)
├── database.rules.json     # ★ Realtime Database 보안 규칙
├── storage.rules           # ★ Firebase Storage 보안 규칙 (공유 아바타)
├── firebase.json           # Hosting(보안 헤더 · CSP) / 규칙 / 에뮬레이터 설정
└── vercel.json             # Vercel 보안 헤더 · CSP
```

> **화면 언어**: 기기 시간대가 일본(Asia/Tokyo)이거나 브라우저 언어가 일본어면 일본어, 아니면 한국어예요. 주소에 `?lang=ja` · `?lang=ko` 를 붙이면 직접 고를 수 있고 기억돼요 (`?lang=auto` 로 해제).
> 화면에 나오는 한국어를 새로 쓰거나 고치면 `tr('…')` 로 감싸고 `js/i18n-ja.js` 에도 같은 원문을 키로 추가하세요. 사용자가 쓴 글(채팅 · 닉네임 · 방 제목)은 번역하지 않아요.

> localStorage · IndexedDB 키 접두사(`whiteSandbox.`)와 에뮬레이터 프로젝트 id(`demo-white-sandbox`)는 기존 사용자 설정이 유지되도록 그대로 두었어요.

---

## 2. Firebase 프로젝트 준비

> ✅ `chatroom-88f2a` 프로젝트 설정값은 이미 `js/firebase-config.js` 에 들어 있습니다. **Realtime Database 화면 상단 주소와 `databaseURL` 이 같은지** 꼭 확인하세요.

1. **Authentication** → 로그인 방법 → **Google** 사용 설정.
2. **Realtime Database** → 데이터베이스 만들기 → **잠금 모드로 시작**.
3. (선택) **Storage** → 시작하기 — 공유 아바타를 쓰려면 필요해요. 2024년 이후 새 버킷은 **Blaze(종량제) 요금제**가 필요합니다. 없으면 자동으로 '이 기기에만 저장' 으로 동작해요.

---

## 3. 보안 규칙 · 헤더 배포

```bash
npm i -g firebase-tools
firebase login
firebase deploy --only hosting,database          # 기본
firebase deploy --only hosting,database,storage  # 공유 아바타(Firebase Storage)까지
```

> ⚠️ **이번 업데이트에서 규칙이 바뀌었습니다.** 입장할 때 좌석(`seats`)을 함께 써야 하므로,
> **앱과 `database.rules.json` 을 함께 배포**하세요. (규칙만 먼저 올리면 예전 클라이언트의 채팅이, 앱만 먼저 올리면 새 기능이 `permission_denied` 로 거부돼요.)

규칙이 보장하는 것 (모든 노드는 `$other: false` 로 정해진 필드만 허용):

| 대상 | 규칙 |
|---|---|
| 프로필 `users/{uid}` | 본인만. 닉네임 2~12자, 색·귀·장식·`model` 형식, `mf`(공유 아바타 형식 glb\|vrm), 사진 30KB data URL |
| 방 `rooms/{code}` | 공개방은 숫자 4자리, 비공개방은 영문 소문자·숫자 8자리로만 만들 수 있어요. 빈 방은 마지막 사람이 나가고 60초가 지나야 남이 지울 수 있어요. 제목·인원·비공개는 방장, 소개·테마·입장/채팅/블록/**화면 공유 잠금(`shareLocked`)** 은 방장+모더레이터 |
| 입장 `members/{code}/{uid}` | 본인만, 차단·잠금·정원 확인. 이름은 프로필 닉네임과 같아야 하고, 아무도 없던 방에는 옛 채팅을 비워야 들어갈 수 있어요(방장 제외). `st`(상태 배지 1~16자), `mf` |
| 좌석 `seats/{code}/{0~15}` | 정원을 서버가 지키는 장치. `maxUsers` 보다 작은 번호만, 한 사람이 하나만 |
| 퇴장 기록 `left/{code}` | `last`(마지막 퇴장) · `u/{uid}`(내 퇴장). 잠긴 방도 1분 안에는 돌아올 수 있어요. 강퇴되면 지워져요 |
| 위치 `pos/{code}/{uid}` | 본인만. `x,z` ±20, **`y` 0~12**, `cam`(bool), `e`(이모트 0~6), `eq`·`rq`(0~1000 정수), `s`(1 앉기·2 눕기), `rx`(리액션 1~6) |
| 채팅 `chat/{code}` | 참여자만, 1~200자, 수정·삭제 불가, 잠금 시 방장·모더레이터만. 이름은 참여자 이름과 같아야 해요. **같은 쓰기에서 `chatRate/{code}/{uid}` = 서버 시각, 직전과 0.7초 이상 간격**일 때만 저장 |
| 화면 공유 `screen/{code}` | `{uid,name,ts}` 한 명만. 본인 uid 로만 시작, 잠금 시 방장·모더레이터만. 끝내기: 본인 · 방장 · 모더레이터 · (공유자가 나간 경우) 누구나 |
| 신고 `reports/{id}` | 쓰기는 참여자, **읽기·삭제는 `admins/{uid}` = true 인 관리자만**. 그 방 참여자만, 사유 4종, 200자. `reportRate/{uid}` 로 **30초에 1번** |
| 블록 `blocks/{code}` | 28×28 · 4층 키 형식, 색 형식, 블록 잠금 반영 |
| 강퇴 · 차단 · 모더레이터 · 위임 · 시그널링 | 기존과 동일 (서버 규칙으로 강제) |
| 빈 방 정리 | 참여자가 0명이면 `chat · chatRate · blocks · bans · kicks · signal · mods · pos · screen · seats · left` 를 방과 함께 삭제 가능 |

`storage.rules`: 로그인 사용자만 읽기, 본인 폴더 `avatars/{uid}/s-xxxxxxxx.glb|vrm` 에만 **새로**(덮어쓰기 불가) 30MB 이하 · `model/gltf-binary` 로 쓰기.

보안 헤더(`firebase.json` · `vercel.json` 동일): `Permissions-Policy: microphone=(self), camera=(self), geolocation=()`, `X-Frame-Options: DENY`, `nosniff`, CSP.
CSP 는 MediaPipe 를 위해 `script-src 'wasm-unsafe-eval'`, 모델 파일용 `connect-src https://storage.googleapis.com`, 공유 아바타용 `https://firebasestorage.googleapis.com` 만 추가했어요.
Firebase Hosting `ignore` 에 `**/.*` · `**/.*/**` 가 있어 숨김 파일 · 폴더는 배포되지 않아요.

---

## 4. 로컬에서 실행 · 테스트

```bash
cd white-sandbox-chat/white-sandbox-chat
npx serve -l 5000 .          # 또는: python -m http.server 5000
```

<http://localhost:5000> — 카메라 · 마이크 · 화면 공유는 **HTTPS 또는 localhost** 에서만 동작해요.

### 에뮬레이터로 혼자 여러 계정 테스트

```bash
firebase emulators:start --only auth,database --project demo-white-sandbox
npx serve -l 5000 .
```

<http://localhost:5000/?emulator=1> 을 일반 창 + 시크릿 창으로 열고 **에뮬레이터 로그인**. (에뮬레이터에서는 공유 저장소가 꺼지고 로컬 저장으로 동작)

### 기능별 확인 방법

| 기능 | 확인 |
|---|---|
| 마이크 · 노이즈 게이트 | 상단 슬라이더 버튼(설정) → 오디오·비디오 → **마이크 테스트**: 말하면 막대가 움직이고 임계선(검은 선)을 넘을 때만 초록. 두 창에서 서로 소리 확인 |
| 공간 오디오 | 두 창에서 서로 멀어지면 소리가 작아지고, 시점을 돌리면 좌우가 바뀌어요. 설정에서 끄면 거리와 무관 |
| 개인 볼륨 | 아바타 클릭 → 볼륨 0~200% · 음소거 (참여자 목록의 🔊 버튼도 같음, 이 기기에 저장) |
| 카메라 | 하단 📹 버튼 → 내 아바타 얼굴 앞에 동그란 화면. 다른 창에서도 보이는지 확인. 1인칭(V)에서는 내 얼굴 화면이 숨겨져요 |
| 화면 공유 | 하단 🖥 버튼 → 공유할 창 선택 → 방 안쪽 큰 스크린 · 상단 '크게 보기' (두 번 클릭 = 전체 화면). 브라우저의 '공유 중지'를 누르면 자동 종료 |
| 모션 트래킹 | 오른쪽 사람 버튼 → 처음에 모델(약 5~10MB)을 내려받아요. 고개 · 눈 깜빡임 · 입 · 어깨 · 팔이 아바타에 반영되고 다른 창에도 전달돼요. 설정 > 모션 트래킹에서 손가락 · fps 조절 |
| 이모트 · 리액션 | 숫자 1~6, 오른쪽 😊 버튼, 채팅에 `/heart` `/clap` `/party` `/lol` `/wave` 등 |
| 앉기 · 눕기 | 벤치 · 통나무 의자 · 선베드 근처에서 **E** (모바일은 화면의 '앉기' 버튼). 움직이거나 점프하면 일어나요 |
| Y축 | 블록 1칸은 점프로 올라가요(최대 4층). 내가 서 있는 블록을 지우면 떨어지고, 내 자리에 블록이 생기면 위로 올라와요 |
| 블록 도구 | 블록 모드 → ↶(Ctrl+Z, 50단계) · 💾(JSON 내보내기/불러오기, 방장 슬롯 3개) |

---

## 5. 배포

### Firebase Hosting (추천)

```bash
firebase deploy --only hosting,database            # 앱 + DB 규칙
firebase deploy --only storage                     # (선택) 공유 아바타 규칙
```

### Vercel

1. 저장소 Import → Framework **Other**, Build Command 비움, Output Directory **`.`**
2. Firebase 콘솔 → Authentication → 승인된 도메인에 `*.vercel.app` 주소 추가
3. DB 규칙은 `firebase deploy --only database` 또는 콘솔에 붙여 넣어 게시

---

## 6. 사용법

| 기능 | PC | 모바일 |
|---|---|---|
| 이동 | WASD / 방향키, 바닥 클릭 (낮은 턱은 자동 점프) | 왼쪽 아래 조이스틱 (민 만큼 빨라져요), 바닥 탭 |
| 시점 | 드래그 회전 · 휠 줌 · R 초기화 · V 1인칭 | 드래그 · 핀치 |
| 점프 | Space (최고 약 1.5m → 블록 1칸) | ↑ 버튼 |
| 채팅 | Enter/T → 입력 → Enter. 왼쪽 아래 **반투명 채팅창**(최근 50개). 위로 올려 보는 중에는 자동 스크롤이 멈추고 '새 메시지' 버튼이 떠요 | 하단 입력창 |
| 참여자 · 상태 배지 | 상단 왼쪽 👥 버튼 → 참여자 목록 · 상태(자리비움 · 듣는 중 · 작업 중 · 잠시 음소거 · 직접 입력 16자) | 같음 |
| 마이크 / 카메라 / 화면 공유 / 스피커 | 하단 독 | 같음 (iPhone 은 화면 공유 미지원) |
| 이모트 | 1 손 흔들기 · 2 박수 · 3 끄덕 · 4 앉기 · 5 춤 · 6 환호 | 😊 버튼 |
| 블록 | B, 우클릭 지우기, Ctrl+Z 되돌리기 | 큐브 버튼 |
| 신고 · 숨기기 | 아바타 클릭 또는 참여자 목록 → 🚩 신고 / 👁 내 화면에서 숨기기(채팅 · 말풍선 · 목소리 · 얼굴) | 같음 |
| 설정 | 상단 슬라이더 버튼: 장치(마이크 · 카메라 · 스피커) · 게이트 · 공간 오디오 · 거울 모드 · 트래킹 · 그래픽(높음/보통/낮음, 그림자, 해상도 배율, AA, 이펙트) · 프리셋 5개 | 같음 |

**방장(금색 왕관)** 은 모든 설정, **모더레이터(파란 왕관)** 는 강퇴 · 차단 · 입장 제한 · 테마 · 소개 · 채팅/블록/화면 공유 잠금 · 다른 사람의 화면 공유 중지를 할 수 있어요.

---

## 7. 내 3D 파일 · 공유 아바타

- 로비/방의 **내 3D 파일** 에서 `.glb` · `.vrm` 을 올리면 이 브라우저(IndexedDB)에 저장돼요 (최대 60MB, 'glTF' 바이너리만).
- **모두에게 공유** 를 누르면 공유 저장소에 올라가 **다른 사람 화면에도 내 아바타가 보여요** (최대 30MB).
  - 다른 사용자는 아바타 주소를 직접 넣을 수 없어요. 앱이 `주인 uid + 공유 id(s-xxxxxxxx) + 형식` 으로만 주소를 만들고(화이트리스트),
    받은 파일은 크기 · 'glTF' 매직 바이트를 검사한 뒤 표시해요.
  - 공유 저장소가 설정되지 않았거나 업로드에 실패하면 자동으로 '이 기기에만 저장' 으로 동작하고 안내가 떠요 (다른 사람에게는 미니미).
- 공유 저장소 설정 — `js/firebase-config.js` 의 `SHARED_STORAGE`:
  - `mode: 'firebase'` (기본): Firebase Storage 활성화(Blaze) + `firebase deploy --only storage`.
  - `mode: 'r2'`: Cloudflare R2. `r2.presign` = Firebase ID 토큰을 확인하고 `PUT` presigned URL 을 돌려주는 함수(예: Workers),
    `r2.publicBase` = 공개 읽기 주소. **두 주소의 도메인을 CSP `connect-src` 에 추가**해야 해요. presign 함수는 경로가 `avatars/{토큰의 uid}/s-…` 인지, 크기 ≤ 30MB 인지 반드시 확인하세요.
  - `mode: 'off'`: 사용 안 함.

---

## 8. 음성 · 영상 연결 (WebRTC) 과 TURN

- **풀 메시(P2P)** 라 서버 비용이 없지만, 영상까지 켜면 **한 방 4~6명**, 음성만이면 **6~8명** 정도가 쾌적합니다.
  인원 · 거리에 따라 카메라 화질(비트레이트 · 해상도 · fps)을 자동으로 낮추고, 아주 멀리 있는 사람에게는 영상을 잠시 멈춰요. 화면 밖 · 멀리 있는 얼굴 화면은 덜 자주 그려요.
- 기본은 구글 공개 STUN 만 써요. 회사 · 학교망 · 일부 모바일 데이터(대칭형 NAT)에서는 **TURN 서버**가 필요해요.
- ⚠️ **TURN 아이디/비밀번호를 코드에 넣지 마세요** (공개 저장소라 누구나 가져다 써요). 대신 짧게 유효한 자격 증명을 발급하는 함수를 만들고
  `js/firebase-config.js` 의 `TURN_CREDENTIAL_URL` 에 주소를 넣으세요. 앱이 `Authorization: Bearer <Firebase ID 토큰>` 헤더로 요청하고, 응답 형식은:

```json
{ "iceServers": [{ "urls": ["turn:turn.example.com:3478", "turns:turn.example.com:5349"], "username": "1735000000:uid", "credential": "…" }] }
```

  - 예: Cloudflare Calls TURN 의 credential API, Twilio Network Traversal, coturn 의 `use-auth-secret`(HMAC 시간 제한 자격 증명)을 감싼 서버리스 함수.
  - 함수 도메인을 CSP `connect-src` 에 추가하세요. TURN 이 있으면 설정의 **IP 보호(TURN 경유)** 를 켤 수 있어요.
- 연결이 계속 실패하면 TURN 설정 여부에 맞는 안내가 한 번 떠요. 채팅 · 아바타는 연결과 무관하게 계속 동작해요.
- 콘솔에서 `voiceStats()` 로 연결 상태 · 경로 · 송수신 바이트를 볼 수 있어요.

---

## 8-1. 운영

- **신고함**: Firebase 콘솔 → Realtime Database 에서 `admins/{내 uid}` 를 `true` 로 추가하면 로비에 '신고함' 버튼이 생겨요. (uid 는 Authentication 목록에서 확인)
- **App Check** (봇의 DB 남용 차단): ① 콘솔 → App Check → 웹 앱을 reCAPTCHA Enterprise 로 등록 ② 사이트 키를 `js/firebase-config.js` 의 `APP_CHECK_SITE_KEY` 에 넣고 배포
  ③ 며칠간 통계를 보고 정상 요청이 '확인됨' 으로 잡히면 Realtime Database · Storage 에 **시행(Enforce)**. 키를 배포하기 전에 시행하면 모두 접속이 막혀요.

---

## 9. 데이터 구조 (Realtime Database)

```
users/{uid}                 { nickname, color, ears, acc, model, mf?, photo?, pv?, updatedAt }
rooms/{code}                { title, desc?, theme, maxUsers, locked, chatLocked?, buildLocked?, shareLocked?, isPrivate, hostUid, hostName, createdAt }
members/{code}/{uid}        { name, color, ears, acc, model, mf?, pv?, st?, joinedAt, seat }      ← onDisconnect 자동 삭제
seats/{code}/{0~15}         uid (정원 확인용 좌석)
left/{code}                 { last, u: { uid: 시각 } }                       ← 퇴장 시각
admins/{uid}                true (콘솔에서만 지정)
pos/{code}/{uid}            { x, z, r, m, j, mic, sp, y, cam?, e?, eq?, s?, rx?, rq? }
chat/{code}/{pushId}        { uid, name, text, ts }
chatRate/{code}/{uid}       서버 시각 (도배 방지)
screen/{code}               { uid, name, ts }                                ← 화면 공유 중인 사람
blocks/{code}/{ix_iy_iz}    { c, u }
bans/{code}/{uid}           { name, by, ts }
kicks/{code}/{uid}          { by, ban, ts }
signal/{code}/{to}/{pushId} { f, t, d, s }                                   ← WebRTC offer/answer/ICE
reports/{pushId}            { by, target, name, room, reason, text?, ts }    ← 참여자는 쓰기만
reportRate/{uid}            서버 시각 (신고 30초 제한)
```

모션 트래킹 값은 DB 를 거치지 않고 WebRTC DataChannel(`pose`, 순서 없음 · 재전송 없음)로 72바이트씩 보내요. 받는 쪽은 길이 · 버전 · 플래그 · NaN · 범위를 검사하고 초당 40개를 넘으면 버려요.

---

## 10. 알려진 제한

| 항목 | 내용 |
|---|---|
| iOS Safari | 화면 공유(getDisplayMedia) 미지원. 스피커 선택(setSinkId) 미지원. 첫 터치 뒤에 소리가 나와요. 모션 트래킹은 기기 성능에 따라 느릴 수 있어요 (fps 12 권장) |
| 모션 트래킹 | 어두운 조명 · 역광 · 카메라 가까이에서는 정확도가 떨어져요. 하체는 추적하지 않아요. 일반 `.glb` 는 뼈 이름을 추측해서 맞추므로 일부 모델은 팔 방향이 어색할 수 있어요 (VRM 이 가장 정확) |
| P2P 메시 | 인원이 늘면 업로드가 (인원-1)배로 늘어요. 대규모 방은 SFU(LiveKit 등) 가 필요해요 |
| TURN | 직접 운영 · 계약이 필요해요. 없으면 일부 네트워크 조합에서 음성 · 영상 연결이 안 돼요 |
| 공유 저장소 | Firebase Storage 는 Blaze 요금제, R2 는 presign 함수 운영이 필요해요. 공유된 파일은 로그인한 누구나 받을 수 있으니 저작권이 있는 모델은 올리지 마세요 |
| 빈 비공개방 | 모두 탭을 닫아 버린 비공개방은 만든 사람이 다시 접속하거나 누가 그 번호로 들어올 때 정리돼요. 그 전에도 옛 채팅은 새로 온 사람에게 보이지 않아요 |
| 공개 → 비공개 전환 | 번호가 4자리 그대로라 추측될 수 있어요. 꼭 비공개여야 하면 비공개방으로 새로 만드세요 |
| 내 맵(.glb) | 나에게만 보이고 소품 충돌 없이 평평하게 걸어요 |

## 11. 문제 해결

| 증상 | 해결 |
|---|---|
| `auth/unauthorized-domain` | Authentication → 승인된 도메인에 배포 주소 추가 |
| 채팅이 '너무 빨리 보내고 있어요' 로 계속 거부 | `database.rules.json` 최신본 게시 여부 확인 (`chatRate` 규칙) |
| 카메라 · 마이크 오류 | HTTPS 인지, 주소창 자물쇠 → 권한 허용, 다른 앱이 장치를 쓰는지 확인. 배포 서버의 `Permissions-Policy` 가 `camera=(self)` 인지 확인 |
| 모션 트래킹이 안 켜짐 | CSP 에 `'wasm-unsafe-eval'` · `https://storage.googleapis.com` 이 있는지, 회사망에서 jsdelivr/googleapis 가 막히지 않았는지 확인 |
| 서로 목소리 · 영상이 안 됨 | 같은 방인지, 스피커 음소거 · 개인 볼륨 확인 → 그래도 안 되면 TURN |
| 공유 아바타가 미니미로 보임 | 공유 저장소 설정 · `storage.rules` 배포 · CSP `connect-src` 확인. 실패 시 미니미로 보이는 게 정상 폴백이에요 |
| 화면이 하얗기만 함 | 브라우저 콘솔 확인. CDN(jsdelivr, gstatic) 접속 가능 여부 확인 |
