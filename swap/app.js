// BTCQ Swap: peer-to-peer atomic swaps between Bitcoin and BTCQ. MIT licence.
import * as Q from '../wallet/btcq.js';
import * as B from './btc.js';
import * as S from './htlc.js';
import * as N from './nostr.js';
// Refuse to run inside a frame on another site (clickjacking): the page then shows only a link to itself.
if (window.top !== window.self) {
  document.documentElement.innerHTML = '';
  const a = document.createElement('a'); a.href = location.href; a.target = '_top'; a.textContent = 'Open this page directly';
  document.body ? document.body.append(a) : document.documentElement.append(a);
  throw new Error('framed');
}

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const NET = params.get('net') === 'testnet' ? 'testnet' : 'mainnet';
const R = S.RULES[NET];
// rules of one swap (or offer): BTCQ confirmations and lock times grow with the amount on mainnet
if (NET === 'mainnet') document.querySelectorAll('.ack').forEach(e => { e.hidden = false; });
const rs = x => S.rulesFor(NET, x.amounts || { btc: x.ab, btcq: x.aq }, x.rv || x.r || 1);
const RV = 3; // rules version of offers made now (2 for offers selling BTCQ that are not on the board)
// Who made the offer (offer board, cancel, extend) is not always who locks first: s.role is the role in the
// contracts ('maker' holds the secret and locks first). Swaps made before version 3 have no s.creator.
const isCreator = s => s.creator ?? (s.role === 'maker');
// a first lock short by at most 2% (a fee taken out of the amount) may be accepted by the side that locks second
const shortOk = (s, lock) => BigInt(lock.value) * 100n >= BigInt(s.amounts[s.makerGives]) * 98n;
const leadBy = s => s.t0 + (rs(s).leadLockBy || rs(s).acceptMaxAge); // the first lock is due by then
const acceptorKey = s => (isCreator(s) ? (s.role === 'maker' ? s.taker : s.maker) : s.my.pub).btcq;
const STORE = 'btcq-swaps-' + NET;
const POLL_MS = 20000;
const QNET = Q.NETWORKS[NET], BNET = B.BTC_NETWORKS[NET];
const chains = { btc: new S.BtcChain(NET), btcq: new S.BtcqChain(NET) };
if (NET === 'testnet' && params.get('btcapi')) chains.btc.apis = [new B.Esplora(params.get('btcapi'))];
const UNIT = { btc: NET === 'testnet' ? 'tBTC' : 'BTC', btcq: NET === 'testnet' ? 'tBTCQ' : 'BTCQ' };
const NAME = { btc: BNET.name, btcq: NET === 'testnet' ? 'BTCQ testnet' : 'BTCQ' };
const now = () => Math.floor(Date.now() / 1000);
const pool = new N.Pool();
const TOPIC = 'btcq-swap-' + NET;

// ---------- small DOM helpers ----------
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e[k] = v; else if (k === 'html') e.innerHTML = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
}
const fmt = (sat, chain) => Q.formatAmount(BigInt(sat)) + ' ' + UNIT[chain];
function toast(msg) { const t = h('div', { class: 'toast' }, msg); document.body.append(t); setTimeout(() => t.remove(), 1600); }
async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch (e) { prompt('Copy this:', text); } }
const copyRow = (text, label) => h('div', { class: 'copyrow' }, h('div', { class: 'box' }, text), h('button', { onclick: () => copy(text), title: 'Copy' }, label || 'Copy'));
function err(id, m) { const e = $(id); e.textContent = m || ''; e.hidden = !m; }
function dur(sec) {
  sec = Math.max(0, Math.round(sec));
  const d = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
  return d ? `${d} d ${hh} h` : hh ? `${hh} h ${m} min` : `${m} min`;
}
const when = t => new Date(t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function qrImg(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const img = new Image(); img.src = q.createDataURL(4, 0); img.alt = 'QR code'; return h('div', { class: 'qr' }, img);
}
function show(view) { document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== 'v-' + view); window.scrollTo(0, 0); }

// ---------- storage ----------
let swaps = [];
const load = () => { try { swaps = JSON.parse(localStorage.getItem(STORE) || '[]'); } catch (e) { swaps = []; } };
const save = () => localStorage.setItem(STORE, JSON.stringify(swaps));
const byId = id => swaps.find(s => s.id === id);
function log(s, msg) { (s.log = s.log || []).push([now(), msg]); if (s.log.length > 200) s.log.shift(); }
function download(name, obj) {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' })), download: name });
  document.body.append(a); a.click(); a.remove();
}
const backupOf = list => ({ app: 'btcq-swap', v: S.PROTOCOL_VERSION, net: NET, exported: now(), swaps: list });

// ---------- derived values ----------
const myGives = s => (s.role === 'maker' ? s.makerGives : S.other(s.makerGives));
const myGets = s => S.other(myGives(s));
const contractCache = new Map();
async function contractsOf(s) {
  if (!s.taker) return null;
  if (!contractCache.has(s.id)) contractCache.set(s.id, await S.contracts(s));
  return contractCache.get(s.id);
}
const scriptFor = async (chain, addr) => chain === 'btc' ? B.btcScriptForAddress(addr, BNET) : Q.scriptForAddress(addr, QNET);
const minAmount = { btc: 20000n, btcq: 100000n };

// ---------- create an offer ----------
let giveChain = 'btc';
function setDirection() {
  const get = S.other(giveChain);
  $('give-chip').textContent = UNIT[giveChain]; $('give-chip').className = 'chip' + (giveChain === 'btc' ? ' btc' : '');
  $('get-chip').textContent = UNIT[get]; $('get-chip').className = 'chip' + (get === 'btc' ? ' btc' : '');
  $('recv-chain').textContent = `(${NAME[get]}, where you receive)`; $('refund-chain').textContent = `(${NAME[giveChain]}, only used if the swap is cancelled)`;
  $('i-recv').placeholder = get === 'btc' ? (NET === 'testnet' ? 'tb1…' : 'bc1… or 1… or 3…') : QNET.hrp + '1z…';
  $('i-refund').placeholder = giveChain === 'btc' ? (NET === 'testnet' ? 'tb1…' : 'bc1… or 1… or 3…') : QNET.hrp + '1z…';
  const r2 = S.rulesFor(NET, { btc: '1', btcq: '1' }, RV);
  $('new-terms').textContent = giveChain === 'btc'
    ? `The buyer pays first: when someone takes your offer, you have ${r2.leadLockBy / 3600} hours to lock your ${UNIT.btc}; you do not need to be online when they take it. If the other side does not lock in time, or the swap stops, your coins come back to your refund address after ${r2.makerLock / 3600} hours (longer for large amounts, which wait for more BTCQ confirmations).`
    : `The buyer pays first: when someone takes your offer, they lock their ${UNIT.btc} before you lock anything, and you lock your ${UNIT.btcq} only after theirs is confirmed. You do not need to be online when they take it: open this page within ${r2.acceptMaxAge / 3600} hour${r2.acceptMaxAge === 3600 ? "" : "s"} to confirm it. If the swap stops after you lock, your coins come back to your refund address after ${r2.takerLock / 3600} hours (longer for large amounts). Offers that are not on the public order book keep the older order: you lock first.`;
  updateRate();
}
function updateRate() {
  let g, r;
  try { g = Q.parseAmount($('i-give').value); r = Q.parseAmount($('i-get').value); } catch (e) { $('rate').textContent = ''; return; }
  if (!g || !r) { $('rate').textContent = ''; return; }
  const btc = giveChain === 'btc' ? g : r, q = giveChain === 'btc' ? r : g;
  $('rate').textContent = `1 ${UNIT.btcq} = ${(Number(btc) / Number(q)).toFixed(8)} ${UNIT.btc}`;
}
// the best offer on the book for the direction chosen in the widget
function updateBest() {
  const el = $('w-best'); el.replaceChildren();
  const rows = bookRows().filter(b => b.info.give === S.other(giveChain) && !byId(b.id)); // others' offers giving what I want
  if (!rows.length) return;
  const rate = b => Number(b.info.btc) / Number(b.info.btcq);
  const best = rows.sort((a, b) => giveChain === 'btc' ? rate(a) - rate(b) : rate(b) - rate(a))[0];
  el.append(h('span', { class: 'muted' }, `Best on the book: ${rate(best).toFixed(8)} · `),
    h('a', { href: '#', onclick: ev => { ev.preventDefault(); takeFromBook(best); } }, `take ${fmt(best.info[S.other(giveChain)], S.other(giveChain))}`));
}
$('b-flip').onclick = () => { giveChain = S.other(giveChain); const a = $('i-give').value; $('i-give').value = $('i-get').value; $('i-get').value = a; setDirection(); };
$('i-give').oninput = $('i-get').oninput = updateRate;
// the Nostr account to notify (a public key) is remembered for the next offer
const NPUB_KEY = 'btcq-swap-npub';
for (const id of ['i-npub', 'i-t-npub']) { try { $(id).value = localStorage.getItem(NPUB_KEY) || ''; } catch (e) {} }
function readNpub(id) {
  const v = $(id).value.trim(); if (!v) { try { localStorage.removeItem(NPUB_KEY); } catch (e) {} return null; }
  const k = N.parseNpub(v); if (!k) throw new Error('That is not a valid Nostr public key. It starts with npub1…');
  try { localStorage.setItem(NPUB_KEY, v); } catch (e) {} return k;
}
// risks: open until the user has accepted them once in this browser
const RISK_KEY = 'btcq-swap-risks-read';
if (!localStorage.getItem(RISK_KEY)) $('risks').open = true;
for (const id of ['c-ack-new', 'c-ack-take']) $(id).onchange = e => { if (e.target.checked) localStorage.setItem(RISK_KEY, '1'); };
$('b-create').onclick = async () => {
  err('new-err');
  try {
    if (NET === 'mainnet' && !$('c-ack-new').checked) throw new Error('Read "Read before you swap" on the start page and tick the box to accept the risks.');
    const get = S.other(giveChain);
    const gv = Q.parseAmount($('i-give').value), rv = Q.parseAmount($('i-get').value);
    if (gv < minAmount[giveChain]) throw new Error(`Send at least ${fmt(minAmount[giveChain], giveChain)}.`);
    if (rv < minAmount[get]) throw new Error(`Receive at least ${fmt(minAmount[get], get)}.`);
    const recv = $('i-recv').value.trim(), refund = $('i-refund').value.trim();
    if (!(await scriptFor(get, recv))) throw new Error(`Enter a valid ${NAME[get]} receive address.`);
    if (!(await scriptFor(giveChain, refund))) throw new Error(`Enter a valid ${NAME[giveChain]} refund address.`);
    const notify = readNpub('i-npub');
    const posted = $('c-post').checked, rvNew = giveChain === 'btcq' && !posted ? 2 : RV;
    const leads = S.makerLeads(giveChain, rvNew); // false: the taker pays in BTC, holds the secret and locks first
    const keys = await S.newKeys(), sec = leads ? await S.newSecret() : null;
    const s = { id: Q.hex(Q.randomBytes(8)), v: S.PROTOCOL_VERSION, rv: rvNew, net: NET, role: leads ? 'maker' : 'taker', creator: true, created: now(), expires: now() + Number($('i-ttl').value) * 86400,
      makerGives: leads ? giveChain : get, amounts: { [giveChain]: gv.toString(), [get]: rv.toString() }, H: sec ? sec.H : null, secret: sec ? sec.secret : undefined,
      my: keys, maker: leads ? keys.pub : null, taker: null, recv, refund, st: {} };
    if (posted) s.nostr = { sk: N.newNostrKey() };
    s.offerCode = await S.encodeCode('offer', { v: S.PROTOCOL_VERSION, n: NET, id: s.id, g: giveChain, ab: s.amounts.btc, aq: s.amounts.btcq,
      ...(leads ? { h: s.H } : {}), mb: keys.pub.btc, mq: keys.pub.btcq, x: s.expires, r: rvNew, ...(notify ? { nn: notify } : {}), ...(s.nostr ? { p: 1, np: N.pubkeyOf(s.nostr.sk) } : { p: 0 }) });
    log(s, 'Offer created'); swaps.unshift(s); save();
    if (s.nostr) { await publishOffer(s, 'open'); log(s, 'Offer posted on the public board'); save(); listenForAccepts(); }
    openSwap(s.id);
  } catch (e) { err('new-err', e.message); }
};

