import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

function inlineReaderBundle(): Plugin {
  return {
    name: "inline-reader-bundle",
    apply: "build",
    closeBundle() {
      const root = process.cwd();
      const outDir = resolve(root, ".reader-build");
      const htmlPath = join(outDir, "reader.html");
      if (!existsSync(htmlPath)) {
        throw new Error("reader.html was not emitted");
      }

      let html = readFileSync(htmlPath, "utf8");
      const assetsDir = join(outDir, "assets");
      const files = existsSync(assetsDir) ? readdirSync(assetsDir) : [];
      const styles = files
        .filter((name) => name.endsWith(".css"))
        .map((name) => readFileSync(join(assetsDir, name), "utf8"))
        .join("\n");
      const scripts = files
        .filter((name) => name.endsWith(".js"))
        .map((name) => readFileSync(join(assetsDir, name), "utf8"))
        .join("\n");

      if (!scripts) {
        throw new Error("reader entry script was not emitted");
      }
      if (styles) {
        const css = styles.replace(/<\/style/gi, "<\\/style");
        html = html.replace(/<link[^>]*rel="stylesheet"[^>]*>/g, () => `<style>${css}</style>`);
      }
      html = html.replace(/<link[^>]*rel="modulepreload"[^>]*>/g, () => "");
      html = html.replace(
        /<script[^>]*src="[^"]+\.js"[^>]*><\/script>/g,
        () => `<script type="module">${scripts.replace(/<\/script/gi, "<\\/script")}</script>`,
      );

      writeFileSync(join(outDir, "exhibit.bundle.html"), html, "utf8");
    },
  };
}

export default defineConfig({
  base: "/",
  plugins: [react(), tailwindcss(), inlineReaderBundle()],
  build: {
    outDir: ".reader-build",
    emptyOutDir: true,
    cssCodeSplit: false,
    modulePreload: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    rolldownOptions: {
      input: "reader.html",
      output: {
        codeSplitting: false,
      },
    },
  },
});
