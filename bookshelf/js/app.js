/* 독서모임 책장 — 앱 스크립트
 * - 누구나(로그인 없이) 책장과 책 기록을 실시간으로 봅니다. (Firestore onSnapshot)
 * - 상단 '관리자 로그인'(hi134340@gmail.com) 후에만 책 추가 · 수정 · 삭제가 열립니다.
 * - 책을 누르면 상세 모달, 관리자는 같은 모달에서 수정/삭제.
 */
(function () {
  'use strict';

  var store = window.BookshelfStore.create({
    firebaseConfig: window.FIREBASE_CONFIG || null,
    syncOptions: window.BOOKSHELF_SYNC || {}
  });
  var DEFAULTS = window.BOOKSHELF_DEFAULTS || [];

  var state = {
    books: [],
    loaded: false,
    status: 'idle',
    cols: 0,
    admin: false,
    auth: null,
    detailId: null,
    editingId: null,
    coverDraft: ''
  };

  /* ── DOM ── */
  function $(id) { return document.getElementById(id); }
  var adminBadge = $('adminBadge');
  var adminLoginBtn = $('adminLoginBtn');
  var adminLogoutBtn = $('adminLogoutBtn');
  var bookCount = $('bookCount');
  var connState = $('connState');
  var connText = $('connText');
  var addBookBtn = $('addBookBtn');
  var authNotice = $('authNotice');
  var authNoticeText = $('authNoticeText');
  var noticeClose = $('noticeClose');
  var shelfArea = $('shelfArea');

  var detailWrap = $('detailWrap');
  var detailModal = $('detailModal');
  var detailCover = $('detailCover');
  var detailTitle = $('detailTitle');
  var detailMeta = $('detailMeta');
  var detailDate = $('detailDate');
  var detailMemo = $('detailMemo');
  var detailCloseBtn = $('detailCloseBtn');
  var detailEditBtn = $('detailEditBtn');
  var detailDeleteBtn = $('detailDeleteBtn');

  var editorWrap = $('editorWrap');
  var editorModal = $('editorModal');
  var editorTitle = $('editorTitle');
  var bookForm = $('bookForm');
  var coverPreview = $('coverPreview');
  var coverFile = $('coverFile');
  var coverClearBtn = $('coverClearBtn');
  var coverHint = $('coverHint');
  var fCover = $('fCover');
  var fTitle = $('fTitle');
  var fAuthor = $('fAuthor');
  var fPublisher = $('fPublisher');
  var fDate = $('fDate');
  var fMemo = $('fMemo');
  var formError = $('formError');
  var editorCancelBtn = $('editorCancelBtn');
  var editorSaveBtn = $('editorSaveBtn');

  var toastEl = $('toast');

  /* ══════════════════════════════════════════
     작은 도우미
     ══════════════════════════════════════════ */
  function hashStr(s) {
    var h = 2166136261;
    s = String(s || '');
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h >>> 0;
  }

  function formatDate(s) {
    if (!s) return '';
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return s;
    return m[1] + '. ' + Number(m[2]) + '. ' + Number(m[3]) + '.';
  }

  function sortBooks(list) {
    return list.slice().sort(function (a, b) {
      var ao = Number(a.order) || 0, bo = Number(b.order) || 0;
      if (ao !== bo) return ao - bo;
      var ac = Number(a.createdAt) || 0, bc = Number(b.createdAt) || 0;
      if (ac !== bc) return ac - bc;
      return String(a.title).localeCompare(String(b.title), 'ko');
    });
  }

  function findBook(id) {
    for (var i = 0; i < state.books.length; i++) if (state.books[i].id === id) return state.books[i];
    return null;
  }

  function currentBooks() {
    if (state.status === 'local') return DEFAULTS;
    if (state.status === 'error' && !state.loaded) return DEFAULTS;
    return state.books;
  }

  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    window.requestAnimationFrame(function () { toastEl.classList.add('show'); });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastEl.classList.remove('show');
      window.setTimeout(function () {
        if (!toastEl.classList.contains('show')) toastEl.hidden = true;
      }, 260);
    }, 3200);
  }

  function errorMessage(err, action) {
    var code = (err && err.code) || '';
    if (code === 'not-admin') return '관리자 로그인이 필요해요.';
    if (code === 'not-ready') return '아직 책장에 연결 중이에요. 잠시 후 다시 시도해 주세요.';
    if (code === 'permission-denied') return '권한이 없어 ' + action + '하지 못했어요. hi134340@gmail.com 관리자 계정인지 확인해 주세요.';
    if (code === 'unavailable') return '인터넷 연결이 불안정해 ' + action + '하지 못했어요. 잠시 후 다시 시도해 주세요.';
    if (code === 'invalid-argument') return '내용이 너무 길거나 형식이 맞지 않아 ' + action + '하지 못했어요.';
    return action + '하지 못했어요. 잠시 후 다시 시도해 주세요.';
  }

  function showNotice(msg) {
    authNoticeText.textContent = msg;
    authNotice.hidden = false;
  }
  function hideNotice() {
    authNotice.hidden = true;
    authNoticeText.textContent = '';
  }

  /* ══════════════════════════════════════════
     표지 그리기 (이미지 또는 기본 표지 자동 생성)
     ══════════════════════════════════════════ */
  function buildGeneratedCover(book) {
    var title = String(book.title || '').trim() || '제목 없는 책';
    var author = String(book.author || '').trim();
    var el = document.createElement('span');
    el.className = 'gen-cover g' + (hashStr(title + '|' + author) % 8 + 1);
    el.setAttribute('aria-hidden', 'true');

    var frame = document.createElement('span');
    frame.className = 'gen-frame';
    var t = document.createElement('span');
    t.className = 'gen-title';
    t.textContent = title;
    var rule = document.createElement('span');
    rule.className = 'gen-rule';
    var a = document.createElement('span');
    a.className = 'gen-author';
    a.textContent = author;
    frame.appendChild(t);
    frame.appendChild(rule);
    frame.appendChild(a);

    var imp = document.createElement('span');
    imp.className = 'gen-imprint';
    imp.textContent = 'BOOKSHELF';

    el.appendChild(frame);
    el.appendChild(imp);
    return el;
  }

  function renderCoverInto(container, book, opts) {
    opts = opts || {};
    container.textContent = '';
    var cover = String(book.cover || '').trim();
    if (cover) {
      var img = document.createElement('img');
      img.alt = (book.title ? book.title + ' 표지' : '책 표지');
      img.decoding = 'async';
      img.loading = opts.eager ? 'eager' : 'lazy';
      img.src = cover;
      img.addEventListener('error', function onErr() {
        img.removeEventListener('error', onErr);
        /* 그사이 미리보기가 새로 그려져 바뀐 이미지면 옛 오류는 무시 */
        if (img.parentNode !== container) return;
        container.textContent = '';
        container.appendChild(buildGeneratedCover(book));
        if (opts.onError) opts.onError();
      });
      container.appendChild(img);
    } else {
      container.appendChild(buildGeneratedCover(book));
    }
  }

  /* ══════════════════════════════════════════
     선반 렌더링
     ══════════════════════════════════════════ */
  function getCols() {
    var w = window.innerWidth || document.documentElement.clientWidth || 1024;
    if (w >= 1080) return 5;
    if (w >= 800) return 4;
    if (w >= 560) return 3;
    return 2;
  }

  function updateCount(n) {
    bookCount.textContent = String(n);
  }

  function buildShelf(chunk, cols) {
    var sec = document.createElement('section');
    sec.className = 'shelf';

    var row = document.createElement('div');
    row.className = 'shelf-row';
    row.style.setProperty('--cols', String(cols));
    for (var i = 0; i < chunk.length; i++) row.appendChild(buildSlot(chunk[i]));

    var plank = document.createElement('div');
    plank.className = 'plank';
    plank.setAttribute('aria-hidden', 'true');

    sec.appendChild(row);
    sec.appendChild(plank);
    return sec;
  }

  function buildSlot(book) {
    var slot = document.createElement('article');
    slot.className = 'slot';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'book';
    btn.setAttribute('data-id', book.id);
    btn.setAttribute('aria-label', (book.title || '제목 없는 책') + (book.author ? ' · ' + book.author : '') + ' — 책 기록 보기');

    var box = document.createElement('span');
    box.className = 'cover-box';
    renderCoverInto(box, book, {});
    btn.appendChild(box);

    var label = document.createElement('span');
    label.className = 'book-label';
    var t = document.createElement('span');
    t.className = 't';
    t.textContent = book.title || '제목 없는 책';
    label.appendChild(t);
    if (book.author) {
      var a = document.createElement('span');
      a.className = 'a';
      a.textContent = book.author;
      label.appendChild(a);
    }
    if (book.readDate) {
      var d = document.createElement('span');
      d.className = 'd';
      d.textContent = formatDate(book.readDate);
      label.appendChild(d);
    }
    if (book.memo) {
      var m = document.createElement('span');
      m.className = 'm';
      m.textContent = book.memo;
      label.appendChild(m);
    }
    btn.appendChild(label);

    btn.addEventListener('click', function () { openDetail(book.id); });
    slot.appendChild(btn);
    return slot;
  }

  function renderSkeleton(cols) {
    var sec = document.createElement('section');
    sec.className = 'shelf';
    sec.setAttribute('aria-hidden', 'true');
    var row = document.createElement('div');
    row.className = 'shelf-row';
    row.style.setProperty('--cols', String(cols));
    for (var i = 0; i < cols; i++) {
      var slot = document.createElement('div');
      slot.className = 'slot skeleton';
      var c = document.createElement('div');
      c.className = 'sk-cover';
      var l = document.createElement('div');
      l.className = 'sk-label';
      slot.appendChild(c);
      slot.appendChild(l);
      row.appendChild(slot);
    }
    var plank = document.createElement('div');
    plank.className = 'plank';
    sec.appendChild(row);
    sec.appendChild(plank);
    shelfArea.appendChild(sec);
  }

  function renderEmpty() {
    var wrap = document.createElement('div');
    wrap.className = 'empty-shelf';
    var em = document.createElement('span');
    em.className = 'em';
    em.setAttribute('aria-hidden', 'true');
    em.textContent = '🌱';
    var b = document.createElement('b');
    b.textContent = '아직 책장에 꽂힌 책이 없어요';
    var s = document.createElement('span');
    s.textContent = '관리자로 로그인해 첫 번째 책을 꽂아 주세요.';
    wrap.appendChild(em);
    wrap.appendChild(b);
    wrap.appendChild(s);
    shelfArea.appendChild(wrap);
  }

  function renderShelf() {
    state.cols = getCols();
    shelfArea.textContent = '';

    if (state.status === 'connecting' || state.status === 'idle') {
      renderSkeleton(state.cols);
      updateCount(0);
      return;
    }

    var list = currentBooks();
    updateCount(list.length);

    if (!list.length) {
      renderEmpty();
      return;
    }

    var cols = state.cols;
    for (var i = 0; i < list.length; i += cols) {
      shelfArea.appendChild(buildShelf(list.slice(i, i + cols), cols));
    }
  }

  /* ══════════════════════════════════════════
     모달 열기 / 닫기
     ══════════════════════════════════════════ */
  function openWrap(wrap, focusEl) {
    wrap.hidden = false;
    document.body.classList.add('modal-open');
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () { wrap.classList.add('open'); });
    });
    var target = focusEl || wrap.querySelector('.modal');
    if (target && target.focus) {
      try { target.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  function closeWrap(wrap) {
    wrap.classList.remove('open');
    if (wrap.contains(document.activeElement)) {
      try { document.activeElement.blur(); } catch (e) {}
    }
    window.setTimeout(function () {
      if (!wrap.classList.contains('open')) wrap.hidden = true;
      if (detailWrap.hidden && editorWrap.hidden) document.body.classList.remove('modal-open');
    }, 240);
    if (wrap === detailWrap) {
      state.detailId = null;
      resetDelete();
    }
  }

  /* ══════════════════════════════════════════
     상세 모달
     ══════════════════════════════════════════ */
  function updateDetailAdmin() {
    var show = !!(state.admin && state.detailId);
    detailEditBtn.hidden = !show;
    detailDeleteBtn.hidden = !show;
    if (!show) resetDelete();
  }

  function fillDetail(book) {
    detailCover.textContent = '';
    renderCoverInto(detailCover, book, { eager: true });
    detailTitle.textContent = book.title || '제목 없는 책';

    var meta = [];
    if (book.author) meta.push(book.author);
    if (book.publisher) meta.push(book.publisher);
    detailMeta.textContent = meta.join(' · ');
    detailMeta.hidden = !meta.length;

    var dateWrap = detailDate.parentElement;
    if (book.readDate) {
      detailDate.textContent = '읽은 날 · ' + formatDate(book.readDate);
      dateWrap.classList.remove('is-empty');
    } else {
      detailDate.textContent = '읽은 날 · 아직 적지 않았어요';
      dateWrap.classList.add('is-empty');
    }

    if (book.memo) {
      detailMemo.textContent = book.memo;
      detailMemo.classList.remove('is-empty');
    } else {
      detailMemo.textContent = '아직 적어 둔 한줄평이 없어요.';
      detailMemo.classList.add('is-empty');
    }
    updateDetailAdmin();
  }

  function openDetail(id) {
    var book = findBook(id);
    if (!book) return;
    state.detailId = id;
    resetDelete();
    fillDetail(book);
    openWrap(detailWrap, detailModal);
  }

  var deleteArmTimer = null;
  function resetDelete() {
    if (deleteArmTimer) { clearTimeout(deleteArmTimer); deleteArmTimer = null; }
    detailDeleteBtn.classList.remove('confirm');
    detailDeleteBtn.removeAttribute('data-armed');
    if (detailDeleteBtn.textContent !== '삭제 중…') detailDeleteBtn.textContent = '삭제';
  }

  detailDeleteBtn.addEventListener('click', function () {
    if (!state.admin || !state.detailId) return;
    if (detailDeleteBtn.getAttribute('data-armed') !== '1') {
      detailDeleteBtn.setAttribute('data-armed', '1');
      detailDeleteBtn.classList.add('confirm');
      detailDeleteBtn.textContent = '정말 삭제할까요?';
      deleteArmTimer = window.setTimeout(resetDelete, 6000);
      return;
    }
    var id = state.detailId;
    if (deleteArmTimer) { clearTimeout(deleteArmTimer); deleteArmTimer = null; }
    detailDeleteBtn.removeAttribute('data-armed');
    detailDeleteBtn.classList.remove('confirm');
    detailDeleteBtn.disabled = true;
    detailDeleteBtn.textContent = '삭제 중…';
    store.deleteBook(id).then(function () {
      detailDeleteBtn.disabled = false;
      detailDeleteBtn.textContent = '삭제';
      closeWrap(detailWrap);
      toast('책을 책장에서 내렸어요');
    }).catch(function (err) {
      detailDeleteBtn.disabled = false;
      detailDeleteBtn.textContent = '삭제';
      toast(errorMessage(err, '삭제'));
    });
  });

  detailEditBtn.addEventListener('click', function () {
    var book = findBook(state.detailId);
    if (!book) return;
    closeWrap(detailWrap);
    openEditor(book);
  });

  detailCloseBtn.addEventListener('click', function () { closeWrap(detailWrap); });

  /* ══════════════════════════════════════════
     편집 모달 (책 추가 · 수정)
     ══════════════════════════════════════════ */
  function showEditorError(msg) {
    formError.textContent = msg;
    formError.hidden = false;
  }
  function hideEditorError() {
    formError.hidden = true;
    formError.textContent = '';
  }

  function renderEditorPreview() {
    var typed = fCover.value.trim();
    var cover = typed || state.coverDraft;

    if (!cover) {
      coverHint.textContent = '표지 이미지를 넣지 않으면 제목과 어울리는 기본 표지를 만들어 드려요.';
    } else {
      coverHint.textContent = '이 표지가 책장에 꽂혀요.';
    }

    var preview = {
      title: fTitle.value.trim(),
      author: fAuthor.value.trim(),
      cover: cover
    };
    renderCoverInto(coverPreview, preview, {
      eager: true,
      onError: function () {
        coverHint.textContent = '이미지를 불러오지 못했어요. 주소를 확인해 주세요 — 저장하면 기본 표지로 보여요.';
      }
    });
  }

  function openEditor(book) {
    if (!state.admin) {
      toast('관리자 로그인 후에 책을 편집할 수 있어요');
      return;
    }
    state.editingId = book ? book.id : null;
    state.coverDraft = book ? String(book.cover || '') : '';

    editorTitle.textContent = book ? '책 수정' : '책 추가';
    fTitle.value = book ? (book.title || '') : '';
    fAuthor.value = book ? (book.author || '') : '';
    fPublisher.value = book ? (book.publisher || '') : '';
    fDate.value = (book && /^\d{4}-\d{2}-\d{2}$/.test(book.readDate || '')) ? book.readDate : '';
    fMemo.value = book ? (book.memo || '') : '';
    fCover.value = (state.coverDraft && state.coverDraft.indexOf('data:') !== 0) ? state.coverDraft : '';
    coverFile.value = '';
    hideEditorError();
    editorSaveBtn.disabled = false;
    editorSaveBtn.textContent = '저장';

    renderEditorPreview();
    openWrap(editorWrap, editorModal);
    window.setTimeout(function () {
      if (editorWrap.classList.contains('open')) {
        try { fTitle.focus({ preventScroll: true }); } catch (e) {}
      }
    }, 280);
  }

  [fTitle, fAuthor, fCover].forEach(function (el) {
    el.addEventListener('input', function () {
      if (el === fCover) state.coverDraft = fCover.value.trim();
      hideEditorError();
      renderEditorPreview();
    });
  });

  coverClearBtn.addEventListener('click', function () {
    state.coverDraft = '';
    fCover.value = '';
    coverFile.value = '';
    renderEditorPreview();
  });

  /* 이미지 파일 → 적당한 크기(가로 440px 이하)로 줄여 JPEG Data URL로 */
  function resizeImageFile(file, maxW) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth, h = img.naturalHeight;
          if (!w || !h) throw new Error('empty image');
          var scale = Math.min(1, maxW / w);
          var cw = Math.max(1, Math.round(w * scale));
          var ch = Math.max(1, Math.round(h * scale));
          var canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fffdf8';
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          var q = 0.84;
          var out = canvas.toDataURL('image/jpeg', q);
          while (out.length > 420 * 1024 && q > 0.5) {
            q -= 0.08;
            out = canvas.toDataURL('image/jpeg', q);
          }
          URL.revokeObjectURL(url);
          resolve(out);
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(e);
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('image load failed'));
      };
      img.src = url;
    });
  }

  coverFile.addEventListener('change', function () {
    var file = coverFile.files && coverFile.files[0];
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      showEditorError('이미지 파일만 올릴 수 있어요.');
      coverFile.value = '';
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showEditorError('8MB 이하의 이미지로 올려 주세요.');
      coverFile.value = '';
      return;
    }
    hideEditorError();
    resizeImageFile(file, 440).then(function (dataUrl) {
      state.coverDraft = dataUrl;
      fCover.value = '';
      coverFile.value = '';
      renderEditorPreview();
      coverHint.textContent = '올린 이미지를 표지로 사용할게요. (자동으로 크기를 줄여 저장해요)';
    }).catch(function () {
      coverFile.value = '';
      showEditorError('이미지를 읽지 못했어요. 다른 파일로 시도해 주세요.');
    });
  });

  bookForm.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (!state.admin) {
      showEditorError('관리자 로그인 후 저장할 수 있어요.');
      return;
    }
    var title = fTitle.value.trim();
    if (!title) {
      showEditorError('책 제목을 적어 주세요.');
      try { fTitle.focus(); } catch (e) {}
      return;
    }
    hideEditorError();

    var typedCover = fCover.value.trim();
    var data = {
      title: title,
      author: fAuthor.value.trim(),
      publisher: fPublisher.value.trim(),
      readDate: fDate.value || '',
      memo: fMemo.value.trim(),
      cover: typedCover || state.coverDraft || ''
    };

    var editId = state.editingId;
    editorSaveBtn.disabled = true;
    editorSaveBtn.textContent = '저장 중…';

    var p = editId ? store.updateBook(editId, data) : store.addBook(data);
    p.then(function () {
      editorSaveBtn.disabled = false;
      editorSaveBtn.textContent = '저장';
      closeWrap(editorWrap);
      toast(editId ? '책의 기록을 고쳤어요' : '책장에 새 책을 꽂았어요');
    }).catch(function (err) {
      editorSaveBtn.disabled = false;
      editorSaveBtn.textContent = '저장';
      showEditorError(errorMessage(err, '저장'));
    });
  });

  editorCancelBtn.addEventListener('click', function () { closeWrap(editorWrap); });

  /* 백드롭 · ✕ 버튼 */
  var closers = document.querySelectorAll('[data-close]');
  for (var ci = 0; ci < closers.length; ci++) {
    (function (el) {
      el.addEventListener('click', function () {
        var which = el.getAttribute('data-close');
        if (which === 'detail') closeWrap(detailWrap);
        else if (which === 'editor') closeWrap(editorWrap);
      });
    })(closers[ci]);
  }

  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    if (!editorWrap.hidden) { ev.preventDefault(); closeWrap(editorWrap); }
    else if (!detailWrap.hidden) { ev.preventDefault(); closeWrap(detailWrap); }
  });

  /* ══════════════════════════════════════════
     관리자 로그인 UI · 상태 표시
     ══════════════════════════════════════════ */
  function applyAuth(a) {
    state.auth = a;
    var wasAdmin = state.admin;
    var allowed = String(store.getAllowedEmail() || '').toLowerCase();
    var isAdmin = !!(a.user && String(a.user.email || '').toLowerCase() === allowed && allowed);
    state.admin = isAdmin;

    var localMode = store.getMode() === 'local';
    adminBadge.hidden = !isAdmin;
    if (isAdmin) adminBadge.title = a.user.email;
    adminLogoutBtn.hidden = !isAdmin;
    adminLoginBtn.hidden = isAdmin;
    adminLoginBtn.disabled = !a.resolved || a.busy || localMode;
    adminLoginBtn.textContent = a.busy ? '로그인 중…' : '관리자 로그인';
    adminLoginBtn.title = isAdmin ? '' : (localMode ? 'Firebase 설정이 없어 관리자 로그인을 쓸 수 없어요' : 'hi134340@gmail.com 관리자 계정으로 로그인');

    addBookBtn.disabled = !isAdmin;
    addBookBtn.title = isAdmin ? '책장에 새 책 꽂기' : '관리자 로그인 후 책을 추가할 수 있어요';

    updateDetailAdmin();

    if (a.error) showNotice(a.error);
    else if (isAdmin) hideNotice();

    if (isAdmin && !wasAdmin) toast('관리자로 로그인했어요 · 이제 책을 추가하고 고칠 수 있어요');
    if (!isAdmin && wasAdmin) toast('로그아웃했어요');
  }

  function applyStatus(status) {
    state.status = status;
    connState.className = 'conn';
    if (status === 'connecting' || status === 'idle') {
      connState.classList.add('is-wait');
      connText.textContent = '책장을 여는 중…';
    } else if (status === 'live') {
      connState.classList.add('is-on');
      connText.textContent = '실시간 연결됨';
    } else if (status === 'error') {
      connState.classList.add('is-err');
      connText.textContent = state.loaded ? '연결이 끊겼어요' : '연결이 안 돼요 · 기본 목록을 보여 드려요';
    } else if (status === 'local') {
      connText.textContent = '미리보기 · 기본 목록';
    }
    renderShelf();
  }

  function handleBooks(list) {
    state.loaded = true;
    state.books = sortBooks(list);
    renderShelf();
    /* 상세 모달이 열려 있으면 최신 내용으로 갱신 */
    if (state.detailId && !detailWrap.hidden) {
      var b = findBook(state.detailId);
      if (b) fillDetail(b);
      else closeWrap(detailWrap);
    }
  }

  adminLoginBtn.addEventListener('click', function () {
    hideNotice();
    store.signIn();
  });
  adminLogoutBtn.addEventListener('click', function () {
    store.signOut();
  });
  addBookBtn.addEventListener('click', function () {
    if (!state.admin) { toast('관리자 로그인 후 책을 추가할 수 있어요'); return; }
    openEditor(null);
  });
  noticeClose.addEventListener('click', hideNotice);

  /* 창 크기가 바뀌면 선반당 권 수를 다시 계산 */
  var resizeTimer = null;
  window.addEventListener('resize', function () {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      if (getCols() !== state.cols) renderShelf();
    }, 120);
  });

  /* ══════════════════════════════════════════
     시작
     ══════════════════════════════════════════ */
  store.onStatus(applyStatus);
  store.onBooks(handleBooks);
  store.onAuth(applyAuth);
  store.init();
})();
