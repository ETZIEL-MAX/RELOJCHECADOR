package com.etziel.relo.offline;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** Enviar desde un hilo de trabajo. Ante errores conserva el registro pendiente. */
public final class PunchSync {
    private static final Object LOCK = new Object();
    private PunchSync() {}
    public static List<JSONObject> synchronize(PunchQueue queue, URL server, String deviceToken) throws Exception {
        if (!"https".equalsIgnoreCase(server.getProtocol()) || server.getUserInfo() != null
                || server.getQuery() != null || server.getRef() != null || !(server.getPath().isEmpty() || "/".equals(server.getPath())))
            throw new IllegalArgumentException("Se requiere la raíz de un servidor HTTPS");
        if (deviceToken == null || deviceToken.isEmpty() || deviceToken.contains("\r") || deviceToken.contains("\n"))
            throw new IllegalArgumentException("Se requiere un dispositivo vinculado");
        synchronized (LOCK) {
            List<JSONObject> receipts = new ArrayList<>();
            for (PunchQueue.Event event : queue.pending()) {
                HttpsURLConnection connection = (HttpsURLConnection) new URL(server, "/api/v1/punches/offline-local").openConnection();
                try {
                    connection.setInstanceFollowRedirects(false);
                    connection.setConnectTimeout(15000); connection.setReadTimeout(15000);
                    connection.setRequestMethod("POST"); connection.setDoOutput(true);
                    connection.setRequestProperty("Content-Type", "application/json");
                    connection.setRequestProperty("x-device-token", deviceToken);
                    byte[] body = event.payload.toString().getBytes(StandardCharsets.UTF_8);
                    connection.setFixedLengthStreamingMode(body.length);
                    try (OutputStream stream = connection.getOutputStream()) { stream.write(body); }
                    int code = connection.getResponseCode();
                    if (code != 200 && code != 201) throw new IllegalStateException("No se pudo sincronizar: HTTP " + code);
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    try (InputStream input = connection.getInputStream()) {
                        byte[] buffer = new byte[4096]; int count;
                        while ((count = input.read(buffer)) != -1) {
                            if (bytes.size() + count > 65536) throw new IllegalStateException("Respuesta demasiado grande");
                            bytes.write(buffer, 0, count);
                        }
                    }
                    JSONObject receipt = new JSONObject(bytes.toString("UTF-8"));
                    JSONObject punch = receipt.getJSONObject("punch");
                    if (!event.id.equals(receipt.getString("eventId"))
                            || !event.payload.getString("employeeId").equals(punch.getString("employeeId"))
                            || !event.payload.getString("type").equals(punch.getString("type"))
                            || !java.time.Instant.parse(event.payload.getString("capturedAt"))
                                .equals(java.time.Instant.parse(punch.getString("offlineCapturedAt"))))
                        throw new IllegalStateException("El comprobante no coincide con la checada");
                    queue.acknowledge(event.id, receipt);
                    receipts.add(receipt);
                } finally { connection.disconnect(); }
            }
            return receipts;
        }
    }
}
