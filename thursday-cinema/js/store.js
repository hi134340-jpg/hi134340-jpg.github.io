/*!
 * store.js — 목요일엔 목요명화 저장소
 *
 *   · Firestore `thursdayCinema` 컬렉션을 onSnapshot으로 실시간 구독합니다. (누구나 읽기 가능 — 로그인 불필요)
 *   · 컬렉션은 비어 있을 때(아직 옮기기 전) 노션 스냅샷(defaults.js)을 보여 줍니다.
 *   · 관리자(hi134340@gmail.com)가 Google 로그인하면
 *       - 비어 있는 컬렉션에 노션 스냅샷을 한 번에 옮겨 담고(시드),
 *       - 상영 기록 추가·수정·삭제와 '보고 싶은 영화' 체크·추가·삭제를 할 수 있습니다.
 *     - 다른 구글 계정으로 로그인하면 즉시 signOut() 하고 안내 문구를 띄웁니다.
 *   · 설정이 없으면(로컬 미리보기 등) 'local' 모드로 동작합니다.
 *
 * 상태(status): 'idle' | 'connecting' | 'live' | 'defaults' | 'error' | 'local'
 *
 * 사용법
 *   var store = window.ThursdayCinemaStore.create({ firebaseConfig: window.FIREBASE_CONFIG, syncOptions: window.THURSDAY_SYNC });
 *   store.onData(function (data) { ... });   // { movies, wishes, source }
 *   store.onAuth(function (auth) { ... });   // { resolved, busy, user, error }
 *   store.onStatus(function (status) { ... });
 *   store.init();
 */
