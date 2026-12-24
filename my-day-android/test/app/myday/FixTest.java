package app.myday;

import static org.junit.Assert.*;
import android.app.*; import android.content.*; import android.content.res.Configuration; import android.view.*; import android.widget.*;
import java.time.*; import java.util.*;
import org.json.*; import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.android.controller.ActivityController; import org.robolectric.annotation.*; import org.robolectric.shadows.*;

/** Faults that an independent test of 1.2 found: ticks and repeating tasks that got lost, breaks over more than one subject, old copies, light and dark. */
@RunWith(RobolectricTestRunner.class) @Config(sdk = 33) @GraphicsMode(GraphicsMode.Mode.NATIVE)
public class FixTest extends TaskTest {
    void rep(int... clicks) { tap(top(), words(top()).replaceAll("(?s).*\\[Repeat\\]\\[([^\\]]*)\\].*", "Repeat: $1")); ListView l = dialog().getListView(); for (int i : clicks) l.performItemClick(l.getChildAt(i), i, i); below(AlertDialog.BUTTON_POSITIVE); }
    void lastDay(int m, int d) { tap(top(), "Last day: No end"); ((DatePickerDialog) ShadowDialog.getLatestDialog()).updateDate(2026, m - 1, d); below(AlertDialog.BUTTON_POSITIVE); }
    void widget(String d, boolean on) { new Tap().onReceive(c, new Intent().putExtra("key", row(d).key).putExtra("day", d).putExtra("on", on)); }

    @Test public void aRepeatThatNeverComesIsRefused() {
        at("2026-12-24T10:00"); Store.addTask(c, Now.today(), "x"); MainActivity a = main(); tap(root(a), "Edit x"); Dialog d = dialog(); rep(6); lastDay(12, 25); below(AlertDialog.BUTTON_POSITIVE);
        assertTrue("the window stays", d.isShowing()); assertEquals("The last day is before the first of these days", ShadowToast.getTextOfLatestToast()); assertEquals("[x/]", own("2026-12-24").toString());
        rep(4); below(AlertDialog.BUTTON_POSITIVE); assertFalse(d.isShowing()); assertEquals(1, own("2026-12-25").size());
    }
    @Test public void aTickFromTheWidgetStays() {
        at("2026-12-26T10:00"); Store.addTask(c, Now.today(), "x"); MainActivity a = main(); View r = root(a);
        tap(r, "Edit x"); widget("2026-12-26", true); below(AlertDialog.BUTTON_POSITIVE); assertTrue(row("2026-12-26").done);
        tap(r, "Edit x"); widget("2026-12-26", false); below(AlertDialog.BUTTON_POSITIVE); assertFalse("and so does an open one", row("2026-12-26").done);
        tap(r, "Edit x"); widget("2026-12-26", true); rep(0, 1, 2, 3, 4, 5, 6); below(AlertDialog.BUTTON_POSITIVE); assertTrue("ticked, then made repeating", row("2026-12-26").done); assertFalse(row("2026-12-27").done);
        tap(r, "Edit x"); widget("2026-12-26", false); below(AlertDialog.BUTTON_POSITIVE); assertFalse(row("2026-12-26").done);
        tap(r, "Edit x"); widget("2026-12-26", true); below(AlertDialog.BUTTON_POSITIVE); assertTrue(row("2026-12-26").done);
    }
    @Test public void movedToAnotherDayItIsOpen() { at("2026-12-26T10:00"); Store.addTask(c, Now.today(), "x"); MainActivity a = main(); tap(root(a), "Edit x"); widget("2026-12-26", true); tap(top(), "Tomorrow"); below(AlertDialog.BUTTON_POSITIVE); assertEquals("[]", own("2026-12-26").toString()); assertEquals("[x/]", own("2026-12-27").toString()); }
    @Test public void aRepeatTurnedOffKeepsItsTicks() {
        at("2026-12-23T10:00"); Store.addTask(c, Now.today(), "x"); MainActivity a = main(); View r = root(a); tap(r, "Edit x"); rep(0, 1, 2, 3, 4, 5, 6); below(AlertDialog.BUTTON_POSITIVE); widget("2026-12-23", true); at("2026-12-26T10:00"); widget("2026-12-26", true); a.draw(); a.day = Now.today(); a.draw();
        tap(r, "Edit x"); rep(0, 1, 2, 3, 4, 5, 6); below(AlertDialog.BUTTON_POSITIVE); assertEquals("[x//done]", own("2026-12-26").toString()); assertEquals("[]", own("2026-12-27").toString()); assertEquals("[x/Every day until 25 Dec/done]", own("2026-12-23").toString()); assertEquals("[x/Every day until 25 Dec]", own("2026-12-24").toString());
        Copy.read(Copy.build(c, false)); at("2026-12-27T10:00"); assertEquals("nothing is carried over", "[]", own("2026-12-27").toString());
    }
    @Test public void aRepeatWithNoTicksBecomesOneTask() throws Exception { at("2026-12-23T10:00"); Store.addTask(c, Now.today(), "x"); MainActivity a = main(); View r = root(a); tap(r, "Edit x"); rep(0, 1, 2, 3, 4, 5, 6); below(AlertDialog.BUTTON_POSITIVE); at("2026-12-26T10:00"); a.day = Now.today(); a.draw(); tap(r, "Edit x"); rep(0, 1, 2, 3, 4, 5, 6); below(AlertDialog.BUTTON_POSITIVE); assertEquals("[x/]", own("2026-12-26").toString()); assertEquals(1, new JSONArray(p().getString("tasks", "")).length()); }

