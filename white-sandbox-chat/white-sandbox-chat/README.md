# 🧊 화이트 샌드박스 · 미니미 아바타 채팅 & 보이스

3D 샌드박스(화이트 · 숲 · 도시 · 바다)에서 미니미 또는 무료 `.glb` 캐릭터로 만나 **말풍선 채팅**과 **보이스 채팅**을 하는 웹 앱입니다.
여러 사람이 실제로 동시에 접속할 수 있도록 **Firebase Auth(구글 로그인) + Realtime Database + WebRTC** 구조로 만들었습니다.

- 빌드 도구가 필요 없습니다. Three.js와 Firebase SDK는 CDN(ES 모듈)에서 불러오므로 폴더를 그대로 정적 호스팅에 올리면 됩니다.
- PC(키보드·마우스)와 스마트폰(터치·D-패드·핀치 줌) 모두 지원합니다.

---

## 1. 파일 구조

```
white-sandbox-chat/
├── index.html              # 화면 구성 (로그인 · 로비 · 3D 방 · 모달)
├── css/
│   └── style.css           # 디자인 시스템(글래스모피즘 · 컬러 토큰), 반응형 레이아웃
├── public/models/
│   ├── avatars/            # ★ 아바타 .glb 를 넣는 곳 (CC0 무료 에셋)
│   └── maps/{forest,city,ocean}/   # ★ 맵 소품 .glb 를 넣는 곳
├── js/
│   ├── firebase-config.js  # ★ 내 Firebase 설정값 + WebRTC ICE(STUN/TURN) 서버
│   ├── firebase.js         # Firebase 초기화, 구글 로그인, 에뮬레이터 연결
│   ├── app.js              # 진입점: 로그인 → 프로필 → 로비(방 목록/번호 입장/방 만들기) → 방
│   ├── room.js             # 방 세션: 위치·채팅·블록·방장 권한 동기화, 말풍선, 사이드바, 입력
│   ├── world.js            # 3D 맵: 4개 테마(조명·하늘·소품·지형 폴백) + .glb 소품 교체 + dispose + 블록
│   ├── avatar.js           # 미니미 아바타 + .glb 캐릭터(GLTFLoader/AnimationMixer, Idle·Walk, 실패 시 폴백)
│   ├── assets.js           # ★ 에셋 카탈로그(아바타 목록·맵 키트) + .glb 로더 + 리소스 해제 도우미
│   ├── library.js          # ★ 내 3D 파일 보관함(IndexedDB): .glb 저장 · 이름 수정 · 삭제 · 적용 중인 맵
│   ├── library-ui.js       # '내 3D 파일' 모달 (업로드 · 이름 수정 · 적용 · 삭제)
│   ├── settings.js         # 카메라(마우스 감도) 설정 localStorage 저장
│   ├── camera.js           # 3인칭 추적 카메라 + 1인칭 전환 (드래그 회전, 휠/핀치 줌, 감도·Y축 반전, 리셋)
│   ├── voice.js            # WebRTC 보이스 (RTDB 시그널링) + Web Audio 말하기 감지
│   └── ui.js               # 토스트, 모달, 아이콘, 슬라이더, 테마 선택 등 작은 도우미
├── database.rules.json     # ★ Realtime Database 보안 규칙
├── firebase.json           # Firebase Hosting / 규칙 / 에뮬레이터 설정
├── .firebaserc.example     # Firebase 프로젝트 ID 예시
└── vercel.json             # Vercel 배포 설정 (캐시, 마이크 권한 헤더)
```

---

## 2. Firebase 프로젝트 준비 (무료 Spark 요금제로 충분)

> ✅ `chatroom-88f2a` 프로젝트 설정값은 이미 `js/firebase-config.js`에 들어가 있습니다. 아래 2·3단계(Google 로그인 사용 설정, Realtime Database 생성)만 콘솔에서 해 주세요.
> 받은 설정에는 `databaseURL`이 없어서 기본 주소(`https://chatroom-88f2a-default-rtdb.firebaseio.com`)를 넣어 두었습니다. **Realtime Database 화면 상단 주소와 같은지 꼭 확인**하고, 싱가포르 등 다른 위치에 만들었다면 그 주소로 바꿔 주세요.

