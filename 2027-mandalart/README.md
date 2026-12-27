# 2027 만다라트 — 독립 웹사이트

다은님의 2027 만다라트(9×9 · 81칸)를 **Refined Frutiger Aero / Frosted Glass** 디자인으로 다시 만든 정적 사이트입니다.
**Google 로그인(`hi134340@gmail.com` 전용) 잠금**과 **Firestore 실시간 동기화**가 연결되어 있습니다.

- 주소: <https://hi134340-jpg.github.io/2027-mandalart/>

## 화면 구성

| 화면 | 설명 |
| --- | --- |
| 🔒 잠금 화면 | "다은님의 2027 만다라트" — `Google로 로그인` 버튼. 로그인 전에는 만다라트 내용이 보이지 않습니다. |
| **9×9 전체 (기본)** | 핵심 목표 1 + 8개 영역 허브 8 + 실천 항목 64 = 81칸이 한 화면에. 가운데 블록은 골드·아쿠아 글래스, 주변 8개 영역 블록은 각기 다른 파스텔 글래스 톤. |
| 3×3 영역 (보조 탭) | 3×3 보드 → 영역 타일을 누르면 그 영역의 8개 실천 항목(3×3)이 열립니다. PC(960px 이상)에서는 좌우로 나란히. |
| 칸 편집 시트 | 칸을 누르면 글래스 팝업(모바일은 아래에서 올라오는 시트)이 열립니다. 내용 수정·`달성 체크`·`기본값으로` 되돌리기. 고친 내용은 자동 저장. |

- 상단 바: 타이틀 · 달성률 알약(`n/73`) · 동기화 상태 · 다크/라이트 토글 · 로그아웃
- 주소 해시: `#/all`(9×9 전체 · 기본), `#/board`(3×3 보드), `#/area/1`~`#/area/8`(영역 상세)

## 로그인 잠금

- Firebase Authentication **Google 로그인** 사용 (`signInWithPopup`, 팝업이 막히면 `signInWithRedirect`로 자동 전환)
- 허용 계정: `hi134340@gmail.com` 하나뿐 (`firebase-config.js`의 `MANDALART_SYNC.allowedEmail`)
- 다른 구글 계정으로 로그인하면 **즉시 `signOut()`** 하고
  `허용된 계정이 아닙니다 (hi134340@gmail.com만 접근 가능)` 안내를 띄웁니다.
- 로그아웃하면 구독을 끊고 이 기기의 캐시(localStorage)도 비워, 내용이 화면·저장소에 남지 않습니다.
- 브라우저가 로그인 상태를 기억하므로(로컬 지속성) 다음 방문 때는 다시 로그인하지 않아도 열립니다.

## Firestore 실시간 동기화

- 프로젝트: `daeun-mandalart-2027` (Spark 무료 플랜, Firestore 리전 `asia-northeast3` 서울)
- 컬렉션 `mandalart2027` — **칸 하나 = 문서 하나** (문서 ID = `cell_a1`, `done_a1_1`, …)
  문서 내용 `{ value: "문자열", updatedAt: 1798…, by: "web-xxxx" }`
- 첫 연결 때: 원격에만 있는 값은 내려받고, 이 기기에만 있던 값은 올리고, 양쪽이 다르면 `updatedAt`이 더 최근인 쪽을 씁니다.
- 이후 바뀐 문서는 `onSnapshot`으로 실시간 반영되고, 상태바(동기화 알약)에 `다른 기기에서 반영됨`이 잠깐 표시됩니다.
- Firestore 보안 규칙 (Console에 게시됨):

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /mandalart2027/{docId} {
      allow read, write: if request.auth != null && request.auth.token.email == 'hi134340@gmail.com';
    }
  }
}
```

- Firebase SDK(v10.12.5)는 공식 CDN(`www.gstatic.com/firebasejs/10.12.5/`)에서 필요할 때 동적으로 불러옵니다.
- 설정이 없는 경우(`FIREBASE_CONFIG = null`)에는 예전처럼 이 브라우저(localStorage)에만 저장하는 모드로 동작합니다.

## 파일 구조

```
2027-mandalart/
├── index.html                  잠금 화면 · 상단 바 · 9×9/3×3 화면 · 편집 시트
├── css/style.css               Refined Frutiger Aero (프로스트 글래스) 스타일
├── js/
│   ├── defaults.js             기본값 (8개 영역 · 64개 항목 · 핵심 목표)
│   ├── store.js                저장소 + 구글 로그인 잠금 + Firestore 실시간 동기화
│   └── app.js                  9×9/3×3 렌더링 · 편집 시트 · 진행률 · 해시 라우팅
├── firebase-config.js          ★ 실제 Firebase 설정 · allowedEmail
├── firebase-config.example.js  설정 예시 (참고용)
├── banner.jpg                  (이전 디자인의 수족관 배너 — 현재 미사용)
└── README.md
```

## 저장 키

`cell_root`, `cell_a1`~`cell_a8`, `cell_a1_1`~`cell_a8_8`, `done_*` (값은 문자열, 완료는 `'1'`/`'0'`).
기존 미니앱·이전 버전과 **같은 키 이름**이라 저장해 둔 내용이 그대로 이어집니다.

## 로컬에서 보기

```bash
cd sites
python3 -m http.server 8000
# → http://localhost:8000/2027-mandalart/
```

`localhost`는 Firebase 승인된 도메인에 기본 포함되어 있어 로컬에서도 구글 로그인이 동작합니다.
