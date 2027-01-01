/* As'ken Hypnosis — accessibility helpers.
 * - Injects a skip link (and makes <main> focusable).
 * - Arrow keys move focus between tab links. Enter follows the link normally.
 * - Announces the new tab name in a polite live region.
 * - Moves focus to <main> after a keyboard tab change (or the skip link) only.
 * API: window.AskenA11y.init({tabsNav, main}), window.AskenA11y.announce(text)
 * Does not change tab routing, click handlers, the player, or any other module.
 * Every DOM call is wrapped; failures stay silent.
 */
(function () {
  "use strict";

  var inited = false;
  var tabsNav = null;
  var mainEl = null;
  var observer = null;
  var liveEl = null;

  var lastTab = "";
  var pendingFocus = false;
  var pendingTimer = null;
  var keyboard = false;

  var announceTimer = null;
  var lastSpoken = "";
  var lastSpokenAt = 0;
  var lastSpokenFire = 0;

  /* ---------- small helpers ---------- */

  function normalize(str) {
    return String(str == null ? "" : str).replace(/\s+/g, " ").trim();
  }

  function ensureMain() {
    if (!mainEl) mainEl = document.getElementById("main") || document.querySelector("main");
    if (!mainEl) return null;
    try {
      if (!mainEl.id) mainEl.id = "main";
      if (!mainEl.hasAttribute("tabindex")) mainEl.setAttribute("tabindex", "-1");
    } catch (e) {}
    return mainEl;
  }

  function isTabLink(a) {
    if (!a || a.tagName !== "A") return false;
    var href = a.getAttribute("href") || "";
    if (href.charAt(0) !== "#") return false;
    var target = href.slice(1);
    if (!target || target === "main") return false;
    try {
      return !!document.getElementById("page-" + target);
    } catch (e) {
      return false;
    }
  }

  function findTabLink(e) {
    var t = e && e.target;
    if (!t || !t.closest) return null;
    var a = t.closest('a[href^="#"]');
    if (!a || !isTabLink(a)) return null;
    if (a.target && a.target !== "_self") return null;
    return a;
  }

  /* ---------- skip link ---------- */

  function onSkipClick(ev) {
    // Do not let the URL hash become #main: tabs.js would read "main" as the first tab.
    try { if (ev) ev.preventDefault(); } catch (e) {}
    pendingFocus = false;
    var m = ensureMain();
    if (m) {
      try { m.focus(); } catch (e) {}
    }
  }

  function ensureSkipLink() {
    var a = document.getElementById("a11ySkip");
    if (!a) {
      if (!document.body) return null;
      a = document.createElement("a");
      a.id = "a11ySkip";
      a.className = "skip-link";
      a.href = "#main";
      a.textContent = "Skip to content";
      try { document.body.insertBefore(a, document.body.firstChild); } catch (e) {}
    }
    try {
      if (a.getAttribute("data-a11y-bound") !== "1") {
        a.setAttribute("data-a11y-bound", "1");
        a.addEventListener("click", onSkipClick);
      }
      // The skip link must not show or work while the 18+ gate is open.
      a.hidden = document.documentElement.classList.contains("agelock");
    } catch (e) {}
    return a;
  }

  /* ---------- live announcer ---------- */

  function ensureLive() {
    if (liveEl && liveEl.parentNode) return liveEl;
    var el = document.getElementById("a11yLive");
    if (!el) {
      if (!document.body) return null;
      el = document.createElement("div");
      el.id = "a11yLive";
      el.className = "sr-only";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      el.setAttribute("aria-atomic", "true");
      if (!el.parentNode) {
        try { document.body.appendChild(el); } catch (e) {}
      }
    }
    // Inline safety so the region stays hidden even if the stylesheet fails.
    try {
      el.style.cssText = "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;";
    } catch (e) {}
    liveEl = el;
    return el;
  }

  function announce(text) {
    try {
      text = normalize(text).slice(0, 200);
      if (!text) return;
      var now = Date.now();
      // Never repeat the same message in a quick burst.
      if (text === lastSpoken && now - lastSpokenAt < 700) return;
      lastSpoken = text;
      lastSpokenAt = now;
      if (announceTimer) clearTimeout(announceTimer);
      // At least 250 ms between spoken messages; 30 ms lets assistive tech see a change.
      var wait = Math.max(30, 250 - (now - lastSpokenFire));
      announceTimer = setTimeout(function () {
        announceTimer = null;
        lastSpokenFire = Date.now();
        var el = ensureLive();
        if (!el) return;
        try { el.textContent = ""; } catch (e) {}
        setTimeout(function () {
          try { el.textContent = text; } catch (e) {}
        }, 25);
      }, wait);
    } catch (e) {}
  }

  /* ---------- tab change handling ---------- */

  function tabLabel(tab) {
    var label = "";
    try {
      var a = tabsNav && tabsNav.querySelector ? tabsNav.querySelector('a[data-page="' + tab + '"]') : null;
      if (a && a.textContent) label = normalize(a.textContent);
    } catch (e) {}
    if (!label) label = tab;
    return label + " tab";
  }

  function focusMain() {
    var m = ensureMain();
    if (!m) return;
    try {
      m.focus({ preventScroll: true });
    } catch (e) {
      try { m.focus(); } catch (e2) {}
    }
  }

  function handleTabChange(tab) {
    if (!tab || tab === lastTab) return;
    var baseline = !lastTab;
    lastTab = tab;

    var focusNow = pendingFocus;
    pendingFocus = false;
    if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }

    // A first observation with no keyboard/click intent is just the initial render.
    if (!baseline || focusNow) announce(tabLabel(tab));
    if (focusNow) focusMain();
  }

  function startObserver() {
    if (typeof MutationObserver !== "function" || !document.body) return;
    try {
      observer = new MutationObserver(function () {
        try {
          var tab = document.body.getAttribute("data-tab") || "";
          if (tab) handleTabChange(tab);
        } catch (e) {}
      });
      observer.observe(document.body, { attributes: true, attributeFilter: ["data-tab"] });
    } catch (e) {}
  }

  /* ---------- input modality + clicks ---------- */

  function markKeyboard() { keyboard = true; }
  function markPointer() { keyboard = false; }

  function onDocClickCapture(e) {
    try {
      if (!e || e.defaultPrevented) return;
      if (e.button && e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = findTabLink(e);
      if (!a) return;

      // Keyboard activates links with click detail 0. Screen readers also send detail 0.
      var viaKeyboard = e.detail === 0 || keyboard;
      if (viaKeyboard) {
        pendingFocus = true;
        if (pendingTimer) clearTimeout(pendingTimer);
        pendingTimer = setTimeout(function () {
          pendingFocus = false;
          pendingTimer = null;
        }, 800);
      } else {
        pendingFocus = false;
      }
    } catch (err) {}
  }

  /* ---------- arrow keys between tab links ---------- */

  function onTabsKey(e) {
    if (!tabsNav) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var key = e.key;
    if (key !== "ArrowRight" && key !== "ArrowLeft" && key !== "Home" && key !== "End") return;

    var links;
    try { links = tabsNav.querySelectorAll("a[data-page]"); } catch (err) { return; }
    if (!links || !links.length) return;

    var idx = -1;
    for (var i = 0; i < links.length; i++) {
      if (links[i] === document.activeElement) { idx = i; break; }
    }
    if (idx < 0) return;

    var next;
    if (key === "ArrowRight") next = (idx + 1) % links.length;
    else if (key === "ArrowLeft") next = (idx - 1 + links.length) % links.length;
    else if (key === "Home") next = 0;
    else next = links.length - 1;

    try { e.preventDefault(); } catch (err) {}
    try { links[next].focus(); } catch (err2) {}
  }

  /* ---------- init ---------- */

  function init(opts) {
    opts = opts || {};
    try {
      if (!document.body) return;

      if (opts.tabsNav) tabsNav = opts.tabsNav;
      if (opts.main) mainEl = opts.main;
      if (!tabsNav) tabsNav = document.getElementById("tabs");
      if (!mainEl) mainEl = document.getElementById("main") || document.querySelector("main");

      if (inited) return;
      inited = true;

      ensureMain();
      ensureSkipLink();
      ensureLive();

      try { lastTab = document.body.getAttribute("data-tab") || ""; } catch (e) { lastTab = ""; }

      if (tabsNav && tabsNav.addEventListener) tabsNav.addEventListener("keydown", onTabsKey);

      document.addEventListener("keydown", markKeyboard, true);
      document.addEventListener("pointerdown", markPointer, true);
      document.addEventListener("mousedown", markPointer, true);
      document.addEventListener("touchstart", markPointer, true);
      document.addEventListener("click", onDocClickCapture, true);

      // Back/forward or manual hash edits must not steal focus.
      window.addEventListener("popstate", function () { pendingFocus = false; });
      window.addEventListener("hashchange", function () { pendingFocus = false; });

      startObserver();

      // Re-check the 18+ gate state when the page removes the agelock class.
      try {
        if (typeof MutationObserver === "function") {
          var gateObs = new MutationObserver(function () {
            var skip = document.getElementById("a11ySkip");
            if (skip) skip.hidden = document.documentElement.classList.contains("agelock");
          });
          gateObs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
        }
      } catch (e2) {}
    } catch (e) {}
  }

  window.AskenA11y = {
    init: init,
    announce: announce
  };
})();
