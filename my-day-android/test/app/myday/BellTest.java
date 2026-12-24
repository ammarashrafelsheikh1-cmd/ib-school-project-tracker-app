package app.myday;

import static org.junit.Assert.*;
import android.app.*; import android.content.*; import android.view.*;
import java.time.*; import java.util.*;
import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.annotation.*; import org.robolectric.shadows.*;

/** The daily reminder. */
@RunWith(RobolectricTestRunner.class) @Config(sdk = 33) @GraphicsMode(GraphicsMode.Mode.NATIVE)
public class BellTest extends Kit {
    NotificationManager m; ShadowNotificationManager s;
    @Before public void set() { m = c.getSystemService(NotificationManager.class); s = Shadows.shadowOf(m); s.setNotificationsEnabled(true); }
    String next() { for (ShadowAlarmManager.ScheduledAlarm a : Shadows.shadowOf((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).getScheduledAlarms()) if (Bell.RING.equals(Shadows.shadowOf(a.operation).getSavedIntent().getAction())) { assertTrue(android.os.Build.VERSION.SDK_INT < 31 || a.operation.isImmutable()); return Instant.ofEpochMilli(a.triggerAtTime).atZone(ZoneId.systemDefault()).toLocalDateTime().toString(); } return "none"; }
    void ring() { new Clock().onReceive(c, new Intent(Bell.RING)); }
    SettingsActivity open() { return start(SettingsActivity.class, new Intent()).get(); }
    void pick(Activity a, String tag) { View v = SettingsTest.tagged(root(a), tag); assertNotNull(tag, v); v.performClick(); idle(); }

    @Test public void offAtFirstThenOnceADay() {
        at("2026-12-26T10:00"); main(); assertEquals("none", next()); ring(); assertEquals(0, s.size());
        SettingsActivity a = open(); pick(a, "Remind me On"); assertEquals("2026-12-26T17:00", next()); assertNotNull(find(root(a), "17:00 (tap to change)".replace(" (", "  (")));
        ring(); assertEquals("not before its time", 0, s.size()); at("2026-12-26T17:04"); Widgets.refresh(c); assertEquals("a late one is not lost", "2026-12-26T17:00", next()); ring(); assertEquals(1, s.size()); Notification n = s.getNotification(1); assertEquals("3 left today", n.extras.getString("android.title")); assertTrue(android.os.Build.VERSION.SDK_INT < 31 || n.contentIntent.isImmutable()); assertEquals("2026-12-27T17:00", next());
        m.cancelAll(); ring(); assertEquals("once a day", 0, s.size()); at("2026-12-27T17:01"); for (String k : new String[]{"read", "phys", "chem"}) Store.toggle(c, Now.today(), k); ring(); assertEquals("nothing left, no reminder", 0, s.size()); assertEquals("2026-12-28T17:00", next());
        at("2026-12-28T23:00"); ring(); assertEquals("hours late is too late", 0, s.size()); assertEquals("2026-12-29T17:00", next()); new Clock().onReceive(c, new Intent(Intent.ACTION_BOOT_COMPLETED)); assertEquals("2026-12-29T17:00", next());
        Bell.choose(c, 9 * 60 + 5); assertEquals("a time that is past begins tomorrow", "2026-12-29T09:05", next()); Bell.choose(c, 23 * 60 + 30); assertEquals("2026-12-28T23:30", next()); a = open(); pick(a, "Remind me Off"); assertEquals("none", next()); assertEquals("{}", p().getString("set", ""));
    }
    @Test public void aNoIsANo() {
        at("2026-12-26T10:00"); s.setNotificationsEnabled(false); SettingsActivity a = open(); pick(a, "Remind me On"); if (android.os.Build.VERSION.SDK_INT >= 33) assertEquals("android.permission.POST_NOTIFICATIONS", Shadows.shadowOf(a).getLastRequestedPermission().requestedPermissions[0]); assertEquals("none", next());
        a.onRequestPermissionsResult(1, new String[]{"android.permission.POST_NOTIFICATIONS"}, new int[]{-1}); idle(); assertEquals(-1, Opt.bell(c)); assertTrue(SettingsTest.tagged(root(a), "Remind me Off").isSelected()); tap(root(a), "Open the tablet's settings"); Intent i = Shadows.shadowOf(a).getNextStartedActivity(); assertEquals("android.settings.APP_NOTIFICATION_SETTINGS", i.getAction());
        Bell.choose(c, 600); at("2026-12-27T10:01"); ring(); assertEquals("nothing is shown and nothing breaks", 0, s.size()); shots.Shots.png(open(), OUT + "bell.png");
    }
    @Test public void aRestoredReminderIsPlanned() { at("2026-12-26T10:00"); Bell.choose(c, 1200); Copy.Data d = Copy.read(Copy.build(c, false)); Bell.choose(c, -1); assertEquals("none", next()); Copy.restore(c, d); assertEquals("2026-12-26T20:00", next()); }
}
