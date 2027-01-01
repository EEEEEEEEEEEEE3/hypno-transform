/* As'ken Hypnosis — VR mode for slide-in phone headsets (Cardboard style).
 * Shows two matching eye views side by side. It reuses the live player stage
 * (background picture + fx layer + spiral stage + word) so the look matches
 * what you picked in Customize. Small head movement adds gentle parallax.
 * Not a standalone VR app and no WebXR: it runs in the phone browser.
 *
 * Controls: tap = pause/resume · press and hold = STOP · Back/Esc = STOP.
 * API: window.AskenVr.init(opts), open(), close(), enter(), exit(stopSession),
 *      isOpen(), isActive()
 * opts: getSettings(), getStage(), getFx(), getBg(), getWord(), isPaused(),
 *       resumeForVr(), stop()
 * Every DOM/canvas call is wrapped; failures stay silent and never stop the player.
 */
(function () {
  "use strict";

  var FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
  var HOLD_MS = 900;
  var TAP_MS = 650;

  var state = {
    inited: false,
    overlay: null,
    setup: null,
    stereo: null,
    left: null,
    right: null,
    ctxL: null,
    ctxR: null,
    opts: {},
    active: false,
    raf: 0,
    startedAt: 0,
    lastFocus: null,
    zero: null,
    headX: 0,
    headY: 0,
    orientBound: false,
    inputBound: false,
    ptr: null,
    holdTimer: null,
    holdFired: false,
    fsWanted: false,
    dpr: 1,
    eyeCssH: 600
  };

  function nowMs() {
    try {
      if (window.performance && typeof performance.now === "function") return performance.now();
    } catch (e) {}
    return Date.now();
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function el(id) { return document.getElementById(id); }

  /* ---------- DOM ---------- */

  function build() {
    if (state.overlay) return true;
    if (!document.body) return false;
    try {
      var ov = document.createElement("div");
      ov.id = "vrOverlay";
      ov.className = "vr-overlay hidden";
      ov.setAttribute("role", "dialog");
      ov.setAttribute("aria-modal", "true");
      ov.setAttribute("aria-labelledby", "vrTitle");
      ov.innerHTML =
        '<div class="vr-setup" id="vrSetup">' +
          '<div class="vr-card">' +
            '<span class="badge">Phone-in-headset VR</span>' +
            '<h2 id="vrTitle">Slide your phone into a VR headset</h2>' +
            '<p>This shows two matching pictures side by side. It is made for headsets where your phone slides in, like Google Cardboard and similar viewers.</p>' +
            '<ul class="vr-list">' +
              '<li>Turn the phone sideways (landscape). Slide it into the headset.</li>' +
              '<li>Tap the screen once to pause or resume.</li>' +
              '<li>Press and hold the screen to STOP. Back or Esc also stops.</li>' +
            '</ul>' +
            '<p class="vr-warn"><b>Go slow.</b> Stop if you feel dizzy, sick or unwell. Take the headset off if you need a break. Do not stand or walk while you use it. Brightness stays moderate.</p>' +
            '<p class="vr-note">This does not work with standalone VR headsets that only run apps. It is a phone-in-headset view inside your browser, not a VR app.</p>' +
            '<div class="rowbtns">' +
              '<button type="button" class="btn primary big" id="vrEnter">Enter VR</button>' +
              '<button type="button" class="btn big" id="vrCancel">Cancel</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="vr-stereo hidden" id="vrStereo" aria-hidden="true">' +
          '<canvas id="vrLeft"></canvas>' +
          '<span class="vr-divider"></span>' +
          '<canvas id="vrRight"></canvas>' +
        '</div>';
      document.body.appendChild(ov);

      state.overlay = ov;
      state.setup = el("vrSetup");
      state.stereo = el("vrStereo");
      state.left = el("vrLeft");
      state.right = el("vrRight");
      if (state.left && state.left.getContext) state.ctxL = state.left.getContext("2d");
      if (state.right && state.right.getContext) state.ctxR = state.right.getContext("2d");

      var enterBtn = el("vrEnter"), cancelBtn = el("vrCancel");
      if (enterBtn) enterBtn.addEventListener("click", function () { enter(); });
      if (cancelBtn) cancelBtn.addEventListener("click", function () { close(); });
      ov.addEventListener("contextmenu", function (e) { try { e.preventDefault(); } catch (err) {} });
      ov.addEventListener("keydown", function (e) {
        if (e && e.key === "Escape" && !state.active) {
          try { e.preventDefault(); e.stopPropagation(); } catch (err) {}
          close();
        }
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ---------- open / close setup ---------- */

  function restoreFocus() {
    var target = state.lastFocus;
    state.lastFocus = null;
    if (!target || !target.focus || target === document.body || target === document.documentElement) {
      target = el("vrStart") || el("vrBtn");
    }
    try { if (target && target.focus) target.focus({ preventScroll: true }); } catch (e) {
      try { if (target && target.focus) target.focus(); } catch (e2) {}
    }
  }

  function open() {
    if (!state.inited) init({});
    if (!state.overlay && !build()) return;
    if (state.active) return;
    try {
      state.lastFocus = document.activeElement;
      if (state.setup) state.setup.classList.remove("hidden");
      if (state.stereo) state.stereo.classList.add("hidden");
      state.overlay.classList.remove("hidden");
      var b = el("vrEnter");
      if (b) b.focus({ preventScroll: true });
    } catch (e) {}
  }

  function close() {
    if (state.active) return;
    try {
      if (state.overlay) state.overlay.classList.add("hidden");
      if (state.setup) state.setup.classList.remove("hidden");
      if (state.stereo) state.stereo.classList.add("hidden");
    } catch (e) {}
    restoreFocus();
  }

  function isOpen() {
    try { return !!(state.overlay && !state.overlay.classList.contains("hidden")); } catch (e) { return false; }
  }

  function isActive() { return !!state.active; }

  /* ---------- input inside the stereo view ---------- */

  function clearHold() {
    if (state.holdTimer) { clearTimeout(state.holdTimer); state.holdTimer = null; }
  }

  function onPointerDown(e) {
    if (!state.active) return;
    try { e.preventDefault(); } catch (err) {}
    if (e.button && e.button !== 0 && e.pointerType === "mouse") return;
    clearHold();
    state.holdFired = false;
    state.ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, t: nowMs() };
    state.holdTimer = setTimeout(function () {
      state.holdTimer = null;
      if (!state.ptr || !state.active) return;
      state.holdFired = true;
      exit(true);
    }, HOLD_MS);
  }

  function onPointerUp(e) {
    if (!state.active) return;
    clearHold();
    var p = state.ptr;
    state.ptr = null;
    if (state.holdFired || !p) return;
    var dt = nowMs() - p.t;
    var dx = (e.clientX || 0) - p.x, dy = (e.clientY || 0) - p.y;
    if (dt < TAP_MS && Math.sqrt(dx * dx + dy * dy) < 18) {
      if (state.opts.togglePause) { try { state.opts.togglePause(); } catch (err) {} }
    }
  }

  function onPointerCancel() {
    clearHold();
    state.ptr = null;
  }

  function bindInput() {
    if (state.inputBound || !state.stereo) return;
    state.inputBound = true;
    state.stereo.addEventListener("pointerdown", onPointerDown);
    state.stereo.addEventListener("pointerup", onPointerUp);
    state.stereo.addEventListener("pointercancel", onPointerCancel);
    state.stereo.addEventListener("pointerleave", onPointerCancel);
  }

  function unbindInput() {
    if (!state.inputBound || !state.stereo) return;
    state.inputBound = false;
    state.stereo.removeEventListener("pointerdown", onPointerDown);
    state.stereo.removeEventListener("pointerup", onPointerUp);
    state.stereo.removeEventListener("pointercancel", onPointerCancel);
    state.stereo.removeEventListener("pointerleave", onPointerCancel);
  }

  /* ---------- optional head movement (gentle parallax only) ---------- */

  function onOrientation(e) {
    try {
      if (!state.active || !e) return;
      if (typeof e.beta !== "number" || typeof e.gamma !== "number") return;
      if (state.zero === null) { state.zero = { b: e.beta, g: e.gamma }; return; }
      var dg = e.gamma - state.zero.g;
      if (dg > 180) dg -= 360;
      if (dg < -180) dg += 360;
      state.headX = clamp(dg / 22, -1, 1);
      state.headY = clamp((e.beta - state.zero.b) / 22, -1, 1);
    } catch (err) {}
  }

  function bindOrientation() {
    if (state.orientBound) return;
    state.orientBound = true;
    try { window.addEventListener("deviceorientation", onOrientation, false); } catch (e) {}
  }

  function askOrientation() {
    try {
      if (typeof DeviceOrientationEvent !== "undefined" &&
          typeof DeviceOrientationEvent.requestPermission === "function") {
        DeviceOrientationEvent.requestPermission().then(function (res) {
          if (res === "granted") bindOrientation();
      }).catch(function () {});
      } else {
        bindOrientation();
      }
    } catch (e) { bindOrientation(); }
  }

  /* ---------- rendering ---------- */

  function roundRectPath(ctx, x, y, w, h, r) {
    var rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawWord(ctx, W, H, text, alpha, S, dpr) {
    try {
      var baseSize = (typeof S.textSize === "number" ? S.textSize : 48) * dpr * 1.05;
      var size = Math.max(24 * dpr, Math.min(W * 0.17, H * 0.15, baseSize));
      ctx.save();
      ctx.font = "800 " + size + "px " + FONT;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      var words = String(text).split(/\s+/).filter(Boolean);
      var lines = [String(text).trim()];
      if (words.length > 1 && ctx.measureText(String(text)).width > W * 0.76) lines = words.slice(0, 3);
      var maxW = 0;
      for (var i = 0; i < lines.length; i++) maxW = Math.max(maxW, ctx.measureText(lines[i]).width);
      if (maxW > W * 0.84) {
        var k = (W * 0.84) / maxW;
        size = Math.max(18 * dpr, Math.floor(size * k));
        ctx.font = "800 " + size + "px " + FONT;
        maxW = 0;
        for (var j = 0; j < lines.length; j++) maxW = Math.max(maxW, ctx.measureText(lines[j]).width);
      }
      var lineH = size * 1.12;
      var boxW = maxW + size * 0.9;
      var boxH = lineH * lines.length + size * 0.5;
      if (S.textPlate !== false) {
        ctx.globalAlpha = 0.62 * alpha;
        ctx.fillStyle = "#060412";
        roundRectPath(ctx, W / 2 - boxW / 2, H / 2 - boxH / 2, boxW, boxH, Math.min(24 * dpr, boxH * 0.24));
        ctx.fill();
        ctx.globalAlpha = 0.18 * alpha;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = Math.max(1, 1.2 * dpr);
        ctx.stroke();
      }
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.fillStyle = S.textColor || "#ffffff";
      ctx.shadowColor = "rgba(0,0,0,.85)";
      ctx.shadowBlur = 16 * dpr;
      var y0 = H / 2 - ((lines.length - 1) * lineH) / 2;
      for (var n = 0; n < lines.length; n++) ctx.fillText(lines[n], W / 2, y0 + n * lineH);
      ctx.restore();
    } catch (e) {}
  }

  function drawLayer(ctx, src, W, H, side, depth, sepPx, shiftX, shiftY) {
    try {
      if (!src || !src.width || !src.height) return;
      var sw = src.width, sh = src.height;
      var cropH = sh * 0.985;
      var cropW = cropH * (W / H);
      if (cropW > sw) { cropW = sw; cropH = sw / (W / H); }
      if (cropW <= 0 || cropH <= 0) return;
      var sx = (sw - cropW) / 2 - side * sepPx * depth + shiftX * sw * 0.02 * depth;
      sx = clamp(sx, 0, sw - cropW);
      var sy = (sh - cropH) / 2 + shiftY * sh * 0.008 * depth;
      sy = clamp(sy, 0, sh - cropH);
      ctx.drawImage(src, sx, sy, cropW, cropH, 0, 0, W, H);
    } catch (e) {}
  }

  function drawCover(ctx, img, W, H, shiftX, shiftY, alpha) {
    try {
      var iw = img.naturalWidth, ih = img.naturalHeight;
      if (!iw || !ih) return;
      var ir = iw / ih, cr = W / H, sw, sh;
      if (ir > cr) { sh = ih; sw = sh * cr; } else { sw = iw; sh = sw / cr; }
      var sx = (iw - sw) / 2 - shiftX * sw * 0.04;
      var sy = (ih - sh) / 2 - shiftY * sh * 0.04;
      sx = clamp(sx, 0, iw - sw);
      sy = clamp(sy, 0, ih - sh);
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
      ctx.restore();
    } catch (e) {}
  }

  function drawEye(ctx, canvas, side, now) {
    if (!ctx || !canvas) return;
    var W = canvas.width, H = canvas.height;
    if (!W || !H) return;
    var S = {};
    try { S = state.opts.getSettings ? (state.opts.getSettings() || {}) : {}; } catch (e) { S = {}; }
    var dpr = state.dpr || 1;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#04030a";
    ctx.fillRect(0, 0, W, H);

    var shiftX = state.headX || 0, shiftY = state.headY || 0;

    // 1. Background picture from the live player (with gentle depth pan).
    var bg = null;
    try { bg = state.opts.getBg ? state.opts.getBg() : null; } catch (e2) { bg = null; }
    if (bg && bg.img) drawCover(ctx, bg.img, W, H, side * 0.25 + shiftX * 0.4, shiftY * 0.4, bg.opacity);

    // 2. Extra fx layer and spiral stage, copied with stereo separation.
    var stage = null, fx = null;
    try { stage = state.opts.getStage ? state.opts.getStage() : null; } catch (e3) { stage = null; }
    try { fx = state.opts.getFx ? state.opts.getFx() : null; } catch (e4) { fx = null; }
    var sepPx = (stage && stage.width ? stage.width : W * 2) * 0.010;
    drawLayer(ctx, fx, W, H, side, 0.7, sepPx, shiftX, shiftY);
    drawLayer(ctx, stage, W, H, side, 1, sepPx, shiftX, shiftY);

    // 3. Dark vignette like the normal stage.
    var dim = (typeof S.imgDim === "number") ? S.imgDim : 0.45;
    try {
      var g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) * 0.58);
      g.addColorStop(0, "rgba(5,4,12," + (0.08 + dim * 0.2).toFixed(3) + ")");
      g.addColorStop(0.78, "rgba(5,4,12," + dim.toFixed(3) + ")");
      g.addColorStop(1, "rgba(5,4,12," + dim.toFixed(3) + ")");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } catch (e5) {}

    // 4. Current 2-word frame, centered so it has no stereo doubling.
    var word = null;
    try { word = state.opts.getWord ? state.opts.getWord() : null; } catch (e6) { word = null; }
    if (word && word.text && word.opacity > 0.04) drawWord(ctx, W, H, word.text, word.opacity, S, dpr);

    // 5. Paused state + short control hint.
    var paused = false;
    try { paused = !!(state.opts.isPaused && state.opts.isPaused()); } catch (e7) { paused = false; }
    if (paused) {
      try {
        ctx.save();
        ctx.fillStyle = "rgba(4,3,10,.5)";
        ctx.fillRect(0, 0, W, H);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#f3f2f9";
        ctx.font = "700 " + Math.max(18 * dpr, H * 0.045) + "px " + FONT;
        ctx.fillText("Paused", W / 2, H * 0.43);
        ctx.fillStyle = "rgba(243,242,249,.82)";
        ctx.font = "500 " + Math.max(12 * dpr, H * 0.028) + "px " + FONT;
        ctx.fillText("Tap to resume", W / 2, H * 0.51);
        ctx.fillText("Hold to STOP", W / 2, H * 0.56);
        ctx.restore();
      } catch (e8) {}
    }
    var elapsed = now - state.startedAt;
    if (elapsed >= 0 && elapsed < 8000) {
      try {
        var a = Math.min(1, (8000 - elapsed) / 1500) * 0.78;
        ctx.save();
        ctx.globalAlpha = clamp(a, 0, 1);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#ffffff";
        ctx.font = "500 " + Math.max(11 * dpr, H * 0.025) + "px " + FONT;
        ctx.fillText("Tap: pause or resume   ·   Hold: STOP", W / 2, H * 0.945);
        ctx.restore();
      } catch (e9) {}
    }
  }

  function sizeCanvases(force) {
    if (!state.stereo || !state.left || !state.right) return;
    var rect = state.stereo.getBoundingClientRect();
    var w = Math.max(1, Math.round(rect.width));
    var h = Math.max(1, Math.round(rect.height));
    var dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    var bw = Math.max(1, Math.round((w / 2) * dpr));
    var bh = Math.max(1, Math.round(h * dpr));
    if (force || state.left.width !== bw || state.left.height !== bh) {
      try {
        state.left.width = bw; state.left.height = bh;
        state.right.width = bw; state.right.height = bh;
        state.dpr = dpr;
        state.eyeCssH = h;
      } catch (e) {}
    }
  }

  function frame() {
    if (!state.active) return;
    var now = nowMs();
    try {
      sizeCanvases(false);
      drawEye(state.ctxL, state.left, -1, now);
      drawEye(state.ctxR, state.right, 1, now);
    } catch (e) {}
    state.raf = requestAnimationFrame(frame);
  }

  /* ---------- enter / exit ---------- */

  function onFsChange() {
    if (!state.active) return;
    try {
      var fs = document.fullscreenElement || document.webkitFullscreenElement || null;
      if (fs === state.overlay) { state.fsWanted = true; return; }
      if (state.fsWanted) {
        state.fsWanted = false;
        exit(true);
      }
    } catch (e) {}
  }

  function enter() {
    if (!state.overlay && !build()) return;
    if (state.active) return;
    state.active = true;
    state.startedAt = nowMs();
    state.zero = null;
    state.headX = 0;
    state.headY = 0;
    state.holdFired = false;
    state.ptr = null;
    try {
      state.setup.classList.add("hidden");
      state.stereo.classList.remove("hidden");
      state.overlay.classList.remove("hidden");
    } catch (e) {}
    sizeCanvases(true);
    bindInput();

    // Go full screen right inside the tap/click gesture, then try landscape.
    try {
      var ro = state.overlay;
      var p = ro.requestFullscreen ? ro.requestFullscreen({ navigationUI: "hide" }) :
        (ro.webkitRequestFullscreen ? ro.webkitRequestFullscreen() : null);
      if (p && typeof p.then === "function") {
        p.then(function () {
          try {
            if (screen.orientation && typeof screen.orientation.lock === "function") {
              var lp = screen.orientation.lock("landscape");
              if (lp && lp.catch) lp.catch(function () {});
            }
          } catch (e2) {}
        }).catch(function () {});
      } else {
        try {
          if (screen.orientation && typeof screen.orientation.lock === "function") {
            var lp2 = screen.orientation.lock("landscape");
            if (lp2 && lp2.catch) lp2.catch(function () {});
          }
        } catch (e3) {}
      }
    } catch (e4) {}

    askOrientation();
    try {
      if (typeof state.opts.resumeForVr === "function") state.opts.resumeForVr();
      else if (typeof state.opts.startRun === "function") state.opts.startRun();
    } catch (e5) {}
    state.raf = requestAnimationFrame(frame);
  }

  function exit(stopSession) {
    var wasActive = state.active;
    state.active = false;
    if (state.raf) { try { cancelAnimationFrame(state.raf); } catch (e) {} state.raf = 0; }
    clearHold();
    unbindInput();
    state.ptr = null;
    if (state.orientBound) {
      try { window.removeEventListener("deviceorientation", onOrientation, false); } catch (e2) {}
      state.orientBound = false;
    }
    try {
      if (state.left && state.ctxL) { state.ctxL.setTransform(1, 0, 0, 1, 0, 0); state.ctxL.fillStyle = "#04030a"; state.ctxL.fillRect(0, 0, state.left.width, state.left.height); }
      if (state.right && state.ctxR) { state.ctxR.setTransform(1, 0, 0, 1, 0, 0); state.ctxR.fillStyle = "#04030a"; state.ctxR.fillRect(0, 0, state.right.width, state.right.height); }
    } catch (e3) {}
    try { if (state.setup) state.setup.classList.remove("hidden"); } catch (e4) {}
    try { if (state.stereo) state.stereo.classList.add("hidden"); } catch (e5) {}
    try { if (state.overlay) state.overlay.classList.add("hidden"); } catch (e6) {}
    state.fsWanted = false;
    try {
      if (document.fullscreenElement === state.overlay && document.exitFullscreen) document.exitFullscreen();
    } catch (e7) {}
    try { if (screen.orientation && typeof screen.orientation.unlock === "function") screen.orientation.unlock(); } catch (e8) {}
    if (wasActive && stopSession && typeof state.opts.stop === "function") {
      try { state.opts.stop(); } catch (e9) {}
    } else {
      restoreFocus();
    }
  }

  /* ---------- init ---------- */

  function init(opts) {
    opts = opts || {};
    state.opts = {
      getSettings: typeof opts.getSettings === "function" ? opts.getSettings : null,
      getStage: typeof opts.getStage === "function" ? opts.getStage : null,
      getFx: typeof opts.getFx === "function" ? opts.getFx : null,
      getBg: typeof opts.getBg === "function" ? opts.getBg : null,
      getWord: typeof opts.getWord === "function" ? opts.getWord : null,
      isPaused: typeof opts.isPaused === "function" ? opts.isPaused : null,
      togglePause: typeof opts.togglePause === "function" ? opts.togglePause : null,
      resumeForVr: typeof opts.resumeForVr === "function" ? opts.resumeForVr : null,
      startRun: typeof opts.startRun === "function" ? opts.startRun : null,
      stop: typeof opts.stop === "function" ? opts.stop : null
    };
    if (state.inited) return { ok: true };
    if (typeof document === "undefined" || !document.body) return { ok: false };
    if (!build()) return { ok: false };
    try {
      document.addEventListener("fullscreenchange", onFsChange, false);
      document.addEventListener("webkitfullscreenchange", onFsChange, false);
    } catch (e) {}
    state.inited = true;
    return { ok: true };
  }

  window.AskenVr = {
    init: init,
    open: open,
    close: close,
    enter: enter,
    exit: exit,
    isOpen: isOpen,
    isActive: isActive
  };
})();
