// Bitcoin side of the BTCQ swap tool: secp256k1 (WebAssembly build of the libsecp256k1 in
// BTCQ Core), addresses, BIP143 signing for P2WSH, and an Esplora (mempool.space) client.
// MIT licence.
import { concat, hex, unhex, sha256, sha256d, u32le, u64le, varint, varbytes, reverse, randomBytes } from '../wallet/btcq.js';

// ---------- secp256k1 ----------
let ec = null;
export async function loadSecp(bytesOrUrl) {
  const src = typeof bytesOrUrl === 'string' ? await (await fetch(bytesOrUrl)).arrayBuffer() : bytesOrUrl;
  const { instance } = await WebAssembly.instantiate(src);
  ec = instance.exports;
  new Uint8Array(ec.memory.buffer).set(randomBytes(32), ec.rand_ptr());
  if (!ec.init()) throw new Error('secp256k1 init failed');
}
const emem = () => new Uint8Array(ec.memory.buffer);
export function newSecretKey() {
  for (;;) {
    const k = randomBytes(32); emem().set(k, ec.seckey_ptr());
    if (ec.seckey_verify()) { ec.wipe(); return k; }
  }
}
export function publicKey(sk) {
  emem().set(sk, ec.seckey_ptr());
  const ok = ec.pubkey(); ec.wipe();
  if (!ok) throw new Error('bad secret key');
  return emem().slice(ec.pub_ptr(), ec.pub_ptr() + 33);
}
export function ecdsaSign(sk, msg32) {
  emem().set(sk, ec.seckey_ptr()); emem().set(msg32, ec.msg_ptr());
  const n = ec.ecdsa_sign(); ec.wipe();
  if (!n) throw new Error('ECDSA signing failed');
  return emem().slice(ec.sig_ptr(), ec.sig_ptr() + n);
}
export function schnorrPublicKey(sk) {
  emem().set(sk, ec.seckey_ptr());
  const ok = ec.xonly_pubkey(); ec.wipe();
  if (!ok) throw new Error('bad secret key');
  return emem().slice(ec.xonly_ptr(), ec.xonly_ptr() + 32);
}
export function schnorrSign(sk, msg32) {
  emem().set(sk, ec.seckey_ptr()); emem().set(msg32, ec.msg_ptr()); emem().set(randomBytes(32), ec.rand_ptr());
  const ok = ec.schnorr_sign(); ec.wipe();
  if (!ok) throw new Error('Schnorr signing failed');
  return emem().slice(ec.sig64_ptr(), ec.sig64_ptr() + 64);
}
// x coordinate of sk * P (P: 33-byte compressed point), unhashed: the shared secret of Nostr NIP-04
export function ecdhX(sk, pub33) {
  emem().set(sk, ec.seckey_ptr()); emem().set(pub33, ec.pub_ptr());
  const ok = ec.ecdh_x(); ec.wipe();
  if (!ok) throw new Error('invalid public key');
  return emem().slice(ec.xonly_ptr(), ec.xonly_ptr() + 32);
}
export function schnorrVerify(xonly, msg32, sig64) {
  emem().set(xonly, ec.xonly_ptr()); emem().set(msg32, ec.msg_ptr()); emem().set(sig64, ec.sig64_ptr());
  return ec.schnorr_verify() === 1;
}

