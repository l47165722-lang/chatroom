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

// WebRTC 연결용 ICE 서버. STUN만으로도 대부분 연결되지만,
// 회사망·일부 모바일 데이터처럼 막힌 네트워크까지 연결하려면 TURN 서버를 추가하세요. (README 참고)
export const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  // { urls: 'turn:YOUR_TURN_HOST:3478', username: 'USER', credential: 'PASS' },
];
