import static org.junit.Assert.*;
import android.app.*; import android.appwidget.*; import android.content.*; import android.graphics.*; import android.view.*; import android.widget.*;
import java.io.*; import java.time.*; import java.util.*;
import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.annotation.*; import org.robolectric.shadows.*;

@RunWith(RobolectricTestRunner.class) @Config(sdk = 33) @GraphicsMode(GraphicsMode.Mode.NATIVE)
public class AppTest {
  static final String OUT = "/home/user/myday-android/out/shots/";
  Context c; final ClassLoader cl = getClass().getClassLoader();
  @Before public void up() { c = RuntimeEnvironment.getApplication(); new File(OUT).mkdirs(); }
  // The app's classes are package-private: reach them by name
  Object call(String k, String m, Object... a) throws Exception { Class<?> x = Class.forName("app.myday." + k); for (java.lang.reflect.Method q : x.getDeclaredMethods()) if (q.getName().equals(m) && q.getParameterCount() == a.length) { q.setAccessible(true); return q.invoke(null, a); } throw new NoSuchMethodException(m); }
  Object f(Object o, String n) throws Exception { java.lang.reflect.Field q = o.getClass().getDeclaredField(n); q.setAccessible(true); return q.get(o); }
  int id(String n) { return c.getResources().getIdentifier(n, "id", "app.myday"); }
  List<?> rows(LocalDate d) throws Exception { return (List<?>) call("Store", "rows", c, d); }

