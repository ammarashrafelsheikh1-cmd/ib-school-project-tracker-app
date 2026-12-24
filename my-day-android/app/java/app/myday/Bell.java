package app.myday;

import android.app.*;
import android.content.*;
import java.time.LocalDate;
import java.util.*;

/** The daily reminder: one notification at a time that the person chose. It is off until it is turned on in the settings. */
final class Bell {
    static final String RING = "app.myday.RING", CHANNEL = "daily"; private static final long LATE = 3 * 3600000L;

    /** May the app show notifications? */
    static boolean allowed(Context c) { NotificationManager m = c.getSystemService(NotificationManager.class); return m != null && m.areNotificationsEnabled(); }
    private static PendingIntent ring(Context c) { return PendingIntent.getBroadcast(c, 9, new Intent(c, Clock.class).setAction(RING), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE); }
    private static long at(LocalDate d, int minute) { return d.atTime(minute / 60, minute % 60).atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli(); }
    /** The person chose a time, or -1 for off. A time that is already past today begins tomorrow. */
    static void choose(Context c, int minute) {
        Store.p(c).edit().putString("rung", minute >= 0 && at(Now.today(), minute) <= Now.ms() ? Now.today().toString() : "").commit();
        Opt.put(c, "bell", minute < 0 ? null : (Object) minute); plan(c);
    }
    /** Sets the next alarm. It is not exact, so it needs no permission; Android may be some minutes late. */
    static void plan(Context c) {
        AlarmManager a = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE); if (a == null) return; int m = Opt.bell(c); if (m < 0) { a.cancel(ring(c)); return; }
        LocalDate d = Now.today(); long t = at(d, m); if (d.toString().equals(Store.raw(c, "rung")) || Now.ms() > t + LATE) t = at(d.plusDays(1), m); // a late one still comes, but not hours later
        a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, ring(c));
    }
    static void rang(Context c) {
        LocalDate d = Now.today(); int m = Opt.bell(c); if (m < 0) return; long t = at(d, m);
        if (Now.ms() >= t && Now.ms() <= t + LATE && !d.toString().equals(Store.raw(c, "rung"))) { Store.p(c).edit().putString("rung", d.toString()).commit(); show(c, d); }
        plan(c);
    }
    private static void show(Context c, LocalDate d) {
        List<Store.Row> rows = Store.rows(c, d); int n = Store.left(rows); if (n == 0 || !allowed(c)) return; // nothing left: no reminder
        StringBuilder b = new StringBuilder(); int k = 0; for (Store.Row r : rows) if (!r.done && k++ < 5) b.append(k == 1 ? "" : "\n").append(r.title); if (n > 5) b.append("\nand ").append(n - 5).append(" more");
        NotificationManager m = c.getSystemService(NotificationManager.class); NotificationChannel h = new NotificationChannel(CHANNEL, "Daily reminder", NotificationManager.IMPORTANCE_DEFAULT); m.createNotificationChannel(h);
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, MainActivity.class).setData(android.net.Uri.parse("myday://open")), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder x = new Notification.Builder(c, CHANNEL).setSmallIcon(R.drawable.bell).setContentTitle(n + " left today").setContentText(b.toString().replace("\n", ", ")).setStyle(new Notification.BigTextStyle().bigText(b.toString())).setContentIntent(open).setAutoCancel(true).setCategory(Notification.CATEGORY_REMINDER);
        try { m.notify(1, x.build()); } catch (RuntimeException e) { /* a tablet that refuses: the day goes on without it */ }
    }
}
