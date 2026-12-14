package com.etziel.relo.offline;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** Cola privada de eventos; no acepta fotografías ni datos adicionales. */
public final class PunchQueue extends SQLiteOpenHelper {
    private static final String KEY_ALIAS = "relo_offline_queue_v1";
    private static final int NONCE_BYTES = 12;
    public PunchQueue(Context context) { super(context.getApplicationContext(), "offline-punches.db", null, 1); }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE pending (id TEXT PRIMARY KEY NOT NULL, payload BLOB NOT NULL, receipt BLOB, created INTEGER NOT NULL)");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        throw new IllegalStateException("Migración de checadas no implementada");
    }
    private SecretKey key() throws Exception {
        synchronized (PunchQueue.class) {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(KEY_ALIAS, null);
        if (existing != null) return existing;
        try (Cursor cursor = getReadableDatabase().rawQuery("SELECT 1 FROM pending LIMIT 1", null)) {
            if (cursor.moveToFirst()) throw new IllegalStateException("No está disponible la clave de los registros guardados");
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
        }
    }
    private byte[] encrypt(String value, String id) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
        byte[] nonce = cipher.getIV();
        if (nonce.length != NONCE_BYTES) throw new IllegalStateException("Nonce inesperado");
        byte[] ciphertext = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        byte[] sealed = new byte[nonce.length + ciphertext.length];
        System.arraycopy(nonce, 0, sealed, 0, nonce.length);
        System.arraycopy(ciphertext, 0, sealed, nonce.length, ciphertext.length);
        return sealed;
    }
    private String decrypt(byte[] sealed, String id) throws Exception {
        if (sealed.length <= NONCE_BYTES) throw new IllegalStateException("Registro cifrado incompleto");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, sealed, 0, NONCE_BYTES));
        cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(sealed, NONCE_BYTES, sealed.length - NONCE_BYTES), StandardCharsets.UTF_8);
    }
    public static final class Event {
        public final String id;
        public final JSONObject payload;
        public final JSONObject receipt;
        Event(String id, JSONObject payload, JSONObject receipt) { this.id = id; this.payload = payload; this.receipt = receipt; }
    }
    /** Devuelve el identificador persistente generado una sola vez para este evento. */
    public synchronized String add(String employeeId, String type, String capturedAt, Double lat, Double lng, Double accuracy) throws Exception {
        if (!UUID.fromString(employeeId).toString().equalsIgnoreCase(employeeId)) throw new IllegalArgumentException("Empleado inválido");
        if (!type.equals("IN") && !type.equals("OUT")) throw new IllegalArgumentException("Tipo inválido");
        java.time.Instant.parse(capturedAt);
        boolean none = lat == null && lng == null && accuracy == null;
        if (!none && (lat == null || lng == null || accuracy == null || !Double.isFinite(lat) || !Double.isFinite(lng)
                || !Double.isFinite(accuracy) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || accuracy < 0))
            throw new IllegalArgumentException("Ubicación inválida");
        String id = UUID.randomUUID().toString();
        JSONObject location = none ? null : new JSONObject().put("lat", lat).put("lng", lng).put("accuracy", accuracy);
        JSONObject body = new JSONObject().put("offlineId", id).put("employeeId", employeeId).put("type", type)
                .put("capturedAt", capturedAt).put("location", none ? JSONObject.NULL : location);
        ContentValues values = new ContentValues();
        values.put("id", id); values.put("payload", encrypt(body.toString(), id)); values.put("created", System.currentTimeMillis());
        getWritableDatabase().insertOrThrow("pending", null, values);
        return id;
    }
    public synchronized List<Event> pending() throws Exception { return readEvents(true); }
    /** Incluye los comprobantes cifrados para poder mostrar si el servidor rechazó un registro. */
    public synchronized List<Event> history() throws Exception { return readEvents(false); }
    private List<Event> readEvents(boolean onlyPending) throws Exception {
        List<Event> events = new ArrayList<>();
        try (Cursor cursor = getReadableDatabase().query("pending", new String[]{"id", "payload", "receipt"}, onlyPending ? "receipt IS NULL" : null, null, null, null, "created ASC, rowid ASC")) {
            while (cursor.moveToNext()) {
                String id = cursor.getString(0);
                JSONObject payload = new JSONObject(decrypt(cursor.getBlob(1), id));
                if (!id.equals(payload.getString("offlineId"))) throw new IllegalStateException("Identificador incorrecto");
                JSONObject receipt = cursor.isNull(2) ? null : new JSONObject(decrypt(cursor.getBlob(2), id));
                events.add(new Event(id, payload, receipt));
            }
        }
        return events;
    }
    /** Solo tras verificar la respuesta autenticada del servidor para este evento. */
    synchronized void acknowledge(String id, JSONObject receipt) throws Exception {
        ContentValues values = new ContentValues();
        values.put("receipt", encrypt(receipt.toString(), id));
        if (getWritableDatabase().update("pending", values, "id = ? AND receipt IS NULL", new String[]{id}) != 1)
            throw new IllegalStateException("No se pudo conservar el comprobante");
    }
}
