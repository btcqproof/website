// BTCQ web wallet UI. MIT licence.
import * as B from './btcq.js';
// Refuse to run inside a frame on another site (clickjacking): the page then shows only a link to itself.
if (window.top !== window.self) {
  document.documentElement.innerHTML = '';
  const a = document.createElement('a'); a.href = location.href; a.target = '_top'; a.textContent = 'Open this page directly';
  document.body ? document.body.append(a) : document.documentElement.append(a);
  throw new Error('framed');
}

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const net = params.get('net') === 'testnet' ? B.NETWORKS.testnet : B.NETWORKS.mainnet;
const STORE = 'btcq-webwallet-' + net.name;
const LOCK_MS = 15 * 60 * 1000;

let WORDS = [], OLD = [];
let pending = null;          // {mnemonic, passphrase} during create/restore
let wallet = null;           // unlocked Wallet
let client = null;
let state = { height: 0, utxos: [], history: [], used: [0, 0], addrs: new Map(), recv: null };
let lockTimer = null, syncing = false, resyncWanted = false;

// ---------- views ----------
function show(view) {
  document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== 'v-' + view);
  window.scrollTo(0, 0);
}
function err(id, msg) { const e = $(id); e.textContent = msg || ''; e.hidden = !msg; }
function tab(name) {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(t => t.hidden = t.id !== 't-' + name);
}
function setConn(on, text) { $('conn').classList.toggle('on', on); $('conn').lastElementChild.textContent = text; }
function busy(btn, on, label) { btn.disabled = on; if (label) btn.textContent = label; }

// ---------- start ----------
async function init() {
  $('net').textContent = net.name;
  if (net.name === 'testnet') $('net').classList.add('test');
  $('server').textContent = net.server;
  $('a-explorer').href = net.explorer;
  [WORDS, OLD] = await Promise.all([fetch('english.json').then(r => r.json()), fetch('old_words.json').then(r => r.json()),
                                    B.loadMLDSA('mldsa65.wasm')]);
  show(localStorage.getItem(STORE) ? 'unlock' : 'start');
  if (localStorage.getItem(STORE)) $('i-unlock').focus();
}

$('b-create').onclick = async () => {
  const m = await B.makeSeed(WORDS, OLD);
  pending = { mnemonic: m, passphrase: '' };
  $('seedwords').replaceChildren(...m.split(' ').map(w => Object.assign(document.createElement('li'), { textContent: w })));
  $('c-written').checked = false; $('b-seed-next').disabled = true;
  show('seed');
};
$('c-written').onchange = e => $('b-seed-next').disabled = !e.target.checked;
let confirmIdx = [];
$('b-seed-next').onclick = () => {
  const idx = new Set(); while (idx.size < 3) idx.add(Math.floor(Math.random() * 12));
  confirmIdx = [...idx].sort((a, b) => a - b);
  $('confirmfields').replaceChildren(...confirmIdx.map(i => {
    const l = document.createElement('label'); l.textContent = 'Word ' + (i + 1);
    const inp = document.createElement('input'); inp.autocomplete = 'off'; inp.spellcheck = false; inp.autocapitalize = 'off'; inp.dataset.i = i;
    l.append(inp); return l;
  }));
  err('confirm-err'); show('confirm');
  $('confirmfields').querySelector('input').focus();
};
$('b-confirm-back').onclick = () => show('seed');
$('b-confirm').onclick = () => {
  const words = pending.mnemonic.split(' ');
  const ok = [...$('confirmfields').querySelectorAll('input')].every(i => i.value.trim().toLowerCase() === words[+i.dataset.i]);
  if (!ok) return err('confirm-err', 'These words do not match. Check what you wrote down.');
  goPassword();
};
$('b-restore').onclick = () => { $('i-seed').value = ''; $('i-pass').value = ''; err('restore-err'); show('restore'); $('i-seed').focus(); };
$('b-restore-next').onclick = async () => {
  const m = B.normalizeText($('i-seed').value);
  const t = await B.seedType(m, OLD);
  if (t === 'old') return err('restore-err', 'This is an old Electrum seed. BTCQ wallets use the newer 12-word seeds.');
  if (t === '2fa') return err('restore-err', 'Two-factor seeds are not supported.');
  if (t !== 'segwit' && t !== 'standard') {
    const bad = m.split(' ').filter(w => !WORDS.includes(w));
    return err('restore-err', bad.length ? 'Unknown words: ' + bad.slice(0, 4).join(', ') : 'This is not a valid Electrum-BTCQ seed. Check the words and their order.');
  }
  pending = { mnemonic: m, passphrase: $('i-pass').value };
  goPassword();
};
document.querySelectorAll('.b-cancel').forEach(b => b.onclick = () => { pending = null; show(localStorage.getItem(STORE) ? 'unlock' : 'start'); });

