package app.myday;

import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.os.Bundle;
import android.text.*;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;
import java.time.LocalDate;
import java.util.*;

/** The app itself: the day's list, progress, the week, notes, and the buttons that place widgets. */
public class MainActivity extends Activity {
    static final String[][] WIDGETS = {{"Today's list", "0"}, {"Progress", "1"}, {"Week ahead", "2"}, {"Countdown", "3"}};
    LocalDate day = LocalDate.now(), seen = day;
    LinearLayout today, progress, week; EditText input;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (b != null && b.getString("day") != null) day = LocalDate.parse(b.getString("day"));
        else fromIntent(getIntent());
        boolean two = getResources().getConfiguration().screenWidthDp >= 720;
        LinearLayout root = Ui.box(this, false); int p = Ui.dp(this, 16); root.setPadding(p, p, p, p);
        root.addView(Ui.text(this, "My day", 32, R.color.ink, true));
        LinearLayout cols = Ui.box(this, two); if (two) cols.setGravity(Gravity.TOP);
        LinearLayout a = Ui.box(this, false), z = Ui.box(this, false);
        if (two) { cols.addView(a, Ui.grow()); LinearLayout.LayoutParams q = Ui.grow(); q.setMarginStart(p); cols.addView(z, q); } else { cols.addView(a, Ui.wide(this, 0)); cols.addView(z, Ui.wide(this, 0)); }

        LinearLayout one = Ui.card(this, R.drawable.card); today = Ui.box(this, false); one.addView(today);
        LinearLayout add = Ui.box(this, true); input = Ui.field(this, "Add a task", false); input.setId(R.id.add); input.setImeOptions(EditorInfo.IME_ACTION_DONE);
        input.setOnEditorActionListener(new TextView.OnEditorActionListener() { @Override public boolean onEditorAction(TextView v, int x, KeyEvent e) { if (e != null && e.getAction() != KeyEvent.ACTION_DOWN) return true; addTask(); return true; } });
        add.addView(input, Ui.grow()); add.addView(Ui.button(this, "Add", true, new View.OnClickListener() { @Override public void onClick(View v) { addTask(); } }), Ui.gap(this, 8));
        one.addView(add, Ui.wide(this, 10)); a.addView(one, Ui.wide(this, 12));

        LinearLayout pin = Ui.card(this, R.drawable.deepcard); pin.addView(Ui.text(this, "Put a widget on your home screen", 18, R.color.ondeep, true));
        for (int i = 0; i < WIDGETS.length; i += 2) { LinearLayout r = Ui.box(this, true); for (int j = i; j < i + 2; j++) { final int n = j; LinearLayout.LayoutParams q = Ui.grow(); if (j > i) q.setMarginStart(Ui.dp(this, 8)); r.addView(Ui.button(this, WIDGETS[j][0], false, new View.OnClickListener() { @Override public void onClick(View v) { pin(n); } }), q); } pin.addView(r, Ui.wide(this, 8)); }
        a.addView(pin, Ui.wide(this, 12));

