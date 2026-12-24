package app.myday;

import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.content.res.Configuration;
import android.os.*;
import android.text.*;
import android.text.InputFilter;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;
import java.time.LocalDate;
import java.util.*;
import org.json.JSONObject;

/** The app itself: the day's list, the study timer, progress, the week, notes, the person's data, and the buttons that place widgets. */
public class MainActivity extends Screen {
    static final String[] WIDGETS = {"Today's list", "Progress", "Week ahead", "Countdown", "Study timer"};
    static final int MANY = 60;
    LocalDate day = Now.today(), seen = day; boolean all, fresh;
    LinearLayout today, coming, progress, week, notice; EditText input, notes; TextView left, edit; TimerCard timer; CopyCard copy;
    private final Handler later = new Handler(Looper.getMainLooper());
    private final Runnable redraw = new Runnable() { @Override public void run() { draw(); } }, keepNotes = new Runnable() { @Override public void run() { saveNotes(); } };
    /** A widget that is used while the app is on the screen too (split screen) changes the list here. */
    private final SharedPreferences.OnSharedPreferenceChangeListener change = new SharedPreferences.OnSharedPreferenceChangeListener() { @Override public void onSharedPreferenceChanged(SharedPreferences p, String k) { if (!"notes".equals(k)) { later.removeCallbacks(redraw); later.post(redraw); } } };

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); light = night(); Copy.rescue(this);
        if (b != null) { LocalDate d = Check.dayOr(b.getString("day")); if (d != null) day = d; } else if ((getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) fromIntent(getIntent());
        build(); draw(); fresh = true;
        if (b == null && GuideActivity.due(this)) startActivity(new Intent(this, GuideActivity.class).putExtra("welcome", true));
    }
    private void build() {
        boolean two = getResources().getConfiguration().screenWidthDp >= 720;
        LinearLayout root = Ui.box(this, false); int p = Ui.dp(this, 16); root.setPadding(p, p, p, p);
        TextView settings = Ui.button(this, "Settings", false, new View.OnClickListener() { @Override public void onClick(View v) { startActivity(new Intent(MainActivity.this, SettingsActivity.class)); } });
        TextView help = Ui.button(this, "How to use", false, new View.OnClickListener() { @Override public void onClick(View v) { startActivity(new Intent(MainActivity.this, GuideActivity.class)); } });
        TextView title = Ui.text(this, "My day", 32, R.color.ink, true); Configuration k = getResources().getConfiguration();
        if (k.screenWidthDp / k.fontScale >= 480) { LinearLayout top = Ui.box(this, true); top.addView(title, Ui.grow()); top.addView(settings); top.addView(help, Ui.gap(this, 8)); root.addView(top); }
        else { root.addView(title); Ui.Flow f = new Ui.Flow(this); f.addView(settings); f.addView(help); root.addView(f, Ui.wide(this, 6)); }
        notice = Ui.box(this, false); root.addView(notice);
        LinearLayout cols = Ui.box(this, two); if (two) cols.setGravity(Gravity.TOP);
        LinearLayout a = Ui.box(this, false), z = Ui.box(this, false);
        if (two) { cols.addView(a, Ui.grow()); LinearLayout.LayoutParams q = Ui.grow(); q.setMarginStart(p); cols.addView(z, q); } else { cols.addView(a, Ui.wide(this, 0)); cols.addView(z, Ui.wide(this, 0)); }

        LinearLayout one = Ui.card(this, R.drawable.card); today = Ui.box(this, false); one.addView(today);
        LinearLayout add = Ui.box(this, true); input = Ui.field(this, "Add a task", false); input.setId(R.id.add); input.setImeOptions(EditorInfo.IME_ACTION_DONE);
        input.setOnEditorActionListener(new TextView.OnEditorActionListener() { @Override public boolean onEditorAction(TextView v, int x, KeyEvent e) { if (e != null && e.getAction() != KeyEvent.ACTION_DOWN) return true; addTask(); return true; } });
        add.addView(input, Ui.grow()); add.addView(Ui.button(this, "Add", true, new View.OnClickListener() { @Override public void onClick(View v) { addTask(); } }), Ui.gap(this, 8));
        one.addView(add, Ui.wide(this, 10));
        edit = Ui.button(this, "", false, new View.OnClickListener() { @Override public void onClick(View v) { startActivity(new Intent(MainActivity.this, PlanActivity.class).putExtra("day", day.toString())); } }); one.addView(edit, Ui.wide(this, 8)); a.addView(one, Ui.wide(this, 12));

        timer = new TimerCard(this); a.addView(timer.card, Ui.wide(this, 12));

        LinearLayout pin = Ui.card(this, R.drawable.deepcard); pin.addView(Ui.text(this, "Put a widget on your home screen", 18, R.color.ondeep, true));
        for (int i = 0; i < WIDGETS.length; i += 2) { Ui.Flow r = new Ui.Flow(this); for (int j = i; j < Math.min(i + 2, WIDGETS.length); j++) { final int n = j; r.addView(Ui.button(this, WIDGETS[j], false, new View.OnClickListener() { @Override public void onClick(View v) { pin(n); } })); } pin.addView(r, Ui.wide(this, 8)); }
        a.addView(pin, Ui.wide(this, 12));

        coming = Ui.card(this, R.drawable.card); z.addView(coming, Ui.wide(this, 12));
        LinearLayout c = Ui.card(this, R.drawable.card); progress = Ui.box(this, false); c.addView(progress); z.addView(c, Ui.wide(this, 12));
        week = Ui.card(this, R.drawable.tintcard); z.addView(week, Ui.wide(this, 12));
        LinearLayout n = Ui.card(this, R.drawable.card); n.addView(Ui.text(this, "Notes", 18, R.color.ink, true));
        notes = Ui.field(this, "Formulas to memorise, questions for your teacher", false); notes.setId(R.id.empty); notes.setFilters(new InputFilter[0]); notes.setSingleLine(false); notes.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES); notes.setMinLines(4); notes.setGravity(Gravity.TOP | Gravity.START); notes.setText(Store.notes(this)); notes.setSaveEnabled(false); // the saved notes are the only truth
        notes.addTextChangedListener(new TextWatcher() { @Override public void beforeTextChanged(CharSequence s, int x, int y, int w) {} @Override public void onTextChanged(CharSequence s, int x, int y, int w) {} @Override public void afterTextChanged(Editable s) { later.removeCallbacks(keepNotes); later.postDelayed(keepNotes, 800); } });
        n.addView(notes, Ui.wide(this, 8)); z.addView(n, Ui.wide(this, 12));
        copy = new CopyCard(this); z.addView(copy.card, Ui.wide(this, 12));

        root.addView(cols, Ui.wide(this, 0));
        root.setFocusableInTouchMode(true); // so that no field takes the keyboard at the start
        ScrollView s = new ScrollView(this); s.setId(R.id.root); s.setFillViewport(true); s.addView(root); setContentView(s);
    }
    /** The tablet was turned: the same content in one or two columns. An open question stays open. */
    @Override public void onConfigurationChanged(Configuration n) {
        super.onConfigurationChanged(n); int k = night(); if (k != light) { light = k; if (hasWindowFocus()) { recreate(); return; } old = true; } saveNotes(); String typed = input.getText().toString(); boolean in = input.hasFocus(), no = notes.hasFocus(); int at = Math.max(0, (no ? notes : input).getSelectionStart()); timer.pause();
        build(); draw(); input.setText(typed); if (in || no) { EditText e = no ? notes : input; e.requestFocus(); e.setSelection(Math.min(at, e.length())); }
    }
    /** The tablet went to light or dark. While a question is open its words stay; the window is built again when it closes. */
    private int light; private boolean old;
    private int night() { return getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK; }
    @Override public void onWindowFocusChanged(boolean on) { super.onWindowFocusChanged(on); if (on && old) { old = false; recreate(); } }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); fromIntent(i); draw(); }
    /** Any app can open this window, so what comes with the call is only used if it is a sound date. */
    void fromIntent(Intent i) { LocalDate d = null; try { d = i == null ? null : Check.dayOr(i.getStringExtra("day")); } catch (RuntimeException e) { /* today */ } day = d == null ? Now.today() : d; }
    /** The day on the screen changes at midnight, also when no timer runs. Nothing listens while the app is not on the screen. */
    private final BroadcastReceiver tick = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { if (newDay()) draw(); else if (timer.resting()) timer.draw(); } };
    @Override protected void onStart() { super.onStart(); IntentFilter f = new IntentFilter(Intent.ACTION_TIME_TICK); f.addAction(Intent.ACTION_TIME_CHANGED); f.addAction(Intent.ACTION_TIMEZONE_CHANGED); registerReceiver(tick, f); Store.p(this).registerOnSharedPreferenceChangeListener(change); }
    @Override protected void onResume() {
        super.onResume(); if (newDay() || !fresh) draw(); fresh = false;
        later.post(new Runnable() { @Override public void run() { Widgets.refresh(MainActivity.this); Copy.daily(MainActivity.this); } }); // after the first picture, so that the app opens at once
    }
    @Override protected void onPause() { super.onPause(); saveNotes(); }
    @Override protected void onStop() { super.onStop(); timer.pause(); unregisterReceiver(tick); Store.p(this).unregisterOnSharedPreferenceChangeListener(change); later.removeCallbacks(redraw); }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); if (!day.equals(Now.today())) b.putString("day", day.toString()); }
    @Override protected void onActivityResult(int what, int result, Intent i) { super.onActivityResult(what, result, i); if (result == RESULT_OK && (what == CopyCard.SAVE || what == CopyCard.OPEN)) copy.result(what, i); }

    boolean newDay() { LocalDate n = Now.today(); if (n.equals(seen)) return false; if (day.equals(seen)) day = n; seen = n; return true; }
    void newMinute() { if (newDay()) draw(); else timer.draw(); }
    void saveNotes() { later.removeCallbacks(keepNotes); if (notes != null) Store.setNotes(this, notes.getText().toString()); }
    /** After a restore: everything on the screen comes from the new data. */
    void reload() { notes.setText(Store.notes(this)); later.removeCallbacks(keepNotes); draw(); skinned(); }

    void addTask() { String t = input.getText().toString(); if (t.trim().isEmpty()) return; Store.addTask(this, day, t); input.setText(""); drawTasks(); }

    /** The change that was just made here is on the screen already. */
    void drawn() { later.removeCallbacks(redraw); }
    void draw() { drawNotice(); drawToday(); drawComing(); timer.draw(); drawProgress(); drawWeek(); copy.draw(); drawn(); }

    void drawNotice() {
        notice.removeAllViews(); if (!Store.mend(this)) return;
        LinearLayout l = Ui.card(this, R.drawable.suncard); l.addView(Ui.text(this, "A part of your saved data could not be read", 17, R.color.onsun, true));
        l.addView(Ui.text(this, "The rest is here and works. The part that could not be read was not deleted: it also goes into every copy that you save.", 14, R.color.onsun, false), Ui.wide(this, 4));
        l.addView(Ui.button(this, "OK", true, new View.OnClickListener() { @Override public void onClick(View v) { Store.p(MainActivity.this).edit().putString("badseen", "1").commit(); notice.removeAllViews(); drawn(); } }), Ui.wide(this, 10)); notice.addView(l, Ui.wide(this, 12));
    }
    void drawToday() {
        today.removeAllViews(); List<Store.Row> rows = Store.rows(this, day); boolean now = day.equals(Now.today());
        LinearLayout h = Ui.box(this, true), t = Ui.box(this, false);
        t.addView(Ui.text(this, now ? "Today, " + Store.date(day, "EEE d MMM") : Store.date(day, day.getYear() == Now.today().getYear() ? "EEEE d MMM" : "EEE d MMM yyyy"), 14, R.color.soft, false)); left = Ui.text(this, Store.leftText(rows), 26, R.color.ink, true); t.addView(left);
        h.addView(t, Ui.grow());
        if (!now) h.addView(Ui.button(this, "Today", false, new View.OnClickListener() { @Override public void onClick(View v) { go(Now.today()); } }));
        h.addView(Ui.icon(this, R.drawable.prev, R.drawable.soft_pill, "Day before", new View.OnClickListener() { @Override public void onClick(View v) { go(day.minusDays(1)); } }));
        h.addView(Ui.icon(this, R.drawable.next, R.drawable.soft_pill, "Day after", new View.OnClickListener() { @Override public void onClick(View v) { go(day.plusDays(1)); } }));
        today.addView(h); int n = all ? rows.size() : Math.min(rows.size(), MANY);
        for (final Store.Row r : rows.subList(0, n)) {
            LinearLayout l = Ui.box(this, true); final View v = getLayoutInflater().inflate(R.layout.row, l, false); ((TextView) v.findViewById(R.id.t)).setMaxLines(8); ((TextView) v.findViewById(R.id.d)).setMaxLines(8); bind(v, r);
            v.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) {
                Store.toggle(MainActivity.this, day, r.key); List<Store.Row> is = Store.rows(MainActivity.this, day); // only this row and the number change
                for (Store.Row y : is) if (y.key.equals(r.key)) { bind(v, y); left.setText(Store.leftText(is)); if (!y.due.isEmpty()) drawComing(); drawn(); return; }
                drawToday(); drawn(); } });
            l.addView(v, Ui.grow());
            if (r.own) {
                l.addView(Ui.icon(this, R.drawable.pencil, R.drawable.press, "Edit " + r.title, new View.OnClickListener() { @Override public void onClick(View x) { new TaskWindow(MainActivity.this, Store.task(MainActivity.this, r.key)); } }));
                l.addView(Ui.icon(this, R.drawable.close, R.drawable.press, "Remove " + r.title, new View.OnClickListener() { @Override public void onClick(View x) {
                    JSONObject t = Store.task(MainActivity.this, r.key); ask("Remove this task?", r.title + (t != null && t.has("rep") ? "\n\nIt repeats, and goes away from every day, with its ticks. To keep the days before, give it an end date with the pencil." : ""), "Remove", new Runnable() { @Override public void run() { Store.removeTask(MainActivity.this, r.key); drawTasks(); } }); } }));
            }
            today.addView(l);
        }
        if (n < rows.size()) today.addView(Ui.button(this, "Show " + (rows.size() - n) + " more", false, new View.OnClickListener() { @Override public void onClick(View v) { all = true; drawToday(); } }), Ui.wide(this, 8));
        if (rows.isEmpty()) today.addView(Ui.text(this, "Nothing planned. Rest, or add something.", 15, R.color.soft, false), Ui.wide(this, 8));
        edit.setText(now ? "Change today's plan" : "Change this day's plan");
    }
    private void go(LocalDate d) { if (d.getYear() < 2000 || d.getYear() > 2099) return; day = d; all = false; drawToday(); }
    private void bind(View v, Store.Row r) {
        TextView t = v.findViewById(R.id.t), d = v.findViewById(R.id.d); t.setText(r.title); t.setTextColor(getColor(r.done ? R.color.soft : R.color.ink)); d.setText(r.detail); d.setVisibility(r.detail.isEmpty() ? View.GONE : View.VISIBLE);
        ImageView k = v.findViewById(R.id.tick); k.setImageResource(r.done ? R.drawable.tick_on : R.drawable.tick_off); k.setContentDescription(r.done ? "Done" : "Not done");
        ((ImageView) v.findViewById(R.id.bar)).setImageResource(Widgets.bar(r.color));
    }
    /** After a task was changed. */
    void drawTasks() { drawToday(); drawComing(); drawn(); }
    void drawComing() {
        coming.removeAllViews(); boolean big = getResources().getConfiguration().fontScale > 1.4f; LinearLayout h = Ui.box(this, !big); h.addView(Ui.text(this, "Coming up", 18, R.color.ink, true), big ? Ui.wide(this, 0) : Ui.grow()); // with very large letters the button goes below
        h.addView(Ui.button(this, "Add exam or deadline", false, new View.OnClickListener() { @Override public void onClick(View v) { new TaskWindow(MainActivity.this, null); } })); coming.addView(h);
        List<Store.Row> l = Store.coming(this); if (l.isEmpty()) coming.addView(Ui.text(this, "Exams and tasks with a due date show here.", 15, R.color.soft, false), Ui.wide(this, 6));
        for (final Store.Row r : l.subList(0, Math.min(l.size(), 8))) {
            View v = getLayoutInflater().inflate(R.layout.row_timer, coming, false); ((TextView) v.findViewById(R.id.t)).setText(r.title); ((TextView) v.findViewById(R.id.t)).setMaxLines(3); ((TextView) v.findViewById(R.id.d)).setText(r.detail); ((ImageView) v.findViewById(R.id.bar)).setImageResource(Widgets.bar(r.color));
            v.setBackground(null); ImageView g = v.findViewById(R.id.go); g.setImageResource(R.drawable.pencil); g.setBackgroundResource(R.drawable.press); g.setContentDescription("Edit " + r.title); g.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { new TaskWindow(MainActivity.this, Store.task(MainActivity.this, r.key)); } }); coming.addView(v);
        }
        if (l.size() > 8) coming.addView(Ui.text(this, "and " + (l.size() - 8) + " more after these", 14, R.color.soft, false), Ui.wide(this, 4));
    }
    void drawProgress() {
        progress.removeAllViews(); LinearLayout h = Ui.box(this, true); h.addView(Ui.text(this, "Progress", 18, R.color.ink, true), Ui.grow());
        h.addView(Ui.button(this, "Add book", false, new View.OnClickListener() { @Override public void onClick(View v) { editBook(null); } })); progress.addView(h);
        for (final Store.Prog g : Store.progress(this)) {
            final View v = getLayoutInflater().inflate(R.layout.row_prog, progress, false); show(v, g);
            View less = v.findViewById(R.id.minus), more = v.findViewById(R.id.plus); less.setContentDescription("One less, " + g.title); more.setContentDescription("One more, " + g.title);
            less.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { step(v, g.id, -1); } });
            more.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { step(v, g.id, 1); } });
            v.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { for (Store.Prog y : Store.progress(MainActivity.this)) if (y.id.equals(g.id)) { editBook(y); return; } } });
            progress.addView(v);
        }
    }
    private void step(View v, String id, int by) { Store.setProgress(this, id, by, true); for (Store.Prog g : Store.progress(this)) if (g.id.equals(id)) show(v, g); drawn(); }
    private static void show(View v, Store.Prog g) {
        ((TextView) v.findViewById(R.id.t)).setText(Store.cut(g.title)); ((TextView) v.findViewById(R.id.d)).setText(Store.cut(g.unit) + " " + g.n + " of " + g.of + " · tap to edit"); ((TextView) v.findViewById(R.id.d)).setMaxLines(3);
        ProgressBar b = v.findViewById(R.id.pb); b.setMax(g.of); b.setProgress(g.n);
    }
    void drawWeek() {
        week.removeAllViews(); LinearLayout h = Ui.box(this, true); h.addView(Ui.text(this, "Week ahead", 18, R.color.ink, true), Ui.grow());
        h.addView(Ui.button(this, "Change plan", false, new View.OnClickListener() { @Override public void onClick(View v) { startActivity(new Intent(MainActivity.this, PlanActivity.class)); } })); week.addView(h);
        for (int i = 0; i < 7; i++) {
            final LocalDate d = Now.today().plusDays(i); View v = getLayoutInflater().inflate(R.layout.row_week, week, false);
            ((TextView) v.findViewById(R.id.t)).setText(i == 0 ? "Today" : i == 1 ? "Tomorrow" : Store.date(d, "EEE d MMM")); ((TextView) v.findViewById(R.id.d)).setText(Plan.subjects(this, d));
            v.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { go(d); ((ScrollView) findViewById(R.id.root)).smoothScrollTo(0, 0); } });
            week.addView(v);
        }
    }
    void editBook(final Store.Prog g) {
        LinearLayout l = Ui.box(this, false); int p = Ui.dp(this, 20); l.setPadding(p, p, p, 0);
        final EditText t = Ui.field(this, "Name", false), n = Ui.field(this, "You are on page", true), of = Ui.field(this, "Pages in total", true);
        if (g != null) { t.setText(g.title); n.setText(String.valueOf(g.n)); of.setText(String.valueOf(g.of)); }
        String u = g == null ? "page" : g.unit;
        l.addView(t); l.addView(Ui.text(this, "You are on " + u, 13, R.color.soft, false), Ui.wide(this, 10)); l.addView(n, Ui.wide(this, 2)); l.addView(Ui.text(this, "Last " + u, 13, R.color.soft, false), Ui.wide(this, 10)); l.addView(of, Ui.wide(this, 2));
        ScrollView s = new ScrollView(this); s.addView(l);
        AlertDialog.Builder b = new AlertDialog.Builder(this).setTitle(g == null ? "Add a book" : "Edit progress").setView(s).setNegativeButton("Cancel", null).setPositiveButton("Save", null);
        if (g != null) b.setNeutralButton("Remove", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) {
            ask("Remove this book?", Store.cut(g.title), "Remove", new Runnable() { @Override public void run() { List<Store.Prog> all = Store.progress(MainActivity.this); for (Iterator<Store.Prog> i = all.iterator(); i.hasNext(); ) if (i.next().id.equals(g.id)) i.remove(); Store.saveProgress(MainActivity.this, all); drawProgress(); drawn(); } }); } });
        final AlertDialog d = b.show(); d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) {
            String name = t.getText().toString().trim(); int total = num(of), at = num(n);
            if (name.isEmpty()) { t.setError("It needs a name"); t.requestFocus(); return; }
            if (total < 1) { of.setError("It needs a total"); of.requestFocus(); return; }
            List<Store.Prog> all = Store.progress(MainActivity.this); Store.Prog x = null;
            if (g != null) for (Store.Prog y : all) if (y.id.equals(g.id)) x = y;
            if (x == null) { x = new Store.Prog(); x.id = "b" + Now.ms(); x.unit = "page"; all.add(x); }
            x.title = name; x.of = total; x.n = Math.min(at, total); Store.saveProgress(MainActivity.this, all); d.dismiss(); drawProgress(); drawn(); } });
    }
    static int num(EditText e) { try { return Integer.parseInt(e.getText().toString().trim()); } catch (NumberFormatException x) { return 0; } }
    void ask(String q, String what, String yes, final Runnable then) { Ui.safe(new AlertDialog.Builder(this).setTitle(q).setMessage(what).setNegativeButton("Keep", null).setPositiveButton(yes, new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { then.run(); } })); }

    void pin(int i) {
        AppWidgetManager m = AppWidgetManager.getInstance(this); boolean ok = false;
        try { ok = m != null && m.isRequestPinAppWidgetSupported() && m.requestPinAppWidget(new ComponentName(this, Widgets.ALL[i]), null, null); } catch (RuntimeException e) { ok = false; }
        if (!ok) { byHand(i); return; }
        // "true" only means that the home screen got the question. If no question came up and no widget was placed, say how to do it by hand.
        final int n = i, had = m.getAppWidgetIds(new ComponentName(this, Widgets.ALL[i])).length;
        later.postDelayed(new Runnable() { @Override public void run() { if (hasWindowFocus() && AppWidgetManager.getInstance(MainActivity.this).getAppWidgetIds(new ComponentName(MainActivity.this, Widgets.ALL[n])).length == had) byHand(n); } }, 1500);
    }
    void byHand(int i) {
        new AlertDialog.Builder(this).setTitle("Add it from the home screen").setMessage("1. Go to your home screen.\n2. Pinch two fingers together on an empty spot, or hold one finger there.\n3. Tap Widgets or Service widgets. Look for My day in the list; it can be further down, or under More widgets or Other apps.\n4. Hold \"" + WIDGETS[i] + "\" and drag it to the home screen.").setPositiveButton("OK", null).show();
    }
}
