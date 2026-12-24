package app.myday;

import static org.junit.Assert.*;
import android.app.*; import android.content.*; import android.content.pm.*; import android.os.*; import android.view.*; import android.widget.*;
import java.time.*; import java.util.*;
import org.json.*; import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.android.controller.ActivityController; import org.robolectric.annotation.*;

/** Hostile callers, damaged data, and what version 1 saved. */
@RunWith(RobolectricTestRunner.class) @Config(sdk = 33)
public class HardTest extends Kit {
    static final String[] BAD = {"", "x", "null", "{}", "[]", "[null]", "[1]", "[[]]", "[{}]", "{\"a\":1}", "[{\"id\":1,\"t\":\"x\"}]", "[{\"id\":1,\"t\":\"x\",\"day\":\"\"}]", "[{\"id\":1,\"t\":\"x\",\"day\":\"0garbage\"}]", "[{\"id\":\"1\",\"t\":5,\"day\":\"2026-12-24\"}]", "{\"2026-12-24\":5}", "{\"2026-12-24\":[null]}",
        "[{\"from\":\"2026-12-01\",\"free\":[9],\"first\":0,\"days\":[[]]}]", "[{\"from\":\"2026-12-01\",\"free\":[],\"first\":7,\"days\":[]}]", "{\"s\":\"math\"}", "{\"s\":\"math\",\"at\":-5,\"el\":1,\"boot\":1}", "[{\"id\":1,\"s\":\"math\",\"a\":5,\"b\":1}]", new String(new char[5000]).replace("\0", "["), "[{\"id\":\"b\",\"t\":\"t\",\"n\":1e999,\"of\":0,\"w\":\"p\"}]"};

