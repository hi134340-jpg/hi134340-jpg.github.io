/*!
 * store.js — 2027 만다라트 저장소 + 구글 로그인 잠금 + Firestore 실시간 동기화
 *
 *   · Firebase 설정이 있으면 구글 로그인(팝업, 막히면 리디렉션)으로 잠금을 풉니다.
 *     - allowedEmail(기본 hi134340@gmail.com) 계정만 통과
 *     - 다른 계정으로 로그인하면 즉시 signOut() 하고 안내 문구를 띄웁니다
 *   · 로그인된 동안에만 localStorage 캐시를 읽고, Firestore 컬렉션(mandalart2027)을 실시간 구독합니다.
 *   · 로그아웃하면 구독을 끊고, 이 기기의 캐시(localStorage)도 비워 내용이 남지 않게 합니다.
 *   · 설정이 없으면(로컬 개발 등) 예전처럼 이 브라우저 저장소만으로 동작합니다.
 *
 * 상태(status)
 *   'locked' | 'connecting' | 'synced' | 'error' | 'local'
 *
 * 사용법
 *   var store = window.MandalartStore.create({ firebaseConfig: window.FIREBASE_CONFIG, syncOptions: window.MANDALART_SYNC });
 *   store.onAuth(function (a) { a = { resolved, user: {email, uid, name} | null, error, busy } });
 *   store.onStatus(function (status, mode) { ... });
 *   store.init();
 *   store.signIn(); store.signOut();
 */
