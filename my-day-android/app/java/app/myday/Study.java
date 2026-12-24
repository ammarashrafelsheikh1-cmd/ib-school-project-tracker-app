package app.myday;

import android.content.Context;
import java.time.*;
import java.util.*;
import org.json.*;

/** The study timer: one subject at a time, and the list of finished sessions. Times are saved as moments of the wall clock, so nothing has to keep running. */
final class Study {
    static final class Session { long id, from, to; String s; }
    /** The running session. "since" is worked out again at each call. */
    static final class Run { String s; long since; }
    /** Time per subject. */
    static final class Sum {
        final Map<String, long[]> by = new HashMap<String, long[]>(); long today, week;
        long today(String s) { long[] x = by.get(s); return x == null ? 0 : x[0]; }
        long week(String s) { long[] x = by.get(s); return x == null ? 0 : x[1]; }
    }
    /** Shorter than this is a wrong tap and is not saved. */
    static final long LEAST = 5000;

    /**
     * How long it has run comes from the time since the device started, because that is right even if someone sets the clock.
     * After a restart that count begins again, and the saved wall clock time takes over.
     */
    static Run run(Context c) {
        JSONObject o = Store.map(c, "run"); if (o.length() == 0) return null;
        Run r = new Run(); r.s = o.optString("s"); long now = Now.ms(), up = Now.up() - o.optLong("el"); int boot = Now.boot(c);
        r.since = Math.min(now, boot != 0 && boot == o.optInt("boot") && up >= 0 ? now - up : o.optLong("at"));
        return r;
    }
    static void start(Context c, String s) {
        Run r = run(c); if (r != null && r.s.equals(s)) return;
        boolean known = false; for (Plan.Subject x : Plan.all(c)) if (x.id.equals(s)) known = true;
        if (!known) return;
        try {
            String run = new JSONObject().put("s", s).put("at", Now.ms()).put("el", Now.up()).put("boot", Now.boot(c)).toString();
            if (r == null) Store.save(c, "run", run); else Store.save(c, "sess", with(c, r), "run", run);
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    /** Stops the timer if it runs for this subject (null: for any), so that a second tap on an old widget does no harm. Returns the saved session, or null. */
    static Session stop(Context c, String s) {
        Run r = run(c); if (r == null || s != null && !r.s.equals(s)) return null;
        if (Now.ms() - r.since < LEAST) { Store.save(c, "run", null); return null; }
        Store.save(c, "sess", with(c, r), "run", null);
        Session n = null; for (Session x : sessions(c)) if (n == null || x.id > n.id) n = x; return n;
    }
    /** The sessions and the running one, as if it stopped now. */
    static String with(Context c, Run r) {
        JSONArray a = Store.listToEdit(c, "sess"); long now = Now.ms();
        if (r != null && now - r.since >= LEAST) a.put(json(next(a), r.s, r.since, now));
        return a.toString();
    }
    private static long next(JSONArray a) { long id = Now.ms(); for (int i = 0; i < a.length(); i++) id = Math.max(id, a.optJSONObject(i).optLong("id") + 1); return id; }
    private static JSONObject json(long id, String s, long from, long to) { try { return new JSONObject().put("id", id).put("s", s).put("a", from).put("b", to); } catch (JSONException e) { throw new IllegalStateException(e); } }

    private static Object[] seen = {null, null};
    /** All finished sessions, the newest first. */
    @SuppressWarnings("unchecked") static List<Session> sessions(Context c) {
        JSONArray a = Store.list(c, "sess"); Object[] had = seen; if (had[0] == a) return (List<Session>) had[1];
        List<Session> out = new ArrayList<Session>(a.length());
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); Session s = new Session(); s.id = o.optLong("id"); s.s = o.optString("s"); s.from = o.optLong("a"); s.to = o.optLong("b"); out.add(s); }
        Collections.sort(out, new Comparator<Session>() { @Override public int compare(Session x, Session y) { return Long.compare(y.from, x.from); } });
        out = Collections.unmodifiableList(out); seen = new Object[]{a, out};
        return out;
    }
    /** Saves a corrected session; id 0 adds a new one. */
    static void put(Context c, long id, String s, long from, long to) {
        JSONArray a = Store.listToEdit(c, "sess"), b = new JSONArray(); boolean found = false;
        for (int i = 0; i < a.length(); i++) if (a.optJSONObject(i).optLong("id") == id) { b.put(json(id, s, from, to)); found = true; } else b.put(a.optJSONObject(i));
        if (!found) b.put(json(next(a), s, from, to));
        Store.save(c, "sess", b.toString());
    }
    static void remove(Context c, long id) {
        JSONArray a = Store.listToEdit(c, "sess"), b = new JSONArray();
        for (int i = 0; i < a.length(); i++) if (a.optJSONObject(i).optLong("id") != id) b.put(a.optJSONObject(i));
        Store.save(c, "sess", b.toString());
    }

