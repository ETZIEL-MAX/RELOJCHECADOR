package com.etziel.relo.nodeprobe;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.File;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.nio.file.Files;
import java.util.Collections;

/** Pantalla de la tablet: enciende el servidor y muestra cómo entrar. Datos de PRUEBA. */
public final class MainActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView status;
    private Button open;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(48, 96, 48, 48);
        status = new TextView(this);
        status.setTextSize(18);
        box.addView(status);
        open = new Button(this);
        open.setText("Abrir el panel en esta tablet");
        open.setEnabled(false);
        open.setOnClickListener(view -> startActivity(new Intent(this, PanelActivity.class)));
        box.addView(open, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        setContentView(scroll);
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        startForegroundService(new Intent(this, ServerService.class));
        // Sin esta excepción, Android puede dormir el servidor con la pantalla apagada.
        if (!getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) {
            startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
        }
    }

    @Override protected void onResume() { super.onResume(); refresh.run(); }
    @Override protected void onPause() { handler.removeCallbacks(refresh); super.onPause(); }

    private final Runnable refresh = new Runnable() {
        @Override public void run() {
            String fingerprint = read(new File(getFilesDir(), ServerService.FINGERPRINT_PATH));
            String password = read(new File(getFilesDir(), ServerService.PASSWORD_FILE));
            boolean ready = !fingerprint.isEmpty();
            status.setText((ready ? "Servidor encendido.\n" : "Encendiendo el servidor…\n")
                + "\nPara los teléfonos (misma red Wi-Fi):\n  Empresa: " + ServerService.COMPANY + "\n  Clave: 1234 (solo pruebas)"
                + "\n\nDirección de esta tablet: https://" + address() + ":" + ServerService.PORT
                + "\n\nPanel de RH:\n  Usuario: " + ServerService.ADMIN_EMAIL + "\n  Contraseña: " + (password.isEmpty() ? "(aún no se crea)" : password)
                + "\n\nHuella del certificado:\n  " + (ready ? fingerprint.substring(0, 16) + "…" : "(aún no se crea)")
                + "\n\nServidor de PRUEBA con datos ficticios. No usar con datos reales.");
            open.setEnabled(ready);
            handler.postDelayed(this, 2000);
        }
    };

    private static String read(File file) {
        try { return new String(Files.readAllBytes(file.toPath())).trim(); } catch (Exception failure) { return ""; }
    }

    private static String address() {
        try {
            for (NetworkInterface network : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!network.isUp() || network.isLoopback()) continue;
                for (InetAddress candidate : Collections.list(network.getInetAddresses())) {
                    if (candidate instanceof Inet4Address && candidate.isSiteLocalAddress()) return candidate.getHostAddress();
                }
            }
        } catch (java.net.SocketException ignored) {
            // Sin red: se muestra el aviso.
        }
        return "(sin red)";
    }
}
