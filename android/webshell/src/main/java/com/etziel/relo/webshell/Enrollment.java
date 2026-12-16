package com.etziel.relo.webshell;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.UUID;
import org.json.JSONException;
import org.json.JSONObject;

/** Lo que este equipo recuerda de su registro: llaves de la VPN, pase del directorio y dónde está el servidor. */
public final class Enrollment {
    public String empresa;
    public String nombreEmpresa;
    /** telefono, tablet, rh o servidor. */
    public String rol;
    public String etiqueta;
    public String deviceId;
    public String deviceToken;
    public String privateKey;
    public String publicKey;
    /** Clave que escribió la persona (solo teléfono y tablet): la web la usa para volver a entrar sola. */
    public String accessKey;
    public String address;
    public String hubPublicKey;
    public String endpoint;
    public String allowedIps;
    public int keepalive = 25;
    public String serverAddress;
    public int serverPort;
    public String serverFingerprint;

    private static final String FILE = "relo-vpn";
    private static final String KEY = "enrollment";

    /** Compilación independiente: la tablet es el único equipo, sin VPN, sin directorio y sin teléfonos de empleados. */
    public static boolean standalone(Context context) {
        int id = context.getResources().getIdentifier("relo_standalone", "string", context.getPackageName());
        return id != 0 && "true".equals(context.getString(id));
    }

    /** Registro propio de la tablet independiente: no consulta el directorio ni usa la VPN. */
    public static Enrollment local(Context context, String nombreEmpresa) {
        String[] identity = identity(context);
        Enrollment e = new Enrollment();
        e.empresa = "local";
        e.nombreEmpresa = nombreEmpresa;
        e.rol = "servidor";
        e.deviceId = identity[0];
        e.privateKey = identity[1];
        e.publicKey = identity[2];
        // Campos que el formato guardado exige; sin VPN no se usan.
        e.deviceToken = "independiente";
        e.address = "127.0.0.1";
        e.hubPublicKey = "-";
        e.endpoint = "-";
        e.allowedIps = "-";
        return e;
    }

    /** Respuesta de /v1/enroll o /v1/config del directorio. */
    public static Enrollment fromAnswer(JSONObject answer, Enrollment previous) throws JSONException {
        Enrollment e = previous == null ? new Enrollment() : previous;
        e.empresa = answer.getString("empresa");
        e.nombreEmpresa = answer.optString("nombreEmpresa", e.empresa);
        e.rol = answer.getString("rol");
        e.etiqueta = answer.isNull("etiqueta") ? null : answer.optString("etiqueta", null);
        if (answer.has("deviceToken")) e.deviceToken = answer.getString("deviceToken");
        JSONObject tunnel = answer.getJSONObject("tunel");
        e.address = tunnel.getString("address");
        e.hubPublicKey = tunnel.getString("hubPublicKey");
        e.endpoint = tunnel.getString("endpoint");
        // join() de Android escapa la "/" como "\/", así que se arma a mano.
        org.json.JSONArray routes = tunnel.getJSONArray("allowedIps");
        StringBuilder joined = new StringBuilder();
        for (int i = 0; i < routes.length(); i++) joined.append(i == 0 ? "" : ",").append(routes.getString(i));
        e.allowedIps = joined.toString();
        e.keepalive = tunnel.optInt("keepalive", 25);
        JSONObject server = answer.isNull("servidor") ? null : answer.optJSONObject("servidor");
        e.serverAddress = server == null ? null : server.getString("address");
        e.serverPort = server == null ? 0 : server.getInt("port");
        e.serverFingerprint = server == null ? null : server.getString("fingerprint");
        return e;
    }

    /** Dirección del servidor de la empresa dentro de la VPN, o null si su tablet aún no se registra. */
    public String serverUrl() {
        return serverAddress == null ? null : "https://" + serverAddress + ":" + serverPort;
    }

    /** Lo que ve la página web: tipo de equipo y clave para volver a entrar. Vacío si no aplica (RH, servidor). */
    public String accessJson() {
        String kind = "telefono".equals(rol) ? "EMPLOYEE" : "tablet".equals(rol) ? "BRANCH" : null;
        if (kind == null || accessKey == null || accessKey.isEmpty()) return "";
        try {
            return new JSONObject().put("key", accessKey).put("deviceId", deviceId).put("kind", kind).toString();
        } catch (JSONException impossible) {
            return "";
        }
    }

    /**
     * Identidad del equipo: id y llaves de la VPN. Se crean una vez y se conservan aunque se cambie de empresa,
     * para que la misma clave pueda volver a usarse en este mismo equipo.
     */
    public static String[] identity(Context context) {
        SharedPreferences settings = settings(context);
        String id = settings.getString("deviceId", null);
        String privateKey = settings.getString("privateKey", null);
        String publicKey = settings.getString("publicKey", null);
        if (id == null || privateKey == null || publicKey == null) {
            String[] keys = Vpn.newKeys();
            id = UUID.randomUUID().toString();
            privateKey = keys[0];
            publicKey = keys[1];
            settings.edit().putString("deviceId", id).putString("privateKey", privateKey).putString("publicKey", publicKey).apply();
        }
        return new String[] {id, privateKey, publicKey};
    }

    JSONObject toJson() throws JSONException {
        return new JSONObject().put("empresa", empresa).put("nombreEmpresa", nombreEmpresa).put("rol", rol).put("etiqueta", etiqueta)
            .put("deviceId", deviceId).put("deviceToken", deviceToken).put("privateKey", privateKey).put("publicKey", publicKey)
            .put("accessKey", accessKey).put("address", address).put("hubPublicKey", hubPublicKey).put("endpoint", endpoint)
            .put("allowedIps", allowedIps).put("keepalive", keepalive).put("serverAddress", serverAddress)
            .put("serverPort", serverPort).put("serverFingerprint", serverFingerprint);
    }

    static Enrollment fromJson(JSONObject json) throws JSONException {
        Enrollment e = new Enrollment();
        e.empresa = json.getString("empresa");
        e.nombreEmpresa = json.optString("nombreEmpresa", e.empresa);
        e.rol = json.getString("rol");
        e.etiqueta = json.isNull("etiqueta") ? null : json.optString("etiqueta", null);
        e.deviceId = json.getString("deviceId");
        e.deviceToken = json.getString("deviceToken");
        e.privateKey = json.getString("privateKey");
        e.publicKey = json.getString("publicKey");
        e.accessKey = json.isNull("accessKey") ? null : json.optString("accessKey", null);
        e.address = json.getString("address");
        e.hubPublicKey = json.getString("hubPublicKey");
        e.endpoint = json.getString("endpoint");
        e.allowedIps = json.getString("allowedIps");
        e.keepalive = json.optInt("keepalive", 25);
        e.serverAddress = json.isNull("serverAddress") ? null : json.optString("serverAddress", null);
        e.serverPort = json.optInt("serverPort", 0);
        e.serverFingerprint = json.isNull("serverFingerprint") ? null : json.optString("serverFingerprint", null);
        return e;
    }

    public static Enrollment load(Context context) {
        String raw = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString(KEY, null);
        if (raw == null) return null;
        try { return fromJson(new JSONObject(raw)); } catch (JSONException broken) { return null; }
    }

    public void save(Context context) {
        try {
            context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putString(KEY, toJson().toString()).apply();
        } catch (JSONException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    public static void clear(Context context) {
        context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().remove(KEY).apply();
    }

    static SharedPreferences settings(Context context) { return context.getSharedPreferences(FILE, Context.MODE_PRIVATE); }
}
