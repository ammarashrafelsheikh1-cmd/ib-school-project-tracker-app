package app.myday;

import android.content.*;

/** A new day, a restart or a changed clock: draw the widgets again. */
public class Clock extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) { if (Widgets.BREAK.equals(i.getAction())) { Widgets.timers(c); return; } if (Bell.RING.equals(i.getAction())) { Bell.rang(c); return; } Widgets.refresh(c); Copy.daily(c); }
}