    /** The plan's week goes from Friday to Thursday. */
    static LocalDate week(LocalDate d) { return d.minusDays((d.getDayOfWeek().getValue() + 2) % 7); }
    /** Time per subject on a day and in its week, with the running session. A session over midnight counts on both days, each for its part. */
    static Sum sum(Context c, LocalDate day) {
        Sum out = new Sum(); long d0 = Now.start(day), d1 = Now.start(day.plusDays(1)), w0 = Now.start(week(day)), w1 = Now.start(week(day).plusDays(7));
        for (Session s : sessions(c)) add(out, s.s, s.from, s.to, d0, d1, w0, w1);
        Run r = run(c); if (r != null) add(out, r.s, r.since, Now.ms(), d0, d1, w0, w1);
        return out;
    }
    private static void add(Sum out, String s, long a, long b, long d0, long d1, long w0, long w1) {
        long d = Math.max(0, Math.min(b, d1) - Math.max(a, d0)), w = Math.max(0, Math.min(b, w1) - Math.max(a, w0)); if (w == 0 && d == 0) return;
        long[] x = out.by.get(s); if (x == null) out.by.put(s, x = new long[2]);
        x[0] += d; x[1] += w; out.today += d; out.week += w;
    }
    /** Time on each of some days, from the first one on. */
    static long[] days(Context c, LocalDate first, int n) {
        long[] edge = new long[n + 1], out = new long[n]; for (int i = 0; i <= n; i++) edge[i] = Now.start(first.plusDays(i));
        for (Session s : sessions(c)) if (s.to > edge[0]) for (int i = 0; i < n; i++) out[i] += Math.max(0, Math.min(s.to, edge[i + 1]) - Math.max(s.from, edge[i]));
        Run r = run(c); if (r != null) for (int i = 0; i < n; i++) out[i] += Math.max(0, Math.min(Now.ms(), edge[i + 1]) - Math.max(r.since, edge[i]));
        return out;
    }

    // The break timer. Nothing about it is saved: it follows from the running session or the last one.
    static final class Rest { String says = ""; boolean over; /** When the words change next; 0 for never. */ long next; }
    static Rest rest(Context c) {
        Rest x = new Rest(); long focus = Opt.focus(c) * 60000L, now = Now.ms(); if (focus == 0) return x; Run r = run(c);
        if (r != null) { long at = Math.max(r.since, r.since + focus - before(c, r.since, 0)); x.over = now >= at; if (x.over) x.says = "Time for a break of " + Plan.hours(Opt.rest(c)); else { x.says = "Break at " + clock(at); x.next = at; } return x; }
        if (sessions(c).isEmpty()) return x; Session s = sessions(c).get(0); long end = s.to + Opt.rest(c) * 60000L;
        if (s.to - s.from + before(c, s.from, 1) >= focus && now < end && now >= s.to) { x.says = "Break until " + clock(end); x.next = end; }
        return x;
    }
    /** Study time just before a session, back to the last pause that was as long as a break. So a change of subject is not a break. */
    private static long before(Context c, long from, int i) {
        long sum = 0, gap = Opt.rest(c) * 60000L; List<Session> l = sessions(c);
        for (; i < l.size(); i++) { Session s = l.get(i); if (s.to > from || from - s.to >= gap) break; sum += s.to - s.from; from = s.from; }
        return sum;
    }
    static String clock(long ms) { return TimerCard.hm(Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault())); }
    static String time(long ms) { return Plan.hours((int) (ms / 60000)); }

    /** The timer's list: the subjects in use, then Other. A subject that was taken off stays while it runs or has time this week. */
    static List<Plan.Subject> shown(Context c, Sum sum) {
        List<Plan.Subject> out = new ArrayList<Plan.Subject>(); Run r = run(c);
        for (Plan.Subject s : Plan.all(c)) if (!s.off && (Opt.reading(c) || !s.id.equals("read")) || sum.week(s.id) > 0 || r != null && r.s.equals(s.id)) out.add(s);
        return out;
    }
    static int planned(List<Plan.Item> p, String s) { for (Plan.Item i : p) if (i.id.equals(s)) return i.minutes; return 0; }
    /** "25 min of 3 h", or "25 min today" for a subject that is not in today's plan. */
    static String today(long ms, int planned) { return planned > 0 ? time(ms) + " of " + Plan.hours(planned) : time(ms) + " today"; }
}
