import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const base = process.env.VITE_BASE_PATH || "/";

export default defineConfig({
  base,
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/recharts")) return "recharts";
          if (id.includes("node_modules/lucide-react")) return "lucide";
          if (id.includes("node_modules/react-router")) return "router";
          if (id.includes("node_modules/react-dom") || id.includes("node_modules/react/")) return "react";
        },
      },
    },
  },
  server: {
    port: 5174,
    strictPort: true,
    host: true,
    allowedHosts: true,
    watch: {
      ignored: ["**/tools/**", "**/android/**"],
    },
    proxy: {
      "/api": { target: "http://localhost:3001", changeOrigin: true },
      "/socket.io": {
        target: "http://localhost:3001",
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
