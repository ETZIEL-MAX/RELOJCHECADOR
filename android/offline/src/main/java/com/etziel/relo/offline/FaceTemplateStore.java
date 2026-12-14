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
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

/** Almacén privado de plantillas. No admite fotografías; el origen debe autenticarse antes de importarlas. */
public final class FaceTemplateStore extends SQLiteOpenHelper {
    private static final String ALIAS = "relo_face_templates_v1";
    public static final class Profile {
        public final String employeeId;
        public final List<double[]> templates;
        public Profile(String employeeId, List<double[]> templates) { this.employeeId = employeeId; this.templates = templates; }
    }
    public FaceTemplateStore(Context context) { super(context.getApplicationContext(), "face-templates.db", null, 1); }
    @Override public void onCreate(SQLiteDatabase db) { db.execSQL("CREATE TABLE templates (employeeId TEXT PRIMARY KEY NOT NULL, data BLOB NOT NULL)"); }
    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) { throw new IllegalStateException("Migración pendiente"); }
    private SecretKey key() throws Exception {
        synchronized (FaceTemplateStore.class) {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null);
            SecretKey existing = (SecretKey) store.getKey(ALIAS, null);
            if (existing != null) return existing;
            try (Cursor c = getReadableDatabase().rawQuery("SELECT 1 FROM templates LIMIT 1", null)) {
                if (c.moveToFirst()) throw new IllegalStateException("La clave de plantillas no está disponible");
            }
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            return generator.generateKey();
        }
    }
    private byte[] seal(String id, String json) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key());
        cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV(), data = cipher.doFinal(json.getBytes(StandardCharsets.UTF_8));
        if (iv.length != 12) throw new IllegalStateException("Nonce inesperado");
        byte[] result = new byte[iv.length + data.length];
        System.arraycopy(iv, 0, result, 0, iv.length); System.arraycopy(data, 0, result, iv.length, data.length);
        return result;
    }
    private String open(String id, byte[] bytes) throws Exception {
        if (bytes.length <= 12) throw new IllegalStateException("Plantilla incompleta");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, bytes, 0, 12));
        cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(bytes, 12, bytes.length - 12), StandardCharsets.UTF_8);
    }
    /** Sustituye una instantánea completa únicamente después de validar y cifrar todos sus perfiles. */
    public synchronized void replace(String model, List<Profile> profiles) throws Exception {
        if (!FaceMatcher.MODEL.equals(model) || profiles == null) throw new IllegalArgumentException("Modelo facial incompatible");
        Set<String> ids = new HashSet<>(); List<ContentValues> encrypted = new ArrayList<>();
        for (Profile profile : profiles) {
            if (profile == null || profile.employeeId == null || !UUID.fromString(profile.employeeId).toString().equalsIgnoreCase(profile.employeeId)
                    || !ids.add(profile.employeeId) || profile.templates == null || profile.templates.isEmpty())
                throw new IllegalArgumentException("Perfil facial inválido");
            JSONArray vectors = new JSONArray();
            for (double[] vector : profile.templates) {
                if (vector == null || vector.length != 1024) throw new IllegalArgumentException("Descriptor facial inválido");
                JSONArray values = new JSONArray(); double norm = 0;
                for (double value : vector) {
                    if (!Double.isFinite(value)) throw new IllegalArgumentException("Descriptor facial inválido");
                    norm += value * value; values.put(value);
                }
                if (!Double.isFinite(norm) || norm <= 0) throw new IllegalArgumentException("Descriptor facial inválido");
                vectors.put(values);
            }
            JSONObject data = new JSONObject().put("model", model).put("vectors", vectors);
            ContentValues row = new ContentValues(); row.put("employeeId", profile.employeeId); row.put("data", seal(profile.employeeId, data.toString()));
            encrypted.add(row);
        }
        SQLiteDatabase db = getWritableDatabase(); db.beginTransaction();
        try {
            db.delete("templates", null, null);
            for (ContentValues row : encrypted) db.insertOrThrow("templates", null, row);
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
    public synchronized List<FaceMatcher.Candidate> candidates() throws Exception {
        List<FaceMatcher.Candidate> result = new ArrayList<>();
        try (Cursor c = getReadableDatabase().query("templates", new String[]{"employeeId", "data"}, null, null, null, null, "employeeId")) {
            while (c.moveToNext()) {
                String id = c.getString(0); JSONObject data = new JSONObject(open(id, c.getBlob(1)));
                if (!FaceMatcher.MODEL.equals(data.getString("model"))) throw new IllegalStateException("Modelo facial incompatible");
                JSONArray vectors = data.getJSONArray("vectors"); List<double[]> templates = new ArrayList<>();
                for (int i = 0; i < vectors.length(); i++) {
                    JSONArray items = vectors.getJSONArray(i);
                    if (items.length() != 1024) throw new IllegalStateException("Descriptor facial inválido");
                    double[] vector = new double[1024];
                    for (int j = 0; j < vector.length; j++) vector[j] = items.getDouble(j);
                    templates.add(vector);
                }
                result.add(new FaceMatcher.Candidate(id, templates));
            }
        }
        return result;
    }
}