// ---------- take an offer ----------
let pendingOffer = null;
$('b-take').onclick = () => { $('i-offer').value = ''; $('take-paste').hidden = false; $('take-offer').hidden = true; err('take-err'); show('take'); location.hash = 'take'; };
async function readOffer(text) {
  const o = await S.decodeCode(text, 'offer');
  S.checkOffer(o, now());
  if (o.n !== NET) throw new Error(`This offer is for ${o.n === 'testnet' ? 'the testnet' : 'mainnet'}. Open it at btcquantumproof.com/swap/${o.n === 'testnet' ? '?net=testnet' : ''}.`);
  if (o.x < now()) throw new Error('This offer has expired. Ask for a new one.');
  if (byId(o.id)) throw new Error('This offer is already in your swaps.');
  const st = board.get(o.id)?.info.status;
  if (st === 'cancelled') throw new Error('The maker cancelled this offer.');
  if (st === 'taken') throw new Error('Someone else has already taken this offer.');
  return o;
}
$('b-read').onclick = async () => {
  err('take-err');
  try { showOffer(await readOffer($('i-offer').value)); } catch (e) { err('take-err', e.message); }
};
function showOffer(o) {
  pendingOffer = o;
  const give = S.other(o.g), get = o.g; // the taker gives what the maker gets
  const amt = { btc: o.ab, btcq: o.aq };
  $('offer-summary').replaceChildren(
    h('div', { class: 'line' }, h('span', { class: 'muted' }, 'You send'), h('span', { class: 'big' }, fmt(amt[give], give))),
    h('div', { class: 'line' }, h('span', { class: 'muted' }, 'You receive'), h('span', { class: 'big ' + (get === 'btc' ? 'c-btc' : 'c-q') }, fmt(amt[get], get))),
    h('div', { class: 'line small' }, h('span', { class: 'muted' }, 'Rate'), h('span', {}, `1 ${UNIT.btcq} = ${(Number(o.ab) / Number(o.aq)).toFixed(8)} ${UNIT.btc}`)),
    h('div', { class: 'line small' }, h('span', { class: 'muted' }, 'Offer valid until'), h('span', {}, when(o.x))));
  $('t-recv-chain').textContent = `(${NAME[get]}, where you receive)`; $('t-refund-chain').textContent = `(${NAME[give]}, only used if the swap is cancelled)`;
  $('i-t-recv').placeholder = get === 'btc' ? (NET === 'testnet' ? 'tb1…' : 'bc1…') : QNET.hrp + '1z…';
  $('i-t-refund').placeholder = give === 'btc' ? (NET === 'testnet' ? 'tb1…' : 'bc1…') : QNET.hrp + '1z…';
  const bk = board.get(o.id), r1 = rs(o);
  const away = bk && seenAgo(bk) >= ONLINE_FOR;
  $('take-terms').textContent = S.makerLeads(o.g, o.r)
    ? (bk ? `${presence(bk)}. ` + (away ? `If you accept, the swap starts when they come back: they have ${Math.round((r1.leadLockBy || r1.acceptMaxAge) / 3600)} hours to lock, and you lose nothing while you wait. ` : '') : '') + `The other side locks first; you only lock after their ${UNIT[get]} are confirmed on chain. If the swap stops after you lock, your ${UNIT[give]} come back to your refund address after ${Math.round(r1.takerLock / 3600)} hours.`
    : (bk ? `${presence(bk)}. ` : '') + `You pay first: once the seller's page confirms your acceptance${away ? ' (when they come back, within ' + r1.acceptMaxAge / 3600 + ' hours; you lose nothing while you wait)' : ''}, you lock your ${UNIT[give]}. The seller locks their ${UNIT[get]} only after yours is confirmed, and you claim them after ${r1.confs[get]} confirmations. If the seller does not lock, your ${UNIT[give]} come back to your refund address after ${Math.round(r1.makerLock / 3600)} hours.`;
  err('take-err2'); $('take-paste').hidden = true; $('take-offer').hidden = false; show('take');
}
$('b-take-cancel').onclick = () => { pendingOffer = null; goHome(); };
$('b-accept').onclick = async () => {
  err('take-err2');
  try {
    const o = pendingOffer; if (!o) return;
    const st = board.get(o.id)?.info.status;
    if (st === 'cancelled') throw new Error('The maker cancelled this offer.');
    if (st === 'taken') throw new Error('Someone else has already taken this offer.');
    if (NET === 'mainnet' && !$('c-ack-take').checked) throw new Error('Read "Read before you swap" on the start page and tick the box to accept the risks.');
    if (o.x < now()) throw new Error('This offer has expired.');
    const give = S.other(o.g), get = o.g;
    const recv = $('i-t-recv').value.trim(), refund = $('i-t-refund').value.trim();
    if (!(await scriptFor(get, recv))) throw new Error(`Enter a valid ${NAME[get]} receive address.`);
    if (!(await scriptFor(give, refund))) throw new Error(`Enter a valid ${NAME[give]} refund address.`);
    const notify = readNpub('i-t-npub');
    const lead = !S.makerLeads(o.g, o.r); // we pay in BTC, hold the secret and lock first
    const keys = await S.newKeys(), t0 = now(), sec = lead ? await S.newSecret() : null, theirs = { btc: o.mb, btcq: o.mq };
    const s = { id: o.id, v: S.PROTOCOL_VERSION, rv: o.r || 1, net: NET, role: lead ? 'maker' : 'taker', creator: false, created: now(), expires: o.x,
      makerGives: lead ? give : o.g, amounts: { btc: o.ab, btcq: o.aq }, H: lead ? sec.H : o.h, secret: lead ? sec.secret : undefined,
      my: keys, maker: lead ? keys.pub : theirs, taker: lead ? theirs : keys.pub,
      t0, Tm: t0 + rs(o).makerLock, Tt: t0 + rs(o).takerLock, recv, refund, st: {} };
    s.acceptCode = await S.encodeCode('accept', { v: S.PROTOCOL_VERSION, id: s.id, t0, tb: keys.pub.btc, tq: keys.pub.btcq, ...(lead ? { h: s.H } : {}), ...(notify ? { tn: notify } : {}) });
    if (o.nn) { s.peerNpub = o.nn; notifyMakerAccepted(o, s).catch(() => {}); }
    log(s, 'Offer accepted'); swaps.unshift(s);
    if (o.p) { s.sentAccept = true; pool.publish(await N.signEvent(N.newNostrKey(), N.KIND, [['d', 'accept:' + s.id + ':' + Q.hex(Q.randomBytes(4))], ['t', TOPIC + '-accept'], ['o', s.id]], s.acceptCode)); log(s, 'Accept code sent to the maker over Nostr'); }
    save(); pendingOffer = null; openSwap(s.id);
  } catch (e) { err('take-err2', e.message); }
};

