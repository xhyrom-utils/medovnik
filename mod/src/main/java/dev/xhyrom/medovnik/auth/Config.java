package dev.xhyrom.medovnik.auth;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class Config {
    public static final String FILE_NAME = "medovnik-auth.json";
    public static final String PLACEHOLDER_API_KEY = "REPLACE_WITH_PLUGIN_API_KEY";
    public static final String DEFAULT_API_URL = "https://medovnik.xhyrom.dev/api/check";
    public static final String DEFAULT_SITE_URL = "https://medovnik.xhyrom.dev";
    public static final int DEFAULT_TIMEOUT_MS = 3000;
    public static final int MIN_TIMEOUT_MS = 100;
    public static final int MAX_TIMEOUT_MS = 30000;
    public static final String DEFAULT_QR_MODE = "text";
    public static final String QR_MODE_CLIENT = "client";
    public static final String QR_MODE_TEXT = "text";
    public static final String QR_MODE_OFF = "off";

    private static final Logger LOGGER = LoggerFactory.getLogger("Medovnik Auth");
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

    public final boolean enabled;
    public final String apiUrl;
    public final String apiKey;
    public final String siteUrl;
    public final int timeoutMs;
    public final boolean failOpen;
    /**
     * QR presentation on the disconnect screen: {@code text} (default; appends Unicode
     * block-character QR rows so vanilla/server-only clients get a picture, while the same jar on a
     * client replaces the screen with a fitted QR card), {@code client} (client-side QR only), or
     * {@code off} (no QR). Unknown values fall back to {@code text}.
     */
    public final String qrMode;

    public Config(boolean enabled, String apiUrl, String apiKey, String siteUrl, int timeoutMs, boolean failOpen) {
        this(enabled, apiUrl, apiKey, siteUrl, timeoutMs, failOpen, DEFAULT_QR_MODE);
    }

    public Config(
            boolean enabled,
            String apiUrl,
            String apiKey,
            String siteUrl,
            int timeoutMs,
            boolean failOpen,
            String qrMode) {
        this.enabled = enabled;
        this.apiUrl = apiUrl == null ? "" : apiUrl.trim();
        this.apiKey = apiKey == null ? "" : apiKey;
        this.siteUrl = normalizeSiteUrl(siteUrl);
        this.timeoutMs = normalizeTimeout(timeoutMs);
        this.failOpen = failOpen;
        this.qrMode = normalizeQrMode(qrMode);
    }

    public static Config defaults() {
        return new Config(true, DEFAULT_API_URL, PLACEHOLDER_API_KEY, DEFAULT_SITE_URL, DEFAULT_TIMEOUT_MS, false);
    }

    public static Config loadOrCreate(Path configDir) {
        Path file = configDir.resolve(FILE_NAME);
        try {
            if (!Files.exists(file)) {
                Files.createDirectories(configDir);
                Files.writeString(file, GSON.toJson(defaults()), StandardCharsets.UTF_8);
                LOGGER.info("Created default configuration at {}", file);
                return defaults();
            }
            String content = Files.readString(file, StandardCharsets.UTF_8);
            return fromJson(content);
        } catch (IOException e) {
            LOGGER.error("Could not read configuration {}: {}", file, e.getClass().getSimpleName());
            return defaults();
        }
    }

    public boolean isUsable() {
        return enabled
                && apiUrl != null && !apiUrl.isBlank()
                && apiKey != null && !apiKey.isBlank()
                && !apiKey.equals(PLACEHOLDER_API_KEY);
    }

    private static Config fromJson(String content) {
        try {
            JsonElement element = JsonParser.parseString(content);
            if (element == null || !element.isJsonObject()) {
                LOGGER.error("Invalid configuration (expected a JSON object); keeping file and using defaults");
                return defaults();
            }
            JsonObject object = element.getAsJsonObject();
            Config fallback = defaults();
            return new Config(
                    booleanValue(object, "enabled", fallback.enabled),
                    stringValue(object, "apiUrl", fallback.apiUrl),
                    stringValue(object, "apiKey", fallback.apiKey),
                    stringValue(object, "siteUrl", fallback.siteUrl),
                    intValue(object, "timeoutMs", fallback.timeoutMs),
                    booleanValue(object, "failOpen", fallback.failOpen),
                    stringValue(object, "qrMode", fallback.qrMode));
        } catch (RuntimeException e) {
            LOGGER.error(
                    "Invalid configuration JSON ({}); keeping file and using defaults",
                    e.getClass().getSimpleName());
            return defaults();
        }
    }

    private static boolean booleanValue(JsonObject object, String key, boolean fallback) {
        JsonElement element = object.get(key);
        if (element != null && element.isJsonPrimitive() && element.getAsJsonPrimitive().isBoolean()) {
            return element.getAsBoolean();
        }
        return fallback;
    }

    private static String stringValue(JsonObject object, String key, String fallback) {
        JsonElement element = object.get(key);
        if (element != null && element.isJsonPrimitive() && element.getAsJsonPrimitive().isString()) {
            return element.getAsString();
        }
        return fallback;
    }

    private static int intValue(JsonObject object, String key, int fallback) {
        JsonElement element = object.get(key);
        if (element != null && element.isJsonPrimitive() && element.getAsJsonPrimitive().isNumber()) {
            try {
                return element.getAsInt();
            } catch (NumberFormatException e) {
                return fallback;
            }
        }
        return fallback;
    }

    private static int normalizeTimeout(int timeoutMs) {
        if (timeoutMs <= 0) {
            return DEFAULT_TIMEOUT_MS;
        }
        return Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, timeoutMs));
    }

    private static String normalizeSiteUrl(String siteUrl) {
        if (siteUrl == null) {
            return "";
        }
        return siteUrl.trim().replaceAll("/+$", "");
    }

    static String normalizeQrMode(String qrMode) {
        if (qrMode == null) {
            return DEFAULT_QR_MODE;
        }
        String value = qrMode.trim().toLowerCase(java.util.Locale.ROOT);
        return switch (value) {
            case QR_MODE_CLIENT, QR_MODE_TEXT, QR_MODE_OFF -> value;
            default -> DEFAULT_QR_MODE;
        };
    }

    @Override
    public boolean equals(Object other) {
        if (this == other) {
            return true;
        }
        if (!(other instanceof Config that)) {
            return false;
        }
        return enabled == that.enabled
                && timeoutMs == that.timeoutMs
                && failOpen == that.failOpen
                && Objects.equals(apiUrl, that.apiUrl)
                && Objects.equals(apiKey, that.apiKey)
                && Objects.equals(siteUrl, that.siteUrl)
                && Objects.equals(qrMode, that.qrMode);
    }

    @Override
    public int hashCode() {
        return Objects.hash(enabled, apiUrl, apiKey, siteUrl, timeoutMs, failOpen, qrMode);
    }
}
