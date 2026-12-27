/*!
 * stats.js — 밀린 독서 모임 통계 계산 + 순수 SVG/CSS 차트
 *
 * 외부 라이브러리·CDN 없이 통계 계산과 차트(도넛 SVG, 막대 CSS, 월별 CSS)를 모두 여기서 만듭니다.
 * 노션 「페이지 합계」 DB와 같은 방식으로, '페이지 합계' 관계가 연결된 책만 완독 페이지 합계에 넣습니다.
 * (노션에서 관계가 비어 있는 책 1권은 excluded=true 로 표시되어 페이지 합계에서 빠집니다.)
 */
(function (global) {
  'use strict';

  var GENRE_COLORS = {
    '소설': '#D14D72',
    'SF·과학': '#4A86D8',
    '에세이': '#E8913D',
    '인문·철학': '#8067D8',
    '자기계발': '#3D9683',
    '사회·정치': '#7D8A5C',
    '기타': '#9AA0A6'
  };
  var GENRE_ORDER = ['소설', 'SF·과학', '에세이', '인문·철학', '자기계발', '사회·정치', '기타'];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fmt(n) {
    n = Number(n) || 0;
    return n.toLocaleString('ko-KR');
  }

  function monthLabel(ym) {
    if (!ym) return '날짜 없음';
    var p = String(ym).split('-');
    if (p.length < 2) return ym;
    return p[0] + '년 ' + Number(p[1]) + '월';
  }

  function shortMonth(ym) {
    if (!ym) return '';
    var p = String(ym).split('-');
    if (p.length < 2) return ym;
    return p[0].slice(2) + '.' + ('0' + Number(p[1])).slice(-2);
  }

  /* 장르 묶음: 노션의 세부 카테고리(한국소설, 영미에세이 …)를 7개 장르로 묶습니다. */
  function genreOf(cat) {
    cat = String(cat || '').trim();
    if (!cat) return '기타';
    if (cat === 'SF/과학') return 'SF·과학';
    if (cat.indexOf('소설') >= 0 || /미스터리|스릴러|호러|공포/.test(cat)) return '소설';
    if (cat.indexOf('에세이') >= 0) return '에세이';
    if (cat.indexOf('인문') >= 0 || cat.indexOf('철학') >= 0) return '인문·철학';
    if (cat.indexOf('자기계발') >= 0) return '자기계발';
    if (cat.indexOf('정치') >= 0 || cat.indexOf('사회') >= 0) return '사회·정치';
    return '기타';
  }

  function nextMonth(ym) {
    var p = ym.split('-');
    var y = Number(p[0]), m = Number(p[1]);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
    return y + '-' + ('0' + m).slice(-2);
  }

  function thisMonth() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
  }

  /* 완독이 아니고 '이달의'가 지나버린 달(< 이번 달)이면 '읽기 중단', 이번 달·이후 달의 미완독만 '읽는 중' */
  function statusOf(book, curMonth) {
    if (book && book.done) return 'done';
    var mo = book && book.month ? String(book.month) : '';
    return (mo && mo >= curMonth) ? 'reading' : 'paused';
  }

  /* ── 통계 계산 ── */
  function compute(books, members, currentMonth) {
    books = books || [];
    members = members || [];
    var curMonth = currentMonth || thisMonth();

    var memMap = {};
    var mstats = members.map(function (m, idx) {
      var st = {
        slug: m.slug, name: m.name, color: m.color, mid: m.mid, soft: m.soft, soft2: m.soft2, avatar: m.avatar,
        idx: idx, total: 0, done: 0, reading: 0, paused: 0, donePages: 0, readingPages: 0, pausedPages: 0,
        countedPages: 0, rate: 0, pageRank: 0, doneRank: 0, topCategory: null
      };
      memMap[m.name] = st;
      return st;
    });

    var monthsMap = {};
    var catMap = {};
    var authorMap = {};
    var unknownMemberPagesDone = 0;

    books.forEach(function (b) {
      var pages = Math.max(0, Number(b.pages) || 0);
      var status = statusOf(b, curMonth);
      var done = status === 'done';
      var excluded = !!b.excluded;     /* 노션 '페이지 합계' 관계 없음 → 합계 제외 */
      var st = memMap[b.member];
      if (st) {
        st.total += 1;
        if (status === 'done') st.done += 1;
        else if (status === 'reading') st.reading += 1;
        else st.paused += 1;
        if (!excluded) {
          st.countedPages += pages;
          if (status === 'done') st.donePages += pages;
          else if (status === 'reading') st.readingPages += pages;
          else st.pausedPages += pages;
        }
      } else if (done && !excluded) {
        unknownMemberPagesDone += pages;
      }

      /* 월별 */
      var mo = b.month || '';
      if (mo) {
        if (!monthsMap[mo]) monthsMap[mo] = { month: mo, total: 0, done: 0, reading: 0, paused: 0, pagesDone: 0, pagesReading: 0, pagesPaused: 0, pagesTotal: 0 };
        var mm = monthsMap[mo];
        mm.total += 1;
        if (status === 'done') mm.done += 1;
        else if (status === 'reading') mm.reading += 1;
        else mm.paused += 1;
        if (!excluded) {
          mm.pagesTotal += pages;
          if (status === 'done') mm.pagesDone += pages;
          else if (status === 'reading') mm.pagesReading += pages;
          else mm.pagesPaused += pages;
        }
      }

      /* 장르 */
      var g = genreOf(b.category);
      if (!catMap[g]) catMap[g] = { name: g, count: 0, done: 0, color: GENRE_COLORS[g] || '#9AA0A6' };
      catMap[g].count += 1;
      if (done) catMap[g].done += 1;

      /* 작가 */
      var a = String(b.author || '').trim();
      if (a) {
        if (!authorMap[a]) authorMap[a] = { name: a, count: 0, done: 0 };
        authorMap[a].count += 1;
        if (done) authorMap[a].done += 1;
      }

      /* 멤버별 많이 읽은 카테고리 */
      if (st) {
        if (!st._cats) st._cats = {};
        st._cats[g] = (st._cats[g] || 0) + 1;
      }
    });

    mstats.forEach(function (st) {
      st.rate = st.total ? Math.round(st.done / st.total * 1000) / 10 : 0;
      st.countedPages = st.donePages + st.readingPages;
      var top = null;
      if (st._cats) {
        Object.keys(st._cats).forEach(function (k) {
          if (!top || st._cats[k] > top.count) top = { name: k, count: st._cats[k] };
        });
      }
      st.topCategory = top;
      delete st._cats;
    });

    /* 순위 */
    mstats.slice().sort(function (a, b) { return (b.donePages - a.donePages) || (b.done - a.done) || (a.idx - b.idx); })
      .forEach(function (st, i) { st.pageRank = i + 1; });
    mstats.slice().sort(function (a, b) { return (b.done - a.done) || (b.donePages - a.donePages) || (a.idx - b.idx); })
      .forEach(function (st, i) { st.doneRank = i + 1; });

    /* 월 연속 채우기 */
    var monthKeys = Object.keys(monthsMap).sort();
    var months = [];
    if (monthKeys.length) {
      var cur = monthKeys[0], last = monthKeys[monthKeys.length - 1], guard = 0;
      while (cur <= last && guard < 400) {
        months.push(monthsMap[cur] || { month: cur, total: 0, done: 0, reading: 0, paused: 0, pagesDone: 0, pagesReading: 0, pagesPaused: 0, pagesTotal: 0 });
        cur = nextMonth(cur);
        guard += 1;
      }
    }

    var categories = Object.keys(catMap).map(function (k) { return catMap[k]; });
    categories.sort(function (a, b) { return (b.count - a.count) || (GENRE_ORDER.indexOf(a.name) - GENRE_ORDER.indexOf(b.name)); });
    var totalBooks = books.length;
    categories.forEach(function (c) { c.pct = totalBooks ? Math.round(c.count / totalBooks * 1000) / 10 : 0; });

    var doneCount = 0, readingCount = 0, pausedCount = 0, excludedCount = 0, excludedPages = 0;
    books.forEach(function (b) {
      var s = statusOf(b, curMonth);
      if (s === 'done') doneCount += 1;
      else if (s === 'reading') readingCount += 1;
      else pausedCount += 1;
      if (b.excluded) {
        excludedCount += 1;
        if (b.done) excludedPages += Math.max(0, Number(b.pages) || 0);
      }
    });
    var donePages = mstats.reduce(function (s, m) { return s + m.donePages; }, 0) + unknownMemberPagesDone;
    var inProgressPages = mstats.reduce(function (s, m) { return s + m.readingPages; }, 0);
    var pausedPages = mstats.reduce(function (s, m) { return s + m.pausedPages; }, 0);

    var totals = {
      books: totalBooks,
      done: doneCount,
      reading: readingCount,
      paused: pausedCount,
      doneRate: totalBooks ? Math.round(doneCount / totalBooks * 1000) / 10 : 0,
      donePages: donePages,
      inProgressPages: inProgressPages,
      pausedPages: pausedPages,
      members: members.length,
      activeMembers: mstats.filter(function (m) { return m.total > 0; }).length,
      excludedCount: excludedCount,
      excludedPages: excludedPages
    };

    /* 재미있는 사실 */
    var topMember = mstats.slice().sort(function (a, b) { return (b.done - a.done) || (b.donePages - a.donePages); })[0] || null;
    var topByPages = mstats.slice().sort(function (a, b) { return b.donePages - a.donePages; })[0] || null;
    var thickest = null;
    books.forEach(function (b) {
      var p = Number(b.pages) || 0;
      if (!thickest || p > thickest.pages) thickest = { title: b.title, pages: p, member: b.member };
    });
    var latest = months.length ? months[months.length - 1] : null;
    var topAuthor = Object.keys(authorMap).map(function (k) { return authorMap[k]; })
      .sort(function (a, b) { return (b.count - a.count) || a.name.localeCompare(b.name, 'ko'); })[0] || null;
    var topCategory = Object.keys(catMap).map(function (k) { return catMap[k]; })
      .sort(function (a, b) { return b.count - a.count; })[0] || null;

    var authors = Object.keys(authorMap).map(function (k) { return authorMap[k]; })
      .sort(function (a, b) { return (b.count - a.count) || (b.done - a.done) || a.name.localeCompare(b.name, 'ko'); });

    return {
      totals: totals,
      members: mstats,
      months: months,
      categories: categories,
      authors: authors,
      insights: {
        topMember: topMember, topByPages: topByPages, thickest: thickest,
        latestMonth: latest, topAuthor: topAuthor, topCategory: topCategory
      }
    };
  }

  /* ── 도넛 차트 (SVG) ── */
  function renderDonut(categories, total) {
    var R = 44, C = 2 * Math.PI * R;
    var segs = [];
    if (!categories.length || !total) {
      segs.push('<circle cx="60" cy="60" r="' + R + '" fill="none" stroke="#EFE5D7" stroke-width="15"/>');
    } else if (categories.length === 1) {
      var only = categories[0];
      segs.push('<circle class="dseg" cx="60" cy="60" r="' + R + '" fill="none" stroke="' + only.color + '" stroke-width="15"><title>' +
        esc(only.name) + ' ' + fmt(only.count) + '권 (' + only.pct + '%)</title></circle>');
    } else {
      var offset = 0;
      categories.forEach(function (c) {
        var len = total ? c.count / total * C : 0;
        var gap = Math.min(2.2, len * 0.25);
        var dash = Math.max(len - gap, 0.6);
        segs.push('<circle class="dseg" cx="60" cy="60" r="' + R + '" fill="none" stroke="' + c.color + '" stroke-width="15"' +
          ' stroke-dasharray="' + dash.toFixed(2) + ' ' + (C - dash).toFixed(2) + '"' +
          ' stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 60 60)">' +
          '<title>' + esc(c.name) + ' ' + fmt(c.count) + '권 (' + c.pct + '%)</title></circle>');
        offset += len;
      });
    }

    var legend = categories.map(function (c) {
      return '<li><i style="background:' + c.color + '" aria-hidden="true"></i>' +
        '<b>' + esc(c.name) + '</b>' +
        '<span class="dl-count">' + fmt(c.count) + '권</span>' +
        '<em>' + c.pct + '%</em></li>';
    }).join('');

    return '<div class="donut-wrap">' +
      '<div class="donut-box" role="img" aria-label="장르별 분포 도넛 차트">' +
        '<svg class="donut" viewBox="0 0 120 120" aria-hidden="true">' +
          '<circle cx="60" cy="60" r="' + R + '" fill="none" stroke="#F2E9DC" stroke-width="15"/>' +
          segs.join('') +
        '</svg>' +
        '<div class="donut-center"><small>전체</small><b>' + fmt(total) + '</b><small>권</small></div>' +
      '</div>' +
      '<ul class="donut-legend">' + legend + '</ul>' +
    '</div>';
  }

  /* ── 멤버별 가로 막대 차트 (CSS) ── */
  function renderMemberBars(stats, metric) {
    metric = metric === 'count' ? 'count' : 'pages';
    var list = stats.members.slice().sort(function (a, b) {
      if (metric === 'pages') return (b.donePages - a.donePages) || (b.done - a.done) || (a.idx - b.idx);
      return (b.done - a.done) || (b.donePages - a.donePages) || (a.idx - b.idx);
    });
    var max = 1;
    list.forEach(function (m) {
      var v = metric === 'pages' ? m.countedPages : m.total;
      if (v > max) max = v;
    });

    var rows = list.map(function (m, i) {
      var rank = i + 1;
      var solidVal = metric === 'pages' ? m.donePages : m.done;
      var lightVal = metric === 'pages' ? m.readingPages : m.reading;
      var pausedVal = metric === 'pages' ? m.pausedPages : m.paused;
      var solidW = Math.min(100, solidVal / max * 100);
      var lightW = Math.min(100 - solidW, lightVal / max * 100);
      var pausedW = Math.min(100 - solidW - lightW, pausedVal / max * 100);
      var mainVal, subVal;
      if (metric === 'pages') {
        mainVal = fmt(m.donePages) + 'p';
        subVal = '완독 ' + fmt(m.done) + '권 · 읽는 중 ' + fmt(m.reading) + '권 · 읽기 중단 ' + fmt(m.paused) + '권';
      } else {
        mainVal = fmt(m.done) + '권';
        subVal = fmt(m.donePages) + 'p · 읽는 중 ' + fmt(m.reading) + '권 · 읽기 중단 ' + fmt(m.paused) + '권';
      }
      return '<div class="membar" style="--mc:' + m.color + ';--mc-mid:' + m.mid + ';--mc-soft:' + m.soft + '">' +
        '<div class="membar-who">' +
          '<span class="mrank' + (rank <= 3 && solidVal > 0 ? ' top' : '') + '">' + rank + '</span>' +
          '<img class="mava" src="' + esc(m.avatar) + '" alt="" width="30" height="30" loading="lazy">' +
          '<b>' + esc(m.name) + '</b>' +
        '</div>' +
        '<div class="membar-track" role="img" aria-label="' + esc(m.name) + ' 완독 ' + (metric === 'pages' ? fmt(m.donePages) + '페이지' : fmt(m.done) + '권') + ', 읽는 중 ' + (metric === 'pages' ? fmt(m.readingPages) + '페이지' : fmt(m.reading) + '권') + ', 읽기 중단 ' + (metric === 'pages' ? fmt(m.pausedPages) + '페이지' : fmt(m.paused) + '권') + '">' +
          (solidW > 0 ? '<span class="mseg-solid" style="width:' + solidW.toFixed(2) + '%"></span>' : '') +
          (lightW > 0 ? '<span class="mseg-light" style="width:' + lightW.toFixed(2) + '%"></span>' : '') +
          (pausedW > 0 ? '<span class="mseg-paused" style="width:' + pausedW.toFixed(2) + '%"></span>' : '') +
        '</div>' +
        '<div class="membar-val"><b>' + mainVal + '</b><small>' + subVal + '</small></div>' +
      '</div>';
    }).join('');

    return '<div class="membars">' + rows + '</div>';
  }

  /* ── 월별 추이 차트 (CSS) ── */
  function renderMonthChart(months, opts) {
    opts = opts || {};
    var metric = opts.metric === 'pages' ? 'pages' : 'books';
    var selected = opts.selected || (months.length ? months[months.length - 1].month : '');
    var unit = metric === 'pages' ? 'p' : '권';

    var max = 0;
    months.forEach(function (m) {
      var v = metric === 'pages' ? m.pagesTotal : m.total;
      if (v > max) max = v;
    });
    if (!max) max = 1;
    /* 보기 좋은 눈금: max를 4칸으로 */
    var axisMax = max;
    var ticks = [axisMax, Math.round(axisMax * 2 / 3), Math.round(axisMax / 3), 0];

    var cols = months.map(function (m) {
      var total = metric === 'pages' ? m.pagesTotal : m.total;
      var done = metric === 'pages' ? m.pagesDone : m.done;
      var reading = metric === 'pages' ? m.pagesReading : m.reading;
      var paused = metric === 'pages' ? (m.pagesPaused || 0) : (m.paused || 0);
      var ratio = total / axisMax;
      var solidPct = total > 0 ? done / total * 100 : 0;
      var lightPct = total > 0 ? reading / total * 100 : 0;
      var pausedPct = total > 0 ? Math.max(0, 100 - solidPct - lightPct) : 0;
      var sp = String(m.month).split('-');
      var yr = sp[0].slice(2), mm = sp[1] ? String(Number(sp[1])) : '';
      var active = m.month === selected;
      var aria = monthLabel(m.month) + ' 등록 ' + fmt(m.total) + '권, 완독 ' + fmt(m.done) + '권, 읽는 중 ' + fmt(m.reading) + '권, 읽기 중단 ' + fmt(m.paused || 0) + '권, 완독 페이지 ' + fmt(m.pagesDone) + 'p';
      var stack = '';
      if (total > 0) {
        stack = '<span class="mstack" style="height:calc((100% - 28px) * ' + ratio.toFixed(4) + ')">' +
          (done > 0 ? '<span class="mseg solid" style="height:' + solidPct.toFixed(2) + '%"></span>' : '') +
          (reading > 0 ? '<span class="mseg light" style="height:' + lightPct.toFixed(2) + '%"></span>' : '') +
          (paused > 0 ? '<span class="mseg paused" style="height:' + pausedPct.toFixed(2) + '%"></span>' : '') +
        '</span>';
      }
      return '<button type="button" class="mbar' + (active ? ' active' : '') + '" data-month="' + esc(m.month) + '" aria-pressed="' + (active ? 'true' : 'false') + '" aria-label="' + esc(aria) + '" title="' + esc(aria) + '">' +
        stack +
        '<span class="mbar-x"><i>\'' + yr + '</i><b>' + mm + '</b></span>' +
      '</button>';
    }).join('');

    var sel = null;
    months.forEach(function (m) { if (m.month === selected) sel = m; });
    if (!sel && months.length) sel = months[months.length - 1];

    var detail = '';
    if (sel) {
      detail = '<div class="mdetail" id="monthDetail">' +
        '<b class="md-month">' + esc(monthLabel(sel.month)) + '</b>' +
        '<span class="md-item"><i class="lg-dot solid"></i>완독 <b>' + fmt(sel.done) + '권</b> · ' + fmt(sel.pagesDone) + 'p</span>' +
        '<span class="md-item"><i class="lg-dot light"></i>읽는 중 <b>' + fmt(sel.reading) + '권</b> · ' + fmt(sel.pagesReading) + 'p</span>' +
        '<span class="md-item"><i class="lg-dot paused"></i>읽기 중단 <b>' + fmt(sel.paused || 0) + '권</b> · ' + fmt(sel.pagesPaused || 0) + 'p</span>' +
        '<span class="md-item md-sum">등록 <b>' + fmt(sel.total) + '권</b> · ' + fmt(sel.pagesTotal) + 'p</span>' +
      '</div>';
    }

    return '<div class="mchart-wrap">' +
      '<div class="myaxis" aria-hidden="true">' +
        ticks.map(function (t) { return '<span>' + fmt(t) + unit + '</span>'; }).join('') +
      '</div>' +
      '<div class="mplot">' +
        '<div class="mgrid" aria-hidden="true"><i></i><i></i><i></i><i></i></div>' +
        '<div class="mbars">' + cols + '</div>' +
      '</div>' +
    '</div>' + detail;
  }

  global.MilledStats = {
    GENRE_COLORS: GENRE_COLORS,
    GENRE_ORDER: GENRE_ORDER,
    genreOf: genreOf,
    esc: esc,
    fmt: fmt,
    monthLabel: monthLabel,
    shortMonth: shortMonth,
    compute: compute,
    renderDonut: renderDonut,
    renderMemberBars: renderMemberBars,
    renderMonthChart: renderMonthChart
  };
})(window);
