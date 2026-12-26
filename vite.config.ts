import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, type Plugin } from "vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { publicHttpUrl } from "./src/lib/core/http.ts";
import { handleLocalGcal } from "./scripts/local-gcal-oauth.mjs";

const PROXY_CAP = 1_500_000;

async function handleLocalProxy(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const urlStr = req.url ?? "";
  if (!urlStr.startsWith("/__atrium_proxy")) return next();
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.end("Method not allowed");
    return;
  }
  const u = new URL(urlStr, "http://127.0.0.1");
  const target = publicHttpUrl(u.searchParams.get("url") ?? "");
  if (!target) {
    res.statusCode = 400;
    res.end("Invalid proxy URL");
    return;
  }
  try {
    let current = target;
    let upstream: Response | null = null;
    for (let hop = 0; hop < 6; hop += 1) {
      let host = "";
      try {
        host = new URL(current).hostname.toLowerCase();
      } catch {
        host = "";
      }
      const isPoliteApiHost =
        host === "en.wikipedia.org" ||
        host === "en.wikiquote.org" ||
        host === "api.met.no" ||
        host === "nominatim.openstreetmap.org";
      const isAtriumDeskRssHost = host === "www.theguardian.com" || host === "feeds.bbci.co.uk";
      upstream = await fetch(current, {
        headers: {
          "user-agent": isAtriumDeskRssHost
            ? "AtriumDesk/1.4.1 (https://github.com/eect13/atrium/issues) Node.js/22 undici"
            : isPoliteApiHost
              ? "Atrium/1.4.1 (+https://github.com/eect13/atrium)"
              : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Atrium/1.4.1",
          accept: "application/rss+xml, application/xml, application/json, text/xml, text/plain, */*",
        },
        signal: AbortSignal.timeout(12_000),
        redirect: "manual",
      });
      if (upstream.status >= 300 && upstream.status < 400) {
        const loc = upstream.headers.get("location");
        if (!loc) break;
        const resolved = publicHttpUrl(new URL(loc, current).href);
        if (!resolved) {
          res.statusCode = 400;
          res.end("Redirect to disallowed URL");
          return;
        }
        current = resolved;
        continue;
      }
      break;
    }
    if (!upstream) {
      res.statusCode = 502;
      res.end("Too many redirects");
      return;
    }
    if (upstream.status >= 300 && upstream.status < 400 && upstream.headers.get("location")) {
      res.statusCode = 502;
      res.end("Too many redirects");
      return;
    }
    const text = await upstream.text();
    if (text.length > PROXY_CAP) {
      res.statusCode = 502;
      res.end("Response too large");
      return;
    }
    res.statusCode = upstream.status;
    res.setHeader("content-type", upstream.headers.get("content-type") ?? "text/plain; charset=utf-8");
    const ra = upstream.headers.get("retry-after");
    if (ra) res.setHeader("retry-after", ra);
    res.setHeader("cache-control", "no-store");
    res.end(text);
  } catch (err) {
    res.statusCode = 502;
    res.end(err instanceof Error ? err.message : "Upstream request failed");
  }
}

function atriumLocalProxy(): Plugin {
  return {
    name: "atrium-local-proxy",
    configureServer(server) {
      server.middlewares.use((req, res, next) => void handleLocalGcal(req, res, next));
      server.middlewares.use((req, res, next) => void handleLocalProxy(req, res, next));
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0] ?? "";
        if (url === "" || url === "/" || url.endsWith(".html")) {
          res.setHeader("cache-control", "no-store, must-revalidate");
        }
        next();
      });
      server.middlewares.use((req, res, next) => void handleLocalGcal(req, res, next));
      server.middlewares.use((req, res, next) => void handleLocalProxy(req, res, next));
    },
  };
}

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
  plugins: [atriumLocalProxy(), tailwindcss(), viteReact()],
  build: {
    outDir: process.env.ATRIUM_OUT_DIR || join(projectRoot, "dist"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      input: join(projectRoot, "index.html"),
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("@tanstack") || id.includes("react-query")) return "tanstack";
            if (id.includes("lucide-react")) return "icons";
            if (id.includes("zustand")) return "state";
            if (id.includes("radix-ui") || id.includes("@floating-ui")) return "radix";
            return "vendor";
          }
          const norm = id.replace(/\\/g, "/");
          if (norm.includes("/src/lib/state/store.ts") || norm.includes("/src/lib/state/dash.ts") || norm.includes("/src/lib/state/widget-prefs.ts") || norm.includes("/src/lib/state/realm-")) {
            return "app-store";
          }
          if (norm.includes("/src/lib/feed/feeds.ts") || norm.includes("/src/lib/core/types.ts") || norm.includes("/src/lib/core/region.ts")) {
            return "catalogs";
          }
        },
      },
    },
  },
});
