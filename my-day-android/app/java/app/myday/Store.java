package app.myday;

import android.content.*;
import android.widget.Toast;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.json.*;

/** Everything the person saves, as JSON in the app's private preferences. */
final class Store {
    static final class Row {
        String key, title, full, detail, color, day, due = ""; boolean done, own;
    }
    static final class Prog { String id, title, unit; int n, of; }

    static SharedPreferences p(Context c) { return c.getApplicationContext().getSharedPreferences("day", Context.MODE_PRIVATE); }

    // Reading. The checked JSON is kept in memory until its text changes, so that drawing many rows reads it once. Nobody may change what map() and list() return.
    private static final Map<String, Object[]> CACHE = new HashMap<String, Object[]>();
    /** The saved text of a key; a value that is no text at all (a damaged file) comes back as something that cannot be read. */
    static String raw(Context c, String k) { try { return p(c).getString(k, null); } catch (ClassCastException e) { return "?" + p(c).getAll().get(k); } }
    private static Object get(Context c, String k) {
        String t = raw(c, k); if (t == null) return Check.empty(k);
        synchronized (CACHE) { Object[] x = CACHE.get(k); if (x != null && t.equals(x[0])) return x[1]; }
        Object v = new Check(false).read(k, t);
        synchronized (CACHE) { CACHE.put(k, new Object[]{t, v}); }
        return v;
    }
    static JSONObject map(Context c, String k) { return (JSONObject) get(c, k); }
    static JSONArray list(Context c, String k) { return (JSONArray) get(c, k); }
    /** The same, but a copy of your own to change and save. */
    static JSONObject mapToEdit(Context c, String k) { return (JSONObject) new Check(false).read(k, raw(c, k)); }
    static JSONArray listToEdit(Context c, String k) { return (JSONArray) new Check(false).read(k, raw(c, k)); }

    /**
     * Saves keys and values together, all or nothing, and waits for the disk: a tick must be there even if the system stops the app right after it.
     * What could not be read is never lost: its text moves to "bad.<key>" before the new value takes its place. A null value removes a key.
     */
    static boolean save(Context c, String... kv) {
        Copy.rescue(c);
        SharedPreferences.Editor e = p(c).edit();
        for (int i = 0; i < kv.length; i += 2) { keepBad(c, kv[i], e); if (kv[i + 1] == null) e.remove(kv[i]); else e.putString(kv[i], kv[i + 1]); }
        boolean ok = e.commit();
        if (!ok) Toast.makeText(c.getApplicationContext(), "Could not save. Is the storage full?", Toast.LENGTH_LONG).show();
        String[] keys = new String[kv.length / 2]; for (int i = 0; i < keys.length; i++) keys[i] = kv[2 * i];
        Widgets.changed(c, keys);
        return ok;
    }
    private static boolean keepBad(Context c, String k, SharedPreferences.Editor e) {
        if (!Check.known(k)) return false;
        String t = raw(c, k); if (t == null) return false;
        synchronized (CACHE) { Object[] x = CACHE.get("ok " + k); if (x != null && t.equals(x[0])) return false; }
        Check x = new Check(false); x.read(k, t); if (!x.bad) { synchronized (CACHE) { CACHE.put("ok " + k, new Object[]{t}); } return false; }
        String to = "bad." + k; while (p(c).contains(to)) to += "+"; // an earlier damaged part stays too
        e.putString(to, t); return true;
    }
    /** Moves damaged parts aside. True if there is one that the person has not been told about. */
    static boolean mend(Context c) {
        SharedPreferences.Editor e = p(c).edit(); boolean any = false;
        for (String k : Check.KEYS) if (keepBad(c, k, e)) { e.putString(k, new Check(false).read(k, raw(c, k)).toString()); any = true; }
        if (any) e.remove("badseen").commit();
        if (p(c).contains("badseen")) return false;
        for (String k : p(c).getAll().keySet()) if (k.startsWith("bad.")) return true;
        return false;
    }

    static String date(LocalDate d, String pattern) { return d.format(DateTimeFormatter.ofPattern(pattern, Locale.UK)); }
    /** A home screen refuses a widget with very long texts. */
    static String cut(String s) { return s.length() > 300 ? s.substring(0, 299) + "…" : s; }

