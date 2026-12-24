package app.myday;

import android.appwidget.*;
import android.content.Context;

public class ProgressWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { Widgets.draw(c, m, ProgressWidget.class, ids); }
}
