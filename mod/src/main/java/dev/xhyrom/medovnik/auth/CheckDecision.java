package dev.xhyrom.medovnik.auth;

/**
 * Immutable decision returned by the Medovník API check.
 *
 * <p>Java does not allow a static factory {@code allow()} next to the record accessor
 * {@code allow()}, so the allowing factory is named {@link #allowed()}.
 */
public record CheckDecision(boolean allow, String reason, String message) {
    public static CheckDecision allowed() {
        return new CheckDecision(true, "allowed", null);
    }

    public static CheckDecision deny(String reason, String message) {
        return new CheckDecision(false, reason, message);
    }
}
