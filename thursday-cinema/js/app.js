/* app.js — 목요일엔 목요명화 화면 */
(function () {
  'use strict';

  var DEFAULTS = window.THURSDAY_CINEMA_DEFAULTS || {};

  var state = {
    movies: [],
    wishes: [],
    source: 'defaults',
    tab: 'archive',
    sort: 'recent',
    query: '',
    auth: { resolved: false, busy: false, user: null, error: '' },
    status: 'idle',
    mode: 'local',
    editingId: null,
    noticeClosed: false,
    lastWishSubmitBusy: false
  };

  var store = window.ThursdayCinemaStore.create({
    firebaseConfig: window.FIREBASE_CONFIG,
    syncOptions: window.THURSDAY_SYNC
  });

  /* ───────────── helpers ───────────── */
  function $(id) { return document.getElementById(id); }
  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function isSignedIn() { return !!(state.auth.user && state.auth.user.email); }

  function norm(s) {
    return String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}_]+/gu, '');
  }

  function avgOf(m) {
    var hasJ = (m.jaehee !== null && m.jaehee !== undefined);
    var hasG = (m.gogo !== null && m.gogo !== undefined);
    if (!hasJ && !hasG) return null;
    if (hasJ && hasG) return Math.round(((m.jaehee + m.gogo) / 2) * 100) / 100;
    return hasJ ? m.jaehee : m.gogo;
  }

  function fmtScore(n) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    var v = Math.round(n * 100) / 100;
    return (Math.round(v * 100) % 10 === 0) ? String(v) : String(v);
  }
  function fmtScore1(n) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    var v = Math.round(n * 10) / 10;
    return Number.isInteger(v) ? v.toFixed(1) : String(v);
  }

  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  function dateObj(dateStr) {
    if (!dateStr) return null;
    var p = String(dateStr).split('-');
    if (p.length !== 3) return null;
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return isNaN(d.getTime()) ? null : d;
  }
  function fmtDate(dateStr, withWeek) {
    var d = dateObj(dateStr);
    if (!d) return '날짜 미정';
    var y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
    var out = y + '.' + m + '.' + dd;
    if (withWeek) out += ' (' + WEEK[d.getDay()] + ')';
    return out;
  }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function hashTone(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h % 5;
  }

  /* ───────────── toast ───────────── */
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ───────────── 포스터 박스 ───────────── */
  function buildPosterBox(m, opts) {
    opts = opts || {};
    var box = make('div', 'poster-box');
    if (m.poster) {
      var img = make('img');
      img.src = m.poster;
      img.alt = m.title + ' 포스터';
      img.loading = opts.eager ? 'eager' : 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', function () {
        // 이미지가 깨지면 빈티지 카드로 대체
        var replacement = buildVintageBox(m);
        if (box.parentNode) box.parentNode.replaceChild(replacement, box);
      });
      box.appendChild(img);
      if (!opts.noCta) box.appendChild(make('span', 'poster-cta', '🎟 티켓 보기'));
      return box;
    }
    return buildVintageBox(m);
  }

  function buildVintageBox(m) {
    var tone = hashTone(m.title || 'x');
    var box = make('div', 'poster-box vintage tone-' + tone);
    if (m.still) {
      box.className += ' has-still';
      var st = make('img', 'v-still');
      st.src = m.still;
      st.alt = m.title + ' 스틸컷';
      st.loading = 'lazy';
      box.appendChild(st);
      box.appendChild(make('span', 'v-shade'));
    }
    var card = make('div', 'v-card');
    card.appendChild(make('span', 'v-top', '목요명화 극장'));
    if (!m.still) card.appendChild(make('span', 'v-star', '✦'));
    var titleLen = (m.title || '').length;
    var tCls = 'v-title' + (titleLen > 20 ? ' tiny' : (titleLen > 11 ? ' long' : ''));
    card.appendChild(make('h3', tCls, m.title));
    card.appendChild(make('span', 'v-rule'));
    if (m.directors && m.directors.length) card.appendChild(make('p', 'v-dir', m.directors.join(' · ')));
    card.appendChild(make('span', 'v-date', m.date ? fmtDate(m.date) + ' 상영' : 'THURSDAY CINEMA'));
    box.appendChild(card);
    return box;
  }

  function buildSerialMap() {
    /* 관람일이 빠른 순서대로 NO. 001부터 — 가장 최근 상영작이 가장 큰 번호를 받습니다. */
    var arr = state.movies.slice().sort(function (a, b) {
      var da = a.date || '', db = b.date || '';
      if (da !== db) return da < db ? -1 : 1;
      return (b.order || 0) - (a.order || 0);
    });
    var map = {};
    arr.forEach(function (m, i) { map[m.id] = i + 1; });
    return map;
  }
  function screeningNo(map, m) {
    var n = map[m.id];
    return n ? 'NO. ' + String(n).padStart(3, '0') : 'NO. —';
  }

  /* 티켓 스텁의 평점 칸 (재희 / 고고) */
  function buildStubScores(m) {
    var wrap = make('div', 'tc-scores');
    var hasJ = m.jaehee !== null && m.jaehee !== undefined;
    var hasG = m.gogo !== null && m.gogo !== undefined;
    if (!hasJ && !hasG) {
      wrap.appendChild(make('span', 'tscore-none', '평점 전'));
      return wrap;
    }
    if (hasJ !== hasG) wrap.className += ' single';
    function cell(cls, who, val) {
      var c = make('span', 'tscore ' + cls);
      c.appendChild(make('span', 'who', who));
      c.appendChild(make('span', 'val', fmtScore1(val)));
      return c;
    }
    if (hasJ) wrap.appendChild(cell('jae', '재희', m.jaehee));
    if (hasG) wrap.appendChild(cell('gogo', '고고', m.gogo));
    return wrap;
  }

  /* ───────────── 1. 상영작 아카이브 ───────────── */
  function filteredMovies() {
    var q = norm(state.query);
    var list = state.movies.slice();
    if (q) {
      list = list.filter(function (m) {
        return norm(m.title).indexOf(q) >= 0 ||
          norm((m.directors || []).join(' ')).indexOf(q) >= 0;
      });
    }
    if (state.sort === 'rating') {
      list.sort(function (a, b) {
        var aa = avgOf(a), ba = avgOf(b);
        if (aa === null && ba === null) return (b.date || '').localeCompare(a.date || '');
        if (aa === null) return 1;
        if (ba === null) return -1;
        if (ba !== aa) return ba - aa;
        return (b.date || '').localeCompare(a.date || '');
      });
    } else {
      list.sort(function (a, b) {
        var da = a.date || '', db = b.date || '';
        if (da !== db) return db.localeCompare(da);
        return (a.order || 0) - (b.order || 0);
      });
    }
    return list;
  }

  /* ───────────── 티켓 절취선 노치 위치 ───────────── */
  var notchObserver = null;
  var notchResizeBound = false;
  function setNotchY(card) {
    var perf = card.querySelector('.tc-perf');
    if (!perf) return;
    var cr = card.getBoundingClientRect();
    var pr = perf.getBoundingClientRect();
    if (!cr.height) return;
    card.style.setProperty('--notch-y', (pr.top + pr.height / 2 - cr.top).toFixed(2) + 'px');
  }
  function watchNotches(cards) {
    if (typeof ResizeObserver === 'function') {
      if (!notchObserver) {
        notchObserver = new ResizeObserver(function (entries) {
          entries.forEach(function (entry) { setNotchY(entry.target); });
        });
      }
      cards.forEach(function (card) { notchObserver.observe(card); });
    }
    if (!notchResizeBound) {
      notchResizeBound = true;
      window.addEventListener('resize', function () {
        Array.prototype.forEach.call(document.querySelectorAll('.ticket-card'), setNotchY);
      });
    }
    cards.forEach(setNotchY);
  }

  function renderArchive() {
    var wall = $('posterWall');
    if (notchObserver) notchObserver.disconnect();
    wall.innerHTML = '';
    var cards = [];
    var list = filteredMovies();
    var rated = state.movies.filter(function (m) { return avgOf(m) !== null; }).length;
    $('movieCount').textContent = String(state.movies.length);
    $('ratedCount').textContent = String(rated);
    var serials = buildSerialMap();

    var frag = document.createDocumentFragment();
    list.forEach(function (m) {
      var avg = avgOf(m);
      var article = make('article', 'frame ticket-card');
      article.setAttribute('data-movie-id', m.id);

      var btn = make('button', 'ticket-card-btn');
      btn.type = 'button';
      btn.setAttribute('aria-label', m.title + ' 상세 보기');

      /* 메인 영역 — 포스터 · 제목 · 감독/연도 */
      var main = make('div', 'tc-main');
      var posterWrap = make('div', 'tc-poster');
      posterWrap.appendChild(buildPosterBox(m));
      if (avg !== null) {
        var seal = make('span', 'seal' + (avg <= 2.5 ? ' low' : ''));
        seal.appendChild(make('span', 's-star', '★'));
        seal.appendChild(make('span', 's-num', fmtScore(avg)));
        posterWrap.appendChild(seal);
      }
      main.appendChild(posterWrap);

      var info = make('div', 'tc-info');
      info.appendChild(make('h3', 'tc-title', m.title));
      var metaBits = [];
      if (m.date) metaBits.push(m.date.slice(0, 4));
      if (m.directors && m.directors.length) metaBits.push(m.directors.join(' · '));
      info.appendChild(make('p', 'tc-meta', metaBits.join(' · ') || '상영 정보 없음'));
      main.appendChild(info);
      btn.appendChild(main);

      /* 절취선 — 양옆 반원 펀치 노치 + 점선 */
      var perf = make('div', 'tc-perf');
      perf.setAttribute('aria-hidden', 'true');
      perf.appendChild(make('span', 'tc-notch l'));
      perf.appendChild(make('span', 'tc-dash'));
      perf.appendChild(make('span', 'tc-notch r'));
      btn.appendChild(perf);

      /* 티켓 스텁 — 상영 번호 · 상영일 · 재희/고고 평점 */
      var stub = make('div', 'tc-stub');
      var row = make('div', 'tc-row');
      row.appendChild(make('span', 'tc-no', screeningNo(serials, m)));
      row.appendChild(make('span', 'tc-date', m.date ? fmtDate(m.date) : '날짜 미정'));
      stub.appendChild(row);
      stub.appendChild(buildStubScores(m));
      btn.appendChild(stub);

      btn.addEventListener('click', function () { openDetail(m.id); });
      article.appendChild(btn);

      cards.push(article);
      frag.appendChild(article);
    });
    wall.appendChild(frag);
    watchNotches(cards);
    $('emptyArchive').hidden = list.length > 0;
  }

  /* ───────────── 2. 상영 예정작 ───────────── */
  function renderWishlist() {
    var sorted = state.wishes.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var done = sorted.filter(function (w) { return w.done; });
    var todo = sorted.filter(function (w) { return !w.done; });
    var total = state.wishes.length;
    $('wishDone').textContent = String(done.length);
    $('wishTodo').textContent = String(todo.length);
    var pct = total ? Math.round((done.length / total) * 100) : 0;
    $('wishBar').style.width = pct + '%';
    var prog = $('wishProgress');
    prog.setAttribute('aria-valuenow', String(pct));
    prog.setAttribute('aria-valuetext', total + '편 중 ' + done.length + '편 관람');

    var host = $('wishList');
    host.innerHTML = '';
    var admin = isSignedIn();

    function group(title, icon, items, emptyText) {
      var g = make('div', 'wish-group');
      var h = make('h3');
      h.appendChild(make('span', '', icon));
      h.appendChild(document.createTextNode(' ' + title));
      h.appendChild(make('span', 'n', '· ' + items.length + '편'));
      g.appendChild(h);
      if (!items.length) {
        g.appendChild(make('p', 'wish-empty', emptyText));
        host.appendChild(g);
        return;
      }
      var ul = make('ul', 'wish-items');
      items.forEach(function (w) {
        var li = make('li', 'wish-item' + (w.done ? ' done' : ''));
        var chk = make('button', 'wish-check');
        chk.type = 'button';
        chk.setAttribute('role', 'checkbox');
        chk.setAttribute('aria-checked', w.done ? 'true' : 'false');
        chk.setAttribute('aria-label', w.text + (w.done ? ' 관람 완료 표시 해제' : ' 관람 완료로 체크'));
        chk.textContent = '✓';
        if (!admin) {
          chk.disabled = true;
          chk.title = 'Google 로그인 후 체크할 수 있어요';
        } else {
          chk.addEventListener('click', function () {
            chk.disabled = true;
            store.setWishDone(w.id, !w.done).then(function () {
              if (chk.isConnected) chk.disabled = false;
            }).catch(function (e) {
              chk.disabled = false;
              toast(writeErrorMessage(e));
            });
          });
        }
        li.appendChild(chk);
        li.appendChild(make('span', 'wish-text', w.text));
        if (admin) {
          var del = make('button', 'wish-del', '✕');
          del.type = 'button';
          del.setAttribute('aria-label', w.text + ' 목록에서 삭제');
          del.addEventListener('click', function () {
            if (!window.confirm('"' + w.text + '"을(를) 보고 싶은 영화 목록에서 뺄까요?')) return;
            store.deleteWish(w.id).then(function () { toast('목록에서 뺐어요'); }).catch(function (e) { toast(writeErrorMessage(e)); });
          });
          li.appendChild(del);
        }
        ul.appendChild(li);
      });
      g.appendChild(ul);
      host.appendChild(g);
    }

    group('보고 싶은 영화', '🎟', todo, '보고 싶은 영화가 모두 관람 완료 됐어요!');
    group('관람 완료', '✓', done, '아직 관람 완료한 예정작이 없어요.');
  }

  /* ───────────── 3. 극장 통계 ───────────── */
  function renderStats() {
    var host = $('statsBoard');
    host.innerHTML = '';
    var movies = state.movies;
    var rated = movies.filter(function (m) { return avgOf(m) !== null; });
    var total = movies.length;

    function mean(arr) { return arr.length ? arr.reduce(function (a, b) { return a + b; }, 0) / arr.length : null; }
    var avgs = rated.map(avgOf);
    var jaeVals = movies.filter(function (m) { return m.jaehee !== null && m.jaehee !== undefined; }).map(function (m) { return m.jaehee; });
    var gogoVals = movies.filter(function (m) { return m.gogo !== null && m.gogo !== undefined; }).map(function (m) { return m.gogo; });
    var overall = mean(avgs);
    var jaeAvg = mean(jaeVals);
    var gogoAvg = mean(gogoVals);

    var dates = movies.map(function (m) { return m.date; }).filter(Boolean).sort();
    var firstDate = dates[0] || '';
    var lastDate = dates[dates.length - 1] || '';
    var periodNote = firstDate ? (fmtDate(firstDate) + ' ~ ' + fmtDate(lastDate)) : '—';
    var periodValue = '—';
    if (firstDate && lastDate) {
      var d1 = dateObj(firstDate), d2 = dateObj(lastDate);
      var months = (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth());
      if (d2.getDate() < d1.getDate()) months--;
      var years = Math.floor(months / 12), rem = months % 12;
      periodValue = (years > 0 ? years + '년 ' : '') + rem + '개월';
    }

    var sortedByAvg = rated.slice().sort(function (a, b) {
      var d = avgOf(b) - avgOf(a);
      if (d !== 0) return d;
      return (b.date || '').localeCompare(a.date || '');
    });
    var top = sortedByAvg.slice(0, 3);
    var best = top[0] ? avgOf(top[0]) : null;
    var bestTitles = rated.filter(function (m) { return avgOf(m) === best; }).map(function (m) { return m.title; });

    /* ── 요약 카드 ── */
    var cards = make('div', 'stat-cards');

    function card(label, valueHtml, note) {
      var c = make('div', 'stat-card');
      c.appendChild(make('p', 'stat-label', label));
      var v = make('p', 'stat-value');
      v.innerHTML = valueHtml;
      c.appendChild(v);
      c.appendChild(make('p', 'stat-note', note));
      cards.appendChild(c);
    }
    card('총 상영 편수', total + '<span class="unit">편</span>', '평점 기록 ' + rated.length + '편 · 평점 전 ' + (total - rated.length) + '편');
    card('전체 평균 평점', (overall === null ? '—' : fmtScore(overall)) + '<span class="unit">/ 10</span>', '재희·고고가 매긴 평균 평점의 평균');
    card('최고 평점', (best === null ? '—' : '★ ' + fmtScore(best)), bestTitles.length ? bestTitles.join(', ') : '아직 평점이 없어요');
    card('관람 기간', periodValue, periodNote);

    host.appendChild(cards);

    /* ── TOP 3 ── */
    var topBlock = make('div', 'stat-block');
    var h3 = make('h3');
    h3.appendChild(document.createTextNode('🏆 평균 평점 TOP 3'));
    h3.appendChild(make('small', '', '재희·고고 평균 기준'));
    topBlock.appendChild(h3);
    var podium = make('div', 'podium');
    top.forEach(function (m, i) {
      var item = make('button', 'podium-item');
      item.type = 'button';
      item.setAttribute('aria-label', (i + 1) + '위 ' + m.title + ' 상세 보기');
      item.appendChild(make('span', 'podium-rank', String(i + 1)));
      var thumb = make('span', 'podium-thumb');
      if (m.poster) {
        var im = make('img'); im.src = m.poster; im.alt = ''; im.loading = 'lazy'; thumb.appendChild(im);
      } else {
        var ph = make('span', '', ''); ph.style.display = 'block'; ph.style.width = '100%'; ph.style.height = '100%';
        ph.style.background = 'linear-gradient(160deg,#5c1422,#1b0e1c)';
        thumb.appendChild(ph);
      }
      item.appendChild(thumb);
      var info = make('span', 'podium-info');
      info.appendChild(make('span', 'podium-title', m.title));
      var sc = make('span', 'podium-score');
      sc.textContent = '★ ' + fmtScore(avgOf(m));
      sc.appendChild(make('small', '', '재희 ' + fmtScore1(m.jaehee) + ' · 고고 ' + fmtScore1(m.gogo)));
      info.appendChild(sc);
      item.appendChild(info);
      item.addEventListener('click', function () { openDetail(m.id); });
      podium.appendChild(item);
    });
    topBlock.appendChild(podium);
    host.appendChild(topBlock);

    /* ── 재희 vs 고고 ── */
    var vsBlock = make('div', 'stat-block');
    var h3b = make('h3');
    h3b.appendChild(document.createTextNode('⚖️ 재희 vs 고고'));
    h3b.appendChild(make('small', '', '평점 기록이 있는 ' + rated.length + '편 기준'));
    vsBlock.appendChild(h3b);
    var versus = make('div', 'versus');

    function vcol(who, cls, val, count, note) {
      var c = make('div', 'versus-col ' + cls);
      var w = make('div', 'versus-who');
      w.appendChild(make('b', '', who));
      w.appendChild(make('span', '', val === null ? '—' : fmtScore(val)));
      c.appendChild(w);
      var bar = make('div', 'bar');
      var fill = make('i');
      fill.style.width = (val === null ? 0 : Math.max(0, Math.min(100, val * 10))) + '%';
      bar.appendChild(fill);
      c.appendChild(bar);
      c.appendChild(make('p', 'versus-note', note + ' · 평점 ' + count + '편'));
      versus.appendChild(c);
    }
    vcol('재희', 'jae', jaeAvg, jaeVals.length, '재희가 직접 매긴 평점의 평균');
    vcol('고고', 'gogo', gogoAvg, gogoVals.length, '고고가 직접 매긴 평점의 평균');
    vsBlock.appendChild(versus);

    var jHigher = 0, gHigher = 0, same = 0;
    rated.forEach(function (m) {
      if (m.jaehee === null || m.jaehee === undefined || m.gogo === null || m.gogo === undefined) return;
      if (m.jaehee > m.gogo) jHigher++;
      else if (m.gogo > m.jaehee) gHigher++;
      else same++;
    });
    var split = make('div', 'versus-split');
    split.innerHTML =
      '<span class="split-chip">재희가 더 높게 준 영화 <b>' + jHigher + '편</b></span>' +
      '<span class="split-chip">고고가 더 높게 준 영화 <b>' + gHigher + '편</b></span>' +
      '<span class="split-chip">같은 점수 <b>' + same + '편</b></span>';
    vsBlock.appendChild(split);
    host.appendChild(vsBlock);

    /* ── 감독 · 연도 ── */
    var grid = make('div', 'stat-block');
    var gridStyle = document.createElement('div');
    gridStyle.style.display = 'grid';
    gridStyle.style.gap = '22px';
    grid.appendChild(gridStyle);

    var dirBlock = make('div');
    var dh = make('h3');
    dh.appendChild(document.createTextNode('🎥 가장 많이 함께한 감독'));
    dh.appendChild(make('small', '', '2편 이상'));
    dirBlock.appendChild(dh);
    var counts = {};
    movies.forEach(function (m) {
      (m.directors || []).forEach(function (d) {
        var k = d.trim();
        if (!k) return;
        counts[k] = (counts[k] || 0) + 1;
      });
    });
    var dirList = Object.keys(counts).map(function (k) { return { name: k, n: counts[k] }; })
      .filter(function (x) { return x.n >= 2; })
      .sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name, 'ko'); })
      .slice(0, 6);
    if (dirList.length) {
      var maxN = dirList[0].n;
      var ul = make('ul', 'director-list');
      dirList.forEach(function (d, i) {
        var li = make('li', 'director-row');
        li.appendChild(make('span', 'd-rank', String(i + 1)));
        li.appendChild(make('span', 'd-name', d.name));
        var bar = make('span', 'd-bar');
        var fill = make('i');
        fill.style.width = Math.round((d.n / maxN) * 100) + '%';
        bar.appendChild(fill);
        li.appendChild(bar);
        li.appendChild(make('span', 'd-count', d.n + '편'));
        ul.appendChild(li);
      });
      dirBlock.appendChild(ul);
    } else {
      dirBlock.appendChild(make('p', 'wish-empty', '감독 정보가 아직 없어요.'));
    }
    gridStyle.appendChild(dirBlock);

    var yearBlock = make('div');
    var yh = make('h3');
    yh.appendChild(document.createTextNode('📅 연도별 관람'));
    yearBlock.appendChild(yh);
    var ycount = {};
    movies.forEach(function (m) {
      if (!m.date) return;
      var y = m.date.slice(0, 4);
      ycount[y] = (ycount[y] || 0) + 1;
    });
    var years = Object.keys(ycount).sort().reverse();
    if (years.length) {
      var maxY = Math.max.apply(null, years.map(function (y) { return ycount[y]; }));
      var yul = make('ul', 'director-list');
      years.forEach(function (y) {
        var li = make('li', 'director-row');
        li.appendChild(make('span', 'd-name', y + '년'));
        var bar = make('span', 'd-bar');
        var fill = make('i');
        fill.style.width = Math.round((ycount[y] / maxY) * 100) + '%';
        bar.appendChild(fill);
        li.appendChild(bar);
        li.appendChild(make('span', 'd-count', ycount[y] + '편'));
        yul.appendChild(li);
      });
      yearBlock.appendChild(yul);
    }
    gridStyle.appendChild(yearBlock);
    host.appendChild(grid);
  }

  /* ───────────── 상세 모달 (티켓 스텁) ───────────── */
  function findMovie(id) {
    for (var i = 0; i < state.movies.length; i++) if (state.movies[i].id === id) return state.movies[i];
    return null;
  }

  function openDetail(id) {
    var m = findMovie(id);
    if (!m) return;
    state.detailId = id;
    var host = $('detailCard');
    host.innerHTML = '';

    var avg = avgOf(m);
    var stub = make('div', 'ticket-stub');

    var posterCol = make('div', 'stub-poster');
    posterCol.appendChild(buildPosterBox(m, { noCta: true, eager: true }));
    stub.appendChild(posterCol);

    var info = make('div', 'stub-info');
    info.appendChild(make('p', 'stub-kicker', '목요명화 극장 · ADMIT ONE'));
    var title = make('h2', 'stub-title', m.title);
    title.id = 'detailTitle';
    info.appendChild(title);
    info.appendChild(make('p', 'stub-dir', (m.directors && m.directors.length) ? ('감독 · ' + m.directors.join(', ')) : '감독 정보 없음'));

    var facts = make('div', 'stub-facts');
    var f1 = make('div', 'fact');
    f1.appendChild(make('span', '', '관람 날짜'));
    f1.appendChild(make('b', '', fmtDate(m.date, true)));
    facts.appendChild(f1);
    var f2 = make('div', 'fact score');
    f2.appendChild(make('span', '', '평균 평점'));
    f2.appendChild(make('b', '', avg === null ? '평점 전' : '★ ' + fmtScore(avg)));
    facts.appendChild(f2);
    info.appendChild(facts);

    var doubles = make('div', 'stub-double');
    var pj = make('span', 'double-pill jae');
    pj.textContent = '재희 ';
    pj.appendChild(make('b', '', fmtScore1(m.jaehee)));
    doubles.appendChild(pj);
    var pg = make('span', 'double-pill gogo');
    pg.textContent = '고고 ';
    pg.appendChild(make('b', '', fmtScore1(m.gogo)));
    doubles.appendChild(pg);
    info.appendChild(doubles);

    if (!m.jaeheeReview && !m.gogoReview) {
      info.appendChild(make('p', 'stub-empty', '아직 감상평이 없어요. 감상평을 남기면 이 티켓에 함께 인쇄됩니다.'));
    }

    if (isSignedIn()) {
      var actions = make('div', 'stub-actions');
      var editBtn = make('button', 'btn soft', '✏️ 수정');
      editBtn.type = 'button';
      editBtn.addEventListener('click', function () { closeModal('detail'); openEditor(m); });
      var delBtn = make('button', 'btn danger', '🗑 삭제');
      delBtn.type = 'button';
      delBtn.addEventListener('click', function () { handleDeleteMovie(m); });
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      info.appendChild(actions);
    }

    stub.appendChild(info);
    host.appendChild(stub);

    var perf = make('div', 'perforation');
    perf.appendChild(make('span', 'notch left'));
    perf.appendChild(make('span', 'dash'));
    perf.appendChild(make('span', 'notch right'));
    host.appendChild(perf);

    var reviews = make('div', 'ticket-reviews');
    reviews.appendChild(buildReview('jae', '재희', m.jaehee, m.jaeheeReview));
    reviews.appendChild(buildReview('gogo', '고고', m.gogo, m.gogoReview));
    host.appendChild(reviews);

    var foot = make('div', 'ticket-foot');
    foot.appendChild(make('span', '', screeningNo(buildSerialMap(), m) + ' · 목요명화'));
    foot.appendChild(make('span', 'barcode'));
    foot.appendChild(make('span', '', fmtDate(m.date)));
    host.appendChild(foot);

    openModal('detail');
  }

  function buildReview(kind, who, score, text) {
    var sec = make('section', 'review ' + kind);
    var head = make('div', 'review-head');
    var whoEl = make('span', 'review-who');
    whoEl.appendChild(make('i', 'dot'));
    whoEl.appendChild(document.createTextNode(who));
    head.appendChild(whoEl);
    var sc = make('span', 'review-score');
    sc.textContent = score === null || score === undefined ? '—' : '★ ' + fmtScore1(score);
    if (score !== null && score !== undefined) sc.appendChild(make('small', '', '/ 10'));
    head.appendChild(sc);
    sec.appendChild(head);
    var p = make('p', 'review-text' + (text ? '' : ' none'), text || ('아직 ' + who + ' 감상평이 없어요.'));
    sec.appendChild(p);
    return sec;
  }

  function handleDeleteMovie(m) {
    if (!window.confirm('"' + m.title + '" 상영 기록을 삭제할까요?\n삭제하면 되돌릴 수 없어요.')) return;
    store.deleteMovie(m.id).then(function () {
      closeModal('detail');
      toast('상영 기록을 삭제했어요');
    }).catch(function (e) {
      toast(writeErrorMessage(e));
    });
  }

  /* ───────────── 모달 열기/닫기 ───────────── */
  function openModal(name) {
    var map = { detail: 'detailWrap', editor: 'editorWrap', wish: 'wishWrap' };
    var wrap = $(map[name]);
    if (!wrap) return;
    wrap.hidden = false;
    document.body.style.overflow = 'hidden';
    /* 상세 티켓은 .ticket이 스크롤 컨테이너라 포커스를 거기로 옮긴다 — 키보드 PageDown/화살표로도 긴 감상평을 내릴 수 있게 */
    var modal = wrap.querySelector('.ticket') || wrap.querySelector('.modal');
    if (modal) setTimeout(function () { try { modal.focus({ preventScroll: true }); } catch (e) {} }, 30);
  }
  function closeModal(name) {
    var map = { detail: 'detailWrap', editor: 'editorWrap', wish: 'wishWrap' };
    var wrap = $(map[name]);
    if (!wrap) return;
    wrap.hidden = true;
    if ($('detailWrap').hidden && $('editorWrap').hidden && $('wishWrap').hidden) document.body.style.overflow = '';
    if (name === 'detail') state.detailId = null;
  }
  function closeAllModals() { closeModal('detail'); closeModal('editor'); closeModal('wish'); }

  /* ───────────── 편집 모달 ───────────── */
  function openEditor(movie) {
    state.editingId = movie ? movie.id : null;
    $('editorTitle').textContent = movie ? '상영 기록 수정' : '새 상영 기록';
    $('fTitle').value = movie ? movie.title : '';
    $('fDate').value = movie ? (movie.date || '') : todayStr();
    $('fDirectors').value = movie ? (movie.directors || []).join(', ') : '';
    $('fJaehee').value = (movie && movie.jaehee !== null && movie.jaehee !== undefined) ? movie.jaehee : '';
    $('fGogo').value = (movie && movie.gogo !== null && movie.gogo !== undefined) ? movie.gogo : '';
    $('fJaeheeReview').value = movie ? (movie.jaeheeReview || '') : '';
    $('fGogoReview').value = movie ? (movie.gogoReview || '') : '';
    $('fPoster').value = movie ? (movie.poster || '') : '';
    $('formError').hidden = true;
    $('formError').textContent = '';
    updateEditorPreview();
    openModal('editor');
    setTimeout(function () { try { $('fTitle').focus(); } catch (e) {} }, 60);
  }

  function editorDraft() {
    var title = $('fTitle').value.trim();
    var directors = $('fDirectors').value.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var date = $('fDate').value;
    var editing = state.editingId ? findMovie(state.editingId) : null;
    return {
      title: title, directors: directors, date: date,
      poster: $('fPoster').value.trim(),
      still: editing ? editing.still : ''
    };
  }

  function updateEditorPreview() {
    var box = $('editorPreview');
    box.innerHTML = '';
    var draft = editorDraft();
    var m = {
      title: draft.title || '영화 제목',
      directors: draft.directors,
      date: draft.date,
      poster: draft.poster,
      still: draft.still
    };
    box.appendChild(buildPosterBox(m, { noCta: true }));
  }

  function parseRatingInput(v) {
    var s = String(v || '').trim();
    if (s === '') return { ok: true, value: null };
    var n = Number(s);
    if (!isFinite(n) || n < 0 || n > 10) return { ok: false, value: null };
    return { ok: true, value: Math.round(n * 10) / 10 };
  }

  function submitMovieForm(ev) {
    ev.preventDefault();
    var err = $('formError');
    err.hidden = true;
    var title = $('fTitle').value.trim();
    if (!title) {
      err.textContent = '영화 제목을 입력해 주세요.';
      err.hidden = false;
      $('fTitle').focus();
      return;
    }
    var jr = parseRatingInput($('fJaehee').value);
    var gr = parseRatingInput($('fGogo').value);
    if (!jr.ok || !gr.ok) {
      err.textContent = '평점은 0에서 10 사이의 숫자로 입력해 주세요.';
      err.hidden = false;
      return;
    }
    var editing = state.editingId ? findMovie(state.editingId) : null;
    var data = {
      title: title,
      directors: $('fDirectors').value,
      date: $('fDate').value,
      jaehee: jr.value,
      gogo: gr.value,
      jaeheeReview: $('fJaeheeReview').value,
      gogoReview: $('fGogoReview').value,
      poster: $('fPoster').value.trim(),
      still: editing ? (editing.still || '') : ''
    };
    var saveBtn = $('editorSaveBtn');
    saveBtn.disabled = true;
    var p = editing ? store.updateMovie(editing.id, data) : store.addMovie(data);
    p.then(function () {
      saveBtn.disabled = false;
      closeModal('editor');
      toast(editing ? '상영 기록을 고쳤어요' : '새 상영 기록을 추가했어요');
    }).catch(function (e) {
      saveBtn.disabled = false;
      err.textContent = writeErrorMessage(e);
      err.hidden = false;
    });
  }

  function writeErrorMessage(e) {
    var code = (e && e.code) || '';
    if (code === 'permission-denied') return '권한이 없어요. Google 로그인 상태를 확인한 뒤 다시 시도해 주세요.';
    if (code === 'auth-required' || code === 'not-admin') return 'Google 로그인 후에만 저장할 수 있어요.';
    if (code === 'not-ready') return '아직 연결 중이에요. 잠시 후 다시 시도해 주세요.';
    if (code === 'unavailable') return '인터넷 연결이 불안정해요. 잠시 후 다시 시도해 주세요.';
    return '저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
  }

  /* ───────────── 보고 싶은 영화 추가 ───────────── */
  function openWishModal() {
    $('fWish').value = '';
    $('wishError').hidden = true;
    openModal('wish');
    setTimeout(function () { try { $('fWish').focus(); } catch (e) {} }, 60);
  }
  function submitWishForm(ev) {
    ev.preventDefault();
    var err = $('wishError');
    err.hidden = true;
    var text = $('fWish').value.trim();
    if (!text) {
      err.textContent = '영화 제목을 입력해 주세요.';
      err.hidden = false;
      return;
    }
    var dup = state.wishes.some(function (w) { return norm(w.text) === norm(text); });
    if (dup) {
      err.textContent = '이미 목록에 있는 영화예요.';
      err.hidden = false;
      return;
    }
    if (state.lastWishSubmitBusy) return;
    state.lastWishSubmitBusy = true;
    store.addWish(text).then(function () {
      state.lastWishSubmitBusy = false;
      closeModal('wish');
      toast('보고 싶은 영화에 추가했어요');
    }).catch(function (e) {
      state.lastWishSubmitBusy = false;
      err.textContent = writeErrorMessage(e);
      err.hidden = false;
    });
  }

  /* ───────────── 인증 · 연결 상태 UI ───────────── */
  function renderAuth() {
    var a = state.auth;
    var loginBtn = $('adminLoginBtn');
    var logoutBtn = $('adminLogoutBtn');
    var badge = $('adminBadge');
    var notice = $('authNotice');
    var noticeText = $('authNoticeText');

    loginBtn.disabled = !a.resolved || a.busy || !!a.user;
    loginBtn.textContent = a.busy ? '로그인 중…' : 'Google 로그인';
    logoutBtn.hidden = !a.user;
    badge.hidden = !a.user;
    if (a.user) badge.title = a.user.email || '';

    var showNotice = !!a.error && !state.noticeClosed;
    notice.hidden = !showNotice;
    if (showNotice) noticeText.textContent = a.error;

    var admin = !!a.user;
    $('addMovieBtn').hidden = !admin;
    $('addWishBtn').hidden = !admin;
  }

  function renderStatus() {
    var box = $('connState');
    var txt = $('connText');
    var s = state.status;
    box.setAttribute('data-state', s);
    if (s === 'idle' || s === 'connecting') txt.textContent = '극장 불을 켜는 중…';
    else if (s === 'live') txt.textContent = '실시간 동기화 중';
    else if (s === 'defaults') txt.textContent = '노션 스냅샷 표시 중 (연결됨)';
    else if (s === 'local') txt.textContent = '로컬 미리보기';
    else if (s === 'error') txt.textContent = '연결 오류 · 스냅샷 표시 중';
  }

  /* ───────────── 탭 ───────────── */
  function setTab(tab) {
    var changed = (state.tab !== tab);
    state.tab = tab;
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-tab') === tab;
      tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    ['archive', 'wishlist', 'stats'].forEach(function (t) {
      var panel = $('panel-' + t);
      if (panel) panel.hidden = (t !== tab);
    });
    if (tab === 'stats') renderStats();
    if (changed && window.scrollY > 0) {
      var tabsEl = document.querySelector('.tabs');
      var top = tabsEl ? (tabsEl.getBoundingClientRect().top + window.scrollY) : 0;
      if (window.scrollY > top + 4) window.scrollTo(0, Math.max(0, top - 6));
    }
  }

  /* ───────────── 이벤트 연결 ───────────── */
  function bindEvents() {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () { setTab(btn.getAttribute('data-tab')); });
      })(tabs[i]);
    }

    var sortBtns = document.querySelectorAll('.sort-btn');
    for (var j = 0; j < sortBtns.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          state.sort = btn.getAttribute('data-sort');
          for (var k = 0; k < sortBtns.length; k++) {
            var on = sortBtns[k] === btn;
            sortBtns[k].classList.toggle('is-on', on);
            sortBtns[k].setAttribute('aria-pressed', on ? 'true' : 'false');
          }
          renderArchive();
        });
      })(sortBtns[j]);
    }

    var search = $('searchInput');
    var searchTimer = null;
    search.addEventListener('input', function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        state.query = search.value;
        renderArchive();
      }, 110);
    });

    $('adminLoginBtn').addEventListener('click', function () {
      state.noticeClosed = false;
      store.signIn();
    });
    $('adminLogoutBtn').addEventListener('click', function () { store.signOut(); });
    $('noticeClose').addEventListener('click', function () {
      state.noticeClosed = true;
      $('authNotice').hidden = true;
    });

    $('addMovieBtn').addEventListener('click', function () { openEditor(null); });
    $('addWishBtn').addEventListener('click', function () { openWishModal(); });
    $('movieForm').addEventListener('submit', submitMovieForm);
    $('wishForm').addEventListener('submit', submitWishForm);
    $('editorCancelBtn').addEventListener('click', function () { closeModal('editor'); });

    ['fTitle', 'fDirectors', 'fDate', 'fPoster'].forEach(function (id) {
      $(id).addEventListener('input', updateEditorPreview);
      $(id).addEventListener('change', updateEditorPreview);
    });

    // data-close 버튼들
    var closers = document.querySelectorAll('[data-close]');
    for (var c = 0; c < closers.length; c++) {
      (function (el) {
        el.addEventListener('click', function () { closeModal(el.getAttribute('data-close')); });
      })(closers[c]);
    }

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        if (!$('detailWrap').hidden) closeModal('detail');
        if (!$('editorWrap').hidden) closeModal('editor');
        if (!$('wishWrap').hidden) closeModal('wish');
      }
      if ((ev.key === '/' || (ev.key === 'k' && (ev.metaKey || ev.ctrlKey))) && !isTypingTarget(ev.target)) {
        if (state.tab === 'archive') { ev.preventDefault(); search.focus(); }
      }
    });
  }

  function isTypingTarget(t) {
    if (!t) return false;
    var tag = String(t.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
  }

  /* ───────────── 시작 ───────────── */
  function init() {
    if (DEFAULTS.quote) $('quoteText').textContent = DEFAULTS.quote;
    bindEvents();
    setTab('archive');

    store.onData(function (data) {
      state.movies = data.movies;
      state.wishes = data.wishes;
      state.source = data.source;
      renderArchive();
      renderWishlist();
      if (state.tab === 'stats') renderStats();
      if (state.detailId) {
        // 상세 모달이 열려 있으면 최신 데이터로 다시 그리기 (수정 반영)
        var stillThere = findMovie(state.detailId);
        if (stillThere) openDetail(state.detailId); else closeModal('detail');
      }
    });
    store.onAuth(function (auth) {
      state.auth = auth;
      if (auth.error) state.noticeClosed = false;
      renderAuth();
      renderWishlist();
      if (state.detailId) {
        var m = findMovie(state.detailId);
        if (m) openDetail(state.detailId);
      }
    });
    store.onStatus(function (status) {
      state.status = status;
      renderStatus();
    });

    store.init();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