1. <https://console.firebase.google.com> → **프로젝트 추가** → 이름 입력 → 생성 (Google 애널리틱스는 꺼도 됩니다).
2. **Authentication** → 시작하기 → **로그인 방법** 탭 → **Google** 사용 설정 → 프로젝트 지원 이메일 선택 → 저장.
3. **Realtime Database** → 데이터베이스 만들기 → 위치는 한국과 가까운 **asia-southeast1 (싱가포르)** 추천 → **잠금 모드로 시작**.
4. **프로젝트 설정(⚙️)** → 일반 → 하단 **내 앱** → 웹(`</>`) 아이콘 → 앱 닉네임 입력 → 등록
   → 표시되는 `firebaseConfig` 값을 **`js/firebase-config.js`** 에 그대로 붙여 넣습니다.
   - `databaseURL` 이 빠져 있으면 Realtime Database 화면 상단의 주소(`https://….firebasedatabase.app` 또는 `https://….firebaseio.com`)를 넣어 주세요.

```js
// js/firebase-config.js
export const firebaseConfig = {
  apiKey: 'AIza…',
  authDomain: 'my-sandbox.firebaseapp.com',
  databaseURL: 'https://my-sandbox-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'my-sandbox',
  storageBucket: 'my-sandbox.firebasestorage.app',
  messagingSenderId: '1234567890',
  appId: '1:1234567890:web:abc123',
};
```

> `apiKey` 같은 웹 설정값은 공개돼도 되는 식별자입니다. 데이터 보호는 아래 보안 규칙이 담당합니다.

---

## 3. 보안 규칙 적용

둘 중 편한 방법을 고르세요.

- **콘솔에서**: Realtime Database → **규칙** 탭 → `database.rules.json` 내용을 전부 붙여 넣고 **게시**.
- **CLI로**: 아래 5-A의 `firebase deploy --only database`.

> ⚠️ **이번 업데이트에서 규칙이 또 바뀌었습니다.** 모더레이터 · 방 폐쇄 · 방 설정(제목/소개/채팅 잠금/블록 잠금) · 프로필 사진이 새 규칙에 의존해요.
> 콘솔에서 **`database.rules.json` 을 다시 게시**(또는 `firebase deploy --only database`)해야 하고, 게시 전에는 해당 기능이 `permission_denied` 로 거부됩니다.

규칙이 보장하는 것:

| 대상 | 규칙 |
|---|---|
| 프로필 `users/{uid}` | 본인만 수정. 닉네임 2~12자, 컬러·귀·장식·캐릭터(`model`) 값 검증. 프로필 사진(`photo`)은 30KB 이하 이미지 data URL |
| 방 `rooms/{code}` | 4자리 번호, 만든 사람이 `hostUid` |
| 제목 · 최대 인원 · 비공개 | **방장만** 변경 (`title` 1~30자, `maxUsers` 2~16, `isPrivate`) |
| 소개 · 테마 · 입장 제한 · 채팅 잠금 · 블록 잠금 | **방장 + 모더레이터** 변경 (`desc` 60자, `theme`, `locked`, `chatLocked`, `buildLocked`) |
| 모더레이터 `mods/{code}/{uid}` | **방장만** 임명·해제(참여 중인 사람만). 본인은 스스로 내려놓을 수 있어요 |
| 방장 위임 | **현재 방장만** 다른 참여자에게 위임. 방장이 방에 없을 때는 **모더레이터만** 방장을 이어받을 수 있어요 |
| 방 폐쇄 | 방장은 언제든. 방장이 사라졌고 모더레이터도 없으면 남은 참여자가 방을 닫을 수 있어요 |
| 입장 `members/{code}/{uid}` | 본인만 등록. **차단 목록에 있으면 거부**, **잠긴 방은 새 입장 거부**(방장 제외) |
| 강퇴 | **방장 · 모더레이터**(방장·다른 모더레이터는 불가) 가 다른 참여자의 `members`·`pos` 삭제, `kicks` 신호 기록 |
| 차단 `bans/{code}/{uid}` | **방장 · 모더레이터**(방장·다른 모더레이터는 대상 불가) 가 추가·해제 |
| 채팅 `chat/{code}` | 참여자만 읽기/쓰기, 본인 uid로만 작성, 1~200자, 수정·삭제 불가. **채팅 잠금 중에는 방장·모더레이터만** 작성 |
| 위치 `pos/{code}/{uid}` | 참여자 본인만 쓰기 (방장은 강퇴 시 삭제 가능) |
| 블록 `blocks/{code}` | 참여자만, 28×28 칸 · 4층 범위와 색상 형식 검증. **블록 잠금 중에는 방장·모더레이터만** |
| 보이스 신호 `signal/{code}/{to}` | 받는 사람만 읽기, 보내는 사람은 자기 uid로만 |
| 빈 방 정리 | 참여자가 0명인 방의 데이터는 누구나 삭제 가능 (유령 방 청소) |