function goPassword() { $('i-pw1').value = $('i-pw2').value = ''; err('pw-err'); show('password'); $('i-pw1').focus(); }
$('b-pw').onclick = async () => {
  const a = $('i-pw1').value, b = $('i-pw2').value;
  if (a.length < 8) return err('pw-err', 'Use at least 8 characters.');
  if (a !== b) return err('pw-err', 'The passwords do not match.');
  busy($('b-pw'), true, 'Creating…');
  try {
    const box = await B.encryptJSON(pending, a);
    localStorage.setItem(STORE, JSON.stringify(box));
    await openWallet(pending);
    pending = null;
  } catch (e) { err('pw-err', e.message); }
  busy($('b-pw'), false, 'Create wallet');
};

// ---------- unlock / lock ----------
async function unlockWith(pw) { return B.decryptJSON(JSON.parse(localStorage.getItem(STORE)), pw); }
$('b-unlock').onclick = async () => {
  busy($('b-unlock'), true, 'Opening…'); err('unlock-err');
  try { await openWallet(await unlockWith($('i-unlock').value)); $('i-unlock').value = ''; }
  catch (e) { err('unlock-err', e.message); }
  busy($('b-unlock'), false, 'Open');
};
$('i-unlock').onkeydown = e => { if (e.key === 'Enter') $('b-unlock').click(); };
$('a-forget').onclick = e => { e.preventDefault(); forget(); };
$('b-forget').onclick = forget;
function forget() {
  if (!confirm('Remove this wallet from the browser? You can only get it back with your 12 words.')) return;
  localStorage.removeItem(STORE); lock(); show('start');
}
$('b-lock').onclick = () => lock();
function lock() {
  wallet = null; if (client) { client.onClose = null; client.close(); client = null; }
  state = { height: 0, utxos: [], history: [], used: [0, 0], addrs: new Map(), recv: null };
  $('showseed').hidden = true; $('showseed').replaceChildren();
  setConn(false, 'connects when a wallet is open');
  if (localStorage.getItem(STORE)) show('unlock');
}
function touch() {
  clearTimeout(lockTimer);
  if (wallet) lockTimer = setTimeout(lock, LOCK_MS);
}
['click', 'keydown'].forEach(ev => document.addEventListener(ev, touch, { passive: true }));

async function openWallet(secret) {
  wallet = await B.Wallet.fromMnemonic(secret.mnemonic, secret.passphrase, net);
  show('wallet'); tab('receive'); touch();
  await connect();
}

// ---------- server ----------
async function connect() {
  setConn(false, 'connecting…');
  try {
    client = await new B.Client(net.server).connect();
  } catch (e) { setConn(false, 'offline'); setTimeout(() => wallet && !client && connect(), 5000); client = null; return; }
  setConn(true, 'online');
  client.onClose = () => { client = null; setConn(false, 'offline'); if (wallet) setTimeout(() => wallet && !client && connect(), 3000); };
  client.onNotify = (method, p) => {
    if (method === 'blockchain.headers.subscribe') { state.height = p[0].height; $('height').textContent = state.height; }
    sync();
  };
  const tip = await client.req('blockchain.headers.subscribe');
  state.height = tip.height; $('height').textContent = tip.height;
  try {
    const relay = await client.req('blockchain.relayfee'), est = await client.req('blockchain.estimatefee', [2]);
    state.feeEst = Math.max(1, Math.ceil(Math.max(relay, est) * 1e5)); $('i-fee').value = state.feeEst;
  } catch (e) {}
  await sync();
}

const txCache = new Map();
async function getTx(txid) {
  if (!txCache.has(txid)) txCache.set(txid, B.parseTx(B.unhex(await client.req('blockchain.transaction.get', [txid]))));
  return txCache.get(txid);
}

