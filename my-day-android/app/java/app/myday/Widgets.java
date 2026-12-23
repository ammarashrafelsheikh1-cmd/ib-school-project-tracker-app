package app.myday;

import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.List;

/** Draws the four home screen widgets. */
final class Widgets {
    static final String TODAY = "today", PROGRESS = "progress", WEEK = "week";
    static final Class<?>[] ALL = {TodayWidget.class, ProgressWidget.class, WeekWidget.class, CountWidget.class};

    static void refresh(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c); if (m == null) return;
        boolean any = false;
        for (Class<?> k : ALL) {
            int[] ids = m.getAppWidgetIds(new ComponentName(c, k)); if (ids == null || ids.length == 0) continue;
            any = true;
            for (int id : ids) m.updateAppWidget(id, build(c, k, id));
            if (k != CountWidget.class) m.notifyAppWidgetViewDataChanged(ids, R.id.list);
        }
        if (any) nextDay(c);
    }
    static RemoteViews build(Context c, Class<?> k, int id) {
        if (k == CountWidget.class) return count(c, id);
        String kind = k == TodayWidget.class ? TODAY : k == ProgressWidget.class ? PROGRESS : WEEK;
        int layout = k == TodayWidget.class ? R.layout.w_today : k == ProgressWidget.class ? R.layout.w_progress : R.layout.w_week;
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        Intent s = new Intent(c, ListService.class).putExtra("kind", kind).setData(Uri.parse("myday://list/" + kind + "/" + id));
        v.setRemoteAdapter(R.id.list, s);
        v.setEmptyView(R.id.list, R.id.empty);
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, MainActivity.class).setData(Uri.parse("myday://open")), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (k == WeekWidget.class) {
            v.setPendingIntentTemplate(R.id.list, PendingIntent.getActivity(c, 2, new Intent(c, MainActivity.class).setData(Uri.parse("myday://week")), PendingIntent.FLAG_UPDATE_CURRENT | mutable()));
            v.setOnClickPendingIntent(R.id.title, open);
        } else v.setPendingIntentTemplate(R.id.list, PendingIntent.getBroadcast(c, 3, new Intent(c, Tap.class).setAction("tap." + kind), PendingIntent.FLAG_UPDATE_CURRENT | mutable()));
        if (k == ProgressWidget.class) v.setOnClickPendingIntent(R.id.title, open);
        if (k == TodayWidget.class) {
            LocalDate d = LocalDate.now(); List<Store.Row> rows = Store.rows(c, d);
            v.setTextViewText(R.id.date, Store.date(d, "EEEE, d MMM"));
            v.setTextViewText(R.id.left, Store.leftText(rows));
            v.setOnClickPendingIntent(R.id.head, open);
            v.setOnClickPendingIntent(R.id.add, PendingIntent.getActivity(c, 4, new Intent(c, AddActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
        return v;
    }
    static RemoteViews count(Context c, int id) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.w_count);
        LocalDate d = Store.countDay(c, id); long n = ChronoUnit.DAYS.between(LocalDate.now(), d);
        v.setTextViewText(R.id.name, Store.countName(c, id));
        v.setTextViewText(R.id.num, n > 0 ? String.valueOf(n) : n == 0 ? "Today" : "Over");
        v.setTextViewText(R.id.when, (n > 0 ? (n == 1 ? "day" : "days") + " · " : "") + Store.date(d, "d MMM yyyy"));
        Intent i = new Intent(c, CountConfig.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).setData(Uri.parse("myday://count/" + id)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, 5, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        return v;
    }
    /** List rows fill in their own details, so their intents must be changeable (a flag that Android 12 asks for). */
    static int mutable() { return android.os.Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0; }

    /** Draw again just after midnight. updatePeriodMillis (30 minutes) is the backup. */
    static void nextDay(Context c) {
        AlarmManager a = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE); if (a == null) return;
        long at = LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli() + 5000;
        a.set(AlarmManager.RTC, at, PendingIntent.getBroadcast(c, 6, new Intent(c, Clock.class).setAction("app.myday.MIDNIGHT"), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }
    static int bar(String color) {
        switch (color) { case "math": return R.drawable.bar_math; case "phys": return R.drawable.bar_phys; case "chem": return R.drawable.bar_chem; case "bm": return R.drawable.bar_bm; case "read": return R.drawable.bar_read; default: return R.drawable.bar_own; }
    }
    static void detail(RemoteViews v, String s) { v.setTextViewText(R.id.d, s); v.setViewVisibility(R.id.d, s.isEmpty() ? View.GONE : View.VISIBLE); }
}
