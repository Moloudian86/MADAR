import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// Development: the website runs on 5174 and forwards /api to the Central backend (5100), so the login cookie is same-origin.
// Production: put the built files (dist/) and the backend behind ONE address (reverse proxy: / -> dist, /api -> backend). See README.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  return {
    plugins: [react()],
    server: { port: 5174, strictPort: true, proxy: { "/api": { target: env.VITE_API_PROXY_TARGET || "http://localhost:5100", changeOrigin: false } } },
  };
});
