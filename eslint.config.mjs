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
    files: ["packages/backend/src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["express", "pg", "pg-copy-streams", "react", "react-dom"],
          patterns: [
            {
              group: [
                "@cntxt/backend/application/**",
                "@cntxt/backend/infrastructure/**",
                "**/application/**",
                "**/infrastructure/**",
                "@cntxt/api/**",
                "@cntxt/web/**"
              ],
              message: "Domain rules cannot depend on application, infrastructure, API, or frontend modules."
            }
          ]
        }
      ]
    }
  },
  {
    files: ["packages/backend/src/application/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["express", "pg", "pg-copy-streams", "react", "react-dom"],
          patterns: [
            {
              group: ["@cntxt/backend/infrastructure/**", "**/infrastructure/**", "@cntxt/api/**", "@cntxt/web/**"],
              message: "Application use cases must depend on ports rather than infrastructure or transport."
            }
          ]
        }
      ]
    }
  },
  {
    files: ["packages/backend/src/infrastructure/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["express", "react", "react-dom"],
          patterns: [
            {
              group: ["@cntxt/api/**", "@cntxt/web/**", "**/apps/api/**", "**/apps/web/**"],
              message: "Infrastructure cannot depend on the API transport or frontend."
            }
          ]
        }
      ]
    }
  },
  {
    files: ["packages/backend/src/infrastructure/postgres/repositories/project-repository.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            "express",
            "react",
            "react-dom",
            {
              name: "./cntxt",
              message: "Project persistence must not delegate to the broad legacy repository."
            }
          ],
          patterns: [
            {
              group: ["@cntxt/api/**", "@cntxt/web/**", "**/apps/api/**", "**/apps/web/**"],
              message: "Infrastructure cannot depend on the API transport or frontend."
            }
          ]
        }
      ]
    }
  },
  {
    files: ["apps/api/src/http/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["pg", "pg-copy-streams"],
          patterns: [
            {
              group: [
                "@cntxt/backend/infrastructure/**",
                "@cntxt/backend/repositories/**",
                "**/infrastructure/**",
                "**/repositories/**"
              ],
              message: "HTTP controllers must invoke application use cases, not persistence implementations."
            }
          ]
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
