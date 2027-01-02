import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Two builds: the pages (dist/client), and the function that serves them as
// one file with its libraries in it (dist/server). AWS has its own SDK there
export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react()],
  build: isSsrBuild ? { target: "node22", rollupOptions: { external: [/^@aws-sdk\//, "pg-native"], output: { entryFileNames: "index.mjs" } } } : { outDir: "dist/client" },
  ssr: { noExternal: true, external: ["pg-native"] },
}));
