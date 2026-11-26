import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["dist/**", "node_modules/**"],
    testTimeout: 60000,
    hookTimeout: 120000,
    coverage: {
      provider: "v8",
      include: ["packages/core/src/**/*.ts", "packages/theme-sdk/src/**/*.ts"],
      exclude: ["packages/core/src/runner.ts"],
      thresholds: {
        perFile: true,
        statements: 81,
        branches: 81,
        functions: 81,
        lines: 81,
      },
      reporter: ["text", "html", "json-summary"],
    },
  },
});