// ---------- bech32 / bech32m (BIP173, BIP350) ----------
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32 = 1, BECH32M = 0x2bc830a3;
function polymod(v) {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]; let chk = 1;
  for (const x of v) { const b = chk >> 25; chk = ((chk & 0x1ffffff) << 5) ^ x; for (let i = 0; i < 5; i++) if ((b >> i) & 1) chk ^= G[i]; }
  return chk;
}
const hrpExpand = h => [...[...h].map(c => c.charCodeAt(0) >> 5), 0, ...[...h].map(c => c.charCodeAt(0) & 31)];
function convertBits(data, from, to, pad) {
  let acc = 0, bits = 0; const out = [], maxv = (1 << to) - 1;
  for (const v of data) { if (v >> from) return null; acc = (acc << from) | v; bits += from;
    while (bits >= to) { bits -= to; out.push((acc >> bits) & maxv); } }
  if (pad) { if (bits) out.push((acc << (to - bits)) & maxv); }
  else if (bits >= from || ((acc << (to - bits)) & maxv)) return null;
  return out;
}
export function segwitEncode(hrp, ver, prog) {
  const data = [ver, ...convertBits(prog, 8, 5, true)];
  const pm = polymod([...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ (ver === 0 ? BECH32 : BECH32M);
  return hrp + '1' + [...data, ...[0, 1, 2, 3, 4, 5].map(i => (pm >> (5 * (5 - i))) & 31)].map(d => CHARSET[d]).join('');
}
export function segwitDecode(hrp, addr) {
  if (addr.length > 90 || (addr !== addr.toLowerCase() && addr !== addr.toUpperCase())) return null;
  const a = addr.toLowerCase(), pos = a.lastIndexOf('1');
  if (pos < 1 || a.length - pos < 7 || a.slice(0, pos) !== hrp) return null;
  const data = [...a.slice(pos + 1)].map(c => CHARSET.indexOf(c));
  if (data.includes(-1)) return null;
  const c = polymod([...hrpExpand(hrp), ...data]);
  const ver = data[0];
  if (ver > 16 || c !== (ver === 0 ? BECH32 : BECH32M)) return null;
  const prog = convertBits(data.slice(1, -6), 5, 8, false);
  if (!prog || prog.length < 2 || prog.length > 40) return null;
  if (ver === 0 && prog.length !== 20 && prog.length !== 32) return null;
  return { version: ver, program: Uint8Array.from(prog) };
}

// ---------- base58check ----------
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
async function base58checkDecode(s) {
  let n = 0n;
  for (const c of s) { const i = B58.indexOf(c); if (i < 0) return null; n = n * 58n + BigInt(i); }
  let h = n.toString(16); if (h.length % 2) h = '0' + h;
  const zeros = s.match(/^1*/)[0].length;
  const b = concat(new Uint8Array(zeros), n ? unhex(h) : new Uint8Array(0));
  if (b.length < 5) return null;
  const body = b.slice(0, -4), chk = (await sha256d(body)).slice(0, 4);
  return hex(chk) === hex(b.slice(-4)) ? body : null;
}

// ---------- networks ----------
export const BTC_NETWORKS = {
  mainnet: { name: 'Bitcoin', hrp: 'bc', p2pkh: 0x00, p2sh: 0x05,
             apis: ['https://mempool.space/api', 'https://blockstream.info/api'], explorer: 'https://mempool.space' },
  testnet: { name: 'Bitcoin testnet4', hrp: 'tb', p2pkh: 0x6f, p2sh: 0xc4,
             apis: ['https://mempool.space/testnet4/api'], explorer: 'https://mempool.space/testnet4' },
};

// Output script of any standard Bitcoin address (P2PKH, P2SH, P2WPKH, P2WSH, P2TR), or null.
export async function btcScriptForAddress(addr, net) {
  addr = (addr || '').trim();
  if (!addr) return null;
  const d = segwitDecode(net.hrp, addr);
  if (d) {
    if (d.version === 1 && d.program.length !== 32) return null;
    return concat(Uint8Array.of(d.version ? 0x50 + d.version : 0, d.program.length), d.program);
  }
  const b = await base58checkDecode(addr);
  if (!b || b.length !== 21) return null;
  if (b[0] === net.p2pkh) return concat(Uint8Array.of(0x76, 0xa9, 0x14), b.slice(1), Uint8Array.of(0x88, 0xac));
  if (b[0] === net.p2sh) return concat(Uint8Array.of(0xa9, 0x14), b.slice(1), Uint8Array.of(0x87));
  return null;
}
export async function p2wsh(script, net) {
  const prog = await sha256(script);
  return { script: concat(Uint8Array.of(0x00, 0x20), prog), address: segwitEncode(net.hrp, 0, prog) };
}

// ---------- BIP143 signing of one P2WSH input ----------
export async function sighashP2WSH(tx, index, witnessScript, value) {
  const hashPrevouts = await sha256d(concat(...tx.vin.map(i => concat(reverse(unhex(i.txid)), u32le(i.vout)))));
  const hashSequence = await sha256d(concat(...tx.vin.map(i => u32le(i.sequence))));
  const hashOutputs = await sha256d(concat(...tx.vout.map(o => concat(u64le(o.value), varbytes(o.script)))));
  const i = tx.vin[index];
  const pre = concat(u32le(tx.version), hashPrevouts, hashSequence, reverse(unhex(i.txid)), u32le(i.vout),
    varbytes(witnessScript), u64le(value), u32le(i.sequence), hashOutputs, u32le(tx.locktime), u32le(1));
  return sha256d(pre);
}

// ---------- Esplora (mempool.space) ----------
export class Esplora {
  constructor(base) { this.base = base.replace(/\/$/, ''); }
  async get(path, type = 'json') {
    const r = await fetch(this.base + path, { cache: 'no-store' });
    if (!r.ok) throw new Error(`Bitcoin server: ${r.status} ${(await r.text()).slice(0, 120)}`);
    return type === 'json' ? r.json() : r.text();
  }
  async tipHeight() { return Number(await this.get('/blocks/tip/height', 'text')); }
  async medianTime() { const h = await this.get('/blocks/tip/hash', 'text'); return (await this.get('/block/' + h)).mediantime; }
  // outputs paying `script` (hex) at `address`: [{txid, vout, value, height}] (height 0 = unconfirmed)
  async outputsTo(address, scriptHex) {
    const txs = await this.get('/address/' + address + '/txs');
    const out = [];
    for (const t of txs) t.vout.forEach((o, n) => {
      if (o.scriptpubkey === scriptHex) out.push({ txid: t.txid, vout: n, value: BigInt(o.value), height: t.status.confirmed ? t.status.block_height : 0 });
    });
    return out;
  }
  // the transaction spending txid:vout, with its witness for that input, or null
  async spendOf(txid, vout) {
    const s = await this.get(`/tx/${txid}/outspend/${vout}`);
    if (!s.spent) return null;
    const t = await this.get('/tx/' + s.txid);
    const vin = t.vin[s.vin];
    return { txid: s.txid, witness: (vin.witness || []).map(unhex), height: t.status.confirmed ? t.status.block_height : 0 };
  }
  async broadcast(rawHex) {
    const r = await fetch(this.base + '/tx', { method: 'POST', body: rawHex, headers: { 'Content-Type': 'text/plain' } });
    const text = await r.text();
    if (!r.ok) throw new Error('Bitcoin network rejected the transaction: ' + text.slice(0, 200));
    return text.trim();
  }
  // sat/vB for confirmation within about an hour
  async feerate(urgent) {
    try { const f = await this.get('/v1/fees/recommended'); return Math.max(1, Math.ceil(urgent ? f.fastestFee : (f.halfHourFee || f.fastestFee))); }
    catch (e) { const f = await this.get('/fee-estimates'); return Math.max(1, Math.ceil(f['3'] || f['6'] || 2)); }
  }
}
