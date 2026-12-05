import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Local tool output, not project source.
    ".playwright-mcp/**",
    // Agent worktrees and local Claude files are other checkouts, not this source.
    ".claude/**",
    "coverage/**",
    // Plain Node helper scripts (CommonJS) for demo ops.
    "scripts/**/*.cjs",
  ]),
]);

export default eslintConfig;
