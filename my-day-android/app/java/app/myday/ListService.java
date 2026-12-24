package app.myday;

import android.content.*;
import android.widget.*;
import java.time.LocalDate;
import java.util.*;

/** The rows of the widgets that hold a list. */
public class ListService extends RemoteViewsService {
    @Override public RemoteViewsFactory onGetViewFactory(Intent i) { return new Rows(getApplicationContext(), i.getStringExtra("kind")); }

    static final class Rows implements RemoteViewsFactory {
        private final Context c; private final String kind;
        private LocalDate day = Now.today(); private boolean big; private int row, done;
        private List<Store.Row> rows = new ArrayList<Store.Row>();
        private List<Store.Prog> prog = new ArrayList<Store.Prog>();
        private List<String[]> week = new ArrayList<String[]>();
        private List<String[]> time = new ArrayList<String[]>(); // subject, title, detail, colour, "1" if it runs
        Rows(Context c, String kind) { this.c = c; this.kind = kind; }
        @Override public void onCreate() { onDataSetChanged(); }
        @Override public void onDataSetChanged() {
            day = Now.today(); big = Opt.big(c); row = Opt.layout(c, Widgets.TODAY.equals(kind) ? R.array.row : Widgets.PROGRESS.equals(kind) ? R.array.row_prog : Widgets.TIMER.equals(kind) ? R.array.row_timer : R.array.row_week); done = Opt.layout(c, R.array.row_done);
            if (Widgets.TODAY.equals(kind)) { List<Store.Row> l = Store.rows(c, day); if (Opt.hide(c)) for (Iterator<Store.Row> i = l.iterator(); i.hasNext(); ) if (i.next().done) i.remove(); rows = l; } else if (Widgets.PROGRESS.equals(kind)) prog = Store.progress(c);
            else if (Widgets.TIMER.equals(kind)) {
                List<String[]> l = new ArrayList<String[]>(); Study.Sum sum = Study.sum(c, day); Study.Run r = Study.run(c); List<Plan.Item> plan = Plan.of(c, day);
                for (Plan.Subject s : Study.shown(c, sum)) {
                    boolean on = r != null && r.s.equals(s.id); int m = Study.planned(plan, s.id);
                    l.add(new String[]{s.id, Store.cut(s.title), on ? "Running" + (m > 0 ? " · " + Plan.hours(m) + " planned" : "") : Study.today(sum.today(s.id), m), s.color, on ? "1" : ""});
                }
                time = l;
            } else {
                List<String[]> l = new ArrayList<String[]>();
                for (int i = 0; i < 7; i++) { LocalDate d = day.plusDays(i); l.add(new String[]{i == 0 ? "Today" : i == 1 ? "Tomorrow" : Store.date(d, "EEE d"), Plan.subjects(c, d), d.toString()}); }
                week = l;
            }
        }
        @Override public void onDestroy() {}
        @Override public int getCount() { return Widgets.TODAY.equals(kind) ? rows.size() : Widgets.PROGRESS.equals(kind) ? prog.size() : Widgets.TIMER.equals(kind) ? time.size() : week.size(); }
        @Override public RemoteViews getViewAt(int i) {
            if (i < 0 || i >= getCount()) return null;
            String p = c.getPackageName();
            if (Widgets.TODAY.equals(kind)) {
                Store.Row r = rows.get(i); RemoteViews v = new RemoteViews(p, r.done ? done : row);
                if (big) Widgets.big(v, R.id.t, 15, R.id.d, 13); v.setTextViewText(R.id.t, r.title); Widgets.detail(v, r.detail);
                v.setImageViewResource(R.id.bar, Widgets.bar(r.color));
                v.setOnClickFillInIntent(R.id.cover, new Intent().putExtra("key", r.key).putExtra("day", day.toString()).putExtra("on", !r.done));
                return v;
            }
            if (Widgets.PROGRESS.equals(kind)) {
                Store.Prog g = prog.get(i); RemoteViews v = new RemoteViews(p, row);
                if (big) Widgets.big(v, R.id.t, 15, R.id.d, 13); v.setTextViewText(R.id.t, Store.cut(g.title)); Widgets.detail(v, Store.cut(g.unit) + " " + g.n + " of " + g.of); v.setProgressBar(R.id.pb, g.of, g.n, false);
                v.setOnClickFillInIntent(R.id.minus, new Intent().putExtra("key", g.id).putExtra("by", -1));
                v.setOnClickFillInIntent(R.id.plus, new Intent().putExtra("key", g.id).putExtra("by", 1));
                return v;
            }
            if (Widgets.TIMER.equals(kind)) {
                String[] t = time.get(i); boolean on = !t[4].isEmpty(); RemoteViews v = new RemoteViews(p, row);
                if (big) Widgets.big(v, R.id.t, 15, R.id.d, 13); v.setTextViewText(R.id.t, t[1]); v.setTextViewText(R.id.d, t[2]); v.setImageViewResource(R.id.bar, Widgets.bar(t[3]));
                v.setImageViewResource(R.id.go, on ? R.drawable.stop_ink : R.drawable.play_ink); v.setContentDescription(R.id.go, on ? "Stop" : "Start");
                v.setOnClickFillInIntent(R.id.cover, new Intent().putExtra(on ? "stop" : "start", t[0]));
                return v;
            }
            String[] w = week.get(i); RemoteViews v = new RemoteViews(p, row);
            if (big) Widgets.big(v, R.id.t, 14, R.id.d, 14); v.setTextViewText(R.id.t, w[0]); v.setTextViewText(R.id.d, w[1]);
            v.setOnClickFillInIntent(R.id.cover, new Intent().putExtra("day", w[2]));
            return v;
        }
        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 2; }
        @Override public long getItemId(int i) { return i; }
        @Override public boolean hasStableIds() { return false; }
    }
}