async function applyAccept(s, text) {
  const a = S.checkAccept(await S.decodeCode(text, 'accept'));
  if (a.id !== s.id) throw new Error('This accept code is for a different offer.');
  if (s.cancelled) throw new Error('You cancelled this offer.');
  if (a.t0 > now() + 600) throw new Error('This accept code is dated in the future. Check the clocks and ask for a new one.');
  if (now() - a.t0 > rs(s).acceptMaxAge) throw new Error('This accept code is too old to start safely. Create a new offer.');
  if (s.role === 'maker') s.taker = { btc: a.tb, btcq: a.tq };
  else { if (!a.h) throw new Error('This accept code has no secret hash.'); s.maker = { btc: a.tb, btcq: a.tq }; s.H = a.h; s.taker = s.my.pub; }
  if (a.tn) s.peerNpub = a.tn; s.t0 = a.t0; s.Tm = a.t0 + rs(s).makerLock; s.Tt = a.t0 + rs(s).takerLock;
  log(s, 'Accept code added'); save();
}

// ---------- watching the chains and acting ----------
const classify = async (spend, H) => spend ? ((await S.findPreimage(spend.witness, H)) ? 'claim' : 'refund') : null;
async function observe(s) {
  const C = await contractsOf(s); if (!C) return null;
  const mc = s.makerGives, tc = S.other(mc);
  const o = { C, tip: {}, err: null };
  const pick = (outs, amount) => outs.find(u => u.value >= amount) || outs[0] || null;
  for (const [side, chain] of [['maker', mc], ['taker', tc]]) {
    try {
      const outs = await chains[chain].outputsTo(C[side]);
      o.tip[chain] = o.tip[chain] || await chains[chain].tip();
      const lock = pick(outs, C[side].amount);
      if (lock) {
        lock.confs = lock.height ? o.tip[chain] - lock.height + 1 : 0;
        lock.enough = lock.value >= C[side].amount;
        // Bitcoin: before anyone acts on a lock, every server must report the same confirmed output
        const need = rs(s).confs[chain];
        if (chain === 'btc' && lock.confs >= need && !(await chains.btc.verify(lock, C[side], need).catch(() => false))) { lock.confs = need - 1; lock.unverified = true; }
        lock.spend = await chains[chain].spendOf(lock, C[side]);
        lock.spendKind = await classify(lock.spend, s.H);
        lock.others = outs.length - 1;
      }
      o[side] = lock; setConn(chain, true);
    } catch (e) { setConn(chain, false); o.err = e.message; throw e; }
  }
  return o;
}

async function act(s, o) {
  const C = o.C, mc = s.makerGives, tc = S.other(mc), st = s.st;
  const need = { btc: rs(s).confs.btc, btcq: rs(s).confs.btcq };
  const send = async (chain, label, build, minFeerate = 0) => {
    try {
      const feerate = Math.max(await chains[chain].feerate(label === 'claim'), minFeerate);
      const tx = await build(feerate);
      st[label] = { txid: tx.txid, raw: tx.raw, fee: tx.fee.toString(), value: tx.value.toString(), feerate, at: now() };
      await chains[chain].broadcast(tx.raw);
      log(s, `${label === 'claim' ? 'Claim' : 'Refund'} sent: ${tx.txid}`); st.lastError = null;
    } catch (e) {
      if (/non-final|locktime|Locktime requirement/i.test(e.message)) { st.lastError = null; return; } // not yet: retry later
      st.lastError = e.message; log(s, `Could not send the ${label}: ${e.message}`);
    }
  };
  const rebroadcast = async (chain, label) => { try { await chains[chain].broadcast(st[label].raw); } catch (e) {} };
  // a claim still unconfirmed after 20 minutes is replaced with one paying 1.5 times the fee rate
  const BUMP_AFTER = 20 * 60;
  const stuck = (lock, label) => st[label] && (!lock.spend || ourPending(lock, label)) && now() - (st[label].at || 0) > BUMP_AFTER;
  // our own spend of this contract seen on chain but not yet in a block (any version of it: the first one or a fee bump)
  const ourPending = (lock, label) => !!st[label] && !!lock.spend && !lock.spend.height && lock.spendKind === label;
  const pendingMine = (lock, label) => !lock.spend || ourPending(lock, label);
  if (s.role === 'maker') {
    const mine = o.maker, theirs = o.taker;
    // claim the taker's coins with the secret, while there is time left
    if (theirs && theirs.enough && theirs.confs >= need[tc] && pendingMine(theirs, 'claim') && mine && mine.confs >= need[mc]) {
      const to = await scriptFor(tc, s.recv);
      const claim = minF => send(tc, 'claim', f => S.spendContract(C.taker, theirs, Q.unhex(s.my.sk[tc]), to, f, 'claim', Q.unhex(s.secret)), minF);
      // the claim reveals the secret: send it (again) only before the cutoff, unless it is already on chain and
      // the secret is public anyway (then a fee bump only helps it confirm before the other side can refund)
      const mayReveal = now() < s.Tt - rs(s).makerClaimCutoff || !!theirs.spend;
      if (st.claim && stuck(theirs, 'claim')) { if (mayReveal) { log(s, 'Claim not confirmed yet: sending it again with a higher fee'); await claim(Math.ceil((st.claim.feerate || 1) * 1.5)); } }
      else if (st.claim) { if (mayReveal) await rebroadcast(tc, 'claim'); }
      else if (now() < s.Tt - rs(s).makerClaimCutoff) await claim(0);
    }
    // refund our own coins after our lock time
    if (mine && !mine.spend && now() > s.Tm) {
      if (st.refund) await rebroadcast(mc, 'refund');
      else if ((await chains[mc].medianTime()) > s.Tm) {
        await send(mc, 'refund', async f => S.spendContract(C.maker, mine, Q.unhex(s.my.sk[mc]), await scriptFor(mc, s.refund), f, 'refund'));
      }
    }
  } else {
    const mine = o.taker, theirs = o.maker;
    if (mine && mine.spendKind === 'claim' && !st.preimage) {
      const p = await S.findPreimage(mine.spend.witness, s.H);
      st.preimage = Q.hex(p); log(s, 'Secret revealed on chain');
    }
    if (st.preimage && theirs && pendingMine(theirs, 'claim')) {
      const claim = async minF => send(mc, 'claim', async f => S.spendContract(C.maker, theirs, Q.unhex(s.my.sk[mc]), await scriptFor(mc, s.recv), f, 'claim', Q.unhex(st.preimage)), minF);
      if (st.claim && stuck(theirs, 'claim')) { log(s, 'Claim not confirmed yet: sending it again with a higher fee'); await claim(Math.ceil((st.claim.feerate || 1) * 1.5)); }
      else if (st.claim) await rebroadcast(mc, 'claim');
      else await claim(0);
    }
    if (mine && !mine.spend && now() > s.Tt) {
      if (st.refund) await rebroadcast(tc, 'refund');
      else if ((await chains[tc].medianTime()) > s.Tt) {
        await send(tc, 'refund', async f => S.spendContract(C.taker, mine, Q.unhex(s.my.sk[tc]), await scriptFor(tc, s.refund), f, 'refund'));
      }
    }
  }
}

