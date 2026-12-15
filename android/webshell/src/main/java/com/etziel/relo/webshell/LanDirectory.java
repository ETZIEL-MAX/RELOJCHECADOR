package com.etziel.relo.webshell;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * Busca en la red local el servidor de la empresa (la tablet lo anuncia como «RELO-empresa» con la huella de su
 * certificado). Es la versión de pruebas del directorio: el de la nube responderá lo mismo (dirección + huella).
 */
final class LanDirectory {
    interface Callback {
        void found(String server, String fingerprint);
        void failed(String reason);
    }

    static final String SERVICE_TYPE = "_relochecador._tcp.";
    private static final long TIMEOUT_MS = 12_000;

    private final NsdManager nsd;
    private final WifiManager.MulticastLock lock;
    private final Handler main = new Handler(Looper.getMainLooper());
    private NsdManager.DiscoveryListener discovery;
    private boolean finished;

    LanDirectory(Context context) {
        nsd = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
        WifiManager wifi = (WifiManager) context.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        lock = wifi.createMulticastLock("relo:directory");
        lock.setReferenceCounted(false);
    }

    @SuppressWarnings("deprecation")
    void find(String company, Callback callback) {
        lock.acquire();
        discovery = new NsdManager.DiscoveryListener() {
            @Override public void onDiscoveryStarted(String type) { }
            @Override public void onServiceLost(NsdServiceInfo info) { }
            @Override public void onDiscoveryStopped(String type) { }
            @Override public void onStartDiscoveryFailed(String type, int code) { main.post(() -> finish(callback, null, null, "No se pudo buscar en la red.")); }
            @Override public void onStopDiscoveryFailed(String type, int code) { }
            @Override public void onServiceFound(NsdServiceInfo info) {
                if (!CompanyAccess.isService(info.getServiceName(), company)) return;
                nsd.resolveService(info, new NsdManager.ResolveListener() {
                    @Override public void onResolveFailed(NsdServiceInfo failed, int code) { }
                    @Override public void onServiceResolved(NsdServiceInfo resolved) {
                        Map<String, byte[]> attributes = resolved.getAttributes();
                        byte[] fp = attributes.get("fp");
                        if (resolved.getHost() == null || fp == null) return;
                        String server = "https://" + resolved.getHost().getHostAddress() + ":" + resolved.getPort();
                        main.post(() -> finish(callback, server, new String(fp, StandardCharsets.UTF_8), null));
                    }
                });
            }
        };
        nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discovery);
        main.postDelayed(() -> finish(callback, null, null,
            "No se encontró el servidor de la empresa. Conecta el teléfono al mismo Wi-Fi que la tablet."), TIMEOUT_MS);
    }

    private void finish(Callback callback, String server, String fingerprint, String problem) {
        if (finished) return;
        finished = true;
        main.removeCallbacksAndMessages(null);
        try { nsd.stopServiceDiscovery(discovery); } catch (RuntimeException ignored) { }
        if (lock.isHeld()) lock.release();
        if (server != null) callback.found(server, fingerprint); else callback.failed(problem);
    }

    void cancel() {
        finished = true;
        main.removeCallbacksAndMessages(null);
        try { if (discovery != null) nsd.stopServiceDiscovery(discovery); } catch (RuntimeException ignored) { }
        if (lock.isHeld()) lock.release();
    }
}
