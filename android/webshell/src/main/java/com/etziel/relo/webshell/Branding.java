package com.etziel.relo.webshell;

import android.content.Context;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.BitmapDrawable;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;

/** Imagen de fondo, tarjeta de las pantallas de registro y enlace a la web de RELO: igual en las dos apps. */
public final class Branding {
    private Branding() {}

    /** Dibuja la imagen llenando la pantalla sin deformarla (recorta lo que sobre). */
    private static final class CoverDrawable extends Drawable {
        private final BitmapDrawable image;
        CoverDrawable(BitmapDrawable image) { this.image = image; }
        @Override public void draw(Canvas canvas) {
            Rect bounds = getBounds();
            int w = image.getIntrinsicWidth(), h = image.getIntrinsicHeight();
            if (w <= 0 || h <= 0 || bounds.isEmpty()) return;
            float scale = Math.max(bounds.width() / (float) w, bounds.height() / (float) h);
            int dw = Math.round(w * scale), dh = Math.round(h * scale);
            int left = bounds.left + (bounds.width() - dw) / 2, top = bounds.top + (bounds.height() - dh) / 2;
            image.setBounds(left, top, left + dw, top + dh);
            canvas.save();
            canvas.clipRect(bounds);
            image.draw(canvas);
            canvas.restore();
        }
        @Override public void setAlpha(int alpha) { image.setAlpha(alpha); }
        @Override public void setColorFilter(ColorFilter filter) { image.setColorFilter(filter); }
        @Override public int getOpacity() { return PixelFormat.OPAQUE; }
    }

    /** Pone la imagen de fondo en la pantalla. */
    public static void background(Context context, View screen) {
        Drawable image = context.getResources().getDrawable(R.drawable.fondo_relo, context.getTheme());
        if (image instanceof BitmapDrawable) screen.setBackground(new CoverDrawable((BitmapDrawable) image));
    }

    private static int dp(Context context, int value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }

    /** Deja el formulario en una tarjeta clara y redondeada para que se lea sobre la imagen. */
    public static void card(Context context, LinearLayout box) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(0xF2FFFFFF);
        shape.setCornerRadius(dp(context, 22));
        box.setBackground(shape);
        int pad = dp(context, 22);
        box.setPadding(pad, pad, pad, pad);
    }

    /** Márgenes de la tarjeta, centrada en la pantalla. */
    public static FrameLayout.LayoutParams cardParams(Context context) {
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        int margin = dp(context, 18);
        params.setMargins(margin, margin, margin, margin);
        params.gravity = Gravity.CENTER_VERTICAL;
        return params;
    }

    /** Botón que abre la web de RELO en el navegador (cuenta, aviso de privacidad y baja de la empresa). */
    public static Button webLink(Context context) {
        Button link = new Button(context);
        link.setText("Abrir la web de RELO");
        link.setAllCaps(false);
        link.setOnClickListener(view -> {
            try {
                context.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(context.getString(R.string.relo_portal_url))));
            } catch (RuntimeException noBrowser) { /* sin navegador instalado */ }
        });
        return link;
    }
}
