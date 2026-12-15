package com.etziel.relo.checador;

import com.etziel.relo.webshell.WebShellActivity;

/** Checador RELO: abre la pantalla de checar del servidor de la empresa. */
public final class MainActivity extends WebShellActivity {
    @Override protected String startPath() { return "/checar"; }
}
