package app.myday;

import android.content.Context;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.json.*;

/** The study plan. It starts as the rotation of the IB planner, with Thursdays free; the student can change one day, or the usual plan from a date on. */
final class Plan {
    static final class Item {
        final String id, title, detail; final int minutes;
        Item(String id, String title, String detail, int minutes) { this.id = id; this.title = title; this.detail = detail; this.minutes = minutes; }
    }
    static final class Subject {
        final String id, title, color; final boolean off;
        Subject(String id, String title, String color, boolean off) { this.id = id; this.title = title; this.color = color; this.off = off; }
    }
    static final LocalDate START = LocalDate.of(2026, 12, 18);
    static final String OTHER = "other";
    static final String[][] SUBJECTS = {{"read", "Morning reading"}, {"math", "Math"}, {"phys", "Physics"}, {"chem", "Chemistry"}, {"bm", "Business"}};
    private static final Map<String, String[]> DETAIL = new HashMap<String, String[]>();
    private static void d(String day, String big, String small) { DETAIL.put(day, new String[]{big, small}); }
    static {
        d("2026-12-23", "Start chapter 3: polynomials, factor theorem, complex numbers", "Finish 1.5 Growth and evolution");
        d("2026-12-25", "Mechanics booklet, pages 31–58", "S1.1 Matter, S1.2 Nuclear atom, S1.3 Electron configurations");
        d("2026-12-26", "Chapter 4: limits, chain, product and quotient rules", "1.1 Intro, 1.2 Types of business entities");
        d("2026-12-27", "Mechanics booklet, pages 59–86", "S1.4 The mole, S1.5 Ideal gases, S2.1 Ionic model");
        d("2026-12-28", "Chapter 4: tangents, normals, optimisation", "1.3 Business objectives, 1.4 Stakeholders");
        d("2026-12-29", "Mechanics booklet, pages 87–113", "S2.2 Covalent, S2.3 Metallic, S2.4 Materials");
        d("2026-12-30", "Topics 2 to 4, Paper 1 style, no calculator", "Unit 1 questions, key-terms list");
        d("2027-01-01", "Mechanics booklet, pages 114–136, booklet done", "S3.1 Periodic table, R1.1 Enthalpy changes");
        d("2027-01-02", "Topics 2 to 4, Paper 2 style, redo mistakes", "Paper 1 case study, one-page Unit 1 summary");
        d("2027-01-03", "A.4 rigid body booklet, Q1–30, pages 1–34", "R1.2 Energy cycles, R1.3 Combustion");
    }

