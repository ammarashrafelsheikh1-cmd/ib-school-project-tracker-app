package app.myday;

import android.appwidget.*;
import android.content.Context;

public class TimerWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { Widgets.draw(c, m, TimerWidget.class, ids); }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, android.os.Bundle o) { Widgets.draw(c, m, TimerWidget.class, new int[]{id}); }
}
