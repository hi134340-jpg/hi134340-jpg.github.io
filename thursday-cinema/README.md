# 🎬 목요일엔 목요명화 — 영화관 컨셉 웹사이트

노션 `RECORDING SPACE`의 **목요일엔 목요명화** 페이지(영화 DB `목요명화` + 토글 `보고 싶은 영화 목록`)를
클래식 영화관 로비처럼 보여 주는 정적 사이트입니다. (GitHub Pages: `https://hi134340-jpg.github.io/thursday-cinema/`)

- 검색 노출 차단: `<meta name="robots" content="noindex, nofollow">`
- 디자인: 극장 다크(`#0D0C11`~`#16131D`) + 벨벳 버건디(`#8C1D2F`) + 금빛(`#E6B85C`), 마키 전구 · 영사기 스포트라이트 · 필름 그레인
- 세 탭: **상영작 아카이브**(티켓 모양 영화 카드 · 검색 · 정렬) / **상영 예정작**(보고 싶은 영화 체크리스트) / **극장 통계**
- 영화 카드: 포스터·제목·감독/연도가 든 메인 영역 + 절취선(양옆 반원 노치·점선) + 티켓 스텁(상영 번호 `NO. 001`~ · 상영일 · 재희/고고 평점)
- 포스터를 누르면 **티켓 스텁 모양 상세 모달**이 열려 재희·고고의 평점과 감상평을 나란히 보여 줍니다 (모바일은 위아래).

## 구성

```
thursday-cinema/
├── index.html              화면
├── css/style.css           클래식 영화관 테마
├── js/defaults.js          노션 스냅샷 (영화 87편 · 보고 싶은 영화 34편, 2026-12-27 추출)
├── js/store.js             Firestore 실시간 구독 + Google 로그인 인증/쓰기
├── js/app.js               렌더링 · 모달 · 통계 · 편집 폼
├── firebase-config.js      FIREBASE_CONFIG + THURSDAY_SYNC (컬렉션 thursdayCinema)
├── posters/                로컬 포스터 이미지 83장 (파일명 = 노션 페이지 id)
└── README.md
```

### 포스터

- 포스터 속성은 노션에 없어서, 영화별 공식 포스터를 **네이버 영화 검색(640px)** 에서 찾아 로컬에 저장했습니다.
- 4편(EX MACHINA·건전지 엄마·눈눈눈·벌레)은 포스터를 찾지 못했고, 6편(4000BPM·X의 저주·가슴이 터질 것만 같아!·재희에게·우리의 여정·2인 1실)은
  포스터 대신 가로 스틸컷만 있어서 — 제목·감독·상영일이 들어간 **빈티지 포스터 카드를 CSS로 렌더링**합니다.
- 이미지가 없는 영화는 `poster`가 빈 문자열이고 `still`(스틸컷 경로)이 있거나 둘 다 비어 있습니다.

## Firestore (프로젝트 `daeun-mandalart-2027` · 컬렉션 `thursdayCinema`)

- **읽기**: 누구나 (`allow read: if true;`)
- **쓰기**: Google 로그인한 모든 사용자 (`request.auth != null`)
- 문서 한 개 = 영화 한 편 또는 보고 싶은 영화 한 줄

| 필드 | 영화(`kind: "movie"`) | 보고 싶은 영화(`kind: "wish"`) |
| --- | --- | --- |
| `kind` | `"movie"` | `"wish"` |
| `title` / `text` | 영화 제목 | 영화 제목 |
| `directors` | 감독 배열 | – |
| `date` | 관람 날짜 `YYYY-MM-DD` | – |
| `jaehee`, `gogo` | 평점(0~10, 없으면 null) | – |
| `jaeheeReview`, `gogoReview` | 감상평 | – |
| `poster`, `still` | 이미지 경로/URL (없으면 `""`) | – |
| `done` | – | 관람 완료 여부 |
| `order`, `createdAt`, `updatedAt` | 정렬·시각 | 정렬·시각 |

- 컬렉션이 비어 있으면 노션 스냅샷(`js/defaults.js`)을 그대로 보여 줍니다.
- Google 로그인하면 빈 컬렉션에 스냅샷을 한 번에 옮겨 담고, 그때부터 폰·PC가 실시간 동기화됩니다.
- Google 로그인한 사용자라면 누구나 화면에서 **새 상영 기록 추가 · 수정 · 삭제**, **보고 싶은 영화 체크 · 추가 · 삭제**를 할 수 있습니다.

### Firestore 규칙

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
    match /milledBookclub/{docId} {
      allow read: if true;
      allow write: if request.auth != null && request.auth.token.email == 'hi134340@gmail.com';
    }
    match /thursdayCinema/{docId} {
      allow read: if true;
      allow write: if request.auth != null;
    }
  }
}
```

## 로컬에서 미리 보기

```bash
cd sites && python3 -m http.server 8000
# http://localhost:8000/thursday-cinema/
```

## 노션 데이터가 바뀌면

1. 노션 DB(`13874e84-adf1-8175-b9b5-000b7fd1a49a`)·토글(`13874e84-adf1-810f-a587-f67e3412a90b`)을 다시 조회해 `js/defaults.js` 스냅샷을 갱신하고,
2. `sites/thursday-cinema/`를 `work/hi134340-jpg.github.io/thursday-cinema/`로 복사해 commit → push.
   (Firestore에 이미 옮긴 뒤라면 화면에서 직접 추가·수정하는 편이 더 빠릅니다.)

## 참고

- 노션의 `보고 싶은 영화 목록`에 `서브스턴스`가 두 번 들어 있어, 사이트에는 한 번만 표시합니다.
- 노션에서 `관람 날짜`만 있고 평점·감상평이 비어 있는 26편(2026-02-07 ~ 2026-12-26)은 "평점 전"으로 표시되고 통계 평균에서 빠집니다.
