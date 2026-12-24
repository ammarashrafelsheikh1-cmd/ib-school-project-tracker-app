package app.myday;

import static org.junit.Assert.*;
import android.app.*; import android.content.*; import android.view.*; import android.widget.*;
import java.time.*; import java.util.*;
import org.json.*; import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.annotation.*; import org.robolectric.shadows.*;

/** The plan and its editor, and changing tasks. */
@RunWith(RobolectricTestRunner.class) @Config(sdk = 33) @GraphicsMode(GraphicsMode.Mode.NATIVE)
public class PlanTest extends Kit {
    String day(String d) { return Plan.subjects(c, LocalDate.parse(d)); }
    PlanActivity editor(String d) { Intent i = new Intent(); if (d != null) i.putExtra("day", d); return start(PlanActivity.class, i).get(); }
    void choose(String s) { ListView l = dialog().getListView(); for (int i = 0; i < l.getAdapter().getCount(); i++) if (s.equals(String.valueOf(l.getAdapter().getItem(i)))) { l.performItemClick(null, i, i); idle(); return; } fail("no " + s); }
    void type(View r, String field, String text) { View v = find(r, field); assertNotNull(field, v); ((EditText) v).setText(text); }

    @Test public void unchangedUsualPlanIsTheOldPlan() {
        at("2026-12-24T09:00"); Plan.saveUsual(c, Plan.usual(c), null); for (int i = -10; i < 900; i++) { LocalDate d = Now.today().plusDays(i); assertEquals(d + "", Plan.subjects(d), Plan.subjects(c, d)); List<Plan.Item> a = Plan.of(d), b = Plan.of(c, d); for (int k = 0; k < a.size(); k++) { assertEquals(a.get(k).detail, b.get(k).detail); assertEquals(a.get(k).minutes, b.get(k).minutes); } }
        at("2027-03-02T09:00"); Plan.saveUsual(c, Plan.usual(c), null); for (int i = 0; i < 100; i++) { LocalDate d = Now.today().plusDays(i); assertEquals(Plan.subjects(d), Plan.subjects(c, d)); }
    }
    @Test public void oneDay() {
        at("2026-12-26T10:00"); PlanActivity a = editor("2027-01-04"); View r = root(a); assertNotNull(find(r, "Plan for Mon 4 Jan")); type(r, "What to do for Math", "Exam practice"); type(r, "Minutes for Math", "0"); tap(r, "Save"); assertFalse(a.isFinishing()); type(r, "Minutes for Math", "120");
        tap(r, "Take Business off this day"); tap(r, "Add a subject"); choose("New subject"); ((EditText) dialog().findViewById(R.id.name)).setText("English"); press(AlertDialog.BUTTON_POSITIVE); type(r, "Minutes for English", "40"); tap(r, "Save"); assertTrue(a.isFinishing());
        List<Plan.Item> p = Plan.of(c, LocalDate.of(2027, 1, 4)); assertEquals("Math, English", day("2027-01-04")); assertEquals(120, p.get(1).minutes); assertEquals("Exam practice", p.get(1).detail); assertEquals(40, p.get(2).minutes); assertTrue(p.get(0).detail.startsWith("Fajr ")); assertEquals("Physics, Chemistry", day("2027-01-05"));
        MainActivity m = main(); assertNotNull("the timer knows the new subject", find(root(m), "Start English")); a = editor("2027-01-04"); tap(root(a), "Make it a free day"); tap(root(a), "Save"); assertEquals("Free day", day("2027-01-04")); a = editor("2027-01-04"); tap(root(a), "Back to the usual plan"); assertEquals("Math, Business", day("2027-01-04"));
    }
    @Test public void usualPlan() {
        at("2026-12-26T10:00"); String[] before = new String[9]; for (int i = 0; i < 9; i++) before[i] = day("2026-12-" + (17 + i)); PlanActivity a = editor(null); View r = root(a); shots.Shots.png(((ViewGroup) a.findViewById(R.id.root)).getChildAt(0), 411, 1500, OUT + "plan-usual.png");
        tap(r, "Thursday"); ListView l = dialog().getListView(); l.performItemClick(l.getChildAt(4), 4, 4); idle(); press(AlertDialog.BUTTON_POSITIVE); assertNotNull(words(r), find(r, "Thursday, Friday")); tap(r, "Take Chemistry off this day"); tap(r, "Save"); assertTrue(a.isFinishing());
        assertEquals("Math, Business", day("2026-12-26")); assertEquals("Physics", day("2026-12-27")); assertEquals("Free day", day("2027-01-01")); assertEquals("Free day", day("2026-12-31")); assertEquals("two free days use up no turn", "Physics", day("2027-01-02")); assertEquals("Math, Business", day("2027-01-03")); assertEquals("the detail texts stay", "Mechanics booklet, pages 59–86", Plan.of(c, LocalDate.of(2026, 12, 27)).get(1).detail);
        for (int i = 0; i < 9; i++) assertEquals("the days before keep their plan", before[i], day("2026-12-" + (17 + i)));
    }
    @Test public void subjectTakenOffAndMadeAgain() {
        at("2026-12-26T10:00"); PlanActivity a = editor("2026-12-28"); tap(root(a), "Add a subject"); choose("New subject"); ((EditText) dialog().findViewById(R.id.name)).setText("Art"); press(AlertDialog.BUTTON_POSITIVE); tap(root(a), "Save"); a = editor(null); tap(root(a), "Take Art off the list"); tap(root(a), "Save");
        a = editor("2026-12-28"); tap(root(a), "Add a subject"); choose("New subject"); ((EditText) dialog().findViewById(R.id.name)).setText("art"); press(AlertDialog.BUTTON_POSITIVE); tap(root(a), "Save"); assertTrue(a.isFinishing()); assertEquals("Math, Business, art", day("2026-12-28"));
    }
    @Test public void leavingAsksAndTurningKeeps() {
        at("2026-12-26T10:00"); org.robolectric.android.controller.ActivityController<PlanActivity> k = start(PlanActivity.class, new Intent().putExtra("day", "2026-12-28")); type(root(k.get()), "Minutes for Math", "33"); k.recreate(); idle(); assertEquals("33", ((EditText) find(root(k.get()), "Minutes for Math")).getText().toString());
        k.get().onBackPressed(); assertFalse(k.get().isFinishing()); assertTrue(dialog().isShowing()); press(AlertDialog.BUTTON_POSITIVE); assertTrue(k.get().isFinishing()); assertEquals(180, Plan.of(c, LocalDate.of(2026, 12, 28)).get(1).minutes);
    }
    @Test public void editTask() {
        at("2026-12-26T10:00"); Store.addTask(c, LocalDate.of(2026, 12, 20), "Lab"); MainActivity a = main(); View r = root(a); tap(r, "Edit Lab"); EditText t = dialog().findViewById(R.id.t); t.setText("  "); press(AlertDialog.BUTTON_POSITIVE); assertNotNull(t.getError()); t.setText("Lab report"); press(AlertDialog.BUTTON_POSITIVE); assertNotNull(find(r, "Lab report")); assertNotNull("the day did not change", find(r, "From Sun 20 Dec"));
        tap(r, "Edit Lab report"); tap(dialog().getWindow().getDecorView(), "Tomorrow"); press(AlertDialog.BUTTON_POSITIVE); assertNull(find(r, "Lab report")); assertEquals("Lab report", last("2026-12-27").title);
        Store.toggle(c, LocalDate.of(2026, 12, 27), last("2026-12-27").key); assertTrue(last("2026-12-27").done); tap(r, "Day after"); tap(r, "Edit Lab report"); tap(dialog().getWindow().getDecorView(), "Another day"); DatePickerDialog d = (DatePickerDialog) ShadowDialog.getLatestDialog(); d.updateDate(2027, 0, 9); d.getButton(AlertDialog.BUTTON_POSITIVE).performClick(); idle();
        List<Dialog> all = ShadowDialog.getShownDialogs(); ((AlertDialog) all.get(all.size() - 2)).getButton(AlertDialog.BUTTON_POSITIVE).performClick(); idle(); assertFalse("open again", last("2027-01-09").done); assertNull(find(r, "Lab report")); tap(r, "Today"); assertNull(find(r, "Lab report"));
    }
    Store.Row last(String d) { List<Store.Row> l = Store.rows(c, LocalDate.parse(d)); return l.get(l.size() - 1); }
    @Test @Config(qualifiers = "w800dp-h1280dp-port-xhdpi") public void pictures() { at("2026-12-26T10:00"); PlanActivity a = editor("2026-12-27"); shots.Shots.png(a, OUT + "plan-day.png"); a = editor(null); shots.Shots.png(a, OUT + "plan-usual-tablet.png"); }
}
