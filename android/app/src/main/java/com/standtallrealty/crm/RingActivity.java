package com.standtallrealty.crm;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.media.AudioAttributes;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public class RingActivity extends Activity {
    Ringtone tone;
    Vibrator vib;
    final Handler h = new Handler();

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        Intent in = getIntent();
        final long id = in.getLongExtra("lead", 0);
        final String title = in.getStringExtra("title"), body = in.getStringExtra("body");
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        l.setPadding(48, 48, 48, 48);
        l.setBackgroundColor(Color.parseColor("#0c1729"));
        TextView brand = tv("STAND TALL REALTY", 16, "#d4a64a", true);
        TextView t = tv(title, 26, "#ffffff", true);
        TextView s = tv(body, 18, "#c9d3e0", false);
        Button open = btn("📞 Open lead & call", "#d4a64a", "#0c1729");
        Button snooze = btn("⏰ Snooze 10 minutes", "#1f2f4a", "#ffffff");
        Button stop = btn("Dismiss", "#1f2f4a", "#ffffff");
        l.addView(brand); l.addView(t); l.addView(s); l.addView(open); l.addView(snooze); l.addView(stop);
        setContentView(l);
        open.setOnClickListener(v -> { finishRing(id); startActivity(new Intent(this, MainActivity.class).putExtra("lead", id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)); finish(); });
        snooze.setOnClickListener(v -> { Alarms.snooze(this, id, title, body, 10); finishRing(id); finish(); });
        stop.setOnClickListener(v -> { finishRing(id); finish(); });
        try {
            tone = RingtoneManager.getRingtone(this, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM));
            if (tone == null) tone = RingtoneManager.getRingtone(this, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE));
            tone.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
            if (Build.VERSION.SDK_INT >= 28) tone.setLooping(true);
            tone.play();
        } catch (Exception ignored) {}
        vib = getSystemService(Vibrator.class);
        if (vib != null) vib.vibrate(VibrationEffect.createWaveform(new long[]{0, 900, 500}, 0));
        h.postDelayed(() -> { stopRing(); }, 60000);
    }

    TextView tv(String x, int sp, String col, boolean bold) {
        TextView t = new TextView(this);
        t.setText(x == null ? "" : x); t.setTextSize(sp); t.setTextColor(Color.parseColor(col)); t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, 16, 0, 16);
        return t;
    }

    Button btn(String x, String bg, String fg) {
        Button b = new Button(this);
        b.setText(x); b.setTextSize(18); b.setAllCaps(false);
        b.setBackgroundColor(Color.parseColor(bg)); b.setTextColor(Color.parseColor(fg));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 150);
        p.setMargins(0, 28, 0, 0); b.setLayoutParams(p);
        return b;
    }

    void stopRing() {
        try { if (tone != null) tone.stop(); } catch (Exception ignored) {}
        if (vib != null) vib.cancel();
    }

    void finishRing(long id) {
        stopRing();
        getSystemService(NotificationManager.class).cancel((int) (id % Integer.MAX_VALUE));
    }

    @Override
    protected void onDestroy() { stopRing(); h.removeCallbacksAndMessages(null); super.onDestroy(); }
}
