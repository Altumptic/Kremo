import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { brandsPlugin } from "./brands.plugin.ts";

export default defineConfig({
  plugins: [react(), brandsPlugin()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: "es2022",
    sourcemap: false,
    // Content rules allow fonts only as files, never inside the styles.
    assetsInlineLimit: 0,
  },
});
