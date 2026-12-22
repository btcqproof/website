#!/bin/sh
# Rebuild secp256k1.wasm from the libsecp256k1 in BTCQ Core (src/secp256k1).
# Usage: ./build.sh /path/to/btcqproof/bitcoin [out.wasm]   (needs clang and wasm-ld, LLVM 18 or newer)
set -e
CORE=${1:?path to a BTCQ Core checkout}
OUT=${2:-../secp256k1.wasm}
S=$CORE/src/secp256k1
cd "$(dirname "$0")"
${CC:-clang} --target=wasm32 -O2 -nostdlib -fno-builtin -ffreestanding -Ishim -I"$S/src" -I"$S" \
  -DUSE_EXTERNAL_DEFAULT_CALLBACKS=1 -DUSE_FORCE_WIDEMUL_INT64=1 -DECMULT_WINDOW_SIZE=2 -DCOMB_BLOCKS=11 -DCOMB_TEETH=6 \
  -DENABLE_MODULE_EXTRAKEYS=1 -DENABLE_MODULE_SCHNORRSIG=1 -DENABLE_MODULE_ECDH=1 \
  -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=131072 -Wl,--initial-memory=1048576 \
  -o "$OUT" btcq_secp256k1_wasm.c "$S"/src/secp256k1.c "$S"/src/precomputed_ecmult.c "$S"/src/precomputed_ecmult_gen.c
sha256sum "$OUT"
