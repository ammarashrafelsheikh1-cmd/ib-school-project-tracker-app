package app.myday;

import android.Manifest;
import android.app.TimePickerDialog;
import android.content.*;
import android.content.res.Configuration;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import java.util.Locale;

/** The settings. Each choice is saved and used at once. */
public class SettingsActivity extends Screen {
    interface Pick { void on(int i); }
    @Override protected void onCreate(Bundle b) { super.onCreate(b); draw(); }
    @Override public void onConfigurationChanged(Configuration n) { super.onConfigurationChanged(n); draw(); }

    void draw() {
        LinearLayout l = Ui.box(this, false), h = Ui.box(this, true); TextView t = Ui.text(this, "Settings", 28, R.color.ink, true); Ui.heading(t); h.addView(t, Ui.grow());
        h.addView(Ui.button(this, "Close", false, new View.OnClickListener() { @Override public void onClick(View v) { finish(); } })); l.addView(h);

        LinearLayout c = card(l, "Look", "For the app and the widgets."); final String[] looks = {"", "light", "dark"}; String is = Opt.look(this);
        choice(c, "Light or dark", new String[]{"Same as the tablet", "Light", "Dark"}, is.equals("light") ? 1 : is.equals("dark") ? 2 : 0, new Pick() { @Override public void on(int i) { save("look", looks[i]); skinned(); } });
        choice(c, "Colour", new String[]{"Purple", "Blue", "Green", "Rose"}, Opt.color(this), new Pick() { @Override public void on(int i) { save("color", i); skinned(); } });

        c = card(l, "Widgets", "");
        choice(c, "Size of the words", new String[]{"Normal", "Large"}, Opt.big(this) ? 1 : 0, new Pick() { @Override public void on(int i) { save("big", i == 1); } });
        choice(c, "What you ticked, on the Today widget", new String[]{"Show", "Hide"}, Opt.hide(this) ? 1 : 0, new Pick() { @Override public void on(int i) { save("hide", i == 1); } });

        c = card(l, "Morning reading", "If you hide it, your plan still keeps it.");
        choice(c, "In the lists and the timer", new String[]{"Show", "Hide"}, Opt.reading(this) ? 0 : 1, new Pick() { @Override public void on(int i) { save("noread", i == 1); } });

        c = card(l, "Break timer", "When you have studied this long without a break, also in more than one subject, the timer tells you to take one. It makes no sound."); final int[] f0 = {0, 25, 45, 60, 90}, r0 = {5, 10, 15, 20};
        choice(c, "Study for", new String[]{"Off", "25 min", "45 min", "1 h", "1 h 30"}, find(f0, Opt.focus(this)), new Pick() { @Override public void on(int i) { save("focus", i == 0 ? null : f0[i]); } });
        choice(c, "Then a break of", new String[]{"5 min", "10 min", "15 min", "20 min"}, find(r0, Opt.rest(this)), new Pick() { @Override public void on(int i) { save("rest", r0[i]); } });

        c = card(l, "Daily reminder", "One notification a day, if something is left on the list. It can come some minutes late. Some Huawei tablets stop it to save the battery."); final int bell = Opt.bell(this);
        choice(c, "Remind me", new String[]{"Off", "On"}, bell < 0 ? 0 : 1, new Pick() { @Override public void on(int i) { if (i == 0) bell(-1); else if (Opt.bell(SettingsActivity.this) < 0) turnOn(); } });
        if (bell >= 0) {
            TextView b = Ui.button(this, String.format(Locale.UK, "%d:%02d  (tap to change)", bell / 60, bell % 60), false, new View.OnClickListener() { @Override public void onClick(View v) {
                new TimePickerDialog(SettingsActivity.this, new TimePickerDialog.OnTimeSetListener() { @Override public void onTimeSet(TimePicker w, int h, int m) { bell(h * 60 + m); } }, bell / 60, bell % 60, true).show(); } }); c.addView(b, Ui.wide(this, 8));
            if (!Bell.allowed(this)) blocked(c);
        } else if (refused) blocked(c);

        int p = Ui.dp(this, 16); FrameLayout f = new FrameLayout(this); f.setPadding(p, p, p, p); f.addView(l, new FrameLayout.LayoutParams(Math.min(Ui.dp(this, 680), getResources().getDisplayMetrics().widthPixels - 2 * p), -2, Gravity.CENTER_HORIZONTAL));
        View old = findViewById(R.id.root); final int y = old == null ? 0 : old.getScrollY(); final ScrollView s = new ScrollView(this); s.setId(R.id.root); s.setFillViewport(true); s.addView(f); setContentView(s); if (y > 0) s.post(new Runnable() { @Override public void run() { s.scrollTo(0, y); } });
    }
    private boolean refused; // the person said no to Android's question, or the tablet blocks our notifications
    private void bell(int minute) { Bell.choose(this, minute); refused = false; draw(); }
    /** Android's question comes only here, when the person turns the reminder on. */
    private void turnOn() { if (Bell.allowed(this)) bell(17 * 60); else if (Build.VERSION.SDK_INT >= 33 && !refused) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1); else { refused = true; draw(); } }
    @Override public void onRequestPermissionsResult(int what, String[] p, int[] r) { super.onRequestPermissionsResult(what, p, r); if (what != 1) return; if (Bell.allowed(this)) bell(17 * 60); else { refused = true; draw(); } }
    @Override protected void onRestart() { super.onRestart(); draw(); }
    private void blocked(LinearLayout c) {
        c.addView(Ui.text(this, "The tablet does not let My day show notifications. You can allow it in the tablet's settings.", 14, R.color.ink, false), Ui.wide(this, 10));
        c.addView(Ui.button(this, "Open the tablet's settings", true, new View.OnClickListener() { @Override public void onClick(View v) { refused = false; try { startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())); } catch (ActivityNotFoundException e) { Toast.makeText(SettingsActivity.this, "Open the tablet's settings and look for My day", Toast.LENGTH_LONG).show(); } } }), Ui.wide(this, 8));
    }
    private static int find(int[] a, int x) { for (int i = 0; i < a.length; i++) if (a[i] == x) return i; return -1; }
    void save(String k, Object v) { Opt.put(this, k, v); }
    private LinearLayout card(LinearLayout to, String title, String says) {
        LinearLayout c = Ui.card(this, R.drawable.card); TextView t = Ui.text(this, title, 19, R.color.ink, true); Ui.heading(t); c.addView(t); if (!says.isEmpty()) c.addView(Ui.text(this, says, 14, R.color.soft, false)); to.addView(c, Ui.wide(this, 12)); return c;
    }
    /** Buttons of which one is chosen. */
    private void choice(LinearLayout to, String what, String[] names, int at, final Pick f) {
        to.addView(Ui.text(this, what, 15, R.color.soft, false), Ui.wide(this, 10)); Ui.Flow row = new Ui.Flow(this); final TextView[] b = new TextView[names.length];
        for (int i = 0; i < names.length; i++) { final int n = i; row.addView(b[i] = Ui.button(this, names[i], i == at, new View.OnClickListener() { @Override public void onClick(View v) { mark(b, n); f.on(n); } })); b[i].setTag(what + " " + names[i]); }
        mark(b, at); to.addView(row, Ui.wide(this, 4));
    }
    private void mark(TextView[] b, int at) { for (int i = 0; i < b.length; i++) { b[i].setSelected(i == at); b[i].setBackgroundResource(i == at ? R.drawable.pill : R.drawable.soft_pill); b[i].setTextColor(getColor(i == at ? R.color.ondeep : R.color.ink)); } }
}
