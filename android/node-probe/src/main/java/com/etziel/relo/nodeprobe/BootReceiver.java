package com.etziel.relo.nodeprobe;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Enciende el servidor al arrancar el equipo y después de actualizar la app. */
public final class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            context.startForegroundService(new Intent(context, ServerService.class));
        }
    }
}
