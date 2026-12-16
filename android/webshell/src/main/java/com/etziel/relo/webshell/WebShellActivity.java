package com.etziel.relo.webshell;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.net.http.SslCertificate;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.text.InputType;
import android.util.Base64;
import android.view.Gravity;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import org.json.JSONObject;

/**
 * Envoltorio de la web de RELOchecador. Cada aplicación solo dice qué página abre.
 * La primera vez pide la dirección del servidor de la empresa; después abre directo.
 */
public abstract class WebShellActivity extends Activity {
    private static final int PERMISSIONS = 61;
    private static final int CHOOSE_FILE = 62;
    private static final int VPN_REQUEST = 63;
    private static final int SAVE_AS = 64;
    /** Último archivo exportado: se puede compartir o copiar a una USB sin volver a pedirlo al servidor. */
    private byte[] lastBytes;
    private String lastName = "";
    private String lastType = "";
    private static final String SERVER_KEY = "server";
    private static final String FINGERPRINT_KEY = "fingerprint";

    /** Ruta que abre esta aplicación, por ejemplo «/checar». */
    protected abstract String startPath();

    /** Tipo de equipo que pide ser esta app al directorio: «telefono» (Checador) o «rh» (Nómina). */
    protected String enrollRole() { return "telefono"; }

    /** Conexión fija (la tablet abre su propio servidor). Si devuelve algo, no se pide empresa ni se puede cambiar. */
    protected static final class Connection {
        final String server;
        final String fingerprint;
        public Connection(String server, String fingerprint) { this.server = server; this.fingerprint = fingerprint; }
    }
    protected Connection presetConnection() { return null; }

