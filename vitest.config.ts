import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/core/tests/**/*.test.ts", "apps/web/tests/**/*.test.ts"],
    environment: "node",
    // Hermetic sandbox (vitest.setup.ts) relies on per-process env so os.homedir() honours HOME/USERPROFILE.
    pool: "forks",
    setupFiles: ["./vitest.setup.ts"],
  },
});
