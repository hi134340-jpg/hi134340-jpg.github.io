/*!
 * store.js — 2027 만다라트 저장소 레이어
 *
 *   기본: 이 브라우저의 localStorage에 키마다 따로 저장 (cell_a1, done_a1, ... — 미니앱과 같은 키 이름)
 *   확장: firebase-config.js에 Firebase 설정을 넣으면 Firestore와 실시간 양방향 동기화가 켜집니다.
 *
 * 구조
 *   - 창고는 언제나 "키 하나 = 값 하나(문자열)" 입니다.
 *   - 다른 기기에서 바뀐 값은 onSnapshot으로 받아 localStorage에도 캐시하고 구독자에게 알립니다.
 *   - 이 기기에서 바꾼 값은 즉시 localStorage에 저장하고, Firestore가 켜져 있으면 같은 키 문서에 씁니다.
 *   - 문서 1개 = 칸 1개(컬렉션 mandalart2027 / 문서 ID = 키)라서 여러 기기가 서로 다른 칸을
 *     동시에 고쳐도 서로 덮어쓰지 않습니다.
 *
 * 사용법
 *   var store = window.MandalartStore.create({ firebaseConfig: window.FIREBASE_CONFIG, syncOptions: window.MANDALART_SYNC });
 *   store.init();
 *   store.get('cell_a1');                 // 없으면 null
 *   store.set('cell_a1', '새 내용');
 *   store.subscribe(function (ev) { ... }); // ev = { key, value, source: 'local' | 'remote' | 'tab' }
 *   store.onStatus(function (status, mode) { ... }); // status: 'local' | 'connecting' | 'synced' | 'error'
 */
(function (global) {
  'use strict';

  var KEY_RE = /^(cell|done)_[a-z0-9_]+$/;
  var TS_SUFFIX = '@ts'; /* 마지막 저장 시각용 보조 키 (KEY_RE에는 걸리지 않는 문자를 씁니다) */
  var SDK_BASE = 'https://www.gstatic.com/firebasejs/10.12.5/';

  function safeLocalStorage() {
    try {
      var t = '__mandalart_probe__';
      global.localStorage.setItem(t, '1');
      global.localStorage.removeItem(t);
      return global.localStorage;
    } catch (e) {
      // 저장소가 막힌 환경(일부 시크릿 모드 등): 이번 실행 동안만 메모리에 저장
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
    var ls = safeLocalStorage();

    var cache = {};         // key -> 문자열
    var localTs = {};       // key -> 마지막으로 이 기기에서 바뀐 시각(ms)
    var listeners = [];
    var statusListeners = [];
    var status = 'local';
    var mode = 'local';
    var remoteReady = false;
    var pendingWrites = {}; // 원격 연결이 준비되기 전에 바뀐 값
    var pushDoc = null;     // function (key, value)
    var clientId = 'web-' + Math.random().toString(36).slice(2, 10);

    /* ── 1. localStorage에서 캐시 불러오기 ── */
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
      if (value !== null) {
        if (mode === 'firestore') {
          if (remoteReady && pushDoc) pushDoc(key, value);
          else pendingWrites[key] = value;
        }
      }
      emit(key, value, 'local');
    }

    /* 원격/다른 탭에서 받은 값 반영 (localStorage 캐시 + 구독자 알림) */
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

    /* ── 같은 브라우저의 다른 탭에서 바뀐 값 (localStorage storage 이벤트) ── */
    try {
      global.addEventListener('storage', function (ev) {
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
    function connectFirestore() {
      mode = 'firestore';
      setStatus('connecting');

      Promise.all([
        import(SDK_BASE + 'firebase-app.js'),
        import(SDK_BASE + 'firebase-firestore.js'),
        syncOpts.anonymousAuth ? import(SDK_BASE + 'firebase-auth.js') : Promise.resolve(null)
      ]).then(function (mods) {
        var appMod = mods[0], fsMod = mods[1], authMod = mods[2];
        var app = appMod.initializeApp(config);
        var db;
        try {
          db = fsMod.initializeFirestore(app, {
            localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() })
          });
        } catch (e) {
          db = fsMod.getFirestore(app);
        }
        var authReady = Promise.resolve();
        if (authMod) {
          var auth = authMod.getAuth(app);
          if (!auth.currentUser) {
            authReady = authMod.signInAnonymously(auth).catch(function (e) {
              if (global.console) console.warn('[store] 익명 로그인 실패 — Firebase Console > Authentication에서 익명 로그인을 켰는지 확인하세요.', e);
            });
          }
        }
        return authReady.then(function () { return { db: db, fs: fsMod }; });
      }).then(function (ctx) {
        var db = ctx.db, fs = ctx.fs;
        var colRef = fs.collection(db, collectionName);

        pushDoc = function (key, value) {
          if (value === null || value === undefined) return;
          fs.setDoc(fs.doc(colRef, key), {
            value: String(value),
            updatedAt: Date.now(),
            by: clientId
          }).catch(function (e) {
            if (global.console) console.warn('[store] Firestore 저장 실패: ' + key, e);
            setStatus('error');
          });
        };

        fs.onSnapshot(colRef, { includeMetadataChanges: true }, function (snap) {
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
              if (localNewer) {
                // 이 기기에서 오프라인으로 바꾼 값이 더 최근이면 그 값을 올린다
                pushLater[key] = true;
              } else {
                applyExternal(key, rval, 'remote', data.updatedAt || Date.now());
              }
            });
            // 원격에 없는 이 기기 값(처음 연결 전에 로컬에만 있던 값)도 올린다
            Object.keys(cache).forEach(function (key) {
              if (!remoteKeys[key]) pushLater[key] = true;
            });
            pendingWrites = {};
            remoteReady = true;
            Object.keys(pushLater).forEach(function (key) { pushDoc(key, cache[key]); });
            setStatus('synced');
            return;
          }

          if (fromCache) return; /* 서버 기준 스냅샷이 아니면 로컬 에코만 지나가는 중 */

          /* 이후: 바뀐 문서만 반영 */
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
          setStatus('error');
        });
      }).catch(function (err) {
        if (global.console) console.warn('[store] Firebase를 시작하지 못해 이 기기 저장 모드로 동작합니다.', err);
        mode = 'local';
        setStatus('error');
      });
    }

    function init() {
      if (isConfigUsable(config)) connectFirestore();
      else setStatus('local');
      return Promise.resolve();
    }

    return {
      init: init,
      get: get,
      set: set,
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
      getStatus: function () { return status; },
      getMode: function () { return mode; }
    };
  }

  global.MandalartStore = { create: createStore };
})(window);
