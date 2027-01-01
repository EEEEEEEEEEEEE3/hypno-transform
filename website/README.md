# As'ken Hypnosis website workspace

Live site (adult 18+): https://asken-hypnosis-q2vosk.freebuff.site/
Preview: https://asken-hypnosis-q2vosk-preview.freebuff.site/
Freebuff Sites site ID: a3f9c2e4-7b61-4d8a-9e15-6c2f0b7d4a11

## Source files (chat workspace, site/ folder)

- site/index.html - one-page app: Home, Hypnosis, Customize, Flash lists, Guide, Safety. Inline CSS + main player.
- site/js/audio.js - window.AskenAudio: optional drone, drone + 8 Hz binaural beat, slow pulse, soft chime on each new word. Off by default, starts only after Start.
- site/js/fx.js - window.AskenFx: optional extra full-screen layer (checker tunnel, pulse rings, star zoom). Low alpha (max 0.28), slow motion only.
- site/js/pwa.js, site/manifest.webmanifest, site/sw.js, site/icon.svg - add to home screen, standalone, offline app shell (cache asken-v1).
- site/assets/asken-bg-1..3.jpg - built-in flash backgrounds (large generated files, kept out of git).
- freebuff-site.json, worker.js - deploy manifest and static-asset worker.

## Features

- Trigger system: DemonCum = full As'ken on; As'ken or one flex = on; NORMAL = off; STOP = ends everything at once. STOP and NORMAL always work.
- Phone-first player: full-screen stage, big bottom dock (Pause, Restart, STOP, Full screen), tap stage to pause, screen wake lock.
- Visuals: full-screen spiral tunnel, concentric hypnotic circle, concentric star shapes, center orb, optional overlay layer, two crossfading background pictures switching per text frame.
- Own art: Customize > Load your own art (phone gallery, stored on device) or put art-1.jpg .. art-9.jpg next to index.html.
- Autism-friendly pacing: 2-word frames, 0.9-1.5 s presets (never under 0.8 s), eyes-open option, stimming allowed, faint = win.
- 18+ age gate, noindex/nofollow meta, editable flash lists with 2-word check, Guide, Safety page, Forever Mode wording, US units only.

## Next ideas

- More soundscapes and a chime on/off switch.
- Session length presets (5/10/20 min) with automatic wake-up block at the end.
- More color themes and per-mode brightness caps.
- Playwright smoke script for phone viewport.

See AGENTS.md at repo root for rules, ownership and checks.
