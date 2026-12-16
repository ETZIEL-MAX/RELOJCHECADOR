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
import android.view.MenuItem;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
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
        ScrollView scroll = scroller = new ScrollView(this);
        Branding.background(this, scroll);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        // Deja libre la barra de navegación (y el teclado) para que el último botón se pueda tocar.
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(0, 0, 0, insets.getSystemWindowInsetBottom() + Branding.dp(this, 72));
            return insets;
        });
        FrameLayout.LayoutParams cardParams = Branding.cardParams(this);
        cardParams.topMargin = Math.round(104 * getResources().getDisplayMetrics().density); // debajo de la barra superior
        cardParams.gravity = android.view.Gravity.TOP; // en una pantalla que se desplaza, arriba y no centrada
        scroll.addView(box, cardParams);
        setContentView(scroll);
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        Enrollment current = Enrollment.load(this);
        if (current != null && "servidor".equals(current.rol)) afterRegistration(); else showRegistration(null);
    }

    /** Qué hace «atrás» en la pantalla actual. Sin pantalla anterior, solo manda la app al fondo: el servidor sigue encendido. */
    private Runnable backAction;
    private ScrollView scroller;

    private void setBack(Runnable action) {
        backAction = action;
        Branding.showBackArrow(this, action != null);
        if (scroller != null) scroller.scrollTo(0, 0); // cada pantalla empieza desde arriba
    }

    @Override public void onBackPressed() {
        if (backAction != null) backAction.run(); else moveTaskToBack(true);
    }

    @Override public boolean onOptionsItemSelected(MenuItem item) {
        if (item.getItemId() == android.R.id.home) { onBackPressed(); return true; }
        return super.onOptionsItemSelected(item);
    }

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
        box.addView(Branding.header(this, "Crea la cuenta de RH", "Paso 2 de 2"));
        box.addView(Branding.paragraph(this, "Con este correo y esta contraseña entrará RH al panel de nóminas: desde esta tablet o desde cualquier computadora."), Branding.gap(this, 14));
        box.addView(Branding.note(this, "Guárdalos bien: son solo de RH y nadie más los puede recuperar.", 1), Branding.gap(this, 12));
        EditText email = Branding.field(this, box, "Correo de RH", "rh@miempresa.mx", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        EditText password = Branding.field(this, box, "Contraseña (mínimo 12 caracteres)", "Contraseña", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        EditText again = Branding.field(this, box, "Repite la contraseña", "Otra vez", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        TextView error = Branding.note(this, "", 2);
        error.setVisibility(View.GONE);
        box.addView(error, Branding.gap(this, 12));
        if (problem != null) { error.setText(problem); error.setVisibility(View.VISIBLE); }
        Button create = Branding.primary(this, "Crear cuenta y encender el servidor");
        create.setOnClickListener(view -> {
            String mail = email.getText().toString().trim();
            String clave = password.getText().toString();
            String message = null;
            if (!mail.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) message = "Escribe un correo válido, por ejemplo rh@miempresa.mx.";
            else if (clave.length() < 12) message = "La contraseña necesita al menos 12 caracteres.";
            else if (!clave.equals(again.getText().toString())) message = "Las dos contraseñas no coinciden.";
            if (message != null) { error.setText(message); error.setVisibility(View.VISIBLE); return; }
            try {
                JSONObject account = new JSONObject().put("email", mail).put("password", clave);
                try (FileOutputStream out = new FileOutputStream(new File(getFilesDir(), ServerService.PENDING_ADMIN_FILE))) {
                    out.write(account.toString().getBytes(StandardCharsets.UTF_8));
                }
            } catch (Exception failure) {
                error.setText("No se pudo guardar la cuenta. Intenta de nuevo.");
                error.setVisibility(View.VISIBLE);
                return;
            }
            startServer();
        });
        box.addView(create, Branding.gap(this, 14));
        setBack(() -> showRegistration(null));
    }

    // ---- Registro de la tablet como servidor de una empresa ----

    /** Independiente: sin directorio ni contraseña de empresa; solo se escribe el nombre de la empresa. */
    private void showLocalRegistration(String problem) {
        handler.removeCallbacksAndMessages(null);
        status = null;
        box.removeAllViews();
        box.addView(Branding.header(this, "Nóminas RELO", "Versión independiente: solo esta tablet"));
        box.addView(Branding.paragraph(this, "Esta tablet guarda las checadas y calcula las nóminas por sí sola. No se conecta con teléfonos ni con otros equipos: todo se checa y se consulta aquí. Paso 1 de 2:"), Branding.gap(this, 14));
        EditText company = Branding.field(this, box, "Nombre de tu empresa", "Ejemplo: Mi Empresa S.A.");
        TextView error = Branding.note(this, "", 2);
        error.setVisibility(View.GONE);
        box.addView(error, Branding.gap(this, 12));
        if (problem != null) { error.setText(problem); error.setVisibility(View.VISIBLE); }
        Button next = Branding.primary(this, "Continuar");
        next.setOnClickListener(view -> {
            String name = company.getText().toString().trim();
            if (name.isEmpty()) { error.setText("Escribe el nombre de tu empresa."); error.setVisibility(View.VISIBLE); return; }
            Enrollment.local(this, name).save(this);
            afterRegistration();
        });
        box.addView(next, Branding.gap(this, 14));
        box.addView(Branding.note(this, "Deja esta tablet conectada a la corriente: mientras esté encendida, se puede checar.", 0), Branding.gap(this, 12));
        Enrollment existing = Enrollment.load(this);
        setBack(existing != null && "servidor".equals(existing.rol) && hasRhAccount() ? this::startServer : null);
    }

    private void showRegistration(String problem) {
        if (Enrollment.standalone(this)) { showLocalRegistration(problem); return; }
        handler.removeCallbacksAndMessages(null);
        status = null;
        box.removeAllViews();
        box.addView(Branding.header(this, "Nóminas RELO", "El servidor y el panel de RH de tu empresa"));
        box.addView(Branding.paragraph(this, "Esta tablet será el cerebro de tu empresa: guarda las checadas de todos y calcula las nóminas. Para empezar, paso 1 de 2:"), Branding.gap(this, 14));
        box.addView(Branding.steps(this,
            "Crea tu empresa en la web de RELO (botón de abajo), si aún no lo hiciste.",
            "Escribe aquí el nombre de tu empresa y su contraseña: te los dio la web al crearla."), Branding.gap(this, 10));
        EditText company = Branding.field(this, box, "Nombre de tu empresa", "Ejemplo: mi-empresa");
        EditText key = Branding.field(this, box, "Contraseña de la empresa", "La que te dio la web", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        TextView error = Branding.note(this, "", 2);
        error.setVisibility(View.GONE);
        box.addView(error, Branding.gap(this, 12));
        if (problem != null) { error.setText(problem); error.setVisibility(View.VISIBLE); }
        Button register = Branding.primary(this, "Registrar esta tablet");
        register.setOnClickListener(view -> {
            String empresa = company.getText().toString().trim();
            String clave = key.getText().toString().trim();
            if (empresa.isEmpty() || clave.isEmpty()) { error.setText("Falta algo: escribe el nombre de tu empresa y su contraseña."); error.setVisibility(View.VISIBLE); return; }
            error.setText("Registrando…");
            error.setVisibility(View.VISIBLE);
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
        box.addView(register, Branding.gap(this, 14));
        box.addView(Branding.note(this, "Deja esta tablet conectada a la corriente y al Wi-Fi: mientras esté encendida, tus empleados pueden checar.", 0), Branding.gap(this, 12));
        box.addView(Branding.webLink(this));
        // Si ya había una empresa registrada, la flecha regresa a la pantalla del servidor encendido.
        Enrollment existing = Enrollment.load(this);
        setBack(existing != null && "servidor".equals(existing.rol) && hasRhAccount() ? this::startServer : null);
    }

    // ---- Servidor encendido ----

    private void startServer() {
        // Independiente: no hay VPN, así que no se pide su permiso.
        Intent consent = Enrollment.standalone(this) ? null : Vpn.permissionIntent(this);
        if (consent != null) { showVpnExplanation(consent); return; }
        showStatus();
    }

    /** Antes del diálogo de Android, explica qué es el permiso de VPN y por qué se pide. */
    private void showVpnExplanation(Intent consent) {
        handler.removeCallbacksAndMessages(null);
        status = null;
        box.removeAllViews();
        box.addView(Branding.title(this, "Un permiso de Android"));
        box.addView(Branding.paragraph(this, "Android te va a preguntar si permites una «conexión VPN»."), Branding.gap(this, 12));
        box.addView(Branding.note(this, "Es normal y es seguro: es el túnel privado por el que los teléfonos y tablets de tu empresa llegan a este servidor. Sin él nadie podría checar.", 0), Branding.gap(this, 12));
        box.addView(Branding.paragraph(this, "Cuando aparezca el aviso, toca «Aceptar» (o «OK»)."), Branding.gap(this, 12));
        Button ok = Branding.primary(this, "Entendido, continuar");
        ok.setOnClickListener(view -> startActivityForResult(consent, VPN_REQUEST));
        box.addView(ok, Branding.gap(this, 18));
        setBack(null);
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
        setBack(null);
        box.addView(Branding.header(this, "Nóminas RELO", "El servidor de tu empresa"));
        status = new TextView(this);
        status.setTextSize(20);
        status.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        status.setTextColor(Branding.GREEN_DARK);
        box.addView(status, Branding.gap(this, 14));
        rhInfo = Branding.note(this, "", 0);
        box.addView(rhInfo, Branding.gap(this, 10));
        open = Branding.primary(this, "Abrir el panel en esta tablet");
        open.setEnabled(false);
        open.setOnClickListener(view -> startActivity(new Intent(this, PanelActivity.class)));
        box.addView(open, Branding.gap(this, 12));
        battery = Branding.note(this, "Falta un ajuste: permite que la app funcione sin restricciones de batería. Si no, Android puede apagar el servidor cuando la tablet se suspende.", 1);
        box.addView(battery, Branding.gap(this, 12));
        batteryButton = Branding.secondary(this, "Permitir sin restricciones de batería");
        batteryButton.setOnClickListener(view -> startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))));
        box.addView(batteryButton, Branding.gap(this, 8));
        box.addView(Branding.title(this, "¿Cómo se usa?"), Branding.gap(this, 22));
        box.addView(Branding.paragraph(this, "Para RH, el panel:"), Branding.gap(this, 8));
        companyUrl = Branding.paragraph(this, "");
        box.addView(Branding.steps(this,
            "En esta tablet: toca «Abrir el panel en esta tablet».",
            "En una computadora: abre el enlace de tu empresa (abajo) e inicia sesión con el correo y la contraseña de RH."), Branding.gap(this, 6));
        box.addView(companyUrl, Branding.gap(this, 8));
        box.addView(Branding.paragraph(this, "Para que tus empleados chequen:"), Branding.gap(this, 16));
        box.addView(Branding.steps(this,
            "En el panel: Configuración, «Enlaces para checar».",
            "Toca «Generar enlace» junto al empleado y mándaselo por WhatsApp. Dale aparte su PIN de 6 dígitos.",
            "Él abre el enlace en su teléfono, escribe el PIN y listo: el teléfono queda guardado.",
            "Las tablets de sucursal usan una clave aparte: Sucursales, «Clave de la tablet»."), Branding.gap(this, 6));
        technical = new TextView(this);
        technical.setTextSize(13);
        technical.setTextColor(0xFF5B6B62);
        box.addView(technical, Branding.gap(this, 22));
        box.addView(Branding.webLink(this));
        Button other = Branding.linkButton(this, "Registrar otra empresa");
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

    private TextView rhInfo, companyUrl, technical;

    private final Runnable refresh = new Runnable() {
        @Override public void run() {
            if (status == null) return;
            Enrollment e = Enrollment.load(MainActivity.this);
            String fingerprint = read(new File(getFilesDir(), ServerService.FINGERPRINT_PATH));
            String rhEmail = read(new File(getFilesDir(), ServerService.RH_READY_FILE));
            boolean ready = !fingerprint.isEmpty();
            status.setText(ready ? "✅ Servidor encendido" : "⏳ Encendiendo el servidor…");
            rhInfo.setText((e == null ? "" : "Empresa: " + e.nombreEmpresa + "\n")
                + "Correo de RH: " + (rhEmail.isEmpty() ? "(se crea al encender)" : rhEmail) + "\nContraseña: la que escribiste al crear la cuenta.");
            String link = e == null || Enrollment.standalone(MainActivity.this) ? null : Branding.companyLink(MainActivity.this, e.empresa);
            companyUrl.setText(link == null ? "" : "Enlace de tu empresa: " + link);
            technical.setText("Datos técnicos: " + (e == null ? "" : "dirección https://" + e.address + ":" + ServerService.PORT + " · ")
                + "huella " + (ready ? fingerprint.substring(0, 16) + "…" : "(aún no se crea)"));
            open.setEnabled(ready);
            boolean exempt = getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName());
            battery.setVisibility(exempt ? View.GONE : View.VISIBLE);
            batteryButton.setVisibility(exempt ? View.GONE : View.VISIBLE);
            handler.postDelayed(this, 2000);
        }
    };

    private static String read(File file) {
        try { return new String(Files.readAllBytes(file.toPath())).trim(); } catch (Exception failure) { return ""; }
    }
}
