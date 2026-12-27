/* 2027 만다라트 — 앱 스크립트
 * - 보드(3×3) · 영역 상세(3×3) · 전체(9×9) 세 가지 보기
 * - PC(980px 이상)에서는 보드와 영역 상세가 좌우로 나란히 열립니다.
 * - 적은 내용은 저장소 레이어(store.js)를 통해 localStorage에, Firebase 설정이 있으면 Firestore에도 저장됩니다.
 */
(function () {
  'use strict';

  var D = window.MANDALART_DEFAULTS;
  var AREAS = D.AREAS;
  var ROOT_DEFAULT = D.ROOT_DEFAULT;
  var POS = D.POS;

  var IDS = [];
  var DEFAULTS = {};

  DEFAULTS.root = ROOT_DEFAULT;
  IDS.push('root');
  AREAS.forEach(function (a, i) {
    var aid = 'a' + (i + 1);
    DEFAULTS[aid] = a.g;
    IDS.push(aid);
    a.s.forEach(function (t, j) {
      var sid = aid + '_' + (j + 1);
      DEFAULTS[sid] = t;
      IDS.push(sid);
    });
  });

  var TOTAL = IDS.length;           /* 73칸 (핵심 1 + 영역 8 + 실천 항목 64) */
  var LAST_AREA = AREAS.length - 1;

  var areaOfId = {};
  AREAS.forEach(function (a, i) {
    areaOfId['a' + (i + 1)] = i;
    for (var j = 1; j <= 8; j++) areaOfId['a' + (i + 1) + '_' + j] = i;
  });

  var TXT = {};
  var DONE = {};

  /* ── 저장소 (localStorage 기본 + Firestore 확장 준비) ── */
  var store = window.MandalartStore.create({
    firebaseConfig: window.FIREBASE_CONFIG || null,
    syncOptions: window.MANDALART_SYNC || {}
  });

  /* ── DOM ── */
  var boardGrid = document.getElementById('boardGrid');
  var detailGrid = document.getElementById('detailGrid');
  var fullGrid = document.getElementById('fullGrid');
  var detailTitle = document.getElementById('detailTitle');
  var boardPane = document.getElementById('boardPane');
  var detailPane = document.getElementById('detailPane');
  var viewFull = document.getElementById('full');
  var toggleBtn = document.getElementById('toggleBtn');
  var backBtn = document.getElementById('backBtn');
  var addrPath = document.getElementById('addrPath');
  var sbDone = document.getElementById('sbDone');
  var sbSync = document.getElementById('sbSync');
  var rateEl = document.getElementById('rate');
  var barEl = document.getElementById('bar');
  var countsEl = document.getElementById('counts');
  var gaugeBadge = document.getElementById('gaugeBadge');
  var syncStateEl = document.getElementById('syncState');
  var syncDotEl = document.getElementById('syncDot');

  var DESKTOP_MQ = (window.matchMedia ? window.matchMedia('(min-width: 980px)') : { matches: false });
  function isDesktop() { return !!DESKTOP_MQ.matches; }

  var view = 'board';            /* board | detail | full */
  var curArea = 0;
  var preFull = { view: 'board', area: 0 };

  /* ── 저장된 값 읽기 ── */
  function readAll() {
    for (var k = 0; k < IDS.length; k++) {
      var id = IDS[k];
      var v = store.get('cell_' + id);
      TXT[id] = (v === null) ? DEFAULTS[id] : v;
      DONE[id] = (store.get('done_' + id) === '1');
    }
  }

  function saveText(id, text) {
    if (TXT[id] === text) return;
    TXT[id] = text;
    store.set('cell_' + id, text);
  }
  function saveDone(id, val) {
    DONE[id] = val;
    store.set('done_' + id, val ? '1' : '0');
  }

  /* ── 한 칸 만들기 ── */
  function makeCell(id, opt) {
    opt = opt || {};
    var el = document.createElement('div');
    el.className = 'cell' + (DONE[id] ? ' done' : '') + (opt.cls ? ' ' + opt.cls : '');
    el.setAttribute('data-id', id);

    var dot = document.createElement('button');
    dot.setAttribute('type', 'button');
    dot.className = 'dot';
    dot.setAttribute('aria-label', '달성 표시');
    dot.setAttribute('aria-pressed', DONE[id] ? 'true' : 'false');
    dot.addEventListener('click', function (ev) {
      ev.stopPropagation();
      saveDone(id, !DONE[id]);
      el.classList.toggle('done', DONE[id]);
      dot.setAttribute('aria-pressed', DONE[id] ? 'true' : 'false');
      afterChange();
    });
    el.appendChild(dot);

    if (opt.emblem || opt.label) {
      var top = document.createElement('div');
      top.className = 'tile-top';
      if (opt.emblem) {
        var em = document.createElement('span');
        em.className = 'emblem';
        em.textContent = opt.emblem;
        top.appendChild(em);
      }
      if (opt.label) {
        var lb = document.createElement('span');
        lb.className = 'label';
        lb.textContent = opt.label;
        top.appendChild(lb);
      }
      el.appendChild(top);
    }

    var txt = document.createElement('div');
    txt.className = 'txt';
    txt.setAttribute('data-ph', opt.ph || '내용 적기');
    txt.textContent = TXT[id] || '';
    el.appendChild(txt);

    if (opt.editable !== false) {
      txt.setAttribute('contenteditable', 'true');
      txt.setAttribute('spellcheck', 'false');
      txt.setAttribute('enterkeyhint', 'done');
      txt.addEventListener('focus', function () { el.classList.add('editing'); });
      txt.addEventListener('blur', function () {
        el.classList.remove('editing');
        var v = (txt.innerText || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        txt.textContent = v;
        saveText(id, v);
        afterChange();
      });
      txt.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); txt.blur(); }
        else if (ev.key === 'Escape') { txt.textContent = TXT[id]; txt.blur(); }
      });
      txt.addEventListener('paste', function (ev) {
        ev.preventDefault();
        var clip = (ev.clipboardData || window.clipboardData);
        var t = clip ? clip.getData('text') : '';
        document.execCommand('insertText', false, t.replace(/\s+/g, ' '));
      });
    }
    return el;
  }

  /* ── 영역 타일 (보드) ── */
  function makeTile(i) {
    var a = AREAS[i];
    var id = 'a' + (i + 1);
    var el = document.createElement('div');
    el.className = 'cell' + (DONE[id] ? ' done' : '') + (i === curArea ? ' current' : '');
    el.setAttribute('data-id', id);
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', a.n + ' 세부 열기');

    var dot = document.createElement('button');
    dot.setAttribute('type', 'button');
    dot.className = 'dot';
    dot.setAttribute('aria-label', a.n + ' 영역 달성');
    dot.setAttribute('aria-pressed', DONE[id] ? 'true' : 'false');
    dot.addEventListener('click', function (ev) {
      ev.stopPropagation();
      saveDone(id, !DONE[id]);
      el.classList.toggle('done', DONE[id]);
      dot.setAttribute('aria-pressed', DONE[id] ? 'true' : 'false');
      afterChange();
    });
    el.appendChild(dot);

    var top = document.createElement('div');
    top.className = 'tile-top';
    var em = document.createElement('span');
    em.className = 'emblem';
    em.textContent = a.e;
    var lb = document.createElement('span');
    lb.className = 'label';
    lb.textContent = a.n;
    top.appendChild(em);
    top.appendChild(lb);
    el.appendChild(top);

    var txt = document.createElement('div');
    txt.className = 'txt';
    txt.textContent = TXT[id];
    el.appendChild(txt);

    var counter = document.createElement('span');
    counter.className = 'counter';
    counter.setAttribute('data-counter', id);
    el.appendChild(counter);

    var mini = document.createElement('div');
    mini.className = 'mini';
    var fill = document.createElement('i');
    fill.setAttribute('data-fill', id);
    mini.appendChild(fill);
    el.appendChild(mini);

    function open() { openArea(i); }
    el.addEventListener('click', open);
    el.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); }
    });
    return el;
  }

  function makeCore() {
    var el = document.createElement('div');
    el.className = 'cell core' + (DONE.root ? ' done' : '');
    el.setAttribute('data-id', 'root');

    var dot = document.createElement('button');
    dot.setAttribute('type', 'button');
    dot.className = 'dot';
    dot.setAttribute('aria-label', '핵심 목표 달성');
    dot.setAttribute('aria-pressed', DONE.root ? 'true' : 'false');
    dot.addEventListener('click', function (ev) {
      ev.stopPropagation();
      saveDone('root', !DONE.root);
      el.classList.toggle('done', DONE.root);
      dot.setAttribute('aria-pressed', DONE.root ? 'true' : 'false');
      afterChange();
    });
    el.appendChild(dot);

    var lb = document.createElement('div');
    lb.className = 'label';
    lb.textContent = '2027 핵심 목표';
    el.appendChild(lb);

    var txt = document.createElement('div');
    txt.className = 'txt';
    txt.setAttribute('data-ph', '한 줄로 적어 보기');
    txt.setAttribute('contenteditable', 'true');
    txt.setAttribute('spellcheck', 'false');
    txt.setAttribute('enterkeyhint', 'done');
    txt.textContent = TXT.root;
    txt.addEventListener('focus', function () { el.classList.add('editing'); });
    txt.addEventListener('blur', function () {
      el.classList.remove('editing');
      var v = (txt.innerText || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      txt.textContent = v;
      saveText('root', v);
      afterChange();
    });
    txt.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); txt.blur(); }
      else if (ev.key === 'Escape') { txt.textContent = TXT.root; txt.blur(); }
    });
    txt.addEventListener('paste', function (ev) {
      ev.preventDefault();
      var clip = (ev.clipboardData || window.clipboardData);
      var t = clip ? clip.getData('text') : '';
      document.execCommand('insertText', false, t.replace(/\s+/g, ' '));
    });
    el.appendChild(txt);
    return el;
  }

  /* ── 보드 (3×3) ── */
  function renderBoard() {
    boardGrid.textContent = '';
    var posArea = [];
    POS.forEach(function (p, i) { posArea[p] = i; });
    for (var p = 0; p < 9; p++) {
      if (p === 4) boardGrid.appendChild(makeCore());
      else boardGrid.appendChild(makeTile(posArea[p]));
    }
  }

  /* ── 영역 상세 (3×3) ── */
  function renderDetail(i) {
    var a = AREAS[i];
    detailTitle.textContent = '';
    var em = document.createElement('span');
    em.className = 'emblem';
    em.textContent = a.e;
    detailTitle.appendChild(em);
    detailTitle.appendChild(document.createTextNode(a.n));
    detailPane.setAttribute('aria-label', a.n + ' 영역 상세');

    detailGrid.textContent = '';
    var posSub = [];
    POS.forEach(function (p, j) { posSub[p] = j; });

    var aid = 'a' + (i + 1);
    for (var p = 0; p < 9; p++) {
      if (p === 4) {
        detailGrid.appendChild(makeCell(aid, { cls: 'hub', emblem: a.e, label: a.n, ph: '이 영역의 목표' }));
      } else {
        var j = posSub[p];
        detailGrid.appendChild(makeCell(aid + '_' + (j + 1), { ph: '실천 항목 적기' }));
      }
    }
  }

  /* ── 9×9 전체 ── */
  function renderFull() {
    fullGrid.textContent = '';
    var areaOfBlock = [];
    POS.forEach(function (p, i) { areaOfBlock[p] = i; });
    var subOfPos = [];
    POS.forEach(function (p, j) { subOfPos[p] = j; });

    for (var b = 0; b < 9; b++) {
      for (var c = 0; c < 9; c++) {
        var id, kind;
        if (b === 4 && c === 4) { id = 'root'; kind = 'root'; }
        else if (b === 4) {
          var ai = subOfPos[c];
          id = 'a' + (ai + 1);
          kind = 'hub';
        } else {
          var aj = areaOfBlock[b];
          if (c === 4) { id = 'a' + (aj + 1); kind = 'hub'; }
          else { id = 'a' + (aj + 1) + '_' + (subOfPos[c] + 1); kind = 'sub'; }
        }
        var el = document.createElement('div');
        el.className = 'mcell' + (DONE[id] ? ' done' : '');
        if (kind === 'root') el.classList.add('root');
        if (kind === 'hub') el.classList.add('hub');
        el.setAttribute('data-id', id);
        el.setAttribute('role', 'button');
        el.setAttribute('tabindex', '0');
        el.setAttribute('aria-label', (kind === 'hub' ? AREAS[areaOfId[id]].n : TXT[id]) || '빈 칸');
        var t = document.createElement('span');
        t.className = 'mtxt';
        t.textContent = kind === 'hub' ? AREAS[areaOfId[id]].n : (TXT[id] || '');
        el.appendChild(t);
        (function (cellId) {
          el.addEventListener('click', function () { jumpTo(cellId); });
          el.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); jumpTo(cellId); }
          });
        })(id);
        fullGrid.appendChild(el);
      }
    }
  }

  function placeCaret(el) {
    try {
      var r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      var s = window.getSelection();
      s.removeAllRanges();
      s.addRange(r);
    } catch (e) {}
  }

  function jumpTo(id) {
    if (id === 'root') {
      navigate('board', curArea, { focusId: 'root', scrollTop: true });
      return;
    }
    openArea(areaOfId[id], id);
  }

  function clampArea(n) {
    n = Number(n);
    if (!isFinite(n) || n < 0) n = 0;
    if (n > LAST_AREA) n = LAST_AREA;
    return Math.floor(n);
  }

  function hashFor(v, area) {
    if (v === 'full') return '#/all';
    if (v === 'detail') return '#/area/' + (clampArea(area) + 1);
    return '#/board';
  }

  function parseHash() {
    var h = String(window.location.hash || '').replace(/^#\/?/, '');
    if (h === 'all') return { view: 'full', area: curArea };
    var m = /^area\/([1-8])$/.exec(h);
    if (m) return { view: 'detail', area: Number(m[1]) - 1 };
    return { view: 'board', area: curArea };
  }

  function navigate(nextView, nextArea, opts) {
    var state = { view: nextView, area: clampArea(nextArea) };
    var hash = hashFor(state.view, state.area);
    if (window.location.hash !== hash) {
      try {
        window.history.pushState(state, '', hash);
      } catch (e) {
        window.location.hash = hash;
        return; /* hashchange가 이어서 applyView를 부릅니다 */
      }
    }
    applyView(state, opts);
  }

  function openArea(i, focusId) {
    navigate('detail', i, { focusId: focusId, scrollTop: true });
  }

  function applyView(next, opts) {
    view = next.view;
    curArea = clampArea(next.area);
    document.body.setAttribute('data-view', view);

    toggleBtn.textContent = (view === 'full') ? '영역 보기' : '9×9 전체';
    toggleBtn.setAttribute('aria-label', (view === 'full') ? '영역 보기로 돌아가기' : '9×9 전체 그리드 보기');

    var canBack = (view === 'detail' && !isDesktop());
    backBtn.disabled = !canBack;
    backBtn.classList.toggle('dim', !canBack);
    backBtn.hidden = isDesktop();

    if (view === 'full') addrPath.textContent = '/2027-mandalart/all';
    else if (view === 'detail') addrPath.textContent = '/2027-mandalart/a' + (curArea + 1);
    else addrPath.textContent = '/2027-mandalart';

    if (view === 'full') {
      renderFull();
    } else {
      renderDetail(curArea);
      renderBoard();
      updateCounters();
    }
    updateProgress();

    if (opts && opts.focusId) {
      (function (fid) {
        window.requestAnimationFrame(function () {
          var sel = '[data-id="' + fid + '"] .txt';
          var t = detailGrid.querySelector(sel) || boardGrid.querySelector(sel);
          if (t && t.isContentEditable) { t.focus(); placeCaret(t); }
        });
      })(opts.focusId);
    }
    if (opts && opts.scrollTop) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ── 진행률 ── */
  function updateProgress() {
    var done = 0;
    for (var k = 0; k < IDS.length; k++) if (DONE[IDS[k]]) done++;
    var pct = Math.round(done / TOTAL * 100);
    rateEl.textContent = pct + '%';
    barEl.style.width = pct + '%';
    countsEl.textContent = '완료 ' + done + ' / ' + TOTAL + '칸';
    if (sbDone) sbDone.textContent = '완료 ' + done + ' / ' + TOTAL;
  }

  function updateCounters() {
    AREAS.forEach(function (a, i) {
      var aid = 'a' + (i + 1);
      var n = 0;
      for (var j = 1; j <= 8; j++) if (DONE[aid + '_' + j]) n++;
      var c = boardGrid.querySelector('[data-counter="' + aid + '"]');
      var f = boardGrid.querySelector('[data-fill="' + aid + '"]');
      if (c) c.textContent = n + '/8';
      if (f) f.style.width = (n / 8 * 100) + '%';
    });
  }

  function afterChange() {
    updateProgress();
    if (view === 'full') renderFull();
    else updateCounters();
  }

  /* ── 다른 기기·다른 탭에서 바뀐 값 화면에 반영 ── */
  function syncTextInDOM(id, text) {
    var texts = document.querySelectorAll('.cell[data-id="' + id + '"] .txt');
    for (var i = 0; i < texts.length; i++) {
      var el = texts[i];
      if (document.activeElement === el) continue; /* 입력 중인 칸은 건드리지 않는다 */
      if (el.textContent !== text) el.textContent = text;
    }
    var mcs = document.querySelectorAll('.mcell[data-id="' + id + '"]');
    for (var j = 0; j < mcs.length; j++) {
      if (mcs[j].classList.contains('hub')) continue; /* 허브 칸은 영역 이름을 보여 줌 */
      var mt = mcs[j].querySelector('.mtxt');
      if (mt && mt.textContent !== text) mt.textContent = text;
    }
  }

  function syncDoneInDOM(id, done) {
    var cells = document.querySelectorAll('.cell[data-id="' + id + '"], .mcell[data-id="' + id + '"]');
    for (var i = 0; i < cells.length; i++) {
      cells[i].classList.toggle('done', done);
      var dot = cells[i].querySelector('.dot');
      if (dot) dot.setAttribute('aria-pressed', done ? 'true' : 'false');
    }
    updateProgress();
    if (view !== 'full') updateCounters();
  }

  function handleStoreChange(ev) {
    if (!ev || ev.source === 'local') return;
    var key = ev.key;
    if (key.indexOf('cell_') === 0) {
      var id = key.slice(5);
      if (!Object.prototype.hasOwnProperty.call(DEFAULTS, id)) return;
      var next = (ev.value === null) ? DEFAULTS[id] : ev.value;
      TXT[id] = next;
      syncTextInDOM(id, next);
    } else if (key.indexOf('done_') === 0) {
      var did = key.slice(5);
      if (!Object.prototype.hasOwnProperty.call(DEFAULTS, did)) return;
      DONE[did] = (ev.value === '1');
      syncDoneInDOM(did, DONE[did]);
    }
    flashExternal(ev.source);
  }

  /* ── 동기화 상태 표시 ── */
  var STATUS_UI = {
    local: { menu: '자동 저장 켜짐', sb: '이 기기 저장', led: '' },
    connecting: { menu: '동기화 연결 중…', sb: '연결 중…', led: 'wait' },
    synced: { menu: '실시간 동기화 켜짐', sb: '실시간 동기화', led: 'on' },
    error: { menu: '이 기기에 저장 · 동기화 오류', sb: '동기화 오류', led: 'err' }
  };
  var flashTimer = null;

  function applyStatus(status) {
    var ui = STATUS_UI[status] || STATUS_UI.local;
    if (syncStateEl) syncStateEl.textContent = ui.menu;
    if (syncDotEl) syncDotEl.className = 'ledot' + (ui.led ? ' ' + ui.led : '');
    if (sbSync && !flashTimer) sbSync.textContent = ui.sb;
  }

  function flashExternal(source) {
    if (!sbSync) return;
    if (flashTimer) clearTimeout(flashTimer);
    sbSync.textContent = (source === 'tab') ? '다른 탭에서 반영됨' : '다른 기기에서 반영됨';
    sbSync.classList.add('flash');
    flashTimer = setTimeout(function () {
      flashTimer = null;
      sbSync.classList.remove('flash');
      applyStatus(store.getStatus());
    }, 2400);
  }

  /* ── 이벤트 ── */
  toggleBtn.addEventListener('click', function () {
    if (view === 'full') {
      var backView = (preFull && preFull.view !== 'full') ? preFull.view : 'board';
      navigate(backView, curArea, { scrollTop: true });
    } else {
      preFull = { view: view, area: curArea };
      navigate('full', curArea, { scrollTop: true });
    }
  });

  backBtn.addEventListener('click', function () {
    if (view !== 'detail' || isDesktop()) return;
    navigate('board', curArea, { scrollTop: true });
  });

  window.addEventListener('popstate', function () { applyView(parseHash()); });
  window.addEventListener('hashchange', function () { applyView(parseHash()); });

  function onMqChange() { applyView({ view: view, area: curArea }); }
  if (DESKTOP_MQ.addEventListener) DESKTOP_MQ.addEventListener('change', onMqChange);
  else if (DESKTOP_MQ.addListener) DESKTOP_MQ.addListener(onMqChange);

  /* ── 시작 ── */
  readAll();
  if (gaugeBadge) gaugeBadge.textContent = TOTAL + '칸';
  store.onStatus(applyStatus);
  store.subscribe(handleStoreChange);
  store.init();
  applyView(parseHash());
})();