    private SharedPreferences prefs;
    private FrameLayout root;
    private WebView web;
    private View errorView;
    private String server;
    private String fingerprint;
    private boolean preset;
    private Enrollment enrollment;
    private Bundle pendingState;
    private PermissionRequest pendingCamera;
    private String pendingGeoOrigin;
    private GeolocationPermissions.Callback pendingGeo;
    private ValueCallback<Uri[]> fileCallback;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("relo", MODE_PRIVATE);
        root = new FrameLayout(this);
        Branding.background(this, root);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            // La barra de arriba (título y flecha de volver) se dibuja encima: se deja su espacio para que no tape nada.
            android.util.TypedValue bar = new android.util.TypedValue();
            int barHeight = getTheme().resolveAttribute(android.R.attr.actionBarSize, bar, true)
                ? android.util.TypedValue.complexToDimensionPixelSize(bar.data, getResources().getDisplayMetrics()) : 0;
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop() + barHeight,
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(root);
        Connection fixed = presetConnection();
        preset = fixed != null;
        if (preset) {
            server = ServerAddress.normalize(fixed.server);
            fingerprint = fixed.fingerprint;
            showWeb(state);
            return;
        }
        enrollment = Enrollment.load(this);
        if (enrollment != null) { connect(state); return; }
        // Dirección escrita a mano (servidor con certificado normal): solo para casos especiales.
        server = ServerAddress.normalize(prefs.getString(SERVER_KEY, ""));
        fingerprint = prefs.getString(FINGERPRINT_KEY, null);
        if (server == null) showSetup(null); else showWeb(state);
    }

    // ---- Dirección del servidor ----

    private void showSetup(String problem) {
        root.removeAllViews();
        web = null;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.addView(Branding.header(this, getApplicationInfo().loadLabel(getPackageManager()).toString(), "Registra tu entrada y salida"));
        box.addView(Branding.paragraph(this, "Con esta app checas con tu cara y tu ubicación. Para empezar necesitas 2 datos que te da tu RH:"), Branding.gap(this, 16));
        box.addView(Branding.steps(this, "El nombre de tu empresa.", "Tu clave personal. Se ve así: ABCD-EFGH-JKLM."), Branding.gap(this, 10));
        EditText company = Branding.field(this, box, "1. Nombre de tu empresa", "Ejemplo: mi-empresa", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_NORMAL);
        company.setImeOptions(EditorInfo.IME_ACTION_NEXT);
        EditText key = Branding.field(this, box, "2. Tu clave", "ABCD-EFGH-JKLM", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        key.setImeOptions(EditorInfo.IME_ACTION_GO);
        TextView error = Branding.note(this, "", 2);
        error.setVisibility(View.GONE);
        box.addView(error, Branding.gap(this, 12));
        if (problem != null) { error.setText(problem); error.setVisibility(View.VISIBLE); }
        Button connect = Branding.primary(this, "Continuar");
        Runnable submit = () -> {
            String empresa = company.getText().toString().trim();
            String clave = key.getText().toString().trim();
            if (empresa.isEmpty() || clave.isEmpty()) { error.setText("Falta algo: escribe el nombre de tu empresa y tu clave."); error.setVisibility(View.VISIBLE); return; }
            error.setText("Registrando este equipo…");
            error.setVisibility(View.VISIBLE);
            connect.setEnabled(false);
            new Thread(() -> {
                try {
                    String[] identity = Enrollment.identity(this);
                    JSONObject answer = new DirectoryApi(this).enroll(empresa, clave, identity[2], Build.MODEL, enrollRole());
                    Enrollment fresh = Enrollment.fromAnswer(answer, new Enrollment());
                    fresh.deviceId = identity[0];
                    fresh.privateKey = identity[1];
                    fresh.publicKey = identity[2];
                    fresh.accessKey = "telefono".equals(fresh.rol) || "tablet".equals(fresh.rol) ? clave : null;
                    fresh.save(this);
                    runOnUiThread(() -> { enrollment = fresh; connect(null); });
                } catch (DirectoryApi.Failure failure) {
                    runOnUiThread(() -> { error.setText(failure.getMessage()); connect.setEnabled(true); });
                } catch (org.json.JSONException unexpected) {
                    runOnUiThread(() -> { error.setText("El servicio respondió algo inesperado. Inténtalo de nuevo."); connect.setEnabled(true); });
                }
            }, "relo-enroll").start();
        };
        connect.setOnClickListener(view -> submit.run());
        key.setOnEditorActionListener((view, action, event) -> { submit.run(); return true; });
        box.addView(connect, Branding.gap(this, 14));
        box.addView(Branding.paragraph(this, "Solo se pide una vez: después este teléfono se acuerda de todo y abre directo."), Branding.gap(this, 10));
        Button help = Branding.linkButton(this, "No tengo mi clave: ¿cómo la consigo?");
        help.setOnClickListener(view -> showKeyHelp());
        box.addView(help);
        Button manual = Branding.linkButton(this, "Opciones avanzadas: usar una dirección");
        manual.setOnClickListener(view -> showAddressSetup(null));
        box.addView(manual);
        box.addView(Branding.webLink(this));
        Branding.card(this, box);
        root.addView(Branding.scroll(this, box), new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setBack(null);
    }

    /** Explica cómo conseguir la clave, para quien abre la app sin saber qué escribir. */
    private void showKeyHelp() {
        root.removeAllViews();
        web = null;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.addView(Branding.title(this, "¿Cómo consigo mi clave?"));
        box.addView(Branding.steps(this,
            "Pídesela a tu RH (la persona que lleva las nóminas).",
            "RH la genera en su panel: Configuración, luego «Enlaces para checar» y «Generar enlace».",
            "Te la manda junto con el nombre de tu empresa, por mensaje o en persona."), Branding.gap(this, 16));
        box.addView(Branding.note(this, "Si tu RH te mandó un enlace, no escribas nada aquí: ábrelo en este teléfono y escribe el PIN de 6 dígitos que te dio.", 0), Branding.gap(this, 16));
        box.addView(Branding.note(this, "Cada clave sirve para un solo teléfono. Si cambias de teléfono, pide una clave nueva.", 1), Branding.gap(this, 10));
        Button done = Branding.primary(this, "Entendido");
        done.setOnClickListener(view -> showSetup(null));
        box.addView(done, Branding.gap(this, 18));
        Branding.card(this, box);
        root.addView(Branding.scroll(this, box), new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setBack(() -> showSetup(null));
    }

    // ---- Conexión segura con la empresa (VPN) ----

    private void connect(Bundle state) {
        showNotice("Conectando con la empresa…", null);
        final Enrollment known = enrollment;
        new Thread(() -> {
            // Si otra app de RELO ya tiene la VPN de la empresa, se usa esa y no se pide ni se enciende otra.
            boolean shared = known != null && known.serverUrl() != null
                && Vpn.reachable(known.serverAddress, known.serverPort, 2500);
            runOnUiThread(() -> {
                if (shared) {
                    server = known.serverUrl();
                    fingerprint = known.serverFingerprint;
                    showWeb(state);
                    return;
                }
                Intent consent = Vpn.permissionIntent(this);
                if (consent != null) {
                    showVpnExplanation(consent, state);
                    return;
                }
                startTunnel(state);
            });
        }, "relo-compartida").start();
    }

    private void startTunnel(Bundle state) {
        final Enrollment current = enrollment;
        new Thread(() -> {
            Enrollment latest = current;
            try {
                // Dirección y huella del servidor al día; sin internet se usan las últimas guardadas.
                latest = Enrollment.fromAnswer(new DirectoryApi(this).config(current.deviceToken), current);
                latest.save(this);
            } catch (DirectoryApi.Failure failure) {
                if (failure.status == 401) {
                    Enrollment.clear(this);
                    Vpn.down(this);
                    runOnUiThread(() -> { enrollment = null; showSetup("Este equipo ya no tiene acceso. Escribe de nuevo la empresa y la clave."); });
                    return;
                }
            } catch (org.json.JSONException ignored) {
                // Respuesta rara: se siguen usando los datos guardados.
            }
            final Enrollment ready = latest;
            Exception lastFailure = null;
            for (int attempt = 0; attempt < 3; attempt++) {
                try {
                    Vpn.up(this, ready);
                    lastFailure = null;
                    break;
                } catch (Exception failure) {
                    // Justo después de dar el permiso, Android a veces tarda en dejar crear el túnel.
                    lastFailure = failure;
                    android.util.Log.e("relo", "No se pudo encender la VPN (intento " + (attempt + 1) + ")", failure);
                    try { Thread.sleep(2000); } catch (InterruptedException stop) { Thread.currentThread().interrupt(); break; }
                }
            }
            if (lastFailure != null) {
                runOnUiThread(() -> showNotice("No se pudo encender la conexión segura con la empresa.", () -> connect(state)));
                return;
            }
            runOnUiThread(() -> {
                enrollment = ready;
                if (ready.serverUrl() == null) {
                    showNotice("La tablet de la empresa todavía no está en línea.", () -> connect(state));
                    return;
                }
                server = ready.serverUrl();
                fingerprint = ready.serverFingerprint;
                showWeb(state);
            });
        }, "relo-vpn").start();
    }

    /** Pantalla de aviso: mientras trabaja muestra una rueda; si falló, dice qué hacer y ofrece reintentar. */
    private void showNotice(String text, Runnable retry) {
        root.removeAllViews();
        web = null;
        errorView = null;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        if (retry == null) {
            box.addView(Branding.waiting(this, text));
            box.addView(Branding.paragraph(this, "Se está creando una conexión segura con tu empresa. La primera vez puede tardar unos segundos."), Branding.gap(this, 12));
        } else {
            box.addView(Branding.title(this, "No se pudo conectar"));
            box.addView(Branding.note(this, text, 1), Branding.gap(this, 12));
            box.addView(Branding.paragraph(this, "Revisa que tengas internet y que la tablet de tu empresa esté encendida. Si sigue igual, avisa a RH."), Branding.gap(this, 12));
            Button again = Branding.primary(this, "Reintentar");
            again.setOnClickListener(view -> retry.run());
            box.addView(again, Branding.gap(this, 16));
            if (!preset) {
                Button change = Branding.secondary(this, "Cambiar de empresa");
                change.setOnClickListener(view -> changeServer());
                box.addView(change, Branding.gap(this, 10));
            }
        }
        Branding.card(this, box);
        root.addView(Branding.scroll(this, box), new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setBack(null);
    }

    /** Antes del diálogo de Android, dice qué es el permiso de VPN y por qué se pide. */
    private void showVpnExplanation(Intent consent, Bundle state) {
        root.removeAllViews();
        web = null;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.addView(Branding.title(this, "Un permiso de Android"));
        box.addView(Branding.paragraph(this, "Android te va a preguntar si permites una «conexión VPN»."), Branding.gap(this, 12));
        box.addView(Branding.note(this, "Es normal y es seguro: es el túnel privado que conecta este equipo con tu empresa. Sin él no se puede checar.", 0), Branding.gap(this, 12));
        box.addView(Branding.paragraph(this, "Cuando aparezca el aviso, toca «Aceptar» (o «OK»)."), Branding.gap(this, 12));
        Button ok = Branding.primary(this, "Entendido, continuar");
        ok.setOnClickListener(view -> { pendingState = state; startActivityForResult(consent, VPN_REQUEST); });
        box.addView(ok, Branding.gap(this, 18));
        Branding.card(this, box);
        root.addView(Branding.scroll(this, box), new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setBack(null);
    }

    /** Para un servidor con dirección pública y certificado normal (por ejemplo, una instalación en internet). */
    private void showAddressSetup(String problem) {
        root.removeAllViews();
        web = null;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.addView(Branding.title(this, "Dirección del servidor"));
        box.addView(Branding.paragraph(this, "Solo si tu RH te dio una dirección de internet en lugar de empresa y clave. Escríbela tal cual, por ejemplo: checador.miempresa.mx"), Branding.gap(this, 12));
        EditText address = Branding.field(this, box, "Dirección", "checador.miempresa.mx", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        TextView error = Branding.note(this, "", 2);
        error.setVisibility(View.GONE);
        box.addView(error, Branding.gap(this, 12));
        if (problem != null) { error.setText(problem); error.setVisibility(View.VISIBLE); }
        Button connect = Branding.primary(this, "Conectar");
        Runnable submit = () -> {
            String value = ServerAddress.normalize(address.getText().toString());
            if (value == null) {
                error.setText("Esa dirección no es válida. Debe ser una dirección segura (https).");
                error.setVisibility(View.VISIBLE);
                return;
            }
            prefs.edit().putString(SERVER_KEY, value).remove(FINGERPRINT_KEY).apply();
            server = value;
            fingerprint = null;
            showWeb(null);
        };
        connect.setOnClickListener(view -> submit.run());
        address.setOnEditorActionListener((view, action, event) -> { submit.run(); return true; });
        box.addView(connect, Branding.gap(this, 14));
        Button back = Branding.secondary(this, "Mejor usar empresa y clave");
        back.setOnClickListener(view -> showSetup(null));
        box.addView(back, Branding.gap(this, 10));
        Branding.card(this, box);
        root.addView(Branding.scroll(this, box), new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setBack(() -> showSetup(null));
    }

    private void changeServer() {
        if (preset) return;
        Enrollment.clear(this);
        Vpn.down(this);
        enrollment = null;
        prefs.edit().remove(SERVER_KEY).remove(FINGERPRINT_KEY).apply();
        server = null;
        fingerprint = null;
        if (web != null) { web.destroy(); web = null; }
        showSetup(null);
    }

    // ---- Web ----

    private void showWeb(Bundle state) {
        root.removeAllViews();
        errorView = null;
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(true);
        web.addJavascriptInterface(new Downloads(), "ReloAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((url, agent, disposition, mime, length) -> {
            if (url.startsWith("blob:")) saveBlob(url, "");
        });
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (state != null) web.restoreState(state);
        if (state == null || web.getUrl() == null) web.loadUrl(server + startPath());
        setBack(null);
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (web != null) web.saveState(state);
    }

    @Override protected void onDestroy() {
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    /** Qué hace «atrás» en la pantalla de registro actual (null: nada que regresar). En la web, atrás es el historial. */
    private Runnable backAction;

    /** Pone o quita la flecha de volver de la barra de arriba según haya a dónde regresar. */
    private void setBack(Runnable action) {
        backAction = action;
        Branding.showBackArrow(this, action != null || (web != null && web.canGoBack()));
    }

    @Override public void onBackPressed() {
        if (backAction != null) { backAction.run(); return; }
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override public boolean onCreateOptionsMenu(Menu menu) {
        menu.add(0, 1, 0, "Recargar");
        if (!preset) menu.add(0, 2, 1, "Cambiar empresa");
        return true;
    }

    @Override public boolean onOptionsItemSelected(MenuItem item) {
        if (item.getItemId() == android.R.id.home) { onBackPressed(); return true; }
        if (item.getItemId() == 1) { reload(); return true; }
        if (item.getItemId() == 2) { changeServer(); return true; }
        return super.onOptionsItemSelected(item);
    }

    private void reload() {
        if (web == null) return;
        if (errorView != null) { root.removeView(errorView); errorView = null; web.loadUrl(server + startPath()); }
        else web.reload();
    }

    private void showError() {
        if (errorView != null) return;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.addView(Branding.title(this, "No hay conexión con el servidor"));
        box.addView(Branding.paragraph(this, "Revisa que tengas internet y toca Reintentar. Si el problema sigue, avisa a RH: puede que la tablet de la empresa esté apagada."), Branding.gap(this, 12));
        Button retry = Branding.primary(this, "Reintentar");
        retry.setOnClickListener(view -> reload());
        box.addView(retry, Branding.gap(this, 16));
        if (!preset) {
            Button change = Branding.secondary(this, "Cambiar de empresa");
            change.setOnClickListener(view -> changeServer());
            box.addView(change, Branding.gap(this, 10));
        }
        Branding.card(this, box);
        errorView = Branding.scroll(this, box);
        root.addView(errorView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private final class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            if (ServerAddress.sameOrigin(server, url)) return false;
            String scheme = request.getUrl().getScheme();
            if ("https".equals(scheme) || "http".equals(scheme)) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl())); } catch (Exception ignored) { }
            }
            return true; // nada fuera del servidor de la empresa se abre dentro de la app
        }
        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) { injectDownloads(view); }
        @Override public void onPageFinished(WebView view, String url) { injectDownloads(view); }
        @Override public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) { if (backAction == null) Branding.showBackArrow(WebShellActivity.this, view.canGoBack()); }
        /** El servidor de la tablet usa un certificado propio: solo se acepta si es exactamente el que se registró. */
        @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            if (Pin.same(fingerprintOf(error.getCertificate()), fingerprint)) handler.proceed();
            else handler.cancel();
        }
        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showError();
        }
    }

    private static String fingerprintOf(SslCertificate certificate) {
        byte[] der = SslCertificate.saveState(certificate).getByteArray("x509-certificate");
        return der == null ? "" : Pin.sha256Hex(der);
    }

    // ---- Cámara, ubicación y archivos: solo para el servidor configurado ----

    private final class Chrome extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) {
            boolean ours = ServerAddress.sameOrigin(server, request.getOrigin().toString());
            boolean onlyCamera = true;
            for (String resource : request.getResources()) {
                if (!PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) onlyCamera = false;
            }
            if (!ours || !onlyCamera) { request.deny(); return; }
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
            } else {
                pendingCamera = request;
                requestPermissions(new String[] { Manifest.permission.CAMERA }, PERMISSIONS);
            }
        }
        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (!ServerAddress.sameOrigin(server, origin)) { callback.invoke(origin, false, false); return; }
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                callback.invoke(origin, true, false);
            } else {
                pendingGeoOrigin = origin;
                pendingGeo = callback;
                requestPermissions(new String[] { Manifest.permission.ACCESS_FINE_LOCATION }, PERMISSIONS + 1);
            }
        }
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                startActivityForResult(params.createIntent(), CHOOSE_FILE);
            } catch (Exception failure) {
                fileCallback = null;
                return false;
            }
            return true;
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (code == PERMISSIONS && pendingCamera != null) {
            if (granted) pendingCamera.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE }); else pendingCamera.deny();
            pendingCamera = null;
        } else if (code == PERMISSIONS + 1 && pendingGeo != null) {
            pendingGeo.invoke(pendingGeoOrigin, granted, false);
            pendingGeo = null;
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code == VPN_REQUEST) {
            Bundle state = pendingState;
            pendingState = null;
            if (result == RESULT_OK) startTunnel(state);
            else showNotice("Para conectarse a la empresa hace falta permitir la conexión VPN. Toca Reintentar y luego «Aceptar».", () -> connect(state));
            return;
        }
        if (code == SAVE_AS) {
            Uri target = result == RESULT_OK && data != null ? data.getData() : null;
            if (target == null || lastBytes == null) return;
            try (OutputStream out = getContentResolver().openOutputStream(target)) {
                out.write(lastBytes);
                Toast.makeText(this, "Archivo guardado donde elegiste.", Toast.LENGTH_LONG).show();
            } catch (Exception failure) {
                Toast.makeText(this, "No se pudo guardar ahí. Revisa que la USB esté conectada y tenga espacio.", Toast.LENGTH_LONG).show();
            }
            return;
        }
        if (code != CHOOSE_FILE || fileCallback == null) { super.onActivityResult(code, result, data); return; }
        fileCallback.onReceiveValue(result == RESULT_OK ? WebChromeClient.FileChooserParams.parseResult(result, data) : null);
        fileCallback = null;
    }

    // ---- Descargas (Excel y PDF salen como «blob:» y la WebView no los guarda sola) ----

    private void injectDownloads(WebView view) {
        view.evaluateJavascript("(function(){if(window.__reloDownloads)return;window.__reloDownloads=true;"
            + "var click=HTMLAnchorElement.prototype.click;"
            + "HTMLAnchorElement.prototype.click=function(){"
            + "if(this.download&&this.href&&this.href.indexOf('blob:')===0){window.__reloSave(this.href,this.download);return;}"
            + "return click.apply(this,arguments);};"
            + "window.__reloSave=function(url,name){fetch(url).then(function(r){return r.blob();}).then(function(b){"
            + "var f=new FileReader();f.onloadend=function(){ReloAndroid.save(String(f.result).split(',')[1]||'',name,b.type);};"
            + "f.readAsDataURL(b);});};})();", null);
    }

    private void saveBlob(String url, String name) {
        if (web == null) return;
        web.evaluateJavascript("window.__reloSave&&window.__reloSave(" + quote(url) + "," + quote(name) + ");", null);
    }

    private static String quote(String text) {
        return "'" + text.replace("\\", "\\\\").replace("'", "\\'") + "'";
    }

    private final class Downloads {
        /** Clave y tipo de este equipo para que la página vuelva a entrar sola (vacío si no aplica). */
        @JavascriptInterface public String access() {
            Enrollment current = enrollment;
            return current == null ? "" : current.accessJson();
        }
        @JavascriptInterface public void save(String base64, String name, String mime) {
            String clean = name == null ? "" : name.replaceAll("[^A-Za-z0-9._-]", "_");
            if (clean.isEmpty() || clean.startsWith(".")) clean = "descarga" + (mime != null && mime.contains("pdf") ? ".pdf" : ".xlsx");
            final String fileName = clean;
            final String type = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            runOnUiThread(() -> {
                try {
                    write(fileName, type, bytes);
                    lastBytes = bytes; lastName = fileName; lastType = type;
                    offerFile();
                } catch (Exception failure) {
                    Toast.makeText(WebShellActivity.this, "No se pudo guardar el archivo.", Toast.LENGTH_LONG).show();
                }
            });
        }
    }

    /** Aviso tras exportar: ya quedó en Descargas y se puede mandar por WhatsApp/correo o copiar a una USB. */
    private void offerFile() {
        new android.app.AlertDialog.Builder(this)
            .setTitle("Archivo listo")
            .setMessage(lastName + "\n\nYa se guardó en la carpeta Descargas de este equipo.\n\n"
                + "• Compartir: WhatsApp, correo, Drive, etc.\n"
                + "• USB o carpeta: conecta antes la USB (con adaptador OTG si hace falta) y elígela en la lista.")
            .setPositiveButton("Compartir", (dialog, which) -> shareFile())
            .setNeutralButton("USB o carpeta", (dialog, which) -> saveAs())
            .setNegativeButton("Cerrar", null)
            .show();
    }

    private void shareFile() {
        if (lastBytes == null) return;
        try {
            File copy = new File(ExportProvider.folder(this), lastName);
            try (FileOutputStream out = new FileOutputStream(copy)) { out.write(lastBytes); }
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType(lastType)
                .putExtra(Intent.EXTRA_STREAM, ExportProvider.uriFor(this, lastName))
                .putExtra(Intent.EXTRA_SUBJECT, lastName)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(Intent.createChooser(send, "Compartir " + lastName));
        } catch (Exception failure) {
            Toast.makeText(this, "No se pudo compartir el archivo.", Toast.LENGTH_LONG).show();
        }
    }

    private void saveAs() {
        if (lastBytes == null) return;
        try {
            Intent pick = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(lastType).putExtra(Intent.EXTRA_TITLE, lastName);
            startActivityForResult(pick, SAVE_AS);
        } catch (Exception failure) {
            Toast.makeText(this, "Este equipo no tiene un selector de carpetas.", Toast.LENGTH_LONG).show();
        }
    }

    private void write(String fileName, String type, byte[] bytes) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
            values.put(MediaStore.Downloads.MIME_TYPE, type);
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IllegalStateException("sin destino");
            try (OutputStream out = getContentResolver().openOutputStream(uri)) { out.write(bytes); }
        } else {
            File folder = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            try (FileOutputStream out = new FileOutputStream(new File(folder, fileName))) { out.write(bytes); }
        }
    }
}
