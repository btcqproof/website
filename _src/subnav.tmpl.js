/* The btcquantumproof.com menu, for the other BTCQ sites. Load it right after <body>, without defer:
   it writes the menu in place, so the page does not jump. Built by _src/build.py. */
(function () {
  // The menu's logo: /brand/ on btcquantumproof.com, /_brand/brand/ on the other BTCQ sites.
  var h = location.hostname, sub = /\.btcquantumproof\.com$/.test(h) && h !== "www.btcquantumproof.com" && !/^new\./.test(h);
  document.write(__MENU__.replace("/_new/brand/", sub ? "/_brand/brand/" : "/brand/"));
  var NEW = /(^|\.)?[a-z]*new\.btcquantumproof\.com$/.test(location.hostname);
  // Preview hosts (mainnetnew., poolnew., ...): keep visitors inside the preview.
  var MAP = {"btcquantumproof.com": "new", "www.btcquantumproof.com": "new", "mainnet.btcquantumproof.com": "mainnetnew",
             "explorer.btcquantumproof.com": "explorernew", "pool.btcquantumproof.com": "poolnew",
             "faucet.btcquantumproof.com": "faucetnew", "testnet.btcquantumproof.com": "testnetnew"};
  function rewrite() {
    if (!NEW) return;
    document.querySelectorAll("a[href^='https://']").forEach(function (a) {
      try {
        var u = new URL(a.href), n = MAP[u.hostname];
        if (n) { u.hostname = n + ".btcquantumproof.com"; a.href = u.toString(); }
      } catch (e) {}
    });
  }
  function closeAll() {
    document.querySelectorAll(".bq-dd.on").forEach(function (d) { d.classList.remove("on"); d.firstElementChild.setAttribute("aria-expanded", "false"); });
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest(".bq-tog");
    if (t) { var open = document.querySelector(".bq-nav").classList.toggle("open"); t.setAttribute("aria-expanded", open); return; }
    var b = e.target.closest(".bq-dd > button");
    if (b) { var dd = b.parentElement, was = dd.classList.contains("on"); closeAll(); if (!was) { dd.classList.add("on"); b.setAttribute("aria-expanded", "true"); } return; }
    if (!e.target.closest(".bq-dd")) closeAll();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeAll(); });
  document.addEventListener("DOMContentLoaded", function () {
    // Keep the old bar's MAINNET / TESTNET flag next to the logo.
    var f = document.querySelector(".qbar .qb-flag"), mine = document.querySelector(".bq-flag");
    if (f && mine) { mine.textContent = f.textContent.trim(); mine.className = "bq-flag " + (f.classList.contains("main") ? "main" : "test"); mine.hidden = false; }
    rewrite();
  });
})();
