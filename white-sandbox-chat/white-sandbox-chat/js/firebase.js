// Firebase 초기화 (CDN ES 모듈 — 빌드 도구 없이 동작)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  onAuthStateChanged, signOut, connectAuthEmulator, signInWithCredential,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  getDatabase, ref, set, update, remove, get, push, onValue, onChildAdded, onChildChanged,
  onChildRemoved, onDisconnect, serverTimestamp, runTransaction, query, limitToLast, orderByChild, equalTo, off,
  connectDatabaseEmulator,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';
import { firebaseConfig } from './firebase-config.js';

export const isConfigured = !String(firebaseConfig.apiKey).startsWith('YOUR_');

// 로컬 테스트: http://localhost:5000/?emulator=1 → Firebase 에뮬레이터 사용
const params = new URLSearchParams(location.search);
export const useEmulator = params.has('emulator') && ['localhost', '127.0.0.1'].includes(location.hostname);
const config = useEmulator
  ? { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-white-sandbox', databaseURL: 'http://127.0.0.1:9000?ns=demo-white-sandbox-default-rtdb' }
  : firebaseConfig;

export const app = initializeApp(config);
export const auth = getAuth(app);
export const db = getDatabase(app);
if (useEmulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
}

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

export async function loginWithGoogle() {
  try {
    return await signInWithPopup(auth, provider);
  } catch (e) {
    // 팝업이 막히는 모바일 브라우저 등은 리다이렉트 방식으로 재시도
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) {
      return signInWithRedirect(auth, provider);
    }
    throw e;
  }
}
getRedirectResult(auth).catch(() => {});

// 에뮬레이터 전용 테스트 로그인 (가짜 구글 계정)
export async function emulatorLogin(name) {
  if (!useEmulator) throw new Error('emulator only');
  const idToken = JSON.stringify({ sub: 'test-' + name, email: `${name}@example.com`, name, email_verified: true });
  return signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
}

export {
  onAuthStateChanged, signOut,
  ref, set, update, remove, get, push, onValue, onChildAdded, onChildChanged, onChildRemoved,
  onDisconnect, serverTimestamp, runTransaction, query, limitToLast, orderByChild, equalTo, off,
};
