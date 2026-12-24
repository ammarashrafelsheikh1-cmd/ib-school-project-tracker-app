package app.myday;

import static org.junit.Assert.*;
import android.app.*; import android.content.*; import android.view.*; import android.widget.*;
import java.time.*; import java.util.*;
import org.json.*; import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.annotation.*; import org.robolectric.shadows.*;

/** Repeating tasks, due dates and "Coming up". */
@RunWith(RobolectricTestRunner.class) @Config(sdk = 33) @GraphicsMode(GraphicsMode.Mode.NATIVE)
public class TaskTest extends Kit {
    List<String> own(String d) { List<String> o = new ArrayList<String>(); for (Store.Row r : Store.rows(c, LocalDate.parse(d))) if (r.own) o.add(r.title + "/" + r.detail + (r.done ? "/done" : "")); return o; }
    Store.Row row(String d) { for (Store.Row r : Store.rows(c, LocalDate.parse(d))) if (r.own) return r; return null; }
    static View win() { return dialog().getWindow().getDecorView(); }
    static void below(int which) { List<Dialog> l = ShadowDialog.getShownDialogs(); for (int i = l.size() - 1; i >= 0; i--) if (l.get(i).isShowing()) { ((AlertDialog) l.get(i)).getButton(which).performClick(); idle(); return; } }
    static View top() { List<Dialog> l = ShadowDialog.getShownDialogs(); for (int i = l.size() - 1; i >= 0; i--) if (l.get(i).isShowing()) return l.get(i).getWindow().getDecorView(); return null; }

