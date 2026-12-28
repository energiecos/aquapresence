import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["test-results/**", "**/dist/**", "**/node_modules/**", "Version Neutre/**"] },
  tseslint.configs.recommended,
);
