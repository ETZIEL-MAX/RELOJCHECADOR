package com.etziel.relo.webshell;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.net.InetAddress;
import java.net.ServerSocket;
import org.junit.Test;

public class VpnTest {
    @Test public void reachableWhenSomethingListens() throws Exception {
        try (ServerSocket open = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            assertTrue(Vpn.reachable("127.0.0.1", open.getLocalPort(), 1000));
        }
    }

    @Test public void notReachableWhenNothingListens() throws Exception {
        int free;
        try (ServerSocket probe = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) { free = probe.getLocalPort(); }
        assertFalse(Vpn.reachable("127.0.0.1", free, 500));
    }

    @Test public void notReachableWithoutAddress() {
        assertFalse(Vpn.reachable(null, 443, 500));
    }
}
