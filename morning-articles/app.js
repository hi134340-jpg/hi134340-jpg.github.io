/* 아침 경제·출판 기사 — 독립 웹사이트 스크립트
 * 데이터: fetch('data/articles.json')  (없거나 실패하면 data/articles.fallback.js 스냅샷)
 * 읽음 표시(read_<id>)와 한 줄 메모(memo_<id>)는 이 브라우저의 localStorage에만 저장됩니다.
 */
(function () {
  'use strict';

  var DATA_URL = 'data/articles.json';
  var FALLBACK_URL = 'data/articles.fallback.js';
  var DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

  var currentFilter = 'all';
  var mergedDays = [];
  var allItems = [];
  var listEl, todayCountEl, totalCountEl, emptyEl, loadingEl, footEl;

  var memoTimers = new Map();
  var pendingMemos = new Set();
  var memoInputs = new Map();

  /* ── localStorage helpers ── */
  function lsGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* 저장 공간 없음 등 무시 */ }
  }
  function lsRemove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* 무시 */ }
  }

  function isRead(id) {
    return lsGet('read_' + id) === '1';
  }

  /* ── 날짜 도우미 ── */
  function pad2(n) { return String(n).padStart(2, '0'); }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function formatDay(dateStr) {
    var parts = dateStr.split('-').map(Number);
    var dt = new Date(parts[0], parts[1] - 1, parts[2]);
    var wd = ['일', '월', '화', '수', '목', '금', '토'][dt.getDay()];
    var base = parts[1] + '월 ' + parts[2] + '일 ' + wd + '요일';
    return parts[0] === new Date().getFullYear() ? base : parts[0] + '년 ' + base;
  }
  function formatUpdated(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getMonth() + 1 + '월 ' + d.getDate() + '일 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* ── 데이터 정규화 ── */
  function normalizeItem(raw, dateKey, idx) {
    if (!raw || typeof raw !== 'object') return null;
    var rawCategory = (typeof raw.category === 'string' && raw.category.trim()) ? raw.category.trim() : '기타';
    var terms = Array.isArray(raw.terms)
      ? raw.terms
          .filter(function (t) { return t && (t.term || t.desc); })
          .map(function (t) { return { term: String(t.term || ''), desc: String(t.desc || '') }; })
      : [];
    return {
      id: (typeof raw.id === 'string' && raw.id.trim()) ? raw.id.trim() : (dateKey + '-' + idx),
      category: rawCategory,
      title: String(raw.title || ''),
      press: String(raw.press || ''),
      date: dateKey,
      why: String(raw.why || ''),
      terms: terms,
      url: typeof raw.url === 'string' ? raw.url.trim() : ''
    };
  }

  function normalizeDay(arr, dateKey) {
    if (!Array.isArray(arr)) return [];
    return arr
      .map(function (it, i) { return normalizeItem(it, dateKey, i); })
      .filter(Boolean);
  }

  /* articles.json의 "days"는 { "YYYY-MM-DD": [기사, ...] } 형태.
     [{ date, items }] 배열 형태도 받아 줍니다. */
  function buildDaysFromDoc(doc) {
    var map = {};
    var src = doc && doc.days;
    if (Array.isArray(src)) {
      src.forEach(function (d) {
        if (!d || typeof d.date !== 'string' || !DAY_KEY_RE.test(d.date)) return;
        var items = Array.isArray(d.items) ? d.items : d.articles;
        map[d.date] = normalizeDay(items, d.date);
      });
    } else if (src && typeof src === 'object') {
      Object.keys(src).forEach(function (date) {
        if (!DAY_KEY_RE.test(date)) return;
        map[date] = normalizeDay(src[date], date);
      });
    }
    var dates = Object.keys(map).sort(function (a, b) { return b.localeCompare(a); });
    return dates.map(function (date) { return { date: date, items: map[date] }; });
  }

  function loadArticles() {
    return fetch(DATA_URL, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  function loadFallback() {
    return new Promise(function (resolve, reject) {
      if (window.__ARTICLES_FALLBACK__) { resolve(window.__ARTICLES_FALLBACK__); return; }
      var s = document.createElement('script');
      s.src = FALLBACK_URL;
      s.onload = function () {
        if (window.__ARTICLES_FALLBACK__) resolve(window.__ARTICLES_FALLBACK__);
        else reject(new Error('fallback empty'));
      };
      s.onerror = function () { reject(new Error('fallback load failed')); };
      document.head.appendChild(s);
    });
  }

  function visibleItems(items) {
    if (currentFilter === 'all') return items;
    if (currentFilter === 'unread') {
      return items.filter(function (it) { return !isRead(it.id); });
    }
    return items.filter(function (it) { return it.category === currentFilter; });
  }

  /* ── 카운트 ── */
  function updateCounts() {
    var today = todayStr();
    var todayRead = 0;
    allItems.forEach(function (it) {
      if (it.date === today && isRead(it.id)) todayRead++;
    });
    todayCountEl.textContent = String(todayRead);
    totalCountEl.textContent = String(allItems.length);
  }

  /* ── 메모 ── */
  function commitMemo(id) {
    var input = memoInputs.get(id);
    pendingMemos.delete(id);
    if (!input) return;
    var value = input.value;
    if (value.trim() === '') lsRemove('memo_' + id);
    else lsSet('memo_' + id, value);
  }
  function flushPendingMemos() {
    Array.from(pendingMemos).forEach(function (id) {
      var t = memoTimers.get(id);
      if (t) { clearTimeout(t); memoTimers.delete(id); }
      commitMemo(id);
    });
  }

  /* ── 아이콘 ── */
  function svgIcon(name) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'glyph');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(NS, 'use');
    use.setAttribute('href', '#glyph-' + name);
    svg.appendChild(use);
    return svg;
  }

  /* ── 읽음 상태 ── */
  function applyReadButton(btn, read) {
    btn.classList.toggle('key', read);
    btn.classList.toggle('fill', !read);
    btn.setAttribute('aria-pressed', read ? 'true' : 'false');
    btn.textContent = '';
    btn.appendChild(svgIcon(read ? 'check-circle' : 'circle'));
    btn.appendChild(document.createTextNode(read ? '읽음' : '읽기 완료'));
  }

  function applyReadState(card, read) {
    card.classList.toggle('is-read', read);
    var btn = card.querySelector('.read-btn');
    if (btn) applyReadButton(btn, read);
  }

  function toggleRead(id) {
    flushPendingMemos();
    var next = !isRead(id);
    if (next) lsSet('read_' + id, '1');
    else lsRemove('read_' + id);
    updateCounts();

    var target = null;
    var cards = listEl.querySelectorAll('.card');
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].dataset.id === id) { target = cards[i]; break; }
    }
    if (!target) return;

    applyReadState(target, next);

    if (currentFilter === 'unread' && next) {
      var group = target.closest('.day');
      target.remove();
      if (group && !group.querySelector('.card')) group.remove();
      if (!listEl.querySelector('.card')) showEmpty();
    }
  }

  /* ── 카드 만들기 ── */
  function buildCard(it) {
    var card = document.createElement('article');
    card.className = 'card' + (isRead(it.id) ? ' is-read' : '');
    card.dataset.id = it.id;

    // 메타: 카테고리 · 언론사
    var meta = document.createElement('div');
    meta.className = 'meta';

    var cat = document.createElement('span');
    cat.className = 'cat';
    var dot = document.createElement('span');
    dot.className = 'cat-dot ' + (it.category === '경제' ? 'econ' : it.category === '출판' ? 'pub' : 'etc');
    dot.setAttribute('aria-hidden', 'true');
    cat.appendChild(dot);
    cat.appendChild(document.createTextNode(it.category));
    meta.appendChild(cat);

    if (it.press) {
      var sep = document.createElement('span');
      sep.className = 'sep';
      sep.setAttribute('aria-hidden', 'true');
      sep.textContent = '·';
      meta.appendChild(sep);
      var press = document.createElement('span');
      press.className = 'press';
      press.textContent = it.press;
      meta.appendChild(press);
    }
    card.appendChild(meta);

    // 제목
    var title = document.createElement('h3');
    title.className = 'title';
    title.textContent = it.title;
    card.appendChild(title);

    // 왜 골랐는지
    if (it.why) {
      var why = document.createElement('p');
      why.className = 'why';
      var label = document.createElement('span');
      label.className = 'why-label';
      label.textContent = '왜 골랐는지';
      why.appendChild(label);
      why.appendChild(document.createTextNode(it.why));
      card.appendChild(why);
    }

    // 어려운 개념 풀이
    if (it.terms && it.terms.length) {
      var terms = document.createElement('div');
      terms.className = 'terms';
      it.terms.forEach(function (t) {
        var row = document.createElement('div');
        row.className = 'term';
        if (t.term) {
          var name = document.createElement('span');
          name.className = 'term-name';
          name.textContent = t.term;
          row.appendChild(name);
        }
        if (t.desc) {
          var desc = document.createElement('span');
          desc.className = 'term-desc';
          desc.textContent = t.desc;
          row.appendChild(desc);
        }
        terms.appendChild(row);
      });
      card.appendChild(terms);
    }

    // 원문 보기 + 읽기 완료
    var actions = document.createElement('div');
    actions.className = 'actions';

    if (it.url) {
      var link = document.createElement('a');
      link.className = 'btn fill link-btn';
      link.href = it.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.appendChild(document.createTextNode('원문 보기'));
      link.appendChild(svgIcon('link'));
      actions.appendChild(link);
    }

    var readBtn = document.createElement('button');
    readBtn.type = 'button';
    readBtn.className = 'btn read-btn';
    readBtn.dataset.readId = it.id;
    applyReadButton(readBtn, isRead(it.id));
    readBtn.addEventListener('click', function () { toggleRead(it.id); });
    actions.appendChild(readBtn);

    card.appendChild(actions);

    // 한 줄 메모
    var memo = document.createElement('input');
    memo.type = 'text';
    memo.className = 'memo';
    memo.placeholder = '한 줄 메모';
    memo.setAttribute('aria-label', (it.title || '기사') + ' 한 줄 메모');
    memo.setAttribute('autocomplete', 'off');
    memo.setAttribute('enterkeyhint', 'done');
    memo.value = lsGet('memo_' + it.id) || '';

    memoInputs.set(it.id, memo);
    memo.addEventListener('input', function () {
      pendingMemos.add(it.id);
      var prev = memoTimers.get(it.id);
      if (prev) clearTimeout(prev);
      memoTimers.set(it.id, setTimeout(function () {
        memoTimers.delete(it.id);
        commitMemo(it.id);
      }, 400));
    });
    memo.addEventListener('blur', function () {
      if (!pendingMemos.has(it.id)) return;
      var prev = memoTimers.get(it.id);
      if (prev) { clearTimeout(prev); memoTimers.delete(it.id); }
      commitMemo(it.id);
    });
    card.appendChild(memo);

    return card;
  }

  /* ── 빈 상태 ── */
  function showEmpty() {
    var msg = '표시할 기사가 없어요.';
    if (currentFilter === 'unread') msg = '안 읽은 기사가 없어요.';
    else if (currentFilter === '경제') msg = '경제 기사가 없어요.';
    else if (currentFilter === '출판') msg = '출판 기사가 없어요.';
    else if (currentFilter === 'all') msg = '아직 올라온 기사가 없어요.';
    emptyEl.textContent = msg;
    emptyEl.hidden = false;
  }

  /* ── 렌더링 ── */
  function render() {
    listEl.textContent = '';
    memoInputs.clear();

    var shown = 0;
    var today = todayStr();

    mergedDays.forEach(function (day) {
      var items = visibleItems(day.items);
      if (!items.length) return;

      var section = document.createElement('section');
      section.className = 'day';

      var heading = document.createElement('h2');
      heading.className = 'day-title';
      heading.textContent = formatDay(day.date) + (day.date === today ? ' · 오늘' : '');
      section.appendChild(heading);

      var cards = document.createElement('div');
      cards.className = 'cards';
      items.forEach(function (it) {
        cards.appendChild(buildCard(it));
        shown++;
      });
      section.appendChild(cards);
      listEl.appendChild(section);
    });

    if (shown === 0) showEmpty();
    else emptyEl.hidden = true;
  }

  /* ── 푸터 (마지막 업데이트) ── */
  function renderFoot(updated) {
    var when = formatUpdated(updated);
    if (!when) { footEl.hidden = true; return; }
    footEl.textContent = '마지막 업데이트 ' + when + ' · 매일 아침 8시 반에 새 기사 2편이 올라와요';
    footEl.hidden = false;
  }

  /* ── 필터 ── */
  function initFilters() {
    var chips = Array.prototype.slice.call(document.querySelectorAll('.chip'));
    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        var next = chip.dataset.filter;
        if (!next || next === currentFilter) return;
        flushPendingMemos();
        currentFilter = next;
        chips.forEach(function (c) {
          var on = c.dataset.filter === currentFilter;
          c.classList.toggle('key', on);
          c.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        render();
      });
    });
  }

  /* ── 데이터 적용 ── */
  function applyData(doc) {
    var days = buildDaysFromDoc(doc);
    if (!days.length) throw new Error('no articles');

    mergedDays = days;
    allItems = [];
    mergedDays.forEach(function (day) {
      day.items.forEach(function (it) { allItems.push(it); });
    });

    updateCounts();
    render();
    renderFoot(doc && doc.updated);
    loadingEl.hidden = true;
  }

  function showLoadError() {
    loadingEl.hidden = true;
    emptyEl.textContent = '기사를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.';
    emptyEl.hidden = false;
  }

  function init() {
    listEl = document.getElementById('list');
    todayCountEl = document.getElementById('todayCount');
    totalCountEl = document.getElementById('totalCount');
    emptyEl = document.getElementById('empty');
    loadingEl = document.getElementById('loading');
    footEl = document.getElementById('foot');

    initFilters();

    loadArticles()
      .then(function (doc) { applyData(doc); })
      .catch(function () {
        // 서버 없이(file://) 열었거나 JSON을 못 읽은 경우: 오프라인 스냅샷으로 보여 줍니다.
        return loadFallback().then(function (doc) { applyData(doc); });
      })
      .catch(showLoadError);

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flushPendingMemos();
    });
    window.addEventListener('pagehide', flushPendingMemos);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
