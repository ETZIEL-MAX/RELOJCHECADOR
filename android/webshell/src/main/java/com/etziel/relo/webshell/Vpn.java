package com.etziel.relo.webshell;

import android.content.Context;
import android.content.Intent;
import android.net.VpnService;
import com.wireguard.android.backend.GoBackend;
import com.wireguard.android.backend.Tunnel;
import com.wireguard.config.Config;
import com.wireguard.config.Interface;
import com.wireguard.config.Peer;
import com.wireguard.crypto.KeyPair;

/** Túnel WireGuard de este equipo hacia la VPN de su empresa. Solo viaja por él el tráfico de la red de la empresa. */
public final class Vpn {
    private Vpn() { }

    private static GoBackend backend;
    private static final Tunnel TUNNEL = new Tunnel() {
        @Override public String getName() { return "relo"; }
        @Override public void onStateChange(State state) { }
    };

    private static synchronized GoBackend backend(Context context) {
        if (backend == null) backend = new GoBackend(context.getApplicationContext());
        return backend;
    }

    /** Llaves nuevas del equipo: la privada nunca sale de aquí. */
    public static String[] newKeys() {
        KeyPair pair = new KeyPair();
        return new String[] {pair.getPrivateKey().toBase64(), pair.getPublicKey().toBase64()};
    }

    /** Si devuelve algo, hay que abrirlo con startActivityForResult para que la persona autorice la VPN. */
    public static Intent permissionIntent(Context context) { return VpnService.prepare(context); }

    /** Enciende el túnel. Bloquea unos segundos: no llamar desde el hilo de la pantalla. */
    public static void up(Context context, Enrollment e) throws Exception {
        Interface local = new Interface.Builder().parseAddresses(e.address + "/32").parsePrivateKey(e.privateKey).build();
        Peer hub = new Peer.Builder().parsePublicKey(e.hubPublicKey).parseEndpoint(e.endpoint).parseAllowedIPs(e.allowedIps)
            .setPersistentKeepalive(e.keepalive).build();
        backend(context).setState(TUNNEL, Tunnel.State.UP, new Config.Builder().setInterface(local).addPeer(hub).build());
    }

    /**
     * Android solo deja una VPN activa por equipo. Si otra app de RELO (Checador o Nómina) ya tiene encendido el
     * túnel de la empresa, la red de la empresa ya se alcanza: basta con usarla y no tumbar la otra.
     */
    public static boolean reachable(String host, int port, int timeoutMillis) {
        if (host == null) return false;
        try (java.net.Socket socket = new java.net.Socket()) {
            socket.connect(new java.net.InetSocketAddress(host, port), timeoutMillis);
            return true;
        } catch (java.io.IOException unreachable) {
            return false;
        }
    }

    public static void down(Context context) {
        try { backend(context).setState(TUNNEL, Tunnel.State.DOWN, null); } catch (Exception ignored) { /* ya estaba apagado */ }
    }
}
