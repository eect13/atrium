import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: projectRoot,
  clearScreen: false,
  base: "./",
  // Lets src/lib/platform.ts detect Android / iOS builds at runtime without plugin-os.
  define: {
    __ATRIUM_TAURI_PLATFORM__: JSON.stringify(process.env.TAURI_ENV_PLATFORM ?? ""),
  },
  server: {
    host: "127.0.0.1",
    port: 8080,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**", "**/target/**", "**/Installers/**"],
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 8081,
    strictPort: true,
  },
  resolve: {
    tsconfigPaths: true,
  },
  worker: {
    format: "es",
  },
  plugins: [tailwindcss(), viteReact()],
  build: {
    outDir: join(projectRoot, "dist"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      input: join(projectRoot, "index.html"),
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("@tanstack") || id.includes("react-query")) return "tanstack";
          if (id.includes("lucide-react")) return "icons";
          if (id.includes("zustand")) return "state";
          if (id.includes("radix-ui") || id.includes("@floating-ui")) return "radix";
          return "vendor";
        },
      },
    },
  },
});
