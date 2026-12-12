import { defineConfig } from "vitest/config";
import { fileURLToPath } from "url";

// Integration tests need a throwaway Postgres: TEST_DATABASE_URL=postgres://... npm run test:integration
// They create and drop their own tables in that database. Never point this at real data.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: { include: ["tests/integration/**/*.test.ts"], environment: "node", testTimeout: 60000, fileParallelism: false },
});
