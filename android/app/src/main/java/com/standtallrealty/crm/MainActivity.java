package com.standtallrealty.crm;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    static final String HOST = "stand-tall-crm.standtallrealty.workers.dev";
    static final String BASE = "https://" + HOST + "/";
    WebView web;
    ValueCallback<Uri[]> fileCb;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        CallTracker.cur = this;
        getWindow().setStatusBarColor(Color.parseColor("#0c1729"));
        getWindow().setNavigationBarColor(Color.parseColor("#0c1729"));
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " StandTallApp/2");
        web.addJavascriptInterface(new Bridge(), "STApp");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("https".equals(u.getScheme()) && HOST.equals(u.getHost())) return false;
                String action = Intent.ACTION_VIEW;
                if ("tel".equals(u.getScheme()))
                    action = checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED ? Intent.ACTION_CALL : Intent.ACTION_DIAL;
                try { startActivity(new Intent(action, u)); } catch (Exception e) {
                    try { startActivity(new Intent(Intent.ACTION_DIAL, u)); } catch (Exception e2) { Toast.makeText(MainActivity.this, "No app to open this", Toast.LENGTH_SHORT).show(); }
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                try { startActivityForResult(Intent.createChooser(i, "Choose file"), 7); } catch (Exception e) { fileCb = null; return false; }
                return true;
            }
        });
        web.loadUrl(urlFor(getIntent()));
    }

    boolean resumed;

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        CallTracker.cur = this;
        // just back from a call: no update box or settings screens on top of the outcome form
        if (CallTracker.prefs(this).getLong("lead", 0) == 0)
            Updater.check(this, () -> { if (resumed) setupStep(); });
        CallTracker.maybeProcess(this);
        WaCatcher.flush(this);
        if (web != null) web.evaluateJavascript("window.stCatcherRefresh && window.stCatcherRefresh()", null);
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == 12 && web != null) web.evaluateJavascript("window.stCatcherRefresh && window.stCatcherRefresh()", null);
    }

    @Override
    protected void onPause() {
        resumed = false;
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (CallTracker.cur == this) CallTracker.cur = null;
        if (Updater.dialog != null) {
            try { Updater.dialog.dismiss(); } catch (Exception ignored) {}
            Updater.dialog = null;
            Updater.busy = false;
        }
        super.onDestroy();
    }

    String urlFor(Intent i) {
        long lead = i != null ? i.getLongExtra("lead", 0) : 0;
        return lead > 0 ? BASE + "?lead=" + lead : BASE;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        long lead = i.getLongExtra("lead", 0);
        if (lead > 0) web.evaluateJavascript("window.stOpenLead && window.stOpenLead(" + lead + ")", null);
    }

    // Phone setup, one screen at a time (each asked at most twice): permissions, all-files access
    // (to pick up call recordings), battery, exact alarms, full-screen alarms.
    void setupStep() {
        SharedPreferences sp = getSharedPreferences("setup", MODE_PRIVATE);
        List<String> need = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33) { need.add(Manifest.permission.POST_NOTIFICATIONS); need.add(Manifest.permission.READ_MEDIA_AUDIO); }
        else need.add(Manifest.permission.READ_EXTERNAL_STORAGE);
        need.add(Manifest.permission.READ_CALL_LOG);
        need.add(Manifest.permission.CALL_PHONE);
        List<String> ask = new ArrayList<>();
        for (String p : need)
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED && sp.getInt("p:" + p, 0) < 2) ask.add(p);
        if (!ask.isEmpty()) {
            SharedPreferences.Editor ed = sp.edit();
            for (String p : ask) ed.putInt("p:" + p, sp.getInt("p:" + p, 0) + 1);
            ed.apply();
            requestPermissions(ask.toArray(new String[0]), 11);
            return;
        }
        if (Build.VERSION.SDK_INT >= 30 && !Environment.isExternalStorageManager() && once(sp, "files")) {
            Toast.makeText(this, "Turn ON \"Allow access to manage all files\" so STR CRM can attach call recordings", Toast.LENGTH_LONG).show();
            try { startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName()))); }
            catch (Exception e) { try { startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)); } catch (Exception ignored) {} }
            return;
        }
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (!pm.isIgnoringBatteryOptimizations(getPackageName()) && once(sp, "battery")) {
                startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
                return;
            }
        } catch (Exception ignored) {}
        if (Build.VERSION.SDK_INT >= 31 && !getSystemService(AlarmManager.class).canScheduleExactAlarms() && once(sp, "exact")) {
            try { startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) {}
            return;
        }
        if (Build.VERSION.SDK_INT >= 34 && !getSystemService(NotificationManager.class).canUseFullScreenIntent() && once(sp, "fsi")) {
            Toast.makeText(this, "Allow full-screen alerts so follow-up alarms can ring", Toast.LENGTH_LONG).show();
            try { startActivity(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) {}
        }
    }

    static boolean once(SharedPreferences sp, String k) {
        int n = sp.getInt(k, 0);
        if (n >= 2) return false;
        sp.edit().putInt(k, n + 1).apply();
        return true;
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == 7 && fileCb != null) {
            Uri u = (res == RESULT_OK && data != null) ? data.getData() : null;
            fileCb.onReceiveValue(u != null ? new Uri[]{u} : null);
            fileCb = null;
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(function(){var s=document.querySelector('#sheet-root .sheet');if(s){closeSheet();return 1}return 0})()", v -> {
            if (!"1".equals(v)) { if (web.canGoBack()) web.goBack(); else MainActivity.super.onBackPressed(); }
        });
    }

    class Bridge {
        @JavascriptInterface
        public void syncAlarms(String json) { Alarms.sync(MainActivity.this, json); }

        // ---- WhatsApp lead catcher ----
        @JavascriptInterface
        public String catcherStatus() { return WaCatcher.status(MainActivity.this); }

        @JavascriptInterface
        public void catcherSetup(String key, String url, String anon) {
            WaCatcher.prefs(MainActivity.this).edit().putString("key", key).putString("url", url).putString("anon", anon).putBoolean("on", true).apply();
            WaCatcher.log(MainActivity.this, "turned on", "", "");
        }

        @JavascriptInterface
        public void catcherOff() {
            WaCatcher.prefs(MainActivity.this).edit().putBoolean("on", false).apply();
            WaCatcher.log(MainActivity.this, "turned off", "", "");
        }

        @JavascriptInterface
        public void openNotifAccess() {
            runOnUiThread(() -> {
                try { startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)); }
                catch (Exception e) { Toast.makeText(MainActivity.this, "Open Settings > Notifications > Notification access", Toast.LENGTH_LONG).show(); }
            });
        }

        @JavascriptInterface
        public void openAppInfo() {
            runOnUiThread(() -> {
                try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void askContacts() {
            runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.READ_CONTACTS}, 12));
        }

        @JavascriptInterface
        public void callStarted(String leadId, String number) {
            try { CallTracker.started(MainActivity.this, Long.parseLong(leadId), number); } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String pendingResults() { return CallTracker.takeRecent(); }

        @JavascriptInterface
        public void setToken(String token, String url, String anon, String uid) {
            CallTracker.url = url; CallTracker.anon = anon; CallTracker.uid = uid;
            CallTracker.token = token; CallTracker.tokenAt = System.currentTimeMillis();
        }

        @JavascriptInterface
        public void saveFile(String name, String b64, String mime) {
            try {
                byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                Uri uri;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                    cv.put(MediaStore.Downloads.MIME_TYPE, mime);
                    uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    try (OutputStream o = getContentResolver().openOutputStream(uri)) { o.write(bytes); }
                } else {
                    File f = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), name);
                    try (FileOutputStream o = new FileOutputStream(f)) { o.write(bytes); }
                    uri = Uri.fromFile(f);
                }
                final Uri fu = uri;
                runOnUiThread(() -> {
                    Toast.makeText(MainActivity.this, "Saved to Downloads: " + name, Toast.LENGTH_LONG).show();
                    try {
                        Intent v = new Intent(Intent.ACTION_VIEW);
                        v.setDataAndType(fu, mime);
                        v.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(v);
                    } catch (Exception ignored) {}
                });
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Could not save: " + e.getMessage(), Toast.LENGTH_LONG).show());
            }
        }
    }
}