const DONE_CONFS = 2;
// phase of a swap from its observations: drives the status chip, the next step and the timeline
function phaseOf(s, o) {
  const mc = s.makerGives, tc = S.other(mc);
  if (s.cancelled && !s.taker) return 'cancelled';
  if (!s.taker) return s.expires < now() ? 'expired' : 'await-accept';
  if (!o) return 'loading';
  // cancelled before the maker locked: nothing to do (if coins were locked anyway, the normal phases continue, refunds included)
  const offerCancelled = s.cancelled || (!isCreator(s) && board.get(s.id)?.info.status === 'cancelled');
  if (offerCancelled && !o.maker) return 'cancelled';
  // the offer's maker started the swap with another acceptance
  const bk = !isCreator(s) && board.get(s.id);
  if (bk && bk.info.status === 'taken' && bk.info.tq && bk.info.tq !== s.my.pub.btcq && !o.maker) return 'taken-by-other';
  // we pay first for an offer we took: only once its maker's page has confirmed our acceptance
  if (!isCreator(s) && s.role === 'maker' && !o.maker && !s.st.acked) {
    if (bk && bk.info.status === 'taken' && bk.info.tq === s.my.pub.btcq) s.st.acked = now();
    else return now() - s.t0 > rs(s).acceptMaxAge ? 'expired' : 'await-ack';
  }
  const m = o.maker, t = o.taker, needM = rs(s).confs[mc], needT = rs(s).confs[tc];
  // our claim or refund is final only once it is in a block (and one more on top): until then the other side
  // could still replace it, so the page keeps watching it and bumps its fee
  const settled = (lock, chain) => lock.spend && lock.spend.height > 0 && (o.tip[chain] || 0) - lock.spend.height + 1 >= DONE_CONFS;
  if (s.role === 'maker' && t && t.spendKind === 'claim' && settled(t, tc)) return 'complete';
  if (s.role === 'taker' && m && m.spendKind === 'claim' && settled(m, mc)) return 'complete';
  const mine = s.role === 'maker' ? m : t;
  if (mine && mine.spendKind === 'refund') return settled(mine, s.role === 'maker' ? mc : tc) ? 'refunded' : 'refund-wait';
  if (!m) return now() > leadBy(s) ? 'expired' : 'await-maker-lock';
  // a first lock below the agreed amount stops the swap, unless the side that locks second accepted it,
  // or locked anyway (then the swap goes on for both pages)
  const accepted = s.role === 'taker' && s.st.acceptShort === m.txid;
  if (m.confs < needM || (!m.enough && !t && !accepted)) return 'maker-lock-confirming';
  if (!t) return now() > s.Tt - rs(s).takerLockCutoff ? 'taker-too-late' : 'await-taker-lock';
  if (t.confs < needT || !t.enough) return 'taker-lock-confirming';
  if (!t.spend) return now() > s.Tt ? 'refund-wait' : 'await-maker-claim';
  if (t.spendKind === 'refund') return 'refund-wait';
  return 'await-taker-claim';
}
const STATUS = {
  'await-accept': ['Waiting for a taker', ''], 'await-ack': ['Waiting for the seller', ''], 'expired': ['Expired', 'warn'], 'cancelled': ['Cancelled', 'warn'], 'taken-by-other': ['Taken by someone else', 'warn'], 'loading': ['Checking…', ''],
  'await-maker-lock': ['First lock', ''], 'maker-lock-confirming': ['Confirming', ''], 'await-taker-lock': ['Second lock', ''],
  'taker-too-late': ['Too late to lock', 'warn'], 'taker-lock-confirming': ['Confirming', ''], 'await-maker-claim': ['Claiming', ''],
  'await-taker-claim': ['Claiming', ''], 'complete': ['Complete', 'done'], 'refunded': ['Refunded', 'warn'], 'refund-wait': ['Refund pending', 'warn'],
};

// ---------- the swap view ----------
let current = null, obsCache = new Map();
function openSwap(id) { current = id; location.hash = 'swap=' + id; show('swap'); renderSwap(); pollOne(byId(id)); }

function pairLabel(s) {
  const g = myGives(s), r = myGets(s);
  return [h('span', { class: g === 'btc' ? 'c-btc' : 'c-q' }, fmt(s.amounts[g], g)), h('span', { class: 'to' }, '→'), h('span', { class: r === 'btc' ? 'c-btc' : 'c-q' }, fmt(s.amounts[r], r))];
}
function confBar(lock, need) {
  const n = Math.min(lock.confs, need);
  const left = Math.max(0, need - lock.confs) * 10;
  return h('div', {}, h('div', { class: 'small muted' }, (lock.confs ? `${Math.min(lock.confs, need)} of ${need} confirmations` : 'Seen, waiting for the first confirmation') + (left ? ` · about ${left < 60 ? left + ' min' : (left / 60).toFixed(1).replace(/\.0$/, '') + ' h'} left (blocks come about every 10 minutes, sometimes slower)` : '')),
    (() => { const bar = h('i'); bar.style.width = Math.max(4, n / need * 100) + '%'; return h('div', { class: 'progress' }, bar); })()); // CSSOM: the CSP blocks style attributes
}
function txLink(chain, txid, label) { return h('a', { href: chains[chain].txUrl(txid), target: '_blank', rel: 'noopener' }, label || txid.slice(0, 10) + '…' + txid.slice(-6)); }

function payBox(s, side, o) {
  const C = o.C[side], chain = C.chain, amount = C.amount;
  const uri = chain === 'btc' ? `bitcoin:${C.address.toUpperCase()}?amount=${Q.formatAmount(amount)}` : C.address.toUpperCase();
  const backedUp = s.st.backedUp;
  const box = h('div', {},
    h('div', { class: 'alert info' }, 'Before you lock coins, save a backup of this swap. It holds the keys that claim or refund them. If this browser loses its data, the backup is the only way to recover.'),
    h('div', { class: 'row' }, h('button', { class: backedUp ? 'ghost' : 'primary', onclick: () => { download(`btcq-swap-${s.id}.json`, backupOf([s])); s.st.backedUp = true; save(); renderSwap(); } }, backedUp ? 'Backup saved ✓ (download again)' : 'Download backup')));
  if (!backedUp) return box;
  box.append(h('div', { class: 'pay' }, qrImg(uri),
    h('div', { class: 'info' },
      h('div', {}, h('div', { class: 'small muted' }, 'Send exactly'), copyRow(Q.formatAmount(amount), 'Copy')),
      h('div', {}, h('div', { class: 'small muted' }, `to this ${NAME[chain]} contract address`), copyRow(C.address)),
      h('div', { class: 'small muted' }, `Pay from any ${NAME[chain]} wallet, in one payment. The network fee is on top: if your wallet or exchange takes the fee out of the amount, add it, or the contract receives less and the swap stops.`))));
  return box;
}

