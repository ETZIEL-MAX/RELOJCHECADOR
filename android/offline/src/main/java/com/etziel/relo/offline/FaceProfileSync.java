package com.etziel.relo.offline;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

/** Sincronización explícita: llamar en un hilo de trabajo después de vincular el dispositivo. */
public final class FaceProfileSync {
    private static final Object LOCK = new Object();
    private FaceProfileSync() {}
    public static int synchronize(FaceTemplateStore store, URL server, String deviceToken) throws Exception {
        if (!"https".equalsIgnoreCase(server.getProtocol()) || server.getUserInfo() != null
                || server.getQuery() != null || server.getRef() != null || !(server.getPath().isEmpty() || "/".equals(server.getPath())))
            throw new IllegalArgumentException("Se requiere la raíz de un servidor HTTPS");
        if (deviceToken == null || !deviceToken.matches("[A-Za-z0-9_-]{43}"))
            throw new IllegalArgumentException("Se requiere un dispositivo vinculado");
        synchronized (LOCK) {
            HttpsURLConnection connection = (HttpsURLConnection) new URL(server, "/api/v1/punches/offline-profiles").openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(15000); connection.setReadTimeout(30000);
                connection.setRequestProperty("x-device-token", deviceToken);
                connection.setRequestProperty("Cache-Control", "no-store");
                int code = connection.getResponseCode();
                if (code == 401) {
                    store.replace(FaceMatcher.MODEL, Collections.emptyList());
                    throw new IllegalStateException("Dispositivo no autorizado; las plantillas locales se retiraron");
                }
                if (code != 200) throw new IllegalStateException("No se pudieron sincronizar los rostros: HTTP " + code);
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                try (InputStream input = connection.getInputStream()) {
                    byte[] buffer = new byte[8192]; int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (bytes.size() + count > 32 * 1024 * 1024) throw new IllegalStateException("Respuesta demasiado grande");
                        bytes.write(buffer, 0, count);
                    }
                }
                JSONObject data = new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
                if (!FaceMatcher.MODEL.equals(data.getString("model"))) throw new IllegalStateException("Modelo facial incompatible");
                JSONArray profiles = data.getJSONArray("profiles");
                if (profiles.length() > 10000) throw new IllegalStateException("Demasiados perfiles");
                List<FaceTemplateStore.Profile> parsed = new ArrayList<>();
                for (int i = 0; i < profiles.length(); i++) {
                    JSONObject profile = profiles.getJSONObject(i);
                    JSONArray source = profile.getJSONArray("templates");
                    if (source.length() < 1 || source.length() > 5) throw new IllegalStateException("Perfil incompleto");
                    List<double[]> templates = new ArrayList<>();
                    for (int j = 0; j < source.length(); j++) {
                        JSONArray values = source.getJSONArray(j);
                        if (values.length() != 1024) throw new IllegalStateException("Descriptor incompatible");
                        double[] vector = new double[1024];
                        for (int k = 0; k < vector.length; k++) vector[k] = values.getDouble(k);
                        templates.add(vector);
                    }
                    parsed.add(new FaceTemplateStore.Profile(profile.getString("employeeId"), templates));
                }
                store.replace(FaceMatcher.MODEL, parsed);
                return parsed.size();
            } finally { connection.disconnect(); }
        }
    }
}
