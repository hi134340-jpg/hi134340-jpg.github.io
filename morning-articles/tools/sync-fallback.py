#!/usr/bin/env python3
"""data/articles.json을 data/articles.fallback.js 스냅샷으로 복사합니다.

index.html을 서버 없이(file://) 열면 fetch()가 막히는데, 그때 이 스냅샷을 대신 읽습니다.
data/articles.json을 고친 뒤에 실행해 두면 로컬(파일 열기)에서도 최신 기사가 보입니다.

    python3 tools/sync-fallback.py
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)
SRC = os.path.join(SITE, 'data', 'articles.json')
DST = os.path.join(SITE, 'data', 'articles.fallback.js')

HEADER = (
    "/* 자동 생성 파일 — data/articles.json을 고친 뒤 `python3 tools/sync-fallback.py`로 다시 만드세요. */\n"
)


def main():
    with open(SRC, encoding='utf-8') as f:
        doc = json.load(f)
    with open(DST, 'w', encoding='utf-8') as f:
        f.write(HEADER)
        f.write('window.__ARTICLES_FALLBACK__ = ')
        json.dump(doc, f, ensure_ascii=False, indent=2)
        f.write(';\n')
    days = doc.get('days', {})
    total = sum(len(v) for v in days.values()) if isinstance(days, dict) else 0
    print('synced {} -> {} ({}일 · {}편)'.format(SRC, DST, len(days), total))


if __name__ == '__main__':
    main()
