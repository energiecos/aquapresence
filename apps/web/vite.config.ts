import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react-runtime",
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
            { name: "indexed-db", test: /[\\/]node_modules[\\/]dexie[\\/]/ },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/icon.svg", "icons/apple-touch-icon.png"],
      manifest: false,
      workbox: {
        importScripts: ["/push.js"],
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        navigateFallback: "/index.html",
        // The API is never served by the service worker: no runtimeCaching, and no navigation fallback.
        navigateFallbackDenylist: [/^\/(api|club)\//, /^\/manifest\.webmanifest/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: {
    proxy: Object.fromEntries(
      ["/api", "/club/", "/manifest.webmanifest"].map((path) => [path, "http://127.0.0.1:3000"]),
    ),
  },
});
