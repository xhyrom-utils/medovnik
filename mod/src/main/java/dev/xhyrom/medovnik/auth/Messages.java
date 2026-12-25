package dev.xhyrom.medovnik.auth;

public final class Messages {
    private Messages() {
    }

    /**
     * All normal denial reasons (not linked, no IP saved, IP changed) use the same short, friendly
     * verification prompt. The QR code and highlighted URL both open {@code <siteUrl>/verify}, which
     * starts Discord login and then lands on the profile page to update the IP automatically.
     */
    public static String deny(String reason, String nick, String siteUrl) {
        return verify(siteUrl);
    }

    public static String verify(String siteUrl) {
        String url = normalizeSiteUrl(siteUrl);
        if (url.isEmpty()) {
            return "Verify your access to join the server.";
        }
        String target = url.endsWith("/verify") ? url : url + "/verify";
        return "Verify your access to join the server.\n" + target;
    }

    public static String unavailable() {
        return "We couldn't verify you right now. Please try again in a moment.";
    }

    public static String missingConfig() {
        return "Medovník isn't set up yet. Please contact the admin.";
    }

    private static String normalizeSiteUrl(String siteUrl) {
        if (siteUrl == null) {
            return "";
        }
        return siteUrl.trim().replaceAll("/+$", "");
    }
}