  @Test public void plan() throws Exception {
    String[] want = {"Math, Business", "Free day", "Physics, Chemistry", "Math, Business", "Physics, Chemistry", "Math, Business", "Physics, Chemistry", "Math, Business", "Free day", "Physics, Chemistry", "Math, Business", "Physics, Chemistry"};
    for (int i = 0; i < want.length; i++) assertEquals(want[i], call("Plan", "subjects", LocalDate.of(2026, 12, 23).plusDays(i)));
    List<?> p = (List<?>) call("Plan", "of", LocalDate.of(2026, 12, 23)); assertEquals("Fajr 5:15 to sunrise 6:48", f(p.get(0), "detail"));
    for (int i = 0; i < 700; i++) call("Plan", "of", LocalDate.of(2026, 1, 1).plusDays(i));
  }
  @Test public void tasks() throws Exception {
    LocalDate d = LocalDate.now(); int n = rows(d).size();
    call("Store", "addTask", c, d, "  Lab \"report\" واجب  "); call("Store", "addTask", c, d.minusDays(3), "Old one"); call("Store", "addTask", c, d, "   ");
    List<?> r = rows(d); assertEquals(n + 2, r.size()); assertEquals("Lab \"report\" واجب", f(r.get(n), "title")); assertTrue(((String) f(r.get(n + 1), "detail")).startsWith("From "));
    call("Store", "toggle", c, d, f(r.get(n + 1), "key")); assertEquals(true, f(rows(d).get(n + 1), "done")); assertEquals("a ticked old task leaves tomorrow's list", 0, rows(d.plusDays(1)).stream().filter(x -> { try { return (boolean) f(x, "own"); } catch (Exception e) { return false; } }).count());
    call("Store", "removeTask", c, f(r.get(n), "key")); assertEquals(n + 1, rows(d).size());
    call("Store", "setProgress", c, "mech", 500, true); assertEquals(136, f(((List<?>) call("Store", "progress", c)).get(0), "n"));
  }
  @Test public void tapOnRowTogglesThroughReceiver() throws Exception {
    LocalDate d = LocalDate.of(2026, 12, 23); BroadcastReceiver t = (BroadcastReceiver) Class.forName("app.myday.Tap").newInstance();
    t.onReceive(c, new Intent().putExtra("key", "math").putExtra("day", d.toString())); assertEquals(true, f(rows(d).get(1), "done"));
    t.onReceive(c, new Intent().putExtra("key", "math").putExtra("day", d.toString())); assertEquals(false, f(rows(d).get(1), "done"));
    t.onReceive(c, new Intent().putExtra("key", "mech").putExtra("by", 1)); assertEquals(31, f(((List<?>) call("Store", "progress", c)).get(0), "n"));
  }
  View widget(String k, final String kind) throws Exception {
    Context t = new ContextThemeWrapper(c, android.R.style.Theme_DeviceDefault);
    RemoteViews rv = (RemoteViews) call("Widgets", "build", c, Class.forName("app.myday." + k), 7); FrameLayout p = new FrameLayout(t); View v = rv.apply(t, p);
    if (kind != null) {
      Class<?> q = Class.forName("app.myday.ListService$Rows"); java.lang.reflect.Constructor<?> n = q.getDeclaredConstructor(Context.class, String.class); n.setAccessible(true);
      final RemoteViewsService.RemoteViewsFactory fac = (RemoteViewsService.RemoteViewsFactory) n.newInstance(c, kind); fac.onCreate();
      final LinearLayout l = new LinearLayout(t); l.setOrientation(LinearLayout.VERTICAL); // the rows, one under the other, in the list's place
      for (int i = 0; i < fac.getCount(); i++) l.addView(fac.getViewAt(i).apply(t, l));
      ListView lv = v.findViewById(id("list")); ViewGroup g = (ViewGroup) lv.getParent(); lv.setVisibility(View.GONE); g.addView(l); if (fac.getCount() > 0) v.findViewById(id("empty")).setVisibility(View.GONE);
    }
    return v;
  }
  void widgets(String s) throws Exception {
    call("Store", "addTask", c, LocalDate.now(), "Print the lab report and ask about question 14 in the booklet"); call("Store", "toggle", c, LocalDate.now(), "read");
    Shots.png(widget("TodayWidget", "today"), 330, 320, OUT + "today" + s + ".png"); Shots.png(widget("ProgressWidget", "progress"), 330, 210, OUT + "progress" + s + ".png");
    Shots.png(widget("WeekWidget", "week"), 330, 340, OUT + "week" + s + ".png"); Shots.png(widget("CountWidget", null), 160, 160, OUT + "count" + s + ".png");
    Shots.png(widget("TodayWidget", "today"), 170, 200, OUT + "today-small" + s + ".png");
  }
  @Test @Config(qualifiers = "w1280dp-h800dp-land-xhdpi") public void widgetsLight() throws Exception { widgets(""); }
  @Test @Config(qualifiers = "w1280dp-h800dp-land-night-xhdpi") public void widgetsDark() throws Exception { widgets("-dark"); }
  View find(View v, String text) { if (v instanceof TextView && text.contentEquals(((TextView) v).getText())) return v; if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) { View x = find(((ViewGroup) v).getChildAt(i), text); if (x != null) return x; } return null; }
  @SuppressWarnings("unchecked") Activity open(String k, Intent i) throws Exception { Activity a = (Activity) Robolectric.buildActivity((Class<Activity>) Class.forName("app.myday." + k), i).setup().get(); ShadowLooper.idleMainLooper(); return a; }
  void main(String s, int w, int h) throws Exception {
    Activity a = open("MainActivity", new Intent()); View root = a.findViewById(id("root")); int n = rows(LocalDate.now()).size();
    EditText e = a.findViewById(id("add")); e.setText("Lab report"); find(root, "Add").performClick(); assertEquals(n + 1, rows(LocalDate.now()).size()); assertNotNull(find(root, "Lab report")); assertEquals("", e.getText().toString());
    find(root, "Week ahead"); ((View) find(root, "Tomorrow").getParent()).performClick(); assertNotNull(find(root, "Today"));
    find(root, "Today").performClick(); ShadowLooper.idleMainLooper();
    find(root, "Add book").performClick(); assertNotNull(ShadowAlertDialog.getLatestAlertDialog()); ShadowAlertDialog.getLatestAlertDialog().dismiss();
    find(root, "Today's list").performClick(); ShadowLooper.idleMainLooper();
    a = open("MainActivity", new Intent()); root = a.findViewById(id("root")); Shots.png(((ViewGroup) root).getChildAt(0), w, h, OUT + "main" + s + ".png");
  }
  @Test @Config(qualifiers = "w1280dp-h800dp-land-xhdpi") public void mainTablet() throws Exception { main("", 1280, 960); }
  @Test @Config(qualifiers = "w400dp-h850dp-port-night-xhdpi") public void mainPhoneDark() throws Exception { main("-phone", 400, 1700); }
  @Test public void addWindow() throws Exception { int n = rows(LocalDate.now()).size(); Activity a = open("AddActivity", new Intent()); EditText e = a.findViewById(id("t")); View r = a.getWindow().getDecorView(); find(r, "Add").performClick(); assertFalse(a.isFinishing()); e.setText("Quick"); find(r, "Add").performClick(); assertTrue(a.isFinishing()); assertEquals(n + 1, rows(LocalDate.now()).size()); }
  // As a launcher: place a widget, tap its rows, and read what it shows
  @SuppressWarnings("unchecked") int place(String k, String layout) throws Exception { return Shadows.shadowOf(AppWidgetManager.getInstance(c)).createWidget((Class<? extends AppWidgetProvider>) Class.forName("app.myday." + k), c.getResources().getIdentifier(layout, "layout", "app.myday")); }
  @Test public void placedWidgetFollowsTaps() throws Exception {
    int w = place("TodayWidget", "w_today"); ShadowLooper.idleMainLooper(); View v = Shadows.shadowOf(AppWidgetManager.getInstance(c)).getViewFor(w);
    int n = rows(LocalDate.now()).size(); call("Store", "addTask", c, LocalDate.now(), "Tap me"); ShadowLooper.idleMainLooper();
    v = Shadows.shadowOf(AppWidgetManager.getInstance(c)).getViewFor(w); assertEquals((n + 1) + " left", ((TextView) v.findViewById(id("left"))).getText().toString());
    RemoteViews rv = (RemoteViews) call("Widgets", "build", c, Class.forName("app.myday.TodayWidget"), w); View x = Shots.widget(c, rv);
    Class<?> q = Class.forName("app.myday.ListService$Rows"); java.lang.reflect.Constructor<?> k = q.getDeclaredConstructor(Context.class, String.class); k.setAccessible(true); RemoteViewsService.RemoteViewsFactory fac = (RemoteViewsService.RemoteViewsFactory) k.newInstance(c, "today"); fac.onCreate();
    Shots.bindList(x, id("list"), fac); ListView lv = x.findViewById(id("list")); Shots.png(x, 330, 600, OUT + "placed.png");
    int last = lv.getChildCount() - 1; assertFalse("the list must get the tap", ((ViewGroup) lv.getChildAt(last)).getChildAt(0).isClickable()); lv.performItemClick(lv.getChildAt(last), last, last); ShadowLooper.idleMainLooper();
    assertEquals("the tap reached the store", n, ((Integer) call("Store", "left", rows(LocalDate.now()))).intValue());
    v = Shadows.shadowOf(AppWidgetManager.getInstance(c)).getViewFor(w); assertEquals(n == 0 ? "All done" : n + " left", ((TextView) v.findViewById(id("left"))).getText().toString());
    AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE); assertNotNull("wakes at midnight", Shadows.shadowOf(am).peekNextScheduledAlarm());
    ((View) x.findViewById(id("add"))).performClick(); ShadowLooper.idleMainLooper(); assertEquals("app.myday.AddActivity", Shadows.shadowOf((Application) c).getNextStartedActivity().getComponent().getClassName());
  }
  @Test public void placedProgressButtons() throws Exception {
    int w = place("ProgressWidget", "w_progress"); View x = Shots.widget(c, (RemoteViews) call("Widgets", "build", c, Class.forName("app.myday.ProgressWidget"), w));
    Class<?> q = Class.forName("app.myday.ListService$Rows"); java.lang.reflect.Constructor<?> k = q.getDeclaredConstructor(Context.class, String.class); k.setAccessible(true);
    Shots.bindList(x, id("list"), (RemoteViewsService.RemoteViewsFactory) k.newInstance(c, "progress")); ListView lv = x.findViewById(id("list")); Shots.png(x, 330, 400, OUT + "placed-progress.png");
    lv.getChildAt(1).findViewById(id("plus")).performClick(); ShadowLooper.idleMainLooper(); assertEquals(3, f(((List<?>) call("Store", "progress", c)).get(1), "n"));
    lv.getChildAt(0).findViewById(id("minus")).performClick(); ShadowLooper.idleMainLooper(); assertEquals(29, f(((List<?>) call("Store", "progress", c)).get(0), "n"));
  }
  @Test public void countdownSettings() throws Exception { int w9 = place("CountWidget", "w_count"); Activity a = open("CountConfig", new Intent().putExtra("appWidgetId", w9)); ((EditText) a.findViewById(id("name"))).setText("IB exams"); find(a.getWindow().getDecorView(), "Save").performClick(); assertTrue(a.isFinishing()); assertEquals("IB exams", call("Store", "countName", c, w9)); assertEquals("Break ends", call("Store", "countName", c, 77)); }
}