async function cancelOffer(s) {
  if (!confirm('Cancel this offer? It is removed from the order book, and you will not lock any coins for it.')) return;
  s.cancelled = true; log(s, 'Offer cancelled');
  if (acceptSubs.has(s.id)) { pool.unsubscribe(acceptSubs.get(s.id)); acceptSubs.delete(s.id); }
  if (s.nostr) await publishOffer(s, 'cancelled');
  s.phase = phaseOf(s, obsCache.get(s.id)); save(); renderSwap(); renderBoard();
}
function nextStep(s, phase, o) {
  const me = s.role, mc = s.makerGives, tc = S.other(mc), g = myGives(s), r = myGets(s);
  const card = (eyebrow, title, ...body) => [h('div', { class: 'eyebrow' }, eyebrow), h('h2', {}, title), ...body];
  const waiting = txt => h('p', { class: 'muted' }, h('span', { class: 'spinner' }), ' ', txt);
  const lockOf = side => o && o[side];
  switch (phase) {
    case 'await-accept': {
      const link = `${location.origin}${location.pathname}${NET === 'testnet' ? '?net=testnet' : ''}#o=${s.offerCode}`;
      const inp = h('textarea', { rows: 3, placeholder: 'Paste the accept code here', spellcheck: 'false' }), e = h('p', { class: 'err', hidden: true });
      return card('Step 1 · your offer', 'Send this offer to the other person',
        h('p', { class: 'muted' }, s.nostr ? 'Your offer is on the public board: when someone takes it, the swap starts here automatically. You can also share the link directly; it contains no secrets.' : 'Share the link by any private channel: Discord DM, Telegram, email. It contains no secrets.'),
        copyRow(link, 'Copy link'),
        h('h3', { class: 'mt22' }, 'Then paste their accept code'),
        inp, e,
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: async () => {
          e.hidden = true; try { await applyAccept(s, inp.value); renderSwap(); pollOne(s); } catch (x) { e.textContent = x.message; e.hidden = false; }
        } }, 'Continue')),
        h('p', { class: 'small muted' }, `The offer is valid until ${when(s.expires)}.`),
        h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => extendOffer(s, 3) }, 'Extend to 3 days from now'),
          h('button', { class: 'ghost', onclick: () => extendOffer(s, 7) }, 'Extend to 7 days'),
          h('button', { class: 'ghost danger', onclick: () => cancelOffer(s) }, 'Cancel offer')),
        h('p', { class: 'small muted' }, !s.nostr ? '' : s.role === 'maker'
          ? `While this page is open, the order book shows you as online. You do not need to stay: when someone takes the offer, you have ${Math.round((rs(s).leadLockBy || rs(s).acceptMaxAge) / 3600)} hours to lock.`
          : `While this page is open, the order book shows you as online. The buyer pays first: when someone takes the offer, their page waits for yours to confirm it (open this page within ${rs(s).acceptMaxAge / 3600} hour${rs(s).acceptMaxAge === 3600 ? "" : "s"}), then they lock their ${UNIT[s.makerGives]}. You lock your ${UNIT[S.other(s.makerGives)]} only after theirs is confirmed.`));
    }
    case 'await-ack': {
      const bk = board.get(s.id);
      return card('Step 2 · waiting', 'Accepted: waiting for the seller to confirm',
        h('p', { class: 'muted' }, `Your acceptance was sent over the offer board. ${bk ? presence(bk) + '. ' : ''}When their page confirms it, you lock your ${UNIT[s.makerGives]} first, and they lock their ${UNIT[S.other(s.makerGives)]} after yours is confirmed.`),
        waiting(`Waiting for the seller's page, until ${when(s.t0 + rs(s).acceptMaxAge)}. You have not locked anything and lose nothing while you wait.`));
    }
    case 'taken-by-other':
      return card('Not started', 'Someone else took this offer first', h('p', { class: 'muted' }, 'The offer\'s maker started the swap with another acceptance, so yours will not start. You did not lock anything and lose nothing. You can delete it from this browser.'));
    case 'cancelled':
      return card('Cancelled', 'This offer was cancelled', h('p', { class: 'muted' }, isCreator(s)
        ? 'It is off the order book and no coins were locked. You can delete it from this browser.'
        : 'The maker cancelled the offer before locking any coins, so nothing happened. You can delete it from this browser.'));
    case 'expired':
      return card('Expired', 'Nothing was locked', h('p', { class: 'muted' }, s.taker ? 'The first lock was not made in time, so the swap did not start. Nothing was locked. You can delete it.' : 'Nobody accepted this offer in time. You can delete it and create a new one.'));
    case 'loading': return card('Checking', 'Reading both chains…', waiting('Connecting to the Bitcoin and BTCQ servers.'));
    case 'await-maker-lock':
      if (me === 'maker') return card('Step 2 · lock your coins', `Lock ${fmt(s.amounts[mc], mc)}`,
        isCreator(s) ? null : h('div', { class: 'alert info' }, `The seller confirmed your acceptance. You lock first; they lock their ${fmt(s.amounts[tc], tc)} only after yours is confirmed. If they do not, your ${UNIT[mc]} come back after ${when(s.Tm)}.`),
        payBox(s, 'maker', o),
        h('p', { class: 'small muted' }, `Lock by ${when(leadBy(s))}: the other side must lock before ${when(s.Tt - rs(s).takerLockCutoff)}, and only after yours is confirmed.`),
        isCreator(s) ? h('div', { class: 'row' }, h('button', { class: 'ghost danger', onclick: () => cancelOffer(s) }, 'Cancel instead (before you pay)')) : null);
      if (isCreator(s)) return card('Step 2 · waiting', 'Your offer was taken: the buyer pays first',
        waiting(`Waiting for the buyer to lock ${fmt(s.amounts[mc], mc)}. They have until ${when(leadBy(s))}.`),
        h('p', { class: 'muted' }, `You lock your ${fmt(s.amounts[tc], tc)} only after theirs is confirmed. You have not locked anything and lose nothing if they do not pay.`));
      return card('Step 2 · waiting', s.sentAccept ? 'Accepted: waiting for the other side to lock' : 'Send your accept code to the other side',
        h('p', { class: 'muted' }, s.sentAccept ? 'Your acceptance was sent automatically over the offer board. If they do not react, you can also send them this code:' : 'Send this code back to the person who made the offer. Then they lock their coins first.'),
        copyRow(s.acceptCode), waiting(`Waiting for the other side to lock ${fmt(s.amounts[mc], mc)}. They have until ${when(leadBy(s))}; you lose nothing while you wait.`));
    case 'maker-lock-confirming': {
      const m = lockOf('maker');
      return card('Step 2 · confirming', me === 'maker' ? 'Your coins are locked' : 'The other side locked their coins',
        !m.enough ? h('div', { class: 'alert bad' }, `The locked amount (${fmt(m.value, mc)}) is less than agreed (${fmt(s.amounts[mc], mc)}), ${fmt((BigInt(s.amounts[mc]) - BigInt(m.value)).toString(), mc)} short. ${me === 'taker'
          ? 'Do not lock your coins, unless you accept the smaller amount below.'
          : `This usually happens when a wallet or exchange takes the network fee out of the amount. The other side can still accept the smaller amount, and then the swap continues. If they do not, your coins are refunded after ${when(s.Tm)}.`}`) : null,
        me === 'taker' && !m.enough && m.confs >= rs(s).confs[mc] && shortOk(s, m) ? h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => {
          if (!confirm(`Accept ${fmt(m.value, mc)} instead of ${fmt(s.amounts[mc], mc)}? You will receive ${fmt((BigInt(s.amounts[mc]) - BigInt(m.value)).toString(), mc)} less, and the swap continues: you lock your ${fmt(s.amounts[tc], tc)} next.`)) return;
          s.st.acceptShort = m.txid; log(s, `Accepted a lock of ${fmt(m.value, mc)} instead of ${fmt(s.amounts[mc], mc)}`); save(); renderSwap(); pollOne(s);
        } }, `Accept ${fmt(m.value, mc)} and continue`)) : null,
        confBar(m, rs(s).confs[mc]), h('p', { class: 'small' }, txLink(mc, m.txid, 'View transaction')),
        me === 'taker' ? h('p', { class: 'muted' }, `You will lock your ${UNIT[tc]} once it has ${rs(s).confs[mc]} confirmations.`) : h('p', { class: 'muted' }, 'Next, the other side locks. You can leave this page open, or come back later.'));
    }
    case 'await-taker-lock':
      if (me === 'taker') return card('Step 3 · lock your coins', `Lock ${fmt(s.amounts[tc], tc)}`,
        h('div', { class: 'alert info' }, `The other side's ${fmt(lockOf('maker').value, mc)} are locked and confirmed (`, txLink(mc, lockOf('maker').txid, 'view'), `). They can only take your coins after you have claimed theirs. Lock yours before ${when(s.Tt - rs(s).takerLockCutoff)}.`),
        payBox(s, 'taker', o));
      return card('Step 3 · waiting', 'Waiting for the other side to lock',
        waiting(`Waiting for ${fmt(s.amounts[tc], tc)} to arrive in their contract.`),
        h('p', { class: 'small muted' }, `If they do not lock by ${when(s.Tt - rs(s).takerLockCutoff)}, the swap stops and your coins come back after ${when(s.Tm)}.`));
    case 'taker-too-late':
      return card('Stopped', me === 'taker' ? 'Too late to lock' : 'The other side did not lock in time',
        h('p', { class: 'muted' }, me === 'taker' ? 'It is too late to lock safely, so do not send anything now.' : `Your ${UNIT[mc]} will be refunded automatically after ${when(s.Tm)} (keep this page open then, or come back).`));
    case 'taker-lock-confirming': {
      const t = lockOf('taker');
      return card('Step 3 · confirming', me === 'taker' ? 'Your coins are locked' : 'The other side locked their coins',
        !t.enough ? h('div', { class: 'alert bad' }, `The locked amount (${fmt(t.value, tc)}) is less than agreed (${fmt(s.amounts[tc], tc)}). It will not be claimed; it will be refunded.`) : null,
        confBar(t, rs(s).confs[tc]), h('p', { class: 'small' }, txLink(tc, t.txid, 'View transaction')),
        h('p', { class: 'muted' }, me === 'maker' ? `Once confirmed, this page claims your ${UNIT[tc]} automatically.` : 'Once confirmed, the other side claims your coins, which reveals the secret you need to claim theirs.'));
    }
    case 'await-maker-claim':
      if (me === 'maker') {
        if (s.st.lastError) return card('Step 4 · claim', 'Could not claim yet', h('div', { class: 'alert bad' }, s.st.lastError), waiting('Retrying…'));
        if (now() >= s.Tt - rs(s).makerClaimCutoff && !(lockOf('taker') && lockOf('taker').spend)) return card('Step 4 · stopped', 'Too late to claim safely',
          h('p', { class: 'muted' }, `Claiming now could let the other side refund and claim too. Your ${UNIT[mc]} will be refunded after ${when(s.Tm)}.`));
        return card('Step 4 · claiming', `Receiving ${fmt(s.amounts[tc], tc)}`, s.st.claim ? h('p', {}, 'Claim sent: ', txLink(tc, s.st.claim.txid)) : null, waiting('Claiming automatically. Keep this page open.'));
      }
      return card('Step 4 · waiting', 'Waiting for the other side to claim',
        waiting('When the other side claims your coins, the secret appears on chain and this page claims theirs for you.'),
        h('p', { class: 'small muted' }, `If they have not claimed by ${when(s.Tt)}, your ${UNIT[tc]} are refunded automatically.`));
    case 'await-taker-claim':
      if (me === 'taker') return card('Step 5 · claiming', `Receiving ${fmt(s.amounts[mc], mc)}`,
        s.st.lastError ? h('div', { class: 'alert bad' }, s.st.lastError) : null,
        s.st.claim ? h('p', {}, 'Claim sent: ', txLink(mc, (lockOf('maker') && lockOf('maker').spend || s.st.claim).txid)) : null,
        waiting(s.st.claim ? `Waiting for ${DONE_CONFS} confirmations; a claim still unconfirmed after 20 minutes is sent again with a higher fee. Keep this page open until ${when(s.Tm)} at the latest.` : `Claiming automatically. Claim before ${when(s.Tm)}; keep this page open.`));
      return card('Step 5 · almost done', 'Your claim is confirming',
        h('p', { class: 'muted' }, `Your claim was sent. Keep this page open until it has ${DONE_CONFS} confirmations: if it stays unconfirmed, this page sends it again with a higher fee. The other side now claims your ${UNIT[mc]} with the secret.`),
        lockOf('taker') && lockOf('taker').spend ? h('p', {}, txLink(tc, lockOf('taker').spend.txid, 'View your claim')) : null);
    case 'complete': {
      const c = s.st.claim;
      return card('Done', 'Swap complete',
        h('p', { class: 'muted' }, `You received ${fmt(s.amounts[r], r)} at ${s.recv}${c ? `, minus a network fee of ${fmt(c.fee, r)}` : ''}.`),
        c ? h('p', {}, txLink(r, c.txid, 'View your claim transaction')) : null);
    }
    case 'refunded': {
      const f = s.st.refund;
      return card('Refunded', 'Your coins came back',
        h('p', { class: 'muted' }, `The swap did not complete, so your ${UNIT[g]} were refunded to ${s.refund}.`), f ? h('p', {}, txLink(g, f.txid, 'View refund')) : null);
    }
    case 'refund-wait': {
      const T = me === 'maker' ? s.Tm : s.Tt;
      return card('Refund', 'The swap stopped: refund pending',
        s.st.lastError ? h('div', { class: 'alert bad' }, s.st.lastError) : null,
        h('p', { class: 'muted' }, now() < T ? `Your ${UNIT[g]} can be refunded after ${when(T)} (in ${dur(T - now())}). This page sends the refund automatically when it is open.` : 'Sending the refund as soon as the network allows it (lock times follow the chain\'s median block time, about an hour behind the clock)…'),
        s.st.refund ? h('p', {}, 'Refund sent: ', txLink(g, s.st.refund.txid)) : null);
    }
  }
  return card('', phase);
}

