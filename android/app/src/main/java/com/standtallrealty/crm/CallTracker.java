package com.standtallrealty.crm;

import android.Manifest;
import android.content.ContentUris;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.CallLog;
import android.provider.MediaStore;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.ShortBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * After a call started from STR CRM:
 * 1. reads the phone's call log to get the real call length (0 = not connected),
 * 2. finds the recording made by the phone's own call recorder,
 * 3. compresses it (AAC, 16 kHz mono) to save the free storage, uploads it,
 * 4. attaches length + recording to the call in the CRM (push_call_meta).
 * Android does not let apps record calls themselves, so recordings depend on the phone's dialer.
 */
class CallTracker {
    static volatile MainActivity cur;
    static volatile String token, url, anon, uid;
    static volatile long tokenAt;
    static volatile boolean running;

    static final String[] AUDIO = {"m4a", "mp3", "amr", "aac", "wav", "3gp", "3ga", "ogg", "opus", "awb", "mp4", "3gpp"};
    static final String[] DIRS = {"Recordings", "Music", "MIUI", "Record", "Sounds", "Call", "PhoneRecord", "Recorder",
            "CallRecordings", "Call Recordings", "Audio", "Documents", "Voice Recorder"};

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("calltrack", Context.MODE_PRIVATE); }

    static String digits(String s) { return s == null ? "" : s.replaceAll("[^0-9]", ""); }

    static String last10(String d) { return d.length() > 10 ? d.substring(d.length() - 10) : d; }

    static void started(Context c, long lead, String number) {
        prefs(c).edit().putLong("lead", lead).putString("num", digits(number)).putLong("start", System.currentTimeMillis()).commit();
        maybeProcess(c); // works in the background while the call is on
    }

    static void clear(Context c, long start) {
        SharedPreferences p = prefs(c);
        if (p.getLong("start", 0) == start) p.edit().remove("lead").remove("num").remove("start").apply();
    }

    static void maybeProcess(Context c) {
        SharedPreferences p = prefs(c);
        final long lead = p.getLong("lead", 0), start = p.getLong("start", 0);
        final String num = p.getString("num", "");
        if (lead == 0 || running) return;
        long age = System.currentTimeMillis() - start;
        if (age > 6 * 3600_000L) { clear(c, start); return; }
        running = true;
        final Context app = c.getApplicationContext();
        new Thread(() -> {
            try { process(app, lead, start, num); }
            catch (Throwable t) { send(lead, "recfail", null, null, String.valueOf(t.getMessage())); }
            finally {
                running = false;
                // a newer call was started while this one was being tracked
                if (prefs(app).getLong("start", 0) != start && prefs(app).getLong("lead", 0) != 0) maybeProcess(app);
            }
        }).start();
    }

    static void process(Context c, long lead, long start, String num) throws Exception {
        if (c.checkSelfPermission(Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) {
            clear(c, start);
            send(lead, "noperm", null, null, null);
            return;
        }
        // 1. wait for the call to appear in the call log (it appears when the call ends)
        long[] call = null;
        long until = System.currentTimeMillis() + 20 * 60_000L;
        while (System.currentTimeMillis() < until) {
            if (prefs(c).getLong("start", 0) != start) return; // a newer call was started
            call = findCall(c, num, start);
            if (call != null) break;
            Thread.sleep(1500);
        }
        if (call == null) { clear(c, start); send(lead, "nocall", null, null, null); return; }
        clear(c, start);
        int dur = (int) call[1];
        send(lead, "call", dur, null, null);
        pushMeta(lead, start, dur, null);
        if (dur <= 0) return;

        // 2. find the phone's recording of this call (wait until the file stops growing)
        send(lead, "looking", null, null, null);
        long callEnd = call[0] + dur * 1000L;
        Cand rec = null;
        String lastKey = null;
        long lastSize = -1, stop = System.currentTimeMillis() + 75_000L;
        while (System.currentTimeMillis() < stop) {
            Cand r = findRecording(c, num, call[0], callEnd);
            if (r != null) {
                if (r.key().equals(lastKey) && r.size == lastSize && r.size > 0) { rec = r; break; }
                lastKey = r.key();
                lastSize = r.size;
                Thread.sleep(1000);
                continue;
            }
            Thread.sleep(1500);
        }
        if (rec == null) { send(lead, "norec", null, null, null); return; }

        // 3. compress (falls back to the original file if anything goes wrong), then upload
        send(lead, "uploading", null, null, null);
        File small = new File(c.getCacheDir(), "rec_" + start + ".m4a");
        boolean ok;
        try { ok = compress(c, rec, small) && small.length() > 1000 && (rec.size <= 0 || small.length() < rec.size * 0.9); }
        catch (Throwable t) { ok = false; }
        byte[] body;
        String ext = "m4a", mime = "audio/mp4";
        if (ok) body = readAll(new FileInputStream(small));
        else {
            body = readAll(open(c, rec));
            ext = rec.ext;
            mime = mimeFor(ext);
        }
        small.delete();
        if (!fetchToken() || uid == null) { send(lead, "recfail", null, null, "not signed in"); return; }
        final String path = uid + "/" + lead + "/" + call[0] + "." + ext;
        final byte[] fBody = body;
        final String fMime = mime;
        final boolean[] up = {false};
        Thread uploader = new Thread(() -> {
            for (int i = 0; i < 3 && !up[0]; i++) {
                up[0] = upload(path, fBody, fMime);
                if (!up[0]) try { Thread.sleep(3000); } catch (InterruptedException ignored) {}
            }
        });
        uploader.start();
        JSONObject ai = null;
        if (dur >= 15) { // AI notes only for real conversations
            send(lead, "ai_working", null, null, null);
            ai = analyze(lead, path, body);
            if (ai != null) {
                JSONObject x = new JSONObject();
                x.put("ai", ai.opt("ai"));
                x.put("transcript", ai.optString("transcript", ""));
                send(lead, "ai", null, null, null, x);
            } else send(lead, "ai_fail", null, null, null);
        }
        uploader.join(180_000);
        if (!up[0]) { send(lead, "recfail", null, null, "upload failed"); return; }
        pushMeta(lead, start, dur, path);
        if (ai != null && ai.opt("ai") instanceof JSONObject) pushAi(path, ai.optString("transcript", ""), ai.getJSONObject("ai"));
        send(lead, "rec", null, path, null);
    }

    /** Sends the recording to the CRM's AI (speech to text in any language + notes). */
    static JSONObject analyze(long lead, String path, byte[] body) {
        if (!fetchToken()) return null;
        try {
            byte[] payload = Base64.encodeToString(body, Base64.NO_WRAP).getBytes("UTF-8");
            HttpURLConnection h = (HttpURLConnection) new URL(MainActivity.BASE + "api/analyze-call?lead=" + lead + "&path=" + URLEncoder.encode(path, "UTF-8")).openConnection();
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setConnectTimeout(15000);
            h.setReadTimeout(120000);
            h.setRequestProperty("Authorization", "Bearer " + token);
            h.setRequestProperty("Content-Type", "text/plain");
            h.setFixedLengthStreamingMode(payload.length);
            try (OutputStream o = h.getOutputStream()) { o.write(payload); }
            int code = h.getResponseCode();
            String resp = new String(readAll(code < 400 ? h.getInputStream() : h.getErrorStream()), "UTF-8");
            h.disconnect();
            JSONObject j = new JSONObject(resp);
            return code == 200 && !j.has("error") ? j : null;
        } catch (Exception e) {
            return null;
        }
    }

    static void pushAi(String path, String transcript, JSONObject ai) {
        if (!fetchToken() || url == null) return;
        try {
            JSONObject j = new JSONObject();
            j.put("p_path", path);
            j.put("p_transcript", transcript);
            j.put("p_ai", ai);
            byte[] body = j.toString().getBytes("UTF-8");
            HttpURLConnection h = (HttpURLConnection) new URL(url + "/rest/v1/rpc/push_call_ai").openConnection();
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setConnectTimeout(15000);
            h.setReadTimeout(30000);
            h.setRequestProperty("Authorization", "Bearer " + token);
            h.setRequestProperty("apikey", anon);
            h.setRequestProperty("Content-Type", "application/json");
            h.setFixedLengthStreamingMode(body.length);
            try (OutputStream o = h.getOutputStream()) { o.write(body); }
            h.getResponseCode();
            h.disconnect();
        } catch (Exception ignored) {}
    }

    // ---------- call log ----------
    static long[] findCall(Context c, String num, long start) {
        String l10 = last10(num);
        if (l10.length() < 7) return null;
        String[] proj = {CallLog.Calls.NUMBER, CallLog.Calls.DATE, CallLog.Calls.DURATION};
        try (Cursor cu = c.getContentResolver().query(CallLog.Calls.CONTENT_URI, proj,
                CallLog.Calls.DATE + " >= ?", new String[]{String.valueOf(start - 20000)}, CallLog.Calls.DATE + " DESC")) {
            while (cu != null && cu.moveToNext()) {
                String n = digits(cu.getString(0));
                if (n.length() >= 7 && (last10(n).equals(l10) || l10.endsWith(n))) return new long[]{cu.getLong(1), cu.getLong(2)};
            }
        } catch (Exception ignored) {}
        return null;
    }

    // ---------- recordings ----------
    static class Cand {
        String name, path, ext;
        long time, size;
        Uri uri;
        File file;
        String key() { return uri != null ? uri.toString() : file.getAbsolutePath(); }
    }

    static String ext(String name) {
        int i = name == null ? -1 : name.lastIndexOf('.');
        return i < 0 ? "" : name.substring(i + 1).toLowerCase(Locale.ROOT);
    }

    static boolean isAudio(String ext) {
        for (String e : AUDIO) if (e.equals(ext)) return true;
        return false;
    }

    static Cand findRecording(Context c, String num, long callStart, long callEnd) {
        long from = callStart - 15000, to = callEnd + 240000;
        List<Cand> list = new ArrayList<>();
        // a) files the phone has indexed as audio
        try {
            Uri coll = Build.VERSION.SDK_INT >= 29 ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL) : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
            String[] proj = {MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.DATE_MODIFIED,
                    MediaStore.MediaColumns.DATE_ADDED, MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATA};
            try (Cursor cu = c.getContentResolver().query(coll, proj, MediaStore.MediaColumns.DATE_ADDED + " >= ?",
                    new String[]{String.valueOf(from / 1000 - 5)}, null)) {
                while (cu != null && cu.moveToNext()) {
                    Cand k = new Cand();
                    k.name = cu.getString(1);
                    k.path = cu.getString(5);
                    if (k.path == null) k.path = k.name;
                    k.time = Math.max(cu.getLong(2), cu.getLong(3)) * 1000L;
                    k.size = cu.getLong(4);
                    k.uri = ContentUris.withAppendedId(coll, cu.getLong(0));
                    k.ext = ext(k.name);
                    list.add(k);
                }
            }
        } catch (Exception ignored) {}
        // b) the usual call-recording folders (needs "all files access" on Android 11+)
        boolean canScan = Build.VERSION.SDK_INT >= 30 ? Environment.isExternalStorageManager()
                : c.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
        if (canScan) {
            File root = Environment.getExternalStorageDirectory();
            for (String d : DIRS) scan(new File(root, d), 0, from, to, list);
        }
        String l10 = last10(num);
        String l7 = l10.length() >= 7 ? l10.substring(l10.length() - 7) : "";
        Cand best = null;
        double bestScore = -1e18;
        for (Cand k : list) {
            if (!isAudio(k.ext) || k.time < from || k.time > to) continue;
            String low = (k.path + "/" + k.name).toLowerCase(Locale.ROOT);
            if (low.contains("whatsapp") || low.contains("telegram") || low.contains("/android/")) continue;
            boolean numHit = l7.length() == 7 && digits(k.name).contains(l7);
            boolean callHit = low.contains("call");
            if (!numHit && !callHit) continue; // only accept call recordings
            double score = (numHit ? 100 : 0) + (callHit ? 20 : 0) - Math.abs(k.time - callEnd) / 10000.0;
            if (score > bestScore) { bestScore = score; best = k; }
        }
        return best;
    }

    static void scan(File dir, int depth, long from, long to, List<Cand> out) {
        if (depth > 4 || dir == null || !dir.isDirectory()) return;
        String dn = dir.getName().toLowerCase(Locale.ROOT);
        if (dn.equals("android") || dn.startsWith(".") || dn.contains("whatsapp") || dn.contains("telegram")) return;
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.isDirectory()) { scan(f, depth + 1, from, to, out); continue; }
            long t = f.lastModified();
            if (t < from || t > to) continue;
            Cand k = new Cand();
            k.file = f;
            k.name = f.getName();
            k.path = f.getAbsolutePath();
            k.time = t;
            k.size = f.length();
            k.ext = ext(k.name);
            out.add(k);
        }
    }

    static InputStream open(Context c, Cand k) throws IOException {
        if (k.uri != null) return c.getContentResolver().openInputStream(k.uri);
        return new FileInputStream(k.file);
    }

    static byte[] readAll(InputStream in) throws IOException {
        try (InputStream i = in; ByteArrayOutputStream o = new ByteArrayOutputStream()) {
            byte[] b = new byte[65536];
            int n;
            while ((n = i.read(b)) > 0) o.write(b, 0, n);
            return o.toByteArray();
        }
    }

    static String mimeFor(String ext) {
        switch (ext) {
            case "mp3": return "audio/mpeg";
            case "amr": return "audio/amr";
            case "awb": return "audio/amr-wb";
            case "aac": return "audio/aac";
            case "wav": return "audio/wav";
            case "3gp": case "3ga": case "3gpp": return "audio/3gpp";
            case "ogg": case "opus": return "audio/ogg";
            default: return "audio/mp4";
        }
    }

    // ---------- compression: decode anything the phone can play -> 16 kHz mono AAC 24 kbps ----------
    static final int OUT_RATE = 16000;

    static boolean compress(Context c, Cand in, File out) throws Exception {
        MediaExtractor ex = new MediaExtractor();
        if (in.uri != null) ex.setDataSource(c, in.uri, null);
        else ex.setDataSource(in.file.getAbsolutePath());
        int track = -1;
        MediaFormat inF = null;
        for (int i = 0; i < ex.getTrackCount(); i++) {
            MediaFormat f = ex.getTrackFormat(i);
            String m = f.getString(MediaFormat.KEY_MIME);
            if (m != null && m.startsWith("audio/")) { track = i; inF = f; break; }
        }
        if (track < 0) { ex.release(); return false; }
        ex.selectTrack(track);
        MediaCodec dec = MediaCodec.createDecoderByType(inF.getString(MediaFormat.KEY_MIME));
        dec.configure(inF, null, null, 0);
        dec.start();
        MediaFormat ef = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, OUT_RATE, 1);
        ef.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
        ef.setInteger(MediaFormat.KEY_BIT_RATE, 24000);
        ef.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384);
        MediaCodec enc = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC);
        enc.configure(ef, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        enc.start();
        MediaMuxer mux = new MediaMuxer(out.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
        Enc e = new Enc(enc, mux);
        int srcRate = inF.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? inF.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 8000;
        int ch = inF.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? inF.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 1;
        int pcm = 2; // AudioFormat.ENCODING_PCM_16BIT
        Resampler rs = null;
        MediaCodec.BufferInfo bi = new MediaCodec.BufferInfo();
        boolean inDone = false, outDone = false;
        long deadline = System.currentTimeMillis() + 180_000;
        try {
            while (!outDone) {
                if (System.currentTimeMillis() > deadline) throw new IOException("timeout");
                if (!inDone) {
                    int ii = dec.dequeueInputBuffer(10000);
                    if (ii >= 0) {
                        ByteBuffer ib = dec.getInputBuffer(ii);
                        int n = ex.readSampleData(ib, 0);
                        if (n < 0) { dec.queueInputBuffer(ii, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inDone = true; }
                        else { dec.queueInputBuffer(ii, 0, n, ex.getSampleTime(), 0); ex.advance(); }
                    }
                }
                int oi = dec.dequeueOutputBuffer(bi, 10000);
                if (oi == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat of = dec.getOutputFormat();
                    if (of.containsKey(MediaFormat.KEY_SAMPLE_RATE)) srcRate = of.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    if (of.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) ch = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    if (of.containsKey(MediaFormat.KEY_PCM_ENCODING)) pcm = of.getInteger(MediaFormat.KEY_PCM_ENCODING);
                    rs = null;
                } else if (oi >= 0) {
                    if (bi.size > 0) {
                        if (rs == null) rs = new Resampler(srcRate, OUT_RATE);
                        ByteBuffer ob = dec.getOutputBuffer(oi);
                        ob.position(bi.offset);
                        ob.limit(bi.offset + bi.size);
                        short[] mono = toMono(ob.slice().order(ByteOrder.nativeOrder()), ch, pcm);
                        short[] res = rs.process(mono);
                        e.feed(res, res.length);
                    }
                    dec.releaseOutputBuffer(oi, false);
                    if ((bi.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outDone = true;
                }
            }
            e.finish();
            return e.wrote > 0;
        } finally {
            try { dec.stop(); } catch (Exception ignored) {}
            dec.release();
            try { enc.stop(); } catch (Exception ignored) {}
            enc.release();
            try { if (e.started) mux.stop(); } catch (Exception ignored) {}
            try { mux.release(); } catch (Exception ignored) {}
            ex.release();
        }
    }

    static short[] toMono(ByteBuffer b, int ch, int pcm) throws IOException {
        if (ch < 1) ch = 1;
        if (pcm == 4) { // float
            FloatBuffer fb = b.asFloatBuffer();
            int frames = fb.remaining() / ch;
            short[] o = new short[frames];
            for (int i = 0; i < frames; i++) {
                float s = 0;
                for (int k = 0; k < ch; k++) s += fb.get(i * ch + k);
                s /= ch;
                o[i] = (short) Math.max(-32768, Math.min(32767, Math.round(s * 32767f)));
            }
            return o;
        }
        if (pcm != 2) throw new IOException("pcm " + pcm);
        ShortBuffer sb = b.asShortBuffer();
        int frames = sb.remaining() / ch;
        short[] o = new short[frames];
        for (int i = 0; i < frames; i++) {
            int s = 0;
            for (int k = 0; k < ch; k++) s += sb.get(i * ch + k);
            o[i] = (short) (s / ch);
        }
        return o;
    }

    /** Streaming linear resampler (keeps state between decoder buffers). */
    static class Resampler {
        final double step;
        double t = 0;
        short prev = 0;
        Resampler(int src, int dst) { step = (double) src / dst; }
        short[] process(short[] s) {
            int n = s.length;
            if (n == 0) return new short[0];
            int cap = (int) ((n + 1) / step) + 2;
            short[] o = new short[cap];
            int k = 0;
            while (t < n - 1 && k < cap) {
                int i = (int) Math.floor(t);
                double f = t - i;
                double a = i < 0 ? prev : s[i];
                double b = s[i + 1];
                o[k++] = (short) (a + (b - a) * f);
                t += step;
            }
            t -= n;
            prev = s[n - 1];
            return Arrays.copyOf(o, k);
        }
    }

    static class Enc {
        final MediaCodec enc;
        final MediaMuxer mux;
        final MediaCodec.BufferInfo bi = new MediaCodec.BufferInfo();
        int track = -1, wrote = 0;
        boolean started;
        long samples = 0;
        Enc(MediaCodec e, MediaMuxer m) { enc = e; mux = m; }

        void feed(short[] d, int len) {
            int pos = 0;
            long until = System.currentTimeMillis() + 30000;
            while (pos < len) {
                if (System.currentTimeMillis() > until) throw new IllegalStateException("encoder stalled");
                int ii = enc.dequeueInputBuffer(10000);
                if (ii >= 0) {
                    ByteBuffer ib = enc.getInputBuffer(ii);
                    ib.clear();
                    int n = Math.min(len - pos, ib.remaining() / 2);
                    ib.order(ByteOrder.nativeOrder()).asShortBuffer().put(d, pos, n);
                    enc.queueInputBuffer(ii, 0, n * 2, samples * 1_000_000L / OUT_RATE, 0);
                    pos += n;
                    samples += n;
                }
                drain(false);
            }
        }

        void finish() {
            long until = System.currentTimeMillis() + 5000;
            int ii;
            while ((ii = enc.dequeueInputBuffer(10000)) < 0) {
                drain(false);
                if (System.currentTimeMillis() > until) return;
            }
            enc.queueInputBuffer(ii, 0, 0, samples * 1_000_000L / OUT_RATE, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
            drain(true);
        }

        void drain(boolean eos) {
            long until = System.currentTimeMillis() + 10000;
            while (true) {
                int oi = enc.dequeueOutputBuffer(bi, eos ? 10000 : 0);
                if (oi == MediaCodec.INFO_TRY_AGAIN_LATER) {
                    if (!eos || System.currentTimeMillis() > until) return;
                    continue;
                }
                if (oi == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    track = mux.addTrack(enc.getOutputFormat());
                    mux.start();
                    started = true;
                    continue;
                }
                if (oi < 0) continue;
                ByteBuffer ob = enc.getOutputBuffer(oi);
                if ((bi.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) bi.size = 0;
                if (bi.size > 0 && started) {
                    ob.position(bi.offset);
                    ob.limit(bi.offset + bi.size);
                    mux.writeSampleData(track, ob, bi);
                    wrote++;
                }
                enc.releaseOutputBuffer(oi, false);
                if ((bi.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) return;
            }
        }
    }

    // ---------- talking to the CRM ----------
    /** Asks the web page for a fresh login token (it refreshes itself if expired). */
    static boolean fetchToken() {
        long asked = System.currentTimeMillis();
        MainActivity a = cur;
        if (a != null) a.runOnUiThread(() -> {
            try { a.web.evaluateJavascript("window.stSendToken && window.stSendToken()", null); } catch (Exception ignored) {}
        });
        for (int i = 0; i < 75; i++) {
            if (tokenAt >= asked && token != null) return true;
            try { Thread.sleep(200); } catch (InterruptedException ignored) {}
        }
        return token != null && url != null && System.currentTimeMillis() - tokenAt < 50 * 60_000L;
    }

    static void pushMeta(long lead, long start, Integer dur, String path) {
        if (!fetchToken() || url == null) return;
        for (int attempt = 0; attempt < 3; attempt++) {
            try {
                JSONObject j = new JSONObject();
                j.put("p_lead", lead);
                j.put("p_started_ms", start);
                j.put("p_duration", dur == null ? JSONObject.NULL : dur);
                j.put("p_path", path == null ? JSONObject.NULL : path);
                byte[] body = j.toString().getBytes("UTF-8");
                HttpURLConnection h = (HttpURLConnection) new URL(url + "/rest/v1/rpc/push_call_meta").openConnection();
                h.setRequestMethod("POST");
                h.setDoOutput(true);
                h.setConnectTimeout(15000);
                h.setReadTimeout(30000);
                h.setRequestProperty("Authorization", "Bearer " + token);
                h.setRequestProperty("apikey", anon);
                h.setRequestProperty("Content-Type", "application/json");
                h.setFixedLengthStreamingMode(body.length);
                try (OutputStream o = h.getOutputStream()) { o.write(body); }
                int code = h.getResponseCode();
                h.disconnect();
                if (code >= 200 && code < 300) return;
            } catch (Exception ignored) {}
            try { Thread.sleep(4000); } catch (InterruptedException ignored) {}
        }
    }

    static boolean upload(String path, byte[] body, String mime) {
        try {
            HttpURLConnection h = (HttpURLConnection) new URL(url + "/storage/v1/object/call-recordings/" + path).openConnection();
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setConnectTimeout(20000);
            h.setReadTimeout(120000);
            h.setRequestProperty("Authorization", "Bearer " + token);
            h.setRequestProperty("apikey", anon);
            h.setRequestProperty("Content-Type", mime);
            h.setRequestProperty("x-upsert", "true");
            h.setFixedLengthStreamingMode(body.length);
            try (OutputStream o = h.getOutputStream()) { o.write(body); }
            int code = h.getResponseCode();
            h.disconnect();
            return code >= 200 && code < 300;
        } catch (Exception e) {
            return false;
        }
    }

    static final ArrayList<String> recent = new ArrayList<>();

    static void send(long lead, String stage, Integer dur, String path, String msg) { send(lead, stage, dur, path, msg, null); }

    /** Tells the outcome form what happened (connected, recording saved, AI notes ...). */
    static void send(long lead, String stage, Integer dur, String path, String msg, JSONObject extra) {
        try {
            JSONObject j = extra != null ? new JSONObject(extra.toString()) : new JSONObject();
            j.put("lead", lead);
            j.put("stage", stage);
            j.put("aiNative", true);
            if (dur != null) j.put("duration", dur);
            if (path != null) j.put("path", path);
            if (msg != null) j.put("msg", msg);
            final String js = "window.stCallResult && window.stCallResult(" + j + ")";
            synchronized (recent) {
                recent.add(j.toString());
                while (recent.size() > 30) recent.remove(0);
            }
            MainActivity a = cur;
            if (a != null) a.runOnUiThread(() -> {
                try { a.web.evaluateJavascript(js, null); } catch (Exception ignored) {}
            });
        } catch (Exception ignored) {}
    }

    /** Messages since the page last asked (the page replays them when the outcome form opens). */
    static String takeRecent() {
        synchronized (recent) {
            JSONArray a = new JSONArray();
            for (String r : recent) {
                try { a.put(new JSONObject(r)); } catch (Exception ignored) {}
            }
            recent.clear();
            return a.toString();
        }
    }
}
