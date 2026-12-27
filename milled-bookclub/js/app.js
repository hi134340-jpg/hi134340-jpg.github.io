/*!
 * app.js — 밀린 독서 모임 멤버별 책장
 *
 *   · 전체 보기: 10명 멤버별 책장을 섹션으로 한눈에 + 완독 여부 · 이달의 월 · 검색 필터
 *   · 멤버 탭: 멤버 한 명의 전용 책장 (완독 권수 · 총 완독 페이지 배지)
 *   · 📊 통계 탭: 요약 카드 · 멤버별 막대 · 월별 추이 · 장르 도넛 (실시간 데이터와 즉시 연동)
 *   · 책 상세 모달 · 모임 규칙 모달 · 관리자(hi134340@gmail.com)만 책 추가/수정/완독 토글/삭제
 */
(function () {
  'use strict';

  var D = window.MILLED_DEFAULTS || { club: {}, members: [], books: [], rules: {} };
  var ST = window.MilledStats;
  var esc = ST.esc, fmt = ST.fmt;

  var CURRENT_MONTH = currentMonth();
  /* 멤버 표시 순서: 가나다순 (경하 → 고래 → 나인 → 단이 → 묭 → 보늬 → 북북이 → 서연 → 연욱 → 자교) */
  var MEMBER_ORDER = ['경하', '고래', '나인', '단이', '묭', '보늬', '북북이', '서연', '연욱', '자교'];

  function sortMembers(list) {
    return (list || []).slice().sort(function (a, b) {
      var ia = MEMBER_ORDER.indexOf(a.name), ib = MEMBER_ORDER.indexOf(b.name);
      if (ia < 0) ia = 99;
      if (ib < 0) ib = 99;
      if (ia !== ib) return ia - ib;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
    });
  }

  var state = {
    club: D.club || {},
    members: sortMembers(D.members || []),
    rules: D.rules || {},
    books: (D.books || []).slice(),
    view: 'all',
    memberSlug: null,
    filters: {
      all: { status: 'all', month: CURRENT_MONTH, q: '' },
      member: { status: 'all', month: 'all', q: '' }
    },
    statsOpts: { memberMetric: 'pages', monthMetric: 'books', selectedMonth: null },
    auth: { resolved: false, busy: false, error: '', user: null, isAdmin: false },
    status: 'connecting',
    modal: null,           /* null | 'book' | 'form' | 'rules' */
    openBookId: null,
    editingId: null,
    confirmDelete: false,
    formCover: '',
    saving: false,
    statsCache: null
  };

  var memberBySlug = {}, memberByName = {};
  state.members.forEach(function (m) {
    memberBySlug[m.slug] = m;
    memberByName[m.name] = m;
  });

  var store = null;
  var lastAuthError = '';
  var prevAdmin = false;
  var toastTimer = null;
  var lastFocused = null;

  /* ────────────── 유틸 ────────────── */
  function $(id) { return document.getElementById(id); }

  function getBook(id) {
    for (var i = 0; i < state.books.length; i++) if (state.books[i].id === id) return state.books[i];
    return null;
  }

  function memberOf(book) {
    return memberByName[book && book.member] || {
      slug: '', name: (book && book.member) || '멤버 미지정',
      color: '#9A8C98', mid: '#CDBFCB', soft: '#F3EEF4', soft2: '#FAF7FA', avatar: ''
    };
  }

  function currentMonth() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
  }

  /* 완독 / 읽는 중 / 읽기 중단 — 완독이 아니고 '이달의'가 지나버린 달(< 이번 달)이면 읽기 중단 */
  function statusFrom(done, month) {
    if (done) return 'done';
    var mo = month ? String(month) : '';
    return (mo && mo >= CURRENT_MONTH) ? 'reading' : 'paused';
  }

  function bookStatus(b) {
    return statusFrom(b && b.done, b && b.month);
  }

  function statusBadgeText(status) {
    if (status === 'done') return '✓ 완독';
    if (status === 'paused') return '⏸️ 읽기 중단';
    return '읽는 중';
  }

  function statusChipHtml(status) {
    if (status === 'done') return '<span class="dchip done">✅ 완독</span>';
    if (status === 'paused') return '<span class="dchip paused">⏸️ 읽기 중단</span>';
    return '<span class="dchip reading">📖 읽는 중</span>';
  }

  function statusLabel(status) {
    if (status === 'done') return '완독';
    if (status === 'paused') return '읽기 중단';
    return '읽는 중';
  }

  function statusIcon(status) {
    if (status === 'done') return '✅';
    if (status === 'paused') return '⏸️';
    return '📖';
  }

  function sortBooks(list) {
    return list.slice().sort(function (a, b) {
      var ma = a.month || '', mb = b.month || '';
      if (ma !== mb) {
        if (!ma) return 1;
        if (!mb) return -1;
        return ma < mb ? 1 : -1;          /* 최신 달 먼저 */
      }
      var oa = Number(a.order) || 0, ob = Number(b.order) || 0;
      if (oa !== ob) return oa - ob;
      return (a.title || '').localeCompare(b.title || '', 'ko');
    });
  }

  function filterBooks(list, f) {
    var q = (f.q || '').toLowerCase();
    return list.filter(function (b) {
      if (f.status !== 'all' && bookStatus(b) !== f.status) return false;
      if (f.month !== 'all' && b.month !== f.month) return false;
      if (q) {
        var hay = ((b.title || '') + ' ' + (b.author || '') + ' ' + (b.publisher || '') + ' ' + (b.category || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  /* 전체 책장 기본값은 '이번 달' — 필터가 기본값에서 벗어났을 때만 초기화 버튼 표시 */
  function isFilterActive(which, f) {
    if (which === 'all') return f.status !== 'all' || f.month !== CURRENT_MONTH || !!f.q;
    return f.status !== 'all' || f.month !== 'all' || !!f.q;
  }

  function countText(which, matched, scopeLen, f) {
    var onlyMonth = f.status === 'all' && !f.q;
    if (which === 'all') {
      if (f.month === 'all' && onlyMonth) return '전체 ' + fmt(scopeLen) + '권 · ' + fmt(state.members.length) + '명의 책장';
      if (f.month === CURRENT_MONTH && onlyMonth) return '📅 이번 달 ' + fmt(matched) + '권 / 전체 ' + fmt(scopeLen) + '권';
      return '조건에 맞는 ' + fmt(matched) + '권 / 전체 ' + fmt(scopeLen) + '권';
    }
    if (f.month === 'all' && onlyMonth) return '이 책장에 ' + fmt(scopeLen) + '권';
    return '조건에 맞는 ' + fmt(matched) + '권 / 전체 ' + fmt(scopeLen) + '권';
  }

  function currentMonthCount() {
    var n = 0;
    state.books.forEach(function (b) { if (b.month === CURRENT_MONTH) n++; });
    return n;
  }

  function getStats() {
    if (!state.statsCache) state.statsCache = ST.compute(state.books, state.members, CURRENT_MONTH);
    return state.statsCache;
  }

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('show');
      el.hidden = true;
    }, 2800);
  }

  function isHttp(u) { return /^https?:\/\//i.test(String(u || '').trim()); }

  /* ────────────── 커버 ────────────── */
  function coverHtml(book, extraClass) {
    var m = memberOf(book);
    var has = !!(book.cover && String(book.cover).trim());
    var cls = 'cover-wrap' + (extraClass ? ' ' + extraClass : '') + (has ? '' : ' no-cover');
    var img = has
      ? '<img class="cover-img" src="' + esc(book.cover) + '" alt="" loading="lazy" decoding="async">'
      : '';
    var def = '<span class="cover-def" style="--dc:' + m.color + ';--dc-soft:' + m.soft + '" aria-hidden="true">' +
        '<span class="cd-top">밀린 독서 모임</span>' +
        '<span class="cd-title">' + esc(book.title || '제목 없음') + '</span>' +
        '<span class="cd-author">' + esc(book.author || '') + '</span>' +
      '</span>';
    var status = bookStatus(book);
    var badge = extraClass === 'big' ? '' :
      '<span class="status-badge ' + status + '">' + statusBadgeText(status) + '</span>';
    return '<span class="' + cls + '">' + img + def + badge + '</span>';
  }

  /* 이미지 로딩 실패 → 기본 표지로 자동 전환 */
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t.tagName === 'IMG') {
      var wrap = t.closest('.cover-wrap');
      if (wrap) { wrap.classList.add('img-fail'); return; }
      var ava = t.closest('.ava-wrap');
      if (ava) { ava.classList.add('img-fail'); }
    }
  }, true);

  /* ────────────── 책 카드 ────────────── */
  function bookCard(b) {
    var meta = (b.author || '지은이 미상') + (b.month ? ' · ' + ST.shortMonth(b.month) : '');
    return '<button class="book" type="button" data-book-id="' + esc(b.id) + '" aria-label="' + esc(b.title + ' · ' + (b.author || '') + ' 상세 보기') + '">' +
      coverHtml(b) +
      '<span class="book-info">' +
        '<span class="book-title">' + esc(b.title || '제목 없음') + '</span>' +
        '<span class="book-meta">' + esc(meta) + '</span>' +
      '</span>' +
    '</button>';
  }

  function emptyStateHtml(msg) {
    return '<div class="empty card">' +
      '<span class="empty-ico" aria-hidden="true">🫧</span>' +
      '<p>' + esc(msg) + '</p>' +
      '<button type="button" class="btn small" data-action="reset-filter">필터 초기화</button>' +
    '</div>';
  }

  /* ────────────── 상단 탭 ────────────── */
  function renderTabs() {
    var tabs = $('memberTabs');
    var activeSlug = state.view === 'member' ? state.memberSlug : '';
    var html = '<button type="button" class="mtab-m mtab-all' + (state.view === 'all' ? ' active' : '') + '" role="tab" aria-selected="' + (state.view === 'all' ? 'true' : 'false') + '" data-member="">' +
      '<span class="mtab-all-ico" aria-hidden="true">✨</span><span class="mtab-m-name">전체</span></button>';
    state.members.forEach(function (m) {
      var on = activeSlug === m.slug;
      html += '<button type="button" class="mtab-m' + (on ? ' active' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-member="' + m.slug + '" style="--mc:' + m.color + ';--mc-soft:' + m.soft + '">' +
        '<img class="mtab-ava" src="' + esc(m.avatar) + '" alt="" width="28" height="28" loading="lazy">' +
        '<span class="mtab-m-name">' + esc(m.name) + '</span></button>';
    });
    tabs.innerHTML = html;

    document.querySelectorAll('.main-tabs .mtab').forEach(function (btn) {
      var on = btn.getAttribute('data-nav') === state.view || (state.view === 'member' && btn.getAttribute('data-nav') === 'all');
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function renderAuthUi() {
    var a = state.auth;
    var btn = $('authBtn');
    var addBtn = $('addBtn');
    document.body.classList.toggle('is-admin', !!a.isAdmin);
    if (a.isAdmin) {
      btn.textContent = '🔓 로그아웃';
      btn.title = '관리자로 로그인됨 (' + ((a.user && a.user.email) || '') + ')';
      btn.classList.add('is-admin');
    } else {
      btn.textContent = a.busy ? '로그인 중…' : '🔑 관리자 로그인';
      btn.title = 'hi134340@gmail.com 구글 계정으로만 책을 추가·수정할 수 있어요';
      btn.classList.remove('is-admin');
    }
    btn.disabled = !!a.busy;
    addBtn.hidden = !a.isAdmin;
  }

  function renderSync() {
    var pill = $('syncPill');
    var txt = $('syncText');
    var map = {
      connecting: ['연결 중…', '실시간 책장에 연결하고 있어요'],
      synced: ['실시간 동기화 중', '책을 추가하거나 완독 체크하면 모두에게 바로 반영돼요'],
      snapshot: ['노션 스냅샷', '노션에서 옮긴 초기 책장이에요'],
      seeding: ['데이터 옮기는 중…', '노션 스냅샷을 실시간 책장으로 옮기고 있어요'],
      error: ['오프라인 · 스냅샷', '연결이 되지 않아 노션 스냅샷을 보여주고 있어요'],
      local: ['기기 저장 모드', 'Firebase 설정이 없어 기본 스냅샷만 보여요']
    };
    var v = map[state.status] || map.connecting;
    txt.textContent = v[0];
    pill.title = v[1];
    pill.className = 'sync-pill st-' + state.status;
  }

  /* ────────────── 전체 보기 ────────────── */
  function renderAllHero() {
    var st = getStats(), t = st.totals;
    var avatars = state.members.map(function (m) {
      return '<img class="stack-ava" src="' + esc(m.avatar) + '" alt="' + esc(m.name) + '" width="32" height="32" loading="lazy" style="--mc:' + m.color + '">';
    }).join('');
    var lm = st.insights.latestMonth;
    $('allHero').innerHTML =
      '<div class="hero card">' +
        '<div class="hero-main">' +
          '<p class="eyebrow">📚 10명의 밀린 책장 · 함께 읽는 책</p>' +
          '<h1>우리를 기다리는 책들<span class="ellipsis">…</span></h1>' +
          '<p class="hero-tagline">' + esc(state.club.tagline || '') + '</p>' +
          '<p class="hero-desc">책을 사두고 밀려도, 함께 읽으면 언젠가 다 읽어요.<br>멤버를 누르면 각자의 책장이 열려요.</p>' +
          '<div class="hero-meta">' +
            '<div class="hero-avatars">' + avatars + '</div>' +
            '<div class="hero-meta-txt"><b>' + fmt(t.members) + '명</b>이 함께 읽은 책 · ' +
              '<a href="' + esc(state.club.xUrl || 'https://x.com/imnotreadnow') + '" target="_blank" rel="noopener noreferrer">' + esc(state.club.xAccount || '@imnotreadnow') + ' ↗</a>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="hero-side">' +
          '<div class="mini-stats">' +
            '<button type="button" class="mini-stat" data-nav="stats" style="--tint:#A63D62;--tint-soft:#F7E4EB"><small>누적 권수</small><b>' + fmt(t.books) + '<em>권</em></b></button>' +
            '<button type="button" class="mini-stat" data-nav="stats" style="--tint:#3D8A72;--tint-soft:#E2F1EB"><small>완독</small><b>' + fmt(t.done) + '<em>권</em></b><span class="mini-pct">' + t.doneRate + '%</span></button>' +
            '<button type="button" class="mini-stat" data-nav="stats" style="--tint:#C7872D;--tint-soft:#F9EEDB"><small>완독 페이지</small><b>' + fmt(t.donePages) + '<em>p</em></b></button>' +
            '<button type="button" class="mini-stat" data-nav="stats" style="--tint:#6A5ACD;--tint-soft:#EBE7FA"><small>멤버</small><b>' + fmt(t.members) + '<em>명</em></b></button>' +
          '</div>' +
          '<button type="button" class="hero-stats-link" data-nav="stats">📊 통계 · 차트 자세히 보기 →</button>' +
          (lm ? '<p class="hero-latest">🗓 ' + esc(ST.monthLabel(lm.month)) + '에는 <b>' + fmt(lm.total) + '권</b>이 책장에 올라왔어요</p>' : '') +
        '</div>' +
      '</div>';
  }

  function monthOptionsHtml(scopeBooks, selected, includeCurrent) {
    var counts = {};
    scopeBooks.forEach(function (b) { if (b.month) counts[b.month] = (counts[b.month] || 0) + 1; });
    var months = Object.keys(counts);
    /* 전체 책장: 책이 아직 없는 새 달이어도 '이번 달' 필터를 유지할 수 있게 월 목록에 넣어 둡니다. */
    if (includeCurrent && months.indexOf(CURRENT_MONTH) < 0) months.push(CURRENT_MONTH);
    if (selected && selected !== 'all' && months.indexOf(selected) < 0) months.push(selected);
    months.sort().reverse();
    var html = '<option value="all">🗓 전체 기간 (' + scopeBooks.length + '권)</option>';
    months.forEach(function (mo) {
      html += '<option value="' + mo + '">' + esc(ST.monthLabel(mo)) + ' (' + (counts[mo] || 0) + '권)</option>';
    });
    return { html: html, months: months };
  }

  function shelfSectionHtml(m, list, ms) {
    var rankChip = '';
    if (!ms || ms.total === 0) return '';
    var rate = ms.rate;
    var html =
      '<section class="shelf card" style="--mc:' + m.color + ';--mc-mid:' + m.mid + ';--mc-soft:' + m.soft + ';--mc-soft2:' + m.soft2 + '">' +
        '<header class="shelf-head">' +
          '<button class="shelf-id" type="button" data-open-member="' + m.slug + '" aria-label="' + esc(m.name) + ' 책장만 보기">' +
            '<span class="ava-wrap shelf-ava-wrap"><img class="shelf-ava" src="' + esc(m.avatar) + '" width="48" height="48" alt="" loading="lazy"><span class="ava-fallback" aria-hidden="true">' + esc(m.name.charAt(0)) + '</span></span>' +
            '<span class="shelf-idtxt">' +
              '<span class="shelf-name">' + esc(m.name) + '</span>' +
              '<span class="shelf-meta">완독 <b>' + fmt(ms.done) + '</b>권 · <b>' + fmt(ms.donePages) + '</b>p · 읽는 중 ' + fmt(ms.reading) + '권' + (ms.paused ? ' · ⏸️ 읽기 중단 ' + fmt(ms.paused) + '권' : '') + '</span>' +
            '</span>' +
          '</button>' +
          '<div class="shelf-progress" title="완독률 ' + rate + '%">' +
            '<div class="shelf-progress-track"><i style="width:' + Math.min(100, rate) + '%"></i></div>' +
            '<span>' + rate + '%</span>' +
          '</div>' +
          '<button class="shelf-link" type="button" data-open-member="' + m.slug + '">이 책장만 보기 →</button>' +
        '</header>' +
        '<div class="book-grid">' + list.map(bookCard).join('') + '</div>' +
      '</section>';
    return html;
  }

  function renderAllSections() {
    var f = state.filters.all;
    var st = getStats();
    var msByName = {};
    st.members.forEach(function (m) { msByName[m.name] = m; });

    var totalMatched = 0;
    var html = '';
    state.members.forEach(function (m) {
      var mine = sortBooks(state.books.filter(function (b) { return b.member === m.name; }));
      var list = filterBooks(mine, f);
      if (!list.length) return;
      totalMatched += list.length;
      html += shelfSectionHtml(m, list, msByName[m.name]);
    });

    /* 새 달처럼 이번 달에 등록된 책이 아직 없을 때: 이번 달 필터는 유지하고 전체 보기로 바로 갈 수 있는 안내 */
    var notice = '';
    if (f.month === CURRENT_MONTH && currentMonthCount() === 0) {
      notice =
        '<div class="month-notice card" role="status">' +
          '<span class="month-notice-ico" aria-hidden="true">🌱</span>' +
          '<p><b>' + esc(ST.monthLabel(CURRENT_MONTH)) + '</b>에 등록된 책이 아직 없어요.<br><span>이번 달 첫 책이 올라오면 여기에 바로 꽂혀요.</span></p>' +
          '<button type="button" class="btn small primary" data-action="show-all-months">🗓 전체 보기 →</button>' +
        '</div>';
      if (!html) html = '';
    } else if (!html) {
      html = emptyStateHtml('조건에 맞는 책이 없어요. 필터를 바꿔 보세요.');
    }
    $('allSections').innerHTML = notice + html;

    $('fCount').textContent = countText('all', totalMatched, state.books.length, f);
    $('fReset').hidden = !isFilterActive('all', f);
  }

  function syncFilterUi(which) {
    var f = state.filters[which];
    var toolbar = $(which === 'all' ? 'allToolbar' : 'memberToolbar');
    var scope;
    if (which === 'all') scope = state.books;
    else {
      var m = memberBySlug[state.memberSlug];
      scope = state.books.filter(function (b) { return m && b.member === m.name; });
    }
    var mo = monthOptionsHtml(scope, f.month, which === 'all');
    if (which === 'member' && f.month !== 'all' && mo.months.indexOf(f.month) < 0) f.month = 'all';
    toolbar.querySelectorAll('[data-fstatus]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-fstatus') === f.status);
    });
    var sel = $(which === 'all' ? 'fMonth' : 'mMonth');
    sel.innerHTML = mo.html;
    sel.value = f.month;
    if (which === 'all') {
      toolbar.querySelectorAll('[data-fmonth]').forEach(function (btn) {
        var mode = btn.getAttribute('data-fmonth');
        var on = (mode === 'current' && f.month === CURRENT_MONTH) || (mode === 'all' && f.month === 'all');
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (mode === 'current') btn.textContent = '📅 이번 달 (' + ST.monthLabel(CURRENT_MONTH) + ')';
      });
    }
    var input = $(which === 'all' ? 'fSearch' : 'mSearch');
    if (document.activeElement !== input) input.value = f.q;
    $('fReset').hidden = !isFilterActive('all', state.filters.all);
    $('mReset').hidden = !isFilterActive('member', state.filters.member);
  }

  function updateListCount(which) {
    var f = state.filters[which];
    var scope;
    if (which === 'all') scope = state.books;
    else {
      var m = memberBySlug[state.memberSlug];
      scope = state.books.filter(function (b) { return m && b.member === m.name; });
    }
    var matched = filterBooks(scope, f).length;
    var countEl = $(which === 'all' ? 'fCount' : 'mCount');
    countEl.textContent = countText(which, matched, scope.length, f);
    $(which === 'all' ? 'fReset' : 'mReset').hidden = !isFilterActive(which, f);
    return matched;
  }

  function setAllMonth(month) {
    state.filters.all.month = month;
    syncFilterUi('all');
    renderAllSections();
  }

  function renderAllView() {
    renderAllHero();
    syncFilterUi('all');
    renderAllSections();
  }

  /* ────────────── 멤버별 책장 ────────────── */
  function renderMemberHero() {
    var m = memberBySlug[state.memberSlug];
    var box = $('memberHero');
    if (!m) { box.innerHTML = ''; return; }
    var st = getStats();
    var ms = null;
    st.members.forEach(function (x) { if (x.name === m.name) ms = x; });
    if (!ms) return;
    var ringR = 40, ringC = 2 * Math.PI * ringR;
    var ringLen = ringC * (Math.min(100, ms.rate) / 100);

    var rankChip = '';
    if (ms.donePages > 0) {
      rankChip = '<span class="badge-pill rank">🏆 완독 페이지 <b>' + ms.pageRank + '</b>위 · 완독 권수 <b>' + ms.doneRank + '</b>위</span>';
    }
    var sub;
    if (ms.total === 0) sub = '아직 책장이 비어 있어요. 첫 책을 기다리는 중 🌱';
    else if (ms.done === 0) {
      if (ms.reading > 0) sub = '아직 완독한 책은 없지만 <b>' + fmt(ms.reading) + '권</b>을 읽고 있어요. 이번 달 화이팅! 🌱' + (ms.paused ? ' (읽기 중단 <b>' + fmt(ms.paused) + '권</b>)' : '');
      else sub = '아직 완독한 책은 없어요. 읽기 중단한 책 <b>' + fmt(ms.paused) + '권</b>이 기다리는 중 🌱';
    }
    else if (ms.topCategory) sub = '가장 많이 읽은 장르는 <b>' + esc(ms.topCategory.name) + '</b> (' + fmt(ms.topCategory.count) + '권)';
    else sub = '';

    box.innerHTML =
      '<div class="mhero card" style="--mc:' + m.color + ';--mc-mid:' + m.mid + ';--mc-soft:' + m.soft + ';--mc-soft2:' + m.soft2 + '">' +
        '<div class="mhero-left">' +
          '<span class="ava-wrap mhero-ava-wrap"><img class="mhero-ava" src="' + esc(m.avatar) + '" alt="' + esc(m.name) + ' 프로필 사진" width="112" height="112"><span class="ava-fallback" aria-hidden="true">' + esc(m.name.charAt(0)) + '</span></span>' +
          '<div class="mhero-txt">' +
            '<p class="eyebrow">MEMBER\'S BOOKSHELF</p>' +
            '<h1>' + esc(m.name) + '의 책장</h1>' +
            '<p class="mhero-sub">' + sub + '</p>' +
            '<div class="mhero-badges">' +
              '<span class="badge-pill primary">✅ 완독 <b>' + fmt(ms.done) + '</b>권</span>' +
              '<span class="badge-pill page">📄 총 완독 페이지 <b>' + fmt(ms.donePages) + '</b>p</span>' +
              '<span class="badge-pill">📖 읽는 중 <b>' + fmt(ms.reading) + '</b>권</span>' +
              '<span class="badge-pill paused">⏸️ 읽기 중단 <b>' + fmt(ms.paused) + '</b>권</span>' +
              '<span class="badge-pill">📚 등록 <b>' + fmt(ms.total) + '</b>권</span>' +
              rankChip +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="mhero-right">' +
          '<div class="ring-wrap" role="img" aria-label="완독률 ' + ms.rate + '%">' +
            '<svg class="rate-ring" viewBox="0 0 96 96" aria-hidden="true">' +
              '<circle cx="48" cy="48" r="' + ringR + '" fill="none" stroke="rgba(43,34,51,.08)" stroke-width="8"/>' +
              '<circle cx="48" cy="48" r="' + ringR + '" fill="none" stroke="' + m.color + '" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + ringLen.toFixed(2) + ' ' + ringC.toFixed(2) + '" transform="rotate(-90 48 48)"/>' +
            '</svg>' +
            '<div class="ring-center"><b>' + ms.rate + '%</b><small>완독률</small></div>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderMemberShelf() {
    var m = memberBySlug[state.memberSlug];
    var box = $('memberShelf');
    if (!m) { box.innerHTML = ''; return; }
    var f = state.filters.member;
    var mine = sortBooks(state.books.filter(function (b) { return b.member === m.name; }));
    var list = filterBooks(mine, f);
    if (!list.length) {
      box.innerHTML = emptyStateHtml(mine.length ? '조건에 맞는 책이 없어요. 필터를 바꿔 보세요.' : '아직 이 책장에 꽂힌 책이 없어요.');
      return;
    }
    box.innerHTML =
      '<section class="shelf card member-shelf" style="--mc:' + m.color + ';--mc-mid:' + m.mid + ';--mc-soft:' + m.soft + ';--mc-soft2:' + m.soft2 + '">' +
        '<header class="shelf-simple-head">' +
          '<span class="shelf-mini-title">📚 ' + esc(m.name) + '의 책 <b>' + fmt(list.length) + '권</b></span>' +
          '<span class="shelf-mini-note">최근 읽은 달부터 · 책을 누르면 자세히 볼 수 있어요</span>' +
        '</header>' +
        '<div class="book-grid">' + list.map(bookCard).join('') + '</div>' +
      '</section>';
    updateListCount('member');
  }

  function renderMemberView() {
    renderMemberHero();
    syncFilterUi('member');
    renderMemberShelf();
  }

  /* ────────────── 통계 · 차트 ────────────── */
  function rawCategoryCounts(books) {
    var map = {};
    books.forEach(function (b) {
      var c = String(b.category || '').trim() || '미분류';
      map[c] = (map[c] || 0) + 1;
    });
    return Object.keys(map).map(function (k) { return { name: k, count: map[k] }; })
      .sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name, 'ko'); });
  }

  function statCardHtml(icon, tint, label, numberHtml, sub, extraClass) {
    return '<div class="stat-card' + (extraClass ? ' ' + extraClass : '') + '" style="--tint:' + tint.color + ';--tint-soft:' + tint.soft + '">' +
      '<span class="stat-ico" aria-hidden="true">' + icon + '</span>' +
      '<div class="stat-body">' +
        '<small class="stat-label">' + esc(label) + '</small>' +
        '<div class="stat-num">' + numberHtml + '</div>' +
        '<p class="stat-sub">' + sub + '</p>' +
      '</div>' +
    '</div>';
  }

  function renderStats() {
    var st = getStats();
    var t = st.totals;
    var box = $('statsContent');
    var selMonth = state.statsOpts.selectedMonth;
    var hasSel = st.months.some(function (m) { return m.month === selMonth; });
    if (!hasSel) {
      selMonth = st.months.length ? st.months[st.months.length - 1].month : '';
      state.statsOpts.selectedMonth = selMonth;
    }

    var excludedBooks = state.books.filter(function (b) { return b.excluded; });
    var excludedTitles = excludedBooks.map(function (b) { return '「' + b.title + '」'; }).join(', ');
    var pageNote = '노션 <b>「페이지 합계」</b> DB와 같은 방식(관계 연결 기준)으로 집계했어요.';
    if (t.excludedCount > 0) {
      pageNote += ' 관계가 비어 있는 ' + t.excludedCount + '권 ' + esc(excludedTitles) + ' (' + fmt(t.excludedPages) + 'p)은 페이지 합계에서 제외돼요.';
    }

    var lm = st.insights.latestMonth;
    var topAuthor = st.authors && st.authors[0] ? st.authors[0] : null;
    var thickest = st.insights.thickest;
    var topMember = st.insights.topMember;

    /* 1. 요약 카드 */
    var cards =
      statCardHtml('📚', { color: '#A63D62', soft: '#F7E4EB' }, '모임 누적 권수',
        fmt(t.books) + '<em>권</em>',
        (lm ? esc(ST.monthLabel(lm.month)) + '에 <b>' + fmt(lm.total) + '권</b> 등록' : '10명의 책장에 쌓인 책')) +
      statCardHtml('✅', { color: '#3D8A72', soft: '#E2F1EB' }, '완독 권수 · 완독률',
        fmt(t.done) + '<em>권</em><span class="stat-pct">' + t.doneRate + '%</span>',
        '읽는 중 <b>' + fmt(t.reading) + '권</b> · 읽기 중단 <b>' + fmt(t.paused) + '권</b> · 완독률 ' + t.doneRate + '%') +
      statCardHtml('📄', { color: '#C7872D', soft: '#F9EEDB' }, '누적 완독 페이지',
        fmt(t.donePages) + '<em>p</em>',
        '노션 「페이지 합계」 기준' + (t.excludedCount ? ' · 미연결 ' + t.excludedCount + '권 제외' : '')) +
      statCardHtml('👥', { color: '#6A5ACD', soft: '#EBE7FA' }, '참여 멤버',
        fmt(t.members) + '<em>명</em>',
        '완독 경험 <b>' + fmt(st.members.filter(function (m) { return m.done > 0; }).length) + '명</b> · 책 등록 <b>' + fmt(t.activeMembers) + '명</b>');

    /* 2. 멤버별 가로 막대 */
    var memberMetric = state.statsOpts.memberMetric;
    var memberSeg =
      '<div class="seg small" role="group" aria-label="멤버별 차트 기준">' +
        '<button type="button" class="seg-btn' + (memberMetric === 'pages' ? ' active' : '') + '" data-metric="member" data-value="pages">📄 완독 페이지</button>' +
        '<button type="button" class="seg-btn' + (memberMetric === 'count' ? ' active' : '') + '" data-metric="member" data-value="count">📚 권수</button>' +
      '</div>';

    var memberPanel =
      '<section class="panel card" aria-label="멤버별 독서량 비교">' +
        '<header class="panel-head">' +
          '<div class="panel-title">' +
            '<h2>👥 멤버별 독서량 비교</h2>' +
            '<p class="panel-sub">' + (memberMetric === 'pages' ? pageNote : '완독 체크된 책 수 기준 · 노란 빗금은 읽는 중, 회색 빗금은 읽기 중단인 책이에요.') + '</p>' +
          '</div>' +
          memberSeg +
        '</header>' +
        '<div class="chart-legend">' +
          '<span class="lg"><i class="lg-sq solid"></i>완독</span>' +
          '<span class="lg"><i class="lg-sq light"></i>읽는 중</span>' +
          '<span class="lg"><i class="lg-sq paused"></i>읽기 중단</span>' +
        '</div>' +
        ST.renderMemberBars(st, memberMetric) +
      '</section>';

    /* 3. 월별 추이 */
    var monthMetric = state.statsOpts.monthMetric;
    var monthSeg =
      '<div class="seg small" role="group" aria-label="월별 차트 기준">' +
        '<button type="button" class="seg-btn' + (monthMetric === 'books' ? ' active' : '') + '" data-metric="month" data-value="books">📚 권수</button>' +
        '<button type="button" class="seg-btn' + (monthMetric === 'pages' ? ' active' : '') + '" data-metric="month" data-value="pages">📄 페이지</button>' +
      '</div>';

    var monthPanel =
      '<section class="panel card" aria-label="월별 독서 추이">' +
        '<header class="panel-head">' +
          '<div class="panel-title">' +
            '<h2>🗓 월별 독서 추이</h2>' +
            '<p class="panel-sub">노션 <b>「이달의」</b> 기준 · 막대를 누르면 그 달의 자세한 숫자가 보여요 · 지난 달은 완독하지 않은 책이 ‘읽기 중단’으로 들어가요</p>' +
          '</div>' +
          monthSeg +
        '</header>' +
        '<div class="chart-legend">' +
          '<span class="lg"><i class="lg-sq solid"></i>완독</span>' +
          '<span class="lg"><i class="lg-sq light"></i>읽는 중</span>' +
          '<span class="lg"><i class="lg-sq paused"></i>읽기 중단</span>' +
        '</div>' +
        ST.renderMonthChart(st.months, { metric: monthMetric, selected: selMonth }) +
      '</section>';

    /* 4. 장르 도넛 + 인사이트 */
    var rawCats = rawCategoryCounts(state.books);
    var catDetail = '<details class="cat-detail"><summary>세부 카테고리 보기 (' + rawCats.length + '개)</summary>' +
      '<ul class="cat-raw">' + rawCats.map(function (c) {
        return '<li><span>' + esc(c.name) + '</span><b>' + fmt(c.count) + '권</b></li>';
      }).join('') + '</ul></details>';

    var catPanel =
      '<section class="panel card cat-panel" aria-label="장르별 분포">' +
        '<header class="panel-head">' +
          '<div class="panel-title">' +
            '<h2>🏷 장르별 분포</h2>' +
            '<p class="panel-sub">노션 카테고리를 ' + st.categories.length + '개 장르로 묶었어요 · 전체 <b>' + fmt(t.books) + '권</b></p>' +
          '</div>' +
        '</header>' +
        ST.renderDonut(st.categories, t.books) +
        (rawCats.length ? catDetail : '') +
      '</section>';

    var authorRows = (st.authors || []).slice(0, 5).map(function (a, i) {
      return '<li><span class="au-rank">' + (i + 1) + '</span><b class="au-name">' + esc(a.name) + '</b>' +
        '<span class="au-bar"><i style="width:' + Math.round(a.count / st.authors[0].count * 100) + '%"></i></span>' +
        '<span class="au-count">' + fmt(a.count) + '권</span></li>';
    }).join('');

    var insightPanel =
      '<section class="panel card insight-panel" aria-label="독서 인사이트">' +
        '<header class="panel-head">' +
          '<div class="panel-title"><h2>✨ 이런 것도 알려드려요</h2><p class="panel-sub">지금 책장 기준 재미있는 사실들</p></div>' +
        '</header>' +
        '<ul class="insight-list">' +
          (topMember && topMember.done > 0 ? '<li><span class="in-ico">🏆</span><div><small>가장 많이 완독한 멤버</small><b>' + esc(topMember.name) + '</b> · 완독 ' + fmt(topMember.done) + '권 (' + fmt(topMember.donePages) + 'p)</div></li>' : '') +
          (st.insights.topByPages && st.insights.topByPages.donePages > 0 ? '<li><span class="in-ico">📄</span><div><small>완독 페이지 1위</small><b>' + esc(st.insights.topByPages.name) + '</b> · ' + fmt(st.insights.topByPages.donePages) + 'p</div></li>' : '') +
          (thickest ? '<li><span class="in-ico">📖</span><div><small>가장 두툼한 책</small><b>「' + esc(thickest.title) + '」</b> · ' + fmt(thickest.pages) + 'p</div></li>' : '') +
          (st.insights.topCategory ? '<li><span class="in-ico">🏷</span><div><small>가장 많이 읽은 장르</small><b>' + esc(st.insights.topCategory.name) + '</b> · ' + fmt(st.insights.topCategory.count) + '권 (' + st.insights.topCategory.pct + '%)</div></li>' : '') +
          '<li><span class="in-ico">🌙</span><div><small>지금 읽고 있는 책 (이번 달 · 앞으로)</small><b>' + fmt(t.reading) + '권</b> · ' + fmt(t.inProgressPages) + 'p 남음</div></li>' +
          (t.paused > 0 ? '<li><span class="in-ico">⏸️</span><div><small>지난 달까지 읽기 중단한 책</small><b>' + fmt(t.paused) + '권</b> · ' + fmt(t.pausedPages) + 'p</div></li>' : '') +
        '</ul>' +
        (authorRows ? '<div class="authors-box"><h3>✍️ 많이 읽은 작가 TOP 5</h3><ul class="author-list">' + authorRows + '</ul></div>' : '') +
      '</section>';

    box.innerHTML =
      '<div class="stats-head">' +
        '<p class="eyebrow">📊 READING STATS</p>' +
        '<h1>우리들의 독서 통계</h1>' +
        '<p class="stats-sub">책을 추가하거나 완독 체크를 하면 차트와 숫자도 바로바로 바뀌어요.</p>' +
      '</div>' +
      '<div class="stat-cards">' + cards + '</div>' +
      memberPanel +
      monthPanel +
      '<div class="stats-2col">' + catPanel + insightPanel + '</div>';
  }

  /* ────────────── 라우팅 ────────────── */
  function parseHash() {
    var h = location.hash || '';
    if (h.indexOf('#/stats') === 0) return { view: 'stats' };
    var m = h.match(/^#\/m\/([a-zA-Z0-9_-]+)/);
    if (m && memberBySlug[m[1]]) return { view: 'member', slug: m[1] };
    return { view: 'all' };
  }

  function applyRoute(scrollTop) {
    var r = parseHash();
    var prevView = state.view, prevSlug = state.memberSlug;
    if (r.view === 'member' && prevSlug !== r.slug) {
      state.filters.member = { status: 'all', month: 'all', q: '' };
    }
    state.view = r.view;
    state.memberSlug = r.view === 'member' ? r.slug : null;

    $('viewAll').hidden = r.view !== 'all';
    $('viewMember').hidden = r.view !== 'member';
    $('viewStats').hidden = r.view !== 'stats';

    renderTabs();
    if (r.view === 'all') {
      renderAllView();
      document.title = '밀린 독서 모임 · 우리들의 책장';
    } else if (r.view === 'member') {
      renderMemberView();
      var mm = memberBySlug[r.slug];
      document.title = (mm ? mm.name : '멤버') + '의 책장 · 밀린 독서 모임';
    } else {
      renderStats();
      document.title = '통계 · 밀린 독서 모임';
    }
    if (scrollTop && (prevView !== state.view || prevSlug !== state.memberSlug)) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  function go(target) {
    var h;
    if (target.view === 'stats') h = '#/stats';
    else if (target.view === 'member' && target.slug) h = '#/m/' + target.slug;
    else h = '#/';
    if (location.hash === h) applyRoute(false);
    else location.hash = h;
  }

  /* ────────────── 모달 ────────────── */
  function openModal(kind) {
    if (!state.modal) lastFocused = document.activeElement;
    state.modal = kind;
    $('modalLayer').hidden = false;
    $('bookModal').hidden = kind !== 'book';
    $('formModal').hidden = kind !== 'form';
    $('rulesModal').hidden = kind !== 'rules';
    document.body.classList.add('modal-open');
    var sheet = $(kind + 'Modal');
    if (sheet) {
      sheet.scrollTop = 0;
      var x = sheet.querySelector('.modal-x');
      if (x) { try { x.focus({ preventScroll: true }); } catch (e) {} }
    }
  }

  function closeModal() {
    state.modal = null;
    state.openBookId = null;
    state.editingId = null;
    state.confirmDelete = false;
    state.saving = false;
    state.formCover = '';
    $('modalLayer').hidden = true;
    $('bookModal').hidden = true;
    $('formModal').hidden = true;
    $('rulesModal').hidden = true;
    document.body.classList.remove('modal-open');
    if (lastFocused && lastFocused.focus) { try { lastFocused.focus({ preventScroll: true }); } catch (e) {} }
    lastFocused = null;
  }

  function openBook(id) {
    var b = getBook(id);
    if (!b) return;
    state.openBookId = id;
    state.confirmDelete = false;
    openModal('book');
    renderBookModal();
  }

  function renderBookModal() {
    if (state.modal !== 'book') return;
    var b = getBook(state.openBookId);
    if (!b) { closeModal(); return; }
    var m = memberOf(b);
    var isAdmin = state.auth.isAdmin;

    var adminHtml = '';
    if (isAdmin) {
      if (state.confirmDelete) {
        adminHtml =
          '<div class="detail-admin confirm">' +
            '<p class="confirm-msg">정말 「' + esc(b.title) + '」을(를) 책장에서 삭제할까요? 되돌릴 수 없어요.</p>' +
            '<button class="btn danger" type="button" data-action="delete-book-confirm">🗑 정말 삭제</button>' +
            '<button class="btn" type="button" data-action="cancel-delete">취소</button>' +
          '</div>';
      } else {
        adminHtml =
          '<div class="detail-admin">' +
            '<button class="btn primary" type="button" data-action="toggle-done">' + (b.done ? (statusFrom(false, b.month) === 'paused' ? '↩ 읽기 중단으로 되돌리기' : '↩ 읽는 중으로 되돌리기') : '✅ 완독으로 체크') + '</button>' +
            '<button class="btn" type="button" data-action="edit-book">✏️ 수정</button>' +
            '<button class="btn danger-ghost" type="button" data-action="delete-book">🗑 삭제</button>' +
            (b.notionUrl ? '<a class="btn link-btn" href="' + esc(b.notionUrl) + '" target="_blank" rel="noopener noreferrer">노션 원본 ↗</a>' : '') +
          '</div>';
      }
    }

    $('bookModalBody').innerHTML =
      '<div class="detail">' +
        '<div class="detail-cover">' + coverHtml(b, 'big') + '</div>' +
        '<div class="detail-info">' +
          '<button class="member-chip" type="button" ' + (m.slug ? 'data-open-member="' + m.slug + '"' : 'disabled') + ' style="--mc:' + m.color + ';--mc-soft:' + m.soft + '">' +
            (m.avatar ? '<img src="' + esc(m.avatar) + '" alt="" width="24" height="24">' : '') + '<span>' + esc(b.member || '멤버 미지정') + '</span>' +
          '</button>' +
          '<h2 id="bookModalTitle" class="detail-title">' + esc(b.title || '제목 없음') + '</h2>' +
          '<p class="detail-author">' + esc(b.author || '지은이 미상') + '</p>' +
          '<div class="detail-chips">' +
            statusChipHtml(bookStatus(b)) +
            '<span class="dchip">🗓 ' + esc(ST.monthLabel(b.month)) + '</span>' +
            '<span class="dchip">📄 ' + fmt(b.pages) + 'p</span>' +
            (b.category ? '<span class="dchip">🏷 ' + esc(b.category) + '</span>' : '') +
            (b.publisher ? '<span class="dchip">🏢 ' + esc(b.publisher) + '</span>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<dl class="detail-rows">' +
        '<div><dt>이달의</dt><dd>' + esc(ST.monthLabel(b.month)) + '</dd></div>' +
        '<div><dt>읽을 사람</dt><dd>' + esc(b.member || '-') + '</dd></div>' +
        '<div><dt>페이지 수</dt><dd>' + fmt(b.pages) + '쪽</dd></div>' +
        '<div><dt>분야</dt><dd>' + esc(b.category || '-') + '</dd></div>' +
        '<div><dt>출판사</dt><dd>' + esc(b.publisher || '-') + '</dd></div>' +
        '<div><dt>완독 여부</dt><dd>' + statusLabel(bookStatus(b)) + ' ' + statusIcon(bookStatus(b)) + '</dd></div>' +
      '</dl>' +
      (bookStatus(b) === 'paused' ? '<p class="detail-note">⏸️ 「이달의」 달이 지나도록 완독하지 못한 책이라 ‘읽기 중단’으로 보여요.</p>' : '') +
      (b.excluded ? '<p class="detail-note">📌 노션 ‘페이지 합계’ 관계가 비어 있어 완독 페이지 합계에서는 빠진 책이에요.</p>' : '') +
      adminHtml;
  }

  /* ── 모임 규칙 ── */
  function renderRules() {
    var r = state.rules || {};
    var html = '<h2 id="rulesModalTitle" class="modal-title">📜 ' + esc(r.title || '모임 규칙') + '</h2>' +
      '<p class="modal-sub">' + esc(state.club.tagline || '') + '</p>';
    (r.sections || []).forEach(function (sec) {
      html += '<section class="rule-sec"><h3>' + esc(sec.heading) + '</h3><ol class="rule-list">';
      (sec.items || []).forEach(function (it) {
        html += '<li>' + esc(it.text);
        if (it.link) {
          html += '<div class="rule-link"><a href="' + esc(it.link.url) + '" target="_blank" rel="noopener noreferrer">' + esc(it.link.label) + ' ↗</a></div>';
        }
        if (it.sub && it.sub.length) {
          html += '<ol class="rule-sub">' + it.sub.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
        }
        html += '</li>';
      });
      html += '</ol></section>';
    });
    html += '<div class="rule-foot">' +
      '<span class="rule-tag">' + esc(r.hashtag || '#밀린독서모임') + '</span>' +
      '<a class="rule-x" href="' + esc(r.xUrl || 'https://x.com/imnotreadnow') + '" target="_blank" rel="noopener noreferrer">🐦 ' + esc(r.xAccount || '@imnotreadnow') + ' ↗</a>' +
    '</div>';
    $('rulesModalBody').innerHTML = html;
  }

  /* ── 책 추가/수정 폼 ── */
  function formValues() {
    var form = $('bookForm');
    var vals = {
      title: '', author: '', publisher: '', category: '', pages: '', month: '', member: '', done: false
    };
    if (!form) return vals;
    ['title', 'author', 'publisher', 'category', 'pages', 'month', 'member'].forEach(function (k) {
      var el = form.querySelector('[name="' + k + '"]');
      vals[k] = el ? el.value : '';
    });
    var chk = form.querySelector('[name="done"]');
    vals.done = !!(chk && chk.checked);
    return vals;
  }

  function renderCoverPreview() {
    var box = $('coverPreview');
    if (!box) return;
    var v = formValues();
    var member = memberByName[v.member] || memberOf({ member: v.member });
    var fake = {
      title: v.title.trim() || '새 책 제목',
      author: v.author.trim(),
      cover: state.formCover || '',
      done: v.done,
      month: v.month,
      member: v.member
    };
    box.innerHTML = coverHtml(fake, 'preview-cover');
    var wrap = box.querySelector('.cover-wrap');
    if (wrap) wrap.classList.add('no-badge');
  }

  function renderForm() {
    var b = state.editingId ? getBook(state.editingId) : null;
    if (state.editingId && !b) { closeModal(); return; }
    var isEdit = !!b;
    var f = {
      title: b ? b.title : '',
      author: b ? b.author : '',
      publisher: b ? b.publisher : '',
      category: b ? b.category : '',
      pages: b ? (b.pages || '') : '',
      month: b ? (b.month || currentMonth()) : currentMonth(),
      member: b ? b.member : ((state.members[0] && state.members[0].name) || ''),
      done: b ? !!b.done : false
    };
    var cats = [];
    var seen = {};
    state.books.forEach(function (x) {
      var c = String(x.category || '').trim();
      if (c && !seen[c]) { seen[c] = 1; cats.push(c); }
    });
    cats.sort();

    var memberOpts = state.members.map(function (m) {
      return '<option value="' + esc(m.name) + '"' + (m.name === f.member ? ' selected' : '') + '>' + esc(m.name) + '</option>';
    }).join('');

    var datalist = cats.map(function (c) { return '<option value="' + esc(c) + '"></option>'; }).join('');

    $('formModalBody').innerHTML =
      '<h2 id="formModalTitle" class="modal-title">' + (isEdit ? '✏️ 책 수정' : '＋ 책 추가') + '</h2>' +
      '<p class="modal-sub">' + (isEdit ? '고친 내용은 모든 멤버의 책장과 통계에 바로 반영돼요.' : '새 책을 책장에 꽂아 보세요. 저장하면 모두에게 실시간으로 보여요.') + '</p>' +
      '<form id="bookForm" class="book-form" novalidate>' +
        '<div class="form-grid">' +
          '<label class="field span-2"><span>제목 <em>*</em></span><input name="title" type="text" maxlength="200" required autocomplete="off" value="' + esc(f.title) + '" placeholder="책 제목"></label>' +
          '<label class="field"><span>지은이</span><input name="author" type="text" maxlength="120" autocomplete="off" value="' + esc(f.author) + '" placeholder="저자"></label>' +
          '<label class="field"><span>출판사</span><input name="publisher" type="text" maxlength="120" autocomplete="off" value="' + esc(f.publisher) + '" placeholder="출판사"></label>' +
          '<label class="field"><span>분야 (카테고리)</span><input name="category" type="text" list="catList" maxlength="60" autocomplete="off" value="' + esc(f.category) + '" placeholder="예: 한국소설"><datalist id="catList">' + datalist + '</datalist></label>' +
          '<label class="field"><span>페이지 수 <em>*</em></span><input name="pages" type="number" min="1" max="99999" inputmode="numeric" required value="' + esc(f.pages) + '" placeholder="예: 320"></label>' +
          '<label class="field"><span>이달의 (읽은 달) <em>*</em></span><input name="month" type="month" required value="' + esc(f.month) + '"></label>' +
          '<label class="field"><span>읽을 사람</span><select name="member" class="f-select">' + memberOpts + '</select></label>' +
        '</div>' +
        '<div class="cover-edit">' +
          '<div class="cover-preview" id="coverPreview"></div>' +
          '<div class="cover-controls">' +
            '<span class="cover-label">표지</span>' +
            '<input id="coverUrlInput" class="cover-url" type="url" inputmode="url" autocomplete="off" placeholder="이미지 주소(URL) 붙여넣기" value="' + esc(isHttp(state.formCover) ? state.formCover : '') + '">' +
            '<div class="cover-btns">' +
              '<label class="btn file-btn">📁 이미지 올리기<input id="coverFile" type="file" accept="image/*" hidden></label>' +
              '<button type="button" class="btn" data-action="cover-clear">기본 표지로</button>' +
            '</div>' +
            '<p class="hint">이미지를 올리면 360px 이하로 줄여 저장해요. 비워 두면 제목이 들어간 기본 표지를 만들어 드려요.</p>' +
          '</div>' +
        '</div>' +
        '<label class="check-row"><input type="checkbox" name="done"' + (f.done ? ' checked' : '') + '><span class="check-box" aria-hidden="true">✓</span><span>이미 완독한 책이에요</span></label>' +
        '<p class="hint">완독 체크하지 않은 책은 「이달의」가 지난 달이 되면 자동으로 ‘읽기 중단’으로 분류돼요.</p>' +
        '<p class="form-error" id="formError" role="alert" hidden></p>' +
        '<div class="form-actions">' +
          '<button type="button" class="btn" data-action="close">취소</button>' +
          '<button type="submit" class="btn primary" id="formSubmitBtn"' + (state.saving ? ' disabled' : '') + '>' + (state.saving ? '저장 중…' : (isEdit ? '저장' : '책장에 추가')) + '</button>' +
        '</div>' +
      '</form>';

    renderCoverPreview();
  }

  function openForm(bookId) {
    if (!state.auth.isAdmin) { toast('관리자만 편집할 수 있어요'); return; }
    state.editingId = bookId || null;
    state.saving = false;
    state.confirmDelete = false;
    var b = bookId ? getBook(bookId) : null;
    if (bookId && !b) return;
    state.formCover = b ? (b.cover || '') : '';
    renderForm();
    openModal('form');
    var t = $('bookForm') && $('bookForm').querySelector('[name="title"]');
    if (t) { try { t.focus({ preventScroll: true }); } catch (e) {} }
  }

  function formError(msg) {
    var el = $('formError');
    if (!el) { toast(msg); return; }
    el.textContent = msg;
    el.hidden = !msg;
  }

  function resizedDataUrl(file, cb) {
    var reader = new FileReader();
    reader.onerror = function () { cb(null); };
    reader.onload = function () {
      var img = new Image();
      img.onerror = function () { cb(null); };
      img.onload = function () {
        var maxW = 360;
        var w = img.width, h = img.height;
        if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        var out = '';
        try { out = c.toDataURL('image/webp', 0.82); } catch (e) { out = ''; }
        if (!out || out.indexOf('data:image/webp') !== 0) out = c.toDataURL('image/jpeg', 0.82);
        cb(out);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function submitBookForm(e) {
    e.preventDefault();
    if (state.saving) return;
    var v = formValues();
    var title = v.title.trim();
    var pages = Number(v.pages);
    var month = v.month.trim();
    if (!title) { formError('제목을 입력해 주세요.'); return; }
    if (!isFinite(pages) || pages < 1) { formError('페이지 수를 1 이상으로 입력해 주세요.'); return; }
    if (!/^\d{4}-\d{2}$/.test(month)) { formError('이달의(읽은 달)를 골라 주세요.'); return; }
    if (!v.member) { formError('읽을 사람을 골라 주세요.'); return; }
    formError('');

    var data = {
      title: title,
      author: v.author.trim(),
      publisher: v.publisher.trim(),
      category: v.category.trim(),
      pages: Math.round(pages),
      month: month,
      done: !!v.done,
      member: v.member,
      cover: state.formCover || ''
    };
    state.saving = true;
    var submitBtn = $('formSubmitBtn');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '저장 중…'; }
    var wasEdit = !!state.editingId;
    var editingId = state.editingId;

    var p;
    try {
      p = editingId ? store.updateBook(editingId, data) : store.addBook(data);
    } catch (err) {
      p = Promise.reject(err);
    }
    p.then(function () {
      state.saving = false;
      state.editingId = null;
      closeModal();
      toast(wasEdit ? '책 정보를 저장했어요 ✨' : '책장에 새 책을 꽂았어요 📚');
    }).catch(function (err) {
      state.saving = false;
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = wasEdit ? '저장' : '책장에 추가'; }
      formError(friendlyError(err));
    });
  }

  function friendlyError(err) {
    var code = err && (err.code || err.message) || '';
    if (String(code).indexOf('permission-denied') >= 0) return '권한이 없어요. hi134340@gmail.com 계정으로 로그인했는지 확인해 주세요.';
    if (String(code).indexOf('unavailable') >= 0 || String(code).indexOf('offline') >= 0) return '인터넷 연결이 불안정해요. 잠시 뒤 다시 시도해 주세요.';
    if (String(code).indexOf('관리자만') >= 0) return '관리자만 편집할 수 있어요.';
    return '저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
  }

  /* ────────────── 액션 처리 ────────────── */
  function resetFilter(which) {
    state.filters[which] = { status: 'all', month: which === 'all' ? CURRENT_MONTH : 'all', q: '' };
    var input = $(which === 'all' ? 'fSearch' : 'mSearch');
    if (input) input.value = '';
    syncFilterUi(which);
    if (which === 'all') renderAllSections(); else renderMemberShelf();
    updateListCount(which);
  }

  function handleAction(action, el, e) {
    if (action === 'rules') { renderRules(); openModal('rules'); return; }
    if (action === 'close') { closeModal(); return; }
    if (action === 'auth') {
      if (state.auth.isAdmin) store.signOut();
      else store.signIn();
      return;
    }
    if (action === 'add') { openForm(null); return; }
    if (action === 'toggle-done') {
      var b = getBook(state.openBookId);
      if (!b) return;
      el.disabled = true;
      var wasDone = !!b.done;
      var afterStatus = statusFrom(!wasDone, b.month);
      store.toggleDone(b.id).then(function () {
        toast(wasDone ? statusLabel(afterStatus) + '으로 되돌렸어요 ' + statusIcon(afterStatus) : '완독! 축하해요 🎉');
      }).catch(function (err) { el.disabled = false; toast(friendlyError(err)); });
      return;
    }
    if (action === 'edit-book') { var eid = state.openBookId; openForm(eid); return; }
    if (action === 'delete-book') { state.confirmDelete = true; renderBookModal(); return; }
    if (action === 'cancel-delete') { state.confirmDelete = false; renderBookModal(); return; }
    if (action === 'delete-book-confirm') {
      var db = getBook(state.openBookId);
      if (!db) return;
      el.disabled = true;
      store.deleteBook(db.id).then(function () {
        closeModal();
        toast('책을 책장에서 삭제했어요');
      }).catch(function (err) { el.disabled = false; toast(friendlyError(err)); });
      return;
    }
    if (action === 'cover-clear') {
      state.formCover = '';
      var urlInput = $('coverUrlInput');
      if (urlInput) urlInput.value = '';
      renderCoverPreview();
      return;
    }
    if (action === 'reset-filter') {
      resetFilter(state.view === 'member' ? 'member' : 'all');
      return;
    }
    if (action === 'show-all-months') {
      setAllMonth('all');
      return;
    }
  }

  /* ────────────── 이벤트 ────────────── */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var el;

    if ((el = t.closest('[data-action]'))) { handleAction(el.getAttribute('data-action'), el, e); return; }

    if ((el = t.closest('[data-fstatus]'))) {
      var which = el.closest('#allToolbar') ? 'all' : 'member';
      state.filters[which].status = el.getAttribute('data-fstatus');
      syncFilterUi(which);
      if (which === 'all') renderAllSections(); else renderMemberShelf();
      updateListCount(which);
      return;
    }

    if ((el = t.closest('[data-fmonth]'))) {
      setAllMonth(el.getAttribute('data-fmonth') === 'all' ? 'all' : CURRENT_MONTH);
      return;
    }

    if ((el = t.closest('[data-nav]'))) {
      closeModal();
      go({ view: el.getAttribute('data-nav') });
      return;
    }

    if ((el = t.closest('[data-open-member]'))) {
      closeModal();
      go({ view: 'member', slug: el.getAttribute('data-open-member') });
      return;
    }

    if ((el = t.closest('#memberTabs [data-member]'))) {
      var slug = el.getAttribute('data-member');
      closeModal();
      if (!slug) go({ view: 'all' }); else go({ view: 'member', slug: slug });
      return;
    }

    if ((el = t.closest('[data-metric]'))) {
      var kind = el.getAttribute('data-metric'), val = el.getAttribute('data-value');
      if (kind === 'member') state.statsOpts.memberMetric = val === 'count' ? 'count' : 'pages';
      if (kind === 'month') state.statsOpts.monthMetric = val === 'pages' ? 'pages' : 'books';
      renderStats();
      return;
    }

    if ((el = t.closest('.mbar[data-month]'))) {
      state.statsOpts.selectedMonth = el.getAttribute('data-month');
      renderStats();
      return;
    }

    if ((el = t.closest('[data-book-id]'))) {
      openBook(el.getAttribute('data-book-id'));
      return;
    }

    if (t.id === 'modalBackdrop') { closeModal(); return; }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'fSearch' || t.id === 'mSearch') {
      var which = t.id === 'fSearch' ? 'all' : 'member';
      state.filters[which].q = t.value.trim();
      if (which === 'all') renderAllSections(); else renderMemberShelf();
      updateListCount(which);
      return;
    }
    if (t.id === 'coverUrlInput') {
      var v = t.value.trim();
      state.formCover = v;
      renderCoverPreview();
      return;
    }
    if (t.closest && t.closest('#bookForm')) {
      var nm = t.getAttribute('name');
      if (nm === 'title' || nm === 'author' || nm === 'member' || nm === 'done') {
        renderCoverPreview();
      }
    }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'fMonth' || t.id === 'mMonth') {
      var which = t.id === 'fMonth' ? 'all' : 'member';
      if (which === 'all') {
        setAllMonth(t.value);
      } else {
        state.filters.member.month = t.value;
        renderMemberShelf();
        updateListCount('member');
      }
      return;
    }
    if (t.id === 'coverFile') {
      var file = t.files && t.files[0];
      if (!file) return;
      if (!/^image\//.test(file.type || '')) { formError('이미지 파일만 올릴 수 있어요.'); return; }
      formError('');
      resizedDataUrl(file, function (dataUrl) {
        if (!dataUrl) { formError('이미지를 읽지 못했어요. 다른 파일로 시도해 주세요.'); return; }
        state.formCover = dataUrl;
        var ui = $('coverUrlInput');
        if (ui) ui.value = '';
        renderCoverPreview();
      });
      return;
    }
    if (t.id === 'coverUrlInput') {
      state.formCover = t.value.trim();
      renderCoverPreview();
      return;
    }
    if (t.closest && t.closest('#bookForm') && t.getAttribute('name') === 'done') {
      renderCoverPreview();
    }
  });

  document.addEventListener('submit', function (e) {
    if (e.target && e.target.id === 'bookForm') {
      submitBookForm(e);
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.modal) { e.preventDefault(); closeModal(); }
  });

  window.addEventListener('hashchange', function () { applyRoute(true); });

  /* ────────────── 초기화 ────────────── */
  function init() {
    renderSync();
    renderAuthUi();
    applyRoute(false);

    if (!window.MilledStore) return;
    store = window.MilledStore.create({
      firebaseConfig: window.FIREBASE_CONFIG,
      syncOptions: window.MILLED_SYNC,
      defaults: D
    });

    store.onStatus(function (st) {
      state.status = st;
      renderSync();
    });

    store.onAuth(function (a) {
      state.auth = a;
      renderAuthUi();
      if (a.error && a.error !== lastAuthError) {
        lastAuthError = a.error;
        toast(a.error);
      }
      if (a.isAdmin && !prevAdmin) {
        prevAdmin = true;
        lastAuthError = '';
        toast('관리자로 로그인했어요! 이제 책을 추가·수정할 수 있어요 ✨');
        if (state.modal === 'book') renderBookModal();
      } else if (!a.isAdmin && prevAdmin) {
        prevAdmin = false;
        toast('로그아웃했어요');
        if (state.modal === 'form') closeModal();
        else if (state.modal === 'book') renderBookModal();
      }
    });

    store.subscribeBooks(function (books) {
      state.books = books || [];
      state.statsCache = null;
      if (state.view === 'all') {
        syncFilterUi('all');
        renderAllHero();
        renderAllSections();
      } else if (state.view === 'member') {
        renderMemberHero();
        syncFilterUi('member');
        renderMemberShelf();
      } else if (state.view === 'stats') {
        renderStats();
      }
      if (state.modal === 'book') renderBookModal();
    });

    store.init();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
