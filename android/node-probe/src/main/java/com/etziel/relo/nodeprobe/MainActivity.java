package com.etziel.relo.nodeprobe;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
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
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import com.etziel.relo.webshell.Branding;
import com.etziel.relo.webshell.DirectoryApi;
import com.etziel.relo.webshell.Enrollment;
import com.etziel.relo.webshell.Vpn;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.json.JSONException;
import org.json.JSONObject;

/** Pantalla de Nóminas RELO: se registra con Empresa y contraseña, crea la cuenta de RH y enciende el servidor. */
public final class MainActivity extends Activity {
    private static final int VPN_REQUEST = 71;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private LinearLayout box;
    private TextView status;
    private Button open;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        // Es el servidor de la empresa: la pantalla se queda prendida mientras la app está al frente.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        Branding.card(this, box);
        ScrollView scroll = new ScrollView(this);
        Branding.background(this, scroll);
        scroll.setFillViewport(true);
        FrameLayout.LayoutParams cardParams = Branding.cardParams(this);
        cardParams.topMargin = Math.round(104 * getResources().getDisplayMetrics().density); // debajo de la barra superior
        cardParams.gravity = android.view.Gravity.TOP; // en una pantalla que se desplaza, arriba y no centrada
        scroll.addView(box, cardParams);
        setContentView(scroll);
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        Enrollment current = Enrollment.load(this);
        if (current != null && "servidor".equals(current.rol)) afterRegistration(); else showRegistration(null);
    }

    /** El servidor de la empresa no se cierra: atrás solo la manda al fondo, sigue encendido. */
    @Override public void onBackPressed() { moveTaskToBack(true); }

    private boolean hasRhAccount() {
        return new File(getFilesDir(), ServerService.RH_READY_FILE).isFile() || new File(getFilesDir(), ServerService.PENDING_ADMIN_FILE).isFile();
    }

    private void afterRegistration() {
        if (hasRhAccount()) startServer(); else showRhAccountForm(null);
    }

    // ---- Cuenta de RH (correo y contraseña propios) ----

    private void showRhAccountForm(String problem) {
        handler.removeCallbacksAndMessages(null);
        box.removeAllViews();
        TextView title = new TextView(this);
        title.setText("Crea la cuenta de RH");
        title.setTextSize(24);
        box.addView(title);
        TextView help = new TextView(this);
        help.setText("Con este correo y contraseña entra RH al panel de nóminas, desde esta tablet o desde un enlace en cualquier computadora. Guárdalos: son de RH y nadie más los puede recuperar.");
        help.setTextSize(16);
        help.setPadding(0, 16, 0, 24);
        box.addView(help);
        EditText email = new EditText(this);
        email.setHint("Correo de RH");
        email.setSingleLine(true);
        email.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        box.addView(email);
        EditText password = new EditText(this);
        password.setHint("Contraseña (mínimo 12 caracteres)");
        password.setSingleLine(true);
        password.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        box.addView(password);
        EditText again = new EditText(this);
        again.setHint("Repite la contraseña");
        again.setSingleLine(true);
        again.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        box.addView(again);
        TextView error = new TextView(this);
        error.setTextColor(0xffb3261e);
        error.setPadding(0, 12, 0, 12);
        if (problem != null) error.setText(problem);
        box.addView(error);
        Button create = new Button(this);
        create.setText("Crear cuenta y encender el servidor");
        create.setOnClickListener(view -> {
            String mail = email.getText().toString().trim();
            String clave = password.getText().toString();
            if (!mail.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) { error.setText("Escribe un correo válido."); return; }
            if (clave.length() < 12) { error.setText("La contraseña necesita al menos 12 caracteres."); return; }
            if (!clave.equals(again.getText().toString())) { error.setText("Las contraseñas no coinciden."); return; }
            try {
                JSONObject account = new JSONObject().put("email", mail).put("password", clave);
                try (FileOutputStream out = new FileOutputStream(new File(getFilesDir(), ServerService.PENDING_ADMIN_FILE))) {
                    out.write(account.toString().getBytes(StandardCharsets.UTF_8));
                }
            } catch (Exception failure) {
                error.setText("No se pudo guardar la cuenta. Intenta de nuevo.");
                return;
            }
            startServer();
        });
        box.addView(create);
    }

    // ---- Registro de la tablet como servidor de una empresa ----

    private void showRegistration(String problem) {
        handler.removeCallbacksAndMessages(null);
        box.removeAllViews();
        TextView title = new TextView(this);
        title.setText("Nóminas RELO");
        title.setTextSize(24);
        box.addView(title);
        TextView help = new TextView(this);
        help.setText("Escribe el nombre de tu empresa y su contraseña (se dan de alta en la página de RELO) para que este equipo sea el servidor de nóminas.");
        help.setTextSize(16);
        help.setPadding(0, 16, 0, 24);
        box.addView(help);
        EditText company = new EditText(this);
        company.setHint("Empresa");
        company.setSingleLine(true);
        box.addView(company);
        EditText key = new EditText(this);
        key.setHint("Contraseña de la empresa");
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
            if (empresa.isEmpty() || clave.isEmpty()) { error.setText("Escribe la empresa y su contraseña."); return; }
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
                    if (!"servidor".equals(fresh.rol)) throw new DirectoryApi.Failure(403, "Esa contraseña no es la de la empresa.");
                    fresh.save(this);
                    runOnUiThread(this::afterRegistration);
                } catch (DirectoryApi.Failure failure) {
                    runOnUiThread(() -> { error.setText(failure.getMessage()); register.setEnabled(true); });
                } catch (JSONException unexpected) {
                    runOnUiThread(() -> { error.setText("El servicio respondió algo inesperado."); register.setEnabled(true); });
                }
            }, "relo-register").start();
        });
        box.addView(register);
        box.addView(Branding.webLink(this));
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

    private TextView battery;
    private Button batteryButton;

    /** Registrar otra empresa apaga el servidor y deja a todos sin acceso: se pide escribir APAGAR. */
    private void confirmReset() {
        EditText confirm = new EditText(this);
        confirm.setHint("Escribe APAGAR");
        new AlertDialog.Builder(this)
            .setTitle("¿Apagar el servidor?")
            .setMessage("Esto apaga el servidor de nóminas: ningún equipo podrá checar ni abrir el panel hasta que registres una empresa. Escribe APAGAR para continuar.")
            .setView(confirm)
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Continuar", (dialog, which) -> {
                if (confirm.getText().toString().trim().equalsIgnoreCase("APAGAR")) showRegistration(null);
            }).show();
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
        battery = new TextView(this);
        battery.setTextColor(0xffb3261e);
        battery.setTextSize(16);
        box.addView(battery);
        batteryButton = new Button(this);
        batteryButton.setText("Permitir que funcione sin restricciones de batería");
        batteryButton.setOnClickListener(view -> startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))));
        box.addView(batteryButton);
        box.addView(Branding.webLink(this));
        Button other = new Button(this);
        other.setText("Registrar otra empresa");
        other.setOnClickListener(view -> confirmReset());
        box.addView(other);
        startForegroundService(new Intent(this, ServerService.class));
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
            String rhEmail = read(new File(getFilesDir(), ServerService.RH_READY_FILE));
            boolean ready = !fingerprint.isEmpty();
            status.setText((ready ? "Servidor encendido.\n" : "Encendiendo el servidor…\n")
                + (e == null ? "" : "\nEmpresa: " + e.nombreEmpresa + " (" + e.empresa + ")\nDirección en la VPN: https://" + e.address + ":" + ServerService.PORT)
                + "\n\nPanel de RH:\n  Correo: " + (rhEmail.isEmpty() ? "(se crea al encender)" : rhEmail) + "\n  Contraseña: la que escribiste al crear la cuenta"
                + "\n\nHuella del certificado:\n  " + (ready ? fingerprint.substring(0, 16) + "…" : "(aún no se crea)")
                + "\n\nLos empleados y las tablets de sucursal entran con las claves que genera RH en el panel (Empleados > Clave del teléfono, Sucursales > Clave de la tablet).");
            open.setEnabled(ready);
            boolean exempt = getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName());
            battery.setText(exempt ? "" : "⚠ Falta permitir que funcione sin restricciones de batería; si no, Android puede apagar el servidor al suspender la tablet.");
            batteryButton.setVisibility(exempt ? android.view.View.GONE : android.view.View.VISIBLE);
            handler.postDelayed(this, 2000);
        }
    };

    private static String read(File file) {
        try { return new String(Files.readAllBytes(file.toPath())).trim(); } catch (Exception failure) { return ""; }
    }
}
