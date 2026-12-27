/*!
 * store.js — 밀린 독서 모임 저장소
 *
 *   · 누구나 읽기: Firebase 설정이 있으면 로그인 없이도 Firestore(milledBookclub)를 실시간 구독합니다.
 *   · 관리자만 쓰기: hi134340@gmail.com 구글 로그인 상태에서만 책 추가·수정·완독 토글·삭제가 가능합니다.
 *   · 초기 데이터: Firestore가 비어 있으면 노션에서 추출한 defaults.js 스냅샷을 보여 주고,
 *     관리자가 로그인하면 그 스냅샷을 Firestore로 한 번 옮겨(seed) 이후 모두가 같은 데이터를 실시간으로 봅니다.
 *
 * 상태(status)
 *   'connecting' | 'synced' | 'snapshot' | 'seeding' | 'error' | 'local'
 *
 * 사용법
 *   var store = window.MilledStore.create({ firebaseConfig: window.FIREBASE_CONFIG, syncOptions: window.MILLED_SYNC, defaults: window.MILLED_DEFAULTS });
 *   store.onBooks(function (books) { ... });
 *   store.onAuth(function (a) { a = { resolved, busy, error, user, isAdmin } });
 *   store.onStatus(function (status) { ... });
 *   store.init();
 */
(function (global) {
  'use strict';

  var SDK_BASE = 'https://www.gstatic.com/firebasejs/10.12.5/';
  var META_ID = '_meta';

  function isConfigUsable(c) {
    return !!(c && typeof c === 'object' && c.apiKey && c.projectId);
  }

  function str(v, max) {
    v = (v == null ? '' : String(v));
    return typeof max === 'number' ? v.slice(0, max) : v;
  }

  function normalizeBook(id, d) {
    d = d || {};
    var month = str(d.month).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) month = '';
    var pages = Number(d.pages);
    if (!isFinite(pages) || pages < 0) pages = 0;
    return {
      id: id,
      order: Number(d.order) || 0,
      title: str(d.title, 200),
      author: str(d.author, 120),
      publisher: str(d.publisher, 120),
      category: str(d.category, 60),
      pages: Math.round(pages),
      month: month,
      done: !!d.done,
      member: str(d.member, 40),
      cover: str(d.cover),
      notionUrl: str(d.notionUrl),
      excluded: !!d.excluded
    };
  }

  function cleanBookData(data) {
    data = data || {};
    var month = str(data.month).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) month = '';
    var pages = Number(data.pages);
    if (!isFinite(pages) || pages < 0) pages = 0;
    var out = {
      title: str(data.title, 200).trim(),
      author: str(data.author, 120).trim(),
      publisher: str(data.publisher, 120).trim(),
      category: str(data.category, 60).trim(),
      pages: Math.round(pages),
      month: month,
      done: !!data.done,
      member: str(data.member, 40).trim(),
      cover: str(data.cover)
    };
    if (typeof data.notionUrl === 'string' && data.notionUrl) out.notionUrl = data.notionUrl;
    if (typeof data.excluded === 'boolean' && data.excluded) out.excluded = true;
    return out;
  }

  function createStore(options) {
    options = options || {};
    var config = options.firebaseConfig || null;
    var syncOpts = options.syncOptions || {};
    var collectionName = syncOpts.collection || 'milledBookclub';
    var allowedEmail = String(syncOpts.allowedEmail || 'hi134340@gmail.com').trim().toLowerCase();
    var defaults = options.defaults || { books: [] };
    var defaultBooks = (defaults.books || []).slice();

    var books = defaultBooks.slice();
    var remoteHasData = false;
    var remoteSeeded = false;
    var status = 'connecting';
    var mode = 'local';

    var bookListeners = [];
    var statusListeners = [];
    var authListeners = [];
    var authState = { resolved: false, busy: false, error: '', user: null, isAdmin: false };

    var appMod = null, authMod = null, fsMod = null;
    var app = null, auth = null, db = null;
    var unsubBooks = null;
    var seedingPromise = null;
    var seeding = false;
    var started = false;

    /* ── 알림 ── */
    function emitBooks() {
      var list = books.slice();
      for (var i = 0; i < bookListeners.length; i++) {
        try { bookListeners[i](list); } catch (e) { if (global.console) console.error(e); }
      }
    }
    function setStatus(next) {
      if (status === next) return;
      status = next;
      for (var i = 0; i < statusListeners.length; i++) {
        try { statusListeners[i](status); } catch (e) { if (global.console) console.error(e); }
      }
    }
    function getStatus() { return status; }
    function authPayload() {
      return {
        resolved: authState.resolved,
        busy: authState.busy,
        error: authState.error,
        user: authState.user ? { email: authState.user.email, uid: authState.user.uid, name: authState.user.name } : null,
        isAdmin: authState.isAdmin
      };
    }
    function emitAuth() {
      var p = authPayload();
      for (var i = 0; i < authListeners.length; i++) {
        try { authListeners[i](p); } catch (e) { if (global.console) console.error(e); }
      }
    }

    /* ── Firestore 연결 ── */
    function handleSnapshot(snap) {
      var fromCache = !!(snap.metadata && snap.metadata.fromCache);
      var list = [];
      var meta = null;
      snap.forEach(function (d) {
        var data = d.data() || {};
        if (d.id === META_ID || data.type === 'meta' || d.id.charAt(0) === '_') {
          if (d.id === META_ID || data.type === 'meta') meta = data;
          return;
        }
        list.push(normalizeBook(d.id, data));
      });

      if (list.length > 0) {
        remoteHasData = true;
        remoteSeeded = true;
        books = list;
        setStatus('synced');
        emitBooks();
        return;
      }

      /* 빈 컬렉션 */
      if (fromCache && !remoteHasData) {
        /* 아직 서버 확인 전인 로컬 캐시 빈 스냅샷 → 서버 응답을 기다림 */
        return;
      }
      remoteHasData = false;
      remoteSeeded = !!meta;
      if (remoteSeeded) {
        /* 관리자가 모든 책을 지워 정말 비어 있는 상태 */
        books = [];
        setStatus('synced');
        emitBooks();
        return;
      }
      /* Firestore에 아직 데이터 없음 → 노션 스냅샷 표시 */
      books = defaultBooks.slice();
      emitBooks();
      if (authState.isAdmin) {
        seedDefaults();
      } else {
        setStatus('snapshot');
      }
    }

    function connectFirestore() {
      if (!app || !fsMod || db) return;
      try {
        db = fsMod.getFirestore(app);
      } catch (e) {
        if (global.console) console.warn('[milled] Firestore 시작 실패', e);
        setStatus('error');
        return;
      }
      var colRef = fsMod.collection(db, collectionName);
      /* 모두에게 공개된 읽기 — 로그인 없이도 실시간 구독 */
      unsubBooks = fsMod.onSnapshot(colRef, function (snap) {
        handleSnapshot(snap);
      }, function (err) {
        if (global.console) console.warn('[milled] Firestore 구독 오류', err);
        if (!remoteHasData) {
          books = defaultBooks.slice();
          emitBooks();
        }
        setStatus('error');
      });
    }

    function seedDefaults() {
      if (seedingPromise) return seedingPromise;
      if (!db || !fsMod || !authState.isAdmin) return Promise.resolve();
      seeding = true;
      setStatus('seeding');
      var now = Date.now();
      var entries = [[META_ID, {
        type: 'meta', club: 'milled', seededFrom: 'notion', seededAt: now, count: defaultBooks.length
      }]];
      defaultBooks.forEach(function (b) {
        var payload = cleanBookData(b);
        payload.type = 'book';
        payload.order = Number(b.order) || 0;
        payload.createdAt = now;
        payload.updatedAt = now;
        entries.push([b.id, payload]);
      });

      seedingPromise = (function () {
        var chain = Promise.resolve();
        var chunk = 80;
        for (var start = 0; start < entries.length; start += chunk) {
          (function (slice) {
            chain = chain.then(function () {
              var batch = fsMod.writeBatch(db);
              slice.forEach(function (pair) {
                batch.set(fsMod.doc(fsMod.collection(db, collectionName), pair[0]), pair[1]);
              });
              return batch.commit();
            });
          })(entries.slice(start, start + chunk));
        }
        return chain;
      })().then(function () {
        seeding = false;
        seedingPromise = null;
        remoteSeeded = true;
      }).catch(function (err) {
        if (global.console) console.warn('[milled] 초기 데이터를 Firestore에 저장하지 못했어요', err);
        seeding = false;
        seedingPromise = null;
        setStatus('error');
        authState.error = 'Firestore에 초기 데이터를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
        emitAuth();
      });
      return seedingPromise;
    }

    /* ── 인증 (관리자만) ── */
    function authMessage(err) {
      var code = (err && err.code) || '';
      if (code === 'auth/unauthorized-domain') return '이 사이트 주소는 아직 로그인이 허용되지 않았어요.';
      if (code === 'auth/operation-not-allowed') return 'Google 로그인이 아직 켜져 있지 않아요.';
      if (code === 'auth/network-request-failed') return '인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
      if (code === 'auth/too-many-requests') return '로그인 시도가 많았어요. 잠시 뒤 다시 시도해 주세요.';
      if (code === 'auth/popup-blocked') return '팝업이 막혀 있어요. 다시 눌러 주세요.';
      return '로그인에 실패했어요. 잠시 후 다시 시도해 주세요.';
    }

    function handleUser(user) {
      authState.resolved = true;
      authState.busy = false;
      if (!user) {
        authState.user = null;
        authState.isAdmin = false;
        emitAuth();
        return;
      }
      var email = String(user.email || '').toLowerCase();
      if (email === allowedEmail) {
        authState.user = { email: user.email || '', uid: user.uid || '', name: user.displayName || '' };
        authState.isAdmin = true;
        authState.error = '';
        emitAuth();
        /* Firestore가 비어 있다는 걸 이미 확인했다면 바로 초기 데이터를 옮긴다 */
        if (!remoteHasData && !remoteSeeded && !seeding && status !== 'connecting' && status !== 'local') {
          seedDefaults();
        }
        return;
      }
      /* 다른 구글 계정 → 즉시 로그아웃하고 안내 */
      authState.user = null;
      authState.isAdmin = false;
      authState.error = '허용된 계정이 아니에요. ' + allowedEmail + ' 계정으로만 편집할 수 있어요.';
      emitAuth();
      if (auth && authMod) authMod.signOut(auth).catch(function () {});
    }

    function signIn() {
      if (mode !== 'firebase' || !auth || !authMod) {
        authState.error = 'Firebase를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 새로고침해 주세요.';
        emitAuth();
        return Promise.resolve();
      }
      authState.error = '';
      authState.busy = true;
      emitAuth();
      var provider = new authMod.GoogleAuthProvider();
      try { provider.setCustomParameters({ prompt: 'select_account' }); } catch (e) {}
      return authMod.signInWithPopup(auth, provider).then(function () {
        authState.busy = false;
        emitAuth();
      }).catch(function (err) {
        var code = (err && err.code) || '';
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          authState.busy = true;
          emitAuth();
          return authMod.signInWithRedirect(auth, provider).catch(function (e2) {
            authState.busy = false;
            authState.error = authMessage(e2);
            emitAuth();
          });
        }
        authState.busy = false;
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          emitAuth();
          return;
        }
        if (global.console) console.warn('[milled] 로그인 오류', err);
        authState.error = authMessage(err);
        emitAuth();
      });
    }

    function signOut() {
      if (mode !== 'firebase' || !auth || !authMod) return Promise.resolve();
      authState.busy = false;
      authState.error = '';
      return authMod.signOut(auth).catch(function (e) {
        if (global.console) console.warn('[milled] 로그아웃 오류', e);
      }).then(function () { handleUser(null); });
    }

    /* ── 쓰기 (관리자 전용) ── */
    function ensureWritable() {
      if (!authState.isAdmin) return Promise.reject(new Error('관리자만 편집할 수 있어요.'));
      if (mode !== 'firebase' || !db || !fsMod) return Promise.reject(new Error('Firebase에 연결되어 있지 않아요.'));
      if (seedingPromise) return seedingPromise.then(function () {});
      return Promise.resolve();
    }

    function addBook(data) {
      return ensureWritable().then(function () {
        var ref = fsMod.doc(fsMod.collection(db, collectionName));
        var now = Date.now();
        var maxOrder = 0;
        books.forEach(function (b) { if ((Number(b.order) || 0) > maxOrder) maxOrder = Number(b.order) || 0; });
        var payload = cleanBookData(data);
        payload.type = 'book';
        payload.order = maxOrder + 1;
        payload.createdAt = now;
        payload.updatedAt = now;
        return fsMod.setDoc(ref, payload).then(function () { return ref.id; });
      });
    }

    function updateBook(id, patch) {
      return ensureWritable().then(function () {
        var ref = fsMod.doc(fsMod.collection(db, collectionName), id);
        var payload = {};
        Object.keys(patch || {}).forEach(function (k) {
          if (k === 'id' || k === 'type' || k === 'createdAt') return;
          payload[k] = patch[k];
        });
        payload.updatedAt = Date.now();
        return fsMod.setDoc(ref, payload, { merge: true });
      });
    }

    function toggleDone(id) {
      var target = null;
      books.forEach(function (b) { if (b.id === id) target = b; });
      if (!target) return Promise.reject(new Error('책을 찾을 수 없어요.'));
      return updateBook(id, { done: !target.done });
    }

    function deleteBook(id) {
      return ensureWritable().then(function () {
        var ref = fsMod.doc(fsMod.collection(db, collectionName), id);
        return fsMod.deleteDoc(ref);
      });
    }

    /* ── 시작 ── */
    function init() {
      if (started) return Promise.resolve();
      started = true;
      if (!isConfigUsable(config)) {
        mode = 'local';
        authState.resolved = true;
        setStatus('local');
        emitAuth();
        return Promise.resolve();
      }
      mode = 'firebase';
      emitBooks();
      setStatus('connecting');

      /* 로컬 캐시 빈 스냅샷만 오고 서버 응답이 없을 때(오프라인)를 대비한 안전망 */
      var fallbackTimer = global.setTimeout(function () {
        if (status === 'connecting') setStatus('snapshot');
      }, 4500);

      return Promise.all([
        import(SDK_BASE + 'firebase-app.js'),
        import(SDK_BASE + 'firebase-auth.js'),
        import(SDK_BASE + 'firebase-firestore.js')
      ]).then(function (mods) {
        appMod = mods[0]; authMod = mods[1]; fsMod = mods[2];
        app = appMod.initializeApp(config);
        auth = authMod.getAuth(app);
        try {
          auth.languageCode = 'ko';
          authMod.setPersistence(auth, authMod.browserLocalPersistence).catch(function () {});
        } catch (e) {}
        authMod.getRedirectResult(auth).catch(function (e) {
          var code = (e && e.code) || '';
          if (code && code !== 'auth/no-auth-event' && code !== 'auth/popup-closed-by-user') {
            if (global.console) console.warn('[milled] 리디렉션 로그인 오류', e);
            authState.error = authMessage(e);
            emitAuth();
          }
        });
        connectFirestore();
        authMod.onAuthStateChanged(auth, handleUser);
      }).catch(function (err) {
        if (global.console) console.warn('[milled] Firebase를 불러오지 못했습니다.', err);
        authState.resolved = true;
        authState.error = 'Firebase를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 새로고침해 주세요.';
        emitAuth();
        if (!remoteHasData) {
          books = defaultBooks.slice();
          emitBooks();
        }
        setStatus('error');
      });
    }

    return {
      init: init,
      getBooks: function () { return books.slice(); },
      getStatus: getStatus,
      getMode: function () { return mode; },
      getAllowedEmail: function () { return allowedEmail; },
      isAdmin: function () { return authState.isAdmin; },
      onBooks: function (fn) { return this.subscribeBooks(fn); },
      subscribeBooks: function (fn) {
        bookListeners.push(fn);
        try { fn(books.slice()); } catch (e) {}
        return function () { var i = bookListeners.indexOf(fn); if (i >= 0) bookListeners.splice(i, 1); };
      },
      onStatus: function (fn) {
        statusListeners.push(fn);
        try { fn(status); } catch (e) {}
        return function () { var i = statusListeners.indexOf(fn); if (i >= 0) statusListeners.splice(i, 1); };
      },
      onAuth: function (fn) {
        authListeners.push(fn);
        try { fn(authPayload()); } catch (e) {}
        return function () { var i = authListeners.indexOf(fn); if (i >= 0) authListeners.splice(i, 1); };
      },
      signIn: signIn,
      signOut: signOut,
      addBook: addBook,
      updateBook: updateBook,
      toggleDone: toggleDone,
      deleteBook: deleteBook
    };
  }

  global.MilledStore = { create: createStore };
})(window);
