# 📖 밀린 독서 모임 — 멤버별 책장

`https://hi134340-jpg.github.io/milled-bookclub/`

다은님의 노션(`RECORDING SPACE`) **‘밀린 독서 모임’** 페이지를 바탕으로 만든 멤버별 책장 웹사이트입니다.
노션의 도서 DB(`나를 기다리는 책들...`) **174권**과 `페이지 합계` DB의 멤버 10명(경하 · 묭 · 보늬 · 북북이 · 나인 · 서연 · 단이 · 연욱 · 고래 · 자교) 데이터를 그대로 옮겼습니다.

## 화면 구성

- **상단 멤버 탭**: `전체` + 멤버 10명(프로필 사진 · 멤버별 색). 누르면 그 멤버의 전용 책장으로 이동합니다(`#/m/<slug>`).
- **📚 전체 책장** (`#/`):
  - 모임 소개 히어로(부제 `밀리의 서재가 영원히 밀리고 있는 소녀들 ･*･:≡(　ε:)`)와 요약 수치
  - 완독 여부(`전체 / ✅ 완독 / 📖 읽는 중`), `이달의` 월, 검색어로 필터링
  - 10명 멤버의 책장을 섹션별로 한눈에 (멤버별 완독 권수 · 완독 페이지 · 완독률 바 + `이 책장만 보기 →`)
- **멤버 책장** (`#/m/<slug>`):
  - 프로필 · `✅ 완독 N권` · `📄 총 완독 페이지 Np` · `읽는 중` · `등록` · 순위 배지와 완독률 링(ring)
  - 그 멤버의 책 목록 (최근 읽은 달부터) + 같은 필터
- **책 카드 → 상세 모달**: 표지 · 제목 · 지은이 · 출판사 · 분야 · 페이지 수 · `이달의` 월 · 완독 여부 · 읽을 사람
- **📜 모임 규칙 모달**: 노션 ‘모임 규칙’ 페이지의 이용수칙 · 규칙 · X 계정(`@imnotreadnow`, `#밀린독서모임`) 그대로
- **📊 통계** (`#/stats`): 아래 ‘통계’ 절 참고
- `<meta name="robots" content="noindex, nofollow">` 로 검색엔진 노출을 막았습니다.

## 📊 통계 · 차트

외부 차트 라이브러리나 CDN 없이 **순수 SVG/CSS**로 그리고, Firestore 데이터가 바뀌면(책 추가 · 완독 체크 · 삭제) 바로 다시 계산됩니다. (`js/stats.js`)

1. **요약 카드 4개**: 모임 누적 권수 · 완독 권수/완독률 · 누적 완독 페이지 · 참여 멤버
2. **멤버별 독서량 비교 (가로 막대)**: `완독 페이지 / 권수` 전환. 막대는 **완독(진한 색) + 읽는 중(빗금)** 스택, 순위 · 아바타 · 완독 권수/읽는 중 권수 표시
3. **월별 독서 추이 (`이달의`)**: 노션 `이달의` 날짜 기준 2025-10 ~ 2026-12. `권수 / 페이지` 전환, 막대(완독 + 읽는 중 스택)를 누르면 그 달의 상세 숫자 표시
4. **장르별 분포**: 노션 세부 카테고리(한국소설 · 영미에세이 등)를 7개 장르(소설 · SF·과학 · 에세이 · 인문·철학 · 자기계발 · 사회·정치 · 기타)로 묶은 도넛 차트 + 범례 + 세부 카테고리 접어 보기
5. **독서 인사이트**: 가장 많이 완독한 멤버 · 가장 두툼한 책 · 많이 읽은 작가 TOP 5 등

### 노션 `페이지 합계` DB와 같은 집계 방식

- 멤버별 **완독 페이지 합계**는 노션 `페이지 합계` DB의 롤업과 같은 방식으로, `페이지 합계` **관계가 연결된 책**의 `완독_페이지`(완독 체크 시 페이지 수, 아니면 0) 합입니다.
- 노션에서 관계가 비어 있는 책 **1권**(`폭우 속의 우주` · 보늬 · 264p)은 노션 롤업에도 잡히지 않아 `excluded: true`로 두고 페이지 합계에서 뺐습니다. 그래서 사이트의 멤버별 완독 페이지가 노션 `페이지 합계` DB와 정확히 같습니다.
  - 보늬 **10,044p** · 묭 **5,349p** · 서연 **4,405p** · 단이 **3,783p** · 북북이 **2,816p** · 경하 **1,900p** · 연욱 **1,615p** · 나인 **1,596p** · 고래 **0p** · 자교 **0p** (합계 **31,508p**)
