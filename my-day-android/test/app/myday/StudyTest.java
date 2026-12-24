package app.myday;

import static org.junit.Assert.*;
import android.app.*; import android.os.SystemClock; import android.view.*; import android.widget.*;
import java.time.*; import java.util.*;
import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.annotation.*;

/** The study timer: counting, days, restarts, corrections, and its widget. */
@RunWith(RobolectricTestRunner.class) @Config(sdk = 33) @GraphicsMode(GraphicsMode.Mode.NATIVE)
public class StudyTest extends Kit {
    long today(String s) { return Study.sum(c, Now.today()).today(s) / 60000; }
    long week(String s) { return Study.sum(c, Now.today()).week(s) / 60000; }

    @Test public void oneAtATime() {
        at("2026-12-26T10:00"); Study.start(c, "math"); pass(50); Study.start(c, "bm"); assertEquals("bm", Study.run(c).s); assertEquals(1, Study.sessions(c).size()); pass(20); assertEquals(50, today("math")); assertEquals(20, today("bm"));
        Study.start(c, "bm"); assertEquals("the same subject goes on", 20, today("bm")); assertNull("a stop for another subject does nothing", Study.stop(c, "math")); assertNotNull(Study.run(c)); Study.stop(c, "bm"); assertNull(Study.run(c)); assertEquals(2, Study.sessions(c).size()); assertNull(Study.stop(c, "bm")); assertEquals(2, Study.sessions(c).size());
        Study.start(c, "math"); Study.stop(c, null); assertEquals("a wrong tap is not saved", 2, Study.sessions(c).size());
    }
    @Test public void midnightWeekAndYear() {
        at("2026-12-31T23:30"); Study.start(c, "math"); pass(45); // to 00:15 on Friday, the first day of the plan's week
        assertEquals(LocalDate.of(2027, 1, 1), Now.today()); assertEquals(15, Study.sum(c, Now.today()).today("math") / 60000.0, .1); assertEquals(15, Study.sum(c, Now.today()).week("math") / 60000.0, .1); Study.stop(c, null);
        LocalDate old = LocalDate.of(2026, 12, 31); assertEquals(30, Study.sum(c, old).today("math") / 60000.0, .1); assertEquals(30, Study.sum(c, old).week("math") / 60000.0, .1); assertEquals(15, today("math"));
        assertEquals(LocalDate.of(2026, 12, 25), Study.week(old)); assertEquals(LocalDate.of(2027, 1, 1), Study.week(LocalDate.of(2027, 1, 1)));
    }
    @Test public void clockChangeNightInCairo() {
        TimeZone was = TimeZone.getDefault(); TimeZone.setDefault(TimeZone.getTimeZone("Africa/Cairo")); try {
            LocalDate d = LocalDate.of(2027, 4, 30); // the clocks go from 0:00 to 1:00 on the last Friday of April
            assertEquals(23 * 3600000L, Now.start(d.plusDays(1)) - Now.start(d)); Study.put(c, 0, "math", Now.start(d) - 600000, Now.start(d) + 600000); assertEquals(10, Study.sum(c, d).today("math") / 60000); assertEquals(10, Study.sum(c, d.minusDays(1)).today("math") / 60000);
        } finally { TimeZone.setDefault(was); }
    }
    @Test public void restartAndClockSet() {
        at("2026-12-26T10:00"); Study.start(c, "math"); pass(30);
        Now.shift += 5 * 3600000L; assertEquals("someone set the clock 5 hours on", 30, today("math")); Now.shift -= 5 * 3600000L;
        android.provider.Settings.Global.putInt(c.getContentResolver(), "boot_count", 4); Now.upShift = -SystemClock.elapsedRealtime() + 20000; Now.shift += 10 * 60000; // off, and on again: the time since start begins at 0
        assertEquals(40, today("math")); Study.stop(c, null); assertEquals(40, today("math"));
        Study.start(c, "math"); Now.shift -= 3600000L; android.provider.Settings.Global.putInt(c.getContentResolver(), "boot_count", 5); assertTrue("never less than nothing", Study.sum(c, Now.today()).today >= 0); Study.stop(c, null);
    }
    @Test public void savedAtOnce() throws Exception {
        at("2026-12-26T10:00"); Study.start(c, "phys"); java.io.File f = new java.io.File(c.getDataDir(), "shared_prefs/day.xml"); assertTrue(new String(java.nio.file.Files.readAllBytes(f.toPath())).contains("phys"));
        Store.addTask(c, Now.today(), "On the disk"); assertTrue(new String(java.nio.file.Files.readAllBytes(f.toPath())).contains("On the disk"));
    }
    @Test public void inTheApp() {
        at("2026-12-26T10:00"); MainActivity a = main(); View r = root(a); tap(r, "Start Math"); assertNotNull(find(r, "Stop Math")); pass(25); a.newMinute(); assertTrue(words(r), words(r).contains("[25 min of 3 h · 25 min this week]"));
        tap(r, "Start Business"); pass(5); tap(r, "Stop Business"); assertNull(Study.run(c)); assertEquals(2, Study.sessions(c).size());
        tap(r, "Sessions"); ListView l = dialog().getListView(); assertEquals(2, l.getAdapter().getCount()); l.performItemClick(null, 1, 1); idle();
        EditText m = dialog().findViewById(R.id.num); assertEquals("25", m.getText().toString()); m.setText("0"); press(AlertDialog.BUTTON_POSITIVE); assertNotNull(m.getError()); m.setText("40"); press(AlertDialog.BUTTON_POSITIVE); assertNotNull("ends after now", m.getError()); m.setText("20"); press(AlertDialog.BUTTON_POSITIVE);
        assertEquals(20, today("math")); assertTrue(words(r), words(r).contains("[20 min of 3 h · 20 min this week]"));
        tap(r, "Sessions"); dialog().getListView().performItemClick(null, 0, 0); idle(); press(AlertDialog.BUTTON_NEUTRAL); press(AlertDialog.BUTTON_POSITIVE); assertEquals(1, Study.sessions(c).size()); assertEquals(0, today("bm"));
        tap(r, "Sessions"); press(AlertDialog.BUTTON_NEUTRAL); press(AlertDialog.BUTTON_POSITIVE); assertEquals("an hour of reading was added by hand", 60, today("read"));
    }
    @Test public void longSessionIsQuestioned() { at("2026-12-26T10:00"); MainActivity a = main(); tap(root(a), "Start Math"); pass(300); tap(root(a), "Stop Math"); assertTrue(dialog().isShowing()); EditText m = dialog().findViewById(R.id.num); m.setText("90"); press(AlertDialog.BUTTON_POSITIVE); assertEquals(90, today("math")); }
    @Test public void widget() {
        at("2026-12-26T10:00"); int w = place(TimerWidget.class, R.layout.w_timer); assertEquals("Study timer", ((TextView) placed(w).findViewById(R.id.name)).getText().toString());
        View h = home(TimerWidget.class, w, "timer"); tapRow(h, 1); assertEquals("math", Study.run(c).s); tapRow(h, 1); assertEquals("a second tap on the old list does not stop it", "math", Study.run(c).s);
        pass(65); Widgets.refresh(c); View v = placed(w); Chronometer k = v.findViewById(R.id.clock); assertEquals(View.VISIBLE, k.getVisibility()); assertEquals("Math", ((TextView) v.findViewById(R.id.name)).getText().toString());
        assertEquals("the clock on the home screen counts from the start of the session", 65 * 60000, SystemClock.elapsedRealtime() - k.getBase(), 2000); assertEquals(View.GONE, v.findViewById(R.id.sum).getVisibility()); assertEquals("1:05:00 today", ((TextView) v.findViewById(R.id.sumc)).getText().toString().replace("05:01", "05:00"));
        h = home(TimerWidget.class, w, "timer"); lay(h, 330, 900); assertNotNull(find(h, "Stop Math")); h.findViewById(R.id.stop).performClick(); idle(); assertNull(Study.run(c)); assertEquals(65, today("math"));
        v = placed(w); assertEquals(View.GONE, v.findViewById(R.id.stop).getVisibility()); assertEquals("1 h 5 today", ((TextView) v.findViewById(R.id.sum)).getText().toString().replace('\u00a0', ' '));
    }
    void shots(String s) {
        at("2026-12-26T10:00"); Study.start(c, "read"); pass(80); Study.start(c, "bm"); pass(35); Study.stop(c, null); shots.Shots.png(home(TimerWidget.class, 1, "timer"), 330, 320, OUT + "timer-idle" + s + ".png"); Study.start(c, "math"); pass(72);
        shots.Shots.png(home(TimerWidget.class, 1, "timer"), 330, 320, OUT + "timer" + s + ".png"); shots.Shots.png(home(TimerWidget.class, 1, "timer"), 180, 110, OUT + "timer-small" + s + ".png");
    }
    @Test @Config(qualifiers = "w1280dp-h800dp-land-xhdpi") public void light() { shots(""); MainActivity a = main(); shots.Shots.png(((ViewGroup) a.findViewById(R.id.root)).getChildAt(0), 1280, 1150, OUT + "main-timer.png"); }
    @Test @Config(qualifiers = "w1280dp-h800dp-land-night-xhdpi") public void dark() { shots("-dark"); }
}
