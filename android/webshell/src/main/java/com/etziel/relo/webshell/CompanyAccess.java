package com.etziel.relo.webshell;

import java.util.Locale;

/**
 * Entrada por empresa y clave. Por ahora solo existe la empresa de PRUEBAS; más adelante la reemplaza el directorio
 * en la nube (empresa + clave -> dónde está su servidor). Esta clave no debe existir en una versión final.
 */
public final class CompanyAccess {
    private CompanyAccess() { }

    static final String TEST_COMPANY = "test";
    static final String TEST_KEY = "1234";
    private static final String PREFIX = "RELO-";

    private static String clean(String company) { return company == null ? "" : company.trim().toLowerCase(Locale.ROOT); }

    public static boolean testCredentialsValid(String company, String key) {
        return key != null && clean(company).equals(TEST_COMPANY) && key.equals(TEST_KEY);
    }

    /** Nombre con el que el servidor de la tablet se anuncia en la red de la empresa. */
    public static String serviceName(String company) { return PREFIX + clean(company); }

    /** La red puede agregar « (2)» si dos equipos anuncian el mismo nombre. */
    public static boolean isService(String announced, String company) {
        if (announced == null) return false;
        String name = announced.toLowerCase(Locale.ROOT);
        String expected = serviceName(company).toLowerCase(Locale.ROOT);
        return name.equals(expected) || name.matches(java.util.regex.Pattern.quote(expected) + " \\(\\d+\\)");
    }

    public static boolean sameFingerprint(String a, String b) {
        String left = a == null ? "" : a.replace(":", "").toLowerCase(Locale.ROOT);
        String right = b == null ? "" : b.replace(":", "").toLowerCase(Locale.ROOT);
        return !left.isEmpty() && left.equals(right);
    }
}
