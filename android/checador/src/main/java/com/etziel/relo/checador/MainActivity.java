package com.etziel.relo.checador;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Size;
import android.view.Surface;
import android.view.TextureView;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.util.Collections;

/** Vista previa experimental: todavía no genera ni guarda checadas. */
public final class MainActivity extends Activity {
    private static final int CAMERA_PERMISSION = 40;
    private TextureView preview;
    private TextView message;
    private HandlerThread cameraThread;
    private Handler cameraHandler;
    private CameraDevice camera;
    private CameraCaptureSession session;
    private Surface surface;
    private volatile boolean active;
    private boolean opening;
    private long generation;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        preview = new TextureView(this);
        root.addView(preview, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        message = new TextView(this);
        message.setTextColor(0xffffffff); message.setBackgroundColor(0xbb000000); message.setTextSize(16);
        message.setPadding(24, 24, 24, 24);
        message.setText("Vista de cámara en desarrollo. Todavía no registra asistencia.");
        root.addView(message, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        setContentView(root);
        preview.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
            @Override public void onSurfaceTextureAvailable(SurfaceTexture texture, int width, int height) { openCamera(); }
            @Override public void onSurfaceTextureSizeChanged(SurfaceTexture texture, int width, int height) { }
            @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture texture) { closeCamera(); return true; }
            @Override public void onSurfaceTextureUpdated(SurfaceTexture texture) { }
        });
    }
    @Override protected void onResume() {
        super.onResume(); active = true;
        cameraThread = new HandlerThread("camera-preview"); cameraThread.start(); cameraHandler = new Handler(cameraThread.getLooper());
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_PERMISSION);
        } else if (preview.isAvailable()) openCamera();
    }
    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(requestCode, permissions, grants);
        if (requestCode == CAMERA_PERMISSION) {
            if (grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED) openCamera();
            else message.setText("Permite usar la cámara en los ajustes del teléfono para continuar.");
        }
    }
    private synchronized void openCamera() {
        if (!active || opening || camera != null || !preview.isAvailable() || cameraHandler == null
                || checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) return;
        try {
            CameraManager manager = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
            String selected = null;
            for (String id : manager.getCameraIdList()) {
                Integer facing = manager.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING);
                if (facing != null && facing == CameraCharacteristics.LENS_FACING_FRONT) { selected = id; break; }
                if (selected == null) selected = id;
            }
            if (selected == null) { message.setText("No se encontró una cámara en este dispositivo."); return; }
            StreamConfigurationMap config = manager.getCameraCharacteristics(selected).get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Size[] sizes = config == null ? null : config.getOutputSizes(SurfaceTexture.class);
            if (sizes == null || sizes.length == 0) { message.setText("Esta cámara no permite mostrar la vista previa."); return; }
            Size size = sizes[0];
            for (Size candidate : sizes) if (candidate.getWidth() == 640 && candidate.getHeight() == 480) { size = candidate; break; }
            preview.getSurfaceTexture().setDefaultBufferSize(size.getWidth(), size.getHeight());
            opening = true;
            final long requestGeneration = generation;
            manager.openCamera(selected, new CameraDevice.StateCallback() {
                @Override public void onOpened(CameraDevice device) {
                    synchronized (MainActivity.this) {
                        if (generation != requestGeneration) { device.close(); return; }
                        opening = false;
                        if (!active || !preview.isAvailable()) { device.close(); return; }
                        camera = device;
                        startPreview(device);
                    }
                }
                @Override public void onDisconnected(CameraDevice device) { device.close(); synchronized (MainActivity.this) { if (generation == requestGeneration) opening = false; if (camera == device) camera = null; } }
                @Override public void onError(CameraDevice device, int error) {
                    device.close(); synchronized (MainActivity.this) { if (generation == requestGeneration) opening = false; if (camera == device) camera = null; }
                    runOnUiThread(() -> message.setText("No se pudo abrir la cámara. Cierra otras aplicaciones que la utilicen."));
                }
            }, cameraHandler);
        } catch (CameraAccessException | SecurityException error) {
            opening = false; message.setText("No se pudo abrir la cámara. Revisa el permiso e inténtalo de nuevo.");
        }
    }
    private void startPreview(CameraDevice device) {
        try {
            surface = new Surface(preview.getSurfaceTexture());
            CaptureRequest.Builder request = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            request.addTarget(surface);
            device.createCaptureSession(Collections.singletonList(surface), new CameraCaptureSession.StateCallback() {
                @Override public void onConfigured(CameraCaptureSession configured) {
                    synchronized (MainActivity.this) {
                        if (!active || camera != device) { configured.close(); return; }
                        session = configured;
                        try { configured.setRepeatingRequest(request.build(), null, cameraHandler); }
                        catch (CameraAccessException error) { runOnUiThread(() -> message.setText("No se pudo iniciar la vista previa.")); }
                    }
                }
                @Override public void onConfigureFailed(CameraCaptureSession configured) {
                    configured.close(); runOnUiThread(() -> message.setText("No se pudo configurar la cámara."));
                }
            }, cameraHandler);
        } catch (CameraAccessException | IllegalStateException error) {
            runOnUiThread(() -> message.setText("No se pudo iniciar la cámara."));
        }
    }
    private synchronized void closeCamera() {
        generation++; opening = false;
        if (session != null) { session.close(); session = null; }
        if (camera != null) { camera.close(); camera = null; }
        if (surface != null) { surface.release(); surface = null; }
    }
    @Override protected void onPause() {
        active = false; closeCamera();
        if (cameraThread != null) { cameraThread.quitSafely(); cameraThread = null; cameraHandler = null; }
        super.onPause();
    }
}
