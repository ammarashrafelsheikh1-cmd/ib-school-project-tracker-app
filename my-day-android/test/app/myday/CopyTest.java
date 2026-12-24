package app.myday;

import static org.junit.Assert.*;
import android.app.*; import android.content.*; import android.net.Uri; import android.view.*; import android.widget.*;
import java.io.*; import java.nio.file.*; import java.time.*; import java.util.*;
import org.json.*; import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.annotation.*; import org.robolectric.shadows.*;

/** Save a copy, restore a copy, undo. */
@RunWith(RobolectricTestRunner.class) @Config(sdk = 33)
public class CopyTest extends Kit {
    int w;
    void fill() {
        at("2026-12-26T10:00"); w = place(CountWidget.class, R.layout.w_count); Store.setCount(c, w, "IB exams", LocalDate.of(2027, 4, 26)); Store.setNotes(c, "F = ma\n\u0635\u064a\u063a\u0629 \"x\" <b>"); Store.addTask(c, Now.today(), "Lab report"); Store.toggle(c, Now.today(), "math"); Store.setProgress(c, "mech", 60, false);
        Study.start(c, "math"); pass(50); Study.stop(c, null);
        try { Plan.saveDay(c, LocalDate.of(2027, 1, 4), new JSONArray("[{\"s\":\"math\",\"m\":45,\"d\":\"Test\"}]"), new JSONArray("[{\"id\":\"s7\",\"t\":\"English\",\"c\":\"x1\"}]")); JSONObject p = Plan.usual(c); p.put("from", "2027-01-05").getJSONArray("free").put(5); Plan.saveUsual(c, p, null); } catch (JSONException e) { throw new AssertionError(e); }
    }
    Map<String, Object> all() { Map<String, Object> m = new TreeMap<String, Object>(p().getAll()); m.remove("badseen"); return m; }

