import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const TEST_VARS = {
  PUBLIC_URL: "http://localhost:8787",
  DISCORD_CLIENT_ID: "123456789012345678",
  DISCORD_CLIENT_SECRET: "test-discord-secret",
  SESSION_SECRET: "test-session-secret-0123456789abcdef",
  PLUGIN_API_KEY: "test-plugin-api-key-0123456789",
  ADMIN_DISCORD_IDS: "100000000000000001",
  MC_SERVER_ADDRESS: "mc.example.test",
  IPV4_LOOKUP_URL: "https://api4.ipify.org?format=json",
};

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          compatibilityFlags: ["nodejs_compat"],
          bindings: {
            TEST_MIGRATIONS: migrations,
            ...TEST_VARS,
          },
        },
      }),
    ],
    test: {
      setupFiles: ["./test/apply-migrations.ts"],
    },
  };
});
