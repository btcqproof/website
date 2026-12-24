{
  const params = [
    ["Ticker", "BTCQ", "BTC"],
    ["Maximum supply", "21,000,000", "21,000,000"],
    ["Block time", "10 minutes", "10 minutes"],
    ["Halving", "every 210,000 blocks", "every 210,000 blocks"],
    ["Proof of work", "SHA-256d", "SHA-256d"],
    ["Signatures", "ML-DSA-65 only (post-quantum)", "ECDSA, Schnorr"],
    ["P2P port", "7333", "8333"],
    ["RPC port", "7332", "8332"],
    ["Message start", "b7 c3 e1 d5", "f9 be b4 d9"],
    ["Bech32 prefix", "btcq1…", "bc1…"],
    ["Base58 addresses", "Q… and R…", "1… and 3…"],
    ["Data directory", "~/.btcq", "~/.bitcoin"]
  ];
  const head = ["Parameter", "BTCQ", "Bitcoin"];
  const pt = document.getElementById("ptable");
  if (pt) pt.innerHTML = params.map(r =>
    "<tr>" + r.map((c, i) => `<td data-l="${head[i]}">${c}</td>`).join("") + "</tr>").join("");

  const HASH = "0000000082cc99e07b82609fa3a00774a40871904a15932bb9ab34ff66d68a2b";
  const gen = [
    ["Height", "0", ""],
    ["Hash", HASH, "hash"],
    ["Previous", "none, first block", ""],
    ["Merkle root", "984491d658f4…6909a143", ""],
    ["Time", "2026-12-20 16:00:01 UTC", ""],
    ["Nonce", "3,752,311,477", ""],
    ["Difficulty bits", "0x1d00ffff", ""],
    ["Reward", "50 BTCQ to OP_RETURN, unspendable", ""]
  ];
  const gk = document.getElementById("gkv");
  if (gk) gk.innerHTML = gen.map(([k, v, c]) => `<dt>${k}</dt><dd${c ? ` class="${c}"` : ""}>${v}</dd>`).join("");

  const btn = document.getElementById("copyhash");
  if (btn) btn.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(HASH); btn.textContent = "Copied"; }
    catch (e) { btn.textContent = "Select the hash above"; }
    setTimeout(() => { btn.textContent = "Copy hash"; }, 1800);
  });

}

{
  const API = "https://mainnet.btcquantumproof.com/api/stats";
  const fmtRate = h => { const u = ["H/s","kH/s","MH/s","GH/s","TH/s","PH/s","EH/s"]; let i = 0; while (h >= 1000 && i < u.length - 1) { h /= 1000; i++; } return (h >= 100 ? h.toFixed(0) : h.toFixed(1)) + " " + u[i]; };
  const fmtDiff = d => d >= 1e9 ? (d / 1e9).toFixed(2) + " G" : d >= 1e6 ? (d / 1e6).toFixed(2) + " M" : Math.round(d).toLocaleString("en-US");
  const ago = t => { const m = Math.max(0, Math.round((Date.now() / 1000 - t) / 60)); return m < 1 ? "just now" : m < 60 ? m + " min ago" : Math.floor(m / 60) + " h " + (m % 60) + " min ago"; };
  const mined = h => { let total = 0, reward = 50, left = h; while (left > 0 && reward > 1e-8) { const n = Math.min(left, 210000); total += n * reward; left -= n; reward /= 2; } return total; };
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  const load = () => fetch(API, {cache: "no-store"}).then(r => r.json()).then(d => {
    set("mn-height", d.height.toLocaleString("en-US"));
    set("mn-hash", fmtRate(d.network_hashps));
    set("mn-diff", fmtDiff(d.difficulty));
    set("mn-last", ago(d.time));
    set("mn-mined", mined(d.height).toLocaleString("en-US"));
    set("hero-block", "#" + d.height.toLocaleString("en-US")); set("hero-ago", ago(d.time));
  }).catch(() => {});
  if (document.querySelector("[data-stats]")) { load(); setInterval(load, 60000); }
}

{
  // Menu: the phone toggle, and submenus that open on click as well as on hover.
  const nav = document.querySelector(".nav");
  const tog = document.querySelector(".nav .tog");
  if (tog) tog.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    tog.setAttribute("aria-expanded", open);
  });
  document.querySelectorAll(".dd > button").forEach(b => b.addEventListener("click", () => {
    const dd = b.parentElement, was = dd.classList.contains("on");
    document.querySelectorAll(".dd.on").forEach(d => { d.classList.remove("on"); d.firstElementChild.setAttribute("aria-expanded", "false"); });
    if (!was) { dd.classList.add("on"); b.setAttribute("aria-expanded", "true"); }
  }));
  document.addEventListener("click", e => {
    if (!e.target.closest(".dd")) document.querySelectorAll(".dd.on").forEach(d => { d.classList.remove("on"); d.firstElementChild.setAttribute("aria-expanded", "false"); });
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") document.querySelectorAll(".dd.on").forEach(d => { d.classList.remove("on"); d.firstElementChild.setAttribute("aria-expanded", "false"); d.firstElementChild.focus(); });
  });
}
