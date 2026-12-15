package com.etziel.relo.webshell;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import org.json.JSONException;
import org.json.JSONObject;

/** Habla con el directorio del VPS. Solo confía en el certificado cuya huella lleva la app. */
public final class DirectoryApi {
    /** Respuesta del directorio con un mensaje que se puede mostrar tal cual. */
    public static final class Failure extends Exception {
        public final int status;
        public Failure(int status, String message) { super(message); this.status = status; }
    }

    private final String url;
    private final String fingerprint;

    public DirectoryApi(Context context) {
        // Para pruebas se puede apuntar a otro directorio guardando estos dos valores en las preferencias «relo-vpn».
        android.content.SharedPreferences settings = Enrollment.settings(context);
        url = settings.getString("directoryUrl", context.getString(R.string.relo_directory_url));
        fingerprint = settings.getString("directoryFingerprint", context.getString(R.string.relo_directory_fingerprint));
    }

    public String url() { return url; }

    public String fingerprint() { return fingerprint; }

    public JSONObject enroll(String empresa, String clave, String publicKey, String nombre, String rol) throws Failure {
        try {
            JSONObject body = new JSONObject().put("empresa", empresa).put("clave", clave).put("publicKey", publicKey)
                .put("nombre", nombre).put("rol", rol);
            return call("POST", "/v1/enroll", body, null);
        } catch (JSONException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    public JSONObject config(String deviceToken) throws Failure { return call("GET", "/v1/config", null, deviceToken); }

    private JSONObject call(String method, String path, JSONObject body, String token) throws Failure {
        HttpsURLConnection connection = null;
        try {
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(null, new TrustManager[] {new PinnedTrust(fingerprint)}, null);
            connection = (HttpsURLConnection) new URL(url + path).openConnection();
            connection.setSSLSocketFactory(context.getSocketFactory());
            connection.setHostnameVerifier((host, session) -> true);
            connection.setConnectTimeout(12_000);
            connection.setReadTimeout(20_000);
            connection.setRequestMethod(method);
            connection.setRequestProperty("Accept", "application/json");
            if (token != null) connection.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = connection.getOutputStream()) { out.write(payload); }
            }
            int status = connection.getResponseCode();
            String text = read(status < 400 ? connection.getInputStream() : connection.getErrorStream());
            JSONObject json = text.isEmpty() ? new JSONObject() : new JSONObject(text);
            if (status >= 400) throw new Failure(status, json.optString("error", "El directorio respondió " + status + "."));
            return json;
        } catch (Failure failure) {
            throw failure;
        } catch (IOException | JSONException | java.security.GeneralSecurityException problem) {
            throw new Failure(0, "No se pudo conectar con el servicio de la empresa. Revisa tu internet e inténtalo de nuevo.");
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static String read(InputStream stream) throws IOException {
        if (stream == null) return "";
        try (InputStream in = stream; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            return out.toString("UTF-8");
        }
    }

    private static final class PinnedTrust implements X509TrustManager {
        private final String expected;
        PinnedTrust(String expected) { this.expected = expected; }
        @Override public void checkClientTrusted(X509Certificate[] chain, String type) throws CertificateException {
            throw new CertificateException("No se usan certificados de cliente");
        }
        @Override public void checkServerTrusted(X509Certificate[] chain, String type) throws CertificateException {
            if (chain == null || chain.length == 0 || !Pin.same(Pin.sha256Hex(chain[0].getEncoded()), expected)) {
                throw new CertificateException("El certificado del servicio no es el esperado");
            }
        }
        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }
}
