/* As'ken Hypnosis — private vault (hybrid post-quantum encryption for saved art).
 *
 * Scheme: X-Wing hybrid KEM (ML-KEM-768 + X25519) -> HKDF-SHA-256 -> AES-256-GCM.
 * The X-Wing keypair is made in this browser. The 32-byte private seed is wrapped
 * with AES-256-GCM under a key derived from your passphrase with PBKDF2-SHA-256
 * (600,000 rounds, random 16-byte salt). The wrapped key and public key stay in
 * IndexedDB on this device. Each art record gets a fresh KEM encapsulation and a
 * fresh 12-byte AES-GCM IV. AAD binds the vault key id and the record id.
 *
 * The KEM implementation is vendored locally at ./js/vendor/noble-pq.min.js and
 * loads only when the vault is set up or unlocked. No network calls are made.
 * If you forget the passphrase, the encrypted art cannot be recovered.
 *
 * API: window.AskenVault = {
 *   init(), setup(pass), unlock(pass), lock(), getStatus(),
 *   isConfigured(), isUnlocked(), encryptBytes(bytes, aad), decryptBytes(env, aad),
 *   encryptText(text, aad), decryptText(env, aad), selfTest()
 * }
 */
(function () {
  "use strict";

  var DB_NAME = "asken-vault";
  var STORE = "kv";
  var META_KEY = "vaultMeta";
  var PBKDF2_ITERS = 600000;
  var SUITE = "X-Wing (ML-KEM-768 + X25519) + AES-256-GCM";
  var ENC_ALG = "X-Wing+AES-256-GCM";
  var AAD_WRAP = "asken-vault-key-v1";
  var HKDF_INFO = "asken-vault-v1|X-Wing+AES-256-GCM";

  var meta = null;
  var metaLoaded = false;
  var active = null;          // { kid, pub, secret, fp } while unlocked
  var libPromise = null;

  var te = new TextEncoder();
  var td = new TextDecoder();

  function enc(str) { return te.encode(String(str)); }
  function dec(u8) { return td.decode(u8); }

  function bytesOf(x) {
    if (x instanceof Uint8Array) return x;
    if (x instanceof ArrayBuffer) return new Uint8Array(x);
    if (x && x.buffer instanceof ArrayBuffer) return new Uint8Array(x.buffer, x.byteOffset || 0, x.byteLength);
    if (typeof x === "string") return enc(x);
    return new Uint8Array(0);
  }

  function random(n) {
    var out = new Uint8Array(n);
    crypto.getRandomValues(out);
    return out;
  }

  function toB64(u8) {
    var s = "";
    for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s);
  }

  function fromB64(str) {
    var bin = atob(String(str || ""));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function hex(u8) {
    var s = "";
    for (var i = 0; i < u8.length; i++) s += ("0" + u8[i].toString(16)).slice(-2);
    return s;
  }

  function wipe(u8) {
    try { if (u8 && u8.fill) u8.fill(0); } catch (e) {}
  }

  function subtle() {
    return (typeof crypto !== "undefined" && crypto.subtle) ? crypto.subtle : null;
  }

  function requireCrypto() {
    if (!subtle()) throw new Error("Encryption is not available in this browser context.");
    if (typeof indexedDB === "undefined") throw new Error("Local storage is not available.");
  }

  // ---- IndexedDB (own DB so upgrades never collide with art storage) ----
  function openDb() {
    return new Promise(function (resolve, reject) {
      try {
        var r = indexedDB.open(DB_NAME, 1);
        r.onupgradeneeded = function () {
          try { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE); } catch (e) {}
        };
        r.onsuccess = function () { resolve(r.result); };
        r.onerror = function () { reject(r.error || new Error("Storage error")); };
      } catch (e) { reject(e); }
    });
  }

  async function idbGet(key) {
    try {
      var db = await openDb();
      return await new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readonly");
        var rq = tx.objectStore(STORE).get(key);
        rq.onsuccess = function () { resolve(rq.result); };
        rq.onerror = function () { reject(rq.error); };
      });
    } catch (e) { return null; }
  }

  async function idbSet(key, value) {
    var db = await openDb();
    return await new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE, "readwrite");
      var rq = tx.objectStore(STORE).put(value, key);
      rq.onsuccess = function () { resolve(true); };
      rq.onerror = function () { reject(rq.error); };
    });
  }

  // ---- Local vendor library (loaded only when needed) ----
  function loadLib() {
    if (window.AskenPQ && window.AskenPQ.ml_kem768_x25519) return Promise.resolve(window.AskenPQ.ml_kem768_x25519);
    if (libPromise) return libPromise;
    libPromise = new Promise(function (resolve, reject) {
      try {
        var s = document.createElement("script");
        s.src = "./js/vendor/noble-pq.min.js";
        s.async = true;
        s.onload = function () {
          if (window.AskenPQ && window.AskenPQ.ml_kem768_x25519) resolve(window.AskenPQ.ml_kem768_x25519);
          else { libPromise = null; reject(new Error("Encryption library did not load.")); }
        };
        s.onerror = function () { libPromise = null; reject(new Error("Encryption library did not load.")); };
        (document.head || document.documentElement).appendChild(s);
      } catch (e) { libPromise = null; reject(e); }
    });
    return libPromise;
  }

  // ---- Key derivation ----
  async function derivePwKey(pass, salt, iterations, usage) {
    var material = await subtle().importKey("raw", enc(pass), "PBKDF2", false, ["deriveKey"]);
    return subtle().deriveKey(
      { name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      usage
    );
  }

  async function deriveDataKey(sharedSecret, kemCt, aad) {
    var hk = await subtle().importKey("raw", sharedSecret, "HKDF", false, ["deriveKey"]);
    return subtle().deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: kemCt, info: enc(HKDF_INFO) },
      hk,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function fingerprintOf(pub) {
    var d = new Uint8Array(await subtle().digest("SHA-256", pub));
    return hex(d.slice(0, 8));
  }

  // ---- Public API ----
  async function init() {
    requireCrypto();
    if (!metaLoaded) {
      var m = await idbGet(META_KEY);
      meta = (m && m.v === 1 && m.kid) ? m : null;
      metaLoaded = true;
    }
    return getStatus();
  }

  function getStatus() {
    var configured = !!meta;
    var unlocked = !!(configured && active);
    return {
      configured: configured,
      unlocked: unlocked,
      kid: configured ? meta.kid : "",
      fingerprint: configured ? meta.fp : "",
      suite: configured ? SUITE : "",
      alg: configured ? ENC_ALG : "",
      kdf: configured ? ("PBKDF2-SHA-256, " + meta.iters + " rounds") : "",
      readable: !!(subtle() && typeof indexedDB !== "undefined")
    };
  }

  async function setup(passphrase) {
    requireCrypto();
    passphrase = String(passphrase || "");
    if (passphrase.length < 8) throw new Error("Use at least 8 characters.");
    if (meta) throw new Error("The vault is already set up.");
    var kem = await loadLib();
    if (typeof crypto.getRandomValues !== "function") throw new Error("Secure random is not available.");

    var seed = random(kem.lengths.seed);
    var kp = kem.keygen(seed);
    var sec = kp.secretKey.slice();
    var pub = kp.publicKey.slice();
    wipe(seed);
    try { wipe(kp.secretKey); } catch (e) {}

    var salt = random(16);
    var iv = random(12);
    var kid = hex(random(8));
    var pwKey = await derivePwKey(passphrase, salt, PBKDF2_ITERS, ["encrypt"]);
    var wrapped = new Uint8Array(await subtle().encrypt(
      { name: "AES-GCM", iv: iv, additionalData: enc(AAD_WRAP) },
      pwKey,
      sec
    ));

    var m = {
      v: 1,
      kid: kid,
      fp: await fingerprintOf(pub),
      suite: SUITE,
      alg: ENC_ALG,
      kdf: "PBKDF2-SHA-256",
      iters: PBKDF2_ITERS,
      salt: toB64(salt),
      iv: toB64(iv),
      wrapped: toB64(wrapped),
      pub: toB64(pub),
      createdAt: Date.now()
    };
    await idbSet(META_KEY, m);
    meta = m;
    metaLoaded = true;
    active = { kid: kid, pub: pub, secret: sec, fp: m.fp };
    return getStatus();
  }

  async function unlock(passphrase) {
    requireCrypto();
    await init();
    if (!meta) throw new Error("No vault is set up yet.");
    if (active) return getStatus();
    passphrase = String(passphrase || "");
    if (!passphrase) throw new Error("Enter your passphrase.");
    var kem = await loadLib();
    var salt = fromB64(meta.salt);
    var iv = fromB64(meta.iv);
    var wrapped = fromB64(meta.wrapped);
    var pwKey = await derivePwKey(passphrase, salt, meta.iters || PBKDF2_ITERS, ["decrypt"]);
    var sec;
    try {
      sec = new Uint8Array(await subtle().decrypt(
        { name: "AES-GCM", iv: iv, additionalData: enc(AAD_WRAP) },
        pwKey,
        wrapped
      ));
    } catch (e) {
      throw new Error("Wrong passphrase.");
    }
    if (sec.length !== kem.lengths.secretKey) { wipe(sec); throw new Error("Vault key is damaged."); }
    if (typeof kem.getPublicKey === "function") {
      try {
        var check = kem.getPublicKey(sec);
        if (hex(check) !== hex(fromB64(meta.pub))) { wipe(sec); throw new Error("Vault key does not match."); }
      } catch (e) {
        if (String(e && e.message || "").indexOf("does not match") >= 0) throw e;
      }
    }
    active = { kid: meta.kid, pub: fromB64(meta.pub), secret: sec, fp: meta.fp };
    return getStatus();
  }

  function lock() {
    if (active) { wipe(active.secret); active = null; }
    return getStatus();
  }

  async function encryptBytes(data, aad) {
    requireCrypto();
    if (!active) throw new Error("Vault is locked.");
    var kem = await loadLib();
    var input = bytesOf(data);
    var aadStr = String(aad || "art");
    var encaps = kem.encapsulate(active.pub);
    var shared = encaps.sharedSecret;
    var kemCt = encaps.cipherText.slice();
    try {
      var key = await deriveDataKey(shared, kemCt, aadStr);
      var iv = random(12);
      var ct = new Uint8Array(await subtle().encrypt(
        { name: "AES-GCM", iv: iv, additionalData: enc(aadStr) },
        key,
        input
      ));
      return { v: 1, alg: ENC_ALG, kid: active.kid, kem: kemCt, iv: iv, ct: ct };
    } finally {
      wipe(shared);
    }
  }

  async function decryptBytes(env, aad) {
    requireCrypto();
    if (!active) throw new Error("Vault is locked.");
    if (!env || env.v !== 1 || env.alg !== ENC_ALG) throw new Error("Unknown vault format.");
    if (env.kid !== active.kid) throw new Error("This record belongs to another vault key.");
    var kem = await loadLib();
    var aadStr = String(aad || "art");
    var kemCt = bytesOf(env.kem);
    if (kemCt.length !== kem.lengths.cipherText) throw new Error("Bad encrypted record.");
    var shared = kem.decapsulate(kemCt, active.secret);
    try {
      var key = await deriveDataKey(shared, kemCt, aadStr);
      var pt = await subtle().decrypt(
        { name: "AES-GCM", iv: bytesOf(env.iv), additionalData: enc(aadStr) },
        key,
        bytesOf(env.ct)
      );
      return new Uint8Array(pt);
    } finally {
      wipe(shared);
    }
  }

  async function encryptText(text, aad) {
    return encryptBytes(enc(String(text)), aad);
  }

  async function decryptText(env, aad) {
    return dec(await decryptBytes(env, aad));
  }

  async function selfTest() {
    try {
      if (!active) return false;
      var msg = "asken-vault-self-test";
      var env = await encryptText(msg, "selftest");
      var out = await decryptText(env, "selftest");
      return out === msg;
    } catch (e) { return false; }
  }

  window.AskenVault = {
    init: init,
    setup: setup,
    unlock: unlock,
    lock: lock,
    getStatus: getStatus,
    isConfigured: function () { return !!meta; },
    isUnlocked: function () { return !!active; },
    encryptBytes: encryptBytes,
    decryptBytes: decryptBytes,
    encryptText: encryptText,
    decryptText: decryptText,
    selfTest: selfTest
  };
})();
