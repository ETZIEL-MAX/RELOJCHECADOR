package com.etziel.relo.nodeprobe;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import com.etziel.relo.webshell.CompanyAccess;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.system.ErrnoException;
import android.system.Os;
import android.util.Base64;
import android.util.Log;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Mantiene el servidor encendido en primer plano. Prueba con datos ficticios. */
public final class ServerService extends Service {
    static { System.loadLibrary("node"); System.loadLibrary("relo_probe"); }
    static final String ADMIN_EMAIL = "admin@prueba.mx";
    static final String PASSWORD_FILE = "admin-password.txt";
    static final int PORT = 8443;
    /** Empresa de PRUEBAS. El directorio en la nube la reemplazará. */
    static final String COMPANY = "test";
    static final String FINGERPRINT_PATH = "data/tls/fingerprint.txt";
    private static boolean started;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private NsdManager.RegistrationListener announcement;

    private native int startNode(String[] args);

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        showNotification();
        if (!started) {
            started = true;
            holdLocks();
            new Thread(this::runServer, "relo-server").start();
            new Thread(this::announce, "relo-announce").start();
        }
        return START_STICKY;
    }

    @Override public void onDestroy() {
        if (announcement != null) {
            try { getSystemService(NsdManager.class).unregisterService(announcement); } catch (RuntimeException ignored) { }
        }
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        super.onDestroy();
    }

    private void showNotification() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("server", "Servidor", NotificationManager.IMPORTANCE_LOW));
        Notification notification = new Notification.Builder(this, "server")
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle("RELO: servidor de la tablet encendido")
            .setOngoing(true)
            .build();
        // specialUse: el tipo dataSync se corta a las 6 horas desde Android 15.
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, notification);
    }

    @SuppressWarnings("deprecation")
    private void holdLocks() {
        wakeLock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "relo:server");
        wakeLock.acquire();
        wifiLock = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE))
            .createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "relo:server");
        wifiLock.acquire();
    }

    private void runServer() {
        try {
            File app = install();
            File data = new File(getFilesDir(), "data");
            if (!data.isDirectory() && !data.mkdirs()) throw new IOException("No se pudo crear " + data);
            configure(data, app);
            startNode(new String[] {"node", "--import", new File(app, "register-sqlite-shim.mjs").getAbsolutePath(),
                new File(app, "dist/android-server.js").getAbsolutePath()});
        } catch (Exception error) {
            Log.e("relo", "El servidor no arrancó", error);
        }
        // Node no se puede iniciar dos veces en el mismo proceso: se cierra y START_STICKY lo levanta de nuevo.
        android.os.Process.killProcess(android.os.Process.myPid());
    }

    /** Anuncia el servidor en la red con la huella de su certificado, para que los teléfonos lo encuentren por empresa. */
    private void announce() {
        try {
            File file = new File(getFilesDir(), FINGERPRINT_PATH);
            for (int i = 0; i < 120 && !file.isFile(); i++) Thread.sleep(500);
            if (!file.isFile()) { Log.e("relo", "No apareció la huella del certificado"); return; }
            String fingerprint = read(file).trim();
            new Handler(Looper.getMainLooper()).post(() -> {
                NsdServiceInfo info = new NsdServiceInfo();
                info.setServiceName(CompanyAccess.serviceName(COMPANY));
                info.setServiceType("_relochecador._tcp");
                info.setPort(PORT);
                info.setAttribute("fp", fingerprint);
                info.setAttribute("empresa", COMPANY);
                announcement = new NsdManager.RegistrationListener() {
                    @Override public void onServiceRegistered(NsdServiceInfo registered) { Log.i("relo", "Anunciado como " + registered.getServiceName()); }
                    @Override public void onRegistrationFailed(NsdServiceInfo failed, int code) { Log.e("relo", "No se pudo anunciar: " + code); }
                    @Override public void onServiceUnregistered(NsdServiceInfo gone) { }
                    @Override public void onUnregistrationFailed(NsdServiceInfo failed, int code) { }
                };
                getSystemService(NsdManager.class).registerService(info, NsdManager.PROTOCOL_DNS_SD, announcement);
            });
        } catch (Exception failure) {
            Log.e("relo", "No se pudo anunciar el servidor", failure);
        }
    }

    /** Extrae el servidor al instalar o actualizar. La base vive en files/data y no se toca. */
    private File install() throws Exception {
        File app = new File(getFilesDir(), "app");
        File marker = new File(app, ".installed");
        String version = Long.toString(getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime);
        if (marker.isFile() && version.equals(read(marker))) return app;
        delete(app);
        String root = app.getCanonicalPath() + File.separator;
        byte[] buffer = new byte[65536];
        try (ZipInputStream zip = new ZipInputStream(getAssets().open("server.zip"))) {
            for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                File target = new File(app, entry.getName());
                if (!target.getCanonicalPath().startsWith(root)) throw new IOException("Ruta fuera de la app");
                if (entry.isDirectory()) continue;
                File parent = target.getParentFile();
                if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("No se pudo crear " + parent);
                try (OutputStream output = new FileOutputStream(target)) {
                    for (int n = zip.read(buffer); n > 0; n = zip.read(buffer)) output.write(buffer, 0, n);
                }
            }
        }
        write(marker, version);
        return app;
    }

    private void configure(File data, File app) throws ErrnoException, IOException {
        SharedPreferences secrets = getSharedPreferences("server-secrets", MODE_PRIVATE);
        String jwt = secret(secrets, "jwt", 48);
        String biometric = secret(secrets, "biometric", 32);
        String password = secret(secrets, "admin", 18);
        write(new File(getFilesDir(), PASSWORD_FILE), password);
        String[][] environment = {
            {"NODE_ENV", "production"}, {"HOST", "0.0.0.0"}, {"PORT", Integer.toString(PORT)}, {"LOG_LEVEL", "info"},
            {"DATABASE_URL", "file:" + new File(data, "relo.sqlite").getAbsolutePath()},
            {"JWT_SECRET", jwt}, {"BIOMETRIC_KEY", biometric},
            {"SEED_COMPANY_NAME", "Empresa de prueba"}, {"SEED_ADMIN_EMAIL", ADMIN_EMAIL}, {"SEED_ADMIN_PASSWORD", password},
            {"TMPDIR", getCacheDir().getAbsolutePath()}, {"HOME", getFilesDir().getAbsolutePath()},
            {"WEB_DIR", new File(app, "web").getAbsolutePath()}, {"ALLOW_SAME_HOST_ORIGIN", "true"},
            {"RELO_LOG", new File(getFilesDir(), "server.log").getAbsolutePath()},
        };
        for (String[] pair : environment) Os.setenv(pair[0], pair[1], true);
    }

    private static String secret(SharedPreferences preferences, String name, int bytes) throws IOException {
        String value = preferences.getString(name, null);
        if (value != null) return value;
        byte[] random = new byte[bytes];
        new SecureRandom().nextBytes(random);
        value = Base64.encodeToString(random, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
        if (!preferences.edit().putString(name, value).commit()) throw new IOException("No se pudo guardar el secreto");
        return value;
    }

    private static String read(File file) throws IOException {
        try (InputStream input = new java.io.FileInputStream(file)) {
            byte[] bytes = new byte[(int) file.length()];
            int length = input.read(bytes);
            return new String(bytes, 0, Math.max(length, 0), StandardCharsets.UTF_8);
        }
    }

    private static void write(File file, String text) throws IOException {
        try (OutputStream output = new FileOutputStream(file)) {
            output.write(text.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static void delete(File file) throws IOException {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) delete(child);
        if (file.exists() && !file.delete()) throw new IOException("No se pudo borrar " + file);
    }
}
