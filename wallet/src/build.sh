#!/bin/sh
# Rebuild mldsa65.wasm from the ML-DSA-65 code in BTCQ Core (src/crypto/mldsa65, PQClean).
# Usage: ./build.sh /path/to/btcqproof/bitcoin   (needs clang and wasm-ld, LLVM 18 or newer)
set -e
CORE=${1:?path to a BTCQ Core checkout}
S=$CORE/src/crypto/mldsa65
cd "$(dirname "$0")"
${CC:-clang} --target=wasm32 -O2 -nostdlib -fno-builtin -ffreestanding -Ishim -I"$S" \
  -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=262144 -Wl,--initial-memory=1048576 \
  -o ../mldsa65.wasm btcq_mldsa65_wasm.c \
  "$S"/fips202.c "$S"/ntt.c "$S"/packing.c "$S"/poly.c "$S"/polyvec.c "$S"/reduce.c "$S"/rounding.c "$S"/sign.c "$S"/symmetric-shake.c
sha256sum ../mldsa65.wasm
