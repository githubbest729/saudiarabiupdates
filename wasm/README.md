# wasm/

A tiny WebAssembly module plus loader that demonstrates the integration pattern for the
app's text pipeline.

| File | Purpose |
| --- | --- |
| `fnv1a.wat` | Human-readable source of the module (FNV-1a 32-bit hash). |
| `fnv1a.wasm` | Pre-built binary (about 100 bytes) used at runtime. |
| `loader.js` | Loads the binary, self-checks it, and falls back to pure JS if anything fails. |

## What it is used for

`data-engine.js` fingerprints each article's canonical URL with `hash32()` to create stable
article ids and de-duplication keys. The feature flag `wasmSearch` in
`data/feature-flags.json` switches between the WebAssembly and pure-JS implementations.
Both produce identical output (the loader verifies this at start-up and `tests/wasm.test.mjs`
checks it in CI), so the flag changes speed only, never results.

For a hash this small the win over JS is negligible. The module exists as a working,
dependency-free template: swap in a heavier routine (fuzzy matching, Arabic normalisation,
Bloom filters) and keep the same loader contract.

## Rebuilding the binary

Option A: wabt (recommended)

```bash
# macOS: brew install wabt   |   Debian/Ubuntu: sudo apt install wabt   |   npm: npx wabt
wat2wasm wasm/fnv1a.wat -o wasm/fnv1a.wasm
```

Option B: Binaryen

```bash
wasm-as wasm/fnv1a.wat -o wasm/fnv1a.wasm
```

Verify:

```bash
node --test tests/wasm.test.mjs
```

## Hosting requirements

- Serve with `Content-Type: application/wasm` (already set in `_headers`, `netlify.toml`,
  `vercel.json` and `firebase.json`).
- If you use a strict Content-Security-Policy, `script-src` must include
  `'wasm-unsafe-eval'` (already set). Without it the loader silently uses the JS fallback.
