package dev.xhyrom.medovnik.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ConfigTest {
    @TempDir
    Path tmpDir;

    @Test
    void defaultsMatchSpecificationAndAreNotUsable() {
        Config config = Config.defaults();

        assertTrue(config.enabled);
        assertFalse(config.failOpen);
        assertEquals(3000, config.timeoutMs);
        assertEquals("https://medovnik.xhyrom.dev", config.siteUrl);
        assertEquals("https://medovnik.xhyrom.dev/api/check", config.apiUrl);
        assertEquals("REPLACE_WITH_PLUGIN_API_KEY", config.apiKey);
        assertEquals("text", config.qrMode);
        assertFalse(config.isUsable());
    }

    @Test
    void loadOrCreateCreatesDefaultFileAndReturnsDefaults() throws IOException {
        Config config = Config.loadOrCreate(tmpDir);

        Path file = tmpDir.resolve("medovnik-auth.json");
        assertTrue(Files.exists(file));
        String written = Files.readString(file);
        assertTrue(written.contains("medovnik.xhyrom.dev/api/check"));
        assertTrue(written.contains("REPLACE_WITH_PLUGIN_API_KEY"));
        assertTrue(written.contains("\"failOpen\": false"));
        assertTrue(written.contains("\"qrMode\": \"text\""));

        assertTrue(config.enabled);
        assertFalse(config.failOpen);
        assertEquals(3000, config.timeoutMs);
        assertEquals("https://medovnik.xhyrom.dev", config.siteUrl);
        assertFalse(config.isUsable());
        assertEquals(Config.defaults(), config);
    }

    @Test
    void loadOrCreateReadsValuesAndNormalizesSiteUrl() throws IOException {
        Path file = tmpDir.resolve("medovnik-auth.json");
        Files.writeString(file, """
                {
                  "enabled": false,
                  "apiUrl": "https://x.test/api/check",
                  "apiKey": "k",
                  "siteUrl": "https://x.test/",
                  "timeoutMs": 1500,
                  "failOpen": true,
                  "qrMode": "client"
                }
                """);

        Config config = Config.loadOrCreate(tmpDir);

        assertFalse(config.enabled);
        assertTrue(config.failOpen);
        assertEquals(1500, config.timeoutMs);
        assertEquals("https://x.test/api/check", config.apiUrl);
        assertEquals("k", config.apiKey);
        assertEquals("https://x.test", config.siteUrl);
        assertEquals("client", config.qrMode);
        assertFalse(config.isUsable());
    }

    @Test
    void loadOrCreateReturnsDefaultsOnMalformedJsonWithoutOverwritingFile() throws IOException {
        Path file = tmpDir.resolve("medovnik-auth.json");
        String malformed = "{ this is not valid json";
        Files.writeString(file, malformed);

        Config config = Config.loadOrCreate(tmpDir);

        assertEquals(Config.defaults(), config);
        assertEquals(malformed, Files.readString(file));
    }

    @Test
    void isUsableRequiresEnabledAndRealApiUrlAndKey() {
        assertTrue(new Config(true, "https://x.test/api/check", "real-key", "https://x.test", 3000, false).isUsable());
        assertFalse(new Config(false, "https://x.test/api/check", "real-key", "https://x.test", 3000, false).isUsable());
        assertFalse(new Config(true, "", "real-key", "https://x.test", 3000, false).isUsable());
        assertFalse(new Config(true, null, "real-key", "https://x.test", 3000, false).isUsable());
        assertFalse(new Config(true, "https://x.test/api/check", "", "https://x.test", 3000, false).isUsable());
        assertFalse(new Config(true, "https://x.test/api/check", null, "https://x.test", 3000, false).isUsable());
        assertFalse(new Config(true, "https://x.test/api/check", "REPLACE_WITH_PLUGIN_API_KEY", "https://x.test", 3000, false).isUsable());
    }

    @Test
    void constructorNormalizesTrailingSlashesAndInvalidTimeout() {
        assertEquals(
                "https://x.test",
                new Config(true, "https://x.test/api/check", "key", "https://x.test///", 3000, false).siteUrl);
        assertEquals(3000, new Config(true, "https://x.test/api/check", "key", "https://x.test", 0, false).timeoutMs);
        assertEquals(3000, new Config(true, "https://x.test/api/check", "key", "https://x.test", -5, false).timeoutMs);
        assertEquals(100, new Config(true, "https://x.test/api/check", "key", "https://x.test", 1, false).timeoutMs);
        assertEquals(30000, new Config(true, "https://x.test/api/check", "key", "https://x.test", 999_999, false).timeoutMs);
    }

    @Test
    void qrModeIsNormalizedAndUnknownValuesFallBackToClient() {
        Config defaults = Config.defaults();
        assertEquals("text", new Config(true, "u", "k", "https://x.test", 3000, false, null).qrMode);
        assertEquals("text", new Config(true, "u", "k", "https://x.test", 3000, false, "bogus").qrMode);
        assertEquals("client", new Config(true, "u", "k", "https://x.test", 3000, false, "  CLIENT ").qrMode);
        assertEquals("text", new Config(true, "u", "k", "https://x.test", 3000, false, " Text ").qrMode);
        assertEquals("off", new Config(true, "u", "k", "https://x.test", 3000, false, "OFF").qrMode);
        assertEquals("text", Config.normalizeQrMode(defaults.qrMode));
        assertFalse(new Config(true, "u", "k", "https://x.test", 3000, false, "client").equals(defaults));
        assertEquals(
                new Config(true, "u", "k", "https://x.test", 3000, false, "text").hashCode(),
                new Config(true, "u", "k", "https://x.test", 3000, false, "TEXT").hashCode());
    }
}
