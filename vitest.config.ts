import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@untrust/vv/zod": new URL("./packages/vv/src/zod/index.ts", import.meta.url).pathname } },
  test: { include: ["packages/*/test/**/*.test.ts"] }
});
