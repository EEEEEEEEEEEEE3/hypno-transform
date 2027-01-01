/* As'ken Hypnosis — home-screen install helper + service worker registration */
(function () {
  var deferred = null;

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferred = e;
  });
  window.addEventListener("appinstalled", function () { deferred = null; });

  window.AskenPwa = {
    canInstall: function () { return !!deferred; },
    promptInstall: function () {
      if (!deferred) return Promise.resolve(false);
      var prompt = deferred;
      deferred = null;
      try {
        prompt.prompt();
        return Promise.resolve(prompt.userChoice)
          .then(function (choice) { return !!(choice && choice.outcome === "accepted"); })
          .catch(function () { return false; });
      } catch (err) {
        return Promise.resolve(false);
      }
    }
  };

  if ("serviceWorker" in navigator &&
      (location.protocol === "https:" || location.protocol === "http:")) {
    var register = function () {
      try {
        navigator.serviceWorker.register("./sw.js").catch(function () {});
      } catch (err) {}
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register);
  }
})();
