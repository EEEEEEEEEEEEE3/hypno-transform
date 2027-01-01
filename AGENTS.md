# AGENTS.md - rules for agents working on this workspace

Project: As'ken self-hypnosis adult (18+) website, live at
https://asken-hypnosis-q2vosk.freebuff.site/ (Freebuff Sites, site ID a3f9c2e4-7b61-4d8a-9e15-6c2f0b7d4a11).

## Ownership (avoid two agents in one file)

- Page shell, player, settings UI, text lists: site/index.html (one agent at a time).
- Sound: site/js/audio.js only.
- Extra visual layer: site/js/fx.js only.
- Offline / install: site/sw.js, site/manifest.webmanifest, site/js/pwa.js, site/icon.svg.
- Scripts, flash lists, art notes: scripts/, skills/.

New features go in NEW files under site/js/ when possible, then the owner of site/index.html wires one script tag plus a few calls.
If you edit site/index.html, copy it to site/concentric-shapes.html and files/index.html and files/concentric-shapes.html, then run node --check on the inline script.

## Hard rules

- Adults 18+ only. Keep the 18+ age gate (#ageGate) and noindex meta.
- STOP ends everything at once. NORMAL turns the form off. Both always work.
- Flash text: max 2 words per frame in the main Nimja list, frame hold 0.8 s or more.
- Moderate brightness. No fast whole-screen strobes. Extra layers stay at or under 0.28 alpha.
- No minors, real people, or non-consent. No banned absolute lines (you cannot stop, obey forever, No escape, must, submit).
- US units only (feet/inches, lb, tons, F). No cm/kg/Celsius.
- Autism-friendly: short literal lines, no empty-mind demand, stimming allowed, eyes-open option, faint = win.
- No external libraries or CDN links. Plain HTML/CSS/JS only.
- Audio never autoplays. Sound starts only from a user gesture (Start button).
- Module failures must be silent (try/catch).
- Keep the phone layout working at 390 x 844 and desktop at 1280 x 800.

## Module APIs

- window.AskenAudio: init(), start(), stop(), pause(), resume(), tick(), setMode('off'|'drone'|'binaural'|'pulse'), setVolume(0..1), isRunning(), getMode(), getVolume().
- window.AskenFx: attach(canvas), resize(w,h,dpr), setMode('off'|'checker'|'rings'|'stars'), getMode(), draw(nowMs,{c1,c2,brightness,speed,paused}).
- window.AskenPwa: canInstall(), promptInstall(). Service worker cache: asken-v1.
- Storage keys: asken-site-v3 (settings), asken-hypno (IndexedDB art), asken-lines-v2 (lines), asken-age-ok (age gate).

## Check before reporting

1. node --check site/js/audio.js site/js/fx.js site/js/pwa.js site/sw.js (run one by one).
2. Extract the inline script from site/index.html and run node --check.
3. Test at phone size 390 x 844: age gate, Start, running (full screen stage, dock, word change, fx painted, audio state), pause/resume, STOP, calm overlay.
4. Report what you saw and what you could not check.
