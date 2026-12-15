package com.etziel.relo.webshell;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

public final class EnrollmentTest {
    private static final String ANSWER = "{\"deviceToken\":\"pase\",\"empresa\":\"test\",\"nombreEmpresa\":\"Empresa de prueba\",\"rol\":\"telefono\","
        + "\"etiqueta\":\"Ana Pérez\",\"sucursalId\":null,\"tunel\":{\"address\":\"10.77.1.2\",\"hubPublicKey\":\"HUB=\","
        + "\"endpoint\":\"3.18.181.56:51820\",\"allowedIps\":[\"10.77.1.0/24\"],\"keepalive\":25},"
        + "\"servidor\":{\"address\":\"10.77.1.1\",\"port\":8443,\"fingerprint\":\"aa\"}}";

    private static Enrollment enrolled(String role) throws Exception {
        Enrollment e = Enrollment.fromAnswer(new JSONObject(ANSWER.replace("telefono", role)), null);
        e.deviceId = "equipo-1";
        e.accessKey = "ABCD-EFGH-JKLM";
        return e;
    }

    @Test public void leeLaRespuestaDelDirectorio() throws Exception {
        Enrollment e = enrolled("telefono");
        assertEquals("https://10.77.1.1:8443", e.serverUrl());
        assertEquals("10.77.1.0/24", e.allowedIps);
        assertEquals("Ana Pérez", e.etiqueta);
        assertEquals("pase", e.deviceToken);
    }

    @Test public void variasRutasQuedanSeparadasPorComaSinBarrasInvertidas() throws Exception {
        JSONObject answer = new JSONObject(ANSWER);
        answer.getJSONObject("tunel").put("allowedIps", new org.json.JSONArray("[\"10.77.1.0/24\",\"10.77.9.0/24\"]"));
        Enrollment e = Enrollment.fromAnswer(answer, new Enrollment());
        assertEquals("10.77.1.0/24,10.77.9.0/24", e.allowedIps);
        assertFalse(e.allowedIps.contains("\\"));
    }

    @Test public void sinServidorRegistradoNoHayDireccion() throws Exception {
        JSONObject answer = new JSONObject(ANSWER);
        answer.put("servidor", JSONObject.NULL);
        assertNull(Enrollment.fromAnswer(answer, null).serverUrl());
    }

    @Test public void alActualizarConservaLasLlavesYElPase() throws Exception {
        Enrollment e = enrolled("telefono");
        e.privateKey = "privada";
        JSONObject refreshed = new JSONObject(ANSWER.replace("\"deviceToken\":\"pase\",", "").replace("\"port\":8443", "\"port\":9443"));
        Enrollment again = Enrollment.fromAnswer(refreshed, e);
        assertEquals("privada", again.privateKey);
        assertEquals("pase", again.deviceToken);
        assertEquals("https://10.77.1.1:9443", again.serverUrl());
    }

    @Test public void laWebSoloRecibeClaveSiEsTelefonoOTablet() throws Exception {
        assertEquals("EMPLOYEE", new JSONObject(enrolled("telefono").accessJson()).getString("kind"));
        assertEquals("BRANCH", new JSONObject(enrolled("tablet").accessJson()).getString("kind"));
        assertEquals("", enrolled("rh").accessJson());
        assertEquals("", enrolled("servidor").accessJson());
        Enrollment sinClave = enrolled("telefono");
        sinClave.accessKey = null;
        assertEquals("", sinClave.accessJson());
    }

    @Test public void sePuedeGuardarYRecuperar() throws Exception {
        Enrollment e = enrolled("tablet");
        e.privateKey = "privada";
        e.publicKey = "publica";
        Enrollment back = Enrollment.fromJson(e.toJson());
        assertEquals(e.address, back.address);
        assertEquals("ABCD-EFGH-JKLM", back.accessKey);
        assertTrue(back.serverUrl().startsWith("https://10.77.1.1"));
    }
}
