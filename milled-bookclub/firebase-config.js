/* 밀린 독서 모임 — Firebase 설정
 *
 * · Firebase 프로젝트: daeun-mandalart-2027 (2027 만다라트와 같은 프로젝트 재사용)
 * · Firestore 컬렉션: milledBookclub
 *   - 읽기: 누구나 가능 (로그인 없이 책장·통계를 볼 수 있음)
 *   - 쓰기: hi134340@gmail.com 계정으로 Google 로그인했을 때만 가능
 * · 초기 데이터는 노션에서 추출한 js/defaults.js 스냅샷이고,
 *   관리자(다은님)가 처음 로그인하면 그대로 Firestore에 옮겨져 실시간 동기화가 시작됩니다.
 */

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyDL7XbUsKJtmQjVNa-2iIAGxpUGs_qNIjc",
  authDomain: "daeun-mandalart-2027.firebaseapp.com",
  projectId: "daeun-mandalart-2027",
  storageBucket: "daeun-mandalart-2027.firebasestorage.app",
  messagingSenderId: "1010846435125",
  appId: "1:1010846435125:web:46d8589c9b1f517dbd2e7c"
};

window.MILLED_SYNC = {
  collection: 'milledBookclub',
  allowedEmail: 'hi134340@gmail.com'
};