> 참고: Realtime Database 규칙은 자식 개수를 셀 수 없어서 **최대 인원 초과**는 앱(클라이언트)에서 확인합니다. 나머지 권한(강퇴·잠금·위임·차단)은 모두 서버 규칙으로 막혀 있습니다.

---

## 4. 로컬에서 실행

ES 모듈을 쓰기 때문에 파일을 더블클릭(`file://`)하면 동작하지 않습니다. 아무 정적 서버로 여세요.

```bash
cd white-sandbox-chat
npx serve -l 5000 .          # 또는: python3 -m http.server 5000
```

브라우저에서 <http://localhost:5000> 접속 → **Google로 로그인**.

- `localhost` 는 Firebase 승인된 도메인에 기본 포함돼 있습니다.
- 마이크는 **HTTPS 또는 localhost** 에서만 켜집니다. (같은 와이파이의 휴대폰으로 `http://192.168…` 접속하면 마이크가 막힙니다 → 배포 후 테스트하세요.)

### (선택) Firebase 에뮬레이터로 혼자 여러 계정 테스트

```bash
npm i -g firebase-tools
firebase emulators:start --only auth,database --project demo-white-sandbox
# 다른 터미널
npx serve -l 5000 .
```

<http://localhost:5000/?emulator=1> 을 창 여러 개(시크릿 창 포함)로 열면 **에뮬레이터 로그인** 버튼으로 가짜 구글 계정을 바로 만들 수 있고, 보안 규칙도 그대로 적용됩니다.

---

## 5. 무료 배포

### 5-A. Firebase Hosting (추천: 규칙 배포까지 한 번에)

```bash
npm i -g firebase-tools
firebase login
# .firebaserc 에 chatroom-88f2a 가 이미 설정되어 있습니다
firebase deploy --only hosting,database
```

완료되면 `https://<프로젝트ID>.web.app` 주소가 나옵니다. Firebase 도메인은 승인된 도메인에 자동 포함되므로 바로 구글 로그인이 됩니다.

### 5-B. Vercel

1. 이 폴더를 GitHub 저장소에 올립니다.
2. <https://vercel.com/new> → 저장소 **Import** → Framework Preset **Other**, Build Command **비움**, Output Directory **`.`** → **Deploy**.
   (CLI를 쓴다면 폴더에서 `npx vercel --prod`)
3. ★ Firebase 콘솔 → **Authentication → 설정 → 승인된 도메인** → **도메인 추가** → `내프로젝트.vercel.app` 입력.
   이걸 빠뜨리면 로그인 시 `auth/unauthorized-domain` 오류가 납니다.
4. 보안 규칙은 3번 방법(콘솔 붙여넣기)으로 따로 게시합니다.

배포 후 주소를 친구에게 보내고, 방 번호 4자리를 알려 주면 같은 방에서 만날 수 있어요.
`https://내주소/?room=1234` 형태의 링크로 보내면 로그인 후 바로 그 방으로 입장합니다.

---

## 6. 사용법

| 기능 | PC | 모바일 |
|---|---|---|
| 이동 | WASD / 방향키, 바닥 클릭 | 화면 D-패드, 바닥 탭 |
| 시점 회전 | 마우스 드래그 | 한 손가락 드래그 |
| 줌 | 마우스 휠 | 두 손가락 핀치 |
| 시점 초기화 | ⚙ 카메라 설정의 "시점 초기화" 또는 R | ⚙ 카메라 설정 |
| 마우스 감도 | ⚙ 카메라 설정: 회전 0.2x~2.5x · 줌 0.3x~2.5x · 상하 반전 (자동 저장) | 같음 |
| 점프 (블록 1칸 높이 + 통통) | Space | 우측 ↑ 버튼 |
| 1인칭 ↔ 3인칭 | V 또는 우측 눈 버튼 | 우측 눈 버튼 |
| 채팅 | Enter 또는 T → 입력 → Enter (**보내면 입력창에서 자동으로 빠져나와 바로 이동 가능**, 다시 치려면 Enter) | 하단 입력창 |
| 마이크 / 스피커 | 하단 독의 마이크(켜짐=초록, 말하는 중=맥박) · 스피커(음소거=빨강) | 같음 |
| 블록 쌓기·칠하기·지우기 | 우측 큐브 버튼 또는 B, 우클릭 = 지우기 | 큐브 버튼 → 모드 선택 후 탭 |
| 참여자 · 채팅 기록 | **왼쪽** 패널, 상단 왼쪽 버튼으로 열기/닫기 | 같음 |
| 내 3D 파일(.glb) | 상단 폴더 버튼 / 로비 '내 3D 파일' | 같음 |
| 아바타 메뉴 | 아바타 클릭 | 아바타 탭 |

