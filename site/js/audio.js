/* As'ken hypnosis — optional sound layer (WebAudio, no external files).
 * Exposes window.AskenAudio. Safe to include anywhere: every call is wrapped,
 * and nothing plays until the page calls init()/start() after a user gesture.
 */
(function () {
  "use strict";
  if (typeof window === "undefined") return;

  var MODES = ["off", "drone", "binaural", "pulse"];
  var state = {
    mode: "off",
    volume: 0.35,       // 0..1, master cap is 0.5
    running: false,
    paused: false,
    ctx: null,
    master: null,       // final gain (volume * 0.5)
    fade: null,         // start/stop fade gain
    nodes: [],          // active voice nodes
    timers: [],
    tickReady: false
  };

  function ctxCtor() {
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Master gain target: moderate loudness only (cap 0.5).
  function masterTarget() { return clamp(state.volume, 0, 1) * 0.5; }

  function safe(fn) {
    return function () {
      try { return fn.apply(null, arguments); } catch (e) { return undefined; }
    };
  }

  function clearVoices() {
    state.timers.forEach(function (t) { clearInterval(t); });
    state.timers = [];
    state.nodes.forEach(function (n) {
      try { if (n.stop) n.stop(); } catch (e) {}
      try { if (n.disconnect) n.disconnect(); } catch (e) {}
    });
    state.nodes = [];
    state.tickReady = false;
  }

  function makeDrone(ctx, out, gain) {
    // Two detuned low oscillators through a slow lowpass = warm ambient bed.
    var o1 = ctx.createOscillator();
    var o2 = ctx.createOscillator();
    o1.type = "sine"; o1.frequency.value = 55;    // A1
    o2.type = "triangle"; o2.frequency.value = 82.6; // slightly sharp E2
    var lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 320; lp.Q.value = 0.7;
    var g = ctx.createGain();
    g.gain.value = gain;
    // slow filter movement (about 0.07 Hz, very gentle)
    var lfo = ctx.createOscillator();
    lfo.type = "sine"; lfo.frequency.value = 0.07;
    var lfoGain = ctx.createGain(); lfoGain.gain.value = 90;
    lfo.connect(lfoGain); lfoGain.connect(lp.frequency);
    var drift = ctx.createOscillator();
    drift.type = "sine"; drift.frequency.value = 0.05;
    var driftGain = ctx.createGain(); driftGain.gain.value = 0.04;
    drift.connect(driftGain); driftGain.connect(g.gain);
    o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(out);
    o1.start(); o2.start(); lfo.start(); drift.start();
    state.nodes.push(o1, o2, lfo, lfoGain, drift, driftGain, lp, g);
  }

  function makeBinaural(ctx, out, gain) {
    // Soft 8 Hz binaural-style beat: 140 Hz left, 148 Hz right, hard-panned.
    // Headphones give the true effect; speakers still give a slow pulse.
    [140, 148].forEach(function (freq, i) {
      var o = ctx.createOscillator();
      o.type = "sine"; o.frequency.value = freq;
      var g = ctx.createGain(); g.gain.value = gain;
      var pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (pan) pan.pan.value = i === 0 ? -0.85 : 0.85;
      o.connect(g);
      if (pan) { g.connect(pan); pan.connect(out); state.nodes.push(pan); }
      else g.connect(out);
      o.start();
      state.nodes.push(o, g);
    });
  }

  function makePulse(ctx, out, gain) {
    // Slow soft throb (about 0.7 Hz) on a low tone. Never a fast strobe.
    var o = ctx.createOscillator();
    o.type = "sine"; o.frequency.value = 65;
    var g = ctx.createGain();
    g.gain.value = gain * 0.4;
    var lfo = ctx.createOscillator();
    lfo.type = "sine"; lfo.frequency.value = 0.7;
    var lfoGain = ctx.createGain(); lfoGain.gain.value = gain * 0.6;
    lfo.connect(lfoGain); lfoGain.connect(g.gain);
    o.connect(g); g.connect(out);
    o.start(); lfo.start();
    state.nodes.push(o, lfo, lfoGain, g);
  }

  function buildVoices() {
    var ctx = state.ctx;
    if (!ctx || !state.fade) return;
    clearVoices();
    if (state.mode === "off") return;
    // Voices feed the fade gain; drone + optional layer.
    makeDrone(ctx, state.fade, 0.8);
    if (state.mode === "binaural") makeBinaural(ctx, state.fade, 0.22);
    if (state.mode === "pulse") makePulse(ctx, state.fade, 0.6);
    // Soft tick voice used by tick(): short filtered sine "blip".
    state.tickReady = true;
  }

  function fadeTo(node, target, seconds) {
    var ctx = state.ctx;
    var t = ctx.currentTime;
    try {
      node.gain.cancelScheduledValues(t);
      node.gain.setValueAtTime(Math.max(0.0001, node.gain.value), t);
      node.gain.linearRampToValueAtTime(Math.max(0.0001, target), t + (seconds || 0.4));
    } catch (e) {}
  }

  var init = safe(function () {
    if (!state.ctx) {
      var Ctor = ctxCtor();
      if (!Ctor) return false;
      state.ctx = new Ctor();
      state.master = state.ctx.createGain();
      state.master.gain.value = masterTarget();
      state.master.connect(state.ctx.destination);
      state.fade = state.ctx.createGain();
      state.fade.gain.value = 0.0001;
      state.fade.connect(state.master);
    }
    if (state.ctx.state === "suspended") state.ctx.resume();
    return true;
  });

  var setVolume = safe(function (v) {
    state.volume = clamp(Number(v) || 0, 0, 1);
    if (state.master) fadeTo(state.master, masterTarget(), 0.15);
  });

  var setMode = safe(function (name) {
    var next = MODES.indexOf(name) >= 0 ? name : "off";
    if (next === state.mode) return;
    state.mode = next;
    if (!state.ctx) return;
    if (next === "off") {
      fadeTo(state.fade, 0.0001, 0.4);
      var old = state.nodes.slice();
      setTimeout(function () {
        // stop only the voices that belong to the old mode
        old.forEach(function (n) {
          try { if (n.stop) n.stop(); } catch (e) {}
          try { if (n.disconnect) n.disconnect(); } catch (e) {}
        });
        state.nodes = state.nodes.filter(function (n) { return old.indexOf(n) < 0; });
        state.tickReady = state.nodes.length > 0;
      }, 450);
      return;
    }
    if (state.running && !state.paused) {
      buildVoices();
      fadeTo(state.fade, 1, 0.4);
    }
  });

  var start = safe(function () {
    if (!init()) return;
    if (state.mode === "off") { state.running = false; return; }
    state.running = true;
    state.paused = false;
    buildVoices();
    fadeTo(state.fade, 1, 0.4);
    if (state.ctx.state === "suspended") state.ctx.resume();
  });

  var stop = safe(function () {
    state.running = false;
    state.paused = false;
    if (!state.ctx) return;
    fadeTo(state.fade, 0.0001, 0.4);
    var old = state.nodes.slice();
    setTimeout(function () {
      old.forEach(function (n) {
        try { if (n.stop) n.stop(); } catch (e) {}
        try { if (n.disconnect) n.disconnect(); } catch (e) {}
      });
      state.nodes = state.nodes.filter(function (n) { return old.indexOf(n) < 0; });
      state.tickReady = false;
    }, 450);
  });

  var pause = safe(function () {
    if (!state.running || state.paused) return;
    state.paused = true;
    if (state.ctx && state.fade) fadeTo(state.fade, 0.0001, 0.4);
    if (state.ctx && state.ctx.state === "running") {
      setTimeout(function () { try { state.ctx.suspend(); } catch (e) {} }, 420);
    }
  });

  var resume = safe(function () {
    if (!state.running || !state.paused) return;
    state.paused = false;
    if (!state.ctx) return;
    if (state.ctx.state === "suspended") state.ctx.resume();
    if (state.fade) fadeTo(state.fade, 1, 0.4);
  });

  // Soft short chime/click for a new flash-text frame. Quiet by design.
  var tick = safe(function () {
    if (!state.ctx || !state.running || state.paused || state.mode === "off") return;
    var ctx = state.ctx;
    var t = ctx.currentTime;
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(880, t);
    o.frequency.exponentialRampToValueAtTime(440, t + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06 * clamp(state.volume * 2, 0.1, 1), t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(g); g.connect(state.master);
    o.start(t); o.stop(t + 0.09);
  });

  function isRunning() { return !!(state.running && !state.paused); }

  window.AskenAudio = {
    init: init,
    setMode: setMode,
    setVolume: setVolume,
    start: start,
    stop: stop,
    pause: pause,
    resume: resume,
    tick: tick,
    isRunning: isRunning,
    getMode: function () { return state.mode; },
    getVolume: function () { return state.volume; },
    modes: MODES.slice()
  };
})();
