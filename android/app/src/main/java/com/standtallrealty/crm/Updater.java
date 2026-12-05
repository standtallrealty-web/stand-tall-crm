package com.standtallrealty.crm;

import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.Button;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * In-app update: every time the app opens it reads app/version.json from the CRM site.
 * If a newer version is published there, a compulsory "Update now" box appears; the new APK is
 * downloaded and installed over the current app (same signing key, so logins and data stay).
 */
class Updater {
    static final String VERSION_URL = MainActivity.BASE + "app/version.json";
    static volatile boolean busy; // a check is running or the update box is open
    static AlertDialog dialog;

    static long currentVersion(Context c) {
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) {
            return Long.MAX_VALUE;
        }
    }

    /** Checks for an update; runs noUpdate (on the UI thread) when the app is already up to date or offline. */
    static void check(MainActivity a, Runnable noUpdate) {
        if (busy) return;
        busy = true;
        new Thread(() -> {
            boolean shown = false;
            try {
                HttpURLConnection h = (HttpURLConnection) new URL(VERSION_URL + "?t=" + System.currentTimeMillis()).openConnection();
                h.setUseCaches(false);
                h.setConnectTimeout(8000);
                h.setReadTimeout(8000);
                if (h.getResponseCode() == 200) {
                    JSONObject j = new JSONObject(new String(CallTracker.readAll(h.getInputStream()), "UTF-8"));
                    long remote = j.optLong("versionCode", 0);
                    if (remote > currentVersion(a)) {
                        final String url = j.getString("url");
                        final String name = j.optString("versionName", "");
                        final boolean force = j.optBoolean("force", true);
                        shown = true;
                        a.runOnUiThread(() -> show(a, url, name, force));
                    }
                }
                h.disconnect();
            } catch (Exception ignored) {}
            if (!shown) {
                busy = false;
                a.runOnUiThread(noUpdate);
            }
        }).start();
    }

    static void show(MainActivity a, String url, String name, boolean force) {
        if (a.isFinishing() || a.isDestroyed()) { busy = false; return; }
        AlertDialog.Builder b = new AlertDialog.Builder(a)
                .setTitle("Update STR CRM")
                .setMessage("A new version of STR CRM" + (name.isEmpty() ? "" : " (" + name + ")")
                        + " is ready. Please update now to continue. Your login and data stay safe.")
                .setCancelable(!force)
                .setPositiveButton("Update now", null);
        if (!force) b.setNegativeButton("Later", (d, w) -> busy = false);
        dialog = b.create();
        dialog.setCanceledOnTouchOutside(!force);
        dialog.setOnShowListener(d -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> start(a, url)));
        dialog.show();
    }

    static void start(MainActivity a, String url) {
        if (Build.VERSION.SDK_INT >= 26 && !a.getPackageManager().canRequestPackageInstalls()) {
            Toast.makeText(a, "Turn ON \"Allow from this source\" for STR CRM, then come back and tap Update now", Toast.LENGTH_LONG).show();
            try {
                a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName())));
            } catch (Exception ignored) {}
            return; // the box stays open
        }
        final AlertDialog dlg = dialog;
        final Button btn = dlg.getButton(AlertDialog.BUTTON_POSITIVE);
        btn.setEnabled(false);
        dlg.setMessage("Downloading the update… 0%");
        new Thread(() -> {
            try {
                PackageInstaller pi = a.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                int sid = pi.createSession(sp);
                try (PackageInstaller.Session s = pi.openSession(sid)) {
                    HttpURLConnection h = (HttpURLConnection) new URL(url + "?t=" + System.currentTimeMillis()).openConnection();
                    h.setUseCaches(false);
                    h.setInstanceFollowRedirects(true);
                    h.setConnectTimeout(15000);
                    h.setReadTimeout(60000);
                    long len = h.getContentLengthLong();
                    try (InputStream in = h.getInputStream(); OutputStream out = s.openWrite("str-crm.apk", 0, len > 0 ? len : -1)) {
                        byte[] buf = new byte[65536];
                        long done = 0;
                        int n, last = -1;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                            done += n;
                            if (len > 0) {
                                final int pct = (int) (done * 100 / len);
                                if (pct != last) {
                                    last = pct;
                                    a.runOnUiThread(() -> dlg.setMessage("Downloading the update… " + pct + "%"));
                                }
                            }
                        }
                        s.fsync(out);
                    }
                    Intent i = new Intent(a, UpdateReceiver.class);
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    PendingIntent p = PendingIntent.getBroadcast(a, sid, i, flags);
                    s.commit(p.getIntentSender());
                }
                a.runOnUiThread(() -> {
                    dlg.setMessage("Installing… tap Update / Install when Android asks. The app restarts with the new version.");
                    btn.setEnabled(true);
                });
            } catch (Exception e) {
                a.runOnUiThread(() -> {
                    dlg.setMessage("Download failed. Check the internet and tap Update now again.");
                    btn.setEnabled(true);
                });
            }
        }).start();
    }
}
