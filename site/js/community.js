/* As'ken Hypnosis — Community presets (upload, share, import).
 * Self-contained, no dependencies, no network calls except ./community-presets.json
 * (an optional static list of featured looks; falls back to the built-in starter looks).
 *
 * API: window.AskenCommunity.init({mount, getCurrentFields, applyPreset, notify})
 *      window.AskenCommunity.validate(input) -> {ok, preset?, errors?}
 *      window.AskenCommunity.encode(preset) -> share code (string)
 *      window.AskenCommunity.decode(codeOrLink) -> preset or null
 *
 * Storage: localStorage key asken-community-v1 ({v:1, items:[...]}, max 40, newest first).
 * Share link: <origin><path>?preset=<code>#community  (never uses the hash for the code).
 * Privacy: presets stay in this browser. Sharing happens by code or link.
 * Every user-supplied string is rendered with textContent, never innerHTML.
 * Safety: every preset is validated against the visual field set in presets.js.
 * Community presets must keep brightness 0.82-0.95 and arms x swirlSpeed <= 2.6.
 */
(function () {
  "use strict";

  var LS_KEY = "asken-community-v1";
  var MAX_ITEMS = 40;
  var MAX_FILE = 8192;
  var MAX_CODE = 16000;
  var BANNED_CHARS = /[\u0000-\u001f\u007f<>]/g;

  var SPEC = [
    { k: "ringCount", t: "int", min: 2, max: 14 },
    { k: "ringPulse", t: "bool" },
    { k: "swirl", t: "bool" },
    { k: "arms", t: "int", min: 2, max: 6 },
    { k: "swirlSpeed", t: "num", min: 0, max: 1.5 },
    { k: "orb", t: "bool" },
    { k: "points", t: "int", min: 3, max: 12 },
    { k: "pointAngle", t: "num", min: 0.05, max: 1 },
    { k: "twist", t: "num", min: 0, max: 3 },
    { k: "wobble", t: "num", min: 0, max: 0.6 },
    { k: "speed", t: "num", min: 0, max: 1.5 },
    { k: "count", t: "int", min: 3, max: 40 },
    { k: "spread", t: "num", min: 0, max: 1 },
    { k: "size", t: "num", min: 0.4, max: 1.3 },
    { k: "brightness", t: "num", min: 0.82, max: 0.95 },
    { k: "reverse", t: "bool" },
    { k: "c1", t: "color" },
    { k: "c2", t: "color" },
    { k: "glow", t: "bool" },
    { k: "pulse", t: "bool" },
    { k: "fxMode", t: "enum", values: ["off", "checker", "rings", "stars"] }
  ];
  var SPEC_BY_KEY = {};
  var LABELS = {
    ringCount: "Circle rings", ringPulse: "Ring pulse", swirl: "Spiral swirl",
    arms: "Swirl arms", swirlSpeed: "Swirl speed", orb: "Center orb",
    points: "Shape points", pointAngle: "Point angle", twist: "Twists",
    wobble: "Wobble", speed: "Rotation speed", count: "Count", spread: "Spread",
    size: "Size", brightness: "Brightness", reverse: "Direction",
    c1: "Color 1", c2: "Color 2", glow: "Glow", pulse: "Soft line pulse",
    fxMode: "Extra layer"
  };
  for (var si = 0; si < SPEC.length; si++) SPEC_BY_KEY[SPEC[si].k] = SPEC[si];

  var CALM_FALLBACK = {
    ringCount: 8, ringPulse: true, swirl: true, arms: 2, swirlSpeed: 0.62, orb: true,
    points: 6, pointAngle: 0.58, twist: 0.85, wobble: 0.16, speed: 0.30, count: 14,
    spread: 0.55, size: 0.95, brightness: 0.92, reverse: false,
    c1: "#7c4dff", c2: "#2196f3", glow: true, pulse: false, fxMode: "off"
  };

  var state = {
    inited: false,
    mount: null,
    opts: null,
    items: [],
    featured: [],
    featuredSource: "starter",
    appliedSig: "",
    storageOk: true
  };
  var ui = {};

  /* ---------- small helpers ---------- */

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function isPlainObject(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }

  function cloneFields(src) {
    var out = {};
    for (var i = 0; i < SPEC.length; i++) out[SPEC[i].k] = src[SPEC[i].k];
    return out;
  }

  function getCalm() {
    try {
      if (typeof window !== "undefined" && window.AskenPresets &&
          typeof window.AskenPresets.fields === "function") {
        var f = window.AskenPresets.fields("calm");
        if (f && typeof f === "object") return f;
      }
    } catch (e) {}
    return cloneFields(CALM_FALLBACK);
  }

  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }

  function clearChildren(el) {
    if (!el) return;
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function setMsg(el, text, isErr) {
    if (!el) return;
    el.textContent = text || "";
    el.className = "cm-msg" + (isErr ? " err" : "");
  }

  function newId() {
    return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function slug(s) {
    var out = String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return out.slice(0, 32) || "preset";
  }

  /* ---------- base64url + UTF-8 ---------- */

  function utf8Encode(str) {
    if (typeof TextEncoder !== "undefined") {
      var enc = new TextEncoder();
      return enc.encode(str);
    }
    return null;
  }

  function utf8Decode(bytes) {
    if (typeof TextDecoder !== "undefined") {
      var dec = new TextDecoder("utf-8");
      return dec.decode(bytes);
    }
    return null;
  }

  function b64urlEncode(str) {
    try {
      var bytes = utf8Encode(str);
      var bin = "";
      if (bytes) {
        for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      } else {
        bin = unescape(encodeURIComponent(str));
      }
      var b64;
      if (typeof btoa === "function") b64 = btoa(bin);
      else if (typeof Buffer !== "undefined") b64 = Buffer.from(bin, "binary").toString("base64");
      else return "";
      return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    } catch (e) { return ""; }
  }

  function b64urlDecode(s) {
    if (!s || !/^[A-Za-z0-9_-]+=[A-Za-z0-9_-]*$|^[A-Za-z0-9_-]+$/.test(s)) return "";
    try {
      var b64 = s.replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      var bin;
      if (typeof atob === "function") bin = atob(b64);
      else if (typeof Buffer !== "undefined") bin = Buffer.from(b64, "base64").toString("binary");
      else return "";
      if (typeof TextDecoder !== "undefined") {
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var dec = utf8Decode(bytes);
        if (dec !== null) return dec;
      }
      return decodeURIComponent(escape(bin));
    } catch (e) { return ""; }
  }

  /* ---------- validation ---------- */

  function cleanText(v, label, max, required) {
    var res = { ok: true, value: "" };
    if (v === undefined || v === null) {
      if (required) { res.ok = false; res.error = label + " is required."; }
      return res;
    }
    if (typeof v !== "string") {
      res.ok = false; res.error = label + " must be text."; return res;
    }
    var s = v.replace(BANNED_CHARS, " ").replace(/\s+/g, " ").trim();
    if (!s && required) {
      res.ok = false; res.error = label + " is required."; return res;
    }
    if (s.length > max) {
      res.ok = false; res.error = label + " must be " + max + " characters or fewer."; return res;
    }
    res.value = s;
    return res;
  }

  function validate(input) {
    var errors = [];

    if (typeof input === "string") {
      if (input.length > MAX_FILE) return { ok: false, errors: ["Preset file is too large. Keep it under 8 KB."] };
      try { input = JSON.parse(input); }
      catch (e) { return { ok: false, errors: ["That is not valid preset JSON."] }; }
    }
    if (!isPlainObject(input)) return { ok: false, errors: ["Preset must be a JSON object."] };

    var rawFields, nameIn, authorIn, blurbIn;
    if (hasOwn(input, "fields")) {
      if (!isPlainObject(input.fields)) return { ok: false, errors: ["Preset fields must be an object."] };
      rawFields = input.fields;
      nameIn = input.name; authorIn = input.author; blurbIn = input.blurb;
    } else {
      // Bare fields object, with optional name/author/blurb alongside.
      rawFields = {};
      var hasKnown = false;
      for (var key in input) {
        if (!hasOwn(input, key)) continue;
        if (key === "name" || key === "author" || key === "blurb") continue;
        rawFields[key] = input[key];
        if (hasOwn(SPEC_BY_KEY, key)) hasKnown = true;
      }
      if (!hasKnown) return { ok: false, errors: ["No preset settings were found. Upload a preset JSON file or share code."] };
      nameIn = input.name; authorIn = input.author; blurbIn = input.blurb;
    }

    var nm, au, bl;
    if (nameIn === undefined || nameIn === null) {
      nm = cleanText("My look", "Name", 28, true);
    } else {
      nm = cleanText(nameIn, "Name", 28, true);
    }
    if (!nm.ok) errors.push(nm.error);
    au = cleanText(authorIn, "Author", 20, false);
    if (!au.ok) errors.push(au.error);
    bl = cleanText(blurbIn, "Description", 120, false);
    if (!bl.ok) errors.push(bl.error);

    // Reject settings that are not part of the visual preset set.
    for (var fk in rawFields) {
      if (hasOwn(rawFields, fk) && !hasOwn(SPEC_BY_KEY, fk)) {
        var safeKey = String(fk).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "setting";
        errors.push("Unknown setting: " + safeKey + ".");
      }
    }

    var base = getCalm();
    var fields = {};
    var typeOk = true;
    for (var i = 0; i < SPEC.length; i++) {
      var spec = SPEC[i], k = spec.k, label = LABELS[k] || k;
      var v = rawFields[k];
      if (v === undefined) { fields[k] = base[k]; continue; }

      if (spec.t === "bool") {
        if (typeof v !== "boolean") { errors.push(label + " must be true or false."); typeOk = false; continue; }
        fields[k] = v;
      } else if (spec.t === "color") {
        if (typeof v !== "string" || !/^#[0-9a-fA-F]{6}$/.test(v)) {
          errors.push(label + " must be a hex color like #7c4dff."); typeOk = false; continue;
        }
        fields[k] = v.toLowerCase();
      } else if (spec.t === "enum") {
        if (typeof v !== "string" || spec.values.indexOf(v) < 0) {
          errors.push(label + " must be one of: " + spec.values.join(", ") + "."); typeOk = false; continue;
        }
        fields[k] = v;
      } else {
        if (typeof v !== "number" || !isFinite(v)) {
          errors.push(label + " must be a number."); typeOk = false; continue;
        }
        if (spec.t === "int" && Math.floor(v) !== v) {
          errors.push(label + " must be a whole number."); typeOk = false; continue;
        }
        if (v < spec.min || v > spec.max) {
          errors.push(label + " must be between " + spec.min + " and " + spec.max + ".");
          typeOk = false; continue;
        }
        fields[k] = v;
      }
    }

    // Keep the rim change rate slow: arms x swirlSpeed (WCAG limit is 3 Hz; stay lower).
    if (typeOk && typeof fields.arms === "number" && typeof fields.swirlSpeed === "number" &&
        fields.arms * fields.swirlSpeed > 2.6 + 1e-9) {
      errors.push("Too fast at the rim. Lower arms or swirl speed (arms x swirl speed must stay at or under 2.6).");
    }

    if (errors.length) return { ok: false, errors: errors.slice(0, 8) };

    return {
      ok: true,
      preset: {
        name: nm.value,
        author: au.value || "",
        blurb: bl.value || "",
        fields: fields
      }
    };
  }

  /* ---------- share code ---------- */

  function encode(preset) {
    var v = validate(preset);
    if (!v.ok) return "";
    var p = v.preset;
    var f = {};
    for (var i = 0; i < SPEC.length; i++) f[SPEC[i].k] = p.fields[SPEC[i].k];
    var payload = { n: p.name, a: p.author || "", b: p.blurb || "", f: f };
    return b64urlEncode(JSON.stringify(payload));
  }

  function decode(code) {
    if (typeof code !== "string") return null;
    var s = code.trim();
    if (!s || s.length > MAX_CODE) return null;

    var m = /[?&]preset=([^&#\s]+)/.exec(s);
    if (m) {
      s = m[1];
      try { s = decodeURIComponent(s); } catch (e) {}
    } else if (s.indexOf("preset=") === 0) {
      s = s.slice(7);
      try { s = decodeURIComponent(s); } catch (e) {}
    }

    if (s.charAt(0) === "{") {
      var vj = validate(s);
      return vj.ok ? vj.preset : null;
    }

    var json = b64urlDecode(s);
    if (!json) return null;
    var obj;
    try { obj = JSON.parse(json); } catch (e) { return null; }
    if (!isPlainObject(obj)) return null;

    var v = validate({ name: obj.n, author: obj.a, blurb: obj.b, fields: obj.f });
    return v.ok ? v.preset : null;
  }

  function shareLinkFor(code) {
    var base = "";
    try {
      if (typeof location !== "undefined") {
        if (location.origin && location.origin !== "null") base = location.origin + location.pathname;
        else base = String(location.href || "").split("#")[0].split("?")[0];
      }
    } catch (e) {}
    if (!base) base = "https://asken-hypnosis-q2vosk.freebuff.site/";
    return base + "?preset=" + code + "#community";
  }

  function getQueryPreset() {
    try {
      if (typeof location === "undefined") return "";
      var q = location.search || "";
      if (q.charAt(0) === "?") q = q.slice(1);
      if (!q) return "";
      var parts = q.split("&");
      for (var i = 0; i < parts.length; i++) {
        var eq = parts[i].indexOf("=");
        var key = eq < 0 ? parts[i] : parts[i].slice(0, eq);
        if (key === "preset") {
          var raw = eq < 0 ? "" : parts[i].slice(eq + 1);
          try { return decodeURIComponent(raw); } catch (e) { return raw; }
        }
      }
    } catch (e) {}
    return "";
  }

  /* ---------- local library ---------- */

  function loadItems() {
    var out = [];
    try {
      var raw = null;
      try { raw = localStorage.getItem(LS_KEY); } catch (e) { raw = null; }
      if (!raw || raw.length > 60000) return out;
      var data = JSON.parse(raw);
      var arr = data && Array.isArray(data.items) ? data.items : (Array.isArray(data) ? data : []);
      for (var i = 0; i < arr.length && out.length < MAX_ITEMS; i++) {
        var o = arr[i];
        if (!isPlainObject(o) || !isPlainObject(o.fields)) continue;
        var v = validate({ name: o.name, author: o.author, blurb: o.blurb, fields: o.fields });
        if (!v.ok) continue;
        out.push({
          id: typeof o.id === "string" && o.id ? o.id.slice(0, 40) : newId(),
          name: v.preset.name,
          author: v.preset.author,
          blurb: v.preset.blurb,
          fields: v.preset.fields,
          savedAt: typeof o.savedAt === "string" ? o.savedAt : ""
        });
      }
    } catch (e) { return out; }
    return out;
  }

  function writeStore(items) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({ v: 1, items: items }));
      return true;
    } catch (e) { return false; }
  }

  function itemSig(item) {
    return encode({ name: item.name, author: item.author, blurb: item.blurb, fields: item.fields });
  }

  function addItem(preset) {
    var sig = encode(preset);
    for (var i = 0; i < state.items.length; i++) {
      if (itemSig(state.items[i]) === sig) return { added: false, item: state.items[i], dropped: 0, saved: state.storageOk };
    }
    var dropped = 0;
    while (state.items.length >= MAX_ITEMS) { state.items.pop(); dropped++; }
    var item = {
      id: newId(),
      name: preset.name,
      author: preset.author || "",
      blurb: preset.blurb || "",
      fields: cloneFields(preset.fields),
      savedAt: new Date().toISOString()
    };
    state.items.unshift(item);
    var saved = writeStore(state.items);
    if (!saved) state.storageOk = false;
    return { added: true, item: item, dropped: dropped, saved: saved };
  }

  function removeItem(id) {
    var next = [];
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].id !== id) next.push(state.items[i]);
    }
    state.items = next;
    var saved = writeStore(state.items);
    if (!saved) state.storageOk = false;
    return saved;
  }

  /* ---------- featured looks ---------- */

  function starterLooks() {
    var out = [];
    try {
      if (typeof window === "undefined" || !window.AskenPresets ||
          typeof window.AskenPresets.list !== "function" ||
          typeof window.AskenPresets.get !== "function") return out;
      var list = window.AskenPresets.list() || [];
      for (var i = 0; i < list.length && out.length < 12; i++) {
        var g = window.AskenPresets.get(list[i].id);
        if (!g || !g.fields) continue;
        var v = validate({ name: g.name, author: "", blurb: g.blurb || "", fields: g.fields });
        if (v.ok) { v.preset.kind = "starter"; out.push(v.preset); }
      }
    } catch (e) {}
    return out;
  }

  function useStarterFallback() {
    state.featured = starterLooks();
    state.featuredSource = "starter";
    renderFeatured();
  }

  function loadFeatured() {
    state.featured = [];
    state.featuredSource = "starter";
    setFeaturedLoading();
    if (typeof fetch !== "function") { useStarterFallback(); return; }
    fetch("./community-presets.json", { cache: "no-store" })
      .then(function (r) { if (!r || !r.ok) throw new Error("bad status"); return r.json(); })
      .then(function (data) {
        var arr = data && Array.isArray(data.presets) ? data.presets : [];
        var out = [];
        for (var i = 0; i < arr.length && out.length < 12; i++) {
          var v = validate(arr[i]);
          if (v.ok) { v.preset.kind = "community"; out.push(v.preset); }
        }
        if (out.length) {
          state.featured = out;
          state.featuredSource = "community";
          renderFeatured();
        } else {
          useStarterFallback();
        }
      })
      .catch(function () { useStarterFallback(); });
  }

  /* ---------- clipboard / export ---------- */

  function legacyCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.setAttribute("aria-hidden", "true");
      ta.style.fontSize = "16px";
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      ta.style.left = "-1000px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  function copyText(text) {
    return new Promise(function (resolve) {
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard &&
            typeof navigator.clipboard.writeText === "function") {
          navigator.clipboard.writeText(text).then(
            function () { resolve(true); },
            function () { resolve(!!legacyCopy(text)); }
          );
          return;
        }
      } catch (e) {}
      resolve(!!legacyCopy(text));
    });
  }

  function flashButton(btn, text) {
    if (!btn) return;
    if (!btn.getAttribute("data-cm-label")) btn.setAttribute("data-cm-label", btn.textContent);
    btn.textContent = text;
    btn.classList.add("cm-done");
    if (btn._cmTimer) clearTimeout(btn._cmTimer);
    btn._cmTimer = setTimeout(function () {
      var orig = btn.getAttribute("data-cm-label") || "Copy";
      btn.textContent = orig;
      btn.classList.remove("cm-done");
    }, 1600);
  }

  function exportPreset(preset) {
    try {
      var data = {
        name: preset.name,
        author: preset.author || "",
        blurb: preset.blurb || "",
        fields: cloneFields(preset.fields)
      };
      var blob = new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "asken-preset-" + slug(preset.name) + ".json";
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 2000);
      setMsg(ui.uMsg, "Download started. If no file appeared, use Copy code instead.", false);
      doNotify("Exported " + preset.name);
    } catch (e) {
      setMsg(ui.uMsg, "This browser could not export the file.", true);
    }
  }

  function doNotify(msg) {
    if (ui.sr) {
      ui.sr.textContent = "";
      ui.sr.textContent = msg || "";
    }
    if (state.opts && typeof state.opts.notify === "function") {
      try { state.opts.notify(msg); } catch (e) {}
    }
  }

  /* ---------- applying ---------- */

  function applyOne(preset) {
    if (!state.opts || typeof state.opts.applyPreset !== "function") return;
    try {
      state.opts.applyPreset(preset.name, cloneFields(preset.fields));
    } catch (e) { return; }
    var sig = encode(preset);
    state.appliedSig = sig;
    refreshAppliedButtons();
    doNotify("Applied " + preset.name + ". Open Hypnosis to use it.");
  }

  function refreshAppliedButtons() {
    if (!state.mount) return;
    var btns = state.mount.querySelectorAll("[data-cm-apply]");
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var on = !!state.appliedSig && b.getAttribute("data-cm-sig") === state.appliedSig;
      b.textContent = on ? "Applied" : "Apply";
      b.classList.toggle("cm-applied", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      var nm = b.getAttribute("data-cm-name");
      if (nm) b.setAttribute("aria-label", on ? "Applied " + nm : "Apply " + nm);
    }
  }

  /* ---------- cards ---------- */

  function makeCard(preset, meta) {
    meta = meta || {};
    var sig = encode(preset);
    var card = h("article", "cm-card");

    var top = h("div", "cm-card-top");
    var sw = h("div", "cm-swatches");
    sw.setAttribute("aria-hidden", "true");
    var s1 = h("span", "cm-swatch"); s1.style.background = preset.fields.c1;
    var s2 = h("span", "cm-swatch"); s2.style.background = preset.fields.c2;
    sw.appendChild(s1); sw.appendChild(s2);
    top.appendChild(sw);

    var metaBox = h("div", "cm-card-meta");
    metaBox.appendChild(h("h3", "cm-card-name", preset.name));
    var by = "";
    if (preset.author) by = "by " + preset.author;
    else if (meta.byDefault) by = meta.byDefault;
    if (by) metaBox.appendChild(h("p", "cm-card-by", by));
    top.appendChild(metaBox);

    if (meta.badge) top.appendChild(h("span", "cm-badge", meta.badge));
    card.appendChild(top);

    if (preset.blurb) card.appendChild(h("p", "cm-card-blurb", preset.blurb));

    var fxNames = { off: "No extra layer", checker: "Checker layer", rings: "Ring layer", stars: "Star layer" };
    var chips = h("div", "cm-chips");
    chips.appendChild(h("span", "cm-chip", preset.fields.swirl === false ? "Rings only" : preset.fields.arms + " arms"));
    chips.appendChild(h("span", "cm-chip", "Brightness " + Math.round(preset.fields.brightness * 100) + "%"));
    chips.appendChild(h("span", "cm-chip", fxNames[preset.fields.fxMode] || "Layer"));
    card.appendChild(chips);

    var actions = h("div", "cm-actions");

    var apply = h("button", "btn primary cm-btn", state.appliedSig && state.appliedSig === sig ? "Applied" : "Apply");
    apply.type = "button";
    if (state.appliedSig && state.appliedSig === sig) apply.classList.add("cm-applied");
    apply.setAttribute("data-cm-apply", "1");
    apply.setAttribute("data-cm-sig", sig);
    apply.setAttribute("data-cm-name", preset.name);
    apply.setAttribute("aria-pressed", state.appliedSig && state.appliedSig === sig ? "true" : "false");
    apply.setAttribute("aria-label", state.appliedSig && state.appliedSig === sig ? "Applied " + preset.name : "Apply " + preset.name);
    apply.addEventListener("click", function () { applyOne(preset); });
    actions.appendChild(apply);

    actions.appendChild(makeCopyButton(preset, "link", meta.msgEl));
    actions.appendChild(makeCopyButton(preset, "code", meta.msgEl));
    if (meta.kind === "upload" && meta.item) {
      var exp = h("button", "btn cm-btn", "Export");
      exp.type = "button";
      exp.setAttribute("aria-label", "Export " + preset.name + " as a JSON file");
      exp.addEventListener("click", function () { exportPreset(preset); });
      actions.appendChild(exp);
      actions.appendChild(makeDeleteButton(preset, meta.item, meta.msgEl));
    }

    card.appendChild(actions);
    return card;
  }

  function makeCopyButton(preset, kind, msgEl) {
    var b = h("button", "btn cm-btn", kind === "link" ? "Copy link" : "Copy code");
    b.type = "button";
    b.setAttribute("aria-label", (kind === "link" ? "Copy share link for " : "Copy share code for ") + preset.name);
    b.addEventListener("click", function () {
      var code = encode(preset);
      if (!code) {
        setMsg(msgEl || ui.uMsg, "Could not create a share code for this preset.", true);
        return;
      }
      var text = kind === "link" ? shareLinkFor(code) : code;
      copyText(text).then(function (ok) {
        if (ok) {
          flashButton(b, kind === "link" ? "Link copied" : "Code copied");
          setMsg(msgEl || ui.uMsg, kind === "link" ? "Share link copied." : "Share code copied.", false);
          doNotify(kind === "link" ? "Share link copied" : "Share code copied");
        } else {
          setMsg(msgEl || ui.uMsg, "Copy failed in this browser. Here is the " + kind + ": " + text, true);
        }
      });
    });
    return b;
  }

  function makeDeleteButton(preset, item, msgEl) {
    var b = h("button", "btn cm-btn cm-danger", "Delete");
    b.type = "button";
    b.setAttribute("aria-label", "Delete " + preset.name);
    var armed = false, timer = null;
    b.addEventListener("click", function () {
      if (!armed) {
        armed = true;
        b.textContent = "Confirm delete";
        b.classList.add("cm-armed");
        b.setAttribute("aria-label", "Confirm delete " + preset.name);
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () {
          armed = false;
          b.textContent = "Delete";
          b.classList.remove("cm-armed");
          b.setAttribute("aria-label", "Delete " + preset.name);
        }, 3200);
        return;
      }
      if (timer) clearTimeout(timer);
      var saved = removeItem(item.id);
      renderItems();
      var msg = "Deleted \u201c" + preset.name + "\u201d from your uploads.";
      if (!saved) msg += " This browser could not save the change.";
      setMsg(msgEl || ui.uMsg, msg, false);
      doNotify("Deleted " + preset.name);
      try { var head = document.getElementById("cmUploadsTitle"); if (head) head.focus(); } catch (e) {}
    });
    return b;
  }

  /* ---------- rendering ---------- */

  function renderItems() {
    if (!ui.upList) return;
    clearChildren(ui.upList);
    if (!state.items.length) {
      ui.upList.appendChild(h("p", "cm-empty", "No uploads yet. Apply a featured look above, or save your current look or choose a preset file."));
      return;
    }
    for (var i = 0; i < state.items.length; i++) {
      var it = state.items[i];
      var preset = { name: it.name, author: it.author || "", blurb: it.blurb || "", fields: cloneFields(it.fields) };
      ui.upList.appendChild(makeCard(preset, { kind: "upload", badge: "Your upload", item: it, msgEl: ui.uMsg }));
    }
  }

  function setFeaturedLoading() {
    if (!ui.featList) return;
    clearChildren(ui.featList);
    ui.featList.appendChild(h("p", "cm-empty", "Loading looks\u2026"));
  }

  function renderFeatured() {
    if (!ui.featList) return;
    clearChildren(ui.featList);
    if (ui.featSub) {
      ui.featSub.textContent = state.featuredSource === "community"
        ? "Looks shared in the community file. Each one was checked for safe brightness and slow motion."
        : "Safe starter looks built into the site. Apply one, then fine-tune it in Customize.";
    }
    if (!state.featured.length) {
      ui.featList.appendChild(h("p", "cm-empty", "No featured looks yet."));
      return;
    }
    for (var i = 0; i < state.featured.length; i++) {
      var p = state.featured[i];
      ui.featList.appendChild(makeCard(p, {
        kind: "featured",
        badge: p.kind === "community" ? "Community" : "Starter",
        msgEl: ui.featMsg
      }));
    }
  }

  /* ---------- banner (imported share link) ---------- */

  function hideBanner() {
    if (!ui.banner) return;
    ui.banner.className = "cm-banner hidden";
    clearChildren(ui.banner);
  }

  function showBanner(title, preset, note, isError) {
    if (!ui.banner) return;
    clearChildren(ui.banner);
    ui.banner.className = "cm-banner" + (isError ? " cm-banner-err" : "");
    var txt = h("div", "cm-banner-text");
    txt.appendChild(h("b", "", title));
    if (note) txt.appendChild(h("span", "cm-banner-note", " " + note));
    ui.banner.appendChild(txt);
    if (preset) {
      var apply = h("button", "btn primary cm-btn", "Apply");
      apply.type = "button";
      apply.setAttribute("aria-label", "Apply shared preset " + preset.name);
      apply.addEventListener("click", function () { applyOne(preset); hideBanner(); });
      ui.banner.appendChild(apply);
    }
    var dismiss = h("button", "btn cm-btn", "Dismiss");
    dismiss.type = "button";
    dismiss.addEventListener("click", hideBanner);
    ui.banner.appendChild(dismiss);
  }

  /* ---------- current look -> preset ---------- */

  function safeFields(raw) {
    var base = getCalm();
    var out = {};
    var adjusted = false;
    for (var i = 0; i < SPEC.length; i++) {
      var spec = SPEC[i], k = spec.k, v = raw[k];
      if (spec.t === "bool") {
        if (typeof v === "boolean") out[k] = v;
        else { out[k] = base[k]; adjusted = true; }
      } else if (spec.t === "color") {
        if (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)) out[k] = v.toLowerCase();
        else { out[k] = base[k]; adjusted = true; }
      } else if (spec.t === "enum") {
        if (typeof v === "string" && spec.values.indexOf(v) >= 0) out[k] = v;
        else { out[k] = base[k]; adjusted = true; }
      } else {
        if (typeof v !== "number" || !isFinite(v)) { out[k] = base[k]; adjusted = true; continue; }
        var x = v;
        if (spec.t === "int") x = Math.round(x);
        else x = Math.round(x * 1000) / 1000;
        if (x < spec.min) { x = spec.min; adjusted = true; }
        if (x > spec.max) { x = spec.max; adjusted = true; }
        if (x !== v) adjusted = true;
        out[k] = x;
      }
    }
    if (out.arms * out.swirlSpeed > 2.6) {
      out.swirlSpeed = Math.max(0, Math.floor((2.6 / out.arms) * 100) / 100);
      adjusted = true;
    }
    return { fields: out, adjusted: adjusted };
  }

  function onUseCurrent() {
    var getter = state.opts && state.opts.getCurrentFields;
    if (typeof getter !== "function") {
      setMsg(ui.uMsg, "Your current look is not available here.", true);
      return;
    }
    var raw = null;
    try { raw = getter(); } catch (e) { raw = null; }
    if (!raw || typeof raw !== "object") {
      setMsg(ui.uMsg, "Could not read your current look. Open Customize once, then try again.", true);
      return;
    }
    var nameRaw = ui.lookName ? String(ui.lookName.value || "").trim() : "";
    var nm = cleanText(nameRaw || "My custom look", "Name", 28, true);
    if (!nm.ok) {
      setMsg(ui.uMsg, nm.error, true);
      if (ui.lookName) ui.lookName.focus();
      return;
    }
    var conv = safeFields(raw);
    var v = validate({ name: nm.value, author: "You", blurb: "", fields: conv.fields });
    if (!v.ok) {
      setMsg(ui.uMsg, "Could not save your look: " + v.errors[0], true);
      return;
    }
    var extra = conv.adjusted ? "Brightness or speed was changed to stay in the safe range." : "";
    addFromPreset(v.preset, ui.uMsg, extra);
    if (ui.lookName) ui.lookName.value = "";
  }

  /* ---------- upload / import ---------- */

  function addFromPreset(preset, msgEl, extra) {
    var res = addItem(preset);
    renderItems();
    var msg;
    if (res.added) {
      msg = "Added \u201c" + preset.name + "\u201d to your uploads. Press Apply to use it.";
      if (res.dropped) msg += " Your uploads were full (40), so the oldest look was removed.";
      if (!res.saved) msg += " This browser could not save it for later.";
    } else {
      msg = "\u201c" + preset.name + "\u201d is already in your uploads.";
    }
    if (extra) msg += " " + extra;
    setMsg(msgEl || ui.uMsg, msg, false);
    doNotify(res.added ? "Added " + preset.name : "Preset already saved");
    refreshAppliedButtons();
    return res;
  }

  function handleFiles(files) {
    if (!files || !files.length) return;
    var f = files[0];
    if (!f) return;
    if (typeof f.size === "number" && f.size > MAX_FILE) {
      setMsg(ui.uMsg, "That file is too large. Preset files must be 8 KB or smaller.", true);
      return;
    }
    if (typeof FileReader === "undefined") {
      setMsg(ui.uMsg, "This browser cannot read files. Paste a share code instead.", true);
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || "");
      if (text.length > MAX_FILE) {
        setMsg(ui.uMsg, "That file is too large. Preset files must be 8 KB or smaller.", true);
        return;
      }
      var data;
      try { data = JSON.parse(text); }
      catch (e) { setMsg(ui.uMsg, "That file is not valid JSON.", true); return; }
      var v = validate(data);
      if (!v.ok) {
        setMsg(ui.uMsg, "Could not add preset: " + v.errors.slice(0, 2).join(" "), true);
        return;
      }
      addFromPreset(v.preset, ui.uMsg, "");
    };
    reader.onerror = function () {
      setMsg(ui.uMsg, "Could not read that file.", true);
    };
    try {
      reader.readAsText(f);
      if (ui.file) ui.file.value = "";
    } catch (e) {
      setMsg(ui.uMsg, "Could not read that file.", true);
    }
  }

  function importText(text, msgEl, clearInput) {
    var s = String(text || "").trim();
    if (!s) {
      setMsg(msgEl, "Paste a share link or code first.", true);
      return;
    }
    var p = decode(s);
    if (!p) {
      setMsg(msgEl, "That code or link is not a valid preset. Check that you copied all of it.", true);
      return;
    }
    var res = addItem(p);
    renderItems();
    if (clearInput && ui.importInput) ui.importInput.value = "";
    showBanner("Imported preset: " + p.name, p, res.added ? "Added to your uploads." : "Already in your uploads.", false);
    setMsg(msgEl, res.added ? "Imported \u201c" + p.name + "\u201d." : "\u201c" + p.name + "\u201d is already in your uploads.", false);
    doNotify(res.added ? "Imported " + p.name : "Preset already in your uploads");
  }

  function handleIncoming() {
    var raw = getQueryPreset();
    if (!raw) return;
    var p = decode(raw);
    if (!p) {
      showBanner("That share link is not a valid preset.", null, "Ask for a new link.", true);
      return;
    }
    var res = addItem(p);
    renderItems();
    showBanner("Imported preset: " + p.name, p, res.added ? "Added to your uploads." : "Already in your uploads.", false);
    doNotify(res.added ? "Imported " + p.name : "Preset already in your uploads");
    // Drop the one-time ?preset= value so a reload does not re-import it.
    try {
      if (history && history.replaceState) {
        history.replaceState(history.state || null, "", location.pathname + location.hash);
      }
    } catch (e) {}
  }

  /* ---------- DOM build ---------- */

  function buildUi(mount) {
    ui = {};
    var wrap = h("div", "cm-wrap");

    var banner = h("div", "cm-banner hidden");
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    wrap.appendChild(banner);
    ui.banner = banner;

    // Your uploads
    var secU = h("section", "cm-section");
    secU.setAttribute("aria-labelledby", "cmUploadsTitle");
    var tU = h("h2", "cm-title", "Your uploads");
    tU.id = "cmUploadsTitle";
    tU.setAttribute("tabindex", "-1");
    secU.appendChild(tU);
    secU.appendChild(h("p", "cm-sub", "Save the look you built in Customize, or load a preset file. Every preset is checked for safe brightness and slow motion before it is added."));

    var lookRow = h("div", "cm-form-row cm-look-row");
    var lookLabel = h("label", "cm-label", "Name your look");
    lookLabel.setAttribute("for", "cmLookName");
    var lookName = h("input", "cm-input");
    lookName.type = "text";
    lookName.id = "cmLookName";
    lookName.maxLength = 28;
    lookName.placeholder = "My custom look";
    lookName.setAttribute("autocomplete", "off");
    var lookBtn = h("button", "btn cm-btn", "Use my current look");
    lookBtn.type = "button";
    lookRow.appendChild(lookLabel);
    lookRow.appendChild(lookName);
    lookRow.appendChild(lookBtn);
    secU.appendChild(lookRow);

    var drop = h("div", "cm-drop");
    drop.id = "cmDrop";
    var dropIcon = h("span", "cm-drop-icon", "\u2191");
    dropIcon.setAttribute("aria-hidden", "true");
    var dropText = h("div", "cm-drop-text");
    dropText.appendChild(h("b", "", "Drop a preset file here"));
    dropText.appendChild(h("span", "", "JSON file, up to 8 KB"));
    var pick = h("button", "btn cm-btn", "Choose preset file");
    pick.type = "button";
    pick.id = "cmPick";
    var file = h("input", "cm-file");
    file.type = "file";
    file.id = "cmFile";
    file.accept = ".json,application/json";
    file.setAttribute("tabindex", "-1");
    file.setAttribute("aria-label", "Choose a preset JSON file");
    drop.appendChild(dropIcon);
    drop.appendChild(dropText);
    drop.appendChild(pick);
    drop.appendChild(file);
    secU.appendChild(drop);

    var uMsg = h("p", "cm-msg");
    uMsg.id = "cmUploadsMsg";
    uMsg.setAttribute("role", "status");
    uMsg.setAttribute("aria-live", "polite");
    secU.appendChild(uMsg);

    var upList = h("div", "cm-grid");
    upList.id = "cmUploadList";
    secU.appendChild(upList);
    wrap.appendChild(secU);

    // Featured looks
    var secF = h("section", "cm-section");
    secF.setAttribute("aria-labelledby", "cmFeaturedTitle");
    var tF = h("h2", "cm-title", "Featured looks");
    tF.id = "cmFeaturedTitle";
    secF.appendChild(tF);
    var featSub = h("p", "cm-sub", "Safe looks from the site and the community. Apply one, then fine-tune it in Customize.");
    secF.appendChild(featSub);
    var featMsg = h("p", "cm-msg");
    featMsg.id = "cmFeaturedMsg";
    featMsg.setAttribute("role", "status");
    featMsg.setAttribute("aria-live", "polite");
    secF.appendChild(featMsg);
    var featList = h("div", "cm-grid");
    featList.id = "cmFeaturedList";
    secF.appendChild(featList);
    wrap.appendChild(secF);

    // Share and import
    var secI = h("section", "cm-section");
    secI.setAttribute("aria-labelledby", "cmImportTitle");
    var tI = h("h2", "cm-title", "Share & import");
    tI.id = "cmImportTitle";
    secI.appendChild(tI);
    secI.appendChild(h("p", "cm-sub", "Paste a share link or code from a friend. Every preset card has buttons to copy a link or a code."));

    var impRow = h("div", "cm-form-row cm-import-row");
    var impLabel = h("label", "cm-label", "Share link or code");
    impLabel.setAttribute("for", "cmImportInput");
    var impInput = h("input", "cm-input");
    impInput.type = "text";
    impInput.id = "cmImportInput";
    impInput.placeholder = "Paste link or code";
    impInput.setAttribute("autocomplete", "off");
    impInput.setAttribute("autocapitalize", "off");
    impInput.setAttribute("spellcheck", "false");
    var impBtn = h("button", "btn primary cm-btn", "Import");
    impBtn.type = "button";
    impRow.appendChild(impLabel);
    impRow.appendChild(impInput);
    impRow.appendChild(impBtn);
    secI.appendChild(impRow);

    var impMsg = h("p", "cm-msg");
    impMsg.id = "cmImportMsg";
    impMsg.setAttribute("role", "status");
    impMsg.setAttribute("aria-live", "polite");
    secI.appendChild(impMsg);

    secI.appendChild(h("p", "cm-note", "Presets stay in this browser. Sharing works by code or link. There is no public server gallery, and nothing is uploaded to a server."));
    // Order: Featured first, then your uploads, then share/import.
    wrap.appendChild(secF);
    wrap.appendChild(secU);
    wrap.appendChild(secI);

    var sr = h("p", "cm-sr");
    sr.setAttribute("aria-live", "polite");
    wrap.appendChild(sr);

    mount.appendChild(wrap);

    ui.upList = upList;
    ui.uMsg = uMsg;
    ui.featList = featList;
    ui.featSub = featSub;
    ui.featMsg = featMsg;
    ui.importInput = impInput;
    ui.importMsg = impMsg;
    ui.lookName = lookName;
    ui.file = file;
    ui.sr = sr;

    // Events
    lookBtn.addEventListener("click", onUseCurrent);
    lookName.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); onUseCurrent(); }
    });
    pick.addEventListener("click", function () { try { file.click(); } catch (e) {} });
    file.addEventListener("change", function () { handleFiles(file.files); });

    drop.addEventListener("dragenter", function (e) { e.preventDefault(); drop.classList.add("cm-over"); });
    drop.addEventListener("dragover", function (e) { e.preventDefault(); drop.classList.add("cm-over"); });
    drop.addEventListener("dragleave", function (e) {
      if (e.target === drop || !drop.contains(e.relatedTarget)) drop.classList.remove("cm-over");
    });
    drop.addEventListener("drop", function (e) {
      e.preventDefault();
      drop.classList.remove("cm-over");
      try { handleFiles(e.dataTransfer && e.dataTransfer.files); } catch (err) {}
    });

    impBtn.addEventListener("click", function () { importText(impInput.value, impMsg, true); });
    impInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); importText(impInput.value, impMsg, true); }
    });
  }

  /* ---------- init ---------- */

  function init(opts) {
    opts = opts || {};
    if (typeof document === "undefined") return { ok: false };
    var mount = opts.mount || document.getElementById("communityApp");
    if (!mount) return { ok: false };
    if (state.inited && state.mount === mount) return { ok: true };

    state.opts = {
      getCurrentFields: typeof opts.getCurrentFields === "function" ? opts.getCurrentFields : null,
      applyPreset: typeof opts.applyPreset === "function" ? opts.applyPreset : null,
      notify: typeof opts.notify === "function" ? opts.notify : null
    };
    state.mount = mount;
    state.appliedSig = "";
    try { state.items = loadItems(); } catch (e) { state.items = []; }
    clearChildren(mount);
    try { buildUi(mount); } catch (e) { return { ok: false }; }
    state.inited = true;

    renderItems();
    loadFeatured();
    handleIncoming();
    return { ok: true };
  }

  /* ---------- exports ---------- */

  if (typeof window !== "undefined") {
    window.AskenCommunity = {
      init: init,
      validate: validate,
      encode: encode,
      decode: decode
    };
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init: init, validate: validate, encode: encode, decode: decode, shareLinkFor: shareLinkFor };
  }
})();
