package app.myday;

import android.appwidget.*;
import android.content.Context;

public class WeekWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { Widgets.draw(c, m, WeekWidget.class, ids); }
}
