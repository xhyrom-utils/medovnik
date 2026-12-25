package dev.xhyrom.medovnik.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class CheckServiceTest {
    private static final String API_KEY = "test-key";
    private static final String SITE_URL = "https://mc.example.test";
    private static final String NICK = "Samo_Nozky";
    private static final String IP = "85.248.12.34";

    private static final class TestServer implements AutoCloseable {
        final HttpServer server;
        final ExecutorService executor;

        TestServer(HttpHandler handler) throws IOException {
            executor = Executors.newCachedThreadPool();
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/api/check", handler);
            server.setExecutor(executor);
            server.start();
        }

        String apiUrl() {
            return "http://127.0.0.1:" + server.getAddress().getPort() + "/api/check";
        }

        @Override
        public void close() {
            server.stop(0);
            executor.shutdownNow();
        }
    }

    private static void respond(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(bytes);
        }
    }

    private static Config config(TestServer server, boolean enabled, boolean failOpen, int timeoutMs, String apiKey) {
        return new Config(enabled, server.apiUrl(), apiKey, SITE_URL + "/", timeoutMs, failOpen);
    }

    private static CheckService service(TestServer server, boolean failOpen, int timeoutMs) {
        return new CheckService(config(server, true, failOpen, timeoutMs, API_KEY));
    }

    @Test
    void allowSendsExpectedRequestAndAllows() throws Exception {
        AtomicReference<String> method = new AtomicReference<>();
        AtomicReference<String> auth = new AtomicReference<>();
        AtomicReference<String> contentType = new AtomicReference<>();
        AtomicReference<String> accept = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();

        try (TestServer server = new TestServer(exchange -> {
            method.set(exchange.getRequestMethod());
            auth.set(exchange.getRequestHeaders().getFirst("Authorization"));
            contentType.set(exchange.getRequestHeaders().getFirst("Content-Type"));
            accept.set(exchange.getRequestHeaders().getFirst("Accept"));
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            respond(exchange, 200, "{\"allow\":true}");
        })) {
            CheckDecision decision = service(server, false, 2000).check(NICK, IP);

            assertTrue(decision.allow());
            assertEquals("POST", method.get());
            assertEquals("Bearer test-key", auth.get());
            assertNotNull(contentType.get());
            assertTrue(contentType.get().startsWith("application/json"));
            assertEquals("application/json", accept.get());

            JsonObject json = JsonParser.parseString(body.get()).getAsJsonObject();
            assertEquals(NICK, json.get("mcName").getAsString());
            assertEquals(IP, json.get("ip").getAsString());
            assertEquals(2, json.size());
        }
    }

    @Test
    void denyWithIpMismatchReturnsEnglishMessage() throws Exception {
        try (TestServer server = new TestServer(exchange -> respond(exchange, 200, "{\"allow\":false,\"reason\":\"ip_mismatch\"}"))) {
            CheckDecision decision = service(server, false, 2000).check(NICK, IP);

            assertFalse(decision.allow());
            assertEquals("ip_mismatch", decision.reason());
            assertTrue(decision.message().contains("Your IP doesn't match the IP saved for Samo_Nozky."));
            assertTrue(decision.message().contains(SITE_URL));
            assertFalse(decision.message().contains(SITE_URL + "//"));
            assertEquals(Messages.deny("ip_mismatch", NICK, SITE_URL), decision.message());
        }
    }

    @Test
    void denyNotLinkedReturnsEnglishMessage() throws Exception {
        try (TestServer server = new TestServer(exchange -> respond(exchange, 200, "{\"allow\":false,\"reason\":\"not_linked\"}"))) {
            CheckDecision decision = service(server, false, 2000).check(NICK, IP);

            assertFalse(decision.allow());
            assertEquals("not_linked", decision.reason());
            assertTrue(decision.message().contains("This Minecraft username isn't linked through Medovník."));
            assertTrue(decision.message().contains(SITE_URL));
            assertEquals(Messages.deny("not_linked", NICK, SITE_URL), decision.message());
        }
    }

    @Test
    void denyNoIpReturnsEnglishMessage() throws Exception {
        try (TestServer server = new TestServer(exchange -> respond(exchange, 200, "{\"allow\":false,\"reason\":\"no_ip\"}"))) {
            CheckDecision decision = service(server, false, 2000).check(NICK, IP);

            assertFalse(decision.allow());
            assertEquals("no_ip", decision.reason());
            assertTrue(decision.message().contains(NICK));
            assertTrue(decision.message().contains("We don't have an IP saved for Samo_Nozky yet."));
            assertTrue(decision.message().contains(SITE_URL));
            assertEquals(Messages.deny("no_ip", NICK, SITE_URL), decision.message());
        }
    }

    @Test
    void denyWithoutReasonFallsBackToDenied() throws Exception {
        try (TestServer server = new TestServer(exchange -> respond(exchange, 200, "{\"allow\":false}"))) {
            CheckDecision decision = service(server, false, 2000).check(NICK, IP);

            assertFalse(decision.allow());
            assertEquals("denied", decision.reason());
            assertFalse(decision.message().isBlank());
            assertTrue(decision.message().contains(SITE_URL));
        }
    }

    @Test
    void unauthorizedIsUnavailableWhenFailClosed() throws Exception {
        try (TestServer server = new TestServer(exchange -> respond(exchange, 401, "{\"error\":\"unauthorized\"}"))) {
            CheckDecision decision = service(server, false, 2000).check(NICK, IP);

            assertFalse(decision.allow());
            assertEquals("unavailable", decision.reason());
            assertEquals(Messages.unavailable(), decision.message());
            assertFalse(decision.message().contains(API_KEY));
        }
    }

    @Test
    void unauthorizedAllowsWhenFailOpen() throws Exception {
        try (TestServer server = new TestServer(exchange -> respond(exchange, 401, "{\"error\":\"unauthorized\"}"))) {
            CheckDecision decision = service(server, true, 2000).check(NICK, IP);

            assertTrue(decision.allow());
        }
    }

    @Test
    void forbiddenAllowsWhenFailOpenAndDeniesWhenFailClosed() throws Exception {
        HttpHandler handler = exchange -> respond(exchange, 403, "{\"error\":\"forbidden\"}");

        try (TestServer server = new TestServer(handler)) {
            CheckDecision denied = service(server, false, 2000).check(NICK, IP);
            assertFalse(denied.allow());
            assertEquals("unavailable", denied.reason());
            assertEquals(Messages.unavailable(), denied.message());
        }

        try (TestServer server = new TestServer(handler)) {
            CheckDecision allowed = service(server, true, 2000).check(NICK, IP);
            assertTrue(allowed.allow());
        }
    }

    @Test
    void serverErrorIsUnavailableWhenFailClosed() throws Exception {
        try (TestServer server = new TestServer(exchange -> respond(exchange, 500, "{\"error\":\"server_error\"}"))) {
            CheckDecision decision = service(server, false, 2000).check(NICK, IP);

            assertFalse(decision.allow());
            assertEquals("unavailable", decision.reason());
            assertEquals(Messages.unavailable(), decision.message());
        }
    }

    @Test
    void serverErrorAllowsWhenFailOpen() throws Exception {
        try (TestServer server = new TestServer(exchange -> respond(exchange, 500, "{\"error\":\"server_error\"}"))) {
            CheckDecision decision = service(server, true, 2000).check(NICK, IP);

            assertTrue(decision.allow());
        }
    }

    @Test
    void malformedJsonIsUnavailableWhenFailClosed() throws Exception {
        try (TestServer server = new TestServer(exchange -> respond(exchange, 200, "not-json"))) {
            CheckDecision decision = service(server, false, 2000).check(NICK, IP);

            assertFalse(decision.allow());
            assertEquals("unavailable", decision.reason());
            assertEquals(Messages.unavailable(), decision.message());
        }
    }

    @Test
    void malformedJsonAllowsWhenFailOpen() throws Exception {
        try (TestServer server = new TestServer(exchange -> respond(exchange, 200, "not-json"))) {
            CheckDecision decision = service(server, true, 2000).check(NICK, IP);

            assertTrue(decision.allow());
        }
    }

    @Test
    void timeoutIsUnavailableWhenFailClosed() throws Exception {
        try (TestServer server = new TestServer(exchange -> {
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            respond(exchange, 200, "{\"allow\":true}");
        })) {
            CheckDecision decision = service(server, false, 150).check(NICK, IP);

            assertFalse(decision.allow());
            assertEquals("unavailable", decision.reason());
            assertEquals(Messages.unavailable(), decision.message());
        }
    }

    @Test
    void timeoutAllowsWhenFailOpen() throws Exception {
        try (TestServer server = new TestServer(exchange -> {
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            respond(exchange, 200, "{\"allow\":true}");
        })) {
            CheckDecision decision = service(server, true, 150).check(NICK, IP);

            assertTrue(decision.allow());
        }
    }

    @Test
    void unusableConfigWithFailClosedDeniesWithMissingConfigMessage() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        try (TestServer server = new TestServer(exchange -> {
            calls.incrementAndGet();
            respond(exchange, 200, "{\"allow\":true}");
        })) {
            Config config = config(server, true, false, 1000, "REPLACE_WITH_PLUGIN_API_KEY");
            CheckDecision decision = new CheckService(config).check(NICK, IP);

            assertFalse(decision.allow());
            assertEquals("unavailable", decision.reason());
            assertEquals(Messages.missingConfig(), decision.message());
            assertEquals(0, calls.get());
        }
    }

    @Test
    void defaultsWithFailClosedDeniesWithMissingConfigMessage() {
        CheckDecision decision = new CheckService(Config.defaults()).check(NICK, IP);

        assertFalse(decision.allow());
        assertEquals("unavailable", decision.reason());
        assertEquals(Messages.missingConfig(), decision.message());
    }

    @Test
    void unusableConfigWithFailOpenAllowsWithoutHttpCall() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        try (TestServer server = new TestServer(exchange -> {
            calls.incrementAndGet();
            respond(exchange, 200, "{\"allow\":false,\"reason\":\"ip_mismatch\"}");
        })) {
            Config config = config(server, true, true, 1000, "REPLACE_WITH_PLUGIN_API_KEY");
            CheckDecision decision = new CheckService(config).check(NICK, IP);

            assertTrue(decision.allow());
            assertEquals(0, calls.get());
        }
    }

    @Test
    void disabledConfigAllowsWithoutHttpCall() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        try (TestServer server = new TestServer(exchange -> {
            calls.incrementAndGet();
            respond(exchange, 500, "{\"error\":\"server_error\"}");
        })) {
            Config config = config(server, false, false, 1000, API_KEY);
            CheckDecision decision = new CheckService(config).check(NICK, IP);

            assertTrue(decision.allow());
            assertEquals(0, calls.get());
        }
    }
}
