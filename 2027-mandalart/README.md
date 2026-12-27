# 2027 만다라트 — 독립 웹사이트

기존 Pickle 미니앱 `2027 만다라트`(`mini-apps/2027-mandalart/index.html`)를 그대로 옮긴 정적 웹사이트입니다.
**Frutiger Aero(투명 유리·하늘·풀밭·수족관 배너·물방울)** 디자인과 8개 영역 · 64개 실천 항목(총 73칸) 데이터를 유지했고,
폰과 PC에서 편하게 쓰도록 반응형 레이아웃과 실시간 동기화 준비를 더했습니다.

## 폴더 구조

```
2027-mandalart/
├── index.html                  페이지
├── css/style.css               프루티거 에어로 스타일 + 반응형 레이아웃
├── js/
│   ├── defaults.js             기본값 (8개 영역 · 64개 항목 · 핵심 목표)
│   ├── store.js                ★ 저장소 레이어 (localStorage ↔ Firestore 실시간 동기화)
│   └── app.js                  화면·편집·진행률·해시 라우팅
├── firebase-config.js          ★ Firebase 설정 (지금은 null → 이 기기에만 저장)
├── firebase-config.example.js  설정 예시 (참고용)
├── banner.jpg                  수족관 배너 이미지
└── README.md
```

## 화면 구성

| 화면 | 모바일 | PC (980px 이상) |
| --- | --- | --- |
| 보드 | 3×3 (핵심 목표 + 8개 영역 타일) | 왼쪽에 보드, 오른쪽에 선택한 영역 상세가 **나란히** |
| 영역 상세 | 타일을 누르면 3×3 실천 항목이 열림 (← 로 돌아가기) | 오른쪽 패널에서 영역을 바꿔 가며 바로 편집 |
| 9×9 전체 | 상단 `9×9 전체` 버튼 → 81칸 전체 보기, 칸을 누르면 그 영역으로 이동 | 한 화면에 9×9 전체, 칸을 누르면 해당 영역이 열림 |

- 칸을 눌러 내용을 고치고(`contenteditable`), Enter로 저장 · Esc로 되돌리기.
- 물방울(달성 버블)을 누르면 완료 토글, 위 달성률 게이지·영역별 n/8 진행도가 함께 바뀝니다.
- 주소 해시(`#/board`, `#/area/1`~`#/area/8`, `#/all`)로 현재 보기가 유지되고, 브라우저 뒤로 가기도 동작합니다.
- 라이트/다크 모드 자동, `prefers-reduced-motion` 존중, 안전 영역(`env(safe-area-inset-*)`) 여백 반영.

## 저장 방식

- 키 하나 = 값 하나: `cell_a1` ~ `cell_a8_8`, `cell_root`, `done_a1` ~ `done_a8_8`, `done_root`
  (기존 미니앱과 **같은 키 이름**입니다. 값은 문자열, 완료는 `'1'`/`'0'`.)
- 기본은 이 브라우저의 `localStorage`에 저장합니다. 같은 브라우저의 여러 탭은 서로 즉시 반영됩니다.
- 저장된 값이 없는 칸은 `js/defaults.js`의 기본값을 보여 줍니다(기본값은 저장소에 쓰지 않음).
- `@ts`(예: `cell_a1@ts`)는 마지막으로 바꾼 시각을 기록하는 보조 키입니다.

## Firebase Firestore 실시간 동기화 켜기

`firebase-config.js`에 Firebase 웹 앱 설정을 붙여 넣기만 하면 켜집니다. **페이지 코드는 고칠 필요 없습니다.**

### 1. Firebase Console에서 준비

1. <https://console.firebase.google.com> → 프로젝트 추가 → 프로젝트 안에서 **웹 앱(`</>`)** 추가 → SDK 구성 값 복사.
2. 왼쪽 메뉴 **Build > Firestore Database** → 데이터베이스 만들기 (위치 `asia-northeast3` 서울 권장).
3. (권장) **Build > Authentication** → Sign-in method → **익명(Anonymous)** 사용 설정.
   → 익명 로그인을 쓰면 보안 규칙으로 "로그인한 사람만" 읽고 쓰게 잠글 수 있습니다.

### 2. `firebase-config.js` 채우기

```js
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSy...",
  authDomain: "my-mandalart.firebaseapp.com",
  projectId: "my-mandalart",
  storageBucket: "my-mandalart.firebasestorage.app",
  messagingSenderId: "123456789012",
  appId: "1:123456789012:web:abcdef1234567890"
};
window.MANDALART_SYNC = {
  collection: 'mandalart2027',
  anonymousAuth: true   // 익명 로그인을 켰을 때만 true
};
```

### 3. Firestore 보안 규칙

익명 로그인을 켠 경우 (`anonymousAuth: true`) — 로그인한 사용자만 접근:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /mandalart2027/{docId} {
      allow read, write: if request.auth != null;
    }
  }
}
```

익명 로그인 없이 먼저 테스트만 하고 싶다면 (`anonymousAuth: false`):

```
      allow read, write: if true;   // ⚠️ 누구나 접근 가능 — 테스트용으로만
```

### 4. 끝

`git push` 후 폰과 PC에서 페이지를 열면 메뉴바 오른쪽 표시가
`자동 저장 켜짐` → `동기화 연결 중…` → **`실시간 동기화 켜짐`** 으로 바뀝니다.
어느 한쪽에서 칸을 고치면 다른 쪽 화면에 바로 나타나고, 상태바에 `다른 기기에서 반영됨`이 잠깐 표시됩니다.
연결에 실패하면 자동으로 이 기기 저장 모드로 계속 쓸 수 있습니다(`이 기기에 저장 · 동기화 오류`).

### 동작 구조 (`js/store.js`)

- Firestore **컬렉션 `mandalart2027`** (이름 변경 가능)에 **칸 하나 = 문서 하나**로 저장합니다.
  문서 ID는 키(`cell_a1`, `done_a1_1`…), 내용은 `{ value: "문자열", updatedAt: 1798..., by: "web-xxxx" }`.
  → 두 기기가 서로 다른 칸을 동시에 고쳐도 서로 덮어쓰지 않습니다.
- `onSnapshot(collection)`으로 컬렉션 전체를 실시간 구독하고, 바뀐 값은 `localStorage`에도 캐시합니다(오프라인 새로고침 대비).
- 이 기기에서 바꾸면 `localStorage`에 즉시 저장 + `setDoc`으로 그 칸 문서만 씁니다.
- 처음 연결할 때 병합 규칙:
  - 원격에만 있는 키 → 이 기기로 내려받기
  - 이 기기에만 있는 키 → 클라우드로 올리기 (미니앱 때 `localStorage`에만 있던 값 옮기기)
  - 양쪽에 값이 다른 키 → `updatedAt`(ms) 기준으로 더 최근 쪽이 이김
- SDK는 Firebase 공식 CDN(`www.gstatic.com/firebasejs/10.12.5`)에서 Firestore가 켜질 때만 동적으로 불러옵니다.
  (설정이 없으면 CDN에 접속하지 않습니다 → 오프라인에서도 그대로 동작.)
- 오프라인 캐시: 가능하면 IndexedDB 영속 캐시(`persistentLocalCache`)를 쓰고, 안 되면 기본 캐시로 떨어집니다.

## 로컬에서 보기

```bash
cd sites
python3 -m http.server 8000
# → http://localhost:8000/2027-mandalart/
```
`index.html`을 파일로 직접 열어도(`file://`) 동작합니다(localStorage만 사용).
