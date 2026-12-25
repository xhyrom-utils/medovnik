package dev.xhyrom.medovnik.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class MessagesTest {
    private static final String SITE_URL = "https://mc.example.test/";
    private static final String NICK = "Samo_Nozky";

    @Test
    void notLinkedContainsUrlWithoutDoubleSlashAndExactText() {
        String message = Messages.deny("not_linked", NICK, SITE_URL);

        assertTrue(message.contains("This Minecraft username isn't linked through Medovník."));
        assertTrue(message.contains("https://mc.example.test"));
        assertFalse(message.contains("https://mc.example.test//"));
        assertEquals(
                "This Minecraft username isn't linked through Medovník. Sign in at https://mc.example.test.",
                message);
    }

    @Test
    void noIpContainsNickUrlAndExactText() {
        String message = Messages.deny("no_ip", NICK, SITE_URL);

        assertTrue(message.contains(NICK));
        assertTrue(message.contains("https://mc.example.test"));
        assertFalse(message.contains("https://mc.example.test//"));
        assertEquals(
                "We don't have an IP saved for Samo_Nozky yet. Sign in at https://mc.example.test to update it.",
                message);
    }

    @Test
    void ipMismatchContainsNickUrlAndExactText() {
        String message = Messages.deny("ip_mismatch", NICK, SITE_URL);

        assertTrue(message.contains(NICK));
        assertTrue(message.contains("https://mc.example.test"));
        assertFalse(message.contains("https://mc.example.test//"));
        assertTrue(message.contains("Your IP doesn't match the IP saved for Samo_Nozky."));
        assertEquals(
                "Your IP doesn't match the IP saved for Samo_Nozky. Sign in at https://mc.example.test to update it.",
                message);
    }

    @Test
    void unknownReasonReturnsNonEmptyMessageWithUrl() {
        String message = Messages.deny("unknown_reason", NICK, "https://mc.example.test");

        assertFalse(message.isBlank());
        assertTrue(message.contains("https://mc.example.test"));
        assertFalse(message.contains("null"));
    }

    @Test
    void unavailableAndMissingConfigAreNonEmptyAndDoNotContainNull() {
        String unavailable = Messages.unavailable();
        String missingConfig = Messages.missingConfig();

        assertFalse(unavailable.isBlank());
        assertFalse(unavailable.contains("null"));
        assertEquals(
                "Couldn't verify your access through Medovník. Please try again in a moment, or contact the admin.",
                unavailable);

        assertFalse(missingConfig.isBlank());
        assertFalse(missingConfig.contains("null"));
        assertEquals("Medovník access isn't configured yet. Please contact the admin.", missingConfig);
    }
}