async function sync() {
  if (!client || !wallet) return;
  if (syncing) { resyncWanted = true; return; }
  syncing = true; $('syncstate').textContent = 'syncing…';
  try {
    const w = wallet, utxos = [], hist = new Map(), used = [0, 0], mine = new Map();
    for (const chain of [0, 1]) {
      let gap = 0;
      for (let i = 0; gap < B.GAP_LIMIT; i++) {
        const k = await w.key(chain, i);
        mine.set(B.hex(k.script), k);
        if (!state.addrs.has(k.scripthash)) {
          state.addrs.set(k.scripthash, null);
          client.req('blockchain.scripthash.subscribe', [k.scripthash]).catch(() => {});
        }
        const h = await client.req('blockchain.scripthash.get_history', [k.scripthash]);
        if (!h.length) { gap++; continue; }
        gap = 0; used[chain] = i + 1;
        for (const t of h) hist.set(t.tx_hash, t.height);
        for (const u of await client.req('blockchain.scripthash.listunspent', [k.scripthash]))
          utxos.push({ txid: u.tx_hash, vout: u.tx_pos, value: BigInt(u.value), height: u.height, chain, index: i, script: k.script });
      }
    }
    if (wallet !== w) return;
    // history: value change of the wallet per transaction
    const rows = [];
    for (const [txid, height] of hist) {
      const tx = await getTx(txid);
      let delta = 0n;
      for (const o of tx.vout) if (mine.has(B.hex(o.script))) delta += o.value;
      for (const i of tx.vin) {
        if (/^0{64}$/.test(i.txid)) continue;
        const prev = await getTx(i.txid), o = prev.vout[i.vout];
        if (o && mine.has(B.hex(o.script))) delta -= o.value;
      }
      rows.push({ txid, height, delta });
    }
    rows.sort((a, b) => (a.height <= 0 ? 1e12 : a.height) - (b.height <= 0 ? 1e12 : b.height) || 0).reverse();
    state.utxos = utxos; state.history = rows; state.used = used;
    state.recv = await w.key(0, used[0]);
    render();
  } catch (e) {
    console.error(e);
  } finally {
    syncing = false; $('syncstate').textContent = '';
    if (resyncWanted) { resyncWanted = false; sync(); }
  }
}

function render() {
  const conf = state.utxos.filter(u => u.height > 0).reduce((s, u) => s + u.value, 0n);
  const unconf = state.utxos.filter(u => u.height <= 0).reduce((s, u) => s + u.value, 0n);
  $('bal').textContent = B.formatAmount(conf + unconf);
  $('bal-unconf').textContent = unconf ? B.formatAmount(unconf) + ' BTCQ unconfirmed' : '';
  const a = state.recv.address;
  if ($('addr').textContent !== a) {
    $('addr').textContent = a;
    $('a-addr').href = net.explorer + '/address/' + a;
    const qr = qrcode(0, 'M'); qr.addData(a.toUpperCase(), 'Alphanumeric'); qr.make();
    const img = new Image(); img.src = qr.createDataURL(4, 0); img.alt = 'QR code of ' + a;
    $('qr').replaceChildren(img);
  }
  $('hist-empty').hidden = state.history.length > 0;
  $('hist').replaceChildren(...state.history.map(r => {
    const tr = document.createElement('tr');
    const when = document.createElement('td'); when.className = 'small muted';
    when.textContent = r.height > 0 ? 'block ' + r.height : 'unconfirmed';
    const id = document.createElement('td'); const l = document.createElement('a');
    l.href = net.explorer + '/tx/' + r.txid; l.target = '_blank'; l.rel = 'noopener'; l.className = 'mono small';
    l.textContent = r.txid.slice(0, 12) + '…' + r.txid.slice(-6); id.append(l);
    const amt = document.createElement('td'); amt.className = 'amt ' + (r.delta >= 0n ? 'in' : 'out');
    amt.textContent = (r.delta >= 0n ? '+' : '') + B.formatAmount(r.delta);
    tr.append(when, id, amt); return tr;
  }));
}

// ---------- receive ----------
$('b-copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('addr').textContent); $('b-copy').textContent = 'Copied'; }
  catch (e) { $('b-copy').textContent = 'Select and copy'; }
  setTimeout(() => $('b-copy').textContent = 'Copy address', 1500);
};