- **완독 권수**는 노션 `완독!` 체크박스 기준(126 / 174권, 완독률 72.4%), **전체 권수**는 `읽을 사람` 기준입니다. (그래서 보늬는 완독 39권 · 10,044p로 보이며, 통계 탭에 미연결 1권 제외 안내가 붙습니다.)

## Firebase — 누구나 읽기 / 다은님만 편집

- `2027 만다라트` 프로젝트(`daeun-mandalart-2027`)를 그대로 재사용합니다. (`firebase-config.js`의 `FIREBASE_CONFIG` 동일)
- **Firestore 컬렉션**: `milledBookclub` — 책 한 권이 문서 하나(`type: 'book'`), 컬렉션 상태 표시용으로 `_meta` 문서 하나.
- **읽기**: 누구나 (로그인 없이 `onSnapshot` 실시간 구독).
- **쓰기**: `hi134340@gmail.com` Google 로그인 시에만 (상단 `🔑 관리자 로그인`). 다른 계정은 즉시 로그아웃 + 안내.
- 규칙 (Firebase Console에 게시):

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
  }
}
```

- **초기 데이터 옮기기(seed)**: Firestore가 비어 있으면 노션에서 추출한 `js/defaults.js` 스냅샷을 보여주고, 관리자가 처음 로그인하면 그 174권을 `milledBookclub`으로 한 번 옮깁니다. 이후에는 Firestore가 원본이고 모두에게 실시간 동기화됩니다.
- **관리자 기능**: `＋ 책 추가` · 상세 모달에서 `완독 ↔ 읽는 중` 토글 · `수정` · `삭제`(두 번 눌러 확인).
  - 추가/수정 폼: 제목 · 지은이 · 출판사 · 분야 · 페이지 수 · 이달의(월) · 읽을 사람(10명) · 완독 체크 · 표지(URL 또는 이미지 업로드 → 360px 이하로 자동 축소해 저장, 비우면 제목이 들어간 기본 표지 자동 생성).
- 동기화 상태 뱃지: `연결 중…` · `실시간 동기화 중` · `노션 스냅샷` · `데이터 옮기는 중…` · `오프라인 · 스냅샷`

## 파일 구조

```
sites/milled-bookclub/
├── index.html
├── firebase-config.js          FIREBASE_CONFIG(만다라트와 동일) + MILLED_SYNC
├── js/
│   ├── defaults.js             노션에서 2026-12-27 추출한 초기 데이터 (174권 · 멤버 10명)
│   ├── stats.js                통계 계산 + SVG 도넛 / CSS 막대·월별 차트
│   ├── store.js                Firestore 실시간 구독 · Google 로그인 · seed · CRUD
│   └── app.js                  라우팅 · 렌더링 · 필터 · 모달 · 관리자 UI
├── css/style.css               warm paper + berry 테마, PC/모바일 반응형
└── assets/
    ├── covers/<bookId>.webp    책 표지 174장 (긴 변 360px WebP로 최적화)
    └── members/01_gyeongha.webp … 10_jagyo.webp   멤버 프로필 사진 10장 (240px WebP)
```

## 데이터 다시 만들기 (노션 → defaults.js)

`work/milled/`의 스크립트로 노션 데이터를 다시 추출·가공할 수 있습니다.

```bash
cd /workspace
python3 work/milled/extract_notion.py     # 노션 RECORDING SPACE → work/milled/raw/{books,totals}.json
python3 work/milled/download_assets.py    # 표지 · 프로필 이미지 내려받기 (sites/milled-bookclub/assets/)
python3 work/milled/build_site_data.py    # 이미지 최적화 + js/defaults.js + expected_stats.json 생성
```

## 로컬에서 보기

```bash
cd sites
python3 -m http.server 8000
# http://localhost:8000/milled-bookclub/
```
(Firebase 없이도 `defaults.js` 스냅샷으로 화면이 열립니다. 로컬 주소에서는 Google 로그인 승인 도메인 제약으로 관리자 로그인이 안 될 수 있어요.)
