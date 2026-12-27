# hi134340-jpg.github.io

다은님의 두 페이지를 GitHub Pages로 올려 둔 저장소입니다.

- 입구: <https://hi134340-jpg.github.io/>
- 아침 경제·출판 기사: <https://hi134340-jpg.github.io/morning-articles/>
- 2027 만다라트: <https://hi134340-jpg.github.io/2027-mandalart/>

## 폴더 구조

```
index.html                  두 사이트로 가는 입구 페이지
morning-articles/           아침 경제·출판 기사 (정적 사이트)
2027-mandalart/             2027 만다라트 (정적 사이트)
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
