import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/core/tests/**/*.test.ts", "apps/web/tests/**/*.test.ts"],
    environment: "node",
  },
});
