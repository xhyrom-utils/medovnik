package dev.xhyrom.medovnik.auth;

public final class Messages {
    private Messages() {
    }

    public static String deny(String reason, String nick, String siteUrl) {
        String url = normalizeSiteUrl(siteUrl);
        String safeNick = nick == null ? "" : nick;
        if (reason == null) {
            return unknown(url);
        }
        return switch (reason) {
            case "not_linked" -> "This Minecraft username isn't linked through Medovník. Sign in at " + url + ".";
            case "no_ip" -> "We don't have an IP saved for " + safeNick
                    + " yet. Sign in at " + url + " to update it.";
            case "ip_mismatch" -> "Your IP doesn't match the IP saved for " + safeNick
                    + ". Sign in at " + url + " to update it.";
            default -> unknown(url);
        };
    }

    public static String unavailable() {
        return "Couldn't verify your access through Medovník. Please try again in a moment, or contact the admin.";
    }

    public static String missingConfig() {
        return "Medovník access isn't configured yet. Please contact the admin.";
    }

    private static String unknown(String url) {
        return "Access through Medovník was denied. Sign in at " + url + " and check your account.";
    }

    private static String normalizeSiteUrl(String siteUrl) {
        if (siteUrl == null) {
            return "";
        }
        return siteUrl.trim().replaceAll("/+$", "");
    }
}
