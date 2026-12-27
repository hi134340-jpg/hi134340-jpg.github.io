# 아침 경제·출판 기사 — 독립 웹사이트

기존 Pickle 미니앱 `아침 경제·출판 기사`(`mini-apps/morning-articles/index.html`)를 그대로 옮긴 정적 웹사이트입니다.
"깔끔한" 화면 그대로, PC에서는 같은 날 기사 2편이 나란히 놓입니다. (라이트/다크 모드 자동)

## 폴더 구조

```
morning-articles/
├── index.html                 페이지
├── styles.css                 스타일 (미니앱 디자인 + PC 2열 반응형)
├── app.js                     동작 (fetch → 렌더링, 읽음/메모)
├── data/
│   ├── articles.json          ★ 기사 데이터 (매일 아침 이 파일만 고치면 됩니다)
│   └── articles.fallback.js   articles.json의 오프라인 스냅샷 (서버 없이 열 때 사용)
└── tools/
    └── sync-fallback.py       articles.json → articles.fallback.js 복사
```

## 데이터 형식 (`data/articles.json`)

```json
{
  "title": "아침 경제·출판 기사",
  "updated": "2026-12-27T08:36:00+09:00",
  "days": {
    "2026-12-27": [
      {
        "id": "2026-12-27-econ",
        "category": "경제",
        "title": "기사 제목",
        "press": "언론사",
        "date": "2026-12-27",
        "why": "왜 골랐는지 한 줄",
        "terms": [
          { "term": "개념 이름", "desc": "쉬운 풀이" }
        ],
        "url": "https://..."
      },
      { "id": "2026-12-27-pub", "category": "출판", "...": "..." }
    ]
  }
}
```

- `days`의 키가 "그날 아침 올라온 날짜"(`YYYY-MM-DD`)이고, 화면은 날짜 내림차순으로 묶어 보여 줍니다.
- 기존 미니앱의 `day_YYYY-MM-DD` 값(JSON 배열 문자열)을 **키에서 `day_`만 떼고** 그대로 넣으면 됩니다.
- 각 기사의 `date`는 올라온 날짜(키와 같은 값)로 맞춰 두었습니다.
- `updated`는 페이지 맨 아래 "마지막 업데이트" 줄에 표시됩니다.

현재 들어 있는 데이터: 2026-12-18 ~ 2026-12-27, 10일 · 20편.
(12-18은 미니앱에 내장돼 있던 2편, 12-19~12-27은 미니앱 `state`에 저장돼 있던 9일분입니다.)

## 매일 아침 새 기사 올리기

1. `data/articles.json`의 `days`에 오늘 날짜 키와 기사 2편(경제 1 + 출판 1)을 추가하고, `updated`를 현재 시각으로 바꿉니다.
2. (권장) 오프라인 스냅샷 갱신:
   ```bash
   python3 tools/sync-fallback.py
   ```
3. `git add -A && git commit -m "articles: 2026-12-28" && git push`
   → GitHub Pages(또는 올려 둔 서버)에 push하는 순간 바로 반영됩니다.

> 지금 Pickle 예약 작업 `📰 아침 경제·출판 기사 요약`은 미니앱 state(`mini-app state set ... day_YYYY-MM-DD`)에 넣고 있습니다.
> 독립 웹사이트로 갈아끼울 때는 같은 JSON을 `data/articles.json`에 쓰고 위처럼 push하도록 바꾸면 됩니다.

## 동작 메모

- 페이지는 `fetch('data/articles.json', { cache: 'no-store' })`로 데이터를 읽습니다. 실패하면(`file://`로 열었거나 JSON이 없을 때) `data/articles.fallback.js` 스냅샷을 대신 보여 줍니다.
- **읽음**(`read_<id>`), **한 줄 메모**(`memo_<id>`), 필터 선택은 그 브라우저의 `localStorage`에만 저장됩니다(기기 간 동기화 없음 — 미니앱과 동일).
- 기사 수정·삭제도 `articles.json`만 고치면 됩니다.

## 로컬에서 보기

```bash
cd sites
python3 -m http.server 8000
# → http://localhost:8000/morning-articles/
```
