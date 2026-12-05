import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["**/dist/**", "**/node_modules/**"]
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["packages/shared/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["express", "pg", "kysely", "react", "react-dom"],
          patterns: ["@cntxt/api", "@cntxt/backend", "@cntxt/api/*", "@cntxt/backend/*"]
        }
      ]
    }
  },
  {
    files: ["packages/backend/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["express", "react", "react-dom"],
          patterns: ["@cntxt/api", "@cntxt/api/*"]
        }
      ]
    }
  },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["express", "pg", "kysely"],
          patterns: [
            {
              group: ["@cntxt/api", "@cntxt/api/*", "@cntxt/backend", "@cntxt/backend/*"],
              message: "Frontend code may depend on shared contracts, not server implementations."
            }
          ]
        }
      ]
    }
  },
  {
    files: ["apps/api/src/app.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "pg", message: "HTTP request handling must not access the database directly." },
            { name: "kysely", message: "HTTP request handling must not access the database directly." }
          ]
        }
      ]
    }
  }
);
