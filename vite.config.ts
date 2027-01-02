import { defineConfig } from "vitest/config";

export default defineConfig({
  build: {
    lib: {
      entry: "./src/anonymizer.ts",
      name: "Anonymizer",
      // UMD for script tags, ES for imports
      formats: ["umd", "es"],
      fileName: (format) => `dicom-anonymizer.${format === "es" ? "mjs" : "js"}`,
    },
    sourcemap: true,
    rollupOptions: {
      // dcmjs is not bundled, the UMD build expects it as a global
      external: ["dcmjs"],
      output: { globals: { dcmjs: "dcmjs" } },
    },
  },
  publicDir: false,
  test: {
    // The library has to work in browsers and on servers
    projects: [
      { extends: true, test: { name: "browser", environment: "jsdom" } },
      { extends: true, test: { name: "node", environment: "node" } },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html", "lcov"],
    },
  },
});
