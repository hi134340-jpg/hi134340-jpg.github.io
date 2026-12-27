/*!
 * store.js — 독서모임 책장 저장소
 *
 *   · Firestore `bookshelf` 컬렉션을 onSnapshot으로 실시간 구독합니다. (누구나 읽기 가능 — 로그인 불필요)
 *   · 관리자(hi134340@gmail.com)만 Google 로그인 후 책 추가·수정·삭제를 할 수 있습니다.
 *     - 다른 구글 계정으로 로그인하면 즉시 signOut() 하고 안내 문구를 띄웁니다.
 *   · 설정이 없으면(로컬 미리보기 등) 'local' 모드로 동작합니다.
 *
 * 상태(status): 'idle' | 'connecting' | 'live' | 'error' | 'local'
 *
 * 사용법
 *   var store = window.BookshelfStore.create({ firebaseConfig: window.FIREBASE_CONFIG, syncOptions: window.BOOKSHELF_SYNC });
 *   store.onBooks(function (books) { ... });     // 책 목록(정렬 전) 변경
 *   store.onAuth(function (auth) { ... });       // { resolved, busy, user, error }
 *   store.onStatus(function (status) { ... });
 *   store.init();
 */
(function (global) {
  'use strict';

  var SDK_BASE = 'https://www.gstatic.com/firebasejs/10.12.5/';

  function isConfigUsable(c) {
    return !!(c && typeof c === 'object' && c.apiKey && c.projectId);
  }

  function createStore(options) {
    options = options || {};
    var config = options.firebaseConfig || null;
    var syncOpts = options.syncOptions || {};
    var collectionName = syncOpts.collection || 'bookshelf';
    var allowedEmail = String(syncOpts.allowedEmail || 'hi134340@gmail.com').trim();
    var allowedLower = allowedEmail.toLowerCase();

    var books = [];
    var bookListeners = [];
    var authListeners = [];
    var statusListeners = [];

    var mode = 'local';          /* 'local' | 'firebase' */
    var status = 'idle';         /* idle | connecting | live | error | local */
    var authState = { resolved: false, busy: false, user: null, error: '' };

    var fbMods = null;           /* { app, auth, fs } */
    var fbApp = null, fbAuth = null, fbDb = null, unsubBooks = null;

    /* ── 알림 ── */
    function emitBooks(list) {
      books = list;
      for (var i = 0; i < bookListeners.length; i++) {
        try { bookListeners[i](books.slice()); } catch (e) { if (global.console) console.error(e); }
      }
    }
    function setStatus(next) {
      if (status === next) return;
      status = next;
      for (var i = 0; i < statusListeners.length; i++) {
        try { statusListeners[i](status, mode); } catch (e) { if (global.console) console.error(e); }
      }
    }
    function emitAuth() {
      var p = {
        resolved: authState.resolved,
        busy: authState.busy,
        error: authState.error,
        user: authState.user
          ? { email: authState.user.email || '', uid: authState.user.uid || '', name: authState.user.displayName || '' }
          : null
      };
      for (var i = 0; i < authListeners.length; i++) {
        try { authListeners[i](p); } catch (e) { if (global.console) console.error(e); }
      }
    }

    /* ── 문서 → 책 객체 ── */
    function toBook(id, data) {
      data = data || {};
      function str(v) { return typeof v === 'string' ? v : ''; }
      return {
        id: id,
        title: str(data.title),
        author: str(data.author),
        publisher: str(data.publisher),
        readDate: str(data.readDate),
        memo: str(data.memo),
        cover: str(data.cover),
        order: (typeof data.order === 'number' && isFinite(data.order)) ? data.order : 0,
        createdAt: (typeof data.createdAt === 'number' && isFinite(data.createdAt)) ? data.createdAt : 0,
        updatedAt: (typeof data.updatedAt === 'number' && isFinite(data.updatedAt)) ? data.updatedAt : 0
      };
    }

    /* ── 인증 ── */
    function authMessage(err) {
      var code = (err && err.code) || '';
      if (code === 'auth/unauthorized-domain') return '이 사이트 주소는 아직 로그인이 허용되지 않았어요.';
      if (code === 'auth/operation-not-allowed') return 'Google 로그인이 아직 켜져 있지 않아요.';
      if (code === 'auth/network-request-failed') return '인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
      if (code === 'auth/too-many-requests') return '로그인 시도가 많았어요. 잠시 뒤 다시 시도해 주세요.';
      if (code === 'auth/popup-blocked') return '팝업이 차단되어 로그인 창을 열지 못했어요. 브라우저에서 팝업을 허용해 주세요.';
      return '로그인에 실패했어요. 잠시 후 다시 시도해 주세요.';
    }

    function handleUser(user) {
      authState.resolved = true;
      authState.busy = false;
      var email = user && user.email ? String(user.email).toLowerCase() : '';
      if (user && email === allowedLower) {
        authState.user = user;
        authState.error = '';
        emitAuth();
        return;
      }
      if (user) {
        /* 다른 구글 계정 → 즉시 로그아웃하고 안내 */
        authState.user = null;
        authState.error = '허용된 계정이 아닙니다 (' + allowedEmail + '만 접근 가능)';
        emitAuth();
        if (fbMods && fbAuth) {
          try { fbMods.auth.signOut(fbAuth).catch(function () {}); } catch (e) {}
        }
        return;
      }
      authState.user = null;
      emitAuth();
    }

    function signIn() {
      if (!fbAuth || !fbMods) {
        authState.error = 'Firebase 설정을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';
        emitAuth();
        return Promise.resolve();
      }
      authState.error = '';
      authState.busy = true;
      emitAuth();
      var provider = new fbMods.auth.GoogleAuthProvider();
      try { provider.setCustomParameters({ prompt: 'select_account' }); } catch (e) {}
      return fbMods.auth.signInWithPopup(fbAuth, provider).then(function () {
        authState.busy = false;
        emitAuth();
      }).catch(function (err) {
        var code = (err && err.code) || '';
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          /* 팝업이 막히면 같은 창에서 리디렉션으로 이어서 로그인 */
          authState.busy = true;
          emitAuth();
          return fbMods.auth.signInWithRedirect(fbAuth, provider).catch(function (e2) {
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
        if (global.console) console.warn('[bookshelf] 로그인 오류', err);
        authState.error = authMessage(err);
        emitAuth();
      });
    }

    function signOut() {
      if (!fbAuth || !fbMods) return Promise.resolve();
      authState.error = '';
      authState.busy = false;
      return fbMods.auth.signOut(fbAuth).catch(function (e) {
        if (global.console) console.warn('[bookshelf] 로그아웃 오류', e);
      }).then(function () {
        handleUser(null);
      });
    }

    /* ── 쓰기 (관리자만) ── */
    function notReadyError(code) {
      var e = new Error(code || 'not-ready');
      e.code = code || 'not-ready';
      return e;
    }

    function cleanBook(data) {
      data = data || {};
      return {
        title: String(data.title || '').trim(),
        author: String(data.author || '').trim(),
        publisher: String(data.publisher || '').trim(),
        readDate: String(data.readDate || '').trim(),
        memo: String(data.memo || '').trim(),
        cover: String(data.cover || '').trim()
      };
    }

    function addBook(data) {
      if (!fbDb || !fbMods) return Promise.reject(notReadyError('not-ready'));
      if (!authState.user) return Promise.reject(notReadyError('not-admin'));
      var payload = cleanBook(data);
      var now = Date.now();
      var maxOrder = 0;
      for (var i = 0; i < books.length; i++) {
        if (books[i].order > maxOrder) maxOrder = books[i].order;
      }
      payload.order = maxOrder + 1;
      payload.createdAt = now;
      payload.updatedAt = now;
      return fbMods.fs.addDoc(fbMods.fs.collection(fbDb, collectionName), payload);
    }

    function updateBook(id, data) {
      if (!fbDb || !fbMods) return Promise.reject(notReadyError('not-ready'));
      if (!authState.user) return Promise.reject(notReadyError('not-admin'));
      var payload = cleanBook(data);
      payload.updatedAt = Date.now();
      return fbMods.fs.updateDoc(fbMods.fs.doc(fbDb, collectionName, id), payload);
    }

    function deleteBook(id) {
      if (!fbDb || !fbMods) return Promise.reject(notReadyError('not-ready'));
      if (!authState.user) return Promise.reject(notReadyError('not-admin'));
      return fbMods.fs.deleteDoc(fbMods.fs.doc(fbDb, collectionName, id));
    }

    /* ── 시작 ── */
    function init() {
      if (!isConfigUsable(config)) {
        mode = 'local';
        authState.resolved = true;
        setStatus('local');
        emitAuth();
        emitBooks([]);
        return Promise.resolve();
      }
      mode = 'firebase';
      setStatus('connecting');
      return Promise.all([
        import(SDK_BASE + 'firebase-app.js'),
        import(SDK_BASE + 'firebase-auth.js'),
        import(SDK_BASE + 'firebase-firestore.js')
      ]).then(function (mods) {
        fbMods = { app: mods[0], auth: mods[1], fs: mods[2] };
        fbApp = fbMods.app.initializeApp(config);
        fbAuth = fbMods.auth.getAuth(fbApp);
        try {
          fbAuth.languageCode = 'ko';
          fbMods.auth.setPersistence(fbAuth, fbMods.auth.browserLocalPersistence).catch(function () {});
        } catch (e) {}
        fbDb = fbMods.fs.getFirestore(fbApp);

        fbMods.auth.getRedirectResult(fbAuth).catch(function (e) {
          var code = (e && e.code) || '';
          if (code && code !== 'auth/no-auth-event' && code !== 'auth/popup-closed-by-user') {
            if (global.console) console.warn('[bookshelf] 리디렉션 로그인 오류', e);
            authState.error = authMessage(e);
            emitAuth();
          }
        });

        /* 누구나 읽기 — 로그인과 상관없이 책장을 실시간 구독 */
        unsubBooks = fbMods.fs.onSnapshot(fbMods.fs.collection(fbDb, collectionName), function (snap) {
          var list = [];
          snap.forEach(function (d) { list.push(toBook(d.id, d.data())); });
          emitBooks(list);
          setStatus('live');
        }, function (err) {
          if (global.console) console.warn('[bookshelf] 실시간 구독 오류', err);
          setStatus('error');
        });

        fbMods.auth.onAuthStateChanged(fbAuth, handleUser);
      }).catch(function (err) {
        if (global.console) console.warn('[bookshelf] Firebase를 불러오지 못했습니다.', err);
        authState.resolved = true;
        authState.error = 'Firebase를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 새로고침해 주세요.';
        emitAuth();
        setStatus('error');
      });
    }

    return {
      init: init,
      signIn: signIn,
      signOut: signOut,
      addBook: addBook,
      updateBook: updateBook,
      deleteBook: deleteBook,
      onBooks: function (fn) {
        bookListeners.push(fn);
        return function () {
          var idx = bookListeners.indexOf(fn);
          if (idx >= 0) bookListeners.splice(idx, 1);
        };
      },
      onAuth: function (fn) {
        authListeners.push(fn);
        try { fn({ resolved: authState.resolved, busy: authState.busy, error: authState.error, user: authState.user ? { email: authState.user.email || '', uid: authState.user.uid || '', name: authState.user.displayName || '' } : null }); } catch (e) {}
        return function () {
          var idx = authListeners.indexOf(fn);
          if (idx >= 0) authListeners.splice(idx, 1);
        };
      },
      onStatus: function (fn) {
        statusListeners.push(fn);
        try { fn(status, mode); } catch (e) {}
        return function () {
          var idx = statusListeners.indexOf(fn);
          if (idx >= 0) statusListeners.splice(idx, 1);
        };
      },
      getStatus: function () { return status; },
      getMode: function () { return mode; },
      getAllowedEmail: function () { return allowedEmail; }
    };
  }

  global.BookshelfStore = { create: createStore };
})(window);
