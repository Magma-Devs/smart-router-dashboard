// Flat ESLint config for the whole smart-router-dashboard monorepo.
// One config at the root covers every package (flat config's native model);
// per-area overrides live in the `files`-scoped blocks below.
//
// Deliberately NOT type-checked linting (no `projectService`) — it keeps the
// lint step fast and CI-portable without wiring a tsconfig project per package.
// `pnpm -r typecheck` already covers type correctness in the Quality Gate.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import nextPlugin from "@next/eslint-plugin-next";
import prettier from "eslint-config-prettier";
import globals from "globals";

export default tseslint.config(
  // Never lint build output, deps, or generated artifacts.
  {
    ignores: [
      "**/dist/**",
      "**/.next/**",
      "e2e/.playwright/**",
      "e2e/playwright-report/**",
      "**/node_modules/**",
      "**/*.d.ts",
      "apps/{web,console}/next-env.d.ts",
      "pnpm-lock.yaml",
    ],
  },

  // Baseline for every TS/JS file in the repo.
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx,mts,cts,js,mjs,cjs}"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: {
      // Match the codebase's existing tolerance: prefix-to-ignore unused vars,
      // warn (don't error) on explicit `any` since the domain code uses a few
      // justified escapes, and let TS handle the rest.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-empty-object-type": "off",
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },

  // Browser + React surface (apps/web, apps/console).
  {
    files: ["apps/{web,console}/**/*.{ts,tsx}"],
    plugins: {
      "react-hooks": reactHooks,
      "@next/next": nextPlugin,
    },
    languageOptions: {
      globals: { ...globals.browser },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      // The classic hooks rules stay hard errors...
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      // ...but eslint-plugin-react-hooks v7 also ships the React-Compiler
      // strictness rules. They're valuable signal, yet they flag long-standing
      // patterns that predate linting here; surfacing them as warnings keeps CI
      // green while making the debt visible. Tighten to "error" as they're paid down.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/immutability": "warn",
    },
  },

  // Test + script files may reach for looser patterns. `e2e/` is browser tests
  // that drive a live stack — same latitude, and it also reaches into `window`.
  {
    files: ["**/__tests__/**", "**/*.test.{ts,tsx}", "**/*.spec.ts", "**/scripts/**", "e2e/**"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },

  // Playwright reads a fixture's first parameter to decide what to build for
  // it, so "this one needs nothing" is spelled `async ({}, use)`. There is no
  // other way to write it that the runner understands.
  {
    files: ["e2e/**"],
    rules: {
      "no-empty-pattern": "off",
    },
  },

  // Store query text (PromQL, LogQL) is made only by the tagged templates and
  // escape helpers in `packages/shared/src/promql/query-text.ts`: a cast would
  // let a request's string through as a query. The scope rewriter turns
  // PromQL into PromQL and is the one other place that brands its output.
  {
    files: ["apps/**/*.{ts,tsx}", "packages/**/*.{ts,tsx}"],
    ignores: ["packages/shared/src/promql/query-text.ts", "packages/shared/src/promql/scope.ts", "**/__tests__/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "TSAsExpression[typeAnnotation.typeName.name=/^(PromQL|LogQL|RegexSource)$/]",
          message: "Build query text with promql`…` / logql`…` and the escape helpers in query-text.ts, never a cast.",
        },
        {
          selector: "TSTypeAssertion[typeAnnotation.typeName.name=/^(PromQL|LogQL|RegexSource)$/]",
          message: "Build query text with promql`…` / logql`…` and the escape helpers in query-text.ts, never a cast.",
        },
      ],
    },
  },

  // Keep ESLint out of Prettier's lane — must be LAST so it can turn off
  // any stylistic rules the presets enabled.
  prettier,
);
