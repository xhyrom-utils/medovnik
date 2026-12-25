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

        assertTrue(message.contains("Tento Minecraft nick nie je prepojený cez Medovník."));
        assertTrue(message.contains("https://mc.example.test"));
        assertFalse(message.contains("https://mc.example.test//"));
        assertEquals(
                "Tento Minecraft nick nie je prepojený cez Medovník. Prihlás sa na https://mc.example.test.",
                message);
    }

    @Test
    void noIpContainsNickUrlAndExactText() {
        String message = Messages.deny("no_ip", NICK, SITE_URL);

        assertTrue(message.contains(NICK));
        assertTrue(message.contains("https://mc.example.test"));
        assertFalse(message.contains("https://mc.example.test//"));
        assertEquals(
                "Pre nick Samo_Nozky ešte nemáme uloženú IP. Prihlás sa na https://mc.example.test a aktualizuj si ju.",
                message);
    }

    @Test
    void ipMismatchContainsNickUrlAndExactText() {
        String message = Messages.deny("ip_mismatch", NICK, SITE_URL);

        assertTrue(message.contains(NICK));
        assertTrue(message.contains("https://mc.example.test"));
        assertFalse(message.contains("https://mc.example.test//"));
        assertTrue(message.contains("Tvoja IP sa nezhoduje s uloženou IP pre Samo_Nozky."));
        assertEquals(
                "Tvoja IP sa nezhoduje s uloženou IP pre Samo_Nozky. Prihlás sa na https://mc.example.test a aktualizuj si ju.",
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
                "Overenie vstupu cez Medovník zlyhalo. Skús to o čo chvíľu znova, alebo sa ozvi adminovi.",
                unavailable);

        assertFalse(missingConfig.isBlank());
        assertFalse(missingConfig.contains("null"));
        assertEquals("Vstup cez Medovník nie je nakonfigurovaný. Ozvi sa adminovi.", missingConfig);
    }
}
