package app.myday;

import java.time.LocalDate;
import java.util.*;
import org.json.*;

/**
 * Reads the saved JSON, and the JSON of a copy, without trust. Every value is rebuilt from the fields that we know, with their type, size and range checked.
 * Strict (a file to restore): the first fault stops the whole reading. Not strict (our own saved data): a faulty part is left out and "bad" is set.
 */
final class Check {
    static final String[] KEYS = {"tasks", "ticks", "prog", "sess", "run", "plans", "days", "subj", "set"};
    static boolean known(String k) { return Arrays.asList(KEYS).contains(k); }
    static final int TEXT = 20000, NAME = 200, NOTES = 1000000;
    private final boolean strict; boolean bad;
    Check(boolean strict) { this.strict = strict; }

    static final class Fault extends IllegalArgumentException { Fault(String s) { super(s); } }
    private void skip(Fault f) { if (strict) throw f; bad = true; }

    static boolean isMap(String k) { return k.equals("ticks") || k.equals("days") || k.equals("run") || k.equals("set"); }
    static Object empty(String k) { return isMap(k) ? new JSONObject() : new JSONArray(); }

    /** The checked value of one saved key. Null text means nothing saved. */
    Object read(String k, String text) {
        if (text == null) return empty(k);
        try { return value(k, parse(text)); } catch (Fault f) { skip(f); return empty(k); }
    }
    static Object parse(String text) {
        int depth = 0; boolean in = false; char last = ' ';
        for (int i = 0; i < text.length(); i++) { // the JSON reader calls itself for each level: a file with a million "[" would crash it
            char x = text.charAt(i);
            if (in) { if (x == '\\') i++; else if (x == '"') in = false; }
            else if (x <= ' ') continue;
            else if ("'#/=;\\".indexOf(x) >= 0) throw new Fault("not JSON"); // the reader of Android also takes other quotes and comments; our copies never have them
            else if (x == '"') { if (" {[,:".indexOf(last) < 0) throw new Fault("not JSON"); in = true; }
            else if (x == '[' || x == '{') { if (++depth > 12) throw new Fault("too deep"); }
            else if (x == ']' || x == '}') depth--;
            last = x;
        }
        try { JSONTokener t = new JSONTokener(text); Object o = t.nextValue(); if (t.nextClean() != 0) throw new Fault("text after the end"); return o; }
        catch (JSONException e) { throw new Fault("not JSON"); } catch (StackOverflowError e) { throw new Fault("too deep"); }
    }
    Object value(String k, Object v) {
        try {
            switch (k) {
                case "tasks": return tasks(v);
                case "prog": return prog(v);
                case "sess": return sessions(v);
                case "plans": return plans(v);
                case "subj": return subjects(v);
                case "ticks": return ticks(v);
                case "days": return days(v);
                case "run": return run(v);
                case "set": return settings(v);
                default: throw new Fault("unknown " + k);
            }
        } catch (JSONException e) { throw new Fault(k); }
    }

