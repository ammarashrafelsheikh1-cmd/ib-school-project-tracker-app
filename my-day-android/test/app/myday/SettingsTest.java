package app.myday;

import static org.junit.Assert.*;
import android.app.*; import android.content.*; import android.content.res.*; import android.view.*; import android.widget.*;
import java.time.*; import java.util.*;
import org.json.*; import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.annotation.*;

/** The settings screen, the looks and colours, and data from older versions. */
@RunWith(RobolectricTestRunner.class) @Config(sdk = 33) @GraphicsMode(GraphicsMode.Mode.NATIVE)
public class SettingsTest extends Kit {
    static final int[] W = {R.style.W0, R.style.W1, R.style.W2, R.style.W3, R.style.W4, R.style.W5, R.style.W6, R.style.W7, R.style.W8, R.style.W9, R.style.W10, R.style.W11};
    static double light(int c) { double[] v = new double[3]; for (int i = 0; i < 3; i++) { double x = (c >> 16 - 8 * i & 255) / 255.0; v[i] = x <= .04045 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); } return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; }
    static double contrast(int a, int b) { double x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
    static int attr(Context x, int a) { TypedArray t = x.obtainStyledAttributes(new int[]{a}); int c = t.getColor(0, 1); t.recycle(); return c; }
    static View tagged(View v, String tag) { if (tag.equals(v.getTag())) return v; if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) { View x = tagged(((ViewGroup) v).getChildAt(i), tag); if (x != null) return x; } return null; }
    void pick(Activity a, String tag) { View v = tagged(root(a), tag); assertNotNull(tag, v); v.performClick(); idle(); }
    SettingsActivity open() { return start(SettingsActivity.class, new Intent()).get(); }

    @Test public void everyTextCanBeRead() { contrasts(0, false); contrasts(4, false); contrasts(8, true); }
    @Test @Config(qualifiers = "night") public void everyTextCanBeReadAtNight() { contrasts(0, true); }
    void contrasts(int from, boolean dark) {
        for (int i = from; i < from + 4; i++) { ContextThemeWrapper t = new ContextThemeWrapper(c, W[i]); int[] back = {R.attr.bg, R.attr.card, R.attr.tint, R.attr.field};
            for (int b : back) for (int f : new int[]{R.attr.ink, R.attr.soft}) assertTrue("W" + i + " " + c.getResources().getResourceEntryName(f) + " on " + c.getResources().getResourceEntryName(b) + " " + contrast(attr(t, f), attr(t, b)), contrast(attr(t, f), attr(t, b)) >= 4.5);
            assertTrue("W" + i + " deep " + contrast(attr(t, R.attr.ondeep), attr(t, R.attr.deep)), contrast(attr(t, R.attr.ondeep), attr(t, R.attr.deep)) >= 4.5); assertTrue(contrast(attr(t, R.attr.onsun), attr(t, R.attr.sun)) >= 4.5); assertTrue("fill", contrast(attr(t, R.attr.fill), attr(t, R.attr.card)) >= 3); assertEquals(dark, light(attr(t, R.attr.card)) < .3); }
    }
    @Test public void choicesHoldAtOnce() {
        at("2026-12-26T10:00"); int w = place(TodayWidget.class, R.layout.w_today); Store.toggle(c, Now.today(), "math"); SettingsActivity a = open(); assertTrue(tagged(root(a), "Light or dark Same as the tablet").isSelected());
        pick(a, "What you ticked, on the Today widget Hide"); assertTrue(Opt.hide(c)); assertEquals("reading and business", 2, rows()); pick(a, "In the lists and the timer Hide"); assertEquals("[1 left]", words(home(TodayWidget.class, w, "today").findViewById(R.id.left)));
        assertNull(find(root(main()), "Morning reading")); assertEquals("the plan keeps it", "read", Plan.edit(c, Now.today()).optJSONObject(0).optString("s")); Store.toggle(c, Now.today(), "bm"); assertEquals("[All done]", words(home(TodayWidget.class, w, "today").findViewById(R.id.empty)));
        pick(a, "In the lists and the timer Show"); assertNotNull(find(root(main()), "Morning reading")); pick(a, "What you ticked, on the Today widget Show");
        float n = ((TextView) home(TodayWidget.class, w, "today").findViewById(R.id.left)).getTextSize(); pick(a, "Size of the words Large"); assertEquals(n * 1.25, ((TextView) home(TodayWidget.class, w, "today").findViewById(R.id.left)).getTextSize(), 1);
        assertEquals("{\"big\":true}", p().getString("set", ""));
    }
    int rows() { ListService.Rows r = new ListService.Rows(c, "today"); r.onCreate(); return r.getCount(); }
    @Test public void lookAndColour() {
        SettingsActivity a = open(); pick(a, "Light or dark Dark"); pick(a, "Colour Green"); assertEquals(10, Opt.skin(c)); a = open(); assertTrue(tagged(root(a), "Light or dark Dark").isSelected()); assertEquals(0xFFF5EEFF, a.getColor(R.color.ink)); assertEquals(0xFF2A7A4E, attr(a, R.attr.deep));
        View v = home(TimerWidget.class, 1, "timer"); assertEquals(0xFFF5EEFF, ((TextView) v.findViewById(R.id.name)).getCurrentTextColor()); AddActivity x = start(AddActivity.class, new Intent()).get(); assertEquals(0xFF1B3226, attr(x, R.attr.card));
    }
    @Test public void pictures() {
        at("2026-12-26T10:00"); Store.addTask(c, Now.today(), "Lab report"); Store.toggle(c, Now.today(), "read"); Study.start(c, "math");
        for (int k = 0; k < 12; k++) { Opt.put(c, "look", new String[]{"", "light", "dark"}[k / 4]); Opt.put(c, "color", k % 4); if (k == 11) Opt.put(c, "big", true); shots.Shots.png(home(TodayWidget.class, 1, "today"), 330, 330, OUT + "skin-" + (char) ('a' + k) + ".png"); if (k > 7) { shots.Shots.png(home(WeekWidget.class, 1, "week"), 330, 330, OUT + "skin-week-" + k + ".png"); shots.Shots.png(home(ProgressWidget.class, 1, "progress"), 330, 230, OUT + "skin-prog-" + k + ".png"); } if (k == 9 || k == 6 || k == 3) shots.Shots.png(k == 9 ? open() : main(), OUT + "skin-app-" + k + ".png"); }
    }
    @Test public void aCopyOfVersion11Loads() throws Exception {
        String s = new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get("/home/user/myday-android/test/copy-1.1.json")), "UTF-8"); at("2026-12-26T18:00"); Copy.Data d = Copy.read(s); assertEquals(3, d.tasks); assertTrue(Copy.restore(c, d)); JSONObject was = new JSONObject(s).getJSONObject("data");
        for (Iterator<String> i = was.keys(); i.hasNext(); ) { String k = i.next(); if (!k.equals("count") && !k.equals("notes")) assertEquals(k, was.get(k).toString(), p().getString(k, null)); } assertEquals("F = ma", Store.notes(c)); assertEquals(0, Opt.skin(c)); assertTrue(Opt.reading(c)); main(); assertFalse(p().getAll().keySet().stream().anyMatch(k -> k.startsWith("bad")));
        Opt.put(c, "color", 2); Opt.put(c, "hide", true); Copy.Data n = Copy.read(Copy.build(c, false)); Opt.put(c, "color", 1); Copy.restore(c, n); assertEquals(2, Opt.color(c)); assertTrue(Opt.hide(c));
    }
    /** Version 1 had no copies: its saved data is read as it lies (see HardTest.versionOneDataStays); a copy without any of the later fields loads too. */
    @Test public void smallestCopy() { Copy.Data d = Copy.read("{\"app\":\"myday\",\"v\":1,\"saved\":1766600000000,\"data\":{\"tasks\":[{\"id\":1,\"t\":\"x\",\"day\":\"2026-12-26\",\"done\":\"\"}],\"notes\":\"a\"}}"); assertTrue(Copy.restore(c, d)); main(); assertEquals("a", Store.notes(c)); }
    @Test public void hostileSettings() {
        for (String s : new String[]{"{\"look\":\"x\"}", "{\"color\":4}", "{\"color\":\"1\"}", "{\"big\":1}", "{\"focus\":0}", "{\"rest\":999}", "{\"bell\":1440}", "[]"}) { try { new Check(true).read("set", s); fail(s); } catch (Check.Fault e) { /* right */ } put("set", s); main(); assertEquals(0, Opt.skin(c)); }
        assertEquals("{}", new Check(true).read("set", "{\"later\":[1]}").toString());
    }
}