    /** The plan of a day and the person's own tasks. An open task from an earlier day stays on today's list. */
    static List<Row> rows(Context c, LocalDate day) {
        List<Row> out = new ArrayList<Row>();
        JSONObject on = map(c, "ticks").optJSONObject(day.toString());
        for (Plan.Item i : Plan.of(c, day)) {
            Row r = new Row(); r.key = i.id; r.color = Plan.color(c, i.id); r.full = i.title; r.title = cut(i.title) + " ·\u00a0" + Plan.hours(i.minutes); r.detail = cut(i.detail); r.done = on != null && on.has(i.id);
            out.add(r);
        }
        boolean now = day.equals(Now.today()); String d = day.toString(); List<Row> own = new ArrayList<Row>();
        JSONArray a = list(c, "tasks");
        for (int i = 0; i < a.length(); i++) {
            JSONObject t = a.optJSONObject(i); boolean rep = t.has("rep");
            String at = t.optString("day"), done = t.optString("done");
            boolean carried = !rep && now && at.compareTo(d) < 0 && (done.isEmpty() || done.equals(d));
            if (rep ? !on(t, day) : !at.equals(d) && !carried) continue;
            Row r = new Row(); r.key = "t" + t.optLong("id"); r.own = true; r.color = t.has("s") ? Plan.color(c, t.optString("s")) : "own"; r.full = t.optString("t"); r.title = cut(r.full); r.done = done(t, day); r.day = at; r.due = t.optString("due");
            r.detail = (r.due.isEmpty() ? "" : due(r.due, r.done)) + (!r.due.isEmpty() && carried ? " · " : "") + (carried ? "from " + date(LocalDate.parse(at), "EEE d MMM") : "") + (rep ? repeats(t) : "");
            if (!r.detail.isEmpty()) r.detail = r.detail.substring(0, 1).toUpperCase(Locale.UK) + r.detail.substring(1);
            own.add(r);
        }
        Collections.sort(own, new Comparator<Row>() { @Override public int compare(Row x, Row y) { return (x.due.isEmpty() ? "9" : x.due).compareTo(y.due.isEmpty() ? "9" : y.due); } }); // with a due date first, the nearest at the top; the others stay in their order
        out.addAll(own); return out;
    }
    /** Does a repeating task come on this day? */
    static boolean on(JSONObject t, LocalDate day) {
        String d = day.toString(); if (d.compareTo(t.optString("day")) < 0 || t.has("until") && d.compareTo(t.optString("until")) > 0) return false;
        JSONArray w = t.optJSONArray("rep"); for (int i = 0; i < w.length(); i++) if (w.optInt(i) == day.getDayOfWeek().getValue()) return true; return false;
    }
    private static boolean done(JSONObject t, LocalDate day) { return t.has("rep") ? t.optJSONObject("on") != null && t.optJSONObject("on").has(day.toString()) : !t.optString("done").isEmpty(); }
    static String repeats(JSONObject t) {
        JSONArray w = t.optJSONArray("rep"); StringBuilder b = new StringBuilder(); if (w.length() == 7) b.append("every day"); else { b.append("every "); for (int i = 0; i < w.length(); i++) b.append(i == 0 ? "" : ", ").append(java.time.DayOfWeek.of(w.optInt(i)).getDisplayName(java.time.format.TextStyle.SHORT, Locale.UK)); }
        return b + (t.has("until") ? " until " + date(LocalDate.parse(t.optString("until")), "d MMM") : "");
    }
    static String due(String day, boolean done) {
        LocalDate d = LocalDate.parse(day); long n = java.time.temporal.ChronoUnit.DAYS.between(Now.today(), d); String on = date(d, d.getYear() == Now.today().getYear() || n < 60 ? "EEE d MMM" : "EEE d MMM yyyy");
        return n < 0 ? (done ? "was due " : "late, was due ") + on : n == 0 ? "due today" : n == 1 ? "due tomorrow" : "due " + on;
    }
    /** Open tasks with a due date, the nearest first; also what is late. */
    static List<Row> coming(Context c) {
        List<Row> out = new ArrayList<Row>(); JSONArray a = list(c, "tasks");
        for (int i = 0; i < a.length(); i++) { JSONObject t = a.optJSONObject(i); if (!t.has("due") || t.has("rep") || !t.optString("done").isEmpty()) continue; Row r = new Row(); r.key = "t" + t.optLong("id"); r.own = true; r.full = t.optString("t"); r.title = cut(r.full); r.due = t.optString("due"); r.day = t.optString("day"); r.color = t.has("s") ? Plan.color(c, t.optString("s")) : "own"; long n = java.time.temporal.ChronoUnit.DAYS.between(Now.today(), LocalDate.parse(r.due)); r.detail = due(r.due, false) + (n > 1 ? " · in " + n + " days" : ""); r.detail = r.detail.substring(0, 1).toUpperCase(Locale.UK) + r.detail.substring(1); out.add(r); }
        Collections.sort(out, new Comparator<Row>() { @Override public int compare(Row x, Row y) { return x.due.compareTo(y.due); } }); return out;
    }
    static int left(List<Row> rows) { int n = 0; for (Row r : rows) if (!r.done) n++; return n; }
    static String leftText(List<Row> rows) { int n = left(rows); return rows.isEmpty() ? "Free day" : n == 0 ? "All done" : n + " left"; }