    @Test public void repeatOnTwoDays() {
        at("2026-12-26T10:00"); Store.addTask(c, Now.today(), "Flash cards"); MainActivity a = main(); View r = root(a); tap(r, "Edit Flash cards"); tap(win(), "Repeat: Does not repeat"); ListView l = dialog().getListView(); for (int i : new int[]{5, 1}) l.performItemClick(l.getChildAt(i), i, i); below(AlertDialog.BUTTON_POSITIVE);
        assertNotNull(words(top()), find(top(), "Repeat: Every Tue, Sat")); below(AlertDialog.BUTTON_POSITIVE);
        assertEquals("[Flash cards/Every Tue, Sat]", own("2026-12-26").toString()); assertEquals("[]", own("2026-12-27").toString()); assertEquals("[]", own("2026-12-22").toString()); assertEquals("[Flash cards/Every Tue, Sat]", own("2026-12-29").toString());
        tap(r, "Flash cards"); assertEquals("[Flash cards/Every Tue, Sat/done]", own("2026-12-26").toString()); assertEquals("only that day", "[Flash cards/Every Tue, Sat]", own("2026-12-29").toString());
        at("2026-12-30T10:00"); assertEquals("an unfinished one does not pile up", "[]", own("2026-12-30").toString()); at("2027-01-02T10:00"); assertEquals(1, own("2027-01-02").size()); Tap t = new Tap(); String k = row("2027-01-02").key;
        t.onReceive(c, new Intent().putExtra("key", k).putExtra("day", "2027-01-02").putExtra("on", true)); t.onReceive(c, new Intent().putExtra("key", k).putExtra("day", "2027-01-02").putExtra("on", true)); assertTrue(row("2027-01-02").done); t.onReceive(c, new Intent().putExtra("key", k).putExtra("day", "2027-01-03").putExtra("on", true)); assertNull(row("2027-01-03")); t.onReceive(c, new Intent().putExtra("key", k).putExtra("day", "2027-01-02").putExtra("on", false)); assertFalse(row("2027-01-02").done);
    }
    @Test public void everyDayWithAnEnd() throws Exception {
        at("2026-12-26T10:00"); Store.addTask(c, LocalDate.of(2026, 12, 20), "Vocabulary"); MainActivity a = main(); tap(root(a), "Edit Vocabulary"); tap(win(), "Repeat: Does not repeat"); below(AlertDialog.BUTTON_NEUTRAL); assertNull("a repeating task has no due date", find(top(), "Due date: None")); tap(top(), "Last day: No end"); DatePickerDialog d = (DatePickerDialog) ShadowDialog.getLatestDialog(); d.updateDate(2026, 11, 28); below(AlertDialog.BUTTON_POSITIVE); below(AlertDialog.BUTTON_POSITIVE);
        assertEquals("[]", own("2026-12-25").toString()); for (int i = 26; i < 29; i++) assertEquals("[Vocabulary/Every day until 28 Dec]", own("2026-12-" + i).toString()); assertEquals("[]", own("2026-12-29").toString());
        Copy.Data x = Copy.read(Copy.build(c, false)); String was = p().getString("tasks", ""); Store.toggle(c, Now.today(), row("2026-12-26").key); Copy.restore(c, x); assertEquals(was, p().getString("tasks", ""));
    }
    @Test public void dueDatesAndComingUp() {
        at("2026-12-26T10:00"); Store.addTask(c, Now.today(), "Plain"); MainActivity a = main(); View r = root(a); assertNotNull(find(r, "Exams and tasks with a due date show here.")); tap(r, "Add exam or deadline"); below(AlertDialog.BUTTON_POSITIVE); assertNotNull(((EditText) win().findViewById(R.id.t)).getError()); ((EditText) win().findViewById(R.id.t)).setText("Math mock"); tap(win(), "Subject: None"); ListView l = dialog().getListView(); l.performItemClick(null, 1, 1); idle(); assertNotNull(find(top(), "Subject: Math")); below(AlertDialog.BUTTON_POSITIVE);
        assertNotNull(words(r), find(r, "Due Sat 2 Jan · in 7 days")); assertEquals("[Math mock/Due Sat 2 Jan]", own("2027-01-02").toString()); assertEquals("math", row("2027-01-02").color);
        tap(r, "Edit Plain"); tap(win(), "Due date: None"); DatePickerDialog d = (DatePickerDialog) ShadowDialog.getLatestDialog(); d.updateDate(2026, 11, 27); below(AlertDialog.BUTTON_POSITIVE); below(AlertDialog.BUTTON_POSITIVE); assertEquals("[Plain/Due tomorrow]", own("2026-12-26").toString()); assertEquals("Plain", Store.coming(c).get(0).title);
        Store.addTask(c, Now.today(), "No date"); assertEquals("due dates come first", "Plain/Due tomorrow", own("2026-12-26").get(0)); at("2026-12-29T10:00"); assertEquals("Plain/Late, was due Sun 27 Dec · from Sat 26 Dec", own("2026-12-29").get(0)); a.draw(); tap(r, "Plain"); assertEquals("a ticked one leaves the list", 1, Store.coming(c).size()); assertNull(find(r, "Edit nothing"));
        at("2027-01-02T10:00"); assertEquals("Due today", Store.coming(c).get(0).detail);
    }
    @Test public void hostileFields() throws Exception {
        String h = "{\"app\":\"myday\",\"v\":2,\"saved\":1766600000000,\"data\":{\"tasks\":[{\"id\":1,\"t\":\"x\",\"day\":\"2026-12-26\",\"done\":\"\","; for (String s : new String[]{"\"rep\":[]", "\"rep\":[8]", "\"rep\":\"1\"", "\"rep\":[1],\"until\":\"x\"", "\"rep\":[1],\"on\":[]", "\"rep\":[1],\"on\":{\"x\":1}", "\"due\":\"\"", "\"due\":5", "\"s\":\"A\"", "\"s\":\"t7\""}) try { Copy.read(h + s + "}]}}"); fail(s); } catch (Check.Fault e) { /* right */ }
        assertEquals(1, Copy.read(h + "\"rep\":[1,1]}]}}").tasks);
    }
    @Test public void picture() { at("2026-12-26T10:00"); Store.addTask(c, Now.today(), "Flash cards"); MainActivity a = main(); tap(root(a), "Edit Flash cards"); GuideTest.png(win(), 480, OUT + "edit-task.png"); tap(win(), "Repeat: Does not repeat"); below(AlertDialog.BUTTON_NEUTRAL); GuideTest.png(top(), 480, OUT + "edit-repeat.png"); }
}
