package com.etziel.relo.checador;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** Acceso privado del dispositivo, cifrado con una clave del almacén de Android. */
public final class DeviceCredentials {
    private static final String ALIAS = "relo_device_credentials_v1";
    private static final byte[] AAD = "relo_device_credentials_v1".getBytes(StandardCharsets.UTF_8);
    private final SharedPreferences preferences;
    public static final class Value {
        public final URL server;
        public final String token;
        Value(URL server, String token) { this.server = server; this.token = token; }
    }
    public DeviceCredentials(Context context) { preferences = context.getApplicationContext().getSharedPreferences("device-credentials", Context.MODE_PRIVATE); }
    private SecretKey key() throws Exception {
        synchronized (DeviceCredentials.class) {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null);
            SecretKey existing = (SecretKey) store.getKey(ALIAS, null);
            if (existing != null) return existing;
            if (preferences.contains("data")) throw new IllegalStateException("La clave de vinculación no está disponible");
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            return generator.generateKey();
        }
    }
    public synchronized void save(URL server, String token) throws Exception {
        if (server == null || !"https".equalsIgnoreCase(server.getProtocol()) || server.getUserInfo() != null
                || server.getQuery() != null || server.getRef() != null || !(server.getPath().isEmpty() || "/".equals(server.getPath()))
                || token == null || !token.matches("[A-Za-z0-9_-]{43}")) throw new IllegalArgumentException("Datos de vinculación inválidos");
        byte[] plain = new JSONObject().put("server", server.toString()).put("token", token).toString().getBytes(StandardCharsets.UTF_8);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key()); cipher.updateAAD(AAD);
        byte[] iv = cipher.getIV(), ciphertext = cipher.doFinal(plain), sealed = new byte[iv.length + ciphertext.length];
        if (iv.length != 12) throw new IllegalStateException("Nonce inesperado");
        System.arraycopy(iv, 0, sealed, 0, iv.length); System.arraycopy(ciphertext, 0, sealed, iv.length, ciphertext.length);
        if (!preferences.edit().putString("data", Base64.encodeToString(sealed, Base64.NO_WRAP)).commit())
            throw new IllegalStateException("No se pudo guardar la vinculación");
    }
    public synchronized Value load() throws Exception {
        String encoded = preferences.getString("data", null);
        if (encoded == null) return null;
        byte[] sealed = Base64.decode(encoded, Base64.NO_WRAP);
        if (sealed.length <= 12) throw new IllegalStateException("Vinculación incompleta");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, sealed, 0, 12)); cipher.updateAAD(AAD);
        JSONObject data = new JSONObject(new String(cipher.doFinal(sealed, 12, sealed.length - 12), StandardCharsets.UTF_8));
        return new Value(new URL(data.getString("server")), data.getString("token"));
    }
    public synchronized void clear() {
        if (!preferences.edit().remove("data").commit()) throw new IllegalStateException("No se pudo borrar la vinculación");
    }
}
