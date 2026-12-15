package com.etziel.relo.webshell;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public final class PinTest {
    @Test public void comparaHuellasSinImportarMayusculasNiSeparadores() {
        assertTrue(Pin.same("AB:CD:01", "abcd01"));
        assertFalse(Pin.same("abcd01", "abcd02"));
        assertFalse(Pin.same("", ""));
        assertFalse(Pin.same(null, "abcd01"));
    }

    @Test public void calculaSha256() {
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", Pin.sha256Hex("abc".getBytes()));
    }
}
