/* 독서모임 책장 — 초기 도서 4권 (오프라인 미리보기용 기본 목록)
 *
 * 실제 운영 데이터는 Firestore `bookshelf` 컬렉션에 있고,
 * Firebase에 연결되지 않을 때(로컬 미리보기·네트워크 오류)만 이 목록을 보여 줍니다.
 */
window.BOOKSHELF_DEFAULTS = [
  {
    id: 'seed-suspect-x',
    order: 1,
    title: '용의자 X의 헌신',
    author: '히가시노 게이고',
    publisher: '재인',
    readDate: '',
    memo: '',
    cover: 'covers/suspect-x.jpg'
  },
  {
    id: 'seed-short-letter',
    order: 2,
    title: '긴 이별을 위한 짧은 편지',
    author: '페터 한트케',
    publisher: '문학동네',
    readDate: '',
    memo: '',
    cover: 'covers/short-letter.jpg'
  },
  {
    id: 'seed-neighbors-table',
    order: 3,
    title: '네 이웃의 식탁',
    author: '구병모',
    publisher: '민음사',
    readDate: '',
    memo: '',
    cover: 'covers/neighbors-table.jpg'
  },
  {
    id: 'seed-one-week',
    order: 4,
    title: '일주일',
    author: '최진영',
    publisher: '자음과모음',
    readDate: '',
    memo: '',
    cover: 'covers/one-week.jpg'
  }
];