// ---------- send ----------
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => tab(b.dataset.tab));
let draft = null;
function readSend(max) {
  const to = $('i-to').value.trim();
  const script = B.scriptForAddress(to, net);
  if (!script) {
    if (B.decodeAddress(to, net.hrp) === null && /^(t?btcq|bc|tb)1q/i.test(to)) throw new Error('That is not a post-quantum address. BTCQ only sends to btcq1z… (or btcq1r…) addresses.');
    throw new Error(net.name === 'mainnet' ? 'Enter a BTCQ address starting with btcq1z…' : 'Enter a testnet address starting with tbtcq1z…');
  }
  const feerate = Number($('i-fee').value);
  if (!(feerate >= 1 && feerate <= 1000)) throw new Error('Fee rate must be between 1 and 1000 sat/vB.');
  if (max) return { to, script, feerate };
  const value = B.parseAmount($('i-amt').value);
  if (value < 4203n) throw new Error('The amount is too small (minimum 0.00004203 BTCQ).');
  return { to, script, value, feerate };
}
$('b-max').onclick = () => {
  err('send-err');
  try {
    const { script, feerate } = readSend(true);
    const total = state.utxos.reduce((s, u) => s + u.value, 0n);
    const fee = BigInt(Math.ceil(B.estimateVsize(state.utxos.length, [script]) * feerate));
    if (total <= fee) throw new Error('Not enough funds to pay the fee.');
    $('i-amt').value = B.formatAmount(total - fee);
  } catch (e) { err('send-err', e.message); }
};
$('b-review').onclick = async () => {
  err('send-err'); $('send-ok').hidden = true; $('review').hidden = true;
  try {
    if (!client) throw new Error('Not connected to the server.');
    const s = readSend(false);
    // dry run with the real coin selection to show the exact fee
    const total = state.utxos.reduce((a, u) => a + u.value, 0n);
    if (s.value > total) throw new Error('You have ' + B.formatAmount(total) + ' BTCQ.');
    draft = s;
    const est = await B.buildTx(wallet, state.utxos, [{ script: s.script, value: s.value }], await wallet.key(1, state.used[1]), s.feerate, state.height);
    draft.fee = est.fee;
    $('r-to').textContent = s.to; $('r-amt').textContent = B.formatAmount(s.value);
    $('r-fee').textContent = B.formatAmount(est.fee); $('r-size').textContent = '(' + est.vsize + ' vB, ' + est.inputs + ' input' + (est.inputs > 1 ? 's' : '') + ')';
    $('r-total').textContent = B.formatAmount(s.value + est.fee);
    // warn about a fee that is large next to the amount, or a fee rate far above the network's estimate
    const warn = [];
    if (est.fee * 10n > s.value) warn.push('The fee is more than 10% of the amount.');
    if (s.feerate > 10 * (state.feeEst || 1) && s.feerate > 20) warn.push(`The fee rate (${s.feerate} sat/vB) is much higher than the network needs now (about ${state.feeEst || 1} sat/vB).`);
    err('r-warn', warn.join(' '));
    $('i-sendpw').value = ''; $('review').hidden = false; $('i-sendpw').focus();
  } catch (e) { err('send-err', e.message); }
};
$('b-send-cancel').onclick = () => { $('review').hidden = true; draft = null; };
$('b-send').onclick = async () => {
  err('send-err');
  const btn = $('b-send'); busy(btn, true, 'Signing…');
  try {
    await unlockWith($('i-sendpw').value);
    const r = await B.buildTx(wallet, state.utxos, [{ script: draft.script, value: draft.value }], await wallet.key(1, state.used[1]), draft.feerate, state.height);
    if (r.fee !== draft.fee) throw new Error('The fee changed; review the payment again.');
    busy(btn, true, 'Sending…');
    const got = await client.req('blockchain.transaction.broadcast', [r.raw]);
    const txid = r.txid; // the id computed here, not the server's answer
    if (got !== txid) console.warn('server returned a different txid', got);
    $('review').hidden = true; $('i-to').value = ''; $('i-amt').value = ''; draft = null;
    const ok = $('send-ok'); ok.replaceChildren('Sent. Transaction ');
    const l = document.createElement('a'); l.href = net.explorer + '/tx/' + txid; l.target = '_blank'; l.rel = 'noopener';
    l.className = 'mono'; l.textContent = txid.slice(0, 16) + '…'; ok.append(l); ok.hidden = false;
    sync(); setTimeout(sync, 2500); setTimeout(sync, 8000);
  } catch (e) { err('send-err', e.message); }
  busy(btn, false, 'Sign and send');
};

// ---------- settings ----------
$('b-showseed').onclick = async () => {
  try {
    const s = await unlockWith($('i-showpw').value);
    $('showseed').replaceChildren(...s.mnemonic.split(' ').map(w => Object.assign(document.createElement('li'), { textContent: w })));
    $('showseed').hidden = false; $('i-showpw').value = '';
    setTimeout(() => { $('showseed').hidden = true; $('showseed').replaceChildren(); }, 60000);
  } catch (e) { alert(e.message); }
};

init().catch(e => { $('v-loading').textContent = 'Could not start: ' + e.message; });
