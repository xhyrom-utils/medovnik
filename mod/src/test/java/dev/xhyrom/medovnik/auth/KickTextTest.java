package dev.xhyrom.medovnik.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.zxing.common.BitMatrix;
import net.minecraft.text.Text;
import org.junit.jupiter.api.Test;

class KickTextTest {
    private static final String VERIFY_URL = "https://mc.example.test/verify";
    private static final String MESSAGE = "Verify your access to join the server.\n" + VERIFY_URL;
    private static final String HEADER = "Medovník\n";

    @Test
    void qrContentTargetsVerifyEndpointAndSkipsOnlyBlankSite() {
        assertEquals(VERIFY_URL, KickText.qrContent("https://mc.example.test/"));
        assertEquals(VERIFY_URL, KickText.qrContent("  https://mc.example.test  "));
        assertEquals(VERIFY_URL, KickText.qrContent("https://mc.example.test/verify"));
        assertEquals(VERIFY_URL, KickText.qrContent("https://mc.example.test/verify/"));
        assertEquals("https://medovnik.xhyrom.dev/verify", KickText.qrContent(Config.DEFAULT_SITE_URL));
        assertEquals("https://medovnik.xhyrom.dev/verify", KickText.qrContent(Config.DEFAULT_SITE_URL + "/"));
        assertNull(KickText.qrContent(null));
        assertNull(KickText.qrContent(""));
        assertNull(KickText.qrContent("   "));
    }

    @Test
    void qrMatrixIsSquareWithQuietZoneAndBothColours() throws Exception {
        BitMatrix matrix = KickText.encode(VERIFY_URL);
        int size = matrix.getWidth();
        assertEquals(size, matrix.getHeight());
        assertTrue(size >= 21, "QR with a 4-module quiet zone should be at least 21 modules wide");

        for (int i = 0; i < size; i++) {
            for (int q = 0; q < 4; q++) {
                assertFalse(matrix.get(i, q), "top quiet zone");
                assertFalse(matrix.get(i, size - 1 - q), "bottom quiet zone");
                assertFalse(matrix.get(q, i), "left quiet zone");
                assertFalse(matrix.get(size - 1 - q, i), "right quiet zone");
            }
        }

        int dark = 0;
        for (int y = 0; y < size; y++) {
            for (int x = 0; x < size; x++) {
                if (matrix.get(x, y)) {
                    dark++;
                }
            }
        }
        assertTrue(dark > 0, "QR must contain dark modules");
        assertTrue(dark < size * size, "QR must contain light modules");
    }

    @Test
    void defaultModeRendersVanillaQrBlocksAndClientMarker() {
        Text text = KickText.build(MESSAGE, "https://mc.example.test/");
        String plain = text.getString();

        assertTrue(plain.startsWith(KickText.CLIENT_MARKER + HEADER + MESSAGE + "\n\n"));
        assertTrue(plain.contains("\u2588"), "default mode must append full-block QR rows for vanilla clients");
        int lines = plain.split("\n", -1).length;
        assertTrue(lines > 35, "expected a full QR grid, got " + lines + " lines");
        assertEquals(VERIFY_URL, KickText.extractUrl(plain));
        assertEquals(MESSAGE, KickText.extractBody(plain));
    }

    @Test
    void clientModeAddsMarkerButNoVisibleBlocks() {
        Text text = KickText.build(MESSAGE, "https://mc.example.test/", Config.QR_MODE_CLIENT);
        String plain = text.getString();

        assertEquals(KickText.CLIENT_MARKER + HEADER + MESSAGE, plain);
        assertFalse(plain.contains("\u2588"), "client mode must not append block QR rows");
        assertEquals(VERIFY_URL, KickText.extractUrl(plain));
        assertEquals(MESSAGE, KickText.extractBody(plain));
    }

    @Test
    void offModeShowsStyledMessageWithoutMarkerOrQr() {
        Text text = KickText.build(MESSAGE, "https://mc.example.test/", Config.QR_MODE_OFF);
        String plain = text.getString();

        assertEquals(HEADER + MESSAGE, plain);
        assertFalse(plain.contains(KickText.CLIENT_MARKER));
        assertFalse(plain.contains("\u2588"));
        assertNull(KickText.extractUrl(plain));
    }

    @Test
    void buildWithoutSiteFallsBackToStyledMessageOnly() {
        String plainMessage = "We couldn't verify you right now. Please try again in a moment.";
        for (String site : new String[] {null, "", "   "}) {
            Text text = KickText.build(plainMessage, site);
            String plain = text.getString();

            assertEquals(HEADER + plainMessage, plain);
            assertFalse(plain.contains(KickText.CLIENT_MARKER));
            assertFalse(plain.contains("\u2588"));
            assertNull(KickText.extractUrl(plain));
        }
        assertEquals(HEADER, KickText.build(null, "").getString());
    }

    @Test
    void defaultSiteUrlIsTheRealWebsiteAndGetsAQrCode() {
        String message = Messages.verify(Config.DEFAULT_SITE_URL);
        Text text = KickText.build(message, Config.DEFAULT_SITE_URL);
        String plain = text.getString();

        assertTrue(plain.startsWith(KickText.CLIENT_MARKER + HEADER + message + "\n\n"));
        assertTrue(plain.contains("\u2588"));
        assertEquals("https://medovnik.xhyrom.dev/verify", KickText.extractUrl(plain));
        assertEquals("https://medovnik.xhyrom.dev/verify", KickText.qrContent(Config.DEFAULT_SITE_URL));
    }

    @Test
    void extractUrlRequiresMarkerAndStripsSentencePunctuation() {
        assertNull(KickText.extractUrl(null));
        assertNull(KickText.extractUrl("Verify at https://mc.example.test/verify."));
        assertNull(KickText.extractUrl(KickText.CLIENT_MARKER + "Contact the admin."));
        assertEquals(
                VERIFY_URL,
                KickText.extractUrl(KickText.CLIENT_MARKER + "Write to https://mc.example.test/verify."));
        assertEquals(
                "http://localhost:8787/app",
                KickText.extractUrl(KickText.CLIENT_MARKER + "Open http://localhost:8787/app, then retry."));
    }

    @Test
    void brandGradientRunsFromMotdLightHoneyToDarkHoney() {
        assertEquals(0xF3DBA2, KickText.lerpColor(KickText.BRAND_LIGHT, KickText.BRAND_DARK, 0.0));
        assertEquals(0xD79C3E, KickText.lerpColor(KickText.BRAND_LIGHT, KickText.BRAND_DARK, 1.0));
        assertEquals(0xE5BC70, KickText.lerpColor(KickText.BRAND_LIGHT, KickText.BRAND_DARK, 0.5));
        assertEquals(0xF3DBA2, KickText.lerpColor(KickText.BRAND_LIGHT, KickText.BRAND_DARK, -1.0));
        assertEquals(0xD79C3E, KickText.lerpColor(KickText.BRAND_LIGHT, KickText.BRAND_DARK, 2.0));
    }
}
