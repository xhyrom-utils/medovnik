package dev.xhyrom.medovnik.auth;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;
import java.util.EnumMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import net.minecraft.text.MutableText;
import net.minecraft.text.Style;
import net.minecraft.text.Text;
import net.minecraft.text.TextColor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Builds the styled disconnect text shown to a denied player:
 *
 * <pre>
 * Medovník            (bold, honey gradient #F3DBA2 → #D79C3E, matching the server MOTD)
 * Your IP doesn't match the IP saved for Steve. Sign in at https://… (honey URL)
 * ██▀▀▀██…            (Unicode full-block QR rows, when QR is enabled)
 * </pre>
 *
 * <p>QR handling is controlled by {@link Config#qrMode}: by default ({@code text}) the QR is
 * appended as Unicode full-block characters so vanilla/server-only clients get a scannable picture;
 * the text also starts with an invisible zero-width marker so the same jar installed on a client
 * can replace the screen with a fitted QR card at any GUI scale. {@code client} omits the visible
 * block rows and {@code off} disables QR entirely.
 */
public final class KickText {
    /** Four zero-width non-joiners (0 px advance in the vanilla font) used as a client-side signal. */
    public static final String CLIENT_MARKER = "\u200c\u200c\u200c\u200c";

    static final int BRAND_LIGHT = 0xF3DBA2;
    static final int BRAND_DARK = 0xD79C3E;
    private static final int MESSAGE_COLOR = 0xFFF6E6;
    private static final int LINK_COLOR = 0xFFC85C;
    private static final String BRAND = "Medovník";
    private static final char BLOCK = '\u2588';
    private static final Pattern URL_PATTERN = Pattern.compile("https?://[^\\s]+");
    private static final Style MESSAGE_STYLE = Style.EMPTY.withColor(TextColor.fromRgb(MESSAGE_COLOR));
    private static final Style LINK_STYLE =
            Style.EMPTY.withColor(TextColor.fromRgb(LINK_COLOR)).withBold(true);
    private static final Style LIGHT_BLOCK = Style.EMPTY.withColor(TextColor.fromRgb(0xFFFFFF));
    private static final Style DARK_BLOCK = Style.EMPTY.withColor(TextColor.fromRgb(0x1A0D08));
    private static final int QUIET_ZONE = 4;

    private static final Logger LOGGER = LoggerFactory.getLogger("Medovnik Auth");

    private KickText() {
    }

    /**
     * Returns the QR payload for the configured site, or {@code null} when the site URL is empty or
     * still the example placeholder. The QR opens {@code <siteUrl>/verify}, the same URL that
     * appears in the message; that endpoint starts Discord login and returns to the profile page,
     * where the IP is updated automatically.
     */
    static String qrContent(String siteUrl) {
        if (siteUrl == null) {
            return null;
        }
        String base = siteUrl.trim().replaceAll("/+$", "");
        if (base.isEmpty() || base.equals(Config.DEFAULT_SITE_URL)) {
            return null;
        }
        return base.endsWith("/verify") ? base : base + "/verify";
    }

    static BitMatrix encode(String content) throws WriterException {
        Map<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
        hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.L);
        hints.put(EncodeHintType.CHARACTER_SET, "UTF-8");
        hints.put(EncodeHintType.MARGIN, QUIET_ZONE);
        return new QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, 0, 0, hints);
    }

    public static Text build(String message, String siteUrl) {
        return build(message, siteUrl, Config.DEFAULT_QR_MODE);
    }

    /**
     * Builds the full kick text. If no real site URL is configured or the QR code cannot be
     * generated, the styled message is still returned so the player can read and type the URL.
     */
    public static Text build(String message, String siteUrl, String qrMode) {
        String safeMessage = message == null ? "" : message;
        String content = qrContent(siteUrl);
        String mode = Config.normalizeQrMode(qrMode);
        boolean qrPossible = content != null && !Config.QR_MODE_OFF.equals(mode);

        BitMatrix matrix = null;
        if (qrPossible) {
            try {
                matrix = encode(content);
            } catch (WriterException | RuntimeException e) {
                LOGGER.warn("Could not build kick QR code: {}", e.getClass().getSimpleName());
                qrPossible = false;
            }
        }

        MutableText root = Text.empty();
        if (qrPossible) {
            root.append(Text.literal(CLIENT_MARKER));
        }
        root.append(brandLine());
        root.append(Text.literal("\n"));
        root.append(styledMessage(safeMessage));

        if (qrPossible && Config.QR_MODE_TEXT.equals(mode) && matrix != null) {
            root.append(Text.literal("\n\n"));
            root.append(blocks(matrix));
        }
        return root;
    }

    /**
     * Extracts the site URL from a Medovník kick text for the optional client-side QR overlay.
     * Returns {@code null} when the text has no marker or no URL.
     */
    public static String extractUrl(String kickText) {
        if (kickText == null || !kickText.startsWith(CLIENT_MARKER)) {
            return null;
        }
        String body = kickText.substring(CLIENT_MARKER.length());
        Matcher matcher = URL_PATTERN.matcher(body);
        if (!matcher.find()) {
            return null;
        }
        String url = matcher.group();
        while (!url.isEmpty() && ".,;:!?)]}".indexOf(url.charAt(url.length() - 1)) >= 0) {
            url = url.substring(0, url.length() - 1);
        }
        return url.startsWith("http://") || url.startsWith("https://") ? url : null;
    }

    public static boolean hasClientMarker(String kickText) {
        return kickText != null && kickText.startsWith(CLIENT_MARKER);
    }

    static String stripClientMarker(String kickText) {
        return hasClientMarker(kickText) ? kickText.substring(CLIENT_MARKER.length()) : kickText;
    }

    /**
     * Returns only the denial message (without the marker, the brand/divider header or any appended
     * text-mode QR rows), for the client-side custom kick screen.
     */
    static String extractBody(String kickText) {
        String body = stripClientMarker(kickText);
        String header = BRAND + "\n";
        if (body.startsWith(header)) {
            body = body.substring(header.length());
        }
        int blocks = body.indexOf("\n\n");
        if (blocks >= 0) {
            body = body.substring(0, blocks);
        }
        return body;
    }

    static MutableText brandLine() {
        MutableText line = Text.empty();
        int[] codePoints = BRAND.codePoints().toArray();
        for (int i = 0; i < codePoints.length; i++) {
            double t = codePoints.length <= 1 ? 0.0 : (double) i / (codePoints.length - 1);
            int color = lerpColor(BRAND_LIGHT, BRAND_DARK, t);
            String glyph = new String(Character.toChars(codePoints[i]));
            line.append(
                    Text.literal(glyph)
                            .setStyle(Style.EMPTY.withBold(true).withColor(TextColor.fromRgb(color))));
        }
        return line;
    }

    static MutableText styledMessage(String message) {
        MutableText line = Text.empty();
        Matcher matcher = URL_PATTERN.matcher(message);
        int last = 0;
        while (matcher.find()) {
            if (matcher.start() > last) {
                line.append(Text.literal(message.substring(last, matcher.start())).setStyle(MESSAGE_STYLE));
            }
            line.append(Text.literal(matcher.group()).setStyle(LINK_STYLE));
            last = matcher.end();
        }
        if (last < message.length()) {
            line.append(Text.literal(message.substring(last)).setStyle(MESSAGE_STYLE));
        }
        return line;
    }

    static int lerpColor(int from, int to, double t) {
        double clamped = Math.max(0.0, Math.min(1.0, t));
        int r = (int) Math.round(((from >> 16) & 0xFF) + (((to >> 16) & 0xFF) - ((from >> 16) & 0xFF)) * clamped);
        int g = (int) Math.round(((from >> 8) & 0xFF) + (((to >> 8) & 0xFF) - ((from >> 8) & 0xFF)) * clamped);
        int b = (int) Math.round((from & 0xFF) + ((to & 0xFF) - (from & 0xFF)) * clamped);
        return (r << 16) | (g << 8) | b;
    }

    private static MutableText blocks(BitMatrix matrix) {
        MutableText block = Text.empty();
        int width = matrix.getWidth();
        int height = matrix.getHeight();
        for (int y = 0; y < height; y++) {
            boolean dark = matrix.get(0, y);
            StringBuilder run = new StringBuilder();
            MutableText line = Text.empty();
            for (int x = 0; x < width; x++) {
                boolean nextDark = matrix.get(x, y);
                if (nextDark != dark) {
                    line.append(Text.literal(run.toString()).setStyle(dark ? DARK_BLOCK : LIGHT_BLOCK));
                    run.setLength(0);
                    dark = nextDark;
                }
                run.append(BLOCK);
            }
            line.append(Text.literal(run.toString()).setStyle(dark ? DARK_BLOCK : LIGHT_BLOCK));
            block.append(line);
            if (y < height - 1) {
                block.append(Text.literal("\n"));
            }
        }
        return block;
    }
}
