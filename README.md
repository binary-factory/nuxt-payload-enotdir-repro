# Nuxt 4.4.4 — payload cache `ENOTDIR` repro

Minimal reproduction for: payload cache for the root route `/` is written as a flat file at `.nuxt/cache/nuxt/payload`, which then blocks every subsequent payload write to `.nuxt/cache/nuxt/payload/<sub-route>-<sha>` with `ENOTDIR: not a directory`.

## Versions

- nuxt: `4.4.4`
- @nuxt/nitro-server: `4.4.4`
- nitropack: `2.13.4`
- unstorage: `1.17.5`
- node: `>=20`

## Steps

```bash
pnpm install     # or npm install
rm -rf .nuxt     # ensure clean cache
pnpm dev         # or npm run dev
```

Then, in a separate terminal:

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/                          # 200
curl -s -o /dev/null -w "%{http_code}\n" "http://localhost:3000/_payload.json?x"         # 200, writes flat file ".nuxt/cache/nuxt/payload"
curl -s -o /dev/null -w "%{http_code}\n" "http://localhost:3000/about/_payload.json?x"   # 500 (ENOTDIR)
```

> **Important**: The bug only triggers when `NUXT_RUNTIME_PAYLOAD_EXTRACTION` is `true`, which Nuxt only enables when at least one route rule has `cache` or `isr`. This repo simulates that with a tiny `'/static/**': { cache: { maxAge: 60 } }` rule — equivalent to what `@nuxt/fonts` (`/_fonts/**`) and `@nuxt/scripts` (`/_scripts/assets/**`) add automatically in real projects.

The first SSR render of `/` populates a flat file at `.nuxt/cache/nuxt/payload`; the next `_payload.json` request crashes:

```
ERROR  ENOTDIR: not a directory, open './.nuxt/cache/nuxt/payload/about-<sha>'
  at async setItem (@nuxt/nitro-server/dist/runtime/utils/cache-driver.js:29)
  at async Object.render (@nuxt/nitro-server/dist/runtime/handlers/renderer.mjs:136)
```

Verify on disk:

```bash
$ stat .nuxt/cache/nuxt/payload
# regular file (~172 bytes), NOT a directory
```

Repeats every restart. Manually deleting `.nuxt/cache` only helps until the next `/` render.

## Workaround

Add to `nuxt.config.ts`:

```ts
nitro: {
  devStorage: {
    'cache:nuxt:payload': { driver: 'memory' },
  },
},
```

## Root cause (short)

In `.nuxt/dev/index.mjs`, two overlapping mounts are registered against the same physical directory:

```js
storage.mount('cache:nuxt:payload', cacheDriver({ base: '.nuxt/cache/nuxt/payload' })) // hashes keys
storage.mount('cache',              fsDriver  ({ base: '.nuxt/cache' }))               // raw fs
```

`unstorage` registers them as `cache:nuxt:payload:` and `cache:`.

In `@nuxt/nitro-server/dist/runtime/handlers/renderer.mjs:136`, Nuxt does:

```js
await payloadCache.setItem(ssrContext.url, response)
```

For the root route, `ssrContext.url === '/'`. After `prefixStorage` + `joinKeys` + `normalizeKey`, the `/` collapses away, leaving the bare key `cache:nuxt:payload` — without the trailing `:` the mount is registered under. `getMount('cache:nuxt:payload')` therefore does **not** match the specific mount; it falls back to the parent `cache:` mount (raw `fs`, no key hashing), and `relativeKey = 'nuxt:payload'` ends up writing a regular file at `.nuxt/cache/nuxt/payload`.

On the next request (e.g. `/about/_payload.json`), `ssrContext.url === '/about'` produces the storage key `cache:nuxt:payload:about`, which **does** match the specific mount. The hashed cache-driver tries to write `.nuxt/cache/nuxt/payload/about-<sha>` — but `payload` is now a file, so `mkdir` fails with `ENOTDIR`.
