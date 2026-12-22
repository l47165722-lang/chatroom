// ⚠️ Firebase 콘솔 > 프로젝트 설정 > 내 앱(웹) 에서 복사한 값으로 바꿔 주세요.
// (이 값들은 공개돼도 괜찮은 식별자입니다. 실제 보호는 database.rules.json 보안 규칙이 담당합니다.)
export const firebaseConfig = {
  apiKey: 'AIzaSyChRqRutdY8zYuO_j3m-au1EnHTdKbm5vQ',
  authDomain: 'chatroom-88f2a.firebaseapp.com',
  // ⚠️ Realtime Database 주소: 콘솔 > Realtime Database 화면 상단의 주소와 같은지 꼭 확인하세요.
  //   미국(us-central1)에 만들었다면 → 아래 그대로
  //   싱가포르(asia-southeast1)에 만들었다면 → 'https://chatroom-88f2a-default-rtdb.asia-southeast1.firebasedatabase.app'
  databaseURL: 'https://chatroom-88f2a-default-rtdb.firebaseio.com',
  projectId: 'chatroom-88f2a',
  storageBucket: 'chatroom-88f2a.firebasestorage.app',
  messagingSenderId: '262884469353',
  appId: '1:262884469353:web:5558a7ae127772a131d0f8',
  measurementId: 'G-6DX2HZ4S9W',
};

// App Check (봇 · 외부 스크립트의 DB 남용 차단): Firebase 콘솔 > App Check 에서 웹 앱을 reCAPTCHA Enterprise 로 등록하고 '사이트 키'를 넣으세요.
// (사이트 키는 공개돼도 괜찮아요. 비워 두면 꺼져 있어요. 설정 순서는 README 'App Check' 참고)
export const APP_CHECK_SITE_KEY = '';

// WebRTC 연결용 ICE 서버. STUN만으로도 대부분 연결되지만,
// 회사망·일부 모바일 데이터·대칭형 NAT 처럼 막힌 네트워크까지 연결하려면 TURN 서버가 필요해요. (README 'TURN 서버' 참고)
// ⚠️ TURN 아이디/비밀번호를 이 파일에 직접 적지 마세요. 저장소가 공개라 누구나 가져다 쓸 수 있어요.
export const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];
// 짧게 유효한 TURN 자격 증명을 돌려주는 HTTPS 주소 (예: Cloudflare Calls TURN · Twilio NTS 를 감싼 서버리스 함수).
// 요청 헤더에 'Authorization: Bearer <Firebase ID 토큰>' 이 붙어요. 응답: { "iceServers": [{ "urls": [...], "username": "...", "credential": "..." }] }
// 비워 두면 STUN 만 사용해요. (주소의 도메인을 firebase.json / vercel.json CSP connect-src 에도 추가해야 해요)
export const TURN_CREDENTIAL_URL = '';

// 아바타 공유 저장소: 다른 사람 화면에도 내 .glb · .vrm 아바타가 보이게 해요.
//   mode: 'firebase' → Firebase Storage (Blaze 요금제 + storage.rules 배포 필요)
//         'r2'       → Cloudflare R2 (presign: 업로드 URL 발급 함수, publicBase: 공개 읽기 주소)
//         'off'      → 사용 안 함 (내 파일은 이 기기에서만 보여요)
// 설정이 안 돼 있거나 업로드에 실패하면 자동으로 이 기기(IndexedDB) 저장으로 돌아가요.
export const SHARED_STORAGE = {
  mode: 'firebase',
  maxBytes: 30 * 1024 * 1024,
  r2: { presign: '', publicBase: '' },
};
