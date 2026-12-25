package dev.xhyrom.medovnik.auth;

import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import java.util.List;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.text.OrderedText;

/**
 * Client-only rendering for Medovník kick screens: a branded header (honey gradient name, matching
 * the server MOTD), the styled denial message with highlighted URL, and a crisp honey-framed QR
 * card. Used only when the kick text carries {@link KickText#CLIENT_MARKER}.
 */
public final class ClientKickScreen {
    private static final int WHITE = 0xFFFFFFFF;
    private static final int MODULE_COLOR = 0xFF1A0D08;
    private static final int BORDER_DARK = 0xFF3A1E12;
    private static final int BORDER_HONEY = 0xFFD79C3E;
    private static final int BORDER_LIGHT = 0xFFF3DBA2;
    private static final int BUTTON_AREA = 34;

    private ClientKickScreen() {
    }

    public static boolean handles(String kickText) {
        return KickText.hasClientMarker(kickText);
    }

    public static void render(DrawContext context, TextRenderer textRenderer, int width, int height, String kickText) {
        if (!handles(kickText)) {
            return;
        }
        String body = KickText.extractBody(kickText);
        String url = KickText.extractUrl(kickText);
        int centerX = width / 2;
        int top = Math.max(12, Math.round(height * 0.07f));

        context.drawCenteredTextWithShadow(textRenderer, KickText.brandLine(), centerX, top, WHITE);

        List<OrderedText> lines = textRenderer.wrapLines(KickText.styledMessage(body), Math.max(120, width - 40));
        int y = top + 18;
        for (OrderedText line : lines) {
            context.drawCenteredTextWithShadow(textRenderer, line, centerX, y, WHITE);
            y += 10;
        }

        if (url != null) {
            drawQr(context, width, height, y + 4, url);
        }
    }

    private static void drawQr(DrawContext context, int width, int height, int areaTop, String url) {
        BitMatrix matrix;
        try {
            matrix = KickText.encode(url);
        } catch (WriterException | RuntimeException e) {
            return;
        }

        int modules = matrix.getWidth();
        int areaBottom = height - BUTTON_AREA;
        int availableH = Math.max(modules, areaBottom - areaTop);
        int availableW = Math.max(modules, width - 40);
        int modulePx = Math.max(1, Math.min(availableH, availableW) / modules);
        int size = modulePx * modules;
        int x0 = (width - size) / 2;
        int y0 = areaTop + Math.max(0, (availableH - size) / 2);

        // Honey-framed card. The QR matrix already contains its four-module white quiet zone.
        context.fill(x0 - 6, y0 - 6, x0 + size + 6, y0 + size + 6, BORDER_DARK);
        context.fill(x0 - 4, y0 - 4, x0 + size + 4, y0 + size + 4, BORDER_HONEY);
        context.fill(x0 - 2, y0 - 2, x0 + size + 2, y0 + size + 2, BORDER_LIGHT);
        context.fill(x0, y0, x0 + size, y0 + size, WHITE);

        for (int y = 0; y < modules; y++) {
            int x = 0;
            while (x < modules) {
                if (!matrix.get(x, y)) {
                    x++;
                    continue;
                }
                int end = x + 1;
                while (end < modules && matrix.get(end, y)) {
                    end++;
                }
                context.fill(
                        x0 + x * modulePx,
                        y0 + y * modulePx,
                        x0 + end * modulePx,
                        y0 + (y + 1) * modulePx,
                        MODULE_COLOR);
                x = end;
            }
        }
    }
}
