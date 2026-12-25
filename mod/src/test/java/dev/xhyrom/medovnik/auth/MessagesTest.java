package dev.xhyrom.medovnik.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class MessagesTest {
    private static final String SITE_URL = "https://mc.example.test/";
    private static final String NICK = "Steve";
    private static final String VERIFY =
            "Verify your access to join the server.\nhttps://mc.example.test/verify";

    @Test
    void allNormalDenyReasonsUseTheSameShortVerificationPrompt() {
        for (String reason : new String[] {"not_linked", "no_ip", "ip_mismatch", "something_else"}) {
            String message = Messages.deny(reason, NICK, SITE_URL);

            assertEquals(VERIFY, message);
            assertTrue(message.contains("https://mc.example.test/verify"));
            assertFalse(message.contains("https://mc.example.test//"));
            assertFalse(message.toLowerCase().contains("doesn't match"));
            assertFalse(message.contains("IP saved"));
        }
    }

    @Test
    void verifyDoesNotDuplicateTheVerifyPathOrTrailingSlash() {
        assertEquals(VERIFY, Messages.verify("https://mc.example.test"));
        assertEquals(VERIFY, Messages.verify("https://mc.example.test/verify"));
        assertEquals(VERIFY, Messages.verify("https://mc.example.test/verify/"));
        assertEquals("Verify your access to join the server.\nhttps://mc.example.test/verify", Messages.deny("no_ip", "", "https://mc.example.test"));
    }

    @Test
    void verifyWithoutSiteUrlStillReturnsACleanPrompt() {
        assertEquals("Verify your access to join the server.", Messages.verify(null));
        assertEquals("Verify your access to join the server.", Messages.verify(""));
        assertEquals("Verify your access to join the server.", Messages.verify("   "));
        assertEquals("Verify your access to join the server.", Messages.deny("not_linked", NICK, null));
    }

    @Test
    void unavailableAndMissingConfigAreShortCleanAndDoNotContainNull() {
        assertEquals("We couldn't verify you right now. Please try again in a moment.", Messages.unavailable());
        assertEquals("Medovník isn't set up yet. Please contact the admin.", Messages.missingConfig());
        assertFalse(Messages.unavailable().contains("null"));
        assertFalse(Messages.missingConfig().contains("null"));
    }
}
