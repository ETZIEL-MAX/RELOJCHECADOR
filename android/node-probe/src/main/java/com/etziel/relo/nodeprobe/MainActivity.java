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
import android.text.InputType;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import com.etziel.relo.webshell.DirectoryApi;
import com.etziel.relo.webshell.Enrollment;
import com.etziel.relo.webshell.Vpn;
import java.io.File;
import java.nio.file.Files;
import org.json.JSONException;
import org.json.JSONObject;

/** Pantalla de la tablet servidor: se registra con la clave de RH, enciende el servidor y muestra cómo entrar. */
public final class MainActivity extends Activity {
    private static final int VPN_REQUEST = 71;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private LinearLayout box;
    private TextView status;
    private Button open;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(48, 96, 48, 48);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        setContentView(scroll);
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        Enrollment current = Enrollment.load(this);
        if (current != null && "servidor".equals(current.rol)) startServer(); else showRegistration(null);
    }

    // ---- Registro de la tablet como servidor de una empresa ----

    private void showRegistration(String problem) {
        handler.removeCallbacksAndMessages(null);
        box.removeAllViews();
        TextView title = new TextView(this);
        title.setText("Servidor RELO (tablet)");
        title.setTextSize(24);
        box.addView(title);
        TextView help = new TextView(this);
        help.setText("Escribe la empresa y la clave de RH para que esta tablet sea el servidor de la empresa.");
        help.setTextSize(16);
        help.setPadding(0, 16, 0, 24);
        box.addView(help);
        EditText company = new EditText(this);
        company.setHint("Empresa");
        company.setSingleLine(true);
        box.addView(company);
        EditText key = new EditText(this);
        key.setHint("Clave de RH");
        key.setSingleLine(true);
        key.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        box.addView(key);
        TextView error = new TextView(this);
        error.setTextColor(0xffb3261e);
        error.setPadding(0, 12, 0, 12);
        if (problem != null) error.setText(problem);
        box.addView(error);
        Button register = new Button(this);
        register.setText("Registrar esta tablet");
        register.setOnClickListener(view -> {
            String empresa = company.getText().toString().trim();
            String clave = key.getText().toString().trim();
            if (empresa.isEmpty() || clave.isEmpty()) { error.setText("Escribe la empresa y la clave."); return; }
            error.setText("Registrando…");
            register.setEnabled(false);
            new Thread(() -> {
                try {
                    String[] identity = Enrollment.identity(this);
                    JSONObject answer = new DirectoryApi(this).enroll(empresa, clave, identity[2], Build.MODEL, "servidor");
                    Enrollment fresh = Enrollment.fromAnswer(answer, new Enrollment());
                    fresh.deviceId = identity[0];
                    fresh.privateKey = identity[1];
                    fresh.publicKey = identity[2];
                    if (!"servidor".equals(fresh.rol)) throw new DirectoryApi.Failure(403, "Esa clave no es la de RH de la empresa.");
                    fresh.save(this);
                    runOnUiThread(this::startServer);
                } catch (DirectoryApi.Failure failure) {
                    runOnUiThread(() -> { error.setText(failure.getMessage()); register.setEnabled(true); });
                } catch (JSONException unexpected) {
                    runOnUiThread(() -> { error.setText("El servicio respondió algo inesperado."); register.setEnabled(true); });
                }
            }, "relo-register").start();
        });
        box.addView(register);
    }

    // ---- Servidor encendido ----

    private void startServer() {
        Intent consent = Vpn.permissionIntent(this);
        if (consent != null) { startActivityForResult(consent, VPN_REQUEST); return; }
        showStatus();
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == VPN_REQUEST) showStatus();
    }

    private void showStatus() {
        box.removeAllViews();
        status = new TextView(this);
        status.setTextSize(18);
        box.addView(status);
        open = new Button(this);
        open.setText("Abrir el panel en esta tablet");
        open.setEnabled(false);
        open.setOnClickListener(view -> startActivity(new Intent(this, PanelActivity.class)));
        box.addView(open, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        Button other = new Button(this);
        other.setText("Registrar otra empresa");
        other.setOnClickListener(view -> showRegistration(null));
        box.addView(other);
        startForegroundService(new Intent(this, ServerService.class));
        // Sin esta excepción, Android puede dormir el servidor con la pantalla apagada.
        if (!getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) {
            startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
        }
        refresh.run();
    }

    @Override protected void onResume() {
        super.onResume();
        if (status != null) refresh.run();
    }

    @Override protected void onPause() { handler.removeCallbacksAndMessages(null); super.onPause(); }

    private final Runnable refresh = new Runnable() {
        @Override public void run() {
            Enrollment e = Enrollment.load(MainActivity.this);
            String fingerprint = read(new File(getFilesDir(), ServerService.FINGERPRINT_PATH));
            String password = read(new File(getFilesDir(), ServerService.PASSWORD_FILE));
            boolean ready = !fingerprint.isEmpty();
            status.setText((ready ? "Servidor encendido.\n" : "Encendiendo el servidor…\n")
                + (e == null ? "" : "\nEmpresa: " + e.nombreEmpresa + " (" + e.empresa + ")\nDirección en la VPN: https://" + e.address + ":" + ServerService.PORT)
                + "\n\nPanel de RH en esta tablet:\n  Usuario: " + ServerService.ADMIN_EMAIL + "\n  Contraseña: " + (password.isEmpty() ? "(aún no se crea)" : password)
                + "\n\nHuella del certificado:\n  " + (ready ? fingerprint.substring(0, 16) + "…" : "(aún no se crea)")
                + "\n\nLos empleados y las tablets de sucursal entran con las claves que genera RH en el panel (Empleados > Clave del teléfono, Sucursales > Clave de la tablet).");
            open.setEnabled(ready);
            handler.postDelayed(this, 2000);
        }
    };

    private static String read(File file) {
        try { return new String(Files.readAllBytes(file.toPath())).trim(); } catch (Exception failure) { return ""; }
    }
}
