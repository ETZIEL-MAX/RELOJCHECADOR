package com.etziel.relo.checador;

import android.app.Activity;
import android.os.Bundle;
import android.widget.TextView;

/** Pantalla temporal: la cámara y el reconocimiento local aún no están integrados. */
public final class MainActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        TextView text = new TextView(this);
        text.setPadding(32, 48, 32, 32);
        text.setTextSize(20);
        text.setText("Checador RELO\n\nAplicación en desarrollo. El reconocimiento facial todavía no está disponible.");
        setContentView(text);
    }
}
