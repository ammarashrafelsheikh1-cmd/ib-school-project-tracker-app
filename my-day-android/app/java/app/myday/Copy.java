package app.myday;

import android.appwidget.AppWidgetManager;
import android.content.*;
import android.net.Uri;
import android.util.AtomicFile;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;
import org.json.*;

/**
 * All data as one JSON file: the copy that the person saves, a private daily copy (safe.json), and what was there before a restore (undo.json).
 * A file is read by Check in its strict form: one fault and nothing is changed.
 */
final class Copy {
    static final int VERSION = 3, MOST = 8 << 20;
    /** Short settings that are text, with their checks in text(). */
    static final class Data { final Map<String, String> put = new LinkedHashMap<String, String>(); final List<String[]> counts = new ArrayList<String[]>(); long saved; boolean exact, old; int tasks, sessions; }

    private static String name(String s) { return s.length() > Check.NAME ? s.substring(0, Check.NAME) : s; }
    static String build(Context c, boolean undo) {
        try {
            JSONObject d = new JSONObject(), bad = new JSONObject(); JSONArray n = new JSONArray();
            for (String k : Check.KEYS) if (Store.raw(c, k) != null) d.put(k, Check.isMap(k) ? Store.mapToEdit(c, k) : Store.listToEdit(c, k));
            if (!undo) { d.remove("run"); Study.Run r = Study.run(c); if (r != null) d.put("sess", new JSONArray(Study.with(c, r))); } // a running timer goes in as a session that ends now
            String s = Store.notes(c); d.put("notes", s.length() > Check.NOTES ? s.substring(0, Check.NOTES) : s);
            for (String k : new TreeSet<String>(Store.p(c).getAll().keySet())) {
                if (k.matches("cd[0-9]{1,9}")) { int id = Integer.parseInt(k.substring(2)); n.put(new JSONObject().put("id", id).put("n", name(Store.countName(c, id))).put("d", Store.countDay(c, id).toString())); }
                if (k.startsWith("bad.")) bad.put(k.substring(4), Store.raw(c, k));
            }
            if (Store.raw(c, "spare") != null) try { JSONArray a = new JSONArray(Store.raw(c, "spare")); for (int i = 0; i < a.length(); i++) n.put(a.getJSONObject(i).put("id", 0)); } catch (JSONException e) { /* nothing to add */ }
            d.put("count", n);
            JSONObject all = new JSONObject().put("app", "myday").put("v", VERSION).put("saved", Now.ms()).put("data", d); if (undo) all.put("exact", true);
            if (bad.length() > 0) all.put("unread", bad);
            return all.toString();
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }

    /** Reads and checks a copy. Throws Check.Fault, with a reason, for anything that is not a sound copy. */
    static Data read(String text) {
        JSONObject o = Check.map(Check.parse(text)); if (!"myday".equals(o.opt("app"))) throw new Check.Fault("not a copy of My day");
        if (Check.number(o, "v", 1, 1000000) > VERSION) throw new Check.Fault("from a newer version of My day");
        Data out = new Data(); out.old = Check.number(o, "v", 1, 1000000) < 3; out.saved = Check.time(o, "saved"); out.exact = Boolean.TRUE.equals(o.opt("exact")); JSONObject d = Check.map(o.opt("data")); Check x = new Check(true);
        for (String k : Check.KEYS) if (d.has(k)) {
            Object v = x.value(k, d.opt(k)); out.put.put(k, v.toString());
            if (k.equals("tasks")) out.tasks = ((JSONArray) v).length(); if (k.equals("sess")) out.sessions = ((JSONArray) v).length();
        }
        if (d.has("notes")) out.put.put("notes", Check.text(d, "notes", Check.NOTES, true));
        if (d.has("count")) { JSONArray a = Check.list(d.opt("count"), 200); for (int i = 0; i < a.length(); i++) { JSONObject n = Check.map(a.opt(i)); out.counts.add(new String[]{String.valueOf(Check.number(n, "id", 0, Integer.MAX_VALUE)), Check.text(n, "n", Check.NAME, true), Check.day(n.opt("d"))}); } }
        return out;
    }

    /** Puts a copy in the place of everything. What was there goes to undo.json first; without that, nothing changes. */
    static boolean restore(Context c, Data d) {
        if (!write(file(c, "undo.json"), build(c, true))) return false;
        SharedPreferences.Editor e = Store.p(c).edit();
        for (String k : Store.p(c).getAll().keySet()) if (Check.known(k) && !(d.old && k.equals("set")) || /* a copy from before the settings leaves them alone */ k.equals("notes") || k.equals("spare") || d.exact && k.matches("c[nd][0-9]+")) e.remove(k);
        for (Map.Entry<String, String> x : d.put.entrySet()) e.putString(x.getKey(), x.getValue());
        // Countdown widgets are known by a number that can be different on this tablet: first the same number, then in order; the others wait for a new widget
        Set<Integer> here = new TreeSet<Integer>(); int[] ids = AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, CountWidget.class)); if (ids != null) for (int i : ids) here.add(i);
        List<String[]> rest = new ArrayList<String[]>();
        for (String[] n : d.counts) if (here.remove(Integer.parseInt(n[0]))) e.putString("cn" + n[0], n[1]).putString("cd" + n[0], n[2]); else rest.add(n);
        JSONArray spare = new JSONArray(); Iterator<Integer> free = here.iterator();
        for (String[] n : rest) if (free.hasNext()) { int id = free.next(); e.putString("cn" + id, n[1]).putString("cd" + id, n[2]); } else try { spare.put(new JSONObject().put("n", n[1]).put("d", n[2])); } catch (JSONException x) { throw new IllegalStateException(x); }
        if (spare.length() > 0) e.putString("spare", spare.toString());
        boolean ok = e.commit(); Widgets.refresh(c); return ok;
    }

    // The two private files
    static File file(Context c, String name) { return new File(c.getApplicationContext().getFilesDir(), name); }
    static boolean write(File f, String s) {
        AtomicFile a = new AtomicFile(f); FileOutputStream o = null;
        try { o = a.startWrite(); o.write(s.getBytes(StandardCharsets.UTF_8)); a.finishWrite(o); return true; } catch (IOException e) { if (o != null) a.failWrite(o); return false; }
    }
    /** The checked content of a private file, or null. */
    static Data own(Context c, String name) { File f = file(c, name); if (!f.exists()) return null; try { return read(text(new FileInputStream(f))); } catch (IOException e) { return null; } catch (Check.Fault e) { return null; } }
    /** Once a day, and never over a good copy when there is nothing to save. */
    static void daily(Context c) {
        File f = file(c, "safe.json"); if (Store.p(c).getAll().isEmpty() || f.exists() && Now.day(f.lastModified()).equals(Now.today())) return;
        write(f, build(c, true));
    }
    /** Android starts with empty settings if it cannot read the saved file. Then the daily copy is offered to the person, as "undo". */
    static void rescue(Context c) {
        File f = file(c, "safe.json"), u = file(c, "undo.json");
        if (f.exists() && Store.p(c).getAll().isEmpty()) { if (!u.exists()) f.renameTo(u); else if (f.lastModified() > u.lastModified()) { u.delete(); f.renameTo(u); } }
    }

    // The file that the person chose
    static String text(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] x = new byte[16384];
            for (int n; (n = in.read(x)) > 0; ) { b.write(x, 0, n); if (b.size() > MOST) throw new Check.Fault("too big"); }
            String s = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(b.toByteArray())).toString();
            return s.startsWith("\uFEFF") ? s.substring(1) : s;
        } catch (CharacterCodingException e) { throw new Check.Fault("not text"); } finally { in.close(); }
    }
    static Data load(Context c, Uri u) throws IOException { InputStream in = c.getContentResolver().openInputStream(u); if (in == null) throw new IOException("no file"); return read(text(in)); }
    /** Writes the copy and reads it again: only a file that is really there counts as saved. */
    static void store(Context c, Uri u, String s) throws IOException {
        OutputStream o; try { o = c.getContentResolver().openOutputStream(u, "wt"); } catch (IllegalArgumentException e) { o = c.getContentResolver().openOutputStream(u); } catch (UnsupportedOperationException e) { o = c.getContentResolver().openOutputStream(u); }
        if (o == null) throw new IOException("no file");
        try { o.write(s.getBytes(StandardCharsets.UTF_8)); } finally { o.close(); }
        InputStream in = c.getContentResolver().openInputStream(u); if (in == null) throw new IOException("no file");
        if (!text(in).equals(s)) throw new IOException("the file is not complete"); read(s);
    }
}
