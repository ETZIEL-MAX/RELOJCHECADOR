package com.etziel.relo.nodeprobe;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import com.etziel.relo.webshell.DirectoryApi;
import com.etziel.relo.webshell.Enrollment;
import com.etziel.relo.webshell.Vpn;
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
    /** Cuenta de RH que escribió la persona al registrar la tablet; el servidor la lee una vez y la borra. */
    static final String PENDING_ADMIN_FILE = "pending-admin.json";
    /** El servidor deja aquí el correo del administrador cuando ya existe la cuenta. */
    static final String RH_READY_FILE = "rh-account.txt";
    static final int PORT = 8443;
    static final String FINGERPRINT_PATH = "data/tls/fingerprint.txt";
    private static boolean started;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    private native int startNode(String[] args);

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        // Android mata la app si startForegroundService() no llega a startForeground(): se avisa SIEMPRE primero,
        // también cuando todavía no hay empresa registrada y enseguida el servicio se detiene solo.
        showNotification();
        Enrollment registered = Enrollment.load(this);
        if (registered == null || !"servidor".equals(registered.rol)) {
            // Sin registro no hay servidor que levantar: sin esto Android lo reinicia en bucle y mata la pantalla de registro.
            cancelHeartbeat();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!new File(getFilesDir(), RH_READY_FILE).isFile() && !new File(getFilesDir(), PENDING_ADMIN_FILE).isFile()) {
            // Todavía no se crea la cuenta de RH: no hay nada que encender.
            cancelHeartbeat();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!started) {
            started = true;
            holdLocks();
            new Thread(this::runServer, "relo-server").start();
            // Independiente: la tablet no se conecta con nadie, así que no hay túnel.
            if (!Enrollment.standalone(this)) new Thread(this::tunnel, "relo-vpn").start();
            new Thread(this::watchdog, "relo-watchdog").start();
        }
        armHeartbeat(HEARTBEAT_MILLIS);
        return START_STICKY;
    }

    // ---- Siempre encendido ----
    // El servicio en primer plano, los bloqueos de CPU/Wi-Fi, el arranque con el equipo y START_STICKY lo mantienen vivo.
    // Además hay un latido: una alarma que sobrevive a que Android mate el proceso y lo vuelve a levantar sin esperar
    // el retraso creciente con el que Android reinicia los servicios que se caen.

    static final long HEARTBEAT_MILLIS = 5 * 60_000L;

    private PendingIntent heartbeatIntent() {
        return PendingIntent.getForegroundService(this, 7, new Intent(this, ServerService.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void armHeartbeat(long delayMillis) {
        getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,
            System.currentTimeMillis() + delayMillis, heartbeatIntent());
    }

    private void cancelHeartbeat() {
        getSystemService(AlarmManager.class).cancel(heartbeatIntent());
    }

    /** Si la persona quita la app de recientes, el latido la vuelve a encender en segundos. */
    @Override public void onTaskRemoved(Intent rootIntent) {
        armHeartbeat(3_000);
        super.onTaskRemoved(rootIntent);
    }

    /** Vigila que el servidor conteste en su puerto; si se queda colgado, reinicia el proceso entero (servidor y VPN). */
    private void watchdog() {
        int failures = 0;
        try {
            Thread.sleep(120_000);
            while (true) {
                boolean alive = Vpn.reachable("127.0.0.1", PORT, 3_000);
                failures = alive ? 0 : failures + 1;
                if (failures >= 3) {
                    Log.e("relo", "El servidor no contesta: se reinicia");
                    restartProcess();
                    return;
                }
                Thread.sleep(60_000);
            }
        } catch (InterruptedException stop) {
            Thread.currentThread().interrupt();
        }
    }

    private void restartProcess() {
        armHeartbeat(3_000);
        // Node no se puede iniciar dos veces en el mismo proceso: se cierra y la alarma lo levanta de nuevo.
        android.os.Process.killProcess(android.os.Process.myPid());
    }

    @Override public void onDestroy() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        super.onDestroy();
    }

    private void showNotification() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("server", "Servidor", NotificationManager.IMPORTANCE_LOW));
        Notification notification = new Notification.Builder(this, "server")
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle("Nóminas RELO: servidor encendido")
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
        restartProcess();
    }

    /** Enciende el túnel hacia la VPN de la empresa para que los equipos alcancen a este servidor. */
    private void tunnel() {
        Enrollment e = Enrollment.load(this);
        if (e == null || !"servidor".equals(e.rol)) return;
        if (Vpn.permissionIntent(this) != null) {
            Log.w("relo", "Falta autorizar la VPN: abre la app una vez para permitirla");
            return;
        }
        try {
            // Rutas y datos del túnel al día (el directorio puede haberlos cambiado); sin internet se usan los guardados.
            Enrollment latest = Enrollment.fromAnswer(new DirectoryApi(this).config(e.deviceToken), e);
            latest.save(this);
            e = latest;
        } catch (DirectoryApi.Failure | org.json.JSONException ignored) { /* se usan los datos guardados */ }
        try { Vpn.up(this, e); Log.i("relo", "VPN encendida en " + e.address); } catch (Exception failure) { Log.e("relo", "No se pudo encender la VPN", failure); }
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
        Enrollment company = Enrollment.load(this);
        if (company == null) throw new IOException("Esta tablet aún no está registrada como servidor de una empresa");
        boolean alone = Enrollment.standalone(this);
        String[][] environment = {
            // Independiente: solo la propia tablet (127.0.0.1) puede hablar con el servidor.
            {"NODE_ENV", "production"}, {"HOST", alone ? "127.0.0.1" : "0.0.0.0"}, {"STANDALONE", alone ? "true" : "false"},
            {"PORT", Integer.toString(PORT)}, {"LOG_LEVEL", "info"},
            {"DATABASE_URL", "file:" + new File(data, "relo.sqlite").getAbsolutePath()},
            {"JWT_SECRET", jwt}, {"BIOMETRIC_KEY", biometric},
            {"SEED_COMPANY_NAME", company.nombreEmpresa},
            {"PENDING_ADMIN_FILE", new File(getFilesDir(), PENDING_ADMIN_FILE).getAbsolutePath()},
            {"RH_READY_FILE", new File(getFilesDir(), RH_READY_FILE).getAbsolutePath()},
            {"TMPDIR", getCacheDir().getAbsolutePath()}, {"HOME", getFilesDir().getAbsolutePath()},
            {"DIRECTORY_COMPANY", company.empresa},
            {"WEB_DIR", new File(app, "web").getAbsolutePath()}, {"ALLOW_SAME_HOST_ORIGIN", "true"},
            {"RELO_LOG", new File(getFilesDir(), "server.log").getAbsolutePath()},
        };
        for (String[] pair : environment) Os.setenv(pair[0], pair[1], true);
        if (!alone) {
            DirectoryApi directory = new DirectoryApi(this);
            String[][] shared = {
                {"PUBLIC_URL", publicUrl(company.empresa)}, {"DIRECTORY_URL", directory.url()},
                {"DIRECTORY_FINGERPRINT", directory.fingerprint()}, {"DIRECTORY_TOKEN", company.deviceToken},
            };
            for (String[] pair : shared) Os.setenv(pair[0], pair[1], true);
        }
    }

    /** https://<empresa>.<dominio del portal>: así los enlaces para empleados usan un nombre y no la IP de la tablet. */
    private String publicUrl(String empresa) {
        String portal = getString(getResources().getIdentifier("relo_portal_url", "string", getPackageName()));
        String host = Uri.parse(portal).getHost();
        return host == null || host.isEmpty() ? "" : "https://" + empresa + "." + host;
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
