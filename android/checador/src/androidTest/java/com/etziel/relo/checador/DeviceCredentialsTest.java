package com.etziel.relo.checador;

import static org.junit.Assert.*;
import android.content.Context;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.net.URL;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class DeviceCredentialsTest {
    @Test public void credentialsAreEncryptedAndSurviveNewInstance() throws Exception {
        Context context = ApplicationProvider.getApplicationContext();
        DeviceCredentials first = new DeviceCredentials(context); first.clear();
        String token = "a".repeat(43);
        first.save(new URL("https://relo.invalid"), token);
        String stored = context.getSharedPreferences("device-credentials", Context.MODE_PRIVATE).getString("data", "");
        assertFalse(stored.contains(token)); assertFalse(stored.contains("relo.invalid"));
        DeviceCredentials second = new DeviceCredentials(context);
        assertEquals(token, second.load().token);
        assertEquals("https://relo.invalid", second.load().server.toString());
        try { second.save(new URL("http://relo.invalid"), token); fail(); }
        catch (IllegalArgumentException expected) { assertEquals(token, second.load().token); }
        second.clear(); assertNull(second.load());
    }
}