    String says() { return Study.rest(c).says.replace('\u00a0', ' '); }
    @Test public void theBreakCountsAllSubjects() {
        at("2026-12-26T16:00"); Opt.put(c, "focus", 45); Opt.put(c, "rest", 10); Study.start(c, "math"); pass(40); Study.stop(c, null); assertEquals("", says());
        pass(2); Study.start(c, "phys"); assertEquals("Break at 16:47", says()); pass(5); assertEquals("Time for a break of 10 min", says()); assertTrue(Study.rest(c).over); pass(1); Study.stop(c, null); assertEquals("Break until 16:58", says());
        pass(4); Study.start(c, "chem"); assertEquals("a break that was cut short is no break", "Time for a break of 10 min", says()); pass(1); Study.stop(c, null);
        pass(10); assertEquals("", says()); Study.start(c, "chem"); assertEquals("a whole break starts it again", "Break at 17:48", says());
    }
    @Test public void aCopyFromBeforeTheSettingsLeavesThemAlone() throws Exception {
        String s = new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get("/home/user/myday-android/test/copy-1.1.json")), "UTF-8"); at("2026-12-26T18:00"); Opt.put(c, "color", 2); Bell.choose(c, 1200); String was = p().getString("set", ""), now = Copy.build(c, false); assertTrue(Copy.restore(c, Copy.read(s))); assertEquals(was, p().getString("set", ""));
        Opt.put(c, "color", 1); assertTrue(Copy.restore(c, Copy.read(now))); assertEquals("a new copy brings its own", 2, Opt.color(c)); Opt.put(c, "color", null); Bell.choose(c, -1); String none = Copy.build(c, false); Opt.put(c, "color", 3); Copy.restore(c, Copy.read(none)); assertEquals(0, Opt.color(c));
    }
    @Test public void lightAndDarkDoNotLoseWords() {
        at("2026-12-26T10:00"); ActivityController<MainActivity> q = start(MainActivity.class, new Intent()); MainActivity a = q.get(); q.windowFocusChanged(false); tap(root(a), "Add exam or deadline"); Dialog d = dialog(); ((EditText) win().findViewById(R.id.t)).setText("long words");
        Configuration k = new Configuration(a.getResources().getConfiguration()); k.uiMode = k.uiMode & ~Configuration.UI_MODE_NIGHT_MASK | Configuration.UI_MODE_NIGHT_YES; q.configurationChange(k); idle();
        assertTrue(d.isShowing()); assertSame(a, q.get()); assertEquals("long words", ((EditText) d.findViewById(R.id.t)).getText().toString()); below(AlertDialog.BUTTON_POSITIVE); assertEquals(1, Store.coming(c).size()); q.windowFocusChanged(true); idle();
    }
}
