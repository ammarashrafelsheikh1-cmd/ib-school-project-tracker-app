package app.myday;

import static org.junit.Assert.*;
import android.appwidget.*; import android.content.*; import android.os.Bundle; import android.view.*; import android.widget.*;
import java.time.*; import java.util.*;
import org.junit.*; import org.junit.runner.RunWith; import org.robolectric.*; import org.robolectric.annotation.*;

/** Pictures: the widgets at their smallest size and with large text, and the pictures for the widget list. */
@RunWith(RobolectricTestRunner.class) @Config(sdk = 33) @GraphicsMode(GraphicsMode.Mode.NATIVE)
public class LookTest extends Kit {
    static final Object[][] W = {{TodayWidget.class, "today", 180, 110, 250, 180}, {ProgressWidget.class, "progress", 230, 110, 250, 110}, {WeekWidget.class, "week", 180, 110, 180, 180}, {CountWidget.class, null, 110, 80, 110, 110}, {TimerWidget.class, "timer", 180, 110, 250, 180}};
    @Test @Config(qualifiers = "w800dp-h1280dp-port-xhdpi") public void widgetList() { for (String n : new String[]{"today", "progress", "week", "count", "timer"}) { View v = LayoutInflater.from(new ContextThemeWrapper(c, android.R.style.Theme_DeviceDefault)).inflate(c.getResources().getIdentifier("p_" + n, "layout", "app.myday"), new FrameLayout(c), false); boolean s = n.equals("count"); shots.Shots.png(v, s ? 110 : n.equals("week") ? 180 : 250, s ? 110 : n.equals("progress") ? 190 : n.equals("week") ? 180 : n.equals("timer") ? 215 : 230, OUT + "i_" + n + ".png"); } }
    void small(String s, float font) {
        at("2026-12-26T10:00"); android.content.res.Configuration k = new android.content.res.Configuration(c.getResources().getConfiguration()); k.fontScale = font; c.getResources().updateConfiguration(k, null);
        Store.addTask(c, Now.today(), "Print the lab report and ask about question 14"); Study.start(c, "math"); pass(65);
        for (Object[] x : W) for (int i = 2; i < 6; i += 2) { int id = Shadows.shadowOf(AppWidgetManager.getInstance(c)).createWidget(cast(x[0]), R.layout.w_week); Bundle b = new Bundle(); b.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, (Integer) x[i + 1]); b.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, (Integer) x[i]); AppWidgetManager.getInstance(c).updateAppWidgetOptions(id, b); View v = home((Class<?>) x[0], id, (String) x[1]); shots.Shots.png(v, (Integer) x[i], (Integer) x[i + 1], OUT + "min/" + ((Class<?>) x[0]).getSimpleName() + (i == 2 ? "-min" : "-default") + s + ".png"); }
    }
    @SuppressWarnings("unchecked") static Class<? extends AppWidgetProvider> cast(Object o) { return (Class<? extends AppWidgetProvider>) o; }
    @Test @Config(qualifiers = "w800dp-h1280dp-port-xhdpi") public void smallest() { small("", 1); }
    @Test @Config(qualifiers = "w800dp-h1280dp-port-xhdpi") public void smallestLargeText() { small("-1.3", 1.3f); }
    @Test @Config(qualifiers = "w800dp-h1280dp-port-xhdpi") public void smallestHugeText() { small("-2", 2f); }
}
