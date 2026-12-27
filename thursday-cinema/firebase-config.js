/* 목요일엔 목요명화 — Firebase 설정 (2027 만다라트 프로젝트 재사용)
 *
 * · Firebase 프로젝트: daeun-mandalart-2027 (Spark 무료 플랜, 리전 asia-northeast3 서울)
 * · Authentication: Google 로그인 사용 / 승인된 도메인에 hi134340-jpg.github.io 있음
 * · Firestore 규칙: thursdayCinema 컬렉션은 누구나 읽기(true), 쓰기는 Google 로그인한 모든 사용자(request.auth != null)
 *
 * Google 로그인한 사용자라면 누구나 상영 기록 추가·수정·삭제와
 * '보고 싶은 영화' 체크를 할 수 있습니다. (읽기는 로그인 없이 가능)
 */

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyDL7XbUsKJtmQjVNa-2iIAGxpUGs_qNIjc",
  authDomain: "daeun-mandalart-2027.firebaseapp.com",
  projectId: "daeun-mandalart-2027",
  storageBucket: "daeun-mandalart-2027.firebasestorage.app",
  messagingSenderId: "1010846435125",
  appId: "1:1010846435125:web:46d8589c9b1f517dbd2e7c"
};

window.THURSDAY_SYNC = {
  /* Firestore 컬렉션 이름 — 영화 한 편(또는 보고 싶은 영화 한 줄)이 문서 하나 */
  collection: 'thursdayCinema'
};
