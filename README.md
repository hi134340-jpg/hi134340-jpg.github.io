# hi134340-jpg.github.io

다은님의 페이지들을 GitHub Pages로 올려 둔 저장소입니다.

- 입구: <https://hi134340-jpg.github.io/>
- 아침 경제·출판 기사: <https://hi134340-jpg.github.io/morning-articles/>
- 2027 만다라트: <https://hi134340-jpg.github.io/2027-mandalart/>
- 독서모임 책장: <https://hi134340-jpg.github.io/bookshelf/>
- 밀린 독서 모임: <https://hi134340-jpg.github.io/milled-bookclub/>
- 목요일엔 목요명화: <https://hi134340-jpg.github.io/thursday-cinema/>

## 폴더 구조

```
index.html                  네 사이트로 가는 입구 페이지
morning-articles/           아침 경제·출판 기사 (정적 사이트)
2027-mandalart/             2027 만다라트 (정적 사이트, Google 로그인 + Firestore 동기화)
bookshelf/                  독서모임 나무 책장 (정적 사이트, 누구나 읽기 + 관리자만 편집, Firestore 실시간 동기화)
milled-bookclub/            밀린 독서 모임 — 멤버별 책장 · 통계 (정적 사이트, 누구나 읽기 + 관리자만 편집, Firestore 실시간 동기화)
thursday-cinema/            목요일엔 목요명화 — 영화관 아카이브 (정적 사이트, 누구나 읽기 + Google 로그인 사용자 누구나 편집, Firestore 실시간 동기화)
```

## 매일 아침 기사 올리기

1. `morning-articles/data/articles.json`의 `days`에 오늘 날짜 키와 기사 2편(경제 1 + 출판 1)을 추가하고 `updated`를 바꿉니다.
2. 오프라인 스냅샷을 갱신합니다.

   ```bash
   python3 morning-articles/tools/sync-fallback.py
   ```

3. 커밋하고 push합니다.

   ```bash
   git add -A && git commit -m "articles: YYYY-MM-DD" && git push
   ```

push 뒤 1~2분 안에 사이트에 반영됩니다.

## 독서모임 책장

- 책 데이터는 Firestore `bookshelf` 컬렉션에 있고, 사이트의 `관리자 로그인`(`hi134340@gmail.com`) → `책 추가`/`수정`/`삭제`로 관리합니다.
- 자세한 내용은 `bookshelf/README.md` 참고.

## 밀린 독서 모임 — 멤버별 책장

- 노션 `RECORDING SPACE`의 ‘밀린 독서 모임’에서 추출한 174권 · 멤버 10명의 멤버별 책장과 📊 통계(요약 카드 · 멤버별 막대 · 월별 추이 · 장르 도넛)를 보여 줍니다.
- 책 데이터는 Firestore `milledBookclub` 컬렉션에 있고, 사이트의 `관리자 로그인`(`hi134340@gmail.com`) → `책 추가`/`수정`/완독 토글/`삭제`로 관리합니다. 누구나 로그인 없이 실시간으로 구경할 수 있습니다.
- 초기 데이터는 노션에서 추출한 `milled-bookclub/js/defaults.js` 스냅샷이며, 관리자가 처음 로그인하면 Firestore로 옮겨집니다.
- 자세한 내용은 `milled-bookclub/README.md` 참고.

## 목요일엔 목요명화 — 영화관 아카이브

- 노션 `RECORDING SPACE`의 ‘목요일엔 목요명화’에서 추출한 영화 87편과 ‘보고 싶은 영화 목록’ 34편을 클래식 영화관처럼 보여 줍니다(포스터 월 · 티켓 스텁 상세 모달 · 상영 예정작 · 극장 통계).
- 데이터는 Firestore `thursdayCinema` 컬렉션에 있고, 사이트의 `Google 로그인` → `＋ 새 상영 기록`/수정/삭제와 ‘보고 싶은 영화’ 체크로 편집합니다(Google 로그인한 사용자라면 누구나). 누구나 로그인 없이 실시간으로 구경할 수 있습니다.
- 포스터 83장은 `thursday-cinema/posters/`에 로컬 저장. 자세한 내용은 `thursday-cinema/README.md` 참고.
