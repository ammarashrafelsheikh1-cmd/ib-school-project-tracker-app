package app.myday;

import android.appwidget.*;
import android.content.Context;

public class CountWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) Store.takeSpare(c, id); Widgets.draw(c, m, CountWidget.class, ids); }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, android.os.Bundle o) { Widgets.draw(c, m, CountWidget.class, new int[]{id}); }
    @Override public void onDeleted(Context c, int[] ids) { for (int id : ids) Store.dropCount(c, id); }
    @Override public void onRestored(Context c, int[] old, int[] now) { Store.moveCounts(c, old, now); }
}
