/* Personalizza il progetto Android generato da "npx cap add android".
   Ogni passo controlla che il testo da modificare esista: se Capacitor cambia
   qualcosa, la build si ferma con un messaggio chiaro invece di produrre un APK sbagliato. */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const A = path.join(ROOT, 'android');
const RES = path.join(A, 'app', 'src', 'main', 'res');
const KS_PASSWORD = process.env.OUTFIT_KEYSTORE_PASSWORD;
if (!KS_PASSWORD) { console.error('ERRORE patch-android: secret OUTFIT_KEYSTORE_PASSWORD mancante (Settings > Secrets and variables > Actions). Build fermata: la password non sta piu nel repository.'); process.exit(1); }

function fail(msg) { console.error('ERRORE patch-android: ' + msg); process.exit(1); }
function must(cond, msg) { if (!cond) fail(msg); }
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

must(fs.existsSync(A), 'la cartella android non esiste (manca "npx cap add android")');

/* 1. Icone, colori, tema */
copyDir(path.join(ROOT, 'android-overlay', 'res'), RES);

/* 2. Schermata di avvio scura al posto del logo Capacitor */
const splash = path.join(ROOT, 'android-overlay', 'splash.png');
const splashes = walk(RES, []).filter(function (p) { return path.basename(p) === 'splash.png'; });
must(splashes.length > 0, 'splash.png non trovato');
splashes.forEach(function (p) { fs.copyFileSync(splash, p); });

/* 3. Manifest: permessi per notifiche e foto */
const mpath = path.join(A, 'app', 'src', 'main', 'AndroidManifest.xml');
let m = fs.readFileSync(mpath, 'utf8');
const INTERNET = '<uses-permission android:name="android.permission.INTERNET" />';
must(m.includes(INTERNET), 'permesso INTERNET non trovato nel manifest');
if (!m.includes('POST_NOTIFICATIONS')) {
  m = m.replace(INTERNET, INTERNET +
    '\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />' +
    '\n    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />');
}
fs.writeFileSync(mpath, m);

/* 4. build.gradle: firma fissa, numero di versione crescente, niente lint bloccante */
const gpath = path.join(A, 'app', 'build.gradle');
let g = fs.readFileSync(gpath, 'utf8');
if (!g.includes('signingConfigs')) {
  must(g.includes('versionCode 1'), 'versionCode non trovato');
  must(g.includes('versionName "1.0"'), 'versionName non trovato');
  must(g.includes('buildTypes {'), 'buildTypes non trovato');
  must(g.includes('minifyEnabled false'), 'minifyEnabled non trovato');
  g = g.replace('versionCode 1', 'versionCode Integer.parseInt(System.getenv("OUTFIT_VERSION_CODE") ?: "1")');
  g = g.replace('versionName "1.0"', 'versionName System.getenv("OUTFIT_VERSION_NAME") ?: "1.0"');
  g = g.replace('    buildTypes {',
'    signingConfigs {\n' +
'        release {\n' +
'            storeFile file("${rootDir}/../keystore/outfit.p12")\n' +
'            storeType "pkcs12"\n' +
'            storePassword "' + KS_PASSWORD + '"\n' +
'            keyAlias "outfit"\n' +
'            keyPassword "' + KS_PASSWORD + '"\n' +
'        }\n' +
'    }\n' +
'    lint {\n' +
'        checkReleaseBuilds false\n' +
'        abortOnError false\n' +
'    }\n' +
'    buildTypes {');
  g = g.replace('minifyEnabled false', 'signingConfig signingConfigs.release\n            minifyEnabled false');
}
fs.writeFileSync(gpath, g);

