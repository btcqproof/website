// Public offer board over Nostr (NIP-01 events, BIP340 signatures). Offers and accept codes hold
// no secrets, so they can be public. Each offer uses its own throwaway Nostr key. MIT licence.
import { hex, unhex, sha256, randomBytes, concat } from '../wallet/btcq.js';
import * as B from './btc.js';

export const RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom', 'wss://offchain.pub'];
export const KIND = 30078; // application data, replaceable per "d" tag
export const DM = 4;       // NIP-04 encrypted direct message: shown, with a notification, by most Nostr apps
const te = new TextEncoder();

export function newNostrKey() { return hex(B.newSecretKey()); }
export function pubkeyOf(skHex) { return hex(B.schnorrPublicKey(unhex(skHex))); }
// A replaceable event only replaces an older one, so two events from one key never share a second.
const lastTs = new Map();
export async function signEvent(skHex, kind, tags, content) {
  const sk = unhex(skHex), pubkey = hex(B.schnorrPublicKey(sk));
  const created_at = Math.max(Math.floor(Date.now() / 1000), (lastTs.get(pubkey) || 0) + 1); lastTs.set(pubkey, created_at);
  const id = hex(await sha256(te.encode(JSON.stringify([0, pubkey, created_at, kind, tags, content]))));
  return { id, pubkey, created_at, kind, tags, content, sig: hex(B.schnorrSign(sk, unhex(id))) };
}
export async function verifyEvent(e) {
  try {
    const id = hex(await sha256(te.encode(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));
    return id === e.id && B.schnorrVerify(unhex(e.pubkey), unhex(e.id), unhex(e.sig));
  } catch (x) { return false; }
}
export const tag = (e, name) => (e.tags.find(t => t[0] === name) || [])[1];

export class Pool {
  constructor(urls = RELAYS) { this.urls = urls; this.socks = new Map(); this.subs = new Map(); this.seen = new Set(); this.onStatus = null; }
  open(url) {
    if (this.socks.has(url)) return this.socks.get(url);
    const s = { ws: null, ready: false, queue: [] };
    this.socks.set(url, s);
    const connect = () => {
      let ws; try { ws = new WebSocket(url); } catch (e) { return; }
      s.ws = ws;
      ws.onopen = () => { s.ready = true; for (const m of s.queue.splice(0)) ws.send(m); for (const [id, sub] of this.subs) ws.send(JSON.stringify(['REQ', id, ...sub.filters])); this.status(); };
      ws.onclose = () => { s.ready = false; this.status(); setTimeout(connect, 5000 + Math.random() * 5000); };
      ws.onerror = () => {};
      ws.onmessage = async m => {
        let d; try { d = JSON.parse(m.data); } catch (e) { return; }
        if (d[0] === 'EVENT' && this.subs.has(d[1])) {
          const e = d[2]; if (!e || this.seen.has(e.id)) return;
          if (!(await verifyEvent(e))) return;
          this.seen.add(e.id); this.subs.get(d[1]).cb(e);
        }
      };
    };
    connect(); return s;
  }
  status() { if (this.onStatus) this.onStatus([...this.socks.values()].filter(s => s.ready).length, this.urls.length); }
  send(msg) { for (const url of this.urls) { const s = this.open(url); if (s.ready) s.ws.send(msg); else s.queue.push(msg); } }
  publish(e) { this.send(JSON.stringify(['EVENT', e])); }
  subscribe(filters, cb) {
    const id = hex(randomBytes(6)); this.subs.set(id, { filters, cb });
    this.send(JSON.stringify(['REQ', id, ...filters])); return id;
  }
  unsubscribe(id) { if (this.subs.delete(id)) this.send(JSON.stringify(['CLOSE', id])); }
}

// ---------- npub (NIP-19, bech32) ----------
const CS = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function polymod(v) { const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]; let c = 1;
  for (const x of v) { const b = c >> 25; c = ((c & 0x1ffffff) << 5) ^ x; for (let i = 0; i < 5; i++) if ((b >> i) & 1) c ^= G[i]; } return c; }
const hrpX = h => [...[...h].map(c => c.charCodeAt(0) >> 5), 0, ...[...h].map(c => c.charCodeAt(0) & 31)];
function bits(data, from, to, pad) { let acc = 0, n = 0; const out = [], max = (1 << to) - 1;
  for (const v of data) { acc = (acc << from) | v; n += from; while (n >= to) { n -= to; out.push((acc >> n) & max); } }
  if (pad && n) out.push((acc << (to - n)) & max); else if (!pad && (n >= from || ((acc << (to - n)) & max))) return null; return out; }
// a Nostr public key from "npub1…" (or 64 hex characters) as hex, or null
export function parseNpub(s) {
  s = String(s || '').trim();
  if (/^[0-9a-f]{64}$/i.test(s)) return s.toLowerCase();
  s = s.toLowerCase(); if (s.startsWith('nostr:')) s = s.slice(6);
  if (!s.startsWith('npub1') || s.length !== 63) return null;
  const d = [...s.slice(5)].map(c => CS.indexOf(c)); if (d.includes(-1)) return null;
  if (polymod([...hrpX('npub'), ...d]) !== 1) return null;
  const b = bits(d.slice(0, -6), 5, 8, false); return b && b.length === 32 ? hex(Uint8Array.from(b)) : null;
}
export function npubOf(hexKey) {
  const d = bits(unhex(hexKey), 8, 5, true), pm = polymod([...hrpX('npub'), ...d, 0, 0, 0, 0, 0, 0]) ^ 1;
  return 'npub1' + [...d, ...[0, 1, 2, 3, 4, 5].map(i => (pm >> (5 * (5 - i))) & 31)].map(x => CS[x]).join('');
}

// ---------- NIP-04 encrypted direct messages ----------
const b64 = b => btoa(String.fromCharCode(...b));
export async function nip04Encrypt(skHex, toHex, text) {
  const shared = B.ecdhX(unhex(skHex), concat(Uint8Array.of(2), unhex(toHex)));
  const key = await crypto.subtle.importKey('raw', shared, { name: 'AES-CBC' }, false, ['encrypt']);
  const iv = randomBytes(16), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, te.encode(text)));
  return b64(ct) + '?iv=' + b64(iv);
}
// a direct message to a Nostr account, from a throwaway key; returns the signed event
export async function directMessage(toHex, text) {
  const sk = newNostrKey();
  return signEvent(sk, DM, [['p', toHex]], await nip04Encrypt(sk, toHex, text));
}
