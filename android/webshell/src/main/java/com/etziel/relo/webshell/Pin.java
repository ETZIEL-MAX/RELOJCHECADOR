package com.etziel.relo.webshell;

import java.security.MessageDigest;
import java.util.Locale;

/** Huellas SHA-256 de certificados: la app solo confía en el certificado exacto que registró la empresa. */
public final class Pin {
    private Pin() { }

    public static String sha256Hex(byte[] der) {
        try {
            StringBuilder hex = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(der)) hex.append(String.format(Locale.ROOT, "%02x", b));
            return hex.toString();
        } catch (java.security.NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    public static boolean same(String a, String b) {
        String left = a == null ? "" : a.replace(":", "").toLowerCase(Locale.ROOT);
        String right = b == null ? "" : b.replace(":", "").toLowerCase(Locale.ROOT);
        return !left.isEmpty() && left.equals(right);
    }
}