/* 5. Widget: classi Java, registrazione del plugin, receiver nel manifest */
const JAVA_DIR = path.join(A, 'app', 'src', 'main', 'java', 'it', 'saverio', 'outfit');
const mainAct = path.join(JAVA_DIR, 'MainActivity.java');
must(fs.existsSync(mainAct), 'MainActivity.java non trovato');
['WidgetBridgePlugin.java', 'OutfitWidgetProvider.java'].forEach(function (f) {
  fs.copyFileSync(path.join(ROOT, 'android-overlay', 'java', f), path.join(JAVA_DIR, f));
});
let ma = fs.readFileSync(mainAct, 'utf8');
if (!ma.includes('WidgetBridgePlugin')) {
  must(ma.includes('public class MainActivity extends BridgeActivity {}'), 'MainActivity.java diversa dal previsto');
  ma = 'package it.saverio.outfit;\n\n' +
    'import android.os.Bundle;\n' +
    'import com.getcapacitor.BridgeActivity;\n\n' +
    'public class MainActivity extends BridgeActivity {\n' +
    '    @Override\n' +
    '    public void onCreate(Bundle savedInstanceState) {\n' +
    '        registerPlugin(WidgetBridgePlugin.class);\n' +
    '        super.onCreate(savedInstanceState);\n' +
    '    }\n' +
    '}\n';
  fs.writeFileSync(mainAct, ma);
}
m = fs.readFileSync(mpath, 'utf8');
if (!m.includes('OutfitWidgetProvider')) {
  must(m.includes('</application>'), 'chiusura application non trovata nel manifest');
  m = m.replace('</application>',
    '    <receiver android:name=".OutfitWidgetProvider" android:exported="true" android:label="Outfit del giorno">\n' +
    '            <intent-filter>\n' +
    '                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />\n' +
    '            </intent-filter>\n' +
    '            <meta-data android:name="android.appwidget.provider" android:resource="@xml/outfit_widget_info" />\n' +
    '        </receiver>\n' +
    '    </application>');
  fs.writeFileSync(mpath, m);
}

/* 6. Aggiornamenti in-app: plugin nativo "Update" + permesso installazione.
   Scarica OutfitApp.apk con DownloadManager nella cartella esterna dell'app
   e apre l'installer Android via FileProvider (gia' nel template Capacitor,
   authority <package>.fileprovider). La parte web (banner, confronto build)
   sta in www/index.html. MainActivity registra gia' WidgetBridgePlugin
   (passo 5): qui si aggiunge Update senza toccare il widget. */
let ma2 = fs.readFileSync(mainAct, 'utf8');
if (!ma2.includes('UpdatePlugin')) {
  if (ma2.includes('registerPlugin(WidgetBridgePlugin.class);')) {
    ma2 = ma2.replace('registerPlugin(WidgetBridgePlugin.class);',
      'registerPlugin(WidgetBridgePlugin.class);\n        registerPlugin(UpdatePlugin.class);');
  } else if (/public class MainActivity extends BridgeActivity\s*\{\s*\}/.test(ma2)) {
    ma2 = ma2.replace(/public class MainActivity extends BridgeActivity\s*\{\s*\}/,
      'public class MainActivity extends BridgeActivity {\n' +
      '    @Override\n' +
      '    public void onCreate(android.os.Bundle savedInstanceState) {\n' +
      '        registerPlugin(UpdatePlugin.class);\n' +
      '        super.onCreate(savedInstanceState);\n' +
      '    }\n' +
      '}');
  } else {
    fail('MainActivity.java: forma inattesa, plugin Update non registrato');
  }
  must(ma2.includes('registerPlugin(UpdatePlugin.class);'), 'plugin Update non registrato in MainActivity');
  fs.writeFileSync(mainAct, ma2);
}