    /** The plan of a day as the app shows it: without morning reading if the settings say so. */
    static List<Item> of(Context c, LocalDate day) {
        List<Item> all = full(c, day); if (Opt.reading(c)) return all;
        List<Item> out = new ArrayList<Item>(); for (Item i : all) if (!i.id.equals("read")) out.add(i); return out;
    }
    /** The plan of a day, with the student's own changes. */
    private static List<Item> full(Context c, LocalDate day) {
        JSONArray own = Store.map(c, "days").optJSONArray(day.toString());
        if (own != null) return items(c, day, own, null);
        JSONObject p = version(c, day);
        List<Item> first = of(day);
        if (p == null) { List<Item> out = new ArrayList<Item>(); for (Item i : first) out.add(new Item(i.id, title(c, i.id), i.detail, i.minutes)); return out; }
        return free(p, day) ? new ArrayList<Item>() : items(c, day, p.optJSONArray("days").optJSONArray(turn(p, day)), first);
    }
    private static List<Item> items(Context c, LocalDate day, JSONArray a, List<Item> first) {
        List<Item> out = new ArrayList<Item>();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i); String s = o.optString("s"), d = o.optString("d"); int m = o.optInt("m");
            if (first != null && d.isEmpty()) for (Item f : first) if (f.id.equals(s) && !s.equals("read")) d = f.detail; // what the plan already said for this subject on this day
            if (s.equals("read")) { int[] sun = sun(day); if (d.isEmpty()) d = "Fajr " + clock(day, sun[0]) + " to sunrise " + clock(day, sun[1]); if (m == 0) m = sun[1] - sun[0]; }
            out.add(new Item(s, title(c, s), d, m));
        }
        return out;
    }
    /** The usual plan that holds on a day, or null for the one that the app came with. */
    static JSONObject version(Context c, LocalDate day) {
        JSONArray a = Store.list(c, "plans"); String d = day.toString(); JSONObject p = null;
        for (int i = 0; i < a.length(); i++) if (a.optJSONObject(i).optString("from").compareTo(d) <= 0) p = a.optJSONObject(i);
        return p;
    }
    static boolean free(JSONObject p, LocalDate day) { JSONArray f = p.optJSONArray("free"); for (int i = 0; i < f.length(); i++) if (f.optInt(i) == day.getDayOfWeek().getValue()) return true; return false; }
    /** Which of the plan's days it is: they take turns, and a free day does not use up a turn. */
    static int turn(JSONObject p, LocalDate day) {
        LocalDate from = LocalDate.parse(p.optString("from")); long gone = ChronoUnit.DAYS.between(from, day), n = gone / 7 * (7 - p.optJSONArray("free").length());
        for (LocalDate d = from.plusDays(gone / 7 * 7); d.isBefore(day); d = d.plusDays(1)) if (!free(p, d)) n++;
        return (int) ((n + p.optInt("first")) % p.optJSONArray("days").length());
    }
    /** The subjects of one day, to edit: with their texts, and morning reading without its worked out times. */
    static JSONArray edit(Context c, LocalDate day) {
        try {
            JSONArray own = Store.map(c, "days").optJSONArray(day.toString()), out = new JSONArray(); if (own != null) return new JSONArray(own.toString());
            JSONObject p = version(c, day); JSONArray raw = p == null || free(p, day) ? null : p.optJSONArray("days").optJSONArray(turn(p, day));
            for (Item i : full(c, day)) {
                JSONObject o = new JSONObject().put("s", i.id).put("m", i.minutes).put("d", i.detail);
                if (i.id.equals("read")) { o.put("m", 0).put("d", ""); if (raw != null) for (int k = 0; k < raw.length(); k++) if (raw.optJSONObject(k).optString("s").equals("read")) o = new JSONObject(raw.optJSONObject(k).toString()); }
                out.put(o);
            }
            return out;
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    static void saveDay(Context c, LocalDate day, JSONArray items, JSONArray subjects) {
        try { JSONObject all = Store.mapToEdit(c, "days"); if (items == null) all.remove(day.toString()); else all.put(day.toString(), Check.items(items)); save(c, "days", all.toString(), subjects); } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    /** From its date on; the days before keep the plan that they had. */
    static void saveUsual(Context c, JSONObject plan, JSONArray subjects) {
        try {
            plan = Check.plan(plan); JSONArray a = Store.listToEdit(c, "plans"), b = new JSONArray();
            for (int i = 0; i < a.length(); i++) if (a.optJSONObject(i).optString("from").compareTo(plan.optString("from")) < 0) b.put(a.optJSONObject(i));
            b.put(plan); save(c, "plans", b.toString(), subjects);
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    private static void save(Context c, String k, String v, JSONArray subjects) { if (subjects == null) Store.save(c, k, v); else Store.save(c, k, v, "subj", subjects.toString()); }
    /** The newest usual plan, to edit. Its date is today or later, and its turn goes on from the plan that holds now. */
    static JSONObject usual(Context c) {
        try {
            JSONArray a = Store.list(c, "plans"); LocalDate now = Now.today();
            JSONObject p = a.length() > 0 ? new JSONObject(a.optJSONObject(a.length() - 1).toString()) : null;
            if (p == null) {
                p = new JSONObject("{\"free\":[4],\"first\":0,\"days\":[[{\"s\":\"read\",\"m\":0},{\"s\":\"phys\",\"m\":180},{\"s\":\"chem\",\"m\":90}],[{\"s\":\"read\",\"m\":0},{\"s\":\"math\",\"m\":180},{\"s\":\"bm\",\"m\":90}]]}").put("from", START.toString());
            }
            if (LocalDate.parse(p.getString("from")).isBefore(now)) { LocalDate d = now; for (int i = 0; i < 7 && free(p, d); i++) d = d.plusDays(1); p.put("first", turn(p, d)).put("from", now.toString()); }
            return p;
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }

    /** The plan that the app came with. */
    static List<Item> of(LocalDate day) {
        List<Item> out = new ArrayList<Item>();
        if (day.getDayOfWeek() == DayOfWeek.THURSDAY) return out;
        long t = ChronoUnit.DAYS.between(START, day);
        boolean odd = Math.floorMod(t - Math.floorDiv(t, 7L), 2L) == 1;
        String[] s = DETAIL.get(day.toString());
        int[] sun = sun(day);
        out.add(new Item("read", "Morning reading", "Fajr " + clock(day, sun[0]) + " to sunrise " + clock(day, sun[1]), sun[1] - sun[0]));
        out.add(odd ? new Item("math", "Math", s == null ? "" : s[0], 180) : new Item("phys", "Physics", s == null ? "" : s[0], 180));
        out.add(odd ? new Item("bm", "Business", s == null ? "" : s[1], 90) : new Item("chem", "Chemistry", s == null ? "" : s[1], 90));
        return out;
    }
    static String subjects(LocalDate day) { return names(of(day)); }
    static String subjects(Context c, LocalDate day) { return names(of(c, day)); }
    private static String names(List<Item> p) {
        StringBuilder b = new StringBuilder(); for (Item i : p) if (!i.id.equals("read")) b.append(b.length() == 0 ? "" : ", ").append(Store.cut(i.title));
        return p.isEmpty() ? "Free day" : b.length() == 0 ? Store.cut(p.get(0).title) : b.toString();
    }

    /** All subjects, also those that were taken off the list (off), because old sessions still name them. */
    static List<Subject> all(Context c) {
        List<Subject> out = new ArrayList<Subject>(); JSONArray a = Store.list(c, "subj"); Set<String> had = new HashSet<String>();
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); String id = o.optString("id"); if (id.equals(OTHER)) continue; had.add(id); out.add(new Subject(id, o.optString("t"), o.optString("c"), o.has("off"))); }
        for (int i = 0; i < SUBJECTS.length; i++) if (!had.contains(SUBJECTS[i][0])) out.add(Math.min(i, out.size()), new Subject(SUBJECTS[i][0], SUBJECTS[i][1], SUBJECTS[i][0], false));
        out.add(new Subject(OTHER, "Other", "own", false));
        return out;
    }
    static String title(Context c, String id) { for (Subject s : all(c)) if (s.id.equals(id)) return s.title; return "Other"; }
    static String color(Context c, String id) { for (Subject s : all(c)) if (s.id.equals(id)) return s.color; return "own"; }

    /** Fajr (19.5 degrees) and sunrise in Cairo, in minutes of the UTC day. */
    static int[] sun(LocalDate day) {
        double r = Math.PI / 180, lat = 30.0444, lon = 31.2357, n = ChronoUnit.DAYS.between(LocalDate.of(2000, 1, 1), day) - lon / 360;
        double g = (357.529 + .98560028 * n) * r, q = 280.459 + .98564736 * n, l = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, e = 23.439 * r;
        double ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / r / 15, dec = Math.asin(Math.sin(e) * Math.sin(l));
        double noon = 12 - lon / 15 - (((q / 15 - ra) % 24 + 36) % 24 - 12);
        return new int[]{(int) Math.round((noon - hour(19.5, lat, dec)) * 60), (int) Math.round((noon - hour(.833, lat, dec)) * 60)};
    }
    private static double hour(double a, double lat, double dec) {
        double r = Math.PI / 180;
        return Math.acos((-Math.sin(a * r) - Math.sin(lat * r) * Math.sin(dec)) / (Math.cos(lat * r) * Math.cos(dec))) / r / 15;
    }
    private static String clock(LocalDate day, int m) {
        ZonedDateTime z = day.atStartOfDay(ZoneOffset.UTC).plusMinutes(m).withZoneSameInstant(ZoneId.of("Africa/Cairo"));
        return z.getHour() + ":" + (z.getMinute() < 10 ? "0" : "") + z.getMinute();
    }
    static String hours(int m) { return m >= 60 ? m / 60 + "\u00a0h" + (m % 60 > 0 ? "\u00a0" + m % 60 : "") : m + "\u00a0min"; }
}
