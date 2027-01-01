/* As'ken Hypnosis — spiral presets (pure data + lookup helpers, no dependencies).
 * Research notes:
 *  - Nimja's Custom Spiral exposes arms, turns, curve, width, speed, direction and 1-3 colors.
 *  - Safe pattern rule: local light-dark change rate at the rim is about
 *    arms x rotations/sec. Keep that under about 1.5 Hz (WCAG limit is 3 Hz;
 *    this site stays much slower). All presets below stay under 1 Hz.
 *  - Moderate brightness (0.82-0.95), no white-on-black full-screen flashes,
 *    and no preset uses the checker/stars layers above alpha 0.28 (fx.js cap).
 *  - Star drift crosses the screen in several seconds; pulse rings stay under 1/s.
 * API: window.AskenPresets.list(), window.AskenPresets.get(id), window.AskenPresets.fields(id)
 */
(function () {
  "use strict";

  var PRESETS = [
    {
      id: "calm",
      name: "Calm Violet",
      tag: "Slow classic",
      blurb: "Two soft violet arms, slow turn, gentle rings. Good first preset.",
      fields: {
        ringCount: 8, ringPulse: true, swirl: true, arms: 2, swirlSpeed: 0.62, orb: true,
        points: 6, pointAngle: 0.58, twist: 0.85, wobble: 0.16, speed: 0.30, count: 14,
        spread: 0.55, size: 0.95, brightness: 0.92, reverse: false,
        c1: "#7c4dff", c2: "#2196f3", glow: true, pulse: false, fxMode: "off"
      }
    },
    {
      id: "tunnel",
      name: "Soft Tunnel",
      tag: "Deep pull",
      blurb: "Many rings with slow pulse rings and two low arms. Ocean blue.",
      fields: {
        ringCount: 12, ringPulse: true, swirl: true, arms: 2, swirlSpeed: 0.42, orb: true,
        points: 8, pointAngle: 0.72, twist: 1.5, wobble: 0.10, speed: 0.28, count: 22,
        spread: 0.42, size: 1.05, brightness: 0.88, reverse: false,
        c1: "#1fb6a6", c2: "#7fe3d4", glow: true, pulse: false, fxMode: "rings"
      }
    },
    {
      id: "violet",
      name: "Deep Violet",
      tag: "Classic spiral",
      blurb: "Three arms, a stronger turn, cyan-violet glow. No extra layer.",
      fields: {
        ringCount: 7, ringPulse: true, swirl: true, arms: 3, swirlSpeed: 0.86, orb: true,
        points: 6, pointAngle: 0.58, twist: 0.85, wobble: 0.16, speed: 0.45, count: 16,
        spread: 0.55, size: 0.98, brightness: 0.94, reverse: false,
        c1: "#8a5cff", c2: "#22e0ff", glow: true, pulse: false, fxMode: "off"
      }
    },
    {
      id: "ocean",
      name: "Ocean Drift",
      tag: "Stars + waves",
      blurb: "Teal arms with a slow star zoom. Calm and spacious.",
      fields: {
        ringCount: 9, ringPulse: true, swirl: true, arms: 2, swirlSpeed: 0.50, orb: false,
        points: 7, pointAngle: 0.68, twist: 1.1, wobble: 0.20, speed: 0.42, count: 14,
        spread: 0.50, size: 0.96, brightness: 0.86, reverse: false,
        c1: "#1fb6a6", c2: "#8fd3ff", glow: true, pulse: false, fxMode: "stars"
      }
    },
    {
      id: "ember",
      name: "Ember Fire",
      tag: "Warm glow",
      blurb: "Orange and gold with a slow soft pulse. Kept below full brightness.",
      fields: {
        ringCount: 8, ringPulse: true, swirl: true, arms: 2, swirlSpeed: 0.66, orb: true,
        points: 6, pointAngle: 0.60, twist: 0.95, wobble: 0.14, speed: 0.38, count: 16,
        spread: 0.56, size: 0.98, brightness: 0.82, reverse: false,
        c1: "#ff7a3d", c2: "#ffc46b", glow: true, pulse: true, fxMode: "stars"
      }
    },
    {
      id: "pastel",
      name: "Pastel Dream",
      tag: "Soft + airy",
      blurb: "Lilac and pale blue, soft glow, gentle star drift.",
      fields: {
        ringCount: 6, ringPulse: true, swirl: true, arms: 2, swirlSpeed: 0.48, orb: true,
        points: 5, pointAngle: 0.62, twist: 0.70, wobble: 0.20, speed: 0.36, count: 12,
        spread: 0.60, size: 0.92, brightness: 0.84, reverse: false,
        c1: "#c9b8ff", c2: "#8fd3ff", glow: true, pulse: false, fxMode: "stars"
      }
    },
    {
      id: "checker",
      name: "Checker Corridor",
      tag: "Tunnel grid",
      blurb: "Slow checker tunnel behind two turning arms. Low contrast, no strobe.",
      fields: {
        ringCount: 6, ringPulse: false, swirl: true, arms: 2, swirlSpeed: 0.38, orb: true,
        points: 4, pointAngle: 0.80, twist: 1.2, wobble: 0.08, speed: 0.32, count: 12,
        spread: 0.50, size: 1.0, brightness: 0.82, reverse: false,
        c1: "#6b4fd8", c2: "#2f7fb8", glow: false, pulse: false, fxMode: "checker"
      }
    },
    {
      id: "breathe",
      name: "Breathing Rings",
      tag: "Slow pulse",
      blurb: "No spiral arms. Rings breathe slowly with pulse rings. Good with eyes open.",
      fields: {
        ringCount: 10, ringPulse: true, swirl: false, arms: 2, swirlSpeed: 0.40, orb: true,
        points: 6, pointAngle: 0.62, twist: 0.80, wobble: 0.22, speed: 0.22, count: 14,
        spread: 0.58, size: 0.97, brightness: 0.86, reverse: false,
        c1: "#9b7bff", c2: "#ff8ecb", glow: true, pulse: false, fxMode: "rings"
      }
    },
    {
      id: "stars",
      name: "Star Tunnel",
      tag: "Slow warp",
      blurb: "Two thin arms with star zoom. Slower than arcade speed and easy on the eyes.",
      fields: {
        ringCount: 5, ringPulse: false, swirl: true, arms: 2, swirlSpeed: 0.34, orb: true,
        points: 6, pointAngle: 0.62, twist: 1.0, wobble: 0.10, speed: 0.55, count: 10,
        spread: 0.50, size: 0.94, brightness: 0.86, reverse: false,
        c1: "#c9b8ff", c2: "#6fe6ff", glow: true, pulse: false, fxMode: "stars"
      }
    }
  ];

  function copy(obj) {
    var out = {};
    for (var k in obj) if (Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k];
    return out;
  }

  function find(id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
    return null;
  }

  window.AskenPresets = {
    list: function () {
      return PRESETS.map(function (p) {
        return { id: p.id, name: p.name, tag: p.tag, blurb: p.blurb };
      });
    },
    get: function (id) {
      var p = find(id);
      return p ? { id: p.id, name: p.name, tag: p.tag, blurb: p.blurb, fields: copy(p.fields) } : null;
    },
    fields: function (id) {
      var p = find(id);
      return p ? copy(p.fields) : null;
    }
  };
})();
