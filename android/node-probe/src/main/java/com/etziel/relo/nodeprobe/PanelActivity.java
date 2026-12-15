package com.etziel.relo.nodeprobe;

import com.etziel.relo.webshell.WebShellActivity;
import java.io.File;
import java.nio.file.Files;

/** Abre el panel del propio servidor de la tablet (sin pedir empresa ni dirección). */
public final class PanelActivity extends WebShellActivity {
    @Override protected String startPath() { return "/panel"; }

    @Override protected Connection presetConnection() {
        String fingerprint = null;
        try {
            fingerprint = new String(Files.readAllBytes(new File(getFilesDir(), ServerService.FINGERPRINT_PATH).toPath())).trim();
        } catch (Exception ignored) {
            // El servidor aún no genera su certificado: la conexión falla y se puede reintentar.
        }
        return new Connection("https://127.0.0.1:" + ServerService.PORT, fingerprint);
    }
}
