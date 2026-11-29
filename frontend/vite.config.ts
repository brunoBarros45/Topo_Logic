import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      events: path.resolve(__dirname, "./src/shims/events.ts"),
      url: path.resolve(__dirname, "./src/shims/url.ts"),
    },
  },
  optimizeDeps: {
    include: [
      "@kitware/vtk.js > xmlbuilder2",
      "@kitware/vtk.js/Common/Core/Points",
    ],
  },
  build: {
    target: "es2022",
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://127.0.0.1:8000",
        ws: true,
      },
    },
  },
});
