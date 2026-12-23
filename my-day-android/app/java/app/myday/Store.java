package app.myday;

import android.content.*;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.json.*;

/** Everything the person saves, as JSON in the app's private preferences. */
final class Store {
    static final class Row {
        String key, title, detail, color; boolean done, own;
    }
    static final class Prog { String id, title, unit; int n, of; }

    private static SharedPreferences p(Context c) { return c.getApplicationContext().getSharedPreferences("day", Context.MODE_PRIVATE); }
    private static JSONObject obj(Context c, String k) { try { return new JSONObject(p(c).getString(k, "{}")); } catch (JSONException e) { return new JSONObject(); } }
    private static JSONArray arr(Context c, String k, String or) { try { return new JSONArray(p(c).getString(k, or)); } catch (JSONException e) { return new JSONArray(); } }
    private static void put(Context c, String k, Object v) { p(c).edit().putString(k, v.toString()).apply(); Widgets.refresh(c); }

    static String date(LocalDate d, String pattern) { return d.format(DateTimeFormatter.ofPattern(pattern, Locale.UK)); }

    /** The plan of a day and the person's own tasks. An open task from an earlier day stays on today's list. */
    static List<Row> rows(Context c, LocalDate day) {
        List<Row> out = new ArrayList<Row>();
        JSONObject on = obj(c, "ticks").optJSONObject(day.toString());
        for (Plan.Item i : Plan.of(day)) {
            Row r = new Row(); r.key = i.id; r.color = i.id; r.title = i.title + " · " + Plan.hours(i.minutes); r.detail = i.detail; r.done = on != null && on.has(i.id);
            out.add(r);
        }
        boolean now = day.equals(LocalDate.now());
        String d = day.toString();
        JSONArray a = arr(c, "tasks", "[]");
        for (int i = 0; i < a.length(); i++) {
            JSONObject t = a.optJSONObject(i); if (t == null) continue;
            String at = t.optString("day"), done = t.optString("done");
            boolean carried = now && at.compareTo(d) < 0 && (done.isEmpty() || done.equals(d));
            if (!at.equals(d) && !carried) continue;
            Row r = new Row(); r.key = "t" + t.optLong("id"); r.own = true; r.color = "own"; r.title = t.optString("t"); r.done = !done.isEmpty();
            r.detail = carried ? "From " + date(LocalDate.parse(at), "EEE d MMM") : "";
            out.add(r);
        }
        return out;
    }
    static int left(List<Row> rows) { int n = 0; for (Row r : rows) if (!r.done) n++; return n; }
    static String leftText(List<Row> rows) { int n = left(rows); return rows.isEmpty() ? "Free day" : n == 0 ? "All done" : n + " left"; }

    static void toggle(Context c, LocalDate day, String key) {
        try {
            if (key.startsWith("t")) {
                JSONArray a = arr(c, "tasks", "[]");
                LocalDate now = LocalDate.now();
                for (int i = 0; i < a.length(); i++) {
                    JSONObject t = a.getJSONObject(i);
                    if (key.equals("t" + t.optLong("id"))) t.put("done", t.optString("done").isEmpty() ? (day.isBefore(now) ? day : now).toString() : "");
                }
                put(c, "tasks", a);
            } else {
                JSONObject all = obj(c, "ticks"), on = all.optJSONObject(day.toString());
                if (on == null) on = new JSONObject();
                if (on.has(key)) on.remove(key); else on.put(key, 1);
                all.put(day.toString(), on); put(c, "ticks", all);
            }
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    static void addTask(Context c, LocalDate day, String text) {
        text = text.trim(); if (text.isEmpty()) return;
        try {
            JSONArray a = arr(c, "tasks", "[]"); long id = System.currentTimeMillis();
            for (int i = 0; i < a.length(); i++) id = Math.max(id, a.getJSONObject(i).optLong("id") + 1);
            a.put(new JSONObject().put("id", id).put("t", text).put("day", day.toString()).put("done", "")); put(c, "tasks", a);
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    static void removeTask(Context c, String key) {
        JSONArray a = arr(c, "tasks", "[]"), b = new JSONArray();
        for (int i = 0; i < a.length(); i++) if (!key.equals("t" + a.optJSONObject(i).optLong("id"))) b.put(a.optJSONObject(i));
        put(c, "tasks", b);
    }

    private static final String PROG = "[{\"id\":\"mech\",\"t\":\"Mechanics booklet\",\"n\":30,\"of\":136,\"w\":\"page\"},{\"id\":\"math\",\"t\":\"Math\",\"n\":2,\"of\":11,\"w\":\"chapter\"}]";
    static List<Prog> progress(Context c) {
        List<Prog> out = new ArrayList<Prog>(); JSONArray a = arr(c, "prog", PROG);
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); Prog p = new Prog(); p.id = o.optString("id"); p.title = o.optString("t"); p.unit = o.optString("w"); p.n = o.optInt("n"); p.of = Math.max(1, o.optInt("of", 1)); out.add(p); }
        return out;
    }
    static void saveProgress(Context c, List<Prog> l) {
        try { JSONArray a = new JSONArray(); for (Prog p : l) a.put(new JSONObject().put("id", p.id).put("t", p.title).put("n", p.n).put("of", p.of).put("w", p.unit)); put(c, "prog", a); }
        catch (JSONException e) { throw new IllegalStateException(e); }
    }
    static void setProgress(Context c, String id, int n, boolean by) {
        List<Prog> l = progress(c);
        for (Prog p : l) if (p.id.equals(id)) p.n = Math.max(0, Math.min(p.of, by ? p.n + n : n));
        saveProgress(c, l);
    }

    static String countName(Context c, int id) { return p(c).getString("cn" + id, "Break ends"); }
    static LocalDate countDay(Context c, int id) { try { return LocalDate.parse(p(c).getString("cd" + id, "2027-01-03")); } catch (RuntimeException e) { return LocalDate.of(2027, 1, 3); } }
    static void setCount(Context c, int id, String name, LocalDate day) { p(c).edit().putString("cn" + id, name).putString("cd" + id, day.toString()).apply(); Widgets.refresh(c); }
    static void dropCount(Context c, int id) { p(c).edit().remove("cn" + id).remove("cd" + id).apply(); }

    static String notes(Context c) { return p(c).getString("notes", ""); }
    static void setNotes(Context c, String s) { p(c).edit().putString("notes", s).apply(); }
}
