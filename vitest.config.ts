import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
  resolve: {
    alias: {
      // Test-only: src/ code that imports "obsidian" resolves to the fake.
      obsidian: fileURLToPath(new URL("./tests/vendor/kit/obsidian-mock.ts", import.meta.url)),
    },
  },
});
