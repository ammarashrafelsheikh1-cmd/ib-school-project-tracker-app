package app.myday;

import android.app.*; import android.appwidget.*; import android.content.*; import android.view.*; import android.widget.*;
import java.time.*; import java.util.*;
import org.junit.*; import org.robolectric.*; import org.robolectric.android.controller.ActivityController; import org.robolectric.shadows.*;

/** What the tests share: a clock to move, and ways to find and tap things as a person does. */
public class Kit {
    static final String OUT = "/home/user/myday-android/out/shots/";
    Context c;
    @Before public void clean() { c = RuntimeEnvironment.getApplication(); Now.shift = 0; Now.upShift = 0; for (String n : new String[]{"safe.json", "undo.json"}) Copy.file(c, n).delete(); android.provider.Settings.Global.putInt(c.getContentResolver(), "boot_count", 3); }
    @After public void clockBack() { Now.shift = 0; Now.upShift = 0; }
    /** Moves the wall clock to a local time; the time since start does not move. */
    void at(String local) { Now.shift = LocalDateTime.parse(local).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli() - System.currentTimeMillis(); }
    void pass(long minutes) { Now.shift += minutes * 60000; Now.upShift += minutes * 60000; }
    SharedPreferences p() { return Store.p(c); }
    void put(String k, String v) { p().edit().putString(k, v).commit(); }

    static View find(View v, String text) {
        if (v.getVisibility() != View.VISIBLE) return null;
        if (v instanceof TextView && text.contentEquals(((TextView) v).getText().toString().replace('\u00a0', ' ')) || v.getContentDescription() != null && text.contentEquals(v.getContentDescription())) return v;
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) { View x = find(((ViewGroup) v).getChildAt(i), text); if (x != null) return x; }
        return null;
    }
    static void tap(View root, String text) { View v = find(root, text); Assert.assertNotNull("not on the screen: " + text + "\n" + words(root), v); while (!v.isClickable() && v.getParent() instanceof View) v = (View) v.getParent(); v.performClick(); idle(); }
    static String words(View v) { if (v.getVisibility() != View.VISIBLE) return ""; if (v instanceof TextView) return "[" + ((TextView) v).getText().toString().replace('\u00a0', ' ') + "]"; StringBuilder b = new StringBuilder(); if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) b.append(words(((ViewGroup) v).getChildAt(i))); return b.toString(); }
    static void idle() { ShadowLooper.idleMainLooper(); }
    static AlertDialog dialog() { return (AlertDialog) ShadowDialog.getLatestDialog(); }
    static void press(int which) { dialog().getButton(which).performClick(); idle(); }
    <T extends Activity> ActivityController<T> start(Class<T> k, Intent i) { ActivityController<T> a = Robolectric.buildActivity(k, i).setup(); idle(); return a; }
    MainActivity main() { return start(MainActivity.class, new Intent()).get(); }
    static View root(Activity a) { return a.getWindow().getDecorView(); }
    int place(Class<? extends AppWidgetProvider> k, int layout) { int w = Shadows.shadowOf(AppWidgetManager.getInstance(c)).createWidget(k, layout); idle(); return w; }
    View placed(int w) { return Shadows.shadowOf(AppWidgetManager.getInstance(c)).getViewFor(w); }
    /** A widget as the home screen shows it, with its rows. */
    View home(Class<?> k, int id, String kind) { View x = shots.Shots.widget(c, Widgets.build(c, k, id)); if (kind != null) shots.Shots.bindList(x, R.id.list, new ListService.Rows(c, kind)); return x; }
    void tapRow(View widget, int i) { ListView l = widget.findViewById(R.id.list); if (l.getChildCount() == 0) lay(widget, 330, 900); l.performItemClick(l.getChildAt(i), i, i); idle(); }
    void lay(View v, int w, int h) { float d = v.getResources().getDisplayMetrics().density; for (int i = 0; i < 2; i++) { v.measure(View.MeasureSpec.makeMeasureSpec((int) (w * d), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec((int) (h * d), View.MeasureSpec.EXACTLY)); v.layout(0, 0, (int) (w * d), (int) (h * d)); } }
}
