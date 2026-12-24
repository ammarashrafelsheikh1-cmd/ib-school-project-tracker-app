package app.myday;

import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.view.View;
import android.widget.RemoteViews;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Draws the home screen widgets. */
final class Widgets {
    static final String TODAY = "today", PROGRESS = "progress", WEEK = "week", TIMER = "timer";
    static final Class<?>[] ALL = {TodayWidget.class, ProgressWidget.class, WeekWidget.class, CountWidget.class, TimerWidget.class};

    /** Draws every placed widget: after a restart, at midnight, and when the app opens. */
    static void refresh(Context c) { for (Class<?> k : ALL) draw(c, k); Bell.plan(c); }
    /** Draws only the widgets that show the changed data. */
    static void changed(Context c, String... keys) {
        Set<Class<?>> k = new LinkedHashSet<Class<?>>();
        for (String s : keys) switch (s) {
            case "ticks": case "tasks": k.add(TodayWidget.class); break;
            case "prog": k.add(ProgressWidget.class); break;
            case "run": case "sess": k.add(TimerWidget.class); break;
            case "plans": case "days": case "subj": k.add(TodayWidget.class); k.add(WeekWidget.class); k.add(TimerWidget.class); break;
            case "set": k.addAll(Arrays.asList(ALL)); break;
            default: if (s.startsWith("cd")) k.add(CountWidget.class);
        }
        for (Class<?> x : k) draw(c, x);
    }
    private static void draw(Context c, Class<?> k) {
        AppWidgetManager m = AppWidgetManager.getInstance(c); if (m == null) return;
        int[] ids = m.getAppWidgetIds(new ComponentName(c, k)); if (ids != null && ids.length > 0) draw(c, m, k, ids);
    }
    static void draw(Context c, AppWidgetManager m, Class<?> k, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, build(c, k, id));
        if (k != CountWidget.class) m.notifyAppWidgetViewDataChanged(ids, R.id.list);
        if (k != ProgressWidget.class) nextDay(c);
        if (k == TimerWidget.class) nextBreak(c);
    }
    static RemoteViews build(Context c, Class<?> k, int id) {
        if (k == CountWidget.class) return count(c, id);
        String kind = k == TodayWidget.class ? TODAY : k == ProgressWidget.class ? PROGRESS : k == TimerWidget.class ? TIMER : WEEK;
        boolean low = k == TodayWidget.class && low(c, id);
        int layout = low ? R.array.w_today_low : k == TodayWidget.class ? R.array.w_today : k == ProgressWidget.class ? R.array.w_progress : k == TimerWidget.class ? R.array.w_timer : R.array.w_week;
        RemoteViews v = new RemoteViews(c.getPackageName(), Opt.layout(c, layout));
        if (Opt.big(c)) big(v, R.id.title, 17, R.id.empty, 15, R.id.date, 13, R.id.left, low ? 17 : 24, R.id.name, 17, R.id.sum, 13, R.id.sumc, 13, R.id.rest, 14);
        Intent s = new Intent(c, ListService.class).putExtra("kind", kind).setData(Uri.parse("myday://list/" + kind + "/" + id));
        v.setRemoteAdapter(R.id.list, s);
        v.setEmptyView(R.id.list, R.id.empty);
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, MainActivity.class).setData(Uri.parse("myday://open")), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (k == WeekWidget.class) {
            v.setPendingIntentTemplate(R.id.list, PendingIntent.getActivity(c, 2, new Intent(c, MainActivity.class).setData(Uri.parse("myday://week")), PendingIntent.FLAG_UPDATE_CURRENT | mutable()));
            v.setOnClickPendingIntent(R.id.title, open);
        } else v.setPendingIntentTemplate(R.id.list, PendingIntent.getBroadcast(c, 3, new Intent(c, Tap.class).setAction("tap." + kind), PendingIntent.FLAG_UPDATE_CURRENT | mutable()));
        if (k == ProgressWidget.class) v.setOnClickPendingIntent(R.id.title, open);
        if (k == TimerWidget.class) timer(c, v, open, low(c, id));
        if (k == TodayWidget.class) {
            LocalDate d = Now.today(); List<Store.Row> rows = Store.rows(c, d);
            if (!low) v.setTextViewText(R.id.date, Store.date(d, "EEEE, d MMM"));
            v.setTextViewText(R.id.left, (low && size(c, id, false) >= 230 ? Store.date(d, "EEE d MMM") + " · " : "") + Store.leftText(rows));
            v.setTextViewText(R.id.empty, rows.isEmpty() ? "Nothing planned today" : Store.leftText(rows)); // the ticked lines can be hidden
            v.setOnClickPendingIntent(R.id.head, open);
            v.setOnClickPendingIntent(R.id.add, PendingIntent.getActivity(c, 4, new Intent(c, AddActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
        return v;
    }
    /** A low widget gets its head on one line, so that more rows can be seen. */
    private static boolean low(Context c, int id) { return size(c, id, true) < 210; }
    /** The height or width of a placed widget in dp, as if the text had its normal size; very big if the home screen does not say. */
    private static float size(Context c, int id, boolean high) { Bundle o = AppWidgetManager.getInstance(c).getAppWidgetOptions(id); int n = o == null ? 0 : o.getInt(high ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH); return n <= 0 ? 9999 : n / Math.max(1, c.getResources().getConfiguration().fontScale * (Opt.big(c) ? BIG : 1)); }
    /** The head of the timer widget. Both clocks count by themselves in the home screen; nothing here is called again until something changes. */
    private static void timer(Context c, RemoteViews v, PendingIntent open, boolean low) {
        Study.Run r = Study.run(c); long up = SystemClock.elapsedRealtime(), sum = Study.sum(c, Now.today()).today; boolean on = r != null;
        v.setTextViewText(R.id.name, on ? Store.cut(Plan.title(c, r.s)) : "Study timer");
        for (int id : new int[]{R.id.clock, R.id.sumc, R.id.stop}) v.setViewVisibility(id, on ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.sum, on ? View.GONE : View.VISIBLE);
        v.setChronometer(R.id.clock, on ? up - (Now.ms() - r.since) : up, null, on);
        v.setChronometer(R.id.sumc, up - sum, "%s today", on);
        v.setTextViewText(R.id.sum, Study.time(sum) + " today");
        Study.Rest b = Study.rest(c); v.setTextViewText(R.id.rest, b.says); v.setViewVisibility(R.id.rest, b.says.isEmpty() ? View.GONE : View.VISIBLE); if (!b.says.isEmpty() && low) v.setViewVisibility(on ? R.id.sumc : R.id.sum, View.GONE); // a low widget has one line for both
        v.setOnClickPendingIntent(R.id.head, open);
        if (on) {
            v.setContentDescription(R.id.stop, "Stop " + Store.cut(Plan.title(c, r.s)));
            v.setOnClickPendingIntent(R.id.stop, PendingIntent.getBroadcast(c, 7, new Intent(c, Tap.class).setAction("stop").putExtra("stop", r.s), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
    }
    static RemoteViews count(Context c, int id) {
        RemoteViews v = new RemoteViews(c.getPackageName(), Opt.layout(c, R.array.w_count)); if (Opt.big(c)) big(v, R.id.name, 15, R.id.when, 13);
        LocalDate d = Store.countDay(c, id); long n = ChronoUnit.DAYS.between(Now.today(), d);
        float high = size(c, id, true); v.setInt(R.id.name, "setMaxLines", high < 140 ? 1 : 2); v.setViewVisibility(R.id.when, high < 100 ? View.GONE : View.VISIBLE); // the number comes first
        v.setTextViewText(R.id.name, Store.cut(Store.countName(c, id)));
        v.setTextViewText(R.id.num, n > 0 ? String.valueOf(n) : n == 0 ? "Today" : "Over");
        v.setTextViewText(R.id.when, (n > 0 ? (n == 1 ? "day" : "days") + " · " : "") + Store.date(d, "d MMM yyyy"));
        Intent i = new Intent(c, CountConfig.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).setData(Uri.parse("myday://count/" + id)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, 5, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        return v;
    }
    /** List rows fill in their own details, so their intents must be changeable (a flag that Android 12 asks for). */
    static int mutable() { return android.os.Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0; }

    /** Draw again just after midnight. This does not wake a sleeping device. updatePeriodMillis is the backup (see gen.py). */
    static void nextDay(Context c) {
        AlarmManager a = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE); if (a == null) return;
        long at = Now.start(Now.today().plusDays(1)) + 5000;
        a.setWindow(AlarmManager.RTC, at, 600000, PendingIntent.getBroadcast(c, 6, new Intent(c, Clock.class).setAction("app.myday.MIDNIGHT"), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }
    /** One alarm that does not wake the tablet, only while a study time or a break will end: then the words on the timer widget change. Android may be up to 10 minutes late; the time that the widget shows until then is right. */
    private static void nextBreak(Context c) {
        AlarmManager a = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE); if (a == null) return; long at = Study.rest(c).next;
        PendingIntent p = PendingIntent.getBroadcast(c, 8, new Intent(c, Clock.class).setAction(BREAK), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE); if (at > 0) a.setWindow(AlarmManager.RTC, at + 500, 60000, p); else a.cancel(p);
    }
    static final String BREAK = "app.myday.BREAK";
    static void timers(Context c) { draw(c, TimerWidget.class); }
    static int bar(String color) {
        switch (color) { case "math": return R.drawable.bar_math; case "phys": return R.drawable.bar_phys; case "chem": return R.drawable.bar_chem; case "bm": return R.drawable.bar_bm; case "read": return R.drawable.bar_read; case "x1": return R.drawable.bar_x1; case "x2": return R.drawable.bar_x2; case "x3": return R.drawable.bar_x3; default: return R.drawable.bar_own; }
    }
    static final float BIG = 1.25f;
    /** The large widget text of the settings: view, normal size, view, normal size... */
    static void big(RemoteViews v, int... x) { for (int i = 0; i < x.length; i += 2) v.setTextViewTextSize(x[i], android.util.TypedValue.COMPLEX_UNIT_SP, x[i + 1] * BIG); }
    static void detail(RemoteViews v, String s) { v.setTextViewText(R.id.d, s); v.setViewVisibility(R.id.d, s.isEmpty() ? View.GONE : View.VISIBLE); }
}
