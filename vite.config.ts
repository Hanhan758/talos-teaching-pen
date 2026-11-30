import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  root: ".",
  server: {
    host: "127.0.0.1",
    port: 5334,
    proxy: { "/api": { target: "http://127.0.0.1:5335", ws: true } },
    // 覆盖率报告和画布数据变动时不要刷新页面
    watch: { ignored: ["**/coverage/**", "**/data/**"] },
  },
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.test.ts"],
    coverage: { include: ["src/shared/**", "src/server/**", "src/web/canvas/**", "src/web/icons/**", "src/web/speech/**", "src/web/library/**", "src/web/settings/*.ts"], exclude: ["**/*.test.ts", "src/server/index.ts"] },
  },
});
