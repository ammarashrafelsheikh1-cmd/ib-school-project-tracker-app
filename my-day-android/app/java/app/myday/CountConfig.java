package app.myday;

import android.app.*;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import java.time.LocalDate;

/** The name and date of one countdown widget. */
public class CountConfig extends Activity {
    int id; LocalDate day; EditText name; TextView when;
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }
        day = b != null ? LocalDate.parse(b.getString("day")) : Store.countDay(this, id);
        LinearLayout l = Ui.box(this, false); int p = Ui.dp(this, 20); l.setPadding(p, p, p, p);
        l.addView(Ui.text(this, "Countdown", 20, R.color.ink, true));
        name = Ui.field(this, "Name, such as IB exams", false); name.setId(R.id.name); name.setText(Store.countName(this, id)); l.addView(name, Ui.wide(this, 14));
        when = Ui.button(this, "", false, new View.OnClickListener() { @Override public void onClick(View v) { pick(); } }); l.addView(when, Ui.wide(this, 10)); show();
        l.addView(Ui.button(this, "Save", true, new View.OnClickListener() { @Override public void onClick(View v) { save(); } }), Ui.wide(this, 16));
        setContentView(l);
    }
    void show() { when.setText(Store.date(day, "EEE d MMM yyyy") + "  (tap to change)"); }
    void pick() {
        new DatePickerDialog(this, new DatePickerDialog.OnDateSetListener() { @Override public void onDateSet(DatePicker v, int y, int m, int d) { day = LocalDate.of(y, m + 1, d); show(); } }, day.getYear(), day.getMonthValue() - 1, day.getDayOfMonth()).show();
    }
    void save() {
        String n = name.getText().toString().trim(); Store.setCount(this, id, n.isEmpty() ? "Countdown" : n, day);
        AppWidgetManager.getInstance(this).updateAppWidget(id, Widgets.count(this, id));
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)); finish();
    }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); if (day != null) b.putString("day", day.toString()); }
}
