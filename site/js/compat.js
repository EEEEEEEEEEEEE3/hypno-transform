/* As'ken Hypnosis — browser compatibility shim.
 * Targets the DuckDuckGo browser (Android WebView / iOS WKWebView) and older
 * privacy browsers and phones. Classic ES5 script, no dependencies, no network.
 * Runs in <head> before the stylesheets so the classes exist before first paint.
 *
 * Adds classes to <html>:
 *   js, touch, ddg, bfcache,
 *   no-colormix, no-backdrop, no-dvh, no-gap, no-aspect, no-inset,
 *   no-focusvisible, no-sticky
 * Exposes: window.AskenCompat = { features, isDuckDuckGo, ready, ua }
 * Event:   window "asken:pageshow" (detail.persisted = true) on bfcache restore.
 */
(function () {
  "use strict";
  try {
    if (window.AskenCompat && window.AskenCompat.ready) return;
  } catch (e) {}
  if (typeof window === "undefined" || typeof document === "undefined") return;

  var doc = document;
  var root = doc.documentElement;
  var ua = "";
  try { ua = String(navigator.userAgent || ""); } catch (e) {}
  var isDDG = /DuckDuckGo/i.test(ua);

  function cssSupports(prop, value) {
    try {
      if (window.CSS && typeof window.CSS.supports === "function") {
        if (arguments.length === 1) return !!window.CSS.supports(prop);
        return !!window.CSS.supports(prop, value);
      }
    } catch (e) {}
    try {
      var el = doc.createElement("div");
      if (!el || !el.style || !el.style.setProperty) return false;
      el.style.setProperty(prop, value, "");
      return el.style.getPropertyValue(prop) !== "";
    } catch (e2) {}
    return false;
  }

  function flexGapWorks() {
    var el = null;
    try {
      el = doc.createElement("div");
      if (!el || !el.style) return false;
      el.style.display = "flex";
      el.style.flexDirection = "column";
      el.style.rowGap = "1px";
      if (el.style.rowGap !== "1px") return false;
      root.appendChild(el);
      var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
      var ok = cs ? !!(cs.rowGap === "1px" || cs.rowGap === "1px 1px") : cssSupports("gap", "1px");
      root.removeChild(el);
      return ok;
    } catch (e3) {
      try { if (el && el.parentNode) el.parentNode.removeChild(el); } catch (e4) {}
      return cssSupports("gap", "1px");
    }
  }

  var features = {
    colormix: cssSupports("color", "color-mix(in srgb, red, blue)"),
    backdrop: cssSupports("backdrop-filter", "blur(2px)") ||
      cssSupports("-webkit-backdrop-filter", "blur(2px)") ||
      cssSupports("-webkit-backdrop-filter: blur(2px)"),
    dvh: cssSupports("height", "100dvh"),
    flexGap: flexGapWorks(),
    aspectRatio: cssSupports("aspect-ratio", "1 / 1"),
    inset: cssSupports("inset", "0px"),
    focusVisible: cssSupports("selector(:focus-visible)"),
    sticky: cssSupports("position", "sticky") || cssSupports("position", "-webkit-sticky")
  };

  var isTouch = false;
  try {
    isTouch = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  } catch (e) {}

  function addClass(name, on) {
    try {
      if (root.classList) {
        if (on) root.classList.add(name);
        else root.classList.remove(name);
        return;
      }
      var parts = String(root.className || "").split(/\s+/);
      var out = [];
      for (var i = 0; i < parts.length; i++) {
        if (parts[i] && parts[i] !== name) out.push(parts[i]);
      }
      if (on) out.push(name);
      root.className = out.join(" ");
    } catch (e) {}
  }

  addClass("js", true);
  addClass("ddg", isDDG);
  addClass("touch", isTouch);
  addClass("no-colormix", !features.colormix);
  addClass("no-backdrop", !features.backdrop);
  addClass("no-dvh", !features.dvh);
  addClass("no-gap", !features.flexGap);
  addClass("no-aspect", !features.aspectRatio);
  addClass("no-inset", !features.inset);
  addClass("no-focusvisible", !features.focusVisible);
  addClass("no-sticky", !features.sticky);

  // Tiny positional fallback for WebViews without `inset` (Chromium < 87).
  // Only the full-screen boxes that the player and dialogs depend on.
  if (!features.inset) {
    try {
      var st = doc.createElement("style");
      st.id = "asken-compat-css";
      st.appendChild(doc.createTextNode(
        ".overlay{top:0;right:0;bottom:0;left:0}" +
        ".play-shell .bgimg,.play-shell #fx,.play-shell #stage,.play-shell .dim,.prestart{top:0;right:0;bottom:0;left:0}" +
        "body.playing .play-shell{top:0;right:0;bottom:0;left:0}"
      ));
      (doc.head || root).appendChild(st);
    } catch (e) {}
  }

  // Back/forward cache restore (WebView 124+ can restore a live page):
  // tell the app scripts so they can re-read state if they want to.
  try {
    window.addEventListener("pageshow", function (ev) {
      try {
        if (ev && ev.persisted) {
          addClass("bfcache", true);
          var evt = null;
          try {
            evt = new CustomEvent("asken:pageshow", { detail: { persisted: true } });
          } catch (e1) {
            evt = doc.createEvent("CustomEvent");
            evt.initCustomEvent("asken:pageshow", false, false, { persisted: true });
          }
          window.dispatchEvent(evt);
        } else {
          addClass("bfcache", false);
        }
      } catch (e2) {}
    }, false);
  } catch (e) {}

  try {
    window.AskenCompat = {
      features: features,
      isDuckDuckGo: isDDG,
      ready: true,
      ua: ua
    };
  } catch (e) {}
})();
