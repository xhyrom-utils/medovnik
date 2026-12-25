package sk.medovnik.ipguard;

import com.google.gson.Gson;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class CheckService {
    private static final Logger LOGGER = LoggerFactory.getLogger("Medovnik IP Guard");

    private final Config config;
    private final HttpClient httpClient;
    private final Gson gson;

    public CheckService(Config config) {
        this(
                config,
                HttpClient.newBuilder()
                        .connectTimeout(Duration.ofMillis(config.timeoutMs))
                        .followRedirects(HttpClient.Redirect.NEVER)
                        .build(),
                new Gson());
    }

    public CheckService(Config config, HttpClient httpClient, Gson gson) {
        this.config = config;
        this.httpClient = httpClient;
        this.gson = gson;
    }

    public CheckDecision check(String mcName, String ip) {
        if (!config.enabled) {
            return CheckDecision.allowed();
        }
        if (!config.isUsable()) {
            LOGGER.error(
                    "Medovník IP Guard is enabled but configuration is incomplete (apiUrl/apiKey); failOpen={}",
                    config.failOpen);
            return failure(Messages.missingConfig());
        }

        HttpRequest request;
        try {
            JsonObject payload = new JsonObject();
            payload.addProperty("mcName", mcName);
            payload.addProperty("ip", ip);
            String json = gson.toJson(payload);
            request = HttpRequest.newBuilder(URI.create(config.apiUrl))
                    .timeout(Duration.ofMillis(config.timeoutMs))
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .header("Authorization", "Bearer " + config.apiKey)
                    .POST(HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8))
                    .build();
        } catch (IllegalArgumentException e) {
            LOGGER.warn("Could not build API request (check apiUrl/apiKey format)");
            return failure(Messages.unavailable());
        }

        try {
            HttpResponse<String> response = httpClient.send(
                    request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            int status = response.statusCode();
            if (status == 200) {
                return parseResponse(response.body(), mcName);
            }
            if (status == 401 || status == 403) {
                LOGGER.warn("API rejected credentials (HTTP {})", status);
            } else {
                LOGGER.warn("API returned unexpected status HTTP {}", status);
            }
            return failure(Messages.unavailable());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            LOGGER.warn("API request was interrupted");
            return failure(Messages.unavailable());
        } catch (IOException e) {
            LOGGER.warn("API request failed: {}", e.getClass().getSimpleName());
            return failure(Messages.unavailable());
        } catch (JsonParseException e) {
            LOGGER.warn("API returned malformed JSON");
            return failure(Messages.unavailable());
        } catch (RuntimeException e) {
            LOGGER.warn("API response could not be processed: {}", e.getClass().getSimpleName());
            return failure(Messages.unavailable());
        }
    }

    private CheckDecision parseResponse(String body, String mcName) {
        JsonElement root;
        try {
            root = JsonParser.parseString(body);
        } catch (JsonParseException e) {
            LOGGER.warn("API returned malformed JSON");
            return failure(Messages.unavailable());
        }
        if (root == null || !root.isJsonObject()) {
            LOGGER.warn("API response is not a JSON object");
            return failure(Messages.unavailable());
        }
        JsonObject object = root.getAsJsonObject();
        JsonElement allowElement = object.get("allow");
        if (allowElement == null
                || !allowElement.isJsonPrimitive()
                || !allowElement.getAsJsonPrimitive().isBoolean()) {
            LOGGER.warn("API response is missing boolean 'allow'");
            return failure(Messages.unavailable());
        }
        if (allowElement.getAsBoolean()) {
            return CheckDecision.allowed();
        }

        String reason = "denied";
        JsonElement reasonElement = object.get("reason");
        if (reasonElement != null && reasonElement.isJsonPrimitive()) {
            String parsed = reasonElement.getAsString();
            if (!parsed.isBlank()) {
                reason = parsed;
            }
        }
        return CheckDecision.deny(reason, Messages.deny(reason, mcName, config.siteUrl));
    }

    private CheckDecision failure(String message) {
        if (config.failOpen) {
            return CheckDecision.allowed();
        }
        return CheckDecision.deny("unavailable", message);
    }
}
