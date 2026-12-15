package com.etziel.relo.webshell;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.assertFalse;

import org.junit.Test;

public final class ServerAddressTest {
    @Test public void sinEsquemaUsaHttps() {
        assertEquals("https://checador.miempresa.mx", ServerAddress.normalize("  checador.miempresa.mx/ "));
    }
    @Test public void conservaPuertoYQuitaRutaYParametros() {
        assertEquals("https://192.168.1.20:8443", ServerAddress.normalize("https://192.168.1.20:8443/panel?x=1#a"));
    }
    @Test public void httpSoloParaElEquipoDePruebas() {
        assertEquals("http://localhost:5291", ServerAddress.normalize("http://localhost:5291"));
        assertEquals("http://10.0.2.2:3000", ServerAddress.normalize("http://10.0.2.2:3000/"));
        assertNull(ServerAddress.normalize("http://checador.miempresa.mx"));
    }
    @Test public void sinEsquemaEnPruebasUsaHttp() {
        assertEquals("http://localhost:5291", ServerAddress.normalize("localhost:5291"));
    }
    @Test public void rechazaLoQueNoEsUnaDireccion() {
        assertNull(ServerAddress.normalize(""));
        assertNull(ServerAddress.normalize("   "));
        assertNull(ServerAddress.normalize("ftp://servidor.mx"));
        assertNull(ServerAddress.normalize("https://"));
        assertNull(ServerAddress.normalize("mi servidor.mx"));
        assertNull(ServerAddress.normalize("javascript:alert(1)"));
    }
    @Test public void mismoOrigenComparaEsquemaServidorYPuerto() {
        assertTrue(ServerAddress.sameOrigin("https://a.mx", "https://a.mx/panel"));
        assertFalse(ServerAddress.sameOrigin("https://a.mx", "https://a.mx:444/"));
        assertFalse(ServerAddress.sameOrigin("https://a.mx", "http://a.mx/"));
        assertFalse(ServerAddress.sameOrigin("https://a.mx", "https://a.mx.evil.com/"));
    }
}
