/* Anyuak Music on Firebase.
   Gives the app the same small API it used inside Claude (claude.use('db'|'user'|'assets'|'tts'|'dictation'|'room')),
   backed by Firebase Auth, Firestore and Storage, plus the sign-in sheet. */
(function () {
  'use strict';
  var CONFIG = {
    apiKey: "AIzaSyDU6jJi8kdEQIFbD0z-Lhv7FlRhzLekxyA",
    authDomain: "anyuak-music.firebaseapp.com",
    projectId: "anyuak-music",
    storageBucket: "anyuak-music.firebasestorage.app",
    messagingSenderId: "515081010612",
    appId: "1:515081010612:web:c2c75247d92e30b44906e1"
  };
  var BUCKET = CONFIG.storageBucket;
  firebase.initializeApp(CONFIG);
  var auth = firebase.auth();
  var fdb = firebase.firestore();
  try { fdb.settings({ ignoreUndefinedProperties: true, merge: true }); } catch (e) {}
  var store = firebase.storage();

  /* ---------- smooth sign-in / log-out: one calm cover instead of flashing screens ---------- */
  // While the app switches accounts it reloads once. A full-screen cover in the app's own colour,
  // with the logo, hides that reload so the person goes straight from the sign-in sheet to their app.
  function covDark() { try { var t = localStorage.getItem('am-theme') || 'light'; return t === 'noir' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { return false; } }
  (function () {
    var bg = covDark() ? '#0b0a09' : '#f7f7f7';
    var st = document.createElement('style'); st.id = 'amCovCss';
    st.textContent = 'html.am-cov::after{content:"";position:fixed;inset:0;z-index:2147483646;background:' + bg + ' url(/icon.svg) center/76px no-repeat;opacity:1;transition:opacity .32s ease;pointer-events:none}' +
      'html.am-cov.am-cov-in::after{animation:amCovIn .22s ease both}@keyframes amCovIn{from{opacity:0}to{opacity:1}}' +
      'html.am-cov.am-cov-off::after{opacity:0}html.am-authwait .am-gp2{visibility:hidden}';
    (document.head || document.documentElement).appendChild(st);
    var tr = ''; try { tr = sessionStorage.getItem('am-tr') || ''; sessionStorage.removeItem('am-tr'); } catch (e) {}
    if (tr) document.documentElement.classList.add('am-cov');
    try { if (localStorage.getItem('am-in') === '1') document.documentElement.classList.add('am-authwait'); } catch (e) {}
  })();
  function cover(kind) {
    try { sessionStorage.setItem('am-tr', kind); } catch (e) {}
    var h = document.documentElement; h.classList.remove('am-cov-off'); h.classList.add('am-cov', 'am-cov-in');
  }
  window.amUncover = function () {
    var h = document.documentElement; h.classList.remove('am-authwait');
    if (!h.classList.contains('am-cov')) return;
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      h.classList.remove('am-cov-in'); h.classList.add('am-cov-off');
      setTimeout(function () { h.classList.remove('am-cov', 'am-cov-off'); }, 360);
    }); });
  };
  setTimeout(function () { try { window.amUncover(); } catch (e) {} }, 4000);

  /* ---------- files ---------- */
  // Files from the first version of the app live beside the page in /media (id + extension).
  var LEGACY = {
    "5e9f2c6c7acdbbbd318d7dcfb32bf118": "jpg", "65c718ef19cb062055493d88bb3bd0e4": "jpg",
    "6dd226f903a751964fb682bb3cfee785": "jpg", "4ef7bf25a1259d0f6fb9eea275397b41": "jpg",
    "bc47af9f78a3e1a5913886e31c2c1c1b": "jpg", "c01f80b2f83b90619e3970850c646506": "jpg",
    "9021b675505a03c3a89a1cad769da263": "mp4", "c71a8b0cb12077a5de861e66bf30e27a": "mp4",
    "ae7cbf8900fde281aec99a4b77771399": "mp4", "50bef4e26997591d0e8a62106bcf68b1": "mp4"
  };
  window.BLOB = function (id) {
    if (!id) return '';
    id = String(id);
    if (/^(https?:|blob:|data:)/.test(id)) return id;
    if (id.indexOf('/') > -1) return 'https://firebasestorage.googleapis.com/v0/b/' + BUCKET + '/o/' + encodeURIComponent(id) + '?alt=media';
    return '/media/' + id + (LEGACY[id] ? '.' + LEGACY[id] : '');
  };
  var TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic' };

  /* ---------- fast start ----------
     MP4/M4A files saved with their index (moov) at the end make the player wait for a second download
     before the first note. This moves the index to the front and fixes the sample offsets.
     Lossless: the audio bytes are not touched. Returns null when the file is already fast-start. */
  window.AMFaststart = function (ab) {
    var dv = new DataView(ab), n = ab.byteLength, o = 0, top = [];
    function typ(p) { return String.fromCharCode(dv.getUint8(p + 4), dv.getUint8(p + 5), dv.getUint8(p + 6), dv.getUint8(p + 7)); }
    while (o + 8 <= n) {
      var sz = dv.getUint32(o), hd = 8, t = typ(o);
      if (sz === 1) { if (o + 16 > n) return null; sz = dv.getUint32(o + 8) * 4294967296 + dv.getUint32(o + 12); hd = 16; }
      else if (sz === 0) sz = n - o;
      if (sz < hd || o + sz > n) return null;
      top.push({ t: t, o: o, s: sz }); o += sz;
    }
    var mi = -1, di = -1;
    top.forEach(function (a, i) { if (a.t === 'moov' && mi < 0) mi = i; if (a.t === 'mdat' && di < 0) di = i; });
    if (mi < 0 || di < 0 || mi < di) return null;
    if (top.some(function (a) { return a.t === 'moof'; })) return null;
    var mv = top[mi], moov = new Uint8Array(ab.slice(mv.o, mv.o + mv.s)), md = new DataView(moov.buffer), delta = mv.s;
    var C = { moov: 1, trak: 1, mdia: 1, minf: 1, stbl: 1, edts: 1, mvex: 1, dinf: 1 }, bad = false;
    (function walk(a, b) {
      while (a + 8 <= b) {
        var z = md.getUint32(a), t = String.fromCharCode(moov[a + 4], moov[a + 5], moov[a + 6], moov[a + 7]);
        if (z < 8 || a + z > b) { bad = true; return; }
        if (C[t]) walk(a + 8, a + z);
        else if (t === 'stco') { var c = md.getUint32(a + 12); for (var i = 0; i < c; i++) { var q = a + 16 + i * 4, v = md.getUint32(q) + delta; if (v > 4294967295) { bad = true; return; } md.setUint32(q, v); } }
        else if (t === 'co64') { var c2 = md.getUint32(a + 12); for (var j = 0; j < c2; j++) { var q2 = a + 16 + j * 8, v2 = md.getUint32(q2) * 4294967296 + md.getUint32(q2 + 4) + delta; md.setUint32(q2, Math.floor(v2 / 4294967296)); md.setUint32(q2 + 4, v2 % 4294967296); } }
        a += z;
      }
    })(8, moov.length);
    if (bad) return null;
    var parts = [];
    top.forEach(function (a, i) { if (i === di) parts.push(moov); if (i !== mi) parts.push(new Uint8Array(ab, a.o, a.s)); });
    return new Blob(parts, { type: 'video/mp4' });
  };
  function fastFile(file) {
    var ext = ((file && file.name || '').split('.').pop() || '').toLowerCase();
    var mp4ish = /^(mp4|m4a|m4v|mov|3gp)$/.test(ext) || /mp4|quicktime|m4a/.test(file && file.type || '');
    if (!mp4ish || !file.arrayBuffer || file.size > 160 * 1024 * 1024) return Promise.resolve(file);
    return file.arrayBuffer().then(function (ab) { var b = null; try { b = window.AMFaststart(ab); } catch (e) {} return b && b.size === file.size ? b : file; }).catch(function () { return file; });
  }
  var assets = {
    upload: function (file, opt) {
      var u = auth.currentUser;
      if (!u) return Promise.reject(new Error('signed_out'));
      var ext = ((file && file.name || '').split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
      var ft = /^(audio|video|image)\//.test(file.type || '') ? file.type : '';
      var type = (opt && opt.type) || ft || TYPES[ext] || 'application/octet-stream';
      var id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      var path = 'users/' + u.uid + '/' + id + '.' + ext;
      return fastFile(file).then(function (body) {
        var task = store.ref(path).put(body, { contentType: type, cacheControl: 'public,max-age=31536000' });
        if (opt && typeof opt.onProgress === 'function') {
          task.on('state_changed', function (snap) { try { if (snap.totalBytes) opt.onProgress(snap.bytesTransferred / snap.totalBytes); } catch (e) {} });
        }
        return task.then(function () { return { id: path }; });
      });
    }
  };

  /* ---------- database ---------- */
  var me = null, isAdmin = false;
  function snapOf(parts) {
    var m = new Map();
    parts.forEach(function (p) { (p && p.docs || []).forEach(function (d) { m.set(d.id, d); }); });
    var docs = Array.from(m.values());
    return { docs: docs, size: docs.length, empty: !docs.length,
      metadata: { fromCache: parts.some(function (p) { return p && p.metadata && p.metadata.fromCache; }) } };
  }
  var EMPTY = { docs: [], size: 0, empty: true, metadata: { fromCache: false } };
  // Several queries read as one (used where the rules only allow narrower reads).
  function merged(qs) {
    return {
      where: function () { var a = arguments; return merged(qs.map(function (q) { return q.where.apply(q, a); })); },
      orderBy: function () { var a = arguments; return merged(qs.map(function (q) { return q.orderBy.apply(q, a); })); },
      limit: function () { var a = arguments; return merged(qs.map(function (q) { return q.limit.apply(q, a); })); },
      get: function () {
        return Promise.all(qs.map(function (q) { return q.get().catch(function () { return EMPTY; }); })).then(snapOf);
      },
      onSnapshot: function (next, err) {
        if (!qs.length) { setTimeout(function () { next(EMPTY); }, 0); return function () {}; }
        var parts = qs.map(function () { return null; });
        var emit = function () { if (parts.every(Boolean)) next(snapOf(parts)); };
        var unsubs = qs.map(function (q, i) {
          return q.onSnapshot(function (s) { parts[i] = s; emit(); }, function () { parts[i] = EMPTY; emit(); });
        });
        return function () { unsubs.forEach(function (u) { try { u(); } catch (e) {} }); };
      },
      doc: function (id) { return wrapDoc(qs[0].doc(id)); }
    };
  }
  function wrapDoc(ref) {
    var col = ref.parent && ref.parent.id;
    return {
      id: ref.id, path: ref.path,
      get: function () { return ref.get(); },
      onSnapshot: function (a, b) { return ref.onSnapshot(a, b); },
      set: function (data, opt) {
        if (col === 'pls' && data && data.private === undefined) data = Object.assign({}, data, { private: false });
        return opt ? ref.set(data, opt) : ref.set(data);
      },
      update: function (data) { return ref.update(data); },
      delete: function () { return ref.delete(); }
    };
  }
  var db = {
    collection: function (name) {
      var c = fdb.collection(name);
      if (name === 'pls') return merged(me ? [c.where('private', '==', false), c.where('by', '==', me)] : [c.where('private', '==', false)]);
      if (name === 'claims' || name === 'verifs') return merged(isAdmin ? [c] : me ? [c.where('by', '==', me)] : []);
      if (name === 'reports') return merged(isAdmin ? [c] : []);
      if (name === 'blocks' || name === 'data') return merged(me ? [c.where('by', '==', me)] : []);
      return merged([c]);
    },
    doc: function (path) { return wrapDoc(fdb.doc(path)); }
  };

  /* ---------- the signed-in person ---------- */
  var firstUser = new Promise(function (res) {
    var off = auth.onAuthStateChanged(function (u) { off(); res(u); });
  });
  /* ---------- remembered accounts on this device, like Instagram and Spotify ---------- */
  var ACK = 'am-accts';
  function accts() { try { var a = JSON.parse(localStorage.getItem(ACK) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function acctsSave(a) { try { localStorage.setItem(ACK, JSON.stringify(a.slice(0, 5))); } catch (e) {} }
  function rememberUser(u, extra) {
    if (!u) return; var pd = (u.providerData || [])[0] || {}, pid = pd.providerId || (u.phoneNumber ? 'phone' : 'password');
    var method = ({ 'google.com': 'google', 'apple.com': 'apple', 'facebook.com': 'facebook', 'phone': 'phone', 'password': 'email' })[pid] || 'email';
    var all = accts(), old = all.filter(function (x) { return x.uid === u.uid; })[0] || {};
    var rest = all.filter(function (x) { return x.uid !== u.uid; });
    var ent = { uid: u.uid, method: method, email: u.email || pd.email || old.email || '', phone: u.phoneNumber || old.phone || '', name: old.name || u.displayName || '', photo: old.photo || '', at: Date.now() };
    if (extra) { if (extra.name) ent.name = extra.name; if (extra.photo !== undefined) ent.photo = extra.photo; }
    rest.unshift(ent); acctsSave(rest);
  }
  function forget(uid) { acctsSave(accts().filter(function (x) { return x.uid !== uid; })); }
  var ready = firstUser.then(function (u) {
    me = u ? u.uid : null;
    try { if (u) rememberUser(u); } catch (e) {}
    try { if (me) localStorage.setItem('am-in', '1'); else localStorage.removeItem('am-in'); } catch (e) {}
    if (!me) document.documentElement.classList.remove('am-authwait');
    auth.onAuthStateChanged(function (x) {
      var nx = x ? x.uid : null; if (nx === me) return;
      try { if (x) rememberUser(x); } catch (e) {}
      try { if (nx) localStorage.setItem('am-in', '1'); else localStorage.removeItem('am-in'); } catch (e) {}
      cover(nx ? 'in' : 'out');
      try { close(); } catch (e) {}
      setTimeout(function () {
        // Logging out lands on Home; signing in stays on the page the person was on.
        if (!nx) { try { history.replaceState(null, '', location.pathname + '#listen'); } catch (e) {} try { if (accts().length) sessionStorage.setItem('am-reopen', '1'); } catch (e) {} }
        location.reload();
      }, 240);
    });
    if (!u) return;
    return fdb.doc('admins/' + u.uid).get().then(function (d) { isAdmin = d.exists; }).catch(function () {});
  });
  var user = {
    id: function () { return ready.then(function () { return me; }); },
    canEdit: function () { return ready.then(function () { return isAdmin; }); },
    profiles: function (ids) {
      return Promise.all((ids || []).map(function (i) {
        return fdb.doc('profiles/' + i).get().then(function (d) { return [i, d.exists ? d.data() : null]; }).catch(function () { return [i, null]; });
      })).then(function (rows) { var o = {}; rows.forEach(function (r) { if (r[1]) o[r[0]] = r[1]; }); return o; });
    }
  };

  /* ---------- voice: read aloud ---------- */
  function mkTTS() {
    if (!('speechSynthesis' in window) || !window.SpeechSynthesisUtterance) return null;
    var lineCb = null;
    return {
      speak: function (items) {
        if (typeof items === 'string') items = [{ text: items }];
        return new Promise(function (res) {
          var i = 0;
          var next = function () {
            if (i >= items.length) return res();
            var it = items[i++] || {};
            var u = new SpeechSynthesisUtterance(it.text || '');
            u.rate = it.rate || 1;
            u.lang = !it.language || it.language === 'en' ? 'en-US' : it.language;
            u.onstart = function () { if (lineCb && it.id) try { lineCb({ id: it.id }); } catch (e) {} };
            u.onend = next;
            u.onerror = function (e) { if (e && (e.error === 'interrupted' || e.error === 'canceled')) res(); else next(); };
            speechSynthesis.speak(u);
          };
          next();
        });
      },
      stop: function () { speechSynthesis.cancel(); },
      pause: function () { speechSynthesis.pause(); },
      resume: function () { speechSynthesis.resume(); },
      onLine: function (cb) { lineCb = cb; }
    };
  }

  /* ---------- voice: dictation ---------- */
  function mkDict() {
    var R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!R) return null;
    var cbs = { partial: [], final: [], state: [] }, rec = null;
    var fire = function (k, v) { cbs[k].forEach(function (f) { try { f(v); } catch (e) {} }); };
    return {
      onPartial: function (f) { cbs.partial.push(f); }, onFinal: function (f) { cbs.final.push(f); }, onState: function (f) { cbs.state.push(f); },
      start: function () {
        return new Promise(function (res, rej) {
          rec = new R(); rec.continuous = true; rec.interimResults = true; rec.lang = 'en-US';
          rec.onstart = function () { fire('state', { state: 'listening' }); res(); };
          rec.onresult = function (e) {
            var interim = '';
            for (var i = e.resultIndex; i < e.results.length; i++) {
              var t = e.results[i][0].transcript;
              if (e.results[i].isFinal) fire('final', { text: t.trim() }); else interim += t;
            }
            fire('partial', { text: interim });
          };
          rec.onerror = function (e) { var err = new Error(e.error); err.code = e.error === 'not-allowed' ? 'not_granted' : e.error; rej(err); };
          rec.onend = function () { fire('state', { state: 'idle' }); };
          try { rec.start(); } catch (e) { rej(e); }
        });
      },
      stop: function () { try { rec && rec.stop(); } catch (e) {} }
    };
  }

  /* ---------- who is listening (radio) ---------- */
  function mkRoom() {
    var cur = {}, cbs = [], beat = null;
    var write = function () {
      if (!me) return;
      fdb.doc('room/' + me).set({ by: me, at: Date.now(), p: cur }).catch(function () {});
    };
    fdb.collection('room').where('at', '>', Date.now() - 3 * 60 * 1000).onSnapshot(function (s) {
      var cut = Date.now() - 3 * 60 * 1000;
      var ps = s.docs.map(function (d) { return d.data(); }).filter(function (x) { return x.at > cut; }).map(function (x) { return x.p || {}; });
      cbs.forEach(function (f) { try { f(ps); } catch (e) {} });
    }, function () {});
    return {
      presence: function (p) { cur = p || {}; write(); if (!beat) beat = setInterval(write, 60 * 1000); },
      onPeers: function (f) { cbs.push(f); }
    };
  }

  /* ---------- what the app calls ---------- */
  var made = {};
  window.claude = {
    use: function (name) {
      return ready.then(function () {
        if (name in made) return made[name];
        var v = null;
        if (name === 'db') v = db;
        else if (name === 'user') v = user;
        else if (name === 'assets') v = me ? assets : null;
        else if (name === 'tts') v = mkTTS();
        else if (name === 'dictation') v = mkDict();
        else if (name === 'room') v = mkRoom();
        made[name] = v;
        return v;
      });
    }
  };

  /* ---------- sign in ---------- */
  /* the Anyuak Music iPhone app: Apple and Google sign in with Apple's and Google's own sign-in screens */
  var CAP = window.Capacitor, NATIVE = !!(CAP && CAP.isNativePlatform && CAP.isNativePlatform());
  var FA = NATIVE && CAP.Plugins && CAP.Plugins.FirebaseAuthentication;
  /* the Xcode app (a SwiftUI web view): Sign in with Apple runs Apple's own sheet through a small bridge, the same shape
     as the Capacitor plugin above. Google blocks sign-in inside app web views, so the app offers Apple, phone and email. */
  var WRAP = !NATIVE && !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.amApple);
  function sha256hex(t) { return crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)).then(function (b) { return Array.from(new Uint8Array(b)).map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }); }
  function wrapApple() {
    var raw = Array.from(crypto.getRandomValues(new Uint8Array(24))).map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return sha256hex(raw).then(function (h) {
      return new Promise(function (res, rej) {
        window.__amAppleCb = function (r) { window.__amAppleCb = null; if (!r || r.error || !r.idToken) return rej({ code: 'auth/cancelled', message: r && r.error });
          res({ credential: { idToken: r.idToken, nonce: raw, authorizationCode: r.code || null }, additionalUserInfo: { profile: { firstName: r.given || '', lastName: r.family || '' } } }); };
        window.webkit.messageHandlers.amApple.postMessage({ nonce: h });
      });
    });
  }
  if (WRAP) { NATIVE = true; FA = { signInWithApple: wrapApple, signInWithGoogle: function () { return Promise.reject({ code: 'auth/cancelled' }); } }; }
  function nativeCred(p) {
    var call = p === 'apple' ? FA.signInWithApple({ skipNativeAuth: true }) : FA.signInWithGoogle({ skipNativeAuth: true });
    return call.then(function (r) {
      var c = r && r.credential; if (!c || !c.idToken) throw { code: 'auth/cancelled' };
      var cred = p === 'apple' ? new firebase.auth.OAuthProvider('apple.com').credential({ idToken: c.idToken, rawNonce: c.nonce })
                               : firebase.auth.GoogleAuthProvider.credential(c.idToken, c.accessToken || null);
      return { cred: cred, code: c.authorizationCode, r: r };
    });
  }
  function nativeSignIn(p) {
    note('');
    nativeCred(p).then(function (x) {
      return auth.signInWithCredential(x.cred).then(function (u) {
        try { var pr = x.r && x.r.additionalUserInfo && x.r.additionalUserInfo.profile, nm = pr && [pr.firstName || pr.given_name, pr.lastName || pr.family_name].filter(Boolean).join(' ');
          if (nm && u && u.user && !u.user.displayName) u.user.updateProfile({ displayName: nm }); } catch (e) {}
      });
    }).catch(function (e) { var m = String((e && (e.code || e.message)) || ''); if (/cancel|1001|12501/i.test(m)) return; note(niceErr(e)); });
  }
  var inApp = /AnyuakMusic|wv\)/.test(navigator.userAgent) || (!!(window.webkit && window.webkit.messageHandlers) && !/Safari\//.test(navigator.userAgent));
  var css = '' +
    '#amS{position:fixed;inset:0;z-index:99990;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.42);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);opacity:0;transition:opacity .22s}' +
    '#amS.on{opacity:1}#amS[hidden]{display:none}' +
    '#amS .sh{width:100%;max-width:440px;background:#fff;color:#111;border-radius:26px 26px 0 0;padding:14px 22px calc(26px + env(safe-area-inset-bottom));transform:translateY(24px);transition:transform .28s cubic-bezier(.2,.8,.2,1);font-family:Inter,-apple-system,system-ui,sans-serif;box-shadow:0 -12px 40px rgba(0,0,0,.18)}' +
    '@media(min-width:600px){#amS{align-items:center}#amS .sh{border-radius:26px;padding-bottom:26px}}' +
    '#amS.on .sh{transform:none}' +
    '#amS .gr{width:38px;height:5px;border-radius:3px;background:#d9d9d9;margin:0 auto 16px}' +
    '#amS h2{font:700 26px/1.1 Jost,Inter,sans-serif;letter-spacing:-.02em;margin:4px 0 6px}' +
    '#amS .why{font-size:14.5px;color:#6b6b6b;margin:0 0 20px;line-height:1.4}' +
    '#amS button.pv{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;height:52px;border-radius:14px;border:1px solid #e3e3e3;background:#fff;color:#111;font:600 15.5px Inter,sans-serif;margin:0 0 10px;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
    '#amS button.pv:active{transform:scale(.985)}#amS button.pv svg{width:20px;height:20px;flex:none}' +
    '#amS button.pv.dk{background:#111;color:#fff;border-color:#111}#amS button.pv.fb{background:#1877F2;color:#fff;border-color:#1877F2}' +
    '#amS .or{display:flex;align-items:center;gap:12px;color:#9a9a9a;font-size:12.5px;margin:6px 0 14px}#amS .or:before,#amS .or:after{content:"";flex:1;height:1px;background:#ececec}' +
    '#amS input{width:100%;height:50px;border-radius:13px;border:1px solid #e0e0e0;background:#f7f7f7;padding:0 15px;font:500 16px Inter,sans-serif;color:#111;margin:0 0 10px;box-sizing:border-box;outline:none}' +
    '#amS input:focus{border-color:#111;background:#fff}' +
    '#amS .amPhRow{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px}#amS .amPhRow input{margin:0 0 10px}' +
    '#amS select{height:50px;border-radius:13px;border:1px solid #e0e0e0;background:#f7f7f7;padding:0 10px;font:500 15px Inter,sans-serif;color:#111;max-width:170px}' +
    '#amS .note{min-height:18px;font-size:13.5px;color:#c0392b;margin:2px 0 10px}#amS .note.ok{color:#2e7d32}' +
    '#amS .lnk{background:none;border:0;color:#111;font:600 14px Inter,sans-serif;text-decoration:underline;text-underline-offset:3px;padding:6px 0;cursor:pointer}' +
    '#amS .row{display:flex;justify-content:space-between;align-items:center;margin-top:4px}' +
    '#amS .sw{margin:14px 0 0;text-align:center;font-size:14px;color:#6b6b6b}#amS .sw .lnk{font-size:14px;padding:0 0 0 4px}' +
    '#amS .fine{font-size:11.5px;color:#9a9a9a;margin:14px 0 0;line-height:1.45;text-align:center}#amS .fine a{color:#6b6b6b}' +
    '#amS .x{position:absolute;right:18px;top:16px;width:32px;height:32px;border-radius:50%;border:0;background:#f1f1f1;color:#555;font-size:18px;line-height:32px;cursor:pointer}' +
    '#amS .sh{position:relative}\n#amS .sh{overflow:hidden;--shbg:#fff}\n#amS .am-art{display:block!important;float:none!important;flex:none!important;width:auto!important;max-width:none!important;aspect-ratio:auto!important;border-radius:0!important;box-shadow:none!important;margin:-14px -22px 18px;height:150px;background:url(/img/vinyl-banner.jpg?v=2) 42% 22%/cover no-repeat #1a1816;position:relative}\n#amS .am-art:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.08),rgba(0,0,0,0) 40%,var(--shbg) 100%)}\n#amS .am-art+.gr{position:absolute;top:8px;left:50%;margin-left:-19px;background:rgba(255,255,255,.7);z-index:2}\n#amS .x{z-index:3;background:rgba(20,18,16,.55)!important;color:#fff!important;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}\n@media (min-width:600px){#amS .am-art{height:180px}#amS .am-art+.gr{display:none}}@media (max-height:640px){#amS .am-art{height:96px}}#amS [data-p]{display:none}#amS[data-step="saved"] [data-p="saved"],#amS[data-step="home"] [data-p="home"],#amS[data-step="email"] [data-p="email"],#amS[data-step="phone"] [data-p="phone"],#amS[data-step="code"] [data-p="code"]{display:block}' +
    'button.am-sign.am-sign2{background:transparent!important;color:#111!important;box-shadow:inset 0 0 0 1.5px #111!important;margin-left:10px!important}html.noir button.am-sign.am-sign2{color:#f1eee9!important;box-shadow:inset 0 0 0 1.5px #f1eee9!important}' +
    'button.am-sign{display:inline-flex!important;align-items:center;justify-content:center;margin-top:16px!important;height:44px!important;min-height:0!important;padding:0 26px!important;border-radius:22px!important;border:0!important;background:#111!important;color:#fff!important;font:600 15px Inter,sans-serif!important;cursor:pointer;text-transform:none!important;letter-spacing:0!important}';
  css += '#amS .acc-list{display:flex;flex-direction:column;gap:10px;margin:0 0 14px}' +
    '#amS .acc{display:flex;align-items:center;gap:6px;border:1px solid #e6e6e6;border-radius:16px;padding:4px 4px 4px 0;background:#fff}' +
    '#amS .acc-go{flex:1;min-width:0;display:flex;align-items:center;gap:12px;border:0;background:none;padding:10px 6px 10px 12px;text-align:left;cursor:pointer;color:#111;font:inherit;-webkit-tap-highlight-color:transparent}' +
    '#amS .acc-go:active{opacity:.7}' +
    '#amS .acc-av{width:48px;height:48px;border-radius:50%;flex:none;overflow:hidden;display:grid;place-items:center;background:#111;color:#fff;font:700 19px Inter,sans-serif}' +
    '#amS .acc-av img{width:100%;height:100%;object-fit:cover}' +
    '#amS .acc-t{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}#amS .acc-t b{font:700 16px Inter,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#amS .acc-t span{font-size:13px;color:#7a7a7a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '#amS .acc-c{flex:none;height:36px;padding:0 16px;border-radius:18px;background:#111;color:#fff;font:600 14px Inter,sans-serif;display:grid;place-items:center}' +
    '#amS .acc-x{flex:none;width:34px;height:34px;border-radius:50%;border:0;background:transparent;color:#9a9a9a;font-size:20px;cursor:pointer}' +
    'html.noir #amS .acc{background:#1b1a18;border-color:#2c2a27}html.noir #amS .acc-go{color:#f1eee9}html.noir #amS .acc-c{background:#f1eee9;color:#111}';
  var G = '<svg viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
  var F = '<svg viewBox="0 0 24 24"><path fill="#fff" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12z"/></svg>';
  var P = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>';
  var E = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/></svg>';
  var el = null, conf = null, verifier = null, emailNew = false;
  // Countries where Anyuak Music can send sign-in texts (must match Firebase's SMS region policy).
  var CC = [['United States', '1'], ['Canada', '1'], ['Ethiopia', '251'], ['Kenya', '254'], ['South Sudan', '211'], ['Australia', '61'], ['United Kingdom', '44']];
  function guessCc() {
    var tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    if (/Addis_Ababa/.test(tz)) return 2; if (/Nairobi/.test(tz)) return 3; if (/Juba/.test(tz)) return 4;
    if (/^Australia\//.test(tz)) return 5; if (/London/.test(tz)) return 6;
    if (/Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Regina|St_Johns|Montreal/.test(tz)) return 1; return 0;
  }
  function $(s) { return el.querySelector(s); }
  function note(t, ok) { var n = el.querySelectorAll('.note'); n.forEach(function (x) { x.textContent = t || ''; x.classList.toggle('ok', !!ok); }); }
  function step(s) { el.dataset.step = s; note(''); var f = el.querySelector('[data-p="' + s + '"] input'); if (f) setTimeout(function () { f.focus(); }, 60); }
  function niceErr(e) {
    var c = (e && e.code) || '';
    if (/popup-closed|cancelled-popup|user-cancelled/.test(c)) return '';
    if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return 'That email and password don’t match. Try again or reset your password.';
    if (/email-already-in-use/.test(c)) return 'You already have an account with that email. Sign in instead.';
    if (/weak-password/.test(c)) return 'Use at least 6 characters for your password.';
    if (/invalid-email/.test(c)) return 'Enter a valid email address.';
    if (/invalid-phone/.test(c)) return 'That number doesn’t look right. Check the country and the number.';
    if (/operation-not-allowed/.test(c)) return 'Texts can’t be sent to this country yet. Sign in with Google, Facebook or email instead.';
    if (/captcha|app-credential/.test(c)) return 'We couldn’t check your browser. Refresh the page and try again.';
    if (/invalid-verification-code/.test(c)) return 'That code isn’t right. Check the text and try again.';
    if (/too-many-requests|quota/.test(c)) return 'Too many tries. Wait a little and try again.';
    if (/account-exists-with-different-credential/.test(c)) return 'You signed up another way before. Use that option.';
    if (/network/.test(c)) return 'No connection. Check your internet and try again.';
    if (/popup-blocked|operation-not-supported|web-storage/.test(c)) return 'redirect';
    return 'Something went wrong (' + (c.replace('auth/', '') || 'unknown') + '). Try again or use another way to sign in.';
  }
  var hintEmail = '';
  function provider(p) {
    if (NATIVE && FA && (p === 'google' || p === 'apple')) return nativeSignIn(p);
    note('');
    var pr = p === 'google' ? new firebase.auth.GoogleAuthProvider() : new firebase.auth.FacebookAuthProvider();
    if (p === 'facebook') pr.addScope('email');
    if (p === 'google') pr.setCustomParameters(hintEmail ? { prompt: 'select_account', login_hint: hintEmail } : { prompt: 'select_account' });
    hintEmail = '';
    if (inApp) return auth.signInWithRedirect(pr).catch(function (e) { note(niceErr(e)); });
    auth.signInWithPopup(pr).catch(function (e) {
      var m = niceErr(e);
      if (m === 'redirect') return auth.signInWithRedirect(pr).catch(function (e2) { note(niceErr(e2)); });
      note(m);
    });
  }
  function addCss() { if (document.getElementById('amCss')) return; var st = document.createElement('style'); st.id = 'amCss'; st.textContent = css; document.head.appendChild(st); }
  function build() {
    addCss();
    el = document.createElement('div'); el.id = 'amS'; el.hidden = true; el.dataset.step = 'home';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Sign in');
    el.innerHTML = '<div class="sh"><div class="am-art" aria-hidden="true"></div><div class="gr"></div><button class="x" aria-label="Close" data-a="close">×</button>' +
      '<h2 id="amTtl">Log in to Anyuak Music</h2><p class="why" id="amWhy">Save songs, follow artists, make playlists and upload your music.</p>' +
      '<div data-p="saved"><div class="acc-list" id="amAcc"></div><div class="note"></div><button class="pv" data-a="other">Use another account</button><p class="sw">Don\u2019t have an account? <button class="lnk" data-a="toSignup">Sign up free</button></p></div>' +
      '<div data-p="home">' +
        (NATIVE ? '<button class="pv ap" data-a="apple">' + '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.87-.76-1.47.02-2.83.86-3.59 2.18-1.53 2.66-.39 6.59 1.1 8.75.73 1.05 1.6 2.24 2.73 2.2 1.1-.04 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.41 1.2-2.47-.03-.01-2.3-.88-2.32-3.5zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.31-.56.64-1.05 1.67-.92 2.66.97.07 1.96-.49 2.56-1.21z"/></svg>' + 'Continue with Apple</button>' : '') +
        (WRAP ? '' : '<button class="pv" data-a="google">' + G + 'Continue with Google</button>') +
        (NATIVE ? '' : '<button class="pv fb" data-a="facebook">' + F + 'Continue with Facebook</button>') +
        '<button class="pv" data-a="phone">' + P + 'Continue with phone</button>' +
        '<button class="pv dk" data-a="email">' + E + 'Continue with email</button>' +
        '<div class="note"></div>' +
        '<p class="sw" id="amSw"></p>' +
        '<div class="row" id="amBackSaved" hidden><button class="lnk" data-a="saved">Back to saved accounts</button></div>' +
      '</div>' +
      '<div data-p="email">' +
        '<input id="amEm" type="email" autocomplete="email" inputmode="email" placeholder="Email">' +
        '<input id="amPw" type="password" autocomplete="current-password" placeholder="Password">' +
        '<div class="note"></div>' +
        '<button class="pv dk" data-a="emailGo" id="amEmGo">Sign in</button>' +
        '<div class="row"><button class="lnk" data-a="emailMode" id="amEmMode">New here? Create an account</button><button class="lnk" data-a="reset">Forgot?</button></div>' +
        '<div class="row"><button class="lnk" data-a="back">Other ways to sign in</button></div>' +
      '</div>' +
      '<div data-p="phone">' +
        '<div class="amPhRow"><select id="amCc" aria-label="Country code">' + CC.map(function (c) { return '<option value="' + c[1] + '">' + c[0] + ' +' + c[1] + '</option>'; }).join('') + '</select>' +
        '<input id="amPh" type="tel" autocomplete="tel-national" inputmode="tel" placeholder="Phone number"></div>' +
        '<div class="note"></div>' +
        '<button class="pv dk" data-a="phoneGo" id="amPhGo">Text me a code</button>' +
        '<div class="row"><button class="lnk" data-a="back">Other ways to sign in</button></div>' +
      '</div>' +
      '<div data-p="code">' +
        '<input id="amCd" type="text" autocomplete="one-time-code" inputmode="numeric" maxlength="6" placeholder="6-digit code">' +
        '<div class="note"></div>' +
        '<button class="pv dk" data-a="codeGo" id="amCdGo">Verify</button>' +
        '<div class="row"><button class="lnk" data-a="phone">Use a different number</button></div>' +
      '</div>' +
      '<p class="fine">By continuing you agree to the <a href="/terms.html" target="_blank">Terms</a> and <a href="/privacy.html" target="_blank">Privacy Policy</a>.</p>' +
      '<div id="amRc"></div></div>';
    document.body.appendChild(el);
    el.addEventListener('click', function (e) {
      if (e.target === el) return close();
      var b = e.target.closest('[data-a]'); if (!b) return;
      var a = b.dataset.a;
      if (a === 'close') close();
      else if (a === 'google' || a === 'facebook' || a === 'apple') provider(a);
      else if (a === 'email') step('email');
      else if (a === 'phone') step('phone');
      else if (a === 'back') step('home');
      else if (a === 'other') { step('home'); setMode('login'); var bs = $('#amBackSaved'); if (bs) bs.hidden = !accts().length; }
      else if (a === 'saved') { showSaved(); }
      else if (a === 'forget') { forget(b.dataset.u); if (accts().length) renderSaved(); else { step('home'); setMode('login'); } }
      else if (a === 'acct') continueAs(b.dataset.u);
      else if (a === 'emailMode') { setMode(emailNew ? 'login' : 'signup'); note(''); }
      else if (a === 'toSignup') { if (el.dataset.step === 'saved') step('home'); setMode('signup'); }
      else if (a === 'toLogin') setMode('login');
      else if (a === 'emailGo') emailGo();
      else if (a === 'reset') {
        var em = $('#amEm').value.trim(); if (!em) { note('Type your email first, then tap Forgot?'); return; }
        // the link brings people back to the app; if that address is refused, send the plain link
        var sent = function () { note('If this email has a password account, a reset link is on its way. Check Spam too. Signed up with Google, Apple or your phone? Use that option instead, those accounts have no password.', true); };
        auth.sendPasswordResetEmail(em, { url: 'https://anyuakmusic.com/?signin=1' }).then(sent, function (e) {
          if (/continue-uri|unauthorized-domain|invalid-continue/.test(String(e && e.code))) return auth.sendPasswordResetEmail(em).then(sent, function (e2) { note(niceErr(e2)); });
          note(niceErr(e)); });
      }
      else if (a === 'phoneGo') phoneGo();
      else if (a === 'codeGo') codeGo();
    });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') close();
      if (e.key !== 'Enter') return;
      if (e.target.id === 'amEm' || e.target.id === 'amPw') emailGo();
      if (e.target.id === 'amPh') phoneGo();
      if (e.target.id === 'amCd') codeGo();
    });
  }
  function busy(id, on, label) { var b = $(id); b.disabled = on; if (label) b.textContent = label; }
  function emailGo() {
    var em = $('#amEm').value.trim(), pw = $('#amPw').value;
    if (!em || !pw) { note('Enter your email and a password.'); return; }
    var lbl = emailNew ? 'Create account' : 'Log in';
    busy('#amEmGo', true, emailNew ? 'Creating…' : 'Logging in…');
    (emailNew ? auth.createUserWithEmailAndPassword(em, pw) : auth.signInWithEmailAndPassword(em, pw))
      .catch(function (e) { busy('#amEmGo', false, lbl); note(niceErr(e)); });
  }
  var phTry = 0;
  function phoneGo() {
    var n = $('#amPh').value.replace(/[^\d+]/g, '');
    if (!n) { note('Enter your phone number.'); return; }
    if (n[0] !== '+') n = '+' + $('#amCc').value + n.replace(/^0+/, '');
    if (!/^\+\d{8,15}$/.test(n)) { note('That number doesn\u2019t look right. Check the country and the number.'); return; }
    var me = ++phTry, done = false;
    busy('#amPhGo', true, 'Sending\u2026'); note('');
    try { if (!verifier) verifier = new firebase.auth.RecaptchaVerifier('amRc', { size: 'invisible' }); } catch (e) {}
    // If Google shows a quick "I'm not a robot" picture check, it appears above this sheet.
    var t1 = setTimeout(function () { if (!done && me === phTry) note('Still sending\u2026 If a picture check popped up, finish it and the code will be on its way.', true); }, 9000);
    var t2 = setTimeout(function () {
      if (done || me !== phTry) return; done = true;
      busy('#amPhGo', false, 'Text me a code');
      note('The text is taking too long. Tap \u201cText me a code\u201d to try again, or use Google, Facebook or email.');
      try { verifier.clear(); } catch (_) {} verifier = null; $('#amRc').innerHTML = '';
    }, 45000);
    auth.signInWithPhoneNumber(n, verifier).then(function (c) {
      if (me !== phTry) return; done = true; clearTimeout(t1); clearTimeout(t2);
      conf = c; busy('#amPhGo', false, 'Text me a code'); step('code'); note('We texted a code to ' + n + '. It can take up to a minute.', true);
    }, function (e) {
      if (me !== phTry) return; done = true; clearTimeout(t1); clearTimeout(t2);
      busy('#amPhGo', false, 'Text me a code'); note(niceErr(e));
      try { verifier.clear(); } catch (_) {} verifier = null; $('#amRc').innerHTML = '';
    });
  }
  function codeGo() {
    var c = $('#amCd').value.replace(/\D/g, '');
    if (!conf) { step('phone'); return; }
    if (c.length < 6) { note('Enter the 6-digit code.'); return; }
    busy('#amCdGo', true, 'Verifying…');
    conf.confirm(c).catch(function (e) { busy('#amCdGo', false, 'Verify'); note(niceErr(e)); });
  }
  function maskE(e) { var m = String(e || '').split('@'); if (m.length < 2) return e || ''; return m[0].slice(0, 2) + '\u2022\u2022\u2022@' + m[1]; }
  function maskP(p) { p = String(p || ''); return p ? '\u2022\u2022\u2022 ' + p.slice(-4) : ''; }
  var VIA = { google: 'Google', apple: 'Apple', facebook: 'Facebook', phone: 'phone', email: 'email' };
  function escH(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function renderSaved() {
    var list = accts();
    $('#amAcc').innerHTML = list.map(function (a) {
      var nm = a.name || (a.method === 'phone' ? maskP(a.phone) : a.email) || 'Your account';
      var hint = a.method === 'phone' ? maskP(a.phone) : maskE(a.email);
      var avi = a.photo ? '<img src="' + escH(a.photo) + '" alt="">' : escH((nm.trim()[0] || '?').toUpperCase());
      return '<div class="acc"><button type="button" class="acc-go" data-a="acct" data-u="' + escH(a.uid) + '"><span class="acc-av">' + avi + '</span><span class="acc-t"><b>' + escH(nm) + '</b><span>' + escH((hint ? hint + ' \u00b7 ' : '') + 'with ' + (VIA[a.method] || 'email')) + '</span></span><span class="acc-c">Continue</span></button><button type="button" class="acc-x" data-a="forget" data-u="' + escH(a.uid) + '" aria-label="Remove ' + escH(nm) + ' from this device">\u00d7</button></div>';
    }).join('');
  }
  function showSaved() { renderSaved(); step('saved'); $('#amTtl').textContent = 'Welcome back'; $('#amWhy').textContent = whyTxt || 'Tap your account to log back in.'; }
  function continueAs(uid) {
    var a = accts().filter(function (x) { return x.uid === uid; })[0]; if (!a) return;
    note('');
    if (a.method === 'google') { hintEmail = a.email || ''; return provider('google'); }
    if (a.method === 'apple' || a.method === 'facebook') return provider(a.method);
    if (a.method === 'phone' && a.phone) {
      step('phone'); var cc = '', num = a.phone;
      CC.forEach(function (c, i) { if (!cc && a.phone.indexOf('+' + c[1]) === 0) { cc = c[1]; try { $('#amCc').selectedIndex = i; } catch (e) {} num = a.phone.slice(c[1].length + 1); } });
      $('#amPh').value = cc ? num : a.phone; return phoneGo();
    }
    setMode('login'); step('email'); $('#amEm').value = a.email || ''; setTimeout(function () { try { $('#amPw').focus(); } catch (e) {} }, 80);
  }
  var whyTxt = '';
  // Two clear doors, like the big apps: "Sign up free" for new people, "Log in" for people who already have an account.
  // Google, Facebook and phone work for both: a new person simply gets a new account.
  function setMode(m) {
    emailNew = m === 'signup';
    $('#amTtl').textContent = emailNew ? 'Sign up free' : 'Log in to Anyuak Music';
    el.setAttribute('aria-label', emailNew ? 'Sign up' : 'Log in');
    $('#amWhy').textContent = whyTxt || (emailNew ? 'Create your free account to save songs, follow artists and make playlists.' : 'Welcome back. Pick the way you signed up.');
    $('#amSw').innerHTML = emailNew ? 'Already have an account? <button class="lnk" data-a="toLogin">Log in</button>' : 'Don\u2019t have an account? <button class="lnk" data-a="toSignup">Sign up free</button>';
    $('#amEmGo').textContent = emailNew ? 'Create account' : 'Log in';
    $('#amEmMode').textContent = emailNew ? 'Have an account? Log in' : 'New here? Create an account';
    $('#amPw').autocomplete = emailNew ? 'new-password' : 'current-password';
    $('#amPw').placeholder = emailNew ? 'Create a password (6+ characters)' : 'Password';
  }
  function open(why, mode) {
    if (auth.currentUser) return;
    if (!el) build();
    try { $('#amCc').selectedIndex = guessCc(); } catch (e) {}
    whyTxt = why ? why.replace(/\.$/, '') + '.' : '';
    setMode(mode === 'signup' ? 'signup' : 'login');
    el.hidden = false; step('home'); try { var bs = $('#amBackSaved'); if (bs) bs.hidden = !accts().length; } catch (e) {}
    if (mode !== 'signup' && accts().length) showSaved();
    var on = function () { el.classList.add('on'); };
    requestAnimationFrame(on); setTimeout(on, 60);
  }
  function close() { if (!el) return; el.classList.remove('on'); setTimeout(function () { el.hidden = true; }, 220); }
  window.AMSignIn = open; window.AMSignUp = function (why) { open(why, 'signup'); };
  try { if (sessionStorage.getItem('am-reopen')) { sessionStorage.removeItem('am-reopen'); ready.then(function () { if (!me) setTimeout(function () { open(); }, 650); }); } } catch (e) {}
  window.AMAuth = {
    signOut: function () { return auth.signOut(); },
    deleteUser: function () {
      var u = auth.currentUser; if (!u) return Promise.resolve(true);
      var prov = (u.providerData || []).map(function (x) { return x.providerId; });
      var apple = prov.indexOf('apple.com') >= 0, google = prov.indexOf('google.com') >= 0, code = null;
      function reauth() {
        if (NATIVE && FA && (apple || google)) return nativeCred(apple ? 'apple' : 'google').then(function (x) { code = x.code; return u.reauthenticateWithCredential(x.cred); });
        if (google) { var pr = new firebase.auth.GoogleAuthProvider(); return u.reauthenticateWithPopup(pr); }
        if (prov.indexOf('facebook.com') >= 0) return u.reauthenticateWithPopup(new firebase.auth.FacebookAuthProvider());
        throw { code: 'auth/requires-recent-login' };
      }
      function revoke() { try { if (apple && code && auth.revokeAccessToken) return auth.revokeAccessToken(code).catch(function () {}); } catch (e) {} }
      return u.delete().then(function () { return true; }).catch(function (e) {
        if (!/requires-recent-login/.test(String(e && e.code))) return auth.signOut().then(function () { return false; });
        return Promise.resolve().then(reauth).then(function () { return revoke(); }).then(function () { return u.delete(); }).then(function () { return true; })
          .catch(function () { return auth.signOut().then(function () { return false; }); });
      });
    },
    remember: function (info) { try { rememberUser(auth.currentUser, info); } catch (e) {} },
    accounts: accts,
    native: NATIVE,
    current: function () { return auth.currentUser; }
  };

  /* ---------- desktop sidebar extras (shown only on wide screens by am-desktop.css) ---------- */
  function sideExtras() {
    addCss();
    var tb = document.querySelector('.tabbar'); if (!tb || tb.querySelector('.am-side-brand')) return;
    var logo = '<img src="/icon.svg" alt="" width="34" height="34">';
    var brand = document.createElement('a'); brand.className = 'am-side-brand'; brand.setAttribute('aria-label', 'Anyuak Music home'); brand.title = 'Anyuak Music'; brand.href = '#listen';
    brand.innerHTML = logo + '<span>Anyuak Music</span>';
    tb.insertBefore(brand, tb.firstChild);
    var cta = document.createElement('div'); cta.className = 'am-side-cta'; cta.hidden = true;
    cta.innerHTML = '<b>Listen free</b><p>Sign up to save songs, follow artists and make playlists.</p><button type="button" data-m="signup">Sign up free</button><button type="button" class="am-login" data-m="login">Log in</button>';
    cta.querySelectorAll('button').forEach(function (b) { b.onclick = function () { open('', b.dataset.m); }; });
    tb.appendChild(cta);
    var foot = document.createElement('div'); foot.className = 'am-side-foot';
    foot.innerHTML = '<a href="/about.html">About</a><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a><br>© ' + new Date().getFullYear() + ' Anyuak Music';
    tb.appendChild(foot);
    // Top-right on a computer, like the big music apps: "Sign up" + a white "Log in" pill for visitors.
    var top = document.createElement('div'); top.className = 'am-topauth'; top.hidden = true;
    top.innerHTML = '<button type="button" class="am-tsu">Sign up</button><button type="button" class="am-tli">Log in</button>';
    top.querySelector('.am-tsu').onclick = function () { open('', 'signup'); };
    top.querySelector('.am-tli').onclick = function () { open('', 'login'); };
    document.body.appendChild(top);
    ready.then(function () { cta.hidden = !!me; top.hidden = !!me; document.documentElement.classList.toggle('am-guest', !me); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sideExtras); else sideExtras();
  auth.getRedirectResult().catch(function (e) {
    var m = niceErr(e);
    if (m && m !== 'redirect') { open(); note(m); }
  });
})();

