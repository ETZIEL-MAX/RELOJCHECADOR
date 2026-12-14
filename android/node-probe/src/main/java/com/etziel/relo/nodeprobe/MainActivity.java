package com.etziel.relo.nodeprobe;

import android.app.Activity;
import android.os.Bundle;
import android.widget.TextView;

/** Prueba aislada, sin datos de producción y solo accesible desde loopback. */
public final class MainActivity extends Activity {
    static { System.loadLibrary("node"); System.loadLibrary("relo_probe"); }
    private static boolean started;
    private native int startNode(String[] args);
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        TextView text = new TextView(this); text.setText("Prueba interna de Node y SQLite; no usar para nómina."); setContentView(text);
        if (!started) {
            started = true;
            String database = getFilesDir().getAbsolutePath() + "/probe.sqlite";
            String script = "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.argv[1]);"
                + "db.exec('CREATE TABLE IF NOT EXISTS probe(value INTEGER NOT NULL)');"
                + "db.prepare('INSERT INTO probe(value) VALUES (?)').run(1);"
                + "require('node:http').createServer((req,res)=>{res.setHeader('content-type','application/json');"
                + "res.end(JSON.stringify({node:process.version,count:db.prepare('SELECT COUNT(*) AS n FROM probe').get().n}));})"
                + ".listen(39183,'127.0.0.1');";
            new Thread(() -> startNode(new String[]{"node", "-e", script, database}), "node-probe").start();
        }
    }
}
