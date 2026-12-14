package com.etziel.relo.offline;

import static org.junit.Assert.*;
import android.content.Context;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLStreamHandler;
import java.nio.charset.StandardCharsets;
import java.security.cert.Certificate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class PunchSyncTest {
    private Context context;
    @Before public void setup() { context = ApplicationProvider.getApplicationContext(); context.deleteDatabase("offline-punches.db"); }
    @Test public void retriesSameEventAfterLostResponseAndRetainsReceipt() throws Exception {
        List<String> sent = new ArrayList<>();
        URL server = new URL(null, "https://relo.invalid/", new URLStreamHandler() {
            @Override protected URLConnection openConnection(URL url) {
                return new HttpsURLConnection(url) {
                    final ByteArrayOutputStream request = new ByteArrayOutputStream();
                    @Override public void connect() {}
                    @Override public void disconnect() {}
                    @Override public boolean usingProxy() { return false; }
                    @Override public OutputStream getOutputStream() { return request; }
                    @Override public int getResponseCode() throws IOException {
                        sent.add(request.toString("UTF-8"));
                        if (sent.size() == 1) throw new IOException("Respuesta perdida");
                        return 200;
                    }
                    @Override public InputStream getInputStream() throws IOException {
                        try {
                            JSONObject event = new JSONObject(request.toString("UTF-8"));
                            JSONObject punch = new JSONObject().put("employeeId", event.getString("employeeId"))
                                .put("type", event.getString("type")).put("offlineCapturedAt", event.getString("capturedAt"));
                            byte[] bytes = new JSONObject().put("eventId", event.getString("offlineId")).put("punch", punch)
                                .toString().getBytes(StandardCharsets.UTF_8);
                            return new ByteArrayInputStream(bytes);
                        } catch (Exception error) { throw new IOException(error); }
                    }
                    @Override public String getCipherSuite() { return "test"; }
                    @Override public Certificate[] getLocalCertificates() { return null; }
                    @Override public Certificate[] getServerCertificates() { return null; }
                };
            }
        });
        try (PunchQueue queue = new PunchQueue(context)) {
            String id = queue.add(UUID.randomUUID().toString(), "IN", "2026-12-14T12:00:00Z", null, null, null);
            try { PunchSync.synchronize(queue, server, "a".repeat(43)); fail(); }
            catch (IOException expected) { assertEquals(id, queue.pending().get(0).id); }
            assertEquals(1, PunchSync.synchronize(queue, server, "a".repeat(43)).size());
            assertEquals(new JSONObject(sent.get(0)).getString("offlineId"), new JSONObject(sent.get(1)).getString("offlineId"));
            assertTrue(queue.pending().isEmpty());
            assertEquals(id, queue.history().get(0).receipt.getString("eventId"));
        }
    }
}
