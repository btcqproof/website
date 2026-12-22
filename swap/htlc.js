// BTCQ swap protocol: hash time-locked contracts on Bitcoin (P2WSH, ECDSA) and on BTCQ
// (P2QSH, ML-DSA-65), offer and accept codes, and the two chains' servers. MIT licence.
import * as Q from '../wallet/btcq.js';
import * as B from './btc.js';
const { concat, hex, unhex, sha256, reverse, varbytes } = Q;

export const PROTOCOL_VERSION = 1;
// Timings and confirmations. The maker locks first with the longer lock time; the taker locks
// second with the shorter one, only while there is ample time left; the maker claims (revealing
// the secret) only well before the taker's lock time; the taker then has a whole period to claim.
export const RULES = {
  mainnet: { makerLock: 48 * 3600, takerLock: 24 * 3600, takerLockCutoff: 8 * 3600, makerClaimCutoff: 3 * 3600,
             acceptMaxAge: 2 * 3600, offerTtl: 24 * 3600, confs: { btc: 2, btcq: 10 } },
  testnet: { makerLock: 6 * 3600, takerLock: 3 * 3600, takerLockCutoff: 60 * 60, makerClaimCutoff: 30 * 60,
             acceptMaxAge: 2 * 3600, offerTtl: 24 * 3600, confs: { btc: 1, btcq: 2 } },
};
// Per-swap rules. On mainnet, BTCQ confirmations grow with the amount (a deeper reorganization is
// needed to undo them), and the lock times grow with the extra waiting time. Both sides compute
// this from the agreed amounts, so they always agree on the contracts.
const COIN = 100000000n;
// Rules version 2 (offers with r: 2): the maker has 12 hours, not 2, to lock after an offer is accepted, so
// nobody has to be at the screen when a taker comes; every lock time grows by the same 10 hours. Offers may
// stay open for up to 7 days. Offers without r use version 1.
export const MAX_OFFER_TTL = 7 * 86400;
// Rules version 3 (offers with r: 3): whoever pays in BTC holds the secret and locks first, whether they made the
// offer or took it ("the buyer pays first"). The coins locked first are tied up for less time if the other side
// never locks (37 hours instead of 58). leadLockBy: the first lock must be made by t0 + leadLockBy; the second by
// Tt - takerLockCutoff. When the taker leads (an offer selling BTCQ), they lock only after the maker's page has
// confirmed their acceptance on the offer board, so such offers must be on the board.
export const RULES_V3 = {
  mainnet: { acceptMaxAge: 12 * 3600, leadLockBy: 14 * 3600, takerLock: 25 * 3600, takerLockCutoff: 8 * 3600, makerLock: 37 * 3600,
             makerClaimCutoff: 3 * 3600, offerTtl: MAX_OFFER_TTL, confs: { btc: 2, btcq: 10 } },
  testnet: { acceptMaxAge: 3600, leadLockBy: 5400, takerLock: 3 * 3600, takerLockCutoff: 3600, makerLock: 5 * 3600,
             makerClaimCutoff: 30 * 60, offerTtl: MAX_OFFER_TTL, confs: { btc: 1, btcq: 2 } },
};
// Does the offer's maker hold the secret and lock first? Always before version 3; in version 3, only if they pay in BTC.
export const makerLeads = (g, rv) => rv !== 3 || g === 'btc';
function rulesV(net, rv) {
  if (rv === 3) return RULES_V3[net];
  const r = RULES[net];
  if (rv !== 2 || net !== 'mainnet') return rv === 2 ? { ...r, offerTtl: MAX_OFFER_TTL } : r;
  const more = 10 * 3600;
  return { ...r, acceptMaxAge: 12 * 3600, makerLock: r.makerLock + more, takerLock: r.takerLock + more, offerTtl: MAX_OFFER_TTL };
}
export function rulesFor(net, amounts, rv = 1) {
  const r = rulesV(net, rv); if (net !== 'mainnet') return r;
  const q = BigInt(amounts.btcq) / COIN;
  const cq = q <= 250n ? 10 : q <= 1000n ? 20 : q <= 5000n ? 40 : 60;
  const extra = (cq - 10) * 20 * 60; // twice the nominal 10-minute block time per extra block
  return { ...r, confs: { ...r.confs, btcq: cq }, takerLock: r.takerLock + extra, makerLock: r.makerLock + 2 * extra,
           takerLockCutoff: r.takerLockCutoff + extra };
}

