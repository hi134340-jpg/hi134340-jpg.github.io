# 독서모임 책장 — 나무 책장 웹사이트

다은님의 독서모임에서 **함께 읽은 책을 한 권씩 꽂아 두는** 따뜻한 나무 책장(Warm Wooden Bookshelf) 정적 사이트입니다.
링크를 연 모임원은 **로그인 없이** 책장과 각 책의 기록을 바로 볼 수 있고, `hi134340@gmail.com` 관리자로 로그인했을 때만 책을 추가·수정·삭제할 수 있습니다.

- 주소: <https://hi134340-jpg.github.io/bookshelf/>
- 입구 페이지: <https://hi134340-jpg.github.io/>

## 화면 구성

| 부분 | 설명 |
| --- | --- |
| 나무 책장 | 오크·월넛 나무 프레임과 선반 널 위에 표지가 꽂힌 모습. PC는 선반당 4~5권, 넓은 화면은 5권, 태블릿 4권·3권, 모바일은 2권씩 선반에 올라갑니다. |
| 책 한 권 | 실제 표지(또는 표지가 없을 때 제목과 어울리는 기본 표지 자동 생성) + 종이 라벨 카드(제목 · 저자 · 읽은 날짜 · 모임 한줄평/메모) |
| 상세 모달 | 책 표지를 누르면 열립니다. 큰 표지, 제목, 저자 · 출판사, 읽은 날짜, 한줄평/메모. 관리자는 여기서 `수정` · `삭제` |
| 책 추가 · 수정 모달 | 제목(필수) · 저자 · 출판사 · 읽은 날짜 · 한줄평/메모 · 표지 이미지(주소 입력, 파일 업로드 시 가로 440px 이하 JPEG Data URL로 자동 리사이즈, 또는 비우면 기본 표지 자동 생성) |
| 관리자 로그인 | 상단의 작은 `관리자 로그인` 버튼 → Google 계정 선택. `hi134340@gmail.com`이 아닌 계정은 즉시 로그아웃 + 안내 |

- 상단 툴바: 함께 읽은 책 권수 · 연결 상태(`실시간 연결됨`) · `＋ 책 추가`(관리자 로그인 후 활성)
- `<meta name="robots" content="noindex, nofollow">`로 검색 노출을 막아 두었습니다.

## 초기 도서 4권

| 순서 | 제목 | 저자 | 출판사 | 표지 |
| --- | --- | --- | --- | --- |
| 1 | 용의자 X의 헌신 | 히가시노 게이고 | 재인 (2017) | `covers/suspect-x.jpg` |
| 2 | 긴 이별을 위한 짧은 편지 | 페터 한트케 | 문학동네 (세계문학전집 68) | `covers/short-letter.jpg` |
| 3 | 네 이웃의 식탁 | 구병모 | 민음사 (오늘의 젊은 작가 19) | `covers/neighbors-table.jpg` |
| 4 | 일주일 | 최진영 | 자음과모음 (트리플 8) | `covers/one-week.jpg` |

- 표지는 알라딘·교보문고 도서 정보의 실제 표지 이미지를 내려받아 `covers/`에 로컬 이미지로 저장했습니다(깨지지 않음).
- **읽은 날짜와 한줄평/메모는 아직 알려주지 않으셔서 비워 두었습니다.** 관리자 로그인 → 책 선택 → `수정`에서 채우면 책장 라벨과 상세 모달에 바로 나타나고 실시간으로 반영됩니다.

## Firebase (2027 만다라트 프로젝트 재사용)

- 프로젝트: `daeun-mandalart-2027` (Spark 무료 플랜, Firestore 리전 `asia-northeast3` 서울)
- Authentication: Google 로그인 (승인된 도메인 `hi134340-jpg.github.io` 기존 등록분 사용)
- Firestore 컬렉션: **`bookshelf`** — 책 한 권이 문서 하나

문서 필드:

```
{
  title: "제목",
  author: "저자",
  publisher: "출판사",
  readDate: "YYYY-MM-DD" (또는 ""),
  memo: "한줄평/메모",
  cover: "covers/파일.jpg" | "https://…" | "data:image/jpeg;base64,…" | "",
  order: 1,                 // 책장에 꽂히는 순서 (추가할 때마다 +1)
  createdAt: 1798…,          // ms
  updatedAt: 1798…           // ms
}
```

- Firestore 보안 규칙 (Console에 게시됨):

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /mandalart2027/{docId} {
      allow read, write: if request.auth != null && request.auth.token.email == 'hi134340@gmail.com';
    }
    match /bookshelf/{docId} {
      allow read: if true;
      allow write: if request.auth != null && request.auth.token.email == 'hi134340@gmail.com';
    }
  }
}
```

- 읽기는 로그인 없이 `onSnapshot`으로 실시간 구독하므로, 관리자가 책을 꽂거나 고치면 열려 있는 모두의 화면에 바로 반영됩니다.
- Firebase SDK(v10.12.5)는 공식 CDN(`www.gstatic.com/firebasejs/10.12.5/`)에서 동적으로 불러옵니다.
- Firebase를 불러오지 못하는 환경(오프라인 미리보기 등)에서는 `js/defaults.js`의 초기 4권을 기본 목록으로 보여 줍니다.

## 파일 구조

```
bookshelf/
├── index.html              책장 · 상세 모달 · 책 추가/수정 모달
├── css/style.css           Warm Wooden Bookshelf 스타일 (나무 선반 · 크림·린넨 배경 · 기본 표지 팔레트)
├── js/
│   ├── defaults.js         초기 도서 4권 (오프라인 기본 목록)
│   ├── store.js            Firestore 실시간 구독 + 관리자 Google 로그인 + 책 CRUD
│   └── app.js              선반 렌더링 · 상세/편집 모달 · 표지 미리보기·리사이즈
├── firebase-config.js      ★ FIREBASE_CONFIG(만다라트와 동일) + BOOKSHELF_SYNC
├── covers/                 초기 4권 표지 이미지 (로컬)
└── README.md
```

## 로컬에서 보기

```bash
cd sites
python3 -m http.server 8000
# → http://localhost:8000/bookshelf/
```

`localhost`는 Firebase 승인된 도메인에 기본 포함되어 있어 로컬에서도 실시간 연결·관리자 로그인이 동작합니다.
