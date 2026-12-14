package com.etziel.relo.offline;

import static org.junit.Assert.*;
import android.content.Context;
import android.database.Cursor;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.UUID;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class FaceTemplateStoreTest {
    private Context context;
    @Before public void setup() { context = ApplicationProvider.getApplicationContext(); context.deleteDatabase("face-templates.db"); }
    @Test public void persistsEncryptedAndKeepsExistingSnapshotOnInvalidUpdate() throws Exception {
        String id = UUID.randomUUID().toString();
        double[] vector = new double[1024]; vector[12] = .7654321;
        FaceTemplateStore.Profile profile = new FaceTemplateStore.Profile(id, Collections.singletonList(vector));
        try (FaceTemplateStore store = new FaceTemplateStore(context)) {
            store.replace(FaceMatcher.MODEL, Collections.singletonList(profile));
            try (Cursor c = store.getReadableDatabase().rawQuery("SELECT data FROM templates", null)) {
                assertTrue(c.moveToFirst());
                assertFalse(new String(c.getBlob(0), StandardCharsets.ISO_8859_1).contains("0.7654321"));
            }
            FaceTemplateStore.Profile invalid = new FaceTemplateStore.Profile(UUID.randomUUID().toString(), Collections.singletonList(new double[2]));
            try { store.replace(FaceMatcher.MODEL, Arrays.asList(profile, invalid)); fail(); }
            catch (IllegalArgumentException expected) { assertEquals(1, store.candidates().size()); }
        }
        try (FaceTemplateStore store = new FaceTemplateStore(context)) {
            FaceMatcher.Result match = FaceMatcher.match(vector, .9, .9, FaceMatcher.MODEL, store.candidates());
            assertEquals(id, match.employeeId);
        }
    }
}
