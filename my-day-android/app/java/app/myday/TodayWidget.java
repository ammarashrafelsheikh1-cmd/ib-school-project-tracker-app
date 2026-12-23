package app.myday;

import android.appwidget.*;
import android.content.Context;

public class TodayWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { Widgets.refresh(c); }
}