// Strict checks for codes that come from the other person (or from anyone, on the offer board).
const isInt = (x, lo, hi) => Number.isSafeInteger(x) && x >= lo && x <= hi;
const isSats = x => typeof x === 'string' && /^[1-9][0-9]{0,15}$/.test(x) && BigInt(x) <= 21000000n * COIN;
const isHex = (x, n) => typeof x === 'string' && new RegExp(`^[0-9a-f]{${n}}$`).test(x);
export function checkOffer(o, nowS) {
  const ok = isHex(o.id, 16) && ['btc', 'btcq'].includes(o.g) && ['mainnet', 'testnet'].includes(o.n) && isSats(o.ab) && isSats(o.aq)
    && (makerLeads(o.g, o.r) ? isHex(o.h, 64) : o.h === undefined && o.p === 1) && typeof o.mb === 'string' && /^0[23][0-9a-f]{64}$/.test(o.mb) && isHex(o.mq, 64)
    && isInt(o.x, 0, nowS + MAX_OFFER_TTL + 3600) && (o.r === undefined || o.r === 2 || o.r === 3) && (o.p === undefined || o.p === 0 || o.p === 1)
    && (o.p === 1 ? (o.np === undefined || isHex(o.np, 64)) : o.np === undefined) && (o.nn === undefined || isHex(o.nn, 64));
  if (!ok) throw new Error('This offer is not valid.');
  return o;
}
export function checkAccept(a) {
  const ok = isHex(a.id, 16) && isInt(a.t0, 1700000000, 4000000000) && typeof a.tb === 'string' && /^0[23][0-9a-f]{64}$/.test(a.tb) && isHex(a.tq, 64) && (a.h === undefined || isHex(a.h, 64)) && (a.tn === undefined || isHex(a.tn, 64));
  if (!ok) throw new Error('This accept code is not valid.');
  return a;
}
export const CHAINS = { btc: 'BTC', btcq: 'BTCQ' };
export const other = c => (c === 'btc' ? 'btcq' : 'btc');

// ---------- script helpers ----------
const OP = { IF: 0x63, ELSE: 0x67, ENDIF: 0x68, DROP: 0x75, DUP: 0x76, EQUALVERIFY: 0x88, SIZE: 0x82,
             SHA256: 0xa8, CHECKSIG: 0xac, CLTV: 0xb1 };
function push(b) {
  if (b.length < 0x4c) return concat(Uint8Array.of(b.length), b);
  if (b.length <= 0xff) return concat(Uint8Array.of(0x4c, b.length), b);
  return concat(Uint8Array.of(0x4d, b.length & 0xff, b.length >> 8), b);
}
export function scriptNum(n) {
  n = BigInt(n); if (n === 0n) return new Uint8Array(0);
  const neg = n < 0n; let a = neg ? -n : n; const out = [];
  while (a > 0n) { out.push(Number(a & 0xffn)); a >>= 8n; }
  if (out[out.length - 1] & 0x80) out.push(neg ? 0x80 : 0); else if (neg) out[out.length - 1] |= 0x80;
  return Uint8Array.from(out);
}
const op = (...x) => Uint8Array.from(x);

// Bitcoin HTLC (witness script of a P2WSH output)
export function btcHtlcScript(H, claimPub, refundPub, locktime) {
  return concat(op(OP.IF, OP.SIZE), push(scriptNum(32)), op(OP.EQUALVERIFY, OP.SHA256), push(H), op(OP.EQUALVERIFY),
    push(claimPub), op(OP.ELSE), push(scriptNum(locktime)), op(OP.CLTV, OP.DROP), push(refundPub), op(OP.ENDIF, OP.CHECKSIG));
}
// BTCQ HTLC (script of a P2QSH output). Keys are checked by hash and given in the witness,
// which keeps the 1,952-byte ML-DSA keys out of the script.
export function btcqHtlcScript(H, claimKeyHash, refundKeyHash, locktime) {
  return concat(op(OP.IF, OP.SIZE), push(scriptNum(32)), op(OP.EQUALVERIFY, OP.SHA256), push(H), op(OP.EQUALVERIFY),
    op(OP.DUP, OP.SHA256), push(claimKeyHash), op(OP.ELSE), push(scriptNum(locktime)), op(OP.CLTV, OP.DROP),
    op(OP.DUP, OP.SHA256), push(refundKeyHash), op(OP.ENDIF, OP.EQUALVERIFY, OP.CHECKSIG));
}
export async function p2qsh(script, net) {
  const prog = await sha256(script);
  return { script: concat(Uint8Array.of(0x53, 0x20), prog), address: Q.encodeAddress(net.hrp, 3, prog) };
}

