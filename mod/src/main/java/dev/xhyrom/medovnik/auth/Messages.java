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
            case "not_linked" -> "Tento Minecraft nick nie je prepojený cez Medovník. Prihlás sa na " + url + ".";
            case "no_ip" -> "Pre nick " + safeNick
                    + " ešte nemáme uloženú IP. Prihlás sa na " + url + " a aktualizuj si ju.";
            case "ip_mismatch" -> "Tvoja IP sa nezhoduje s uloženou IP pre " + safeNick
                    + ". Prihlás sa na " + url + " a aktualizuj si ju.";
            default -> unknown(url);
        };
    }

    public static String unavailable() {
        return "Overenie vstupu cez Medovník zlyhalo. Skús to o čo chvíľu znova, alebo sa ozvi adminovi.";
    }

    public static String missingConfig() {
        return "Vstup cez Medovník nie je nakonfigurovaný. Ozvi sa adminovi.";
    }

    private static String unknown(String url) {
        return "Vstup cez Medovník bol zamietnutý. Prihlás sa na " + url + " a skontroluj si svoj účet.";
    }

    private static String normalizeSiteUrl(String siteUrl) {
        if (siteUrl == null) {
            return "";
        }
        return siteUrl.trim().replaceAll("/+$", "");
    }
}
