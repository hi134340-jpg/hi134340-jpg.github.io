# hi134340-jpg.github.io

다은님의 페이지들을 GitHub Pages로 올려 둔 저장소입니다.

- 입구: <https://hi134340-jpg.github.io/>
- 아침 경제·출판 기사: <https://hi134340-jpg.github.io/morning-articles/>
- 2027 만다라트: <https://hi134340-jpg.github.io/2027-mandalart/>
- 독서모임 책장: <https://hi134340-jpg.github.io/bookshelf/>

## 폴더 구조

```
index.html                  세 사이트로 가는 입구 페이지
morning-articles/           아침 경제·출판 기사 (정적 사이트)
2027-mandalart/             2027 만다라트 (정적 사이트, Google 로그인 + Firestore 동기화)
bookshelf/                  독서모임 나무 책장 (정적 사이트, 누구나 읽기 + 관리자만 편집, Firestore 실시간 동기화)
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
