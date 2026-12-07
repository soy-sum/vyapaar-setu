import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// "@/..." reaches the web app's shared modules (languages, deal engine), as in the app itself.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("..", import.meta.url)) } },
  test: { include: ["src/**/*.test.ts"] },
});
