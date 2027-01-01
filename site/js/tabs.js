/* As'ken Hypnosis — per-tab router.
 * Each tab gets its own URL hash, document title, body[data-tab] marker,
 * scroll position and show/hide hooks. The browser Back button moves between tabs.
 * API: window.AskenTabs.init(opts), go(name, {push|replace|history|top|scrollTop}), current()
 */
(function () {
  "use strict";

  var PAGES = [];
  var TITLES = {};
  var hooks = {};
  var current = "";
  var scrollPos = {};
  var inited = false;

  function valid(name) {
    return PAGES.indexOf(name) >= 0 ? name : (PAGES[0] || "home");
  }

  function hashPage() {
    var h = (location.hash || "").replace(/^#/, "");
    return valid(h);
  }

  function setUrl(name, mode) {
    var url = "#" + name;
    try {
      if (mode === "push") history.pushState({ tab: name }, "", url);
      else history.replaceState({ tab: name }, "", url);
    } catch (e) {}
  }

  function render(name, opts) {
    opts = opts || {};
    var prev = current;

    if (prev) {
      try { scrollPos[prev] = window.scrollY || window.pageYOffset || 0; } catch (e) {}
      if (typeof hooks.onHide === "function") { try { hooks.onHide(prev, name); } catch (e) {} }
    }

    current = name;
    PAGES.forEach(function (p) {
      var el = document.getElementById("page-" + p);
      if (el) el.classList.toggle("active", p === name);
    });

    var links = document.querySelectorAll("#tabs a[data-page]");
    var activeLink = null;
    for (var i = 0; i < links.length; i++) {
      var on = links[i].getAttribute("data-page") === name;
      links[i].classList.toggle("active", on);
      if (on) { activeLink = links[i]; links[i].setAttribute("aria-current", "page"); }
      else links[i].removeAttribute("aria-current");
    }

    // On a scrolling phone tab row, keep the active tab visible without moving the page.
    try {
      var nav = document.getElementById("tabs");
      if (activeLink && nav && nav.scrollWidth > nav.clientWidth + 4) {
        var target = activeLink.offsetLeft - (nav.clientWidth - activeLink.offsetWidth) / 2;
        nav.scrollLeft = Math.max(0, Math.min(nav.scrollWidth - nav.clientWidth, target));
      }
    } catch (e) {}

    try {
      document.body.setAttribute("data-tab", name);
      if (TITLES[name]) document.title = TITLES[name];
    } catch (e) {}

    var y = opts.top ? 0 : (scrollPos[name] || 0);

    if (typeof hooks.onShow === "function") { try { hooks.onShow(name, prev); } catch (e) {} }

    // Restore after show hooks so the tab has its final height. rAF also wins
    // against browser history scroll restoration.
    function restore() { try { window.scrollTo(0, y); } catch (e) {} }
    restore();
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(restore);
  }

  function go(name, opts) {
    opts = opts || {};
    name = valid(name);

    if (!inited) { render(name, opts); return; }

    if (name === current) {
      if (opts.top || opts.scrollTop) { try { window.scrollTo(0, 0); } catch (e) {} }
      if (opts.push) setUrl(name, "push");
      return;
    }

    render(name, opts);
    if (opts.history !== false) setUrl(name, opts.replace ? "replace" : "push");
  }

  function init(opts) {
    opts = opts || {};
    PAGES = Array.isArray(opts.pages) ? opts.pages.slice() : [];
    TITLES = opts.titles || {};
    hooks.onShow = opts.onShow;
    hooks.onHide = opts.onHide;
    try { if ("scrollRestoration" in history) history.scrollRestoration = "manual"; } catch (e) {}

    var start = opts.initial && PAGES.indexOf(opts.initial) >= 0 ? opts.initial : hashPage();
    inited = true;
    render(start, { top: true });
    setUrl(start, "replace");

    // Tab clicks and any in-page link to a tab page.
    document.addEventListener("click", function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!a) return;
      if (a.target && a.target !== "_self") return;
      var target = (a.getAttribute("href") || "").slice(1);
      if (PAGES.indexOf(target) < 0) return;
      e.preventDefault();
      go(target, { push: true });
    });

    // Back/forward between tabs, and manual hash edits.
    window.addEventListener("popstate", function () {
      var p = hashPage();
      if (p !== current) go(p, { history: false });
    });
    window.addEventListener("hashchange", function () {
      var p = hashPage();
      if (p !== current) go(p, { history: false });
    });
  }

  window.AskenTabs = {
    init: init,
    go: go,
    current: function () { return current; }
  };
})();
