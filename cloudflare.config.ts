import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig({
  worker: {
    name: "posthook",
    compatibilityDate: "2026-10-08",
    entrypoint: "worker/index.ts",
    workersDev: false,
    previewUrls: false,
    observability: {
      enabled: false,
    },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/f/*"],
    },
    domains: ["posthook.dev"],
    triggers: [
      triggers.scheduled({
        schedule: "*/5 * * * *",
      }),
    ],
    env: {
      PUBLIC_ORIGIN: bindings.text("https://posthook.dev"),
      FILES: bindings.r2({
        name: "posthook",
      }),
      ASSETS: bindings.assets(),
    },
  },
});
