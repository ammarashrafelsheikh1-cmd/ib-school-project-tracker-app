package app.myday;

import android.content.*;
import java.time.LocalDate;

/** A tap on a widget. The details come from outside the app, so each one is checked. */
public class Tap extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        String key, day, start, stop; int by; boolean step;
        try { key = i.getStringExtra("key"); day = i.getStringExtra("day"); start = i.getStringExtra("start"); stop = i.getStringExtra("stop"); step = i.hasExtra("by"); by = i.getIntExtra("by", 0); } catch (RuntimeException e) { return; }
        if (start != null) { Study.start(c, start); return; }
        if (stop != null) { Study.stop(c, stop); return; }
        if (key == null) return;
        LocalDate d = Check.dayOr(day);
        if (step) { if (by == 1 || by == -1) Store.setProgress(c, key, by, true); }
        else if (d != null && i.hasExtra("on")) Store.tick(c, d, key, i.getBooleanExtra("on", true)); // the wanted state, so that a second tap on a list that is not drawn again yet changes nothing
        else if (d != null) Store.toggle(c, d, key);
    }
}