**방장(금색 왕관)** 은 방의 모든 설정을 바꾸고, 참여자를 **모더레이터(파란 왕관)** 로 임명하거나 **방장 권한을 위임**할 수 있어요.
**모더레이터** 는 방장 대신 **강퇴 · 차단 · 입장 제한 · 맵 테마 · 방 소개 · 채팅 잠금 · 블록 잠금** 을 다룰 수 있어요. (제목·최대 인원·비공개·모더레이터 임명·방 닫기는 방장만)

- 설정은 방 상단의 왕관 버튼(방장=금색, 모더레이터=파란색)에서 **일반 / 입장·참여 / 참여자 관리 / 안전** 탭으로 나뉘어 있어요.
- 방장이 나가면: 모더레이터가 있으면 방이 유지되고 **가장 먼저 들어온 모더레이터가 방장**을 이어받아요. **모더레이터가 한 명도 없으면 방이 자동으로 닫힙니다.**
- 새로고침·네트워크 끊김으로 방장이 잠깐 사라진 경우는 12초 동안 기다려요(돌아오면 그대로 방장). 그 뒤에도 안 돌아오면 위와 같이 처리돼요.
- 프로필 사진은 프로필 창에서 올리면 정사각형으로 잘라 저장하고, 닉네임 옆·참여자 목록·채팅에 표시돼요.

---

## 6-0. 내 3D 파일 (직접 올리는 .glb 아바타 · 맵)

로비 상단 **내 3D 파일** 또는 방 안 폴더 버튼에서 `.glb` 를 올리면 **이 브라우저(IndexedDB)에 저장**돼요. 이름은 목록에서 바로 고칠 수 있고, 지우기 전까지 유지됩니다.

- **아바타**: `.glb` 또는 **`.vrm`** 을 올릴 수 있어요. `적용` → 내 프로필의 캐릭터가 바뀌어요.
  - `.vrm`(VRM 0.x / 1.0)은 사람 뼈대를 읽어 **서 있기 · 달리기 동작을 자동으로** 입히고, 머리카락·옷 흔들림(스프링 본)과 눈 깜빡임도 적용돼요. (처음 쓸 때만 VRM 라이브러리를 내려받아요)
  - `.glb` 는 파일 안에 Idle/Walk(Run) 애니메이션이 있으면 그걸 쓰고, 없으면 T포즈 사람 모델에 한해 간이 걷기 모션을 넣어요. 프로필 창의 캐릭터 목록에도 '내 파일' 로 나타나요.
- **맵**: `적용` → 방의 기본 맵 대신 내 맵이 보여요. 가로 길이를 약 30m 로 맞추고 바닥(가장 아래)을 y=0 에 놓아요. 걸을 수 있는 구역은 28×28 이고, 소품 충돌은 없어요. 되돌리려면 '방 기본 맵' 의 `적용`.
- ⚠️ 파일은 서버로 올라가지 않아서 **다른 사람 화면에서 내 아바타는 미니미로 보이고, 내 맵은 나에게만 보여요.** (모두에게 보이게 하려면 Firebase Storage 같은 파일 저장소가 필요해요. 위의 6-1 방식으로 `public/models/` 에 넣으면 모두에게 보입니다.)
- 최대 60MB, 올바른 `.glb`(glTF 바이너리)만 받아요. 시크릿 모드에서는 저장소를 못 쓸 수 있어요.

---

## 6-1. 3D 에셋 적용 (무료 CC0 `.glb`)

외부 파일이 **없어도 앱은 그대로 동작**합니다. 아바타는 기본 미니미로, 맵은 내장 소품(나무·건물·야자수 등)으로 자동 대체돼요.
파일을 아래 경로에 **정해진 이름으로** 넣으면 코드 수정 없이 바로 적용됩니다. (정적 호스팅은 폴더 목록을 읽을 수 없어서, 이름은 `js/assets.js` 카탈로그와 같아야 해요.)

### ① 아바타 — `public/models/avatars/`

