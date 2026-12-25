import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

const projectRoot = process.cwd();

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()] },
  preload: { plugins: [externalizeDepsPlugin()] },
  renderer: {
    root: projectRoot,
    resolve: { alias: { "@": resolve(projectRoot, "src/renderer/src") } },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: resolve(projectRoot, "index.html")
      }
    }
  }
});