    // One reader for each kind of data
    private JSONArray tasks(Object v) throws JSONException {
        JSONArray a = list(v, 20000), out = new JSONArray(); Set<Long> ids = new HashSet<Long>();
        for (int i = 0; i < a.length(); i++) try {
            JSONObject o = map(a.opt(i)); long id = number(o, "id", 1, Long.MAX_VALUE - 1000000); String t = text(o, "t", strict ? TEXT : Integer.MAX_VALUE, false), done = o.has("done") ? text(o, "done", 10, true) : "";
            if (t.length() > TEXT) { t = t.substring(0, TEXT); bad = true; } String day = day(o.opt("day")); if (!done.isEmpty()) day(done); if (!ids.add(id)) throw new Fault("the same task twice");
            JSONObject n = new JSONObject().put("id", id).put("t", t).put("day", day).put("done", done);
            if (o.has("due")) n.put("due", day(o.opt("due"))); if (o.has("s")) n.put("s", subject(o.opt("s")));
            if (o.has("rep")) { // repeats on these weekdays, from "day" to "until"; "on" holds the days that were ticked
                JSONArray r = list(o.opt("rep"), 7), w = new JSONArray(); Set<Integer> had = new TreeSet<Integer>(); for (int j = 0; j < r.length(); j++) { Object d = r.opt(j); if (!(d instanceof Integer) || (Integer) d < 1 || (Integer) d > 7) throw new Fault("a weekday"); had.add((Integer) d); }
                if (had.isEmpty()) throw new Fault("a repeat with no days"); for (int d : had) w.put(d);
                JSONObject on = new JSONObject(); if (o.has("on")) for (Iterator<String> j = map(o.opt("on")).keys(); j.hasNext(); ) on.put(day(j.next()), 1);
                n.put("rep", w).put("on", on).put("done", ""); if (o.has("until")) n.put("until", day(o.opt("until")));
            }
            out.put(n);
        } catch (Fault f) { skip(f); }
        return out;
    }
    private JSONArray prog(Object v) throws JSONException {
        JSONArray a = list(v, 500), out = new JSONArray(); Set<String> ids = new HashSet<String>();
        for (int i = 0; i < a.length(); i++) try {
            JSONObject o = map(a.opt(i)); String id = text(o, "id", NAME, false); if (!ids.add(id)) throw new Fault("the same book twice");
            long of = number(o, "of", 1, Integer.MAX_VALUE), n = number(o, "n", 0, Integer.MAX_VALUE);
            out.put(new JSONObject().put("id", id).put("t", text(o, "t", TEXT, true)).put("n", (int) Math.min(n, of)).put("of", (int) of).put("w", text(o, "w", NAME, true)));
        } catch (Fault f) { skip(f); }
        return out;
    }
    private JSONArray sessions(Object v) throws JSONException {
        JSONArray a = list(v, 100000), out = new JSONArray(); Set<Long> ids = new HashSet<Long>();
        for (int i = 0; i < a.length(); i++) try {
            JSONObject o = map(a.opt(i)); long id = number(o, "id", 1, Long.MAX_VALUE - 1000000), from = time(o, "a"), to = time(o, "b"); String s = subject(o.opt("s"));
            if (to <= from) throw new Fault("a session that ends before it starts"); if (!ids.add(id)) throw new Fault("the same session twice");
            out.put(new JSONObject().put("id", id).put("s", s).put("a", from).put("b", to));
        } catch (Fault f) { skip(f); }
        return out;
    }
    private JSONObject run(Object v) throws JSONException {
        JSONObject o = map(v); if (o.length() == 0) return o;
        return new JSONObject().put("s", subject(o.opt("s"))).put("at", time(o, "at")).put("el", number(o, "el", 0, Long.MAX_VALUE / 4)).put("boot", number(o, "boot", 0, Integer.MAX_VALUE));
    }
    /** The choices of the settings screen. One that is missing has its default (see Opt). */
    private JSONObject settings(Object v) throws JSONException {
        JSONObject o = map(v), out = new JSONObject();
        for (Iterator<String> i = o.keys(); i.hasNext(); ) { String k = i.next(); Object x = o.opt(k); try { switch (k) {
            case "look": if (!"light".equals(x) && !"dark".equals(x)) throw new Fault("a look"); out.put(k, x); break;
            case "color": out.put(k, (int) number(o, k, 0, 3)); break;
            case "big": case "hide": case "noread": if (!(x instanceof Boolean)) throw new Fault("a choice"); out.put(k, x); break;
            case "focus": case "rest": out.put(k, (int) number(o, k, 1, 240)); break;
            case "bell": out.put(k, (int) number(o, k, 0, 1439)); break;
            default: // a setting that we do not know changes nothing
        } } catch (Fault f) { skip(f); } }
        return out;
    }
    private JSONObject ticks(Object v) throws JSONException {
        JSONObject m = map(v), out = new JSONObject();
        for (Iterator<String> i = m.keys(); i.hasNext(); ) { String d = i.next(); try {
            JSONObject on = map(m.opt(d)), ok = new JSONObject(); day(d);
            for (Iterator<String> j = on.keys(); j.hasNext(); ) ok.put(subject(j.next()), 1);
            out.put(d, ok);
        } catch (Fault f) { skip(f); } }
        return out;
    }
    private JSONObject days(Object v) throws JSONException {
        JSONObject m = map(v), out = new JSONObject();
        for (Iterator<String> i = m.keys(); i.hasNext(); ) { String d = i.next(); try { day(d); out.put(d, items(m.opt(d))); } catch (Fault f) { skip(f); } }
        return out;
    }
    /** The subjects of one day: subject, minutes (0 for morning reading: Fajr to sunrise) and what to do. */
    static JSONArray items(Object v) throws JSONException {
        JSONArray a = list(v, 30), out = new JSONArray(); Set<String> had = new HashSet<String>();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = map(a.opt(i)); String s = subject(o.opt("s")); if (!had.add(s)) throw new Fault("the same subject twice on one day");
            out.put(new JSONObject().put("s", s).put("m", (int) number(o, "m", s.equals("read") ? 0 : 1, 1440)).put("d", o.has("d") ? text(o, "d", TEXT, true) : ""));
        }
        return out;
    }
    private JSONArray plans(Object v) throws JSONException {
        JSONArray a = list(v, 2000), out = new JSONArray(); String last = "";
        for (int i = 0; i < a.length(); i++) try {
            JSONObject p = plan(a.opt(i)); if (p.getString("from").compareTo(last) <= 0) throw new Fault("plans out of order");
            last = p.getString("from"); out.put(p);
        } catch (Fault f) { skip(f); }
        return out;
    }
    static JSONObject plan(Object v) throws JSONException {
        JSONObject o = map(v); JSONArray free = new JSONArray(), days = new JSONArray(), f = list(o.opt("free"), 7), d = list(o.opt("days"), 14); Set<Integer> had = new TreeSet<Integer>();
        for (int i = 0; i < f.length(); i++) { Object n = f.opt(i); if (!(n instanceof Integer) || (Integer) n < 1 || (Integer) n > 7) throw new Fault("a free day"); had.add((Integer) n); }
        for (int n : had) free.put(n);
        if (d.length() == 0) throw new Fault("a plan with no days");
        for (int i = 0; i < d.length(); i++) days.put(items(d.opt(i)));
        return new JSONObject().put("from", day(o.opt("from"))).put("free", free).put("first", (int) number(o, "first", 0, d.length() - 1)).put("days", days);
    }
    private JSONArray subjects(Object v) throws JSONException {
        JSONArray a = list(v, 200), out = new JSONArray(); Set<String> ids = new HashSet<String>();
        for (int i = 0; i < a.length(); i++) try {
            JSONObject o = map(a.opt(i)); String id = subject(o.opt("id")); if (!ids.add(id)) throw new Fault("the same subject twice");
            JSONObject s = new JSONObject().put("id", id).put("t", text(o, "t", NAME, false)).put("c", text(o, "c", 20, true)); if (o.has("off")) s.put("off", 1); out.put(s);
        } catch (Fault f) { skip(f); }
        return out;
    }

    // The smallest parts
    static JSONObject map(Object v) { if (!(v instanceof JSONObject)) throw new Fault("a group was expected"); return (JSONObject) v; }
    static JSONArray list(Object v, int max) { if (!(v instanceof JSONArray)) throw new Fault("a list was expected"); if (((JSONArray) v).length() > max) throw new Fault("a list that is too long"); return (JSONArray) v; }
    static String text(JSONObject o, String k, int max, boolean empty) {
        Object v = o.opt(k); if (!(v instanceof String)) throw new Fault("no text for " + k);
        String s = (String) v; if (s.length() > max || !empty && s.trim().isEmpty()) throw new Fault("text of a wrong length"); return s;
    }
    static long number(JSONObject o, String k, long min, long max) {
        Object v = o.opt(k); if (!(v instanceof Integer || v instanceof Long)) throw new Fault("no number for " + k);
        long n = ((Number) v).longValue(); if (n < min || n > max) throw new Fault("a number out of range"); return n;
    }
    private static final long T0 = 946684800000L, T1 = 4102444800000L; // the years 2000 to 2099
    static long time(JSONObject o, String k) { return number(o, k, T0, T1); }
    static String subject(Object v) { if (!(v instanceof String) || !((String) v).matches("(?!t[0-9]+$)[a-z][a-z0-9]{0,30}")) throw new Fault("a subject"); return (String) v; }
    static String day(Object v) {
        if (v instanceof String && ((String) v).length() == 10) try { LocalDate d = LocalDate.parse((String) v); if (d.getYear() >= 2000 && d.getYear() < 2100) return (String) v; } catch (RuntimeException e) { /* told below */ }
        throw new Fault("a date");
    }
    /** A date that came from outside, or null. */
    static LocalDate dayOr(String s) { try { return LocalDate.parse(day(s)); } catch (Fault f) { return null; } }
}
