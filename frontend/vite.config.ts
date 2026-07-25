import { defineConfig } from "vite";

import react from "@vitejs/plugin-react";



export default defineConfig({

  plugins: [react()],

  build: {

    target: "es2020",

    cssCodeSplit: true,

    assetsInlineLimit: 4096,

    modulePreload: { polyfill: false },

    rollupOptions: {

      output: {

        manualChunks: {

          "vendor-react": ["react", "react-dom"],

          "vendor-socket": ["socket.io-client"],

          "vendor-twa": ["@twa-dev/sdk"],

          "vendor-virtual": ["react-window"],

        },

      },

    },

  },

  server: {

    port: 5173,

    strictPort: false,

    host: true,

    allowedHosts: true,

    proxy: {

      "/api": {

        target: "http://localhost:3001",

        changeOrigin: true,

      },

      "/socket.io": {

        target: "http://localhost:3001",

        ws: true,

        changeOrigin: true,

      },

    },

  },

});


