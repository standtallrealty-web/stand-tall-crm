package com.standtallrealty.crm;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

class Alarms {
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("alarms", Context.MODE_PRIVATE); }

    static PendingIntent pi(Context c, long id, String title, String body) {
        Intent i = new Intent(c, AlarmReceiver.class);
        i.putExtra("lead", id).putExtra("title", title).putExtra("body", body);
        return PendingIntent.getBroadcast(c, (int) (id % Integer.MAX_VALUE), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void sync(Context c, String json) {
        try {
            AlarmManager am = c.getSystemService(AlarmManager.class);
            SharedPreferences p = prefs(c);
            for (String id : p.getStringSet("ids", new HashSet<>())) am.cancel(pi(c, Long.parseLong(id), "", ""));
            JSONArray a = new JSONArray(json);
            Set<String> ids = new HashSet<>();
            long now = System.currentTimeMillis();
            for (int k = 0; k < a.length(); k++) {
                JSONObject o = a.getJSONObject(k);
                long id = o.getLong("id"), at = o.getLong("at");
                if (at < now - 60000) continue;
                set(c, am, id, Math.max(at, now + 3000), o.optString("title"), o.optString("body"));
                ids.add(String.valueOf(id));
            }
            p.edit().putStringSet("ids", ids).putString("json", json).apply();
        } catch (Exception ignored) {}
    }

    static void set(Context c, AlarmManager am, long id, long at, String title, String body) {
        PendingIntent p = pi(c, id, title, body);
        Intent open = new Intent(c, MainActivity.class).putExtra("lead", id);
        PendingIntent show = PendingIntent.getActivity(c, (int) (id % Integer.MAX_VALUE), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), p);
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
    }

    static void restore(Context c) { String j = prefs(c).getString("json", null); if (j != null) sync(c, j); }

    static void snooze(Context c, long id, String title, String body, int minutes) {
        set(c, c.getSystemService(AlarmManager.class), id, System.currentTimeMillis() + minutes * 60000L, title, body);
    }
}
