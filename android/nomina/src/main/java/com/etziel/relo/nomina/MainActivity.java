package com.etziel.relo.nomina;

import android.app.Activity;
import android.os.Bundle;
import android.widget.TextView;

/** Pantalla temporal: no inicia ningún servidor y no debe usarse en producción. */
public final class MainActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        TextView text = new TextView(this);
        text.setPadding(32, 48, 32, 32);
        text.setTextSize(20);
        text.setText("Nómina RELO\n\nAplicación en desarrollo. El servidor todavía no está disponible en Android.");
        setContentView(text);
    }
}
