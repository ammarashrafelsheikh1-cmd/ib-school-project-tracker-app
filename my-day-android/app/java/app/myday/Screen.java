package app.myday;

import android.app.Activity;
import android.content.Context;
import android.content.res.Configuration;
import android.os.Bundle;

/** What all windows share: the look and the colour that the person chose. */
public abstract class Screen extends Activity {
    private static final int[] APP = {R.style.App, R.style.App1, R.style.App2, R.style.App3}, POP = {R.style.Pop, R.style.Pop1, R.style.Pop2, R.style.Pop3};
    private int skin;
    /** A small window over the home screen. */
    boolean pop() { return false; }
    @Override protected void attachBaseContext(Context b) {
        super.attachBaseContext(b); String l = Opt.look(b); if (l.isEmpty()) return;
        Configuration k = new Configuration(); k.fontScale = 0; // 0: not set, so the tablet's text size stays
        k.uiMode = b.getResources().getConfiguration().uiMode & ~Configuration.UI_MODE_NIGHT_MASK | (l.equals("dark") ? Configuration.UI_MODE_NIGHT_YES : Configuration.UI_MODE_NIGHT_NO); applyOverrideConfiguration(k);
    }
    @Override protected void onCreate(Bundle b) { skin = Opt.skin(this); setTheme((pop() ? POP : APP)[Opt.color(this)]); super.onCreate(b); }
    @Override protected void onResume() { super.onResume(); skinned(); }
    /** Builds the window again if the look was changed. */
    void skinned() { if (skin != Opt.skin(this)) { skin = Opt.skin(this); recreate(); } }
}