    @Test public void everythingComesBackAndUndoWorks() {
        fill(); Map<String, Object> was = all(); assertTrue(was.keySet().toString(), was.keySet().containsAll(Arrays.asList("tasks", "ticks", "prog", "sess", "plans", "days", "subj", "notes", "cn" + w, "cd" + w))); String copy = Copy.build(c, false);
        p().edit().clear().commit(); Store.addTask(c, Now.today(), "Other"); Map<String, Object> other = all(); Copy.Data d = Copy.read(copy); assertEquals(1, d.tasks); assertEquals(1, d.sessions); assertTrue(Copy.restore(c, d)); assertEquals(was.toString(), all().toString());
        assertTrue(Copy.restore(c, Copy.own(c, "undo.json"))); other.put("notes", ""); assertEquals(other.toString(), all().toString()); assertTrue(Copy.restore(c, Copy.own(c, "undo.json"))); assertEquals(was.toString(), all().toString());
    }
    @Test public void runningTimerIsSavedAsASession() { at("2026-12-26T10:00"); Study.start(c, "phys"); pass(30); Copy.Data d = Copy.read(Copy.build(c, false)); assertEquals(1, d.sessions); assertFalse(d.put.containsKey("run")); assertNotNull("it goes on here", Study.run(c)); assertTrue(Copy.read(Copy.build(c, true)).put.containsKey("run")); }
    @Test public void countdownFindsAWidgetOnANewTablet() {
        fill(); String copy = Copy.build(c, false).replace("\"id\":" + w + ",\"n\"", "\"id\":901,\"n\""); Store.setCount(c, w, "Other", LocalDate.of(2027, 2, 2)); assertTrue(Copy.restore(c, Copy.read(copy))); assertEquals("IB exams", Store.countName(c, w));
        p().edit().clear().commit(); Copy.Data d = Copy.read(copy.replace("[{\"id\":901", "[{\"id\":5,\"n\":\"Mock\",\"d\":\"2027-02-01\"},{\"id\":901")); Copy.restore(c, d); assertEquals("Mock", Store.countName(c, w)); int w2 = place(CountWidget.class, R.layout.w_count); new CountWidget().onUpdate(c, android.appwidget.AppWidgetManager.getInstance(c), new int[]{w2}); assertEquals("IB exams", Store.countName(c, w2)); assertNull(p().getString("spare", null)); new CountWidget().onDeleted(c, new int[]{w2}); assertNull(p().getString("cd" + w2, null)); new CountWidget().onUpdate(c, android.appwidget.AppWidgetManager.getInstance(c), new int[]{w2}); assertEquals("removed and added again", "IB exams", Store.countName(c, w2));
        Store.moveCounts(c, new int[]{w, w2}, new int[]{w2, 70}); assertEquals("Mock", Store.countName(c, w2)); assertEquals("IB exams", Store.countName(c, 70)); assertNull(p().getString("cn" + w, null));
    }
    static final String D = "\"data\":{", H = "{\"app\":\"myday\",\"v\":2,\"saved\":1766600000000,";
    @Test public void badFilesChangeNothing() throws Exception {
        fill(); Map<String, Object> was = all(); String deep = new String(new char[200000]).replace("\0", "[");
        String[] bad = {"", "hello", "[]", "{}", "{\"app\":\"other\"}", H + "\"x\":1}", H.replace("\"v\":2", "\"v\":99") + D + "}}", H + D + "\"tasks\":{}}}", H + D + "\"tasks\":[{\"id\":1,\"t\":\"x\",\"day\":\"2026-02-30\",\"done\":\"\"}]}}", H + D + "\"tasks\":[{\"id\":1,\"t\":\"x\",\"day\":\"2026-02-20\",\"done\":\"\"},null]}}", H + D + "\"notes\":5}}",
            H + D + "\"sess\":[{\"id\":1,\"s\":\"math\",\"a\":1766600000000,\"b\":1e400}]}}", H + D + "\"sess\":[{\"id\":1,\"s\":\"../x\",\"a\":1766600000000,\"b\":1766600001000}]}}", H + D + "\"prog\":[{\"id\":\"a\",\"t\":\"a\",\"n\":1,\"of\":0,\"w\":\"page\"}]}}", H + D + "\"plans\":[{\"from\":\"2027-01-01\",\"free\":[],\"first\":0,\"days\":[]}]}}", H + D + "\"count\":[{\"id\":-4,\"n\":\"x\",\"d\":\"2027-01-01\"}]}}",
            deep, "['\"'," + deep, "[/*\"*/" + deep, "[a\"," + deep, "[#\"\n" + deep, H + D + "\"ticks\":" + deep, Copy.build(c, false).substring(0, 300), Copy.build(c, false) + "{}"};
        MainActivity a = main(); File f = new File(c.getCacheDir(), "in.json"); for (String s : bad) { Files.write(f.toPath(), s.getBytes("UTF-8")); open(a, f); assertNotNull(s.substring(0, Math.min(60, s.length())), find(dialog().getWindow().getDecorView(), "Nothing was changed")); dialog().dismiss(); assertEquals(was, all()); }
        Files.write(f.toPath(), new byte[]{(byte) 0xff, (byte) 0xfe, 0, 1}); open(a, f); assertNotNull(find(dialog().getWindow().getDecorView(), "Nothing was changed")); dialog().dismiss();
        byte[] big = new byte[(8 << 20) + 100000]; Arrays.fill(big, (byte) ' '); Files.write(f.toPath(), big); open(a, f); assertNotNull(find(dialog().getWindow().getDecorView(), "Nothing was changed")); dialog().dismiss(); f.delete(); open(a, f); assertNotNull(find(dialog().getWindow().getDecorView(), "Nothing was changed")); assertEquals(was, all()); assertFalse(Copy.file(c, "undo.json").exists());
    }
    void open(MainActivity a, File f) throws Exception { a.onActivityResult(CopyCard.OPEN, Activity.RESULT_OK, new Intent().setData(Uri.fromFile(f))); settle(); }
    static void settle() throws Exception { for (int i = 0; i < 200; i++) { boolean on = false; for (Thread t : Thread.getAllStackTraces().keySet()) if (t.getName().equals("copy")) on = true; if (!on) break; Thread.sleep(10); } idle(); }
    @Test public void throughTheWindow() throws Exception {
        fill(); MainActivity a = main(); View r = root(a); tap(r, "Save a copy"); Intent i = Shadows.shadowOf(a).getNextStartedActivityForResult().intent; assertEquals(Intent.ACTION_CREATE_DOCUMENT, i.getAction()); assertEquals("My day 2026-12-26.json", i.getStringExtra(Intent.EXTRA_TITLE));
        File f = new File(c.getCacheDir(), "copy.json"); f.delete(); a.onActivityResult(CopyCard.SAVE, Activity.RESULT_OK, new Intent().setData(Uri.fromFile(f))); settle(); assertEquals("Copy saved", ShadowToast.getTextOfLatestToast()); Map<String, Object> was = all();
        a.notes.setText("changed"); Store.addTask(c, Now.today(), "Later"); tap(r, "Restore a copy"); assertEquals(Intent.ACTION_OPEN_DOCUMENT, Shadows.shadowOf(a).getNextStartedActivityForResult().intent.getAction());
        open(a, f); assertTrue(words(dialog().getWindow().getDecorView()), words(dialog().getWindow().getDecorView()).contains("with 1 task and 1 study session")); press(AlertDialog.BUTTON_NEGATIVE); assertNotNull(find(r, "Later"));
        open(a, f); press(AlertDialog.BUTTON_POSITIVE); assertNull(find(r, "Later")); assertEquals("F = ma\n\u0635\u064a\u063a\u0629 \"x\" <b>", a.notes.getText().toString()); assertEquals(was, all());
        ShadowLooper.idleMainLooper(3, java.util.concurrent.TimeUnit.SECONDS); assertEquals("the old notes are not written over the restored ones", was, all());
        tap(r, "Put it back"); press(AlertDialog.BUTTON_POSITIVE); assertNotNull(find(r, "Later")); assertEquals("changed", a.notes.getText().toString()); tap(r, "Delete it"); press(AlertDialog.BUTTON_POSITIVE); assertNull(find(r, "Put it back"));
        a.onActivityResult(CopyCard.OPEN, Activity.RESULT_OK, null); a.onActivityResult(CopyCard.OPEN, Activity.RESULT_CANCELED, null);
    }
}