    static boolean isTask(String key) { return key.matches("t[0-9]+"); }
    private static boolean planned(Context c, LocalDate day, String key) { for (Plan.Item i : Plan.of(c, day)) if (i.id.equals(key)) return true; return false; }
    static void tick(Context c, LocalDate day, String key, boolean on) {
        boolean is; if (isTask(key)) { is = !on; JSONObject t = task(c, key); if (t != null) is = done(t, day); }
        else { JSONObject t = map(c, "ticks").optJSONObject(day.toString()); is = t != null && t.has(key); }
        if (is != on) toggle(c, day, key);
    }
    static void toggle(Context c, LocalDate day, String key) {
        try {
            if (isTask(key)) {
                JSONArray a = listToEdit(c, "tasks"); boolean found = false;
                LocalDate now = Now.today();
                for (int i = 0; i < a.length(); i++) {
                    JSONObject t = a.getJSONObject(i);
                    if (!key.equals("t" + t.optLong("id"))) continue;
                    if (t.has("rep")) { JSONObject x = t.getJSONObject("on"); String d = day.toString(); if (x.has(d)) x.remove(d); else if (on(t, day)) x.put(d, 1); else return; found = true; }
                    else { t.put("done", t.optString("done").isEmpty() ? (day.isBefore(now) ? day : now).toString() : ""); found = true; }
                }
                if (found) save(c, "tasks", a.toString());
            } else {
                JSONObject all = mapToEdit(c, "ticks"), on = all.optJSONObject(day.toString());
                if (on == null) on = new JSONObject();
                if (on.has(key)) on.remove(key); else if (planned(c, day, key)) on.put(key, 1); else return;
                all.put(day.toString(), on); save(c, "ticks", all.toString());
            }
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    private static String tidy(String text) { text = text.trim(); return text.length() > Check.TEXT ? text.substring(0, Check.TEXT) : text; }
    static JSONObject task(Context c, String key) { JSONArray a = list(c, "tasks"); for (int i = 0; i < a.length(); i++) if (key.equals("t" + a.optJSONObject(i).optLong("id"))) return a.optJSONObject(i); return null; }
    static void addTask(Context c, LocalDate day, String text) { try { saveTask(c, new JSONObject().put("t", text).put("day", day.toString()).put("done", "")); } catch (JSONException e) { throw new IllegalStateException(e); } }
    /** Saves a new task, or one with the "id" of an old task in its place. A task with no words is not saved. */
    static void saveTask(Context c, JSONObject n) {
        try {
            n.put("t", tidy(n.optString("t"))); if (n.optString("t").isEmpty()) return;
            JSONArray a = listToEdit(c, "tasks"); long id = Now.ms(); boolean found = false;
            for (int i = 0; i < a.length(); i++) { long x = a.getJSONObject(i).optLong("id"); id = Math.max(id, x + 1); if (n.has("id") && n.optLong("id") == x) { a.put(i, n); found = true; } }
            if (!found) a.put(n.put("id", id)); save(c, "tasks", new Check(false).value("tasks", a).toString());
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    static void removeTask(Context c, String key) {
        JSONArray a = listToEdit(c, "tasks"), b = new JSONArray();
        for (int i = 0; i < a.length(); i++) if (!key.equals("t" + a.optJSONObject(i).optLong("id"))) b.put(a.optJSONObject(i));
        save(c, "tasks", b.toString());
    }

    private static final String PROG = "[{\"id\":\"mech\",\"t\":\"Mechanics booklet\",\"n\":30,\"of\":136,\"w\":\"page\"},{\"id\":\"math\",\"t\":\"Math\",\"n\":2,\"of\":11,\"w\":\"chapter\"}]";
    static List<Prog> progress(Context c) {
        List<Prog> out = new ArrayList<Prog>(); JSONArray a = raw(c, "prog") == null ? (JSONArray) new Check(false).read("prog", PROG) : list(c, "prog");
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); Prog p = new Prog(); p.id = o.optString("id"); p.title = o.optString("t"); p.unit = o.optString("w"); p.n = o.optInt("n"); p.of = Math.max(1, o.optInt("of", 1)); out.add(p); }
        return out;
    }
    static void saveProgress(Context c, List<Prog> l) {
        try { JSONArray a = new JSONArray(); for (Prog p : l) a.put(new JSONObject().put("id", p.id).put("t", p.title).put("n", p.n).put("of", p.of).put("w", p.unit)); save(c, "prog", a.toString()); }
        catch (JSONException e) { throw new IllegalStateException(e); }
    }
    static void setProgress(Context c, String id, int n, boolean by) {
        List<Prog> l = progress(c); boolean found = false;
        for (Prog p : l) if (p.id.equals(id)) { p.n = (int) Math.max(0, Math.min(p.of, by ? (long) p.n + n : n)); found = true; }
        if (found) saveProgress(c, l);
    }

    static String countName(Context c, int id) { String s = raw(c, "cn" + id); return s == null ? "Break ends" : s; }
    static LocalDate countDay(Context c, int id) { LocalDate d = Check.dayOr(raw(c, "cd" + id)); return d == null ? LocalDate.of(2027, 1, 3) : d; }
    static void setCount(Context c, int id, String name, LocalDate day) { save(c, "cn" + id, name.length() > Check.NAME ? name.substring(0, Check.NAME) : name, "cd" + id, day.toString()); }
    /** A removed countdown waits too: someone who removes a stuck widget and adds it again finds the name and the date. */
    static void dropCount(Context c, int id) {
        if (raw(c, "cd" + id) == null) return; JSONArray a = new JSONArray();
        try { a.put(new JSONObject().put("n", countName(c, id)).put("d", countDay(c, id).toString())); if (raw(c, "spare") != null) { JSONArray b = new JSONArray(raw(c, "spare")); for (int i = 0; i < Math.min(9, b.length()); i++) a.put(b.get(i)); } } catch (JSONException e) { /* the old ones cannot be read */ }
        p(c).edit().remove("cn" + id).remove("cd" + id).putString("spare", a.toString()).commit();
    }
    /** After the system moved the app to a new device, the widgets have new numbers. */
    static void moveCounts(Context c, int[] old, int[] now) {
        SharedPreferences.Editor e = p(c).edit(); Map<String, String> v = new LinkedHashMap<String, String>();
        for (int i = 0; i < Math.min(old.length, now.length); i++) for (String k : new String[]{"cn", "cd"}) { v.put(k + now[i], raw(c, k + old[i])); if (!v.containsKey(k + old[i])) v.put(k + old[i], null); }
        for (Map.Entry<String, String> x : v.entrySet()) if (x.getValue() == null) e.remove(x.getKey()); else e.putString(x.getKey(), x.getValue());
        e.commit();
    }
    /** A countdown from a restored copy waits for its widget: a new countdown widget takes it. */
    static void takeSpare(Context c, int id) {
        if (raw(c, "cd" + id) != null || raw(c, "spare") == null) return;
        JSONArray a; try { a = new JSONArray(raw(c, "spare")); } catch (JSONException e) { return; }
        JSONObject o = a.optJSONObject(0); if (o == null) return; a.remove(0);
        LocalDate d = Check.dayOr(o.optString("d")); if (d != null) save(c, "cn" + id, o.optString("n"), "cd" + id, d.toString(), "spare", a.length() == 0 ? null : a.toString());
    }

    static String notes(Context c) { String s = raw(c, "notes"); return s == null ? "" : s; }
    static void setNotes(Context c, String s) { if (s.length() > Check.NOTES) s = s.substring(0, Check.NOTES); if (!s.equals(notes(c))) save(c, "notes", s); }
}