// ---------- the swap's two contracts ----------
// s: { net, makerGives, H, maker:{btc,btcq}, taker:{btc,btcq}, Tm, Tt, amounts:{btc,btcq} }
// maker.btc / taker.btc: compressed secp256k1 public keys; maker.btcq / taker.btcq: SHA256 of ML-DSA keys.
export async function contracts(s) {
  const qnet = Q.NETWORKS[s.net], bnet = B.BTC_NETWORKS[s.net];
  const H = unhex(s.H);
  const mk = { btc: unhex(s.maker.btc), btcq: unhex(s.maker.btcq) }, tk = { btc: unhex(s.taker.btc), btcq: unhex(s.taker.btcq) };
  const build = async (chain, claim, refund, T) => {
    if (chain === 'btc') { const ws = btcHtlcScript(H, claim.btc, refund.btc, T); return { chain, T, witnessScript: ws, ...(await B.p2wsh(ws, bnet)) }; }
    const ws = btcqHtlcScript(H, claim.btcq, refund.btcq, T); return { chain, T, witnessScript: ws, ...(await p2qsh(ws, qnet)) };
  };
  const m = s.makerGives, t = other(m);
  return {
    maker: { ...(await build(m, tk, mk, s.Tm)), amount: BigInt(s.amounts[m]) },  // maker's coins: taker claims, maker refunds
    taker: { ...(await build(t, mk, tk, s.Tt)), amount: BigInt(s.amounts[t]) },  // taker's coins: maker claims, taker refunds
  };
}

// ---------- spending a contract ----------
const SEQ = 0xfffffffd; // allows the lock time (CLTV) and signals replaceability, so a stuck claim can be re-sent with a higher fee
// utxo {txid, vout, value}; key: secp256k1 secret (btc) or ML-DSA seed (btcq); to: output script.
// mode 'claim' needs the preimage; 'refund' sets the lock time to the contract's.
export async function spendContract(c, utxo, key, to, feerate, mode, preimage) {
  const tx = { version: 2, locktime: mode === 'refund' ? c.T : 0, vin: [{ txid: utxo.txid, vout: utxo.vout, sequence: SEQ }], vout: [{ value: 0n, script: to }] };
  const sign = async fee => {
    const value = utxo.value - fee;
    const dust = c.chain === 'btc' ? 546n : 1000n;
    if (value < dust) throw new Error('The amount is too small to pay the network fee.');
    tx.vout[0].value = value;
    const branch = mode === 'claim' ? [preimage, Uint8Array.of(1)] : [new Uint8Array(0)];
    if (c.chain === 'btc') {
      const sig = concat(B.ecdsaSign(key, await B.sighashP2WSH(tx, 0, c.witnessScript, utxo.value)), Uint8Array.of(1));
      tx.vin[0].witness = [sig, ...branch, c.witnessScript];
    } else {
      const msg = await Q.sighashQScript(tx, [{ value: utxo.value, script: c.script }], 0, c.witnessScript);
      const { sig, pk } = Q.mldsaSignWithSeed(key, msg);
      tx.vin[0].witness = [sig, pk, ...branch, c.witnessScript];
    }
    const raw = Q.serialize(tx, true), base = Q.serialize(tx, false);
    return { raw, vsize: Math.ceil((base.length * 3 + raw.length) / 4), txid: hex(reverse(await Q.sha256d(base))) };
  };
  let fee = BigInt(Math.ceil(feerate * (c.chain === 'btc' ? 200 : 1500)));
  let r = await sign(fee);
  const need = BigInt(Math.ceil(feerate * r.vsize));
  if (need !== fee) { fee = need; r = await sign(fee); }
  return { raw: hex(r.raw), txid: r.txid, fee, vsize: r.vsize, value: tx.vout[0].value };
}

// the 32-byte preimage of H in a witness, or null
export async function findPreimage(witness, H) {
  for (const w of witness) if (w.length === 32 && hex(await sha256(w)) === H) return w;
  return null;
}

