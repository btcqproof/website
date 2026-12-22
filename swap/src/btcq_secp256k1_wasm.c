/* BTCQ swap tool: libsecp256k1 (the copy in BTCQ Core, src/secp256k1) for WebAssembly.
 * ECDSA for Bitcoin HTLCs, BIP340 Schnorr for Nostr. No libc: preallocated context, fixed buffers. */
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include "../include/secp256k1.h"
#include "../include/secp256k1_preallocated.h"
#include "../include/secp256k1_extrakeys.h"
#include "../include/secp256k1_schnorrsig.h"
#include "../include/secp256k1_ecdh.h"

#define EXPORT(name) __attribute__((export_name(#name)))

void *memcpy(void *d, const void *s, size_t n) { unsigned char *a = d; const unsigned char *b = s; while (n--) *a++ = *b++; return d; }
void *memmove(void *d, const void *s, size_t n) {
    unsigned char *a = d; const unsigned char *b = s;
    if (a < b) { while (n--) *a++ = *b++; } else { a += n; b += n; while (n--) *--a = *--b; }
    return d;
}
void *memset(void *d, int c, size_t n) { unsigned char *a = d; while (n--) *a++ = (unsigned char)c; return d; }
int memcmp(const void *x, const void *y, size_t n) {
    const unsigned char *a = x, *b = y;
    for (; n; n--, a++, b++) if (*a != *b) return *a - *b;
    return 0;
}
void abort(void) { __builtin_trap(); }
void exit(int code) { (void)code; __builtin_trap(); }
void *malloc(size_t n) { (void)n; return 0; }
void free(void *p) { (void)p; }
int fprintf(FILE *f, const char *fmt, ...) { (void)f; (void)fmt; return 0; }
int printf(const char *fmt, ...) { (void)fmt; return 0; }

/* the library's callbacks for illegal arguments and internal errors: trap */
void secp256k1_default_illegal_callback_fn(const char *str, void *data) { (void)str; (void)data; __builtin_trap(); }
void secp256k1_default_error_callback_fn(const char *str, void *data) { (void)str; (void)data; __builtin_trap(); }

static unsigned char ctx_mem[1024] __attribute__((aligned(16)));
static secp256k1_context *ctx;

static uint8_t buf_seckey[32], buf_msg[32], buf_rand[32], buf_pub[65], buf_sig[72], buf_xonly[32], buf_sig64[64];

EXPORT(seckey_ptr) uint8_t *seckey_ptr(void) { return buf_seckey; }
EXPORT(msg_ptr) uint8_t *msg_ptr(void) { return buf_msg; }
EXPORT(rand_ptr) uint8_t *rand_ptr(void) { return buf_rand; }
EXPORT(pub_ptr) uint8_t *pub_ptr(void) { return buf_pub; }
EXPORT(sig_ptr) uint8_t *sig_ptr(void) { return buf_sig; }
EXPORT(xonly_ptr) uint8_t *xonly_ptr(void) { return buf_xonly; }
EXPORT(sig64_ptr) uint8_t *sig64_ptr(void) { return buf_sig64; }

/* create the context and randomize it with rand_ptr; returns 1 on success */
EXPORT(init) int init(void) {
    if (secp256k1_context_preallocated_size(SECP256K1_CONTEXT_NONE) > sizeof ctx_mem) return 0;
    ctx = secp256k1_context_preallocated_create(ctx_mem, SECP256K1_CONTEXT_NONE);
    return ctx && secp256k1_context_randomize(ctx, buf_rand);
}
EXPORT(seckey_verify) int seckey_verify(void) { return secp256k1_ec_seckey_verify(ctx, buf_seckey); }
/* compressed public key of seckey into pub_ptr (33 bytes) */
EXPORT(pubkey) int pubkey(void) {
    secp256k1_pubkey pk; size_t len = 33;
    if (!secp256k1_ec_pubkey_create(ctx, &pk, buf_seckey)) return 0;
    return secp256k1_ec_pubkey_serialize(ctx, buf_pub, &len, &pk, SECP256K1_EC_COMPRESSED);
}
/* ECDSA (RFC6979, low-S) of msg with seckey, DER into sig_ptr; returns the DER length or 0 */
EXPORT(ecdsa_sign) int ecdsa_sign(void) {
    secp256k1_ecdsa_signature sig; size_t len = sizeof buf_sig;
    if (!secp256k1_ecdsa_sign(ctx, &sig, buf_msg, buf_seckey, NULL, NULL)) return 0;
    if (!secp256k1_ecdsa_signature_serialize_der(ctx, buf_sig, &len, &sig)) return 0;
    return (int)len;
}
/* BIP340: x-only public key of seckey into xonly_ptr */
EXPORT(xonly_pubkey) int xonly_pubkey(void) {
    secp256k1_keypair kp; secp256k1_xonly_pubkey xpk;
    if (!secp256k1_keypair_create(ctx, &kp, buf_seckey)) return 0;
    if (!secp256k1_keypair_xonly_pub(ctx, &xpk, NULL, &kp)) return 0;
    return secp256k1_xonly_pubkey_serialize(ctx, buf_xonly, &xpk);
}
/* BIP340 Schnorr signature of msg (32 bytes) with seckey and aux randomness rand_ptr, into sig64_ptr */
EXPORT(schnorr_sign) int schnorr_sign(void) {
    secp256k1_keypair kp;
    if (!secp256k1_keypair_create(ctx, &kp, buf_seckey)) return 0;
    return secp256k1_schnorrsig_sign32(ctx, buf_sig64, buf_msg, &kp, buf_rand);
}
/* BIP340 verify of sig64 over msg with xonly */
EXPORT(schnorr_verify) int schnorr_verify(void) {
    secp256k1_xonly_pubkey xpk;
    if (!secp256k1_xonly_pubkey_parse(ctx, &xpk, buf_xonly)) return 0;
    return secp256k1_schnorrsig_verify(ctx, buf_sig64, buf_msg, 32, &xpk);
}
/* ECDH for NIP-04: the x coordinate of seckey * (pub_ptr, 33-byte compressed point), unhashed, into xonly_ptr */
static int copy_x(unsigned char *out, const unsigned char *x32, const unsigned char *y32, void *data) {
    (void)y32; (void)data; memcpy(out, x32, 32); return 1;
}
EXPORT(ecdh_x) int ecdh_x(void) {
    secp256k1_pubkey pk;
    if (!secp256k1_ec_pubkey_parse(ctx, &pk, buf_pub, 33)) return 0;
    return secp256k1_ecdh(ctx, buf_xonly, &pk, buf_seckey, copy_x, NULL);
}
EXPORT(wipe) void wipe(void) { memset(buf_seckey, 0, 32); memset(buf_rand, 0, 32); }
