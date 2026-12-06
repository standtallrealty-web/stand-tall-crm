package com.standtallrealty.crm;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.provider.ContactsContract;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Iterator;
import java.util.Locale;

/**
 * WhatsApp lead catcher: a new WhatsApp Business chat from an unsaved number becomes a CRM lead.
 * Reads only WhatsApp Business notifications, skips groups and saved contacts, and sends each
 * number at most once in 30 days. Works while the app is closed (Android keeps this service bound).
 */
public class WaCatcher extends NotificationListenerService {
    static final String PKG = "com.whatsapp.w4b";
    static final String CH = "wa_leads_v1";
    static final long DAY = 24L * 3600 * 1000;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("catcher", Context.MODE_PRIVATE); }

    static boolean accessOn(Context c) {
        String s = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        return s != null && s.contains(new ComponentName(c, WaCatcher.class).flattenToString());
    }

    static boolean ready(Context c) {
        SharedPreferences p = prefs(c);
        return p.getBoolean("on", false) && p.getString("key", null) != null;
    }

    @Override
    public void onListenerConnected() { flush(this); }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try { handle(sbn); } catch (Throwable t) { log(this, "error", "", String.valueOf(t.getMessage())); }
    }

    void handle(StatusBarNotification sbn) {
        if (sbn == null || !PKG.equals(sbn.getPackageName()) || !ready(this)) return;
        Notification n = sbn.getNotification();
        if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        if (n.category != null && !Notification.CATEGORY_MESSAGE.equals(n.category)) return; // calls, backups, web sessions
        Bundle ex = n.extras;
        if (ex == null || ex.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false)) return;
        if (ex.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE) != null) return; // group chat
        String title = str(ex.getCharSequence(Notification.EXTRA_TITLE));
        String text = str(ex.getCharSequence(Notification.EXTRA_TEXT));

        // WhatsApp's own id for the chat: "919876543210@s.whatsapp.net"
        String jid = null;
        if (Build.VERSION.SDK_INT >= 26) jid = n.getShortcutId();
        if (jid == null || !jid.contains("@")) jid = sbn.getTag();
        String personId = null;
        Parcelable[] msgs = ex.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (msgs != null && msgs.length > 0 && msgs[msgs.length - 1] instanceof Bundle) {
            Bundle last = (Bundle) msgs[msgs.length - 1];
            CharSequence t = last.getCharSequence("text");
            if (t != null) text = t.toString();
            if (Build.VERSION.SDK_INT >= 28) {
                Object sp = last.get("sender_person");
                if (sp instanceof android.app.Person) {
                    android.app.Person per = (android.app.Person) sp;
                    personId = per.getKey() != null ? per.getKey() : per.getUri();
                }
            }
        }
        if (isGroupish(jid) || isGroupish(personId)) return;
        String digits = phoneFromId(jid);
        if (digits == null) digits = phoneFromId(personId);
        boolean titleIsNumber = title.matches("^[+\\d\\s()\\-\\u200e\\u200f\\u202a-\\u202e]+$") && onlyDigits(title).length() >= 10;
        if (digits == null && titleIsNumber) digits = onlyDigits(title);
        if (digits == null || digits.length() < 10) {
            if (!title.isEmpty() && !title.toLowerCase(Locale.ENGLISH).startsWith("whatsapp")) log(this, "skipped", "", "number not shown by WhatsApp");
            return;
        }
        if (digits.length() == 10) digits = "91" + digits;

        // saved contacts are people you already know: skip them
        String name = null;
        if (title.startsWith("~")) name = title.substring(1).trim();
        else if (!titleIsNumber) {
            if (!canReadContacts(this)) { log(this, "skipped", "", "allow Contacts so saved and new numbers can be told apart"); return; }
            if (inContacts(this, digits)) { remember(this, digits); return; }
            name = title;
        }
        SharedPreferences p = prefs(this);
        if (System.currentTimeMillis() - p.getLong("n:" + digits, 0) < 30 * DAY) return;
        remember(this, digits);
        send(this, digits, name, text);
    }

    static boolean isGroupish(String id) {
        return id != null && (id.endsWith("@g.us") || id.contains("broadcast") || id.contains("newsletter"));
    }

    static String phoneFromId(String id) {
        if (id == null) return null;
        if (id.endsWith("@s.whatsapp.net") || id.endsWith("@c.us")) {
            String d = onlyDigits(id.substring(0, id.indexOf('@')));
            return d.length() >= 10 ? d : null;
        }
        if (id.startsWith("tel:")) {
            String d = onlyDigits(id);
            return d.length() >= 10 ? d : null;
        }
        return null;
    }

    static String onlyDigits(String s) { return s == null ? "" : s.replaceAll("\\D", ""); }

    static String str(CharSequence c) { return c == null ? "" : c.toString().trim(); }

    static boolean canReadContacts(Context c) {
        return c.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean inContacts(Context c, String digits) {
        Uri u = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode("+" + digits));
        try (Cursor cur = c.getContentResolver().query(u, new String[]{ContactsContract.PhoneLookup._ID}, null, null, null)) {
            return cur != null && cur.moveToFirst();
        } catch (Exception e) { return false; }
    }

    static void remember(Context c, String digits) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor ed = p.edit().putLong("n:" + digits, System.currentTimeMillis());
        // forget numbers older than 30 days
        long now = System.currentTimeMillis();
        for (String k : p.getAll().keySet())
            if (k.startsWith("n:") && now - p.getLong(k, 0) > 30 * DAY) ed.remove(k);
        ed.apply();
    }

    // ---- sending ----
    static void send(Context c, String digits, String name, String text) {
        final Context app = c.getApplicationContext();
        new Thread(() -> {
            try {
                JSONObject r = post(app, digits, name, text);
                String st = r.optString("status");
                String who = r.optString("name", "");
                if (who.isEmpty() || "null".equals(who)) who = name != null ? name : "";
                String phone = r.optString("phone", "+" + digits);
                if ("created".equals(st)) {
                    String owner = r.optString("owner", "");
                    log(app, "new lead", who + " " + phone, "null".equals(owner) || owner.isEmpty() ? "" : "→ " + owner);
                    notifyLead(app, r.optLong("lead_id", 0), (who.isEmpty() ? phone : who + " · " + phone),
                        (r.isNull("project") ? "" : r.optString("project") + " · ") + ("null".equals(owner) || owner.isEmpty() ? "unassigned" : "given to " + owner));
                } else if ("exists".equals(st)) {
                    log(app, "already in CRM", who + " " + phone, "");
                } else if ("bad_key".equals(st)) {
                    prefs(app).edit().putBoolean("on", false).apply();
                    log(app, "error", "", "catcher key not accepted - turn it on again in the app");
                } else {
                    log(app, st, phone, "");
                }
            } catch (Exception e) {
                queue(app, digits, name, text);
                log(app, "waiting for internet", "+" + digits, "");
            }
        }).start();
    }

    static JSONObject post(Context c, String digits, String name, String text) throws Exception {
        SharedPreferences p = prefs(c);
        String base = p.getString("url", "");
        while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
        JSONObject body = new JSONObject()
            .put("p_key", p.getString("key", ""))
            .put("p_phone", "+" + digits)
            .put("p_name", name == null || name.isEmpty() ? JSONObject.NULL : name)
            .put("p_text", text == null || text.isEmpty() ? JSONObject.NULL : text);
        HttpURLConnection h = (HttpURLConnection) new URL(base + "/rest/v1/rpc/catch_whatsapp_lead").openConnection();
        h.setRequestMethod("POST");
        h.setConnectTimeout(15000);
        h.setReadTimeout(20000);
        h.setDoOutput(true);
        String anon = p.getString("anon", "");
        h.setRequestProperty("apikey", anon);
        h.setRequestProperty("Authorization", "Bearer " + anon);
        h.setRequestProperty("Content-Type", "application/json");
        try (OutputStream o = h.getOutputStream()) { o.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
        int code = h.getResponseCode();
        String resp = read(code < 400 ? h.getInputStream() : h.getErrorStream());
        h.disconnect();
        if (code >= 400) throw new RuntimeException("HTTP " + code + " " + resp);
        return new JSONObject(resp);
    }

    static String read(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int k;
        while ((k = in.read(buf)) > 0) b.write(buf, 0, k);
        in.close();
        return b.toString("UTF-8");
    }

    // chats that came in while offline are sent later (on the next message or when the app opens)
    static synchronized void queue(Context c, String digits, String name, String text) {
        try {
            SharedPreferences p = prefs(c);
            JSONArray q = new JSONArray(p.getString("queue", "[]"));
            q.put(new JSONObject().put("d", digits).put("n", name == null ? "" : name).put("t", text == null ? "" : text));
            while (q.length() > 50) q.remove(0);
            p.edit().putString("queue", q.toString()).apply();
        } catch (Exception ignored) {}
    }

    static void flush(Context c) {
        final Context app = c.getApplicationContext();
        if (!ready(app)) return;
        String raw;
        synchronized (WaCatcher.class) {
            raw = prefs(app).getString("queue", "[]");
            if ("[]".equals(raw)) return;
            prefs(app).edit().putString("queue", "[]").apply();
        }
        try {
            JSONArray q = new JSONArray(raw);
            for (int i = 0; i < q.length(); i++) {
                JSONObject o = q.getJSONObject(i);
                String n = o.optString("n", "");
                send(app, o.getString("d"), n.isEmpty() ? null : n, o.optString("t", ""));
            }
        } catch (Exception ignored) {}
    }

    // ---- phone-side log shown in the app (last 30 events) ----
    static synchronized void log(Context c, String status, String who, String info) {
        try {
            SharedPreferences p = prefs(c);
            JSONArray a = new JSONArray(p.getString("log", "[]"));
            String at = new SimpleDateFormat("d MMM, h:mm a", Locale.ENGLISH).format(new Date());
            a.put(new JSONObject().put("at", at).put("st", status).put("who", who == null ? "" : who.trim()).put("info", info == null ? "" : info));
            while (a.length() > 30) a.remove(0);
            p.edit().putString("log", a.toString()).apply();
        } catch (Exception ignored) {}
    }

    static void notifyLead(Context c, long leadId, String title, String body) {
        try {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            NotificationChannel ch = new NotificationChannel(CH, "New WhatsApp leads", NotificationManager.IMPORTANCE_HIGH);
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
            Intent open = new Intent(c, MainActivity.class).putExtra("lead", leadId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(c, (int) (leadId % Integer.MAX_VALUE), open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification n = new Notification.Builder(c, CH)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle("📲 New WhatsApp lead: " + title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();
            nm.notify((int) (leadId % Integer.MAX_VALUE) + 7000, n);
        } catch (Exception ignored) {}
    }

    static String status(Context c) {
        try {
            SharedPreferences p = prefs(c);
            boolean wa;
            try { c.getPackageManager().getPackageInfo(PKG, 0); wa = true; } catch (Exception e) { wa = false; }
            int queued = new JSONArray(p.getString("queue", "[]")).length();
            return new JSONObject()
                .put("on", ready(c))
                .put("access", accessOn(c))
                .put("contacts", canReadContacts(c))
                .put("wa", wa)
                .put("queued", queued)
                .put("log", new JSONArray(p.getString("log", "[]")))
                .toString();
        } catch (Exception e) { return "{}"; }
    }

    @SuppressWarnings("unused")
    static void clearNumbers(Context c) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor ed = p.edit();
        for (Iterator<String> it = p.getAll().keySet().iterator(); it.hasNext(); ) {
            String k = it.next();
            if (k.startsWith("n:")) ed.remove(k);
        }
        ed.apply();
    }
}
