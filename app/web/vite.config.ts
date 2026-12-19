import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// En desarrollo (npm run web:dev) la API la sirve `node bin/pm app` en 4810. El proxy añade el Origin propio que exige
// el servidor para las peticiones que cambian algo.
export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://127.0.0.1:4810", changeOrigin: true, headers: { origin: "http://127.0.0.1:4810" } } },
  },
});
