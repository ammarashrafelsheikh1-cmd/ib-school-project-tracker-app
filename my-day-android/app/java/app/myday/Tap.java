package app.myday;

import android.content.*;
import java.time.LocalDate;

/** A tap on a row of a widget. */
public class Tap extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        String key = i.getStringExtra("key"), day = i.getStringExtra("day");
        if (key == null) return;
        if (i.hasExtra("by")) Store.setProgress(c, key, i.getIntExtra("by", 0), true);
        else if (day != null) Store.toggle(c, LocalDate.parse(day), key);
    }
}