const UPDATE_PLUGIN_JAVA = `package it.saverio.outfit;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;

/* Aggiornamenti in-app: permesso installazione, download APK, installer. */
@CapacitorPlugin(name = "Update")
public class UpdatePlugin extends Plugin {

    private long downloadId = -1;
    private BroadcastReceiver receiver;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable progressTask;

    @PluginMethod
    public void canInstall(PluginCall call) {
        boolean allowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            allowed = getContext().getPackageManager().canRequestPackageInstalls();
        }
        JSObject ret = new JSObject();
        ret.put("allowed", allowed);
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        Context ctx = getContext();
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + ctx.getPackageName()));
            } else {
                intent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Impostazioni non apribili");
        }
    }

    private File apkFile() {
        File dir = getContext().getExternalFilesDir(null);
        if (dir == null) dir = getContext().getFilesDir();
        return new File(dir, "OutfitApp.apk");
    }

    private void emitState(String state, String message) {
        JSObject data = new JSObject();
        data.put("state", state);
        if (message != null) data.put("message", message);
        notifyListeners("downloadState", data);
    }

    private void launchInstaller() {
        Context ctx = getContext();
        File apk = apkFile();
        if (!apk.exists() || apk.length() == 0) {
            emitState("error", "File scaricato non trovato. Riprova.");
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            ctx.startActivity(intent);
            emitState("installing", null);
        } catch (Exception e) {
            emitState("error", "Installer non apribile. Riprova.");
        }
    }

    private void stopWatching() {
        if (progressTask != null) {
            handler.removeCallbacks(progressTask);
            progressTask = null;
        }
        if (receiver != null) {
            try { getContext().unregisterReceiver(receiver); } catch (Exception ignored) {}
            receiver = null;
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        final Context ctx = getContext();
        String url = call.getString("url");
        long expectedSize = call.getData().optLong("size", 0L);
        if (url == null || !url.startsWith("https://")) {
            call.reject("URL di download non valido");
            return;
        }
        File apk = apkFile();
        /* Gia' scaricato per intero (es. installer chiuso per sbaglio): riusa. */
        if (expectedSize > 0 && apk.exists() && apk.length() == expectedSize) {
            launchInstaller();
            call.resolve();
            return;
        }
        if (apk.exists() && !apk.delete()) {
            call.reject("Impossibile preparare il download");
            return;
        }
        stopWatching();
        final DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
        if (dm == null) {
            call.reject("Servizio di download non disponibile");
            return;
        }
        DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
        request.setTitle("I miei outfit - aggiornamento");
        request.setDescription("Download della nuova versione");
        request.setMimeType("application/vnd.android.package-archive");
        request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE);
        request.setDestinationInExternalFilesDir(ctx, null, "OutfitApp.apk");
        try {
            downloadId = dm.enqueue(request);
        } catch (Exception e) {
            call.reject("Download non avviabile");
            return;
        }

        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                if (id != downloadId) return;
                stopWatching();
                int status = -1;
                Cursor c = dm.query(new DownloadManager.Query().setFilterById(downloadId));
                if (c != null) {
                    if (c.moveToFirst()) {
                        status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    }
                    c.close();
                }
                if (status == DownloadManager.STATUS_SUCCESSFUL) {
                    launchInstaller();
                } else {
                    emitState("error", "Download non riuscito. Controlla la connessione e riprova.");
                }
            }
        };
        ContextCompat.registerReceiver(ctx, receiver,
                new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
                ContextCompat.RECEIVER_EXPORTED);

        progressTask = new Runnable() {
            @Override
            public void run() {
                Cursor c = dm.query(new DownloadManager.Query().setFilterById(downloadId));
                if (c != null) {
                    if (c.moveToFirst()) {
                        long done = c.getLong(c.getColumnIndexOrThrow(
                                DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                        long total = c.getLong(c.getColumnIndexOrThrow(
                                DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                        if (total > 0) {
                            JSObject data = new JSObject();
                            data.put("percent", (done * 100.0) / total);
                            notifyListeners("downloadProgress", data);
                        }
                    }
                    c.close();
                }
                handler.postDelayed(this, 500);
            }
        };
        handler.post(progressTask);
        call.resolve();
    }
}
`;
fs.writeFileSync(path.join(JAVA_DIR, 'UpdatePlugin.java'), UPDATE_PLUGIN_JAVA);

/* Permesso per installare l'APK scaricato (Android chiede conferma all'utente) */
m = fs.readFileSync(mpath, 'utf8');
if (!m.includes('REQUEST_INSTALL_PACKAGES')) {
  must(m.includes(INTERNET), 'permesso INTERNET non trovato nel manifest (passo 6)');
  m = m.replace(INTERNET, INTERNET +
    '\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />');
  fs.writeFileSync(mpath, m);
}

/* FileProvider: l'APK scaricato sta nella cartella esterna dell'app */
const filePathsPath = path.join(RES, 'xml', 'file_paths.xml');
must(fs.existsSync(filePathsPath), 'res/xml/file_paths.xml non trovato');
let filePaths = fs.readFileSync(filePathsPath, 'utf8');
if (!filePaths.includes('external-files-path')) {
  must(filePaths.includes('</paths>'), 'file_paths.xml: chiusura non trovata');
  filePaths = filePaths.replace('</paths>',
    '    <external-files-path name="updates" path="." />\n</paths>');
  fs.writeFileSync(filePathsPath, filePaths);
}
console.log('patch-android: plugin aggiornamenti registrato');

console.log('patch-android: OK');
