import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Only for npm run sample:audio, which calls Sarvam.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: { include: ["scripts/*.gen.ts"] },
});
