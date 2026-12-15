package com.etziel.relo.nomina;

import com.etziel.relo.webshell.WebShellActivity;

/** Nómina RELO: abre el panel de RH del servidor de la empresa. */
public final class MainActivity extends WebShellActivity {
    @Override protected String startPath() { return "/panel"; }
    @Override protected String enrollRole() { return "rh"; }
}
