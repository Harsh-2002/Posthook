import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 4000,
    host: "127.0.0.1",
    proxy: {
      "/api": {
        target: process.env.POSTHOOK_API_TARGET || "http://127.0.0.1:8787",
        changeOrigin: true,
      },
      "/f": {
        target: process.env.POSTHOOK_API_TARGET || "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
  build: { sourcemap: false, target: "es2022" },
});
