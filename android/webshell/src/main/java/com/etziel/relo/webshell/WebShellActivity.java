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
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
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
        box.setPadding(48, 48, 48, 48);
        box.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = new TextView(this);
        title.setText(getApplicationInfo().loadLabel(getPackageManager()));
        title.setTextSize(26);
        box.addView(title);
        TextView help = new TextView(this);
        help.setText("Escribe la empresa y la clave que te dio RH. Solo se pide una vez en este equipo.");
        help.setTextSize(16);
        help.setPadding(0, 16, 0, 24);
        box.addView(help);
        EditText company = new EditText(this);
        company.setHint("Empresa");
        company.setSingleLine(true);
        company.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_NORMAL);
        company.setImeOptions(EditorInfo.IME_ACTION_NEXT);
        box.addView(company);
        EditText key = new EditText(this);
        key.setHint("Clave");
        key.setSingleLine(true);
        key.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        key.setImeOptions(EditorInfo.IME_ACTION_GO);
        box.addView(key);
        TextView error = new TextView(this);
        error.setTextColor(0xffb3261e);
        error.setPadding(0, 12, 0, 12);
        if (problem != null) error.setText(problem);
        box.addView(error);
        Button connect = new Button(this);
        connect.setText("Entrar");
        Runnable submit = () -> {
            String empresa = company.getText().toString().trim();
            String clave = key.getText().toString().trim();
            if (empresa.isEmpty() || clave.isEmpty()) { error.setText("Escribe la empresa y la clave."); return; }
            error.setText("Registrando este equipo…");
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
        box.addView(connect);
        Button manual = new Button(this);
        manual.setText("Usar una dirección");
        manual.setOnClickListener(view -> showAddressSetup(null));
        box.addView(manual);
        root.addView(box, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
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
                    pendingState = state;
                    startActivityForResult(consent, VPN_REQUEST);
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

    /** Pantalla de aviso: mensaje y, si hay forma de reintentar, el botón. */
    private void showNotice(String text, Runnable retry) {
        root.removeAllViews();
        web = null;
        errorView = null;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(48, 48, 48, 48);
        TextView message = new TextView(this);
        message.setText(text);
        message.setTextSize(18);
        message.setGravity(Gravity.CENTER);
        box.addView(message);
        if (retry != null) {
            Button again = new Button(this);
            again.setText("Reintentar");
            again.setOnClickListener(view -> retry.run());
            box.addView(again);
            Button change = new Button(this);
            change.setText("Cambiar empresa");
            change.setOnClickListener(view -> changeServer());
            box.addView(change);
        }
        root.addView(box, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    /** Para un servidor con dirección pública y certificado normal (por ejemplo, una instalación en internet). */
    private void showAddressSetup(String problem) {
        root.removeAllViews();
        web = null;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(48, 48, 48, 48);
        box.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = new TextView(this);
        title.setText("Dirección del servidor");
        title.setTextSize(26);
        box.addView(title);
        TextView help = new TextView(this);
        help.setText("Escribe la dirección que te dio RH, por ejemplo checador.miempresa.mx");
        help.setTextSize(16);
        help.setPadding(0, 16, 0, 24);
        box.addView(help);
        EditText address = new EditText(this);
        address.setHint("checador.miempresa.mx");
        address.setSingleLine(true);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        box.addView(address);
        TextView error = new TextView(this);
        error.setTextColor(0xffb3261e);
        error.setPadding(0, 12, 0, 12);
        if (problem != null) error.setText(problem);
        box.addView(error);
        Button connect = new Button(this);
        connect.setText("Conectar");
        Runnable submit = () -> {
            String value = ServerAddress.normalize(address.getText().toString());
            if (value == null) {
                error.setText("Esa dirección no es válida. Debe ser una dirección segura (https).");
                return;
            }
            prefs.edit().putString(SERVER_KEY, value).remove(FINGERPRINT_KEY).apply();
            server = value;
            fingerprint = null;
            showWeb(null);
        };
        connect.setOnClickListener(view -> submit.run());
        address.setOnEditorActionListener((view, action, event) -> { submit.run(); return true; });
        box.addView(connect);
        Button back = new Button(this);
        back.setText("Usar empresa y clave");
        back.setOnClickListener(view -> showSetup(null));
        box.addView(back);
        root.addView(box, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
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
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (web != null) web.saveState(state);
    }

    @Override protected void onDestroy() {
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override public boolean onCreateOptionsMenu(Menu menu) {
        menu.add(0, 1, 0, "Recargar");
        if (!preset) menu.add(0, 2, 1, "Cambiar empresa");
        return true;
    }

    @Override public boolean onOptionsItemSelected(MenuItem item) {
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
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(0xfff3f4ec);
        box.setPadding(48, 48, 48, 48);
        TextView message = new TextView(this);
        message.setText("No se pudo conectar con el servidor.\n\nRevisa tu internet. Si el problema sigue, avisa a RH.");
        message.setTextSize(18);
        message.setGravity(Gravity.CENTER);
        box.addView(message);
        Button retry = new Button(this);
        retry.setText("Reintentar");
        retry.setOnClickListener(view -> reload());
        box.addView(retry);
        Button change = new Button(this);
        change.setText("Cambiar empresa");
        change.setVisibility(preset ? View.GONE : View.VISIBLE);
        change.setOnClickListener(view -> changeServer());
        box.addView(change);
        errorView = box;
        root.addView(box, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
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
            else showNotice("Para conectarse a la empresa hace falta permitir la conexión VPN.", () -> connect(state));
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
                    Toast.makeText(WebShellActivity.this, "Guardado en Descargas: " + fileName, Toast.LENGTH_LONG).show();
                } catch (Exception failure) {
                    Toast.makeText(WebShellActivity.this, "No se pudo guardar el archivo.", Toast.LENGTH_LONG).show();
                }
            });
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
