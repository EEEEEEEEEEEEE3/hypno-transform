/* fx.js — optional extra full-screen visual modes for the As'ken hypnosis stage.
 * Own overlay canvas. Dependency-free. Photosensitivity-safe defaults:
 *   - alpha cap 0.28, slow motion, no full-screen flashes, no fast strobes.
 * API: window.AskenFx = { attach, resize, setMode, getMode, draw }
 * Modes: 'off' (default) | 'checker' | 'rings' | 'stars'
 */
(function () {
  "use strict";

  var MODES = ["off", "checker", "rings", "stars"];
  var MAX_ALPHA = 0.28;          // hard cap on any single fill/stroke alpha
  var ctx = null;
  var W = 0, H = 0, DPR = 1;
  var mode = "off";
  var t = 0;                     // accumulated animation time (seconds)
  var lastNow = null;
  var pausedDrawn = false;       // true after the one still frame drawn while paused
  var reduced = false;

  function checkReduced() {
    try {
      reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (e) { reduced = false; }
    return reduced;
  }

  function hexToRgb(h) {
    if (typeof h !== "string") return [155, 123, 255];
    var s = h.replace("#", "");
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    var n = parseInt(s, 16);
    if (isNaN(n)) return [155, 123, 255];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgba(rgb, a) {
    return "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + a.toFixed(3) + ")";
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function clear() {
    if (!ctx || !W || !H) return;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
  }

  function attach(canvas) {
    ctx = canvas && canvas.getContext ? canvas.getContext("2d") : null;
    if (ctx) { ctx.setTransform(DPR, 0, 0, DPR, 0, 0); clear(); }
  }

  function resize(w, h, dpr) {
    if (!ctx || !ctx.canvas) return;
    W = Math.max(0, Number(w) || 0);
    H = Math.max(0, Number(h) || 0);
    DPR = clamp(Number(dpr) || 1, 1, 1.5);
    ctx.canvas.width = Math.max(1, Math.round(W * DPR));
    ctx.canvas.height = Math.max(1, Math.round(H * DPR));
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    pausedDrawn = false; // redraw a still frame at the new size if paused
  }

  function setMode(name) {
    var next = MODES.indexOf(name) >= 0 ? name : "off";
    if (next !== "off" && checkReduced()) next = "off"; // gentle fallback
    if (next === mode) return mode;
    mode = next;
    t = 0; lastNow = null; pausedDrawn = false;
    clear();
    return mode;
  }

  function getMode() { return mode; }

  // ---- mode drawing helpers (all keep alpha <= cap) ----

  // Slow rotating perspective checkerboard tunnel (polar wedges + log rings).
  function drawChecker(pal, cap, speed, dt) {
    var cx = W / 2, cy = H / 2;
    var R = Math.hypot(W, H) * 0.56;
    var r0 = Math.min(W, H) * 0.065;
    var sectors = 12, rings = 7;
    var A = hexToRgb(pal.c1), B = hexToRgb(pal.c2);
    // slow rotation (~0.10 rad/s at speed 1) and slow inward ring scroll
    var rot = t * 0.10 * speed;
    var scroll = (t * 0.22 * speed) % 1;
    var ratio = Math.pow(R / r0, 1 / rings);

    for (var j = -1; j < rings; j++) {
      var f0 = (j + scroll) / rings, f1 = (j + 1 + scroll) / rings;
      var ra = r0 * Math.pow(ratio, j + scroll);
      var rb = r0 * Math.pow(ratio, j + 1 + scroll);
      if (rb > R * 1.15 || ra > R) continue;
      for (var i = 0; i < sectors; i++) {
        var a0 = rot + (Math.PI * 2 * i) / sectors;
        var a1 = rot + (Math.PI * 2 * (i + 1)) / sectors;
        var light = (i + j) % 2 === 0;
        ctx.globalAlpha = light ? cap : cap * 0.45;
        ctx.fillStyle = rgba(light ? mix(A, B, (f0 + 1) / 2) : mix(B, A, 0.35), 1);
        ctx.beginPath();
        ctx.arc(cx, cy, rb, a0, a1);
        ctx.arc(cx, cy, ra, a1, a0, true);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Soft expanding pulse rings, slower than 1 pulse per second even at max speed.
  function drawRings(pal, cap, speed) {
    var cx = W / 2, cy = H / 2;
    var maxR = Math.hypot(W, H) * 0.55;
    var A = hexToRgb(pal.c1), B = hexToRgb(pal.c2);
    var count = 4;
    var rate = 0.62 * speed; // 0.93 pulses/s at speed 1.5 -> under 1/s
    var base = (t * rate) % 1;
    ctx.lineCap = "round";
    for (var k = 0; k < count; k++) {
      var f = (base + k / count) % 1;
      var r = maxR * (0.08 + 0.92 * f);
      ctx.globalAlpha = clamp(cap * (1 - f) * 0.95, 0, MAX_ALPHA);
      ctx.strokeStyle = rgba(k % 2 ? B : A, 1);
      ctx.lineWidth = Math.max(2, (1 - f) * Math.min(W, H) * 0.035);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Gentle radial star zoom: small crosses drifting outward, very slow.
  var STARS = (function () {
    var arr = [], seed = 1337;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    for (var i = 0; i < 64; i++) arr.push({ ang: rnd() * Math.PI * 2, off: rnd(), len: 0.5 + rnd() * 0.9 });
    return arr;
  })();

  function drawStars(pal, cap, speed) {
    var cx = W / 2, cy = H / 2;
    var maxR = Math.hypot(W, H) * 0.56;
    var A = hexToRgb(pal.c1), B = hexToRgb(pal.c2);
    var rate = 0.055 * (0.35 + speed); // slow drift
    ctx.lineCap = "round";
    for (var c = 0; c < 2; c++) {
      ctx.strokeStyle = rgba(c ? B : A, 1);
      ctx.lineWidth = c ? 1.4 : 2;
      for (var i = c; i < STARS.length; i += 2) {
        var s = STARS[i];
        var f = (s.off + t * rate) % 1;
        var r = maxR * (0.06 + 0.94 * f);
        var x = cx + Math.cos(s.ang) * r, y = cy + Math.sin(s.ang) * r;
        var size = (2 + 10 * f) * s.len;
        ctx.globalAlpha = clamp(cap * 0.85 * Math.sin(Math.PI * f), 0, MAX_ALPHA);
        ctx.beginPath();
        ctx.moveTo(x - size, y); ctx.lineTo(x + size, y);
        ctx.moveTo(x, y - size); ctx.lineTo(x, y + size);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  function mix(a, b, f) {
    f = clamp(f, 0, 1);
    return [Math.round(a[0] + (b[0] - a[0]) * f),
            Math.round(a[1] + (b[1] - a[1]) * f),
            Math.round(a[2] + (b[2] - a[2]) * f)];
  }

  // Called by the main loop every animation frame.
  // palette: { c1, c2, brightness (0.3..1.4), speed (0..1.5), paused }
  function draw(nowMs, palette) {
    if (!ctx || !W || !H) return;
    var pal = palette || {};
    if (mode === "off" || !ctx) { if (pausedDrawn) clear(); pausedDrawn = false; lastNow = null; return; }

    var now = Number(nowMs) || 0;
    var paused = !!pal.paused;
    if (paused) {
      // leave one crisp still frame, then stop redrawing until resumed
      if (pausedDrawn) return;
      pausedDrawn = true;
      lastNow = null;
      clear();
    } else {
      if (lastNow === null) lastNow = now;
      var dt = clamp((now - lastNow) / 1000, 0, 0.05);
      lastNow = now;
      t += dt;
      pausedDrawn = false;
      clear();
    }

    var bright = clamp(Number(pal.brightness) || 1, 0.3, 1.4);
    var speed = clamp(Number(pal.speed) || 1, 0, 1.5);
    var cap = Math.min(MAX_ALPHA, 0.26 * bright);

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.shadowBlur = 0;
    ctx.lineJoin = "round";

    if (mode === "checker") drawChecker({ c1: pal.c1, c2: pal.c2 }, cap, speed);
    else if (mode === "rings") drawRings({ c1: pal.c1, c2: pal.c2 }, cap, speed);
    else if (mode === "stars") drawStars({ c1: pal.c1, c2: pal.c2 }, cap, speed);

    ctx.globalAlpha = 1;
  }

  window.AskenFx = {
    attach: attach,
    resize: resize,
    setMode: setMode,
    getMode: getMode,
    draw: draw
  };
})();
