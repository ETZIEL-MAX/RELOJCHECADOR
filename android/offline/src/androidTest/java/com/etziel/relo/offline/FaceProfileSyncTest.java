package com.etziel.relo.offline;

import static org.junit.Assert.*;
import android.content.Context;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLStreamHandler;
import java.nio.charset.StandardCharsets;
import java.security.cert.Certificate;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class FaceProfileSyncTest {
    private Context context;
    @Before public void setup() { context = ApplicationProvider.getApplicationContext(); context.deleteDatabase("face-templates.db"); }
    private URL server(int status, String body) throws Exception {
        return new URL(null, "https://relo.invalid/", new URLStreamHandler() {
            @Override protected URLConnection openConnection(URL url) {
                return new HttpsURLConnection(url) {
                    @Override public void connect() {}
                    @Override public void disconnect() {}
                    @Override public boolean usingProxy() { return false; }
                    @Override public int getResponseCode() { return status; }
                    @Override public InputStream getInputStream() { return new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)); }
                    @Override public String getCipherSuite() { return "test"; }
                    @Override public Certificate[] getLocalCertificates() { return null; }
                    @Override public Certificate[] getServerCertificates() { return null; }
                };
            }
        });
    }
    @Test public void importsCompleteSnapshotAndRevocationRemovesIt() throws Exception {
        JSONArray vector = new JSONArray();
        for (int i = 0; i < 1024; i++) vector.put(i == 1 ? 1 : 0);
        String id = UUID.randomUUID().toString();
        JSONObject profile = new JSONObject().put("employeeId", id).put("templates", new JSONArray().put(vector));
        String payload = new JSONObject().put("model", FaceMatcher.MODEL).put("profiles", new JSONArray().put(profile)).toString();
        String token = "a".repeat(43);
        try (FaceTemplateStore store = new FaceTemplateStore(context)) {
            assertEquals(1, FaceProfileSync.synchronize(store, server(200, payload), token));
            assertEquals(id, store.candidates().get(0).employeeId);
            try { FaceProfileSync.synchronize(store, server(200, "{}"), token); fail(); }
            catch (Exception expected) { assertEquals(1, store.candidates().size()); }
            try { FaceProfileSync.synchronize(store, server(401, ""), token); fail(); }
            catch (IllegalStateException expected) { assertTrue(store.candidates().isEmpty()); }
        }
    }
}