    @Test public void damagedDataNeverStopsTheAppOrAWidget() throws Exception {
        for (String k : Check.KEYS) for (String v : BAD) { p().edit().clear().commit(); put(k, v); everything(k + " = " + v); }
        for (Object v : new Object[]{7, true, 5L}) { SharedPreferences.Editor e = p().edit().clear(); for (String k : new String[]{"tasks", "ticks", "prog", "sess", "run", "plans", "days", "subj", "notes", "cn1", "cd1", "spare"}) if (v instanceof Integer) e.putInt(k, 7); else if (v instanceof Long) e.putLong(k, 5); else e.putBoolean(k, true); e.commit(); everything("wrong type " + v); }
    }
    private void everything(String what) {
        try {
            for (Class<?> k : Widgets.ALL) Widgets.build(c, k, 1).apply(c, new FrameLayout(c));
            for (String s : new String[]{"today", "progress", "week", "timer"}) { ListService.Rows r = new ListService.Rows(c, s); r.onCreate(); for (int i = 0; i < r.getCount(); i++) assertNotNull(r.getViewAt(i)); }
            ActivityController<MainActivity> a = start(MainActivity.class, new Intent()); a.pause().stop().destroy(); LocalDate d = Now.today(); int n = Store.rows(c, d).size();
            Store.addTask(c, d, "new"); List<Store.Row> rows = Store.rows(c, d); assertEquals(what, n + 1, rows.size()); String key = rows.get(rows.size() - 1).key; Store.toggle(c, d, key); Store.removeTask(c, key); assertEquals(n, Store.rows(c, d).size());
            Store.toggle(c, LocalDate.of(2026, 12, 23), "math"); Store.setProgress(c, "mech", 1, true); Study.start(c, "math"); pass(2); Study.stop(c, null); Plan.usual(c);
            Copy.read(Copy.build(c, true)); Copy.read(Copy.build(c, false));
        } catch (Throwable t) { throw new AssertionError(what, t); }
    }
    @Test public void damagedPartIsKeptAndToldAndTheRestStays() throws Exception {
        String t = "[{\"id\":1,\"t\":\"good\",\"day\":\"" + Now.today() + "\",\"done\":\"\"},{\"id\":2,\"t\":\"no day\"}]"; put("tasks", t); put("prog", "{broken");
        Store.addTask(c, Now.today(), "second"); assertEquals(t, p().getString("bad.tasks", null)); assertTrue(p().getString("tasks", "").contains("good"));
        MainActivity a = main(); assertEquals("{broken", p().getString("bad.prog", null)); assertNotNull(find(root(a), "A part of your saved data could not be read")); assertTrue(new JSONObject(Copy.build(c, false)).getJSONObject("unread").getString("tasks").contains("no day"));
        tap(root(a), "OK"); assertNull(find(root(a), "A part of your saved data could not be read")); a.finish(); assertNull(find(root(main()), "A part of your saved data could not be read"));
    }
    @Test public void emptiedSettingsOfferTheDailyCopy() throws Exception {
        Store.addTask(c, Now.today(), "before"); Copy.daily(c); assertTrue(Copy.file(c, "safe.json").exists()); p().edit().clear().commit(); // what Android does with a file that it cannot read
        Store.addTask(c, Now.today(), "after"); MainActivity a = main(); tap(root(a), "Put it back"); press(AlertDialog.BUTTON_POSITIVE); assertNotNull(find(root(a), "before")); assertNull(find(root(a), "after"));
    }
    @Test public void hostileCallers() throws Exception {
        for (String d : new String[]{"", "x", "2026-13-40", "+999999999-12-31", "-999999999-01-01", "9999-12-31", "2026-1-1"}) {
            ActivityController<MainActivity> a = start(MainActivity.class, new Intent().putExtra("day", d)); assertEquals(Now.today(), a.get().day); a.newIntent(new Intent().putExtra("day", d)); assertEquals(Now.today(), a.get().day); tap(root(a.get()), "Day after"); a.pause().stop().destroy();
            new Tap().onReceive(c, new Intent().putExtra("key", "math").putExtra("day", d));
        }
        Map<String, ?> was = p().getAll(); start(MainActivity.class, new Intent().putExtra("day", 5)).get().finish(); start(MainActivity.class, new Intent().putExtra("day", new Bundle())).get().finish();
        Tap t = new Tap(); String now = "2026-12-23";
        for (Intent i : new Intent[]{new Intent(), new Intent().putExtra("key", 3), new Intent().putExtra("key", "nothing").putExtra("day", now), new Intent().putExtra("key", "t99").putExtra("day", now), new Intent().putExtra("key", "mech").putExtra("by", 99999), new Intent().putExtra("key", "none").putExtra("by", 1), new Intent().putExtra("start", "nobody"), new Intent().putExtra("stop", "nobody"), new Intent().putExtra("start", "")}) t.onReceive(c, i);
        for (int id : new int[]{0, -1, 999999}) assertTrue(start(CountConfig.class, new Intent().putExtra("appWidgetId", id)).get().isFinishing());
        assertTrue(start(CountConfig.class, new Intent().putExtra("appWidgetId", "x")).get().isFinishing()); assertEquals("nothing was saved", was, p().getAll());
    }
    @Test public void onlyTheNeededPartsAreOpen() throws Exception {
        PackageInfo i = c.getPackageManager().getPackageInfo("app.myday", PackageManager.GET_ACTIVITIES | PackageManager.GET_RECEIVERS | PackageManager.GET_SERVICES | PackageManager.GET_PERMISSIONS | PackageManager.GET_PROVIDERS);
        Set<String> open = new TreeSet<String>(); for (ActivityInfo a : i.activities) if (a.exported) open.add(a.name); for (ActivityInfo a : i.receivers) if (a.exported) open.add(a.name); for (ServiceInfo a : i.services) if (a.exported) open.add(a.name);
        assertEquals("[app.myday.CountConfig, app.myday.MainActivity]", open.toString()); assertEquals("[android.permission.RECEIVE_BOOT_COMPLETED, android.permission.POST_NOTIFICATIONS]", Arrays.toString(i.requestedPermissions)); assertNull(i.providers); assertEquals(0, i.applicationInfo.flags & ApplicationInfo.FLAG_DEBUGGABLE);
    }
    @Test public void secondTapOnAnOldRowChangesNothing() throws Exception {
        at("2026-12-23T10:00"); View w = home(TodayWidget.class, 1, "today"); lay(w, 330, 900); tapRow(w, 1); tapRow(w, 1); assertTrue(Store.rows(c, Now.today()).get(1).done);
        View x = home(TodayWidget.class, 1, "today"); lay(x, 330, 900); tapRow(x, 1); assertFalse(Store.rows(c, Now.today()).get(1).done);
    }
    @Test public void dayStaysRightAfterTurningRecentsAndMidnight() throws Exception {
        LocalDate now = Now.today(); Intent i = new Intent().putExtra("day", now.plusDays(2).toString()); ActivityController<MainActivity> a = start(MainActivity.class, i); assertEquals(now.plusDays(2), a.get().day); tap(root(a.get()), "Today"); assertEquals(now, a.get().day);
        a.recreate(); assertEquals(now, a.get().day); a.pause().stop().destroy();
        MainActivity m = start(MainActivity.class, new Intent(i).addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)).get(); assertEquals(now, m.day);
        pass(24 * 60); c.sendBroadcast(new Intent(Intent.ACTION_TIME_TICK)); idle(); assertEquals("open over midnight", now.plusDays(1), m.day);
    }
    @Test public void veryLongTextsFitAWidget() throws Exception {
        String s = new String(new char[600000]).replace("\0", "x"); Store.addTask(c, Now.today(), s); List<Store.Row> l = Store.rows(c, Now.today()); assertEquals(Check.TEXT, l.get(l.size() - 1).full.length());
        ListService.Rows r = new ListService.Rows(c, "today"); r.onCreate(); Parcel p = Parcel.obtain(); r.getViewAt(r.getCount() - 1).writeToParcel(p, 0); assertTrue("" + p.dataSize(), p.dataSize() < 20000); p.recycle();
        put("tasks", new JSONArray().put(new JSONObject().put("id", 1).put("t", s).put("day", Now.today().toString()).put("done", "")).toString()); assertEquals("a longer one from version 1 is shown, cut", 1, Store.rows(c, Now.today()).stream().filter(x -> x.own).count());
    }
    @Test public void versionOneDataStays() throws Exception {
        at("2026-12-23T18:00"); // exactly as version 1 wrote it
        put("ticks", "{\"2026-12-23\":{\"read\":1,\"math\":1}}"); put("tasks", "[{\"id\":1766500000000,\"t\":\"Lab \\\"report\\\" \u0648\u0627\u062c\u0628\",\"day\":\"2026-12-21\",\"done\":\"\"},{\"id\":1766500000001,\"t\":\"Old\",\"day\":\"2026-12-22\",\"done\":\"2026-12-22\"}]");
        put("prog", "[{\"id\":\"mech\",\"t\":\"Mechanics booklet\",\"n\":44,\"of\":136,\"w\":\"page\"}]"); put("notes", "F = ma\n\u0635\u064a\u063a\u0629"); int w = place(CountWidget.class, R.layout.w_count); put("cn" + w, "IB exams"); put("cd" + w, "2027-04-26");
        List<Store.Row> r = Store.rows(c, Now.today()); assertEquals(4, r.size()); assertTrue(r.get(0).done && r.get(1).done && !r.get(2).done && !r.get(3).done); assertEquals("From Mon 21 Dec", r.get(3).detail);
        MainActivity a = main(); assertEquals("F = ma\n\u0635\u064a\u063a\u0629", a.notes.getText().toString()); assertEquals(44, Store.progress(c).get(0).n); assertEquals("IB exams", Store.countName(c, w)); assertEquals(LocalDate.of(2027, 4, 26), Store.countDay(c, w));
        a.finish(); idle(); for (String k : p().getAll().keySet()) assertFalse(k, k.startsWith("bad")); assertTrue(p().getString("tasks", "").contains("\u0648\u0627\u062c\u0628"));
    }
}