| 파일명 | 캐릭터 | 받는 곳 (모두 CC0) |
|---|---|---|
| `kaykit_knight.glb` · `kaykit_barbarian.glb` · `kaykit_mage.glb` · `kaykit_rogue.glb` | KayKit 모험가 | KayKit Character Pack: Adventurers — <https://kaylousberg.itch.io/kaykit-adventurers> |
| `kaykit_rig_general.glb` · `kaykit_rig_movement.glb` | KayKit 공용 애니메이션 | 같은 팩(또는 KayKit Character Animations)의 `Rig_Medium_General.glb`, `Rig_Medium_MovementBasic.glb` 이름만 바꿔 넣기 |
| `kenney_character_a.glb` · `_b.glb` · `_c.glb` | Kenney 미니 캐릭터 | Kenney Mini Characters — <https://kenney.nl/assets/mini-characters> (`character-male-a.glb` 등을 이름만 바꿔 넣기) |
| `quaternius_character_a.glb` · `_b.glb` | Quaternius 캐릭터 | Quaternius — <https://quaternius.com> 의 CC0 애니메이션 캐릭터 팩 (glTF/GLB) |

- **Idle(대기)·Walk(걷기) 애니메이션 자동 재생**: 파일 속 클립 이름에서 `idle` / `walk`(없으면 `run`)를 찾아 `AnimationMixer` 로 재생하고 이동 여부에 따라 크로스페이드합니다.
  클립이 없는 모델은 걸을 때 통통 튀고 기울어지는 기본 모션으로 대체돼요. KayKit 처럼 캐릭터 파일에 애니메이션이 없는 팩은 위의 `kaykit_rig_*.glb` 를 같이 넣으세요.
- 크기·위치는 자동 보정됩니다: 키를 기준 높이(1.35m)에 맞추고 발을 바닥에, 중심을 원점에 맞춥니다. **황금 왕관·말풍선·닉네임은 모델 바운딩 박스 높이에 맞춰** 올라와요.
- 프로필(닉네임) 화면 → **캐릭터** 에서 선택하면 3D 미리보기로 확인할 수 있습니다. 파일이 없는 항목은 흐리게 표시되고, 선택해도 미니미로 대체돼요(다른 사람 화면에서도 마찬가지).
- 캐릭터를 추가하려면 `js/assets.js` 의 `AVATAR_MODELS` 에 `{ id, label, pack, file }` 한 줄을 추가하세요. (`id` 는 소문자/숫자/하이픈 24자 이하)
- `.gltf`(분리 파일) 대신 텍스처가 포함된 **`.glb`** 를 쓰세요. `.gltf` 만 있다면 Blender 나 <https://gltf.report> 로 `.glb` 로 내보내면 됩니다.

### ② 맵 소품 — `public/models/maps/<테마>/`

테마마다 "종류 → 파일" 로 연결돼 있고, 파일이 있으면 같은 자리의 **내장 소품이 `.glb` 로 교체**됩니다(높이는 자동 맞춤). 일부만 넣어도 돼요.

| 테마 | 폴더 / 파일명 | 추천 에셋 (CC0) |
|---|---|---|
| 숲 | `forest/pine.glb` `tree.glb` `rock.glb` `log_bench.glb` `bush.glb` `stump.glb` | Quaternius Ultimate Nature Pack / Stylized Nature MegaKit, Kenney Nature Kit |
| 도시 | `city/building_a.glb` `building_b.glb` `building_c.glb` `streetlight.glb` `bench.glb` `tree.glb` `car.glb` | Kenney City Kit (Commercial / Suburban), Quaternius Ultimate Buildings · Cars, Poly Pizza |
| 바다 | `ocean/palm.glb` `parasol.glb` `lounger.glb` `rock.glb` | Quaternius Ultimate Nature Pack (야자수), Kenney Beach/Survival Kit, Poly Pizza 의 CC0 파라솔·선베드 |

- 받는 곳: Quaternius <https://quaternius.com> · Kenney <https://kenney.nl/assets> · Poly Pizza <https://poly.pizza> (라이선스가 CC0 인지 확인하세요).
- 소품 종류·파일명·목표 높이는 `js/assets.js` 의 `MAP_KITS` 에서 바꿀 수 있어요. 도시의 `building_*.glb` 는 여러 파일이 번갈아 쓰이고, 높이는 건물 자리의 높이에 맞춰집니다.
- 맵 `.glb` 를 불러오는 동안에는 상단에 작은 로딩 표시가 뜹니다. 테마를 바꾸거나 방을 나가면 이전 맵의 geometry·material·texture 와 불러온 `.glb` 를 모두 `dispose` 해서 메모리가 쌓이지 않아요.
- Firebase Hosting / Vercel 은 `.glb` 를 그대로 서빙합니다. (용량이 큰 모델은 Blender 의 Draco 압축 등으로 줄이면 로딩이 빨라져요. 단, 이 앱은 Draco 디코더를 켜지 않았으니 **압축하지 않은 `.glb`** 를 권장합니다.)

