package app.myday;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.*;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import java.time.LocalDate;

/** The name and date of one countdown widget. */
public class CountConfig extends Screen {
    int id; LocalDate day; EditText name; TextView when;
    @Override boolean pop() { return true; }
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        try { id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID); } catch (RuntimeException e) { id = AppWidgetManager.INVALID_APPWIDGET_ID; }
        setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        if (!ours()) { finish(); return; } // any app can open this window: only one of our own countdowns has settings
        day = b == null ? null : Check.dayOr(b.getString("day")); if (day == null) { Store.takeSpare(this, id); day = Store.countDay(this, id); }
        LinearLayout l = Ui.box(this, false); int p = Ui.dp(this, 20); l.setPadding(p, p, p, p);
        l.addView(Ui.text(this, "Countdown", 20, R.color.ink, true));
        name = Ui.field(this, "Name, such as IB exams", false); name.setId(R.id.name); name.setText(Store.countName(this, id)); l.addView(name, Ui.wide(this, 14));
        when = Ui.button(this, "", false, new View.OnClickListener() { @Override public void onClick(View v) { pick(); } }); l.addView(when, Ui.wide(this, 10)); show();
        l.addView(Ui.button(this, "Save", true, new View.OnClickListener() { @Override public void onClick(View v) { save(); } }), Ui.wide(this, 16));
        l.setFilterTouchesWhenObscured(true); setContentView(l);
    }
    boolean ours() { int[] all = AppWidgetManager.getInstance(this).getAppWidgetIds(new ComponentName(this, CountWidget.class)); if (all != null) for (int x : all) if (x == id) return true; return false; }
    void show() { when.setText(Store.date(day, "EEE d MMM yyyy") + "  (tap to change)"); }
    void pick() { Ui.date(this, day, null, new Ui.Day() { @Override public void on(LocalDate d) { day = d; show(); } }); }
    void save() {
        String n = name.getText().toString().trim(); Store.setCount(this, id, n.isEmpty() ? "Countdown" : n, day);
        AppWidgetManager.getInstance(this).updateAppWidget(id, Widgets.count(this, id));
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)); finish();
    }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); if (day != null) b.putString("day", day.toString()); }
}
