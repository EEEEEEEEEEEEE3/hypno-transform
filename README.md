# As'ken Hypnosis website

Adult (18+) self-hypnosis website for the As'ken / DemonCum private fantasy.
Private fantasy only. No minors, real people, or non-consent.

**This repository is public.** The source and its adult text are visible to anyone. To make it private, change the repository visibility in GitHub settings before you host it.

## Website source

The complete static website is in [`site/`](site):

- `site/index.html` - one-page app (Home, Hypnosis, Customize, Community, Flash lists, Guide, Safety) with the inline base styles and main player script.
- `site/css/` - design layer: tokens, layout, components, Community, VR, accessibility.
- `site/js/` - modules: sound, FX, presets, tabs, private vault, Community, VR, accessibility, DuckDuckGo/old-WebView compatibility, PWA.
- `site/sw.js`, `site/manifest.webmanifest`, icons - offline app shell and Add to Home Screen. Service worker cache: `asken-v8`.
- `site/assets/` - built-in background pictures.
- `site/community-presets.json` - featured Community looks (empty by default).
- `site/art-manifest.json` - optional list of local art files you add next to `index.html`.

No build step, no server code, no external libraries or CDN links. All data (settings, saved art, community uploads) stays in the visitor's browser.

## Host it

Use any static host that allows adult content, and set its publish directory to `site`:

- Build command: none
- Publish / output directory: `site`
- Entry page: `site/index.html`

Use HTTPS so the service worker, offline mode and VR motion sensors work. There is no server gallery: Community uploads stay on the device and can be shared with `?preset=<code>#community` links.

When you edit CSS or JS, bump the cache name in `site/sw.js` (for example `asken-v9`) so installed phones get the new files.

## Notes

- The site uses `noindex`, so it will not show in search results.
- Freebuff Sites took the old deployment down because it does not allow adult content. The old Freebuff URL is offline.
- VR mode is for phones that slide into a headset (Cardboard style), not standalone VR headsets.
- See `AGENTS.md` for the project rules and checks.
