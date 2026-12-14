package com.etziel.relo.offline;

import static org.junit.Assert.*;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class PunchQueueTest {
    private Context context;
    @Before public void setup() {
        context = ApplicationProvider.getApplicationContext();
        context.deleteDatabase("offline-punches.db");
    }
    @Test public void persistsEncryptedAndPreservesAcknowledgement() throws Exception {
        String employee = UUID.randomUUID().toString();
        String id;
        try (PunchQueue queue = new PunchQueue(context)) {
            id = queue.add(employee, "IN", "2026-12-14T12:00:00Z", 19.0, -99.0, 12.0);
            assertEquals(1, queue.pending().size());
            assertEquals(id, queue.pending().get(0).payload.getString("offlineId"));
            try (Cursor c = queue.getReadableDatabase().rawQuery("SELECT payload FROM pending", null)) {
                assertTrue(c.moveToFirst());
                String bytes = new String(c.getBlob(0), StandardCharsets.ISO_8859_1);
                assertFalse(bytes.contains(employee));
                assertFalse(bytes.contains("19.0"));
            }
        }
        try (PunchQueue queue = new PunchQueue(context)) {
            assertEquals(id, queue.pending().get(0).id);
            queue.acknowledge(id, new JSONObject().put("eventId", id));
            assertTrue(queue.pending().isEmpty());
            assertEquals(id, queue.history().get(0).receipt.getString("eventId"));
            try (Cursor c = queue.getReadableDatabase().rawQuery("SELECT receipt FROM pending WHERE id = ?", new String[]{id})) {
                assertTrue(c.moveToFirst());
                assertNotNull(c.getBlob(0));
            }
        }
    }
    @Test public void rejectsInvalidLocationAndNeverStoresPartialRecord() throws Exception {
        try (PunchQueue queue = new PunchQueue(context)) {
            try { queue.add(UUID.randomUUID().toString(), "IN", "2026-12-14T12:00:00Z", 19.0, null, 12.0); fail(); }
            catch (IllegalArgumentException expected) { assertTrue(queue.pending().isEmpty()); }
        }
    }
}
