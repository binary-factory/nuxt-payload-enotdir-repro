export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  routeRules: {
    '/': { prerender: true },
    '/about': { prerender: true },
    // Any route rule with `cache` or `isr` flips NUXT_RUNTIME_PAYLOAD_EXTRACTION
    // to true, which is what triggers the buggy code path. Modules like
    // @nuxt/fonts or @nuxt/scripts add such rules in real projects.
    '/static/**': { cache: { maxAge: 60 } },
  },
})
