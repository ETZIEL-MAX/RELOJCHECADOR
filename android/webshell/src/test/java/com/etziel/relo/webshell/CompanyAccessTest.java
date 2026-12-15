package com.etziel.relo.webshell;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public final class CompanyAccessTest {
    @Test public void laEmpresaDePruebaEntraConSuClave() {
        assertTrue(CompanyAccess.testCredentialsValid("test", "1234"));
        assertTrue(CompanyAccess.testCredentialsValid("  TEST ", "1234"));
    }
    @Test public void otraEmpresaOClaveNoEntra() {
        assertFalse(CompanyAccess.testCredentialsValid("test", "12345"));
        assertFalse(CompanyAccess.testCredentialsValid("test", ""));
        assertFalse(CompanyAccess.testCredentialsValid("otra", "1234"));
        assertFalse(CompanyAccess.testCredentialsValid(null, null));
    }
    @Test public void elNombreDelServicioSeArmaConLaEmpresa() {
        assertEquals("RELO-test", CompanyAccess.serviceName(" Test "));
    }
    @Test public void reconoceElServicioAunqueLaRedLeAgregueUnNumero() {
        assertTrue(CompanyAccess.isService("RELO-test", "test"));
        assertTrue(CompanyAccess.isService("relo-TEST", "test"));
        assertTrue(CompanyAccess.isService("RELO-test (2)", "test"));
    }
    @Test public void noConfundeEmpresasParecidas() {
        assertFalse(CompanyAccess.isService("RELO-test2", "test"));
        assertFalse(CompanyAccess.isService("RELO-otra", "test"));
        assertFalse(CompanyAccess.isService("impresora", "test"));
        assertFalse(CompanyAccess.isService(null, "test"));
    }
    @Test public void comparaHuellasSinImportarMayusculasNiSeparadores() {
        assertTrue(CompanyAccess.sameFingerprint("AB:CD:01", "abcd01"));
        assertFalse(CompanyAccess.sameFingerprint("abcd01", "abcd02"));
        assertFalse(CompanyAccess.sameFingerprint("", ""));
        assertFalse(CompanyAccess.sameFingerprint(null, "abcd01"));
    }
}
