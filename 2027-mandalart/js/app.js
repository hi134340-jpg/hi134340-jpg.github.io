/* 2027 만다라트 — 앱 스크립트
 * - 기본 화면: 9×9 전체 만다라트 (가운데 핵심 블록 + 주변 8개 영역 블록 = 81칸)
 * - 보조 탭: 3×3 영역 보기 (보드 → 영역 상세)
 * - 칸을 누르면 글래스 시트/팝업에서 내용 수정 · 달성 체크
 * - 구글 로그인(hi134340@gmail.com 전용)으로 잠금이 풀린 뒤 Firestore 실시간 동기화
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

  /* 3×3 보드 위치 ↔ 영역 인덱스 */
  var posArea = [];    /* board position -> area index */
  var posSub = [];     /* cell position -> detail index (0-based) */
  POS.forEach(function (p, i) { posArea[p] = i; posSub[p] = i; });
  var areaOfId = {};
  AREAS.forEach(function (a, i) {
    areaOfId['a' + (i + 1)] = i;
  });

  var TXT = {};
  var DONE = {};

  /* ── 저장소 (구글 로그인 잠금 + Firestore 실시간 동기화) ── */
  var store = window.MandalartStore.create({
    firebaseConfig: window.FIREBASE_CONFIG || null,
    syncOptions: window.MANDALART_SYNC || {}
  });

  /* ── DOM ── */
  var lockScreen = document.getElementById('lockScreen');
  var appEl = document.getElementById('app');
  var googleBtn = document.getElementById('googleBtn');
  var googleLabel = document.getElementById('googleLabel');
  var lockError = document.getElementById('lockError');
  var lockNote = document.getElementById('lockNote');
  var logoutBtn = document.getElementById('logoutBtn');
  var themeBtn = document.getElementById('themeBtn');

  var fullGrid = document.getElementById('fullGrid');
  var boardGrid = document.getElementById('boardGrid');
  var detailGrid = document.getElementById('detailGrid');
  var detailTitle = document.getElementById('detailTitle');
  var detailCount = document.getElementById('detailCount');
  var backBtn = document.getElementById('backBtn');
  var tabAll = document.getElementById('tabAll');
  var tabAreas = document.getElementById('tabAreas');

  var rateNum = document.getElementById('rateNum');
  var rateFill = document.getElementById('rateFill');
  var ratePill = document.getElementById('ratePill');
  var sbSync = document.getElementById('sbSync');
  var syncStateEl = document.getElementById('syncState');
  var syncDotEl = document.getElementById('syncDot');

  var sheetWrap = document.getElementById('sheetWrap');
  var sheetBackdrop = document.getElementById('sheetBackdrop');
  var sheetEl = document.getElementById('sheet');
  var sheetEmoji = document.getElementById('sheetEmoji');
  var sheetTitle = document.getElementById('sheetTitle');
  var sheetSub = document.getElementById('sheetSub');
  var sheetText = document.getElementById('sheetText');
  var sheetDone = document.getElementById('sheetDone');
  var sheetReset = document.getElementById('sheetReset');
  var sheetClose = document.getElementById('sheetClose');

  var DESKTOP_MQ = (window.matchMedia ? window.matchMedia('(min-width: 960px)') : { matches: false });
  function isDesktop() { return !!DESKTOP_MQ.matches; }

  var view = 'all';            /* all | board | detail */
  var curArea = 0;
  var unlocked = false;

  /* ══════════════════════════════════════════
     테마 (라이트 / 다크)
     ══════════════════════════════════════════ */
  var THEME_KEY = 'mandalart_theme';
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    if (themeBtn) {
      themeBtn.textContent = t === 'dark' ? '☀️' : '🌙';
      themeBtn.setAttribute('aria-label', t === 'dark' ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기');
      themeBtn.title = t === 'dark' ? '라이트 모드로' : '다크 모드로';
    }
  }
  (function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) {}
    var prefersDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    applyTheme(saved === 'dark' || saved === 'light' ? saved : (prefersDark ? 'dark' : 'light'));
  })();
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
    });
  }

  /* ══════════════════════════════════════════
     잠금 / 인증 UI
     ══════════════════════════════════════════ */
  function clearRendered() {
    fullGrid.textContent = '';
    boardGrid.textContent = '';
    detailGrid.textContent = '';
    detailTitle.textContent = '';
    TXT = {};
    DONE = {};
  }

  function lockApp() {
    unlocked = false;
    closeSheet(true);
    clearRendered();
    appEl.hidden = true;
    lockScreen.hidden = false;
    document.body.classList.remove('unlocked');
    window.scrollTo(0, 0);
  }

  function unlockApp() {
    if (unlocked) return;
    unlocked = true;
    lockScreen.hidden = true;
    appEl.hidden = false;
    document.body.classList.add('unlocked');
    readAll();
    applyView(parseHash(), { scrollTop: false });
  }

  store.onAuth(function (auth) {
    if (auth.user) {
      if (logoutBtn) logoutBtn.title = auth.user.email + ' 계정으로 로그인됨';
      unlockApp();
      return;
    }
    lockApp();
    if (!googleBtn) return;
    googleBtn.disabled = !auth.resolved || auth.busy;
    if (googleLabel) {
      googleLabel.textContent = auth.busy ? 'Google 계정 확인 중…' : 'Google로 로그인';
    }
    if (lockError) {
      if (auth.error) {
        lockError.textContent = auth.error;
        lockError.hidden = false;
      } else {
        lockError.hidden = true;
        lockError.textContent = '';
      }
    }
    if (lockNote) {
      var allowed = store.getAllowedEmail ? store.getAllowedEmail() : 'hi134340@gmail.com';
      lockNote.textContent = auth.resolved
        ? allowed + ' 계정으로만 열 수 있어요'
        : '로그인 상태 확인 중…';
    }
  });

  if (googleBtn) {
    googleBtn.addEventListener('click', function () {
      store.signIn();
    });
  }
  if (logoutBtn) {
    logoutBtn.addEventListener('click', function () {
      store.signOut();
    });
  }

  /* ══════════════════════════════════════════
     값 읽기 / 저장
     ══════════════════════════════════════════ */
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

  /* ══════════════════════════════════════════
     9×9 전체 만다라트 (기본 화면)
     ══════════════════════════════════════════ */
  function cellInfo(id) {
    if (id === 'root') {
      return { emoji: '🌟', title: '2027 핵심 목표', sub: '한 해의 중심 목표' };
    }
    var m = /^a([1-8])(?:_([1-8]))?$/.exec(id);
    if (!m) return { emoji: '💧', title: '', sub: '' };
    var ai = Number(m[1]) - 1;
    var a = AREAS[ai];
    if (m[2]) {
      return { emoji: a.e, title: a.n, sub: '실천 항목 ' + m[2] };
    }
    return { emoji: a.e, title: a.n, sub: '영역 목표' };
  }

  function makeFullCell(id, kind, ai) {
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'mcell ' + kind + (DONE[id] ? ' done' : '');
    el.setAttribute('data-id', id);
    el.setAttribute('aria-pressed', DONE[id] ? 'true' : 'false');

    if (kind === 'root') {
      el.setAttribute('aria-label', '핵심 목표: ' + (TXT[id] || ''));
      var rl = document.createElement('span');
      rl.className = 'mini-label';
      rl.textContent = '핵심 목표';
      el.appendChild(rl);
    } else if (kind === 'hub') {
      var a = AREAS[ai];
      var em = document.createElement('span');
      em.className = 'em';
      em.textContent = a.e;
      el.appendChild(em);
      el.setAttribute('aria-label', a.n + ' 영역: ' + (TXT[id] || ''));
    } else {
      el.setAttribute('aria-label', (TXT[id] || '실천 항목') + ' — 눌러서 고치기');
    }

    var txt = document.createElement('span');
    txt.className = 'mtxt';
    txt.textContent = TXT[id] || '';
    el.appendChild(txt);

    el.addEventListener('click', function () { openSheet(id); });
    return el;
  }

  function renderFull() {
    fullGrid.textContent = '';
    for (var blockPos = 0; blockPos < 9; blockPos++) {
      var block = document.createElement('div');
      block.className = 'block ' + (blockPos === 4 ? 'tint-center center' : 'tint-' + (posArea[blockPos] + 1));
      block.setAttribute('data-block', String(blockPos));

      for (var lp = 0; lp < 9; lp++) {
        var cell;
        if (blockPos === 4) {
          if (lp === 4) {
            cell = makeFullCell('root', 'root', -1);
          } else {
            var ai = posArea[lp];
            cell = makeFullCell('a' + (ai + 1), 'hub', ai);
          }
        } else {
          var aj = posArea[blockPos];
          if (lp === 4) {
            cell = makeFullCell('a' + (aj + 1), 'hub', aj);
          } else {
            var dj = posSub[lp];
            cell = makeFullCell('a' + (aj + 1) + '_' + (dj + 1), 'sub', aj);
          }
        }
        block.appendChild(cell);
      }
      fullGrid.appendChild(block);
    }
  }

  /* ══════════════════════════════════════════
     3×3 영역 보기 (보조)
     ══════════════════════════════════════════ */
  function makeCell(id, opt) {
    opt = opt || {};
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'cell' + (DONE[id] ? ' done' : '') + (opt.cls ? ' ' + opt.cls : '') + (opt.tint ? ' tint-' + opt.tint : '');
    el.setAttribute('data-id', id);
    el.setAttribute('aria-pressed', DONE[id] ? 'true' : 'false');

    if (opt.emblem) {
      var em = document.createElement('span');
      em.className = 'em';
      em.textContent = opt.emblem;
      el.appendChild(em);
    }
    if (opt.label) {
      var lb = document.createElement('span');
      lb.className = 'label';
      lb.textContent = opt.label;
      el.appendChild(lb);
    }

    var txt = document.createElement('span');
    txt.className = 'txt';
    txt.textContent = TXT[id] || '';
    el.appendChild(txt);

    if (opt.miniLabel) {
      var ml = document.createElement('span');
      ml.className = 'mini-label';
      ml.textContent = opt.miniLabel;
      el.appendChild(ml);
    }

    el.addEventListener('click', function () { openSheet(id); });
    return el;
  }

  function makeTile(i) {
    var a = AREAS[i];
    var id = 'a' + (i + 1);
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'cell tile tint-' + (i + 1) + (DONE[id] ? ' done' : '') + (i === curArea ? ' current' : '');
    el.setAttribute('data-id', id);
    el.setAttribute('aria-label', a.n + ' 영역 열기 · ' + TXT[id]);

    var top = document.createElement('span');
    top.className = 'tile-top';
    var em = document.createElement('span');
    em.className = 'em';
    em.textContent = a.e;
    var lb = document.createElement('span');
    lb.className = 'label';
    lb.textContent = a.n;
    top.appendChild(em);
    top.appendChild(lb);
    el.appendChild(top);

    var txt = document.createElement('span');
    txt.className = 'txt';
    txt.textContent = TXT[id] || '';
    el.appendChild(txt);

    var counter = document.createElement('span');
    counter.className = 'counter';
    counter.setAttribute('data-counter', id);
    el.appendChild(counter);

    var mini = document.createElement('span');
    mini.className = 'mini';
    var fill = document.createElement('i');
    fill.setAttribute('data-fill', id);
    mini.appendChild(fill);
    el.appendChild(mini);

    el.addEventListener('click', function () { openArea(i); });
    return el;
  }

  function makeCoreTile() {
    var id = 'root';
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'cell tile core tint-center' + (DONE[id] ? ' done' : '');
    el.setAttribute('data-id', id);
    el.setAttribute('aria-label', '2027 핵심 목표 고치기');

    var lb = document.createElement('span');
    lb.className = 'label';
    lb.textContent = '2027 핵심 목표';
    el.appendChild(lb);

    var txt = document.createElement('span');
    txt.className = 'txt';
    txt.textContent = TXT[id] || '';
    el.appendChild(txt);

    el.addEventListener('click', function () { openSheet(id); });
    return el;
  }

  function renderBoard() {
    boardGrid.textContent = '';
    for (var p = 0; p < 9; p++) {
      if (p === 4) boardGrid.appendChild(makeCoreTile());
      else boardGrid.appendChild(makeTile(posArea[p]));
    }
  }

  function renderDetail(i) {
    var a = AREAS[i];
    detailTitle.textContent = '';
    var em = document.createElement('span');
    em.className = 'em';
    em.textContent = a.e;
    detailTitle.appendChild(em);
    detailTitle.appendChild(document.createTextNode(a.n));
    if (detailCount) detailCount.textContent = '';

    detailGrid.textContent = '';
    var aid = 'a' + (i + 1);
    for (var p = 0; p < 9; p++) {
      if (p === 4) {
        detailGrid.appendChild(makeCell(aid, { cls: 'hub tint-center', emblem: a.e, txt: TXT[aid], miniLabel: '영역 목표' }));
      } else {
        var j = posSub[p];
        detailGrid.appendChild(makeCell(aid + '_' + (j + 1), { tint: i + 1 }));
      }
    }
  }

  /* ══════════════════════════════════════════
     글래스 시트 (칸 편집 · 달성 체크)
     ══════════════════════════════════════════ */
  var sheetId = null;
  var sheetSaveTimer = null;

  function cleanText(v) {
    return String(v || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function commitSheet() {
    if (sheetSaveTimer) { clearTimeout(sheetSaveTimer); sheetSaveTimer = null; }
    if (!sheetId) return;
    var id = sheetId;
    var val = cleanText(sheetText.value);
    if (val !== sheetText.value) sheetText.value = val;
    if (TXT[id] !== val) {
      saveText(id, val);
      refreshCell(id);
      afterChange();
    }
    updateSheetButtons();
  }

  function updateSheetButtons() {
    if (!sheetId) return;
    var done = !!DONE[sheetId];
    sheetDone.setAttribute('aria-pressed', done ? 'true' : 'false');
    sheetDone.textContent = done ? '✓ 달성 완료' : '💧 달성 체크';
    var isDefault = (TXT[sheetId] === DEFAULTS[sheetId]);
    sheetReset.hidden = isDefault;
  }

  function openSheet(id) {
    if (!unlocked || !DEFAULTS.hasOwnProperty.call(DEFAULTS, id)) return;
    sheetId = id;
    var info = cellInfo(id);
    sheetEmoji.textContent = info.emoji;
    sheetTitle.textContent = info.title;
    sheetSub.textContent = info.sub;
    sheetText.value = TXT[id] || '';
    sheetText.placeholder = (id === 'root') ? '핵심 목표를 적어 보세요' : '내용을 적어 보세요';
    updateSheetButtons();

    sheetWrap.hidden = false;
    document.body.classList.add('sheet-open');
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () { sheetWrap.classList.add('open'); });
    });
    if (sheetEl && sheetEl.focus) {
      try { sheetEl.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  function closeSheet(skipSave) {
    if (sheetWrap.hidden) { sheetId = null; return; }
    if (!skipSave) commitSheet();
    else if (sheetSaveTimer) { clearTimeout(sheetSaveTimer); sheetSaveTimer = null; }
    sheetWrap.classList.remove('open');
    document.body.classList.remove('sheet-open');
    sheetId = null;
    window.setTimeout(function () {
      if (!sheetWrap.classList.contains('open')) sheetWrap.hidden = true;
    }, 220);
  }

  sheetText.addEventListener('input', function () {
    if (sheetSaveTimer) clearTimeout(sheetSaveTimer);
    sheetSaveTimer = setTimeout(commitSheet, 350);
  });
  sheetText.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      commitSheet();
      sheetText.blur();
    }
    if (ev.key === 'Escape') { ev.preventDefault(); closeSheet(); }
  });
  sheetDone.addEventListener('click', function () {
    if (!sheetId) return;
    commitSheet();
    var next = !DONE[sheetId];
    saveDone(sheetId, next);
    refreshCell(sheetId);
    afterChange();
    updateSheetButtons();
  });
  sheetReset.addEventListener('click', function () {
    if (!sheetId) return;
    sheetText.value = DEFAULTS[sheetId];
    commitSheet();
  });
  sheetClose.addEventListener('click', function () { closeSheet(); });
  sheetBackdrop.addEventListener('click', function () { closeSheet(); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !sheetWrap.hidden) closeSheet();
  });

  /* ══════════════════════════════════════════
     화면 갱신
     ══════════════════════════════════════════ */
  function refreshCell(id) {
    var nodes = document.querySelectorAll('[data-id="' + id + '"]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      el.classList.toggle('done', !!DONE[id]);
      el.setAttribute('aria-pressed', DONE[id] ? 'true' : 'false');
      var t = el.querySelector('.mtxt, .txt');
      if (t && t.textContent !== (TXT[id] || '')) t.textContent = TXT[id] || '';
    }
    /* 영역 허브(타일) 라벨 갱신 */
    var labels = document.querySelectorAll('.label[data-label-for="' + id + '"]');
    for (var j = 0; j < labels.length; j++) labels[j].textContent = TXT[id] || '';
  }

  function updateProgress() {
    var done = 0;
    for (var k = 0; k < IDS.length; k++) if (DONE[IDS[k]]) done++;
    var pct = Math.round(done / TOTAL * 100);
    if (rateNum) rateNum.textContent = String(done);
    if (rateFill) rateFill.style.width = pct + '%';
    if (ratePill) {
      ratePill.title = '달성률 ' + pct + '%';
      ratePill.setAttribute('aria-label', '달성 ' + done + ' / ' + TOTAL + '칸, ' + pct + '%');
    }
  }

  function updateCounters() {
    AREAS.forEach(function (a, i) {
      var aid = 'a' + (i + 1);
      var n = 0;
      for (var j = 1; j <= 8; j++) if (DONE[aid + '_' + j]) n++;
      var c = document.querySelector('[data-counter="' + aid + '"]');
      var f = document.querySelector('[data-fill="' + aid + '"]');
      if (c) c.textContent = n + '/8';
      if (f) f.style.width = (n / 8 * 100) + '%';
      if (view === 'detail' && curArea === i && detailCount) detailCount.textContent = n + '/8';
    });
  }

  function afterChange() {
    updateProgress();
    if (view === 'board' || view === 'detail') updateCounters();
  }

  /* ══════════════════════════════════════════
     라우팅 (해시)
     ══════════════════════════════════════════ */
  function clampArea(n) {
    n = Number(n);
    if (!isFinite(n) || n < 0) n = 0;
    if (n > LAST_AREA) n = LAST_AREA;
    return Math.floor(n);
  }

  function hashFor(v, area) {
    if (v === 'board') return '#/board';
    if (v === 'detail') return '#/area/' + (clampArea(area) + 1);
    return '#/all';
  }

  function parseHash() {
    var h = String(window.location.hash || '').replace(/^#\/?/, '');
    if (h === 'board') return { view: 'board', area: curArea };
    var m = /^area\/([1-8])$/.exec(h);
    if (m) return { view: 'detail', area: Number(m[1]) - 1 };
    return { view: 'all', area: curArea };
  }

  function navigate(nextView, nextArea, opts) {
    var state = { view: nextView, area: clampArea(nextArea) };
    var hash = hashFor(state.view, state.area);
    if (window.location.hash !== hash) {
      try {
        window.history.pushState(state, '', hash);
      } catch (e) {
        window.location.hash = hash;
        return;
      }
    }
    applyView(state, opts);
  }

  function openArea(i) {
    navigate('detail', i, { scrollTop: true });
  }

  function applyView(next, opts) {
    if (!unlocked) return;
    view = next.view;
    curArea = clampArea(next.area);
    document.body.setAttribute('data-view', view);

    var allActive = (view === 'all');
    tabAll.classList.toggle('active', allActive);
    tabAll.setAttribute('aria-selected', allActive ? 'true' : 'false');
    tabAreas.classList.toggle('active', !allActive);
    tabAreas.setAttribute('aria-selected', !allActive ? 'true' : 'false');

    if (view === 'all') {
      renderFull();
      updateProgress();
    } else {
      renderBoard();
      renderDetail(curArea);
      updateCounters();
      updateProgress();
    }
    if (opts && opts.scrollTop) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  tabAll.addEventListener('click', function () {
    navigate('all', curArea, { scrollTop: true });
  });
  tabAreas.addEventListener('click', function () {
    if (view === 'detail') return; /* 이미 영역 상세를 보고 있으면 그대로 */
    navigate('board', curArea, { scrollTop: true });
  });
  backBtn.addEventListener('click', function () {
    navigate('board', curArea, { scrollTop: true });
  });

  window.addEventListener('popstate', function () { applyView(parseHash()); });
  window.addEventListener('hashchange', function () { applyView(parseHash()); });

  /* ══════════════════════════════════════════
     다른 기기·다른 탭에서 바뀐 값 반영
     ══════════════════════════════════════════ */
  function handleStoreChange(ev) {
    if (!unlocked || !ev || ev.source === 'local') return;
    var key = ev.key;
    if (key.indexOf('cell_') === 0) {
      var id = key.slice(5);
      if (!DEFAULTS.hasOwnProperty.call(DEFAULTS, id)) return;
      var next = (ev.value === null) ? DEFAULTS[id] : ev.value;
      TXT[id] = next;
      refreshCell(id);
      if (sheetId === id && document.activeElement !== sheetText) {
        sheetText.value = next;
        updateSheetButtons();
      }
    } else if (key.indexOf('done_') === 0) {
      var did = key.slice(5);
      if (!DEFAULTS.hasOwnProperty.call(DEFAULTS, did)) return;
      DONE[did] = (ev.value === '1');
      refreshCell(did);
      afterChange();
      if (sheetId === did) updateSheetButtons();
    }
    flashExternal(ev.source);
  }

  /* ══════════════════════════════════════════
     동기화 상태 표시
     ══════════════════════════════════════════ */
  var STATUS_UI = {
    locked: { text: '잠김', led: '' },
    local: { text: '이 기기 저장', led: '' },
    connecting: { text: '연결 중…', led: 'wait' },
    synced: { text: '실시간 동기화', led: 'on' },
    error: { text: '동기화 오류', led: 'err' }
  };
  var flashTimer = null;

  function applyStatus(status) {
    var ui = STATUS_UI[status] || STATUS_UI.local;
    if (syncStateEl) syncStateEl.textContent = ui.text;
    if (syncDotEl) syncDotEl.className = 'ledot' + (ui.led ? ' ' + ui.led : '');
    var pill = sbSync;
    if (pill) {
      pill.classList.toggle('is-synced', status === 'synced');
      pill.classList.toggle('is-error', status === 'error');
      pill.title = '저장 상태: ' + ui.text;
    }
    if (sbSync && !flashTimer) sbSync.setAttribute('aria-label', '저장 상태: ' + ui.text);
  }

  function flashExternal(source) {
    if (!sbSync) return;
    if (flashTimer) clearTimeout(flashTimer);
    var msg = (source === 'tab') ? '다른 탭에서 반영됨' : '다른 기기에서 반영됨';
    if (syncStateEl) syncStateEl.textContent = msg;
    sbSync.classList.add('flash');
    flashTimer = setTimeout(function () {
      flashTimer = null;
      sbSync.classList.remove('flash');
      applyStatus(store.getStatus());
    }, 2400);
  }

  /* ══════════════════════════════════════════
     시작
     ══════════════════════════════════════════ */
  store.onStatus(applyStatus);
  store.subscribe(handleStoreChange);
  store.init();
})();
