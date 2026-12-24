package app.myday;

import android.app.*;
import android.content.DialogInterface;
import android.graphics.Typeface;
import android.os.SystemClock;
import android.view.*;
import android.widget.*;
import java.time.*;
import java.util.*;

/** (A question can stay open while the tablet is turned and the card is built again, so its answers draw a.timer, not this card.) The study timer in the app: start and stop per subject, the time of today and this week, and the list of sessions. */
final class TimerCard {
    private final MainActivity a; final LinearLayout card;
    private final TextView sum, name, rest; private long next; private final LinearLayout now, list; private final Chronometer clock; private final ImageView stop;
    private final Map<String, View> rows = new LinkedHashMap<String, View>();
    private long minute = -1;

    TimerCard(MainActivity a0) {
        a = a0; card = Ui.card(a, R.drawable.card);
        TextView title = Ui.text(a, "Study timer", 18, R.color.ink, true);
        TextView stats = Ui.button(a, "Stats", false, new View.OnClickListener() { @Override public void onClick(View v) { a.startActivity(new android.content.Intent(a, StatsActivity.class)); } });
        TextView list0 = Ui.button(a, "Sessions", false, new View.OnClickListener() { @Override public void onClick(View v) { sessions(); } });
        android.content.res.Configuration k = a.getResources().getConfiguration(); // large text or a narrow screen: the buttons go under the title
        if ((k.screenWidthDp >= 720 ? k.screenWidthDp / 2 : k.screenWidthDp) / k.fontScale >= 340) { LinearLayout h = Ui.box(a, true); h.addView(title, Ui.grow()); h.addView(stats, Ui.gap(a, 6)); h.addView(list0, Ui.gap(a, 6)); card.addView(h); }
        else { card.addView(title); Ui.Flow f = new Ui.Flow(a); f.addView(stats); f.addView(list0); card.addView(f, Ui.wide(a, 6)); }
        sum = Ui.text(a, "", 14, R.color.soft, false); card.addView(sum);
        now = Ui.box(a, true); LinearLayout t = Ui.box(a, false); name = Ui.text(a, "", 15, R.color.ink, true); t.addView(name);
        clock = new Chronometer(a); clock.setTextSize(34); clock.setTextColor(a.getColor(R.color.ink)); clock.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD)); clock.setId(R.id.clock); t.addView(clock); now.addView(t, Ui.grow());
        stop = Ui.icon(a, R.drawable.stop, R.drawable.pill, "Stop", new View.OnClickListener() { @Override public void onClick(View v) { stop(); } }); stop.setId(R.id.stop);
        int p = Ui.dp(a, 11); stop.setPadding(p, p, p, p); now.addView(stop, new LinearLayout.LayoutParams(Ui.dp(a, 48), Ui.dp(a, 48)));
        card.addView(now, Ui.wide(a, 6)); rest = Ui.text(a, "", 16, R.color.ink, true); int q = Ui.dp(a, 12); rest.setPadding(q, q / 2, q, q / 2); card.addView(rest, Ui.wide(a, 6)); list = Ui.box(a, false); card.addView(list, Ui.wide(a, 4));
        clock.setOnChronometerTickListener(new Chronometer.OnChronometerTickListener() { @Override public void onChronometerTick(Chronometer c) { if (Now.ms() / 60000 != minute || next > 0 && Now.ms() >= next) a.newMinute(); } });
    }

    void draw() {
        minute = Now.ms() / 60000; next = 0; LocalDate d = Now.today(); final Study.Run r = Study.run(a); Study.Sum s = Study.sum(a, d); List<Plan.Item> plan = Plan.of(a, d); int all = 0; for (Plan.Item i : plan) all += i.minutes;
        set(sum, Study.today(s.today, all) + (all > 0 ? " today" : "") + "\n" + Study.time(s.week) + " this week, from " + Store.date(Study.week(d), "EEE d MMM"));
        now.setVisibility(r == null ? View.GONE : View.VISIBLE);
        if (r == null) clock.stop();
        else { String t = Plan.title(a, r.s); set(name, t); clock.setBase(SystemClock.elapsedRealtime() - (Now.ms() - r.since)); clock.start(); stop.setContentDescription("Stop " + t); }
        Study.Rest b = Study.rest(a); next = b.next; rest.setVisibility(b.says.isEmpty() ? View.GONE : View.VISIBLE); set(rest, b.says); rest.setBackgroundResource(b.over ? R.drawable.suncard : R.drawable.field); rest.setTextColor(a.getColor(b.over ? R.color.onsun : R.color.ink));
        List<Plan.Subject> want = Study.shown(a, s); List<String> ids = new ArrayList<String>(); for (Plan.Subject x : want) ids.add(x.id);
        if (!ids.equals(new ArrayList<String>(rows.keySet()))) { list.removeAllViews(); rows.clear(); for (String x : ids) { View v = a.getLayoutInflater().inflate(R.layout.row_timer, list, false); v.setBackground(null); rows.put(x, v); list.addView(v); } }
        for (final Plan.Subject x : want) {
            View v = rows.get(x.id); final boolean on = r != null && r.s.equals(x.id);
            set((TextView) v.findViewById(R.id.t), x.title); set((TextView) v.findViewById(R.id.d), Study.today(s.today(x.id), Study.planned(plan, x.id)) + (s.week(x.id) > 0 ? " · " + Study.time(s.week(x.id)) + " this week" : ""));
            ((ImageView) v.findViewById(R.id.bar)).setImageResource(Widgets.bar(x.color));
            ImageView go = v.findViewById(R.id.go); go.setImageResource(on ? R.drawable.stop_ink : R.drawable.play_ink); go.setContentDescription((on ? "Stop " : "Start ") + x.title);
            go.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View w) { if (on) stop(); else { Study.start(a, x.id); draw(); a.drawn(); } } });
        }
    }
    static void set(TextView t, String s) { if (!s.contentEquals(t.getText())) t.setText(s); }
    /** Is there a break that ends by the clock, with no timer that ticks? */
    boolean resting() { return next > 0; }
    void pause() { clock.stop(); }

    private void stop() {
        Study.Session s = Study.stop(a, null); draw(); a.drawn();
        if (s != null && s.to - s.from >= 4 * 3600000L) edit(s, "That was " + Study.time(s.to - s.from) + ". Is it right?");
    }

    void sessions() {
        final List<Study.Session> all = Study.sessions(a); AlertDialog.Builder b = new AlertDialog.Builder(a).setTitle("Sessions").setPositiveButton("Close", null)
            .setNeutralButton("Add time", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { edit(null, "Add time"); } });
        if (all.isEmpty()) b.setMessage("No sessions yet. Tap the play button of a subject to start. If you forgot to start it, tap Add time.");
        else {
            final Map<String, String> names = new HashMap<String, String>(); for (Plan.Subject s : Plan.all(a)) names.put(s.id, s.title);
            b.setAdapter(new BaseAdapter() {
                @Override public int getCount() { return all.size(); }
                @Override public Object getItem(int i) { return all.get(i); }
                @Override public long getItemId(int i) { return i; }
                @Override public View getView(int i, View old, ViewGroup g) {
                    LinearLayout l = (LinearLayout) old;
                    if (l == null) { l = Ui.box(a, false); int p = Ui.dp(a, 24), q = Ui.dp(a, 9); l.setPadding(p, q, p, q); l.addView(Ui.text(a, "", 16, R.color.ink, true)); l.addView(Ui.text(a, "", 14, R.color.soft, false)); }
                    Study.Session s = all.get(i); String n = names.get(s.s); ((TextView) l.getChildAt(0)).setText((n == null ? "Other" : n) + " · " + Study.time(s.to - s.from)); ((TextView) l.getChildAt(1)).setText(when(s)); return l;
                }
            }, new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int i) { edit(all.get(i), "Correct this session"); } });
        }
        b.show();
    }
    private static ZonedDateTime at(long ms) { return Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()); }
    static String when(Study.Session s) {
        ZonedDateTime x = at(s.from), y = at(s.to); String d = Store.date(x.toLocalDate(), x.getYear() == Now.today().getYear() ? "EEE d MMM" : "EEE d MMM yyyy");
        return d + ", " + hm(x) + " to " + (y.toLocalDate().equals(x.toLocalDate()) ? "" : Store.date(y.toLocalDate(), "EEE d MMM") + ", ") + hm(y);
    }
    static String hm(ZonedDateTime z) { return String.format(Locale.UK, "%d:%02d", z.getHour(), z.getMinute()); }

    /** Correct or delete a session, or add one by hand (s is null). */
    void edit(final Study.Session s, String title) {
        final List<Plan.Subject> subj = new ArrayList<Plan.Subject>(); for (Plan.Subject x : Plan.all(a)) if (!x.off || s != null && x.id.equals(s.s)) subj.add(x);
        final int[] pick = {s == null ? 0 : subj.size() - 1}; if (s != null) for (int i = 0; i < subj.size(); i++) if (subj.get(i).id.equals(s.s)) pick[0] = i;
        final ZonedDateTime[] from = {s == null ? at(Now.ms() - 3600000).withSecond(0).withNano(0) : at(s.from)}; final long old = s == null ? 3600000 : s.to - s.from;
        LinearLayout l = Ui.box(a, false); int p = Ui.dp(a, 20); l.setPadding(p, p, p, p); final TextView[] b = new TextView[3];
        final Runnable show = new Runnable() { @Override public void run() { b[0].setText(subj.get(pick[0]).title); b[1].setText(Store.date(from[0].toLocalDate(), "EEE d MMM yyyy")); b[2].setText("From " + hm(from[0])); } };
        b[0] = Ui.button(a, "", false, new View.OnClickListener() { @Override public void onClick(View v) {
            CharSequence[] n = new CharSequence[subj.size()]; for (int i = 0; i < n.length; i++) n[i] = subj.get(i).title;
            new AlertDialog.Builder(a).setTitle("Subject").setItems(n, new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int i) { pick[0] = i; show.run(); } }).show(); } });
        b[1] = Ui.button(a, "", false, new View.OnClickListener() { @Override public void onClick(View v) {
            Ui.date(a, from[0].toLocalDate(), null, new Ui.Day() { @Override public void on(LocalDate d) { from[0] = from[0].with(d); show.run(); } }); } });
        b[2] = Ui.button(a, "", false, new View.OnClickListener() { @Override public void onClick(View v) {
            new TimePickerDialog(a, new TimePickerDialog.OnTimeSetListener() { @Override public void onTimeSet(TimePicker w, int h, int m) { from[0] = from[0].withHour(h).withMinute(m).withSecond(0).withNano(0); show.run(); } }, from[0].getHour(), from[0].getMinute(), true).show(); } });
        l.addView(b[0], Ui.wide(a, 0)); l.addView(b[1], Ui.wide(a, 8)); l.addView(b[2], Ui.wide(a, 8)); show.run();
        l.addView(Ui.text(a, "How many minutes?", 14, R.color.soft, false), Ui.wide(a, 14)); final EditText min = Ui.field(a, "Minutes", true); min.setId(R.id.num); final String m0 = String.valueOf(old / 60000); min.setText(m0); l.addView(min, Ui.wide(a, 4));
        ScrollView sc = new ScrollView(a); sc.addView(l);
        AlertDialog.Builder d = new AlertDialog.Builder(a).setTitle(title).setView(sc).setNegativeButton("Cancel", null).setPositiveButton("Save", null);
        if (s != null) d.setNeutralButton("Delete", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface x, int w) {
            a.ask("Delete this session?", Plan.title(a, s.s) + ", " + when(s), "Delete", new Runnable() { @Override public void run() { Study.remove(a, s.id); a.timer.draw(); a.drawn(); } }); } });
        final AlertDialog dlg = d.show(); dlg.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) {
            // Minutes that were not touched keep their seconds
            boolean same = min.getText().toString().trim().equals(m0) && s != null; long ms = same ? old : MainActivity.num(min) * 60000L, f = from[0].toInstant().toEpochMilli();
            if (!same && (ms < 60000 || ms > 24 * 3600000L)) { min.setError("Between 1 and 1440 minutes"); min.requestFocus(); return; }
            if (f + ms > Now.ms() + 60000) { min.setError("This ends later than now"); min.requestFocus(); return; }
            Study.put(a, s == null ? 0 : s.id, subj.get(pick[0]).id, f, f + ms); dlg.dismiss(); a.timer.draw(); a.drawn(); } });
    }
}
