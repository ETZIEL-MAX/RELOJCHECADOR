package com.etziel.relo.nodeprobe;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.widget.TextView;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.Collections;

/** Prueba aislada, con datos ficticios: enciende el servicio y muestra cómo entrar. */
public final class MainActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        TextView text = new TextView(this);
        text.setPadding(48, 96, 48, 48);
        text.setTextSize(18);
        text.setText("Servidor de prueba. No usar con datos reales.\n\nDirección: http://" + address() + ":3000"
            + "\nUsuario: " + ServerService.ADMIN_EMAIL
            + "\nLa contraseña se guarda en el archivo " + ServerService.PASSWORD_FILE + " de la app.");
        setContentView(text);
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        startForegroundService(new Intent(this, ServerService.class));
        // Sin esta excepción, Android puede dormir el servidor con la pantalla apagada.
        if (!getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) {
            startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
        }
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