function timeline(s, phase, o) {
  const mc = s.makerGives, tc = S.other(mc), me = s.role;
  const who = role => (role === me ? 'You' : 'They');
  const m = o && o.maker, t = o && o.taker;
  const items = [
    { t: 'Offer accepted', d: s.taker ? 'Both sides agreed on the terms' : 'Waiting for the other side', done: !!s.taker },
    { t: `${who('maker')} lock ${fmt(s.amounts[mc], mc)}`, d: m ? (m.confs >= rs(s).confs[mc] ? 'Confirmed' : `${m.confs}/${rs(s).confs[mc]} confirmations`) : NAME[mc] + ' contract', done: m && m.confs >= rs(s).confs[mc], tx: m && [mc, m.txid] },
    { t: `${who('taker')} lock ${fmt(s.amounts[tc], tc)}`, d: t ? (t.confs >= rs(s).confs[tc] ? 'Confirmed' : `${t.confs}/${rs(s).confs[tc]} confirmations`) : NAME[tc] + ' contract', done: t && t.confs >= rs(s).confs[tc], tx: t && [tc, t.txid] },
    { t: `${who('maker')} claim ${UNIT[tc]}`, d: 'Reveals the secret', done: t && t.spendKind === 'claim', bad: t && t.spendKind === 'refund', tx: t && t.spend && [tc, t.spend.txid] },
    { t: `${who('taker')} claim ${UNIT[mc]}`, d: 'With the revealed secret', done: m && m.spendKind === 'claim', bad: m && m.spendKind === 'refund', tx: m && m.spend && [mc, m.spend.txid] },
  ];
  let active = items.findIndex(i => !i.done && !i.bad);
  if (phase === 'complete' || phase === 'refunded') active = -1;
  return items.map((i, n) => h('li', { class: i.done ? 'done' : i.bad ? 'bad' : n === active ? 'active' : '' },
    h('span', { class: 'dot' }, i.done ? '✓' : i.bad ? '↺' : ''), h('b', {}, i.t), h('span', {}, i.bad ? 'Refunded instead' : i.d),
    i.tx ? txLink(i.tx[0], i.tx[1]) : null));
}

function renderSwap() {
  const s = byId(current); if (!s) return goHome();
  const o = obsCache.get(s.id) || null;
  const phase = phaseOf(s, o);
  $('s-pair').replaceChildren(...pairLabel(s));
  const [label, cls] = STATUS[phase] || [phase, ''];
  $('s-status').textContent = label; $('s-status').className = 'status ' + cls;
  $('s-next').replaceChildren(...nextStep(s, phase, o).filter(Boolean));
  $('s-timeline').replaceChildren(...timeline(s, phase, o));
  const dl = [];
  if (s.taker) {
    const g = myGives(s);
    const myT = s.role === 'maker' ? s.Tm : s.Tt, theirT = s.role === 'maker' ? s.Tt : s.Tm;
    dl.push(h('div', {}, h('span', { class: 'muted' }, `Your ${UNIT[g]} refund opens`), h('span', {}, when(myT))));
    dl.push(h('div', {}, h('span', { class: 'muted' }, s.role === 'maker' ? 'You lock first, by' : 'They lock first, by'), h('span', {}, when(leadBy(s)))));
    dl.push(h('div', {}, h('span', { class: 'muted' }, s.role === 'maker' ? 'They must lock by' : 'You must lock by'), h('span', {}, when(s.Tt - rs(s).takerLockCutoff))));
    dl.push(h('div', {}, h('span', { class: 'muted' }, s.role === 'maker' ? 'You claim before' : 'They claim before'), h('span', {}, when(s.Tt - rs(s).makerClaimCutoff))));
    if (s.role === 'taker') dl.push(h('div', {}, h('span', { class: 'muted' }, 'You claim before'), h('span', {}, when(theirT))));
  }
  $('s-deadlines').replaceChildren(...dl);
  // details
  const C = o && o.C, d = [];
  d.push(h('h4', {}, 'Swap'), h('dl', { class: 'kv' },
    h('dt', {}, 'Your role'), h('dd', {}, (isCreator(s) ? 'You made the offer' : 'You took the offer') + (s.role === 'maker' ? '; you hold the secret and lock first' : '; you lock second')),
    h('dt', {}, 'Swap ID'), h('dd', { class: 'mono' }, s.id), h('dt', {}, 'Secret hash'), h('dd', { class: 'mono' }, s.H || 'set when the offer is taken'),
    h('dt', {}, 'Receive address'), h('dd', { class: 'mono' }, s.recv), h('dt', {}, 'Refund address'), h('dd', { class: 'mono' }, s.refund)));
  if (C) for (const side of ['maker', 'taker']) {
    const c = C[side];
    d.push(h('h4', {}, `${side === s.role ? 'Your' : 'Their'} contract on ${NAME[c.chain]} (${side === 'maker' ? 'first' : 'second'} lock)`), h('dl', { class: 'kv' },
      h('dt', {}, 'Address'), h('dd', { class: 'mono' }, h('a', { href: chains[c.chain].addrUrl(c.address), target: '_blank', rel: 'noopener' }, c.address)),
      h('dt', {}, 'Amount'), h('dd', {}, fmt(c.amount, c.chain)), h('dt', {}, 'Refund after'), h('dd', {}, `${when(c.T)} (${c.T})`),
      h('dt', {}, 'Script'), h('dd', { class: 'mono small' }, Q.hex(c.witnessScript))));
  }
  d.push(h('h4', {}, 'Activity'), h('div', { class: 'log' }, ...(s.log || []).slice().reverse().map(([t, m]) => h('div', {}, `${new Date(t * 1000).toLocaleString()}  ${m}`))));
  $('s-details').replaceChildren(...d);
}

// ---------- polling ----------
function setConn(chain, ok) { $('conn-' + chain).classList.toggle('on', ok); }
const busy = new Set();
async function pollOne(s) {
  if (!s || !s.taker || busy.has(s.id)) return;
  busy.add(s.id);
  try {
    const was = s.phase;
    let o = await observe(s);
    obsCache.set(s.id, o);
    const before = JSON.stringify(s.st);
    await act(s, o);
    s.phase = phaseOf(s, o);
    if (JSON.stringify(s.st) !== before) { o = await observe(s); obsCache.set(s.id, o); s.phase = phaseOf(s, o); }
    if (s.phase === 'complete' || s.phase === 'refunded') s.settledV = 2;
    s.updated = now(); save();
    if (s.phase !== was) { notifyHere(s); await notifyPeer(s); save(); }
  } catch (e) { console.warn('poll', s.id, e); }
  finally { busy.delete(s.id); if (current === s.id && !$('v-swap').hidden) renderSwap(); if (!$('v-home').hidden) renderHome(); }
}
const FINAL = new Set(['complete', 'refunded', 'expired']);
// swaps marked complete or refunded by an older version of this page (which did not wait for confirmations) are
// checked once more, and stay watched until their last transaction is confirmed
const isFinal = s => FINAL.has(s.phase) && (s.phase === 'expired' || s.settledV === 2);
async function pollAll() {
  for (const s of swaps) if (s.taker && !isFinal(s)) await pollOne(s);
  if (current && !$('v-swap').hidden) renderSwap();
}

