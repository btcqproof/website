/* BTCQ web wallet: ML-DSA-65 (PQClean, the code BTCQ Core vendors) for WebAssembly.
 * No libc: a tiny allocator for the SHAKE contexts and fixed buffers shared with JavaScript. */
#include <stddef.h>
#include <stdint.h>
#include "api.h"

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
void exit(int code) { (void)code; __builtin_trap(); }

/* fixed-size pool: fips202.c only allocates SHAKE states of 208 bytes, a few at a time */
#define SLOT 256
#define NSLOTS 32
static unsigned char pool[NSLOTS][SLOT] __attribute__((aligned(16)));
static unsigned char used[NSLOTS];
void *malloc(size_t n) {
    if (n > SLOT) return 0;
    for (int i = 0; i < NSLOTS; i++) if (!used[i]) { used[i] = 1; return pool[i]; }
    return 0;
}
void free(void *p) {
    for (int i = 0; i < NSLOTS; i++) if (p == pool[i]) { used[i] = 0; return; }
}

/* buffers JavaScript reads and writes */
static uint8_t buf_seed[32], buf_rnd[32], buf_ctx[64], buf_msg[1024];
static uint8_t buf_pk[PQCLEAN_MLDSA65_CLEAN_CRYPTO_PUBLICKEYBYTES];
static uint8_t buf_sk[PQCLEAN_MLDSA65_CLEAN_CRYPTO_SECRETKEYBYTES];
static uint8_t buf_sig[PQCLEAN_MLDSA65_CLEAN_CRYPTO_BYTES];

EXPORT(seed_ptr) uint8_t *seed_ptr(void) { return buf_seed; }
EXPORT(rnd_ptr) uint8_t *rnd_ptr(void) { return buf_rnd; }
EXPORT(ctx_ptr) uint8_t *ctx_ptr(void) { return buf_ctx; }
EXPORT(msg_ptr) uint8_t *msg_ptr(void) { return buf_msg; }
EXPORT(pk_ptr) uint8_t *pk_ptr(void) { return buf_pk; }
EXPORT(sk_ptr) uint8_t *sk_ptr(void) { return buf_sk; }
EXPORT(sig_ptr) uint8_t *sig_ptr(void) { return buf_sig; }

EXPORT(keygen) int keygen(void) {
    return PQCLEAN_MLDSA65_CLEAN_crypto_sign_keypair_seed(buf_pk, buf_sk, buf_seed);
}
EXPORT(sign) int sign(size_t msglen, size_t ctxlen) {
    size_t siglen = 0;
    if (msglen > sizeof buf_msg || ctxlen > sizeof buf_ctx) return -1;
    int r = PQCLEAN_MLDSA65_CLEAN_crypto_sign_signature_ctx_rnd(buf_sig, &siglen, buf_msg, msglen, buf_ctx, ctxlen, buf_sk, buf_rnd);
    return r == 0 ? (int)siglen : -1;
}
EXPORT(verify) int verify(size_t msglen, size_t ctxlen) {
    if (msglen > sizeof buf_msg || ctxlen > sizeof buf_ctx) return -1;
    return PQCLEAN_MLDSA65_CLEAN_crypto_sign_verify_ctx(buf_sig, sizeof buf_sig, buf_msg, msglen, buf_ctx, ctxlen, buf_pk);
}
EXPORT(wipe) void wipe(void) {
    memset(buf_sk, 0, sizeof buf_sk); memset(buf_seed, 0, sizeof buf_seed); memset(buf_rnd, 0, sizeof buf_rnd);
}
