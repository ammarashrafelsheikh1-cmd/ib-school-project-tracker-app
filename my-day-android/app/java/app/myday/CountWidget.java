package app.myday;

import android.appwidget.*;
import android.content.Context;

public class CountWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { Widgets.refresh(c); }
    @Override public void onDeleted(Context c, int[] ids) { for (int id : ids) Store.dropCount(c, id); }
}