// ---------- home ----------
function renderHome() {
  $('swaps-empty').hidden = swaps.length > 0;
  $('swaps').replaceChildren(...swaps.map(s => {
    const [label, cls] = STATUS[s.phase || (s.taker ? 'loading' : phaseOf(s, null))] || ['', ''];
    return h('tr', { onclick: () => openSwap(s.id) },
      h('td', {}, ...pairLabel(s)), h('td', { class: 'small muted' }, isCreator(s) ? 'You made it' : 'You took it'),
      h('td', { class: 'small muted' }, when(s.created)), h('td', { class: 'r' }, h('span', { class: 'status ' + cls }, label)));
  }));
}
function goHome() { current = null; history.replaceState(null, '', location.pathname + location.search); err('new-err'); setDirection(); renderHome(); renderBoard(); show('home'); }
document.querySelectorAll('.b-back').forEach(b => b.onclick = goHome);
$('home-link').onclick = e => { e.preventDefault(); goHome(); };
$('b-backup-all').onclick = () => download(`btcq-swaps-${NET}-${new Date().toISOString().slice(0, 10)}.json`, backupOf(swaps));
$('b-backup-one').onclick = () => { const s = byId(current); download(`btcq-swap-${s.id}.json`, backupOf([s])); s.st.backedUp = true; save(); };
$('b-delete').onclick = () => {
  const s = byId(current); if (!s) return;
  const active = s.taker && !FINAL.has(s.phase);
  if (!confirm(active ? 'This swap may still hold coins. Deleting it removes its keys from this browser: you could lose the coins unless you have a backup. Delete anyway?' : 'Delete this swap from this browser?')) return;
  if (s.nostr && !s.taker) publishOffer(s, 'cancelled');
  swaps = swaps.filter(x => x.id !== s.id); save(); goHome();
};
$('i-import').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const b = JSON.parse(await f.text());
    if (b.app !== 'btcq-swap' || !Array.isArray(b.swaps)) throw new Error('This is not a BTCQ swap backup.');
    if (b.net !== NET) throw new Error(`This backup is for ${b.net}. Open the swap page ${b.net === 'testnet' ? 'with ?net=testnet' : 'without ?net=testnet'}.`);
    let n = 0; for (const s of b.swaps) { if (!byId(s.id)) { swaps.unshift(s); n++; } else { const i = swaps.findIndex(x => x.id === s.id); if (!swaps[i].taker && s.taker) { swaps[i] = s; n++; } } }
    save(); renderHome(); toast(`${n} swap${n === 1 ? '' : 's'} restored`); pollAll();
  } catch (x) { alert(x.message); }
  e.target.value = '';
};


// ---------- public offer board (Nostr) ----------
async function publishOffer(s, status) {
  const give = isCreator(s) && s.role === 'taker' ? S.other(s.makerGives) : s.makerGives; // what the offer's maker gives
  pool.publish(await N.signEvent(s.nostr.sk, N.KIND, [['d', 'offer:' + s.id], ['t', TOPIC], ['expiration', String(s.expires)]],
    JSON.stringify({ code: s.offerCode, status, give, btc: s.amounts.btc, btcq: s.amounts.btcq, expires: s.expires,
      ...(status === 'taken' && s.taker ? { tq: acceptorKey(s) } : {}) })));
}
const board = new Map(); // offer id -> {e, o, info}
// While a maker's page is open, their open offers are re-published every few minutes: the time of the last
// one tells takers whether the maker is online now.
const HEARTBEAT_MS = 5 * 60 * 1000, ONLINE_FOR = 12 * 60;
async function heartbeat() {
  for (const s of swaps) if (isCreator(s) && s.nostr && !s.taker && !s.cancelled && s.expires > now()) await publishOffer(s, 'open');
}
const seenAgo = b => now() - b.e.created_at;
const presence = b => seenAgo(b) < ONLINE_FOR ? 'Maker online now' : `Maker offline, last seen ${dur(seenAgo(b))} ago`;
async function extendOffer(s, days) {
  const o = await S.decodeCode(s.offerCode, 'offer'); delete o.k;
  s.expires = o.x = Math.min(now() + days * 86400, now() + S.MAX_OFFER_TTL);
  s.offerCode = await S.encodeCode('offer', o);
  log(s, `Offer extended until ${when(s.expires)}`); save();
  if (s.nostr) await publishOffer(s, 'open');
  listenForAccepts(); renderSwap(); renderBoard();
}
async function onBoardEvent(e) {
  if (!(N.tag(e, 'd') || '').startsWith('offer:')) return;
  const id = N.tag(e, 'd').slice(6), prev = board.get(id);
  if (prev && prev.e.created_at >= e.created_at) return;
  let info, o; try { info = JSON.parse(e.content); o = S.checkOffer(await S.decodeCode(info.code, 'offer'), now()); } catch (x) { return; }
  if (!['open', 'taken', 'cancelled'].includes(info.status)) return;
  if (o.id !== id || o.n !== NET || o.p !== 1) return;
  // only the maker's key may publish or change an offer: it is named in the signed offer code. Offers made before
  // that (no key in the code, all expiring by 23 Dec 2026, 10:00 UTC) stay bound to the first key seen for them.
  if (o.np ? e.pubkey !== o.np : (o.x > 1798020000 || (prev && prev.e.pubkey !== e.pubkey))) return;
  board.set(id, { e, id, info: { status: info.status, code: info.code, give: o.g, btc: o.ab, btcq: o.aq, expires: o.x,
    tq: typeof info.tq === 'string' && /^[0-9a-f]{64}$/.test(info.tq) ? info.tq : null } }); renderBoard();
  const mine = byId(id);
  if (mine && !isCreator(mine)) { if (mine.role === 'maker' && mine.taker && !mine.st.acked) pollOne(mine); else if (current === id && !$('v-swap').hidden) renderSwap(); }
  // the offer on screen was cancelled or taken meanwhile
  if (pendingOffer && pendingOffer.id === id && info.status !== 'open' && !$('v-take').hidden)
    err('take-err2', info.status === 'cancelled' ? 'The maker cancelled this offer.' : 'Someone else has already taken this offer.');
}
const bookRows = () => [...board.values()].filter(b => b.info.status === 'open' && b.info.expires > now());
async function takeFromBook(b) {
  try { const o = await readOffer(b.info.code); if (o.id !== b.id) throw new Error('Inconsistent offer.'); showOffer(o); } catch (x) { alert(x.message); }
}
function renderBoard() {
  const rows = bookRows(), rate = b => Number(b.info.btc) / Number(b.info.btcq);
  // asks: makers give BTCQ (you buy BTCQ); bids: makers give BTC (you sell BTCQ)
  const asks = rows.filter(b => b.info.give === 'btcq').sort((a, b) => rate(b) - rate(a)).slice(-25);
  const bids = rows.filter(b => b.info.give === 'btc').sort((a, b) => rate(b) - rate(a)).slice(0, 25);
  const max = Math.max(1, ...rows.map(b => Number(b.info.btcq)));
  const line = (b, side) => {
    const mine = byId(b.id);
    const on = seenAgo(b) < ONLINE_FOR;
    const r = h('div', { class: 'orow ' + side + (on ? '' : ' off'), title: `${presence(b)} · expires in ${dur(b.info.expires - now())}`, onclick: mine ? null : () => takeFromBook(b) },
      h('span', { class: 'px' }, h('i', { class: 'pres' + (on ? ' on' : '') }), rate(b).toFixed(8)), h('span', {}, Q.formatAmount(BigInt(b.info.btcq))), h('span', { class: 'muted' }, Q.formatAmount(BigInt(b.info.btc))),
      mine ? h('span', { class: 'tag' }, isCreator(mine) ? 'yours' : 'taken') : h('button', { class: 'small ' + side }, side === 'ask' ? 'Buy' : 'Sell'));
    r.style.setProperty('--d', (Number(b.info.btcq) / max * 100).toFixed(1) + '%');
    return r;
  };
  $('asks').replaceChildren(...asks.map(b => line(b, 'ask')));
  $('bids').replaceChildren(...bids.map(b => line(b, 'bid')));
  $('board-empty').hidden = rows.length > 0; $('spread').hidden = rows.length === 0;
  $('st-offers').textContent = rows.length;
  updateBest();
}
// makers: apply the first valid accept code that arrives for an open offer of ours
const acceptSubs = new Map();
function listenForAccepts() {
  for (const s of swaps) {
    if (!isCreator(s) || s.taker || s.cancelled || !s.nostr || s.expires < now() || acceptSubs.has(s.id)) continue;
    acceptSubs.set(s.id, pool.subscribe([{ kinds: [N.KIND], '#t': [TOPIC + '-accept'], '#o': [s.id], since: s.created - 60 }], async e => {
      const x = byId(s.id); if (!x || x.taker || x.cancelled) return;
      try {
        await applyAccept(x, e.content); log(x, 'Accepted over the offer board');
        await publishOffer(x, 'taken'); save();
        pool.unsubscribe(acceptSubs.get(s.id)); acceptSubs.delete(s.id);
        if (current === x.id) renderSwap(); pollOne(x); renderHome();
      } catch (err) { log(x, 'Ignored an accept code: ' + err.message); save(); }
    }));
  }
}
pool.onStatus = (n, total) => { $('board-status').textContent = n ? 'Live' : 'Connecting…'; $('board-status').classList.toggle('live', n > 0); $('st-relays').textContent = `${n}/${total}`; };
async function updateTips() {
  for (const c of ['btc', 'btcq']) {
    try { const t = await chains[c].tip(); $('st-' + c).textContent = t.toLocaleString('en-US'); setConn(c, true); } catch (e) { setConn(c, false); }
  }
}

