/* 2027 만다라트 — Firebase 설정 (구글 로그인 잠금 + Firestore 실시간 동기화)
 *
 * · Firebase 프로젝트: daeun-mandalart-2027 (Spark 무료 플랜, 리전 asia-northeast3 서울)
 * · Authentication: Google 로그인 사용 / 승인된 도메인에 hi134340-jpg.github.io 추가됨
 * · Firestore 규칙: hi134340@gmail.com 계정만 mandalart2027 컬렉션 읽기/쓰기 허용
 *
 * 아래 ALLOWED_EMAIL 계정으로 구글 로그인한 경우에만 화면이 열리고 실시간 동기화가 켜집니다.
 */

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyDL7XbUsKJtmQjVNa-2iIAGxpUGs_qNIjc",
  authDomain: "daeun-mandalart-2027.firebaseapp.com",
  projectId: "daeun-mandalart-2027",
  storageBucket: "daeun-mandalart-2027.firebasestorage.app",
  messagingSenderId: "1010846435125",
  appId: "1:1010846435125:web:46d8589c9b1f517dbd2e7c"
};

window.MANDALART_SYNC = {
  /* Firestore 컬렉션 이름 — 칸 하나가 문서 하나(cell_a1, done_a1, ...) */
  collection: 'mandalart2027',

  /* 이 구글 계정만 만다라트를 열고 동기화할 수 있습니다. */
  allowedEmail: 'hi134340@gmail.com'
};
