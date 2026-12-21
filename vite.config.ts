import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { flexGapFallback } from "./src/flexGapFallback";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react()],

  build: {
    // Target Safari 11 (macOS 10.13 High Sierra) for maximum compatibility
    // with older macOS WebKit/WKWebView versions
    target: ['es2015', 'safari11'],
  },

  // Margin fallbacks for flex `gap`, which macOS 10.13/10.14 webviews ignore (see the plugin)
  css: {
    postcss: { plugins: [flexGapFallback] },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