// ---------- notifications ----------
// (A) this browser: a system notification, a sound and the tab title, when a swap needs you or is done.
const NOTIFY_KEY = 'btcq-swap-notify';
let notifyOn = (() => { try { return localStorage.getItem(NOTIFY_KEY) === '1' && 'Notification' in window && Notification.permission === 'granted'; } catch (e) { return false; } })();
let audio = null;
function showNotifyButton() { $('b-notify').textContent = 'Browser notifications: ' + (notifyOn ? 'on' : 'off'); $('b-notify').classList.toggle('on', notifyOn); }
$('b-notify').onclick = async () => {
  if (!('Notification' in window)) return alert('This browser does not support notifications. Use the Nostr option instead.');
  if (notifyOn) { notifyOn = false; try { localStorage.setItem(NOTIFY_KEY, '0'); } catch (e) {} return showNotifyButton(); }
  const p = await Notification.requestPermission();
  if (p !== 'granted') return alert('Notifications are blocked for this site. Allow them in the browser\'s site settings, then try again.');
  notifyOn = true; try { localStorage.setItem(NOTIFY_KEY, '1'); } catch (e) {}
  try { audio = audio || new AudioContext(); } catch (e) {}
  showNotifyButton(); localAlert('Notifications are on', 'You will be notified here when a swap needs you.');
};
const HERE = {
  maker: { 'await-maker-lock': [s => isCreator(s) ? 'Your offer was accepted' : 'The seller confirmed: lock your coins', s => `Lock your ${fmt(s.amounts[s.makerGives], s.makerGives)} before ${when(leadBy(s))}.`],
           'await-maker-claim': ['The other side locked their coins', () => 'Keep the swap page open: your claim is sent automatically.'],
           'complete': ['Swap complete', s => `You received ${fmt(s.amounts[myGets(s)], myGets(s))}.`],
           'refunded': ['Swap refunded', () => 'Your coins came back to your refund address.'] },
  taker: { 'await-maker-lock': [() => 'Your offer was accepted', s => isCreator(s) ? `The buyer pays first: they have until ${when(leadBy(s))} to lock. You lock after theirs is confirmed.` : null],
           'await-taker-lock': ['Time to lock your coins', s => `The other side's coins are confirmed. Lock yours before ${when(s.Tt - rs(s).takerLockCutoff)}.`],
           'await-taker-claim': ['The other side claimed: claiming yours', () => 'Keep the swap page open: your claim is sent automatically.'],
           'complete': ['Swap complete', s => `You received ${fmt(s.amounts[myGets(s)], myGets(s))}.`],
           'taken-by-other': ['Offer taken by someone else', () => 'Your acceptance will not start. You did not lock anything.'],
           'cancelled': ['Offer cancelled', () => 'The offer was cancelled before anything was locked.'],
           'refunded': ['Swap refunded', () => 'Your coins came back to your refund address.'] },
};
let flash = null;
function localAlert(title, body, tag) {
  try { new Notification(title, { body, tag, icon: '../favicon.svg' }); } catch (e) {}
  try { if (audio) { audio.resume(); const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.08, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.5); o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.5); } } catch (e) {}
  if (document.hidden && !flash) { const t0 = document.title; let i = 0; flash = setInterval(() => { document.title = i++ % 2 ? t0 : '(!) ' + title; }, 1000);
    const stop = () => { clearInterval(flash); flash = null; document.title = t0; document.removeEventListener('visibilitychange', stop); }; document.addEventListener('visibilitychange', stop); }
}
function notifyHere(s) {
  const m = HERE[s.role][s.phase]; if (!m || !notifyOn || s.notifiedHere === s.phase) return;
  const body = m[1](s); if (body === null) return;
  s.notifiedHere = s.phase; localAlert(typeof m[0] === 'function' ? m[0](s) : m[0], body, s.id + s.phase);
}
// (B) the other person's Nostr account, if they gave one: an encrypted direct message, sent once per step,
// by the page of whoever just moved the swap forward. Only the recipient can read it.
const SWAP_URL = 'https://btcquantumproof.com/swap/' + (NET === 'testnet' ? '?net=testnet' : '');
const PEER = {
  maker: { 'await-taker-lock': s => `BTCQ Swap: the other side's ${fmt(s.amounts[s.makerGives], s.makerGives)} are locked and confirmed. Lock your ${fmt(s.amounts[S.other(s.makerGives)], S.other(s.makerGives))} before ${new Date((s.Tt - rs(s).takerLockCutoff) * 1000).toUTCString()}.`,
           'await-taker-claim': s => `BTCQ Swap: the other side claimed, so the secret is on chain. Open the swap page to claim your ${fmt(s.amounts[s.makerGives], s.makerGives)}; it is claimed automatically while the page is open.` },
  taker: { 'await-maker-lock': s => isCreator(s) ? `BTCQ Swap: the seller confirmed your acceptance. Lock your ${fmt(s.amounts[s.makerGives], s.makerGives)} before ${new Date(leadBy(s) * 1000).toUTCString()}; they lock theirs after yours is confirmed.` : null,
           'await-maker-claim': s => `BTCQ Swap: the other side locked ${fmt(s.amounts[S.other(s.makerGives)], S.other(s.makerGives))} and it is confirmed. Open the swap page so it can claim them before ${new Date((s.Tt - rs(s).makerClaimCutoff) * 1000).toUTCString()}.` },
};
async function notifyPeer(s) {
  const f = PEER[s.role][s.phase]; if (!f || !s.peerNpub) return;
  s.dm = s.dm || {}; if (s.dm[s.phase]) return;
  const text = f(s); if (!text) return;
  s.dm[s.phase] = now();
  pool.publish(await N.directMessage(s.peerNpub, `${text}\nOpen it in the browser where you made the swap: ${SWAP_URL}\nThis is an automatic message from the swap page of the person you are swapping with.`));
}
async function notifyMakerAccepted(o, s) {
  if (!o.nn) return;
  const g = o.g, r = S.other(g);
  pool.publish(await N.directMessage(o.nn, `BTCQ Swap: your offer (${fmt(o.g === 'btc' ? o.ab : o.aq, g)} for ${fmt(r === 'btc' ? o.ab : o.aq, r)}) was accepted. ${S.makerLeads(o.g, o.r) ? `Open the swap page and lock your coins before ${new Date(leadBy(s) * 1000).toUTCString()}.` : `The buyer pays first: open the swap page before ${new Date((s.t0 + rs(o).acceptMaxAge) * 1000).toUTCString()} so it can confirm the acceptance; you lock after their coins are confirmed.`}\nOpen it in the browser where you made the offer: ${SWAP_URL}\nThis is an automatic message from the taker's swap page.`));
}

// ---------- start ----------
async function route() {
  const hash = location.hash.slice(1);
  if (hash.startsWith('o=')) { $('i-offer').value = hash; $('take-paste').hidden = false; $('take-offer').hidden = true; try { showOffer(await readOffer(hash)); } catch (e) { show('take'); err('take-err', e.message); } return; }
  if (hash.startsWith('swap=') && byId(hash.slice(5))) { openSwap(hash.slice(5)); return; }
  if (hash === 'take') { show('take'); return; }
  goHome();
}
async function init() {
  $('net').textContent = NET; if (NET === 'testnet') $('net').classList.add('test');
  if (NET === 'testnet') { $('a-wallet').href = '../wallet/?net=testnet'; $('a-explorer').href = 'https://testnet.btcquantumproof.com/'; }
  $('a-net-switch').textContent = NET === 'testnet' ? 'Mainnet' : 'Testnet'; $('a-net-switch').href = NET === 'testnet' ? './' : '?net=testnet';
  await Promise.all([Q.loadMLDSA('../wallet/mldsa65.wasm'), B.loadSecp('secp256k1.wasm')]);
  load(); await route();
  window.addEventListener('hashchange', () => { if (location.hash.slice(1).startsWith('o=')) route(); });
  updateTips(); setInterval(updateTips, 60000); showNotifyButton();
  pool.subscribe([{ kinds: [N.KIND], '#t': [TOPIC], since: now() - S.MAX_OFFER_TTL }], onBoardEvent);
  heartbeat(); setInterval(heartbeat, HEARTBEAT_MS);
  listenForAccepts(); setInterval(() => { listenForAccepts(); renderBoard(); }, 30000);
  pollAll(); setInterval(pollAll, POLL_MS);
  setInterval(() => { if (current && !$('v-swap').hidden) renderSwap(); }, 30000);
}
init().catch(e => { $('v-loading').querySelector('p').textContent = 'Could not start: ' + e.message; });
