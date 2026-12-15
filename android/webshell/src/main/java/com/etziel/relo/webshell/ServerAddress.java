package com.etziel.relo.webshell;

import java.net.URI;
import java.util.Locale;

/** Dirección del servidor de la empresa: siempre https, salvo el equipo de pruebas. */
public final class ServerAddress {
    private ServerAddress() { }

    private static boolean isTestHost(String host) {
        return host.equals("localhost") || host.equals("127.0.0.1") || host.equals("10.0.2.2");
    }

    /** Devuelve «esquema://servidor[:puerto]» o null si no es una dirección válida y segura. */
    public static String normalize(String input) {
        if (input == null) return null;
        String text = input.trim();
        if (text.isEmpty() || text.matches(".*\\s.*")) return null;
        if (!text.contains("://")) {
            if (text.matches("(?i)^[a-z][a-z0-9+.-]*:(?!\\d+(/|$)).*")) return null; // javascript:, mailto:…
            String host = text.split("[:/?#]", 2)[0].toLowerCase(Locale.ROOT);
            text = (isTestHost(host) ? "http://" : "https://") + text;
        }
        URI uri;
        try { uri = new URI(text); } catch (Exception failure) { return null; }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
        if (host.isEmpty() || !(scheme.equals("https") || scheme.equals("http"))) return null;
        if (scheme.equals("http") && !isTestHost(host)) return null;
        return scheme + "://" + host + (uri.getPort() > 0 ? ":" + uri.getPort() : "");
    }

    /** Verdadero si la dirección completa pertenece al mismo origen que el servidor configurado. */
    public static boolean sameOrigin(String server, String url) {
        String origin = normalize(url);
        return origin != null && origin.equals(normalize(server));
    }
}
