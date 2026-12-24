package app.myday;

import android.appwidget.*;
import android.content.Context;

public class TodayWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { Widgets.draw(c, m, TodayWidget.class, ids); }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, android.os.Bundle o) { Widgets.draw(c, m, TodayWidget.class, new int[]{id}); }
}