// ---------- offer and accept codes ----------
const b64u = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export async function encodeCode(kind, obj) {
  const body = new TextEncoder().encode(JSON.stringify({ k: kind, ...obj }));
  return b64u(concat(body, (await sha256(body)).slice(0, 4)));
}
export async function decodeCode(code, kind) {
  let b;
  try {
    code = code.trim();
    const m = code.match(/(?:^|[#&?])(?:o|a)=([A-Za-z0-9_-]+)/); if (m) code = m[1];
    b = unb64u(code);
  } catch (e) { throw new Error('This code is not valid. Copy it again, in full.'); }
  if (b.length < 8) throw new Error('This code is too short. Copy it again, in full.');
  const body = b.slice(0, -4);
  if (hex((await sha256(body)).slice(0, 4)) !== hex(b.slice(-4))) throw new Error('This code is damaged (checksum). Copy it again, in full.');
  const o = JSON.parse(new TextDecoder().decode(body));
  if (o.k !== kind) throw new Error(kind === 'offer' ? 'This is an accept code, not an offer.' : 'This is an offer, not an accept code.');
  if (o.v !== PROTOCOL_VERSION) throw new Error('This code is from a different version of the swap tool.');
  return o;
}

// ---------- chain access with one interface ----------
// outputsTo(contract) -> [{txid,vout,value,height}], spendOf(utxo) -> {txid, witness, height}|null,
// tip() -> height, medianTime(), broadcast(hex), feerate() (sat/vB), txUrl(txid), addrUrl(address)
export class BtcChain {
  constructor(net) { this.net = B.BTC_NETWORKS[net]; this.apis = this.net.apis.map(u => new B.Esplora(u)); }
  async any(f) {
    let err;
    for (const a of this.apis) { try { return await f(a); } catch (e) { err = e; if (/rejected/.test(e.message)) throw e; } }
    throw err;
  }
  outputsTo(c) { return this.any(a => a.outputsTo(c.address, hex(c.script))); }
  spendOf(u) { return this.any(a => a.spendOf(u.txid, u.vout)); }
  // every server must confirm the same output at least as deep: one wrong server cannot fake a lock
  async verify(u, c, minConfs) {
    for (const a of this.apis) {
      const t = await a.get('/tx/' + u.txid), tip = await a.tipHeight(), o = t.vout[u.vout];
      if (!o || o.scriptpubkey !== hex(c.script) || BigInt(o.value) !== u.value || !t.status.confirmed) return false;
      if (tip - t.status.block_height + 1 < minConfs) return false;
    }
    return true;
  }
  tip() { return this.any(a => a.tipHeight()); }
  medianTime() { return this.any(a => a.medianTime()); }
  broadcast(raw) { return this.any(a => a.broadcast(raw)); }
  feerate(urgent) { return this.any(a => a.feerate(urgent)); }
  txUrl(txid) { return this.net.explorer + '/tx/' + txid; }
  addrUrl(addr) { return this.net.explorer + '/address/' + addr; }
}
export class BtcqChain {
  constructor(net) { this.net = Q.NETWORKS[net]; this.client = null; this.txs = new Map(); }
  async c() {
    if (this.client && this.client.ws.readyState === 1) return this.client;
    this.client = await new Q.Client(this.net.server).connect();
    this.client.onClose = () => { this.client = null; };
    return this.client;
  }
  async req(m, p) { return (await this.c()).req(m, p); }
  async getTx(txid) {
    if (!this.txs.has(txid)) this.txs.set(txid, Q.parseTx(unhex(await this.req('blockchain.transaction.get', [txid]))));
    return this.txs.get(txid);
  }
  async history(c) { return this.req('blockchain.scripthash.get_history', [hex(reverse(await sha256(c.script)))]); }
  async outputsTo(c) {
    const out = [], sh = hex(c.script);
    for (const h of await this.history(c)) {
      const t = await this.getTx(h.tx_hash);
      t.vout.forEach((o, n) => { if (hex(o.script) === sh) out.push({ txid: h.tx_hash, vout: n, value: o.value, height: Math.max(0, h.height) }); });
    }
    return out;
  }
  async spendOf(u, c) {
    for (const h of await this.history(c)) {
      const t = await this.getTx(h.tx_hash);
      const i = t.vin.findIndex(v => v.txid === u.txid && v.vout === u.vout);
      if (i >= 0) return { txid: h.tx_hash, witness: t.vin[i].witness || [], height: Math.max(0, h.height) };
    }
    return null;
  }
  async tip() { return (await this.req('blockchain.headers.subscribe')).height; }
  async medianTime() {
    const tip = await this.tip(), start = Math.max(0, tip - 10);
    const r = await this.req('blockchain.block.headers', [start, tip - start + 1]);
    const h = unhex(r.hex), times = [];
    for (let i = 0; i < r.count; i++) times.push(new DataView(h.buffer, i * 80 + 68, 4).getUint32(0, true));
    times.sort((a, b) => a - b); return times[Math.floor(times.length / 2)];
  }
  async broadcast(raw) {
    try { return await this.req('blockchain.transaction.broadcast', [raw]); }
    catch (e) { throw new Error('BTCQ network rejected the transaction: ' + e.message); }
  }
  async feerate() {
    try { const relay = await this.req('blockchain.relayfee'), est = await this.req('blockchain.estimatefee', [2]); return Math.max(1, Math.ceil(Math.max(relay, est) * 1e5)); }
    catch (e) { return 1; }
  }
  txUrl(txid) { return this.net.explorer + '/tx/' + txid; }
  addrUrl(addr) { return this.net.explorer + '/address/' + addr; }
}

// ---------- keys ----------
export async function newKeys() {
  const btc = B.newSecretKey(), btcq = Q.randomBytes(32);
  return { sk: { btc: hex(btc), btcq: hex(btcq) },
           pub: { btc: hex(B.publicKey(btc)), btcq: hex(await sha256(Q.mldsaPublicKey(btcq))) } };
}
export async function newSecret() { const s = Q.randomBytes(32); return { secret: hex(s), H: hex(await sha256(s)) }; }
