package app.myday;

import static org.junit.Assert.*;
import android.app.*; import android.content.*; import android.view.*; import android.widget.*;
import java.time.*; import java.util.*;
import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.annotation.*;

/** The welcome, the help, and the pictures for the guide with made-up tasks. */
@RunWith(RobolectricTestRunner.class) @Config(sdk = 33) @GraphicsMode(GraphicsMode.Mode.NATIVE)
public class GuideTest extends Kit {
    static final String G = "/home/user/run-dec24/app/guide-1.2/";
    @Test public void welcomeOnceAndHelpAlways() {
        MainActivity a = main(); Intent i = Shadows.shadowOf(a).getNextStartedActivity(); assertEquals("app.myday.GuideActivity", i.getComponent().getClassName()); GuideActivity g = start(GuideActivity.class, i).get(); View r = root(g); assertNotNull(find(r, "Welcome to My day"));
        for (int k = 0; k < 3; k++) tap(r, "Next"); assertNull(find(r, "Skip")); g.onBackPressed(); assertFalse(g.isFinishing()); tap(r, "Next"); tap(r, "Start"); assertTrue(g.isFinishing()); a = main(); assertNull(Shadows.shadowOf(a).getNextStartedActivity());
        tap(root(a), "How to use"); g = start(GuideActivity.class, Shadows.shadowOf(a).getNextStartedActivity()).get(); for (String[] s : GuideActivity.HELP) assertNotNull(s[0], find(root(g), s[0])); tap(root(g), "Close"); assertTrue(g.isFinishing());
    }
    @Test public void updateFromVersionOne() { Store.addTask(c, Now.today(), "x"); MainActivity a = main(); GuideActivity g = start(GuideActivity.class, Shadows.shadowOf(a).getNextStartedActivity()).get(); assertNotNull(find(root(g), "My day has new things")); tap(root(g), "Skip"); assertTrue(g.isFinishing()); assertFalse(GuideActivity.due(c)); }
    void data() {
        at("2026-12-26T16:10"); LocalDate d = Now.today(); Store.addTask(c, d.minusDays(1), "Print the lab report"); Store.addTask(c, d, "Ask about question 14"); Store.addTask(c, d.plusDays(1), "Pack the calculator"); Store.toggle(c, d, "read"); Store.setProgress(c, "mech", 60, false); Store.setProgress(c, "math", 3, false);
        long t = Now.start(d); Study.put(c, 0, "phys", t - 20 * 3600000L, t - 17 * 3600000L); Study.put(c, 0, "chem", t - 6 * 3600000L, t - 5 * 3600000L); Study.put(c, 0, "read", t + 316 * 60000L, t + 400 * 60000L); Study.put(c, 0, "bm", t + 13 * 3600000L, t + 13 * 3600000L + 35 * 60000L); Store.setNotes(c, "Ask: when is the next chemistry lab?"); p().edit().putString("welcome", "2").commit();
    }
    void page(Activity a, int w, String n) { View v = ((ViewGroup) a.findViewById(R.id.root)).getChildAt(0); float s = v.getResources().getDisplayMetrics().density; v.measure(View.MeasureSpec.makeMeasureSpec((int) (w * s), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)); int h = (int) (v.getMeasuredHeight() / s); v.setBackgroundColor(a.getColor(R.color.bg)); shots.Shots.png(v, w, h, G + n + ".png"); }
    @Test @Config(qualifiers = "w1280dp-h800dp-land-xhdpi") public void pictures() {
        data(); shots.Shots.png(home(TimerWidget.class, 1, "timer"), 330, 320, G + "widget-timer-stopped.png"); Study.start(c, "math"); pass(47);
        shots.Shots.png(home(TodayWidget.class, 1, "today"), 330, 330, G + "widget-today.png"); shots.Shots.png(home(ProgressWidget.class, 1, "progress"), 330, 210, G + "widget-progress.png"); shots.Shots.png(home(WeekWidget.class, 1, "week"), 330, 335, G + "widget-week.png"); shots.Shots.png(home(TimerWidget.class, 1, "timer"), 330, 320, G + "widget-timer.png");
        int w = place(CountWidget.class, R.layout.w_count); Store.setCount(c, w, "Mock exam", LocalDate.of(2027, 2, 7)); shots.Shots.png(home(CountWidget.class, w, null), 160, 160, G + "widget-countdown.png");
        MainActivity a = main(); page(a, 1280, "app-landscape"); int i = 1; GuideActivity g = start(GuideActivity.class, new Intent()).get(); page(g, 1280, "help-landscape");
        shot(a, "Sessions", "window-sessions"); dialog().dismiss(); a.timer.edit(Study.sessions(c).get(0), "Correct this session"); window("window-correct-session"); tap(root(a), "Edit Ask about question 14"); window("window-edit-task"); a.editBook(Store.progress(c).get(0)); window("window-edit-progress"); a.byHand(0); window("window-widget-by-hand");
        CountConfig k = start(CountConfig.class, new Intent().putExtra("appWidgetId", w)).get(); png(root(k), 420, G + "window-countdown.png"); AddActivity n = start(AddActivity.class, new Intent()).get(); png(root(n), 420, G + "window-add-task.png");
    }
    void shot(MainActivity a, String button, String n) { tap(root(a), button); window(n); }
    void window(String n) { View v = dialog().getWindow().getDecorView(); png(v, 480, G + n + ".png"); dialog().dismiss(); }
    static void png(View v, int w, String f) { float s = v.getResources().getDisplayMetrics().density; v.measure(View.MeasureSpec.makeMeasureSpec((int) (w * s), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec((int) (700 * s), View.MeasureSpec.AT_MOST)); shots.Shots.png(v, w, (int) (v.getMeasuredHeight() / s), f); }
    @Test @Config(qualifiers = "w800dp-h1280dp-port-xhdpi") public void portrait() {
        data(); Study.start(c, "math"); pass(47); page(main(), 800, "app-portrait"); page(start(GuideActivity.class, new Intent()).get(), 800, "help-portrait"); page(start(PlanActivity.class, new Intent().putExtra("day", "2026-12-27")).get(), 800, "plan-one-day"); page(start(PlanActivity.class, new Intent()).get(), 800, "plan-usual"); page(start(StatsActivity.class, new Intent()).get(), 800, "stats"); Opt.put(c, "focus", 45); Bell.choose(c, 1020); page(start(SettingsActivity.class, new Intent()).get(), 800, "settings"); shots.Shots.png(home(TimerWidget.class, 1, "timer"), 330, 320, G + "widget-timer-break.png");
        GuideActivity g = start(GuideActivity.class, new Intent().putExtra("welcome", true)).get(); for (int i = 1; i <= 4; i++) { shots.Shots.png(g, G + "welcome-update-" + i + ".png"); if (i < 4) tap(root(g), "Next"); }
        p().edit().clear().commit(); g = start(GuideActivity.class, new Intent().putExtra("welcome", true)).get(); for (int i = 1; i <= 4; i++) { shots.Shots.png(g, G + "welcome-" + i + ".png"); if (i < 4) tap(root(g), "Next"); }
    }
    @Test @Config(qualifiers = "w400dp-h850dp-port-xhdpi") public void largeText() {
        android.content.res.Configuration k = new android.content.res.Configuration(c.getResources().getConfiguration()); k.fontScale = 2; c.getResources().updateConfiguration(k, null); RuntimeEnvironment.setFontScale(2); data(); String o = "../../../myday-android/out/shots/"; page(main(), 400, o + "main-huge"); GuideActivity g = start(GuideActivity.class, new Intent().putExtra("welcome", true)).get(); page(g, 400, o + "welcome-huge"); page(start(PlanActivity.class, new Intent().putExtra("day", "2026-12-27")).get(), 400, o + "plan-huge"); page(start(StatsActivity.class, new Intent()).get(), 400, o + "stats-huge"); Bell.choose(c, 1020); page(start(SettingsActivity.class, new Intent()).get(), 400, o + "settings-huge");
    }
}