---

## 7. 보이스 채팅 안내

- 참여자끼리 1:1로 직접 연결하는 **풀 메시(P2P)** 방식입니다. 서버 비용이 없지만 **한 방 6~8명 정도까지** 쾌적합니다.
- 기본은 구글 공개 STUN 서버만 씁니다. 회사·학교망, 일부 모바일 데이터(대칭형 NAT)에서는 연결이 안 될 수 있는데,
  이때는 TURN 서버를 `js/firebase-config.js` 의 `ICE_SERVERS` 에 추가하세요. (예: Metered, Cloudflare Calls 등의 무료 TURN 플랜)

```js
export const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302'] },
  { urls: 'turn:YOUR_TURN_HOST:3478', username: 'USER', credential: 'PASS' },
];
```

- 말하는 동안 Web Audio API가 내 목소리 크기를 측정해 아바타 바닥에 **초록 펄스 링**, 닉네임 옆에 **🎙️ 표시**가 뜹니다.
- 🔊 버튼은 다른 사람 목소리만 음소거합니다(내 마이크는 그대로).
- iPhone Safari는 첫 화면 터치 이후에 소리가 나옵니다(브라우저 자동 재생 정책).

---

## 8. 데이터 구조 (Realtime Database)

```
users/{uid}                 { nickname, color, ears, acc, model, updatedAt }     ← model: 'mini' 또는 아바타 id
rooms/{code}                { title, theme, maxUsers, locked, isPrivate, hostUid, hostName, createdAt }   ← theme: white|forest|city|ocean
members/{code}/{uid}        { name, color, ears, acc, model, joinedAt }   ← 접속 끊기면 자동 삭제(onDisconnect)
pos/{code}/{uid}            { x, z, r, m, j, mic, sp }                 ← 위치/회전/걷기/점프/마이크/말하는 중
chat/{code}/{pushId}        { uid, name, text, ts }
blocks/{code}/{ix_iy_iz}    { c, u }                                   ← 사용자가 놓은 블록
bans/{code}/{uid}           { name, by, ts }
kicks/{code}/{uid}          { by, ban, ts }                            ← 강퇴 알림
signal/{code}/{to}/{pushId} { f, t, d, s }                             ← WebRTC offer/answer/ICE
```

## 9. 무료 요금제 참고

Firebase Spark(무료) 요금제의 Realtime Database는 **동시 연결 100개** 제한이 있습니다. 친구들끼리 쓰기엔 충분하고,
그 이상이 필요하면 Blaze(종량제)로 올리면 됩니다. 최신 한도는 <https://firebase.google.com/pricing> 에서 확인하세요.

## 10. 문제 해결

| 증상 | 해결 |
|---|---|
| 로그인 시 `auth/unauthorized-domain` | Authentication → 설정 → 승인된 도메인에 배포 주소 추가 |
| 로그인 팝업이 안 뜸 (모바일) | 자동으로 리다이렉트 방식으로 전환됩니다. 인앱 브라우저(카톡 등)면 Chrome/Safari로 열기 |
| 방 목록이 비어 있고 콘솔에 `permission_denied` | 보안 규칙 게시 여부, `databaseURL` 확인 |
| 마이크 버튼이 오류 | HTTPS 주소인지, 브라우저 마이크 권한 허용했는지 확인 |
| 서로 목소리가 안 들림 | 같은 방인지, 스피커 음소거 해제했는지 확인 → 그래도 안 되면 TURN 서버 추가 |
| 새 테마 방 만들기/테마 변경이 `permission_denied` | `database.rules.json` 최신본을 콘솔에서 다시 게시 |
| 아바타/맵 `.glb` 가 안 보임 | 파일 경로·이름이 위 표와 같은지, 콘솔 Network 탭에서 404 여부 확인. (없으면 기본 미니미/내장 소품으로 보이는 게 정상) |
| 화면이 하얗기만 함 | 브라우저 콘솔 확인. CDN(jsdelivr, gstatic) 접속이 막힌 네트워크인지 확인 |
