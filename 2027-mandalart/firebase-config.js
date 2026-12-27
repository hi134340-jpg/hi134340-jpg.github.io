/* 2027 만다라트 — Firebase 실시간 동기화 설정
 *
 * 지금은 null 이라서 이 브라우저(localStorage)에만 저장됩니다.
 * 나중에 Firebase Console에서 만든 웹 앱 설정을 아래 FIREBASE_CONFIG에 그대로 붙여 넣으면
 * 그 순간부터 폰과 PC가 Firestore로 실시간 양방향 동기화됩니다. (페이지 코드는 고칠 필요 없음)
 *
 * 설정 방법과 Firestore 보안 규칙 예시는 README.md를 참고하세요.
 */

window.FIREBASE_CONFIG = null;

/* 예시 (주석을 풀고 실제 값으로 바꾸세요):

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSy...",
  authDomain: "my-mandalart.firebaseapp.com",
  projectId: "my-mandalart",
  storageBucket: "my-mandalart.firebasestorage.app",
  messagingSenderId: "123456789012",
  appId: "1:123456789012:web:abcdef1234567890"
};
*/

window.MANDALART_SYNC = {
  /* Firestore 컬렉션 이름 — 칸 하나가 문서 하나(cell_a1, done_a1, ...) */
  collection: 'mandalart2027',

  /* Firebase Console > Authentication > Sign-in method 에서 '익명(Anonymous)'을 켠 뒤
     true로 바꾸면 로그인한 사용자만 읽고 쓸 수 있게 규칙을 잠글 수 있습니다. */
  anonymousAuth: false
};