        LinearLayout c = Ui.card(this, R.drawable.card); progress = Ui.box(this, false); c.addView(progress); z.addView(c, Ui.wide(this, 12));
        week = Ui.card(this, R.drawable.tintcard); z.addView(week, Ui.wide(this, 12));
        LinearLayout n = Ui.card(this, R.drawable.card); n.addView(Ui.text(this, "Notes", 18, R.color.ink, true));
        EditText e = Ui.field(this, "Formulas to memorise, questions for your teacher", false); e.setId(R.id.empty); e.setSingleLine(false); e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES); e.setMinLines(4); e.setGravity(Gravity.TOP | Gravity.START); e.setText(Store.notes(this));
        e.addTextChangedListener(new TextWatcher() { @Override public void beforeTextChanged(CharSequence s, int x, int y, int w) {} @Override public void onTextChanged(CharSequence s, int x, int y, int w) {} @Override public void afterTextChanged(Editable s) { Store.setNotes(MainActivity.this, s.toString()); } });
        n.addView(e, Ui.wide(this, 8)); z.addView(n, Ui.wide(this, 12));

        root.addView(cols, Ui.wide(this, 0));
        root.setFocusableInTouchMode(true); // so that no field takes the keyboard at the start
        ScrollView s = new ScrollView(this); s.setId(R.id.root); s.setFillViewport(true); s.addView(root); setContentView(s);
        draw();
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); fromIntent(i); draw(); }
    void fromIntent(Intent i) { String d = i == null ? null : i.getStringExtra("day"); day = d == null ? LocalDate.now() : LocalDate.parse(d); }
    @Override protected void onResume() { super.onResume(); LocalDate n = LocalDate.now(); if (!n.equals(seen)) { if (day.equals(seen)) day = n; seen = n; } draw(); Widgets.refresh(this); }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); if (!day.equals(LocalDate.now())) b.putString("day", day.toString()); }

    void addTask() { String t = input.getText().toString(); if (t.trim().isEmpty()) return; Store.addTask(this, day, t); input.setText(""); draw(); }

    void draw() { drawToday(); drawProgress(); drawWeek(); }

    void drawToday() {
        today.removeAllViews(); List<Store.Row> rows = Store.rows(this, day); boolean now = day.equals(LocalDate.now());
        LinearLayout h = Ui.box(this, true), t = Ui.box(this, false);
        t.addView(Ui.text(this, now ? "Today, " + Store.date(day, "EEE d MMM") : Store.date(day, "EEEE d MMM"), 14, R.color.soft, false)); t.addView(Ui.text(this, Store.leftText(rows), 26, R.color.ink, true));
        h.addView(t, Ui.grow());
        if (!now) h.addView(Ui.button(this, "Today", false, new View.OnClickListener() { @Override public void onClick(View v) { day = LocalDate.now(); draw(); } }));
        h.addView(Ui.icon(this, R.drawable.prev, R.drawable.soft_pill, "Day before", new View.OnClickListener() { @Override public void onClick(View v) { day = day.minusDays(1); draw(); } }));
        h.addView(Ui.icon(this, R.drawable.next, R.drawable.soft_pill, "Day after", new View.OnClickListener() { @Override public void onClick(View v) { day = day.plusDays(1); draw(); } }));
        today.addView(h);
        for (final Store.Row r : rows) {
            LinearLayout l = Ui.box(this, true); View v = getLayoutInflater().inflate(r.done ? R.layout.row_done : R.layout.row, l, false);
            ((TextView) v.findViewById(R.id.t)).setText(r.title); TextView d = v.findViewById(R.id.d); d.setText(r.detail); d.setVisibility(r.detail.isEmpty() ? View.GONE : View.VISIBLE);
            ((ImageView) v.findViewById(R.id.bar)).setImageResource(Widgets.bar(r.color));
            v.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { Store.toggle(MainActivity.this, day, r.key); draw(); } });
            l.addView(v, Ui.grow());
            if (r.own) l.addView(Ui.icon(this, R.drawable.close, R.drawable.press, "Remove " + r.title, new View.OnClickListener() { @Override public void onClick(View x) {
                ask("Remove this task?", r.title, new Runnable() { @Override public void run() { Store.removeTask(MainActivity.this, r.key); draw(); } }); } }));
            today.addView(l);
        }
        if (rows.isEmpty()) today.addView(Ui.text(this, "Nothing planned. Rest, or add something.", 15, R.color.soft, false), Ui.wide(this, 8));
    }
    void drawProgress() {
        progress.removeAllViews(); LinearLayout h = Ui.box(this, true); h.addView(Ui.text(this, "Progress", 18, R.color.ink, true), Ui.grow());
        h.addView(Ui.button(this, "Add book", false, new View.OnClickListener() { @Override public void onClick(View v) { editBook(null); } })); progress.addView(h);
        for (final Store.Prog g : Store.progress(this)) {
            View v = getLayoutInflater().inflate(R.layout.row_prog, progress, false);
            ((TextView) v.findViewById(R.id.t)).setText(g.title); ((TextView) v.findViewById(R.id.d)).setText(g.unit + " " + g.n + " of " + g.of + " · tap to edit");
            ProgressBar b = v.findViewById(R.id.pb); b.setMax(g.of); b.setProgress(g.n);
            v.findViewById(R.id.minus).setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { Store.setProgress(MainActivity.this, g.id, -1, true); draw(); } });
            v.findViewById(R.id.plus).setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { Store.setProgress(MainActivity.this, g.id, 1, true); draw(); } });
            v.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { editBook(g); } });
            progress.addView(v);
        }
    }
    void drawWeek() {
        week.removeAllViews(); week.addView(Ui.text(this, "Week ahead", 18, R.color.ink, true));
        for (int i = 0; i < 7; i++) {
            final LocalDate d = LocalDate.now().plusDays(i); View v = getLayoutInflater().inflate(R.layout.row_week, week, false);
            ((TextView) v.findViewById(R.id.t)).setText(i == 0 ? "Today" : i == 1 ? "Tomorrow" : Store.date(d, "EEE d MMM")); ((TextView) v.findViewById(R.id.d)).setText(Plan.subjects(d));
            v.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { day = d; draw(); ((ScrollView) findViewById(R.id.root)).smoothScrollTo(0, 0); } });
            week.addView(v);
        }
    }
    void editBook(final Store.Prog g) {
        LinearLayout l = Ui.box(this, false); int p = Ui.dp(this, 20); l.setPadding(p, p, p, 0);
        final EditText t = Ui.field(this, "Name", false), n = Ui.field(this, "You are on page", true), of = Ui.field(this, "Pages in total", true);
        if (g != null) { t.setText(g.title); n.setText(String.valueOf(g.n)); of.setText(String.valueOf(g.of)); }
        String u = g == null ? "page" : g.unit;
        l.addView(t); l.addView(Ui.text(this, "You are on " + u, 13, R.color.soft, false), Ui.wide(this, 10)); l.addView(n, Ui.wide(this, 2)); l.addView(Ui.text(this, "Last " + u, 13, R.color.soft, false), Ui.wide(this, 10)); l.addView(of, Ui.wide(this, 2));
        AlertDialog.Builder b = new AlertDialog.Builder(this).setTitle(g == null ? "Add a book" : "Edit progress").setView(l).setNegativeButton("Cancel", null).setPositiveButton("Save", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) {
            String name = t.getText().toString().trim(); int total = num(of), at = num(n);
            if (name.isEmpty() || total < 1) { Toast.makeText(MainActivity.this, "It needs a name and a total", Toast.LENGTH_LONG).show(); return; }
            List<Store.Prog> all = Store.progress(MainActivity.this); Store.Prog x = null;
            if (g != null) for (Store.Prog y : all) if (y.id.equals(g.id)) x = y;
            if (x == null) { x = new Store.Prog(); x.id = "b" + System.currentTimeMillis(); x.unit = "page"; all.add(x); }
            x.title = name; x.of = total; x.n = Math.min(at, total); Store.saveProgress(MainActivity.this, all); draw(); } });
        if (g != null) b.setNeutralButton("Remove", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) {
            ask("Remove this book?", g.title, new Runnable() { @Override public void run() { List<Store.Prog> all = Store.progress(MainActivity.this); for (Iterator<Store.Prog> i = all.iterator(); i.hasNext(); ) if (i.next().id.equals(g.id)) i.remove(); Store.saveProgress(MainActivity.this, all); draw(); } }); } });
        b.show();
    }
    static int num(EditText e) { try { return Integer.parseInt(e.getText().toString().trim()); } catch (NumberFormatException x) { return 0; } }
    void ask(String q, String what, final Runnable yes) { new AlertDialog.Builder(this).setTitle(q).setMessage(what).setNegativeButton("Keep", null).setPositiveButton("Remove", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { yes.run(); } }).show(); }

    void pin(int i) {
        AppWidgetManager m = AppWidgetManager.getInstance(this); boolean ok = false;
        try { ok = m != null && m.isRequestPinAppWidgetSupported() && m.requestPinAppWidget(new ComponentName(this, Widgets.ALL[i]), null, null); } catch (RuntimeException e) { ok = false; }
        if (!ok) new AlertDialog.Builder(this).setTitle("Add it from the home screen").setMessage("1. Go to your home screen.\n2. Hold your finger on an empty spot, or pinch two fingers together.\n3. Tap Widgets (or Service widgets), and look for My day.\n4. Hold \"" + WIDGETS[i][0] + "\" and drag it to the home screen.").setPositiveButton("OK", null).show();
    }
}
