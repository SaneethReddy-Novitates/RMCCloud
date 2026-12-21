import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: [
        "src/lib/domain/geofence.ts",
        "src/lib/domain/lifecycles.ts",
        "src/lib/domain/planning.ts",
        "src/lib/domain/settings.ts",
        "src/lib/domain/shelf-life.ts",
        "src/lib/domain/sla.ts",
        "src/lib/domain/stock.ts",
        "src/lib/auth/rbac.ts",
        "src/lib/i18n/messages.ts",
        "src/lib/ui/labels.ts",
      ],
      reporter: ["text", "json-summary"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