(function (global) {
  'use strict';

  var SDK_BASE = 'https://www.gstatic.com/firebasejs/10.12.5/';

  function isConfigUsable(c) {
    return !!(c && typeof c === 'object' && c.apiKey && c.projectId);
  }

  function defaultsSnapshot() {
    var d = global.THURSDAY_CINEMA_DEFAULTS || {};
    var movies = (d.movies || []).map(function (m, i) { return normalizeMovie(m.id || ('m' + i), m); });
    var wishes = (d.wishlist || []).map(function (w, i) { return normalizeWish(w.id || ('w' + i), w); });
    return { movies: movies, wishes: wishes };
  }

  function numOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? Math.round(n * 100) / 100 : null;
  }

  function str(v) { return typeof v === 'string' ? v : (v === null || v === undefined ? '' : String(v)); }

  function normalizeMovie(id, data) {
    data = data || {};
    var directors = [];
    if (Array.isArray(data.directors)) {
      directors = data.directors.map(function (x) { return str(x).trim(); }).filter(Boolean);
    } else if (typeof data.directors === 'string') {
      directors = data.directors.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    }
    return {
      id: id,
      title: str(data.title).trim(),
      directors: directors,
      date: str(data.date).slice(0, 10),
      jaehee: numOrNull(data.jaehee),
      gogo: numOrNull(data.gogo),
      jaeheeReview: str(data.jaeheeReview),
      gogoReview: str(data.gogoReview),
      poster: str(data.poster),
      still: str(data.still),
      order: (typeof data.order === 'number' && isFinite(data.order)) ? data.order : 0,
      createdAt: (typeof data.createdAt === 'number' && isFinite(data.createdAt)) ? data.createdAt : 0,
      updatedAt: (typeof data.updatedAt === 'number' && isFinite(data.updatedAt)) ? data.updatedAt : 0
    };
  }

  function normalizeWish(id, data) {
    data = data || {};
    return {
      id: id,
      text: str(data.text).trim(),
      done: !!data.done,
      order: (typeof data.order === 'number' && isFinite(data.order)) ? data.order : 0,
      createdAt: (typeof data.createdAt === 'number' && isFinite(data.createdAt)) ? data.createdAt : 0,
      updatedAt: (typeof data.updatedAt === 'number' && isFinite(data.updatedAt)) ? data.updatedAt : 0
    };
  }

  function createStore(options) {
    options = options || {};
    var config = options.firebaseConfig || null;
    var syncOpts = options.syncOptions || {};
    var collectionName = syncOpts.collection || 'thursdayCinema';
    var allowedEmail = String(syncOpts.allowedEmail || 'hi134340@gmail.com').trim();
    var allowedLower = allowedEmail.toLowerCase();

    var dataState = { movies: [], wishes: [], source: 'defaults' };
    var dataListeners = [];
    var authListeners = [];
    var statusListeners = [];

    var mode = 'local';          /* 'local' | 'firebase' */
    var status = 'idle';         /* idle | connecting | live | defaults | error | local */
    var authState = { resolved: false, busy: false, user: null, error: '' };

    var fbMods = null;
    var fbApp = null, fbAuth = null, fbDb = null, unsubData = null;
    var lastSnapEmpty = true;
    var seeding = false;
    var seededOnce = false;

    /* ── 알림 ── */
    function emitData() {
      var payload = { movies: dataState.movies.slice(), wishes: dataState.wishes.slice(), source: dataState.source };
      for (var i = 0; i < dataListeners.length; i++) {
        try { dataListeners[i](payload); } catch (e) { if (global.console) console.error(e); }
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

    /* ── 인증 ── */
    function authMessage(err) {
      var code = (err && err.code) || '';
      if (code === 'auth/unauthorized-domain') return '이 사이트 주소는 아직 로그인이 허용되지 않았어요.';
      if (code === 'auth/operation-not-allowed') return 'Google 로그인이 아직 켜져 있지 않아요.';
      if (code === 'auth/network-request-failed') return '인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
      if (code === 'auth/too-many-requests') return '로그인 시도가 많았어요. 잠시 뒤 다시 시도해 주세요.';
      if (code === 'auth/popup-blocked') return '팝업이 차단되어 로그인 창을 열지 못했어요. 브라우저에서 팝업을 허용해 주세요.';
      if (code === 'auth/cancelled-popup-request') return '';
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
        maybeSeed();
        return;
      }
      if (user) {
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
        if (global.console) console.warn('[thursday-cinema] 로그인 오류', err);
        authState.error = authMessage(err);
        emitAuth();
      });
    }

    function signOut() {
      if (!fbAuth || !fbMods) return Promise.resolve();
      authState.error = '';
      authState.busy = false;
      return fbMods.auth.signOut(fbAuth).catch(function (e) {
        if (global.console) console.warn('[thursday-cinema] 로그아웃 오류', e);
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
    function canWrite() {
      return !!(fbDb && fbMods && authState.user);
    }

    function cleanMovie(data) {
      data = data || {};
      var directors = [];
      if (Array.isArray(data.directors)) {
        directors = data.directors.map(function (x) { return String(x || '').trim(); }).filter(Boolean);
      } else {
        directors = String(data.directors || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      }
      return {
        title: String(data.title || '').trim(),
        directors: directors,
        date: String(data.date || '').trim().slice(0, 10),
        jaehee: numOrNull(data.jaehee),
        gogo: numOrNull(data.gogo),
        jaeheeReview: String(data.jaeheeReview || '').trim(),
        gogoReview: String(data.gogoReview || '').trim(),
        poster: String(data.poster || '').trim(),
        still: String(data.still || '').trim()
      };
    }

    function addMovie(data) {
      if (!canWrite()) return Promise.reject(notReadyError('not-admin'));
      var payload = cleanMovie(data);
      var now = Date.now();
      var maxOrder = 0;
      for (var i = 0; i < dataState.movies.length; i++) if (dataState.movies[i].order > maxOrder) maxOrder = dataState.movies[i].order;
      payload.kind = 'movie';
      payload.order = maxOrder + 1;
      payload.createdAt = now;
      payload.updatedAt = now;
      return fbMods.fs.addDoc(fbMods.fs.collection(fbDb, collectionName), payload);
    }

    function updateMovie(id, data) {
      if (!canWrite()) return Promise.reject(notReadyError('not-admin'));
      var payload = cleanMovie(data);
      payload.kind = 'movie';
      payload.updatedAt = Date.now();
      return fbMods.fs.updateDoc(fbMods.fs.doc(fbDb, collectionName, id), payload);
    }

    function deleteMovie(id) {
      if (!canWrite()) return Promise.reject(notReadyError('not-admin'));
      return fbMods.fs.deleteDoc(fbMods.fs.doc(fbDb, collectionName, id));
    }

    function addWish(text) {
      if (!canWrite()) return Promise.reject(notReadyError('not-admin'));
      var now = Date.now();
      var maxOrder = 0;
      for (var i = 0; i < dataState.wishes.length; i++) if (dataState.wishes[i].order > maxOrder) maxOrder = dataState.wishes[i].order;
      var payload = { kind: 'wish', text: String(text || '').trim(), done: false, order: maxOrder + 1, createdAt: now, updatedAt: now };
      return fbMods.fs.addDoc(fbMods.fs.collection(fbDb, collectionName), payload);
    }

    function setWishDone(id, done) {
      if (!canWrite()) return Promise.reject(notReadyError('not-admin'));
      return fbMods.fs.updateDoc(fbMods.fs.doc(fbDb, collectionName, id), { done: !!done, updatedAt: Date.now() });
    }

    function deleteWish(id) {
      if (!canWrite()) return Promise.reject(notReadyError('not-admin'));
      return fbMods.fs.deleteDoc(fbMods.fs.doc(fbDb, collectionName, id));
    }

    /* ── 노션 스냅샷 → Firestore로 한 번에 옮기기 (빈 컬렉션일 때, 관리자 로그인 시) ── */
    function maybeSeed() {
      if (!canWrite() || !lastSnapEmpty || seeding || seededOnce) return Promise.resolve(false);
      var snap = defaultsSnapshot();
      if (!snap.movies.length && !snap.wishes.length) return Promise.resolve(false);
      seeding = true;
      var now = Date.now();
      var BatchCtor = fbMods.fs.writeBatch;
      var batch = BatchCtor(fbDb);
      var count = 0;
      var i;
      function flush() {
        return batch.commit().then(function () {
          batch = BatchCtor(fbDb);
          count = 0;
        });
      }
      var chain = Promise.resolve();
      function queue(op) { chain = chain.then(op); }
      snap.movies.forEach(function (m, idx) {
        queue(function () {
          batch.set(fbMods.fs.doc(fbDb, collectionName, m.id), {
            kind: 'movie', title: m.title, directors: m.directors, date: m.date,
            jaehee: m.jaehee, gogo: m.gogo, jaeheeReview: m.jaeheeReview, gogoReview: m.gogoReview,
            poster: m.poster, still: m.still, order: idx, createdAt: now, updatedAt: now
          });
          count++;
          return count >= 400 ? flush() : null;
        });
      });
      snap.wishes.forEach(function (w, idx) {
        queue(function () {
          batch.set(fbMods.fs.doc(fbDb, collectionName, 'wish_' + w.id), {
            kind: 'wish', text: w.text, done: w.done, order: idx, createdAt: now, updatedAt: now
          });
          count++;
          return count >= 400 ? flush() : null;
        });
      });
      queue(function () { return count > 0 ? flush() : null; });
      return chain.then(function () {
        seeding = false;
        seededOnce = true;
        if (global.console) console.info('[thursday-cinema] 노션 스냅샷 ' + (snap.movies.length + snap.wishes.length) + '건을 Firestore로 옮겼습니다.');
        return true;
      }).catch(function (err) {
        seeding = false;
        if (global.console) console.warn('[thursday-cinema] 초기 데이터 옮기기 실패', err);
        return false;
      });
    }

    /* ── 시작 ── */
    function init() {
      var snap = defaultsSnapshot();
      dataState = { movies: snap.movies, wishes: snap.wishes, source: 'defaults' };

      if (!isConfigUsable(config)) {
        mode = 'local';
        authState.resolved = true;
        setStatus('local');
        emitAuth();
        emitData();
        return Promise.resolve();
      }
      mode = 'firebase';
      setStatus('connecting');
      emitData();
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
            if (global.console) console.warn('[thursday-cinema] 리디렉션 로그인 오류', e);
            authState.error = authMessage(e);
            emitAuth();
          }
        });

        unsubData = fbMods.fs.onSnapshot(fbMods.fs.collection(fbDb, collectionName), function (qs) {
          var movies = [], wishes = [];
          qs.forEach(function (d) {
            var data = d.data() || {};
            if (data.kind === 'wish') wishes.push(normalizeWish(d.id, data));
            else movies.push(normalizeMovie(d.id, data));
          });
          lastSnapEmpty = (movies.length === 0 && wishes.length === 0);
          if (lastSnapEmpty) {
            var dfts = defaultsSnapshot();
            dataState = { movies: dfts.movies, wishes: dfts.wishes, source: 'defaults' };
            setStatus('defaults');
            emitData();
            maybeSeed();
          } else {
            dataState = { movies: movies, wishes: wishes, source: 'firestore' };
            setStatus('live');
            emitData();
          }
        }, function (err) {
          if (global.console) console.warn('[thursday-cinema] 실시간 구독 오류', err);
          setStatus('error');
        });

        fbMods.auth.onAuthStateChanged(fbAuth, handleUser);
      }).catch(function (err) {
        if (global.console) console.warn('[thursday-cinema] Firebase를 불러오지 못했습니다.', err);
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
      addMovie: addMovie,
      updateMovie: updateMovie,
      deleteMovie: deleteMovie,
      addWish: addWish,
      setWishDone: setWishDone,
      deleteWish: deleteWish,
      onData: function (fn) {
        dataListeners.push(fn);
        return function () { var i = dataListeners.indexOf(fn); if (i >= 0) dataListeners.splice(i, 1); };
      },
      onAuth: function (fn) {
        authListeners.push(fn);
        try { fn({ resolved: authState.resolved, busy: authState.busy, error: authState.error, user: authState.user ? { email: authState.user.email || '', uid: authState.user.uid || '', name: authState.user.displayName || '' } : null }); } catch (e) {}
        return function () { var i = authListeners.indexOf(fn); if (i >= 0) authListeners.splice(i, 1); };
      },
      onStatus: function (fn) {
        statusListeners.push(fn);
        try { fn(status, mode); } catch (e) {}
        return function () { var i = statusListeners.indexOf(fn); if (i >= 0) statusListeners.splice(i, 1); };
      },
      getStatus: function () { return status; },
      getMode: function () { return mode; },
      getAllowedEmail: function () { return allowedEmail; }
    };
  }

  global.ThursdayCinemaStore = { create: createStore };
})(window);