(function (global) {
  'use strict';

  var KEY_RE = /^(cell|done)_[a-z0-9_]+$/;
  var TS_SUFFIX = '@ts';
  var SDK_BASE = 'https://www.gstatic.com/firebasejs/10.12.5/';

  function safeLocalStorage() {
    try {
      var t = '__mandalart_probe__';
      global.localStorage.setItem(t, '1');
      global.localStorage.removeItem(t);
      return global.localStorage;
    } catch (e) {
      var mem = {};
      return {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
        setItem: function (k, v) { mem[k] = String(v); },
        removeItem: function (k) { delete mem[k]; },
        key: function (i) { return Object.keys(mem)[i] || null; },
        get length() { return Object.keys(mem).length; }
      };
    }
  }

  function isConfigUsable(c) {
    return !!(c && typeof c === 'object' && c.apiKey && c.projectId);
  }

  function createStore(options) {
    options = options || {};
    var config = options.firebaseConfig || null;
    var syncOpts = options.syncOptions || {};
    var collectionName = syncOpts.collection || 'mandalart2027';
    var allowedEmail = String(syncOpts.allowedEmail || 'hi134340@gmail.com').trim();
    var allowedLower = allowedEmail.toLowerCase();
    var ls = safeLocalStorage();

    /* ── 값 캐시 ── */
    var cache = {};         // key -> 문자열
    var localTs = {};       // key -> 마지막으로 이 기기에서 바뀐 시각(ms)
    var listeners = [];
    var statusListeners = [];
    var authListeners = [];
    var status = 'locked';
    var mode = 'local';     // 'local' | 'firebase'
    var remoteReady = false;
    var pendingWrites = {};
    var pushDoc = null;
    var clientId = 'web-' + Math.random().toString(36).slice(2, 10);

    /* ── 로그인/Firebase 상태 ── */
    var appMod = null, authMod = null, fsMod = null;
    var app = null, auth = null, db = null, unsubDocs = null;
    var authUser = null;
    var authError = '';
    var authResolved = false;
    var authBusy = false;

    /* ── 구독 알림 ── */
    function emit(key, value, source) {
      var ev = { key: key, value: value, source: source };
      for (var n = 0; n < listeners.length; n++) {
        try { listeners[n](ev); } catch (e) { if (global.console) console.error(e); }
      }
    }
    function setStatus(next) {
      if (status === next) return;
      status = next;
      for (var n = 0; n < statusListeners.length; n++) {
        try { statusListeners[n](status, mode); } catch (e) { if (global.console) console.error(e); }
      }
    }
    function authPayload() {
      return {
        resolved: authResolved,
        busy: authBusy,
        error: authError,
        user: authUser ? { email: authUser.email || '', uid: authUser.uid || '', name: authUser.displayName || '' } : null
      };
    }
    function notifyAuth() {
      var p = authPayload();
      for (var n = 0; n < authListeners.length; n++) {
        try { authListeners[n](p); } catch (e) { if (global.console) console.error(e); }
      }
    }

    /* ── 캐시 불러오기/비우기 ── */
    function loadCache() {
      try {
        var loaded = [];
        for (var i = 0; i < ls.length; i++) {
          var k = ls.key(i);
          if (k && KEY_RE.test(k)) loaded.push(k);
        }
        loaded.forEach(function (key) {
          cache[key] = ls.getItem(key);
          var ts = Number(ls.getItem(key + TS_SUFFIX) || 0);
          localTs[key] = isFinite(ts) ? ts : 0;
        });
      } catch (e) { /* ignore */ }
    }

    function clearCacheAndLocal() {
      Object.keys(cache).forEach(function (key) {
        try { ls.removeItem(key); ls.removeItem(key + TS_SUFFIX); } catch (e) {}
      });
      cache = {};
      localTs = {};
      pendingWrites = {};
    }

    /* ── 로컬 읽기/쓰기 ── */
    function get(key) {
      return Object.prototype.hasOwnProperty.call(cache, key) ? cache[key] : null;
    }

    function writeLocal(key, value) {
      if (value === null) {
        delete cache[key];
        delete localTs[key];
        try { ls.removeItem(key); ls.removeItem(key + TS_SUFFIX); } catch (e) {}
      } else {
        cache[key] = value;
        localTs[key] = Date.now();
        try { ls.setItem(key, value); ls.setItem(key + TS_SUFFIX, String(localTs[key])); } catch (e) {}
      }
    }

    function set(key, value) {
      if (!KEY_RE.test(key)) return;
      value = (value === null || value === undefined) ? null : String(value);
      var prev = get(key);
      if (prev === value) return;
      writeLocal(key, value);
      if (value !== null && mode === 'firebase' && authUser) {
        if (remoteReady && pushDoc) pushDoc(key, value);
        else pendingWrites[key] = value;
      }
      emit(key, value, 'local');
    }

    function applyExternal(key, value, source, updatedAt) {
      if (!KEY_RE.test(key)) return;
      if (value === null || value === undefined) {
        if (!Object.prototype.hasOwnProperty.call(cache, key)) return;
        delete cache[key]; delete localTs[key];
        try { ls.removeItem(key); ls.removeItem(key + TS_SUFFIX); } catch (e) {}
        emit(key, null, source);
        return;
      }
      value = String(value);
      if (cache[key] === value) {
        if (updatedAt) localTs[key] = updatedAt;
        return;
      }
      cache[key] = value;
      localTs[key] = updatedAt || Date.now();
      try { ls.setItem(key, value); ls.setItem(key + TS_SUFFIX, String(localTs[key])); } catch (e) {}
      emit(key, value, source);
    }

    /* ── 같은 브라우저의 다른 탭에서 바뀐 값 ── */
    try {
      global.addEventListener('storage', function (ev) {
        if (mode !== 'firebase' || !authUser) return;   /* 잠겨 있으면 무시 */
        var key = ev.key;
        if (!key || !KEY_RE.test(key)) return;
        if (ev.newValue === null) {
          if (Object.prototype.hasOwnProperty.call(cache, key)) {
            delete cache[key]; delete localTs[key];
            emit(key, null, 'tab');
          }
          return;
        }
        var ts = Number(ls.getItem(key + TS_SUFFIX) || 0);
        applyExternal(key, ev.newValue, 'tab', isFinite(ts) ? ts : 0);
      });
    } catch (e) { /* ignore */ }

    /* ── Firestore 실시간 동기화 ── */
    function disconnectFirestore() {
      if (unsubDocs) { try { unsubDocs(); } catch (e) {} unsubDocs = null; }
      pushDoc = null;
      pendingWrites = {};
      remoteReady = false;
      if (db && fsMod) {
        try {
          var d = db;
          db = null;
          Promise.resolve(fsMod.terminate(d)).catch(function () {});
        } catch (e) { db = null; }
      } else {
        db = null;
      }
    }

    function connectFirestore() {
      if (!app || !fsMod || !authUser) return;
      disconnectFirestore();
      setStatus('connecting');
      try {
        db = fsMod.getFirestore(app);
      } catch (e) {
        if (global.console) console.warn('[store] Firestore 시작 실패', e);
        setStatus('error');
        return;
      }
      var dbRef = db;
      var colRef = fsMod.collection(dbRef, collectionName);

      pushDoc = function (key, value) {
        if (value === null || value === undefined || !dbRef) return;
        fsMod.setDoc(fsMod.doc(colRef, key), {
          value: String(value),
          updatedAt: Date.now(),
          by: clientId
        }).catch(function (e) {
          if (global.console) console.warn('[store] Firestore 저장 실패: ' + key, e);
          if (e && e.code === 'permission-denied') {
            authError = '허용된 계정이 아닙니다 (' + allowedEmail + '만 접근 가능)';
            notifyAuth();
          }
          setStatus('error');
        });
      };

      unsubDocs = fsMod.onSnapshot(colRef, { includeMetadataChanges: true }, function (snap) {
        if (!authUser || db !== dbRef) return;
        var fromCache = !!(snap.metadata && snap.metadata.fromCache);

        if (!remoteReady) {
          if (fromCache) {
            /* 오프라인 캐시 스냅샷: 서버와 합치기 전이라 화면에 빈 칸만 미리 채워 둔다 */
            snap.forEach(function (d) {
              var key = d.id;
              if (!KEY_RE.test(key)) return;
              if (Object.prototype.hasOwnProperty.call(cache, key)) return;
              var cdata = d.data() || {};
              if (typeof cdata.value === 'string') {
                applyExternal(key, cdata.value, 'remote', cdata.updatedAt || Date.now());
              }
            });
            return;
          }

          /* 첫 서버 스냅샷: 원격 값과 이 기기의 값을 합친다 */
          var remoteKeys = {};
          var pushLater = {};
          snap.forEach(function (d) {
            var key = d.id;
            if (!KEY_RE.test(key)) return;
            remoteKeys[key] = true;
            var data = d.data() || {};
            var rval = (typeof data.value === 'string') ? data.value : null;
            if (rval === null) return;
            if (Object.prototype.hasOwnProperty.call(pendingWrites, key)) { pushLater[key] = true; return; }
            var hasLocal = Object.prototype.hasOwnProperty.call(cache, key);
            var localNewer = hasLocal && cache[key] !== rval && localTs[key] > (data.updatedAt || 0);
            if (localNewer) pushLater[key] = true;
            else applyExternal(key, rval, 'remote', data.updatedAt || Date.now());
          });
          /* 원격에 없는 이 기기 값(처음 연결 전에 로컬에만 있던 값)도 올린다 */
          Object.keys(cache).forEach(function (key) {
            if (!remoteKeys[key]) pushLater[key] = true;
          });
          Object.keys(pendingWrites).forEach(function (key) { pushLater[key] = true; });
          pendingWrites = {};
          remoteReady = true;
          Object.keys(pushLater).forEach(function (key) { pushDoc(key, cache[key]); });
          setStatus('synced');
          return;
        }

        if (fromCache) return;

        snap.docChanges().forEach(function (ch) {
          if (ch.type === 'removed') return;
          var key = ch.doc.id;
          if (!KEY_RE.test(key)) return;
          var data = ch.doc.data() || {};
          if (typeof data.value === 'string') {
            applyExternal(key, data.value, 'remote', data.updatedAt || Date.now());
          }
        });
        setStatus('synced');
      }, function (err) {
        if (global.console) console.warn('[store] 실시간 연결 오류', err);
        if (err && err.code === 'permission-denied') {
          authError = '허용된 계정이 아닙니다 (' + allowedEmail + '만 접근 가능)';
          notifyAuth();
        }
        setStatus('error');
      });
    }

    /* ── 인증 ── */
    function authMessage(err) {
      var code = (err && err.code) || '';
      if (code === 'auth/unauthorized-domain') return '이 사이트 주소는 아직 로그인이 허용되지 않았어요.';
      if (code === 'auth/operation-not-allowed') return 'Google 로그인이 아직 켜져 있지 않아요.';
      if (code === 'auth/network-request-failed') return '인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
      if (code === 'auth/too-many-requests') return '로그인 시도가 많았어요. 잠시 뒤 다시 시도해 주세요.';
      return '로그인에 실패했어요. 잠시 후 다시 시도해 주세요.';
    }

    function handleUser(user) {
      authResolved = true;
      var email = user && user.email ? String(user.email).toLowerCase() : '';
      if (user && email === allowedLower) {
        var sameUser = !!(authUser && authUser.uid === user.uid);
        authUser = user;
        authError = '';
        authBusy = false;
        if (!sameUser) loadCache();
        notifyAuth();
        if (!sameUser) connectFirestore();
        return;
      }
      if (user) {
        /* 다른 구글 계정 → 즉시 로그아웃하고 안내 */
        authUser = null;
        authError = '허용된 계정이 아닙니다 (' + allowedEmail + '만 접근 가능)';
        authBusy = false;
        disconnectFirestore();
        clearCacheAndLocal();
        setStatus('locked');
        notifyAuth();
        if (authMod && auth) {
          authMod.signOut(auth).catch(function () {});
        }
        return;
      }
      /* 로그아웃 상태 */
      authUser = null;
      authBusy = false;
      disconnectFirestore();
      clearCacheAndLocal();
      setStatus('locked');
      notifyAuth();
    }

    function signIn() {
      if (mode !== 'firebase' || !auth || !authMod) {
        authError = 'Firebase 설정을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';
        notifyAuth();
        return Promise.resolve();
      }
      authError = '';
      authBusy = true;
      notifyAuth();
      var provider = new authMod.GoogleAuthProvider();
      try { provider.setCustomParameters({ prompt: 'select_account' }); } catch (e) {}
      return authMod.signInWithPopup(auth, provider).then(function () {
        authBusy = false;
        notifyAuth();
      }).catch(function (err) {
        var code = (err && err.code) || '';
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          /* 팝업이 막히면 같은 창에서 리디렉션으로 이어서 로그인 */
          authBusy = true;
          notifyAuth();
          return authMod.signInWithRedirect(auth, provider).catch(function (e2) {
            authBusy = false;
            authError = authMessage(e2);
            notifyAuth();
          });
        }
        authBusy = false;
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          notifyAuth();
          return;
        }
        if (global.console) console.warn('[store] 로그인 오류', err);
        authError = authMessage(err);
        notifyAuth();
      });
    }

    function signOut() {
      if (mode !== 'firebase' || !auth || !authMod) return Promise.resolve();
      authError = '';
      authBusy = false;
      return authMod.signOut(auth).catch(function (e) {
        if (global.console) console.warn('[store] 로그아웃 오류', e);
      }).then(function () {
        handleUser(null);
      });
    }

    /* ── 시작 ── */
    function init() {
      if (!isConfigUsable(config)) {
        /* 설정 없음 → 예전처럼 이 기기 저장 모드 (잠금 없음) */
        mode = 'local';
        authResolved = true;
        loadCache();
        setStatus('local');
        notifyAuth();
        return Promise.resolve();
      }
      mode = 'firebase';
      setStatus('locked');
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
            if (global.console) console.warn('[store] 리디렉션 로그인 오류', e);
            authError = authMessage(e);
            notifyAuth();
          }
        });
        authMod.onAuthStateChanged(auth, handleUser);
      }).catch(function (err) {
        if (global.console) console.warn('[store] Firebase를 불러오지 못했습니다.', err);
        authResolved = true;
        authError = 'Firebase를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 새로고침해 주세요.';
        notifyAuth();
        setStatus('error');
      });
    }

    return {
      init: init,
      get: get,
      set: set,
      signIn: signIn,
      signOut: signOut,
      subscribe: function (fn) {
        listeners.push(fn);
        return function () {
          var idx = listeners.indexOf(fn);
          if (idx >= 0) listeners.splice(idx, 1);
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
      onAuth: function (fn) {
        authListeners.push(fn);
        try { fn(authPayload()); } catch (e) {}
        return function () {
          var idx = authListeners.indexOf(fn);
          if (idx >= 0) authListeners.splice(idx, 1);
        };
      },
      getStatus: function () { return status; },
      getMode: function () { return mode; },
      getAllowedEmail: function () { return allowedEmail; }
    };
  }

  global.MandalartStore = { create: createStore };
})(window);
