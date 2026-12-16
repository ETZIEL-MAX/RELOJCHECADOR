package com.etziel.relo.webshell;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.graphics.drawable.BitmapDrawable;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.text.InputType;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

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

    public static int dp(Context context, int value) {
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

    /** La tarjeta dentro de un contenedor que se desplaza: con teclado o pantalla chica nada queda tapado. */
    public static ScrollView scroll(Context context, LinearLayout box) {
        ScrollView scroll = new ScrollView(context);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        scroll.setPadding(0, 0, 0, dp(context, 48)); // el último botón no queda pegado al borde
        FrameLayout.LayoutParams params = cardParams(context);
        params.gravity = Gravity.TOP; // arriba: si no cabe, se desplaza desde el principio y nada queda cortado
        scroll.addView(box, params);
        return scroll;
    }

    // ---- Piezas de pantalla comunes (mismo estilo en las dos apps) ----

    public static final int GREEN = 0xFF0F5B46, GREEN_DARK = 0xFF0A3D2F, ORANGE = 0xFFFF5A1F, INK = 0xFF15130F, TEXT = 0xFF2B3A33, RED = 0xFFB3261E;

    private static GradientDrawable shape(Context context, int color, int radiusDp, int strokeColor) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(dp(context, radiusDp));
        if (strokeColor != 0) drawable.setStroke(dp(context, 2), strokeColor);
        return drawable;
    }

    /** Separación estándar entre elementos de una tarjeta. */
    public static LinearLayout.LayoutParams gap(Context context, int topDp) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        params.topMargin = dp(context, topDp);
        return params;
    }

    /** Encabezado: el icono de la app, su nombre y una frase que dice para qué sirve. */
    public static View header(Context context, String title, String subtitle) {
        LinearLayout row = new LinearLayout(context);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        ImageView icon = new ImageView(context);
        icon.setImageDrawable(context.getApplicationInfo().loadIcon(context.getPackageManager()));
        row.addView(icon, new LinearLayout.LayoutParams(dp(context, 56), dp(context, 56)));
        LinearLayout texts = new LinearLayout(context);
        texts.setOrientation(LinearLayout.VERTICAL);
        TextView name = new TextView(context);
        name.setText(title);
        name.setTextSize(24);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        name.setTextColor(GREEN_DARK);
        texts.addView(name);
        if (subtitle != null) {
            TextView sub = new TextView(context);
            sub.setText(subtitle);
            sub.setTextSize(15);
            sub.setTextColor(TEXT);
            texts.addView(sub);
        }
        LinearLayout.LayoutParams textParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        textParams.leftMargin = dp(context, 14);
        row.addView(texts, textParams);
        return row;
    }

    /** Título de una pantalla secundaria. */
    public static TextView title(Context context, String text) {
        TextView title = new TextView(context);
        title.setText(text);
        title.setTextSize(24);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(GREEN_DARK);
        return title;
    }

    /** Párrafo de explicación, grande y con aire para leerse sin esfuerzo. */
    public static TextView paragraph(Context context, String text) {
        TextView paragraph = new TextView(context);
        paragraph.setText(text);
        paragraph.setTextSize(17);
        paragraph.setTextColor(TEXT);
        paragraph.setLineSpacing(dp(context, 3), 1f);
        return paragraph;
    }

    /** Lista numerada: cada paso con su círculo, para que se vea en qué orden se hace. */
    public static View steps(Context context, String... lines) {
        LinearLayout list = new LinearLayout(context);
        list.setOrientation(LinearLayout.VERTICAL);
        for (int i = 0; i < lines.length; i++) {
            LinearLayout row = new LinearLayout(context);
            row.setOrientation(LinearLayout.HORIZONTAL);
            TextView number = new TextView(context);
            number.setText(String.valueOf(i + 1));
            number.setTextSize(15);
            number.setTypeface(Typeface.DEFAULT_BOLD);
            number.setTextColor(0xFFFFFFFF);
            number.setGravity(Gravity.CENTER);
            number.setBackground(shape(context, ORANGE, 14, 0));
            row.addView(number, new LinearLayout.LayoutParams(dp(context, 28), dp(context, 28)));
            TextView text = paragraph(context, lines[i]);
            LinearLayout.LayoutParams textParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            textParams.leftMargin = dp(context, 12);
            row.addView(text, textParams);
            list.addView(row, gap(context, i == 0 ? 0 : 10));
        }
        return list;
    }

    /** Cuadro de color para avisos: informativo (verde claro), de cuidado (amarillo) o de error (rojo claro). */
    public static TextView note(Context context, String text, int kind) {
        TextView note = new TextView(context);
        note.setText(text);
        note.setTextSize(16);
        note.setLineSpacing(dp(context, 2), 1f);
        int background = kind == 2 ? 0xFFFDE3DC : kind == 1 ? 0xFFFFF3CF : 0xFFE3F2EA;
        note.setTextColor(kind == 2 ? 0xFF8A1D0A : kind == 1 ? 0xFF5B4300 : GREEN_DARK);
        note.setBackground(shape(context, background, 12, 0));
        int pad = dp(context, 12);
        note.setPadding(pad, pad, pad, pad);
        return note;
    }

    /** Botón principal: grande, de color y con el texto sin mayúsculas forzadas. */
    public static Button primary(Context context, String text) {
        Button button = new Button(context);
        button.setText(text);
        button.setAllCaps(false);
        button.setTextSize(18);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setTextColor(0xFFFFFFFF);
        StateListDrawable states = new StateListDrawable();
        states.addState(new int[] {-android.R.attr.state_enabled}, shape(context, 0xFFB8C2BC, 14, 0));
        states.addState(new int[] {android.R.attr.state_pressed}, shape(context, GREEN_DARK, 14, 0));
        states.addState(new int[] {}, shape(context, GREEN, 14, 0));
        button.setBackground(states);
        button.setMinHeight(dp(context, 56));
        return button;
    }

    /** Botón secundario: con borde, para acciones que no son la principal. */
    public static Button secondary(Context context, String text) {
        Button button = new Button(context);
        button.setText(text);
        button.setAllCaps(false);
        button.setTextSize(16);
        button.setTextColor(GREEN_DARK);
        button.setBackground(shape(context, 0xFFFFFFFF, 14, GREEN));
        button.setMinHeight(dp(context, 52));
        return button;
    }

    /** Enlace de texto sin caja, para opciones poco frecuentes. */
    public static Button linkButton(Context context, String text) {
        Button button = new Button(context);
        button.setText(text);
        button.setAllCaps(false);
        button.setTextSize(15);
        button.setTextColor(GREEN);
        button.setBackground(null);
        button.setMinHeight(dp(context, 48));
        return button;
    }

    /** Campo con su título arriba (lo que hay que escribir) y un ejemplo dentro. Se agrega a la tarjeta y se devuelve. */
    public static EditText field(Context context, LinearLayout box, String label, String hint, int inputType) {
        TextView name = new TextView(context);
        name.setText(label);
        name.setTextSize(15);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        name.setTextColor(INK);
        box.addView(name, gap(context, 14));
        EditText input = new EditText(context);
        input.setHint(hint);
        input.setSingleLine(true);
        input.setTextSize(18);
        input.setInputType(inputType);
        input.setBackground(shape(context, 0xFFFFFFFF, 12, 0xFF829489));
        int pad = dp(context, 12);
        input.setPadding(pad, pad, pad, pad);
        box.addView(input, gap(context, 4));
        return input;
    }

    public static EditText field(Context context, LinearLayout box, String label, String hint) {
        return field(context, box, label, hint, InputType.TYPE_CLASS_TEXT);
    }

    /** Rueda de espera con su mensaje, para cuando la app trabaja y no hay nada que tocar. */
    public static View waiting(Context context, String text) {
        LinearLayout column = new LinearLayout(context);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        column.addView(new ProgressBar(context), new LinearLayout.LayoutParams(dp(context, 56), dp(context, 56)));
        TextView message = paragraph(context, text);
        message.setGravity(Gravity.CENTER);
        column.addView(message, gap(context, 14));
        return column;
    }

    /** Flecha de volver en la barra de arriba: aparece cuando hay una pantalla anterior a la que regresar. */
    public static void showBackArrow(Activity activity, boolean visible) {
        if (activity.getActionBar() == null) return;
        activity.getActionBar().setDisplayHomeAsUpEnabled(visible);
        activity.getActionBar().setHomeButtonEnabled(visible);
    }

    /** Dirección web de una empresa (https://empresa.reloj.bitcomes.com), a partir de la web de RELO. */
    public static String companyLink(Context context, String slug) {
        String host = Uri.parse(context.getString(R.string.relo_portal_url)).getHost();
        return host == null || slug == null || slug.isEmpty() ? null : "https://" + slug + "." + host;
    }

    /** Botón que abre la web de RELO en el navegador (cuenta, aviso de privacidad y baja de la empresa). */
    public static Button webLink(Context context) {
        Button link = linkButton(context, "Abrir la web de RELO");
        link.setOnClickListener(view -> {
            try {
                context.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(context.getString(R.string.relo_portal_url))));
            } catch (RuntimeException noBrowser) { /* sin navegador instalado */ }
        });
        return link;
    }
}
