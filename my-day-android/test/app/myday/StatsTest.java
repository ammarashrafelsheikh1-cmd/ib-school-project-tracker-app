package app.myday;

import static org.junit.Assert.*;
import android.app.*; import android.content.*; import android.view.*; import android.widget.*;
import java.time.*; import java.util.*;
import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.annotation.*; import org.robolectric.shadows.*;

/** Study stats and the break timer. */
@RunWith(RobolectricTestRunner.class) @Config(sdk = 33) @GraphicsMode(GraphicsMode.Mode.NATIVE)
public class StatsTest extends Kit {
    ShadowAlarmManager.ScheduledAlarm alarm(String action) { for (ShadowAlarmManager.ScheduledAlarm a : Shadows.shadowOf((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).getScheduledAlarms()) if (action.equals(Shadows.shadowOf(a.operation).getSavedIntent().getAction())) return a; return null; }
    static String text(View v, int id) { TextView t = v.findViewById(id); return t.getVisibility() == View.VISIBLE ? t.getText().toString().replace('\u00a0', ' ') : ""; }

    @Test public void numbers() {
        at("2026-12-26T16:00"); long t = Now.start(Now.today()); Study.put(c, 0, "phys", t - 3600000, t + 1800000); Study.put(c, 0, "chem", t - 5 * 86400000L, t - 5 * 86400000L + 5400000); Study.put(c, 0, "other", t + 3600000, t + 3600000 + 600000); Study.start(c, "math"); pass(47);
        assertEquals("[0, 90, 0, 0, 0, 60, 87]", Arrays.toString(Arrays.stream(Study.days(c, Now.today().minusDays(6), 7)).map(x -> x / 60000).toArray()));
        MainActivity a = main(); tap(root(a), "Stats"); StatsActivity s = start(StatsActivity.class, Shadows.shadowOf(a).getNextStartedActivity()).get(); String w = words(root(s)); assertTrue(w, w.contains("[Last 7 days][3 h 57 in total. A longer bar means more time.][Today][1 h 27 of 6 h 3][Yesterday][1 h of 6 h 3][Thu 24 Dec][0 min, free day]"));
        assertTrue(w, w.contains("[Physics][1 h 30 of 9 h]") && w.contains("[Math][47 min of 9 h]") && w.contains("[Other][10 min, not in the plan]")); shots.Shots.png(s, OUT + "stats.png");
        tap(root(s), "Close"); assertTrue(s.isFinishing()); p().edit().clear().commit(); assertTrue(words(root(start(StatsActivity.class, new Intent()).get())).contains("0 min in total"));
    }
    @Test public void breaks() {
        at("2026-12-26T16:00"); int id = place(TimerWidget.class, R.layout.w_timer); Study.start(c, "math"); assertEquals("off at first", "", text(placed(id), R.id.rest)); assertNull(alarm(Widgets.BREAK)); MainActivity a = main();
        Opt.put(c, "focus", 45); idle(); assertEquals("Break at 16:45", text(placed(id), R.id.rest)); assertNotNull(find(root(a), "Break at 16:45")); assertNotNull(alarm(Widgets.BREAK)); assertEquals(AlarmManager.RTC, alarm(Widgets.BREAK).type);
        pass(46); new Clock().onReceive(c, new Intent(Widgets.BREAK)); assertEquals("Time for a break of 10 min", text(placed(id), R.id.rest)); assertNull("nothing to wait for", alarm(Widgets.BREAK)); a.newMinute(); assertNotNull(find(root(a), "Time for a break of 10 min")); shots.Shots.png(home(TimerWidget.class, id, "timer"), 330, 300, OUT + "rest.png"); shots.Shots.png(a, OUT + "rest-app.png");
        Study.stop(c, null); idle(); assertEquals("Break until 16:56", text(placed(id), R.id.rest)); a.draw(); assertNotNull(find(root(a), "Break until 16:56")); pass(11); c.sendBroadcast(new Intent(Intent.ACTION_TIME_TICK)); idle(); assertNull(find(root(a), "Break until 16:56")); new Clock().onReceive(c, new Intent(Widgets.BREAK)); assertEquals("", text(placed(id), R.id.rest));
        Study.start(c, "math"); pass(10); Study.stop(c, null); assertEquals("too short for a break", "", Study.rest(c).says); Study.start(c, "math"); assertNotNull(alarm(Widgets.BREAK)); Opt.put(c, "focus", null); assertNull(alarm(Widgets.BREAK));
    }
}
