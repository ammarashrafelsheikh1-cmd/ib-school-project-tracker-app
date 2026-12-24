package app.myday;

import android.app.*;
import android.content.DialogInterface;
import android.os.Bundle;
import android.text.*;
import android.text.InputFilter;
import android.view.*;
import android.widget.*;
import java.time.*;
import java.util.*;
import org.json.*;

/** Change the plan: of one day (extra "day"), or the usual plan from a date on. Nothing is saved before Save. */
public class PlanActivity extends Activity {
    /** What is being edited: {"items": [...]} or {"plan": {...}}, and the subjects. */
    private JSONObject draft; private String first; LocalDate day;
    private LinearLayout body; private JSONObject open;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); day = Check.dayOr(getIntent().getStringExtra("day"));
        try {
            draft = new JSONObject(); JSONArray s = new JSONArray(); for (Plan.Subject x : Plan.all(this)) if (!x.id.equals(Plan.OTHER)) { JSONObject o = new JSONObject().put("id", x.id).put("t", x.title).put("c", x.color); if (x.off) o.put("off", 1); s.put(o); }
            draft.put("subj", s); if (day == null) draft.put("plan", Plan.usual(this)); else draft.put("items", Plan.edit(this, day));
            first = draft.toString(); if (b != null && b.getString("draft") != null) draft = new JSONObject(b.getString("draft"));
        } catch (JSONException e) { throw new IllegalStateException(e); }
        ScrollView sc = new ScrollView(this); sc.setId(R.id.root); sc.setFillViewport(true); FrameLayout f = new FrameLayout(this); int p = Ui.dp(this, 16); f.setPadding(p, p, p, p);
        body = Ui.box(this, false); body.setFocusableInTouchMode(true); f.addView(body, new FrameLayout.LayoutParams(width(), -2, Gravity.CENTER_HORIZONTAL)); sc.addView(f); setContentView(sc); draw();
    }
    /** Lines of text do not get wider than this on a tablet. */
    private int width() { return Math.min(getResources().getDisplayMetrics().widthPixels - Ui.dp(this, 32), Ui.dp(this, 720)); }
    @Override public void onConfigurationChanged(android.content.res.Configuration n) { super.onConfigurationChanged(n); body.getLayoutParams().width = width(); body.requestLayout(); }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putString("draft", draft.toString()); }
    @Override public void onBackPressed() {
        if (draft.toString().equals(first)) { super.onBackPressed(); return; }
        new AlertDialog.Builder(this).setTitle("Leave without saving?").setNegativeButton("Stay", null).setPositiveButton("Leave", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { finish(); } }).show();
    }

    private JSONArray subjects() { return draft.optJSONArray("subj"); }
    private JSONObject subject(String id) { for (int i = 0; i < subjects().length(); i++) if (subjects().optJSONObject(i).optString("id").equals(id)) return subjects().optJSONObject(i); return new JSONObject(); }
    private static void put(JSONObject o, String k, Object v) { try { o.put(k, v); } catch (JSONException e) { throw new IllegalStateException(e); } }

    private void draw() {
        View had = getCurrentFocus(); if (had != null) had.clearFocus();
        body.removeAllViews();
        body.addView(Ui.text(this, day == null ? "Usual plan" : "Plan for " + Store.date(day, "EEE d MMM"), 28, R.color.ink, true));
        if (day != null) {
            body.addView(Ui.text(this, "This changes only this one day.", 15, R.color.soft, false));
            final JSONArray a = draft.optJSONArray("items"); LinearLayout c = Ui.card(this, R.drawable.card); body.addView(c, Ui.wide(this, 12)); items(c, a, true);
            Ui.Flow f = new Ui.Flow(this);
            if (a.length() > 0) f.addView(Ui.button(this, "Make it a free day", false, new View.OnClickListener() { @Override public void onClick(View v) { put(draft, "items", new JSONArray()); draw(); } }));
            if (Store.map(this, "days").has(day.toString())) f.addView(Ui.button(this, "Back to the usual plan", false, new View.OnClickListener() { @Override public void onClick(View v) { Plan.saveDay(PlanActivity.this, day, null, null); finish(); } }));
            body.addView(f, Ui.wide(this, 12));
        } else usual();
        Ui.Flow end = new Ui.Flow(this); end.addView(Ui.button(this, "Cancel", false, new View.OnClickListener() { @Override public void onClick(View v) { onBackPressed(); } })); end.addView(Ui.button(this, "Save", true, new View.OnClickListener() { @Override public void onClick(View v) { save(); } })); body.addView(end, Ui.wide(this, 16));
    }
    private void usual() {
        final JSONObject p = draft.optJSONObject("plan"); final JSONArray days = p.optJSONArray("days"); final LocalDate from = LocalDate.parse(p.optString("from")), now = Now.today();
        body.addView(Ui.text(this, days.length() == 1 ? "Each study day has the same subjects." : "The study days take turns: Day 1, Day 2, and so on, then Day 1 again. A free day does not use up a turn.", 15, R.color.soft, false));
        LinearLayout c = Ui.card(this, R.drawable.tintcard); body.addView(c, Ui.wide(this, 12));
        StringBuilder free = new StringBuilder(); for (DayOfWeek w : DayOfWeek.values()) if (isFree(p, w.getValue())) free.append(free.length() == 0 ? "" : ", ").append(name(w));
        line(c, "Free days", free.length() == 0 ? "None" : free.toString(), new View.OnClickListener() { @Override public void onClick(View v) { pickFree(p); } });
        line(c, "This plan starts on", (from.equals(now) ? "Today, " : "") + Store.date(from, "EEE d MMM yyyy"), new View.OnClickListener() { @Override public void onClick(View v) { Ui.date(PlanActivity.this, from, now, new Ui.Day() { @Override public void on(LocalDate d) { put(p, "from", d.toString()); draw(); } }); } });
        if (days.length() > 1) line(c, "The first study day is", "Day " + (p.optInt("first") + 1), new View.OnClickListener() { @Override public void onClick(View v) {
            CharSequence[] n = new CharSequence[days.length()]; for (int i = 0; i < n.length; i++) n[i] = "Day " + (i + 1) + ": " + names(days.optJSONArray(i));
            new AlertDialog.Builder(PlanActivity.this).setTitle("The first study day is").setItems(n, new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int i) { put(p, "first", i); draw(); } }).show(); } });
        for (int i = 0; i < days.length(); i++) {
            final int n = i; LinearLayout d = Ui.card(this, R.drawable.card), h = Ui.box(this, true); h.addView(Ui.text(this, "Day " + (i + 1), 20, R.color.ink, true), Ui.grow());
            if (days.length() > 1) h.addView(Ui.icon(this, R.drawable.close, R.drawable.press, "Remove Day " + (i + 1), new View.OnClickListener() { @Override public void onClick(View v) { days.remove(n); int f = p.optInt("first"); put(p, "first", f > n ? f - 1 : f >= days.length() ? 0 : f); draw(); } }));
            d.addView(h); items(d, days.optJSONArray(i), false); body.addView(d, Ui.wide(this, 12));
        }
        if (days.length() < 14) body.addView(Ui.button(this, "Add another study day", false, new View.OnClickListener() { @Override public void onClick(View v) { days.put(new JSONArray()); draw(); } }), Ui.wide(this, 12));
        LinearLayout s = Ui.card(this, R.drawable.card); s.addView(Ui.text(this, "Your subjects", 20, R.color.ink, true));
        for (int i = 0; i < subjects().length(); i++) {
            final JSONObject o = subjects().optJSONObject(i); if (o.has("off")) continue; LinearLayout r = Ui.box(this, true); r.addView(bar(o)); LinearLayout.LayoutParams g = Ui.grow(); g.setMarginStart(Ui.dp(this, 10)); r.addView(Ui.text(this, o.optString("t"), 16, R.color.ink, true), g);
            r.addView(Ui.icon(this, R.drawable.pencil, R.drawable.press, "Rename " + o.optString("t"), new View.OnClickListener() { @Override public void onClick(View v) { rename(o, null); } }));
            r.addView(Ui.icon(this, R.drawable.close, R.drawable.press, "Take " + o.optString("t") + " off the list", new View.OnClickListener() { @Override public void onClick(View v) {
                put(o, "off", 1); for (int i = 0; i < days.length(); i++) { JSONArray a = days.optJSONArray(i); for (int j = a.length() - 1; j >= 0; j--) if (a.optJSONObject(j).optString("s").equals(o.optString("id"))) a.remove(j); } draw(); } })); s.addView(r);
        }
        s.addView(Ui.button(this, "New subject", false, new View.OnClickListener() { @Override public void onClick(View v) { rename(null, null); } }), Ui.wide(this, 8)); body.addView(s, Ui.wide(this, 12));
    }
    private void line(LinearLayout to, String what, String is, View.OnClickListener f) { to.addView(Ui.text(this, what, 14, R.color.soft, false), Ui.wide(this, to.getChildCount() == 0 ? 0 : 10)); to.addView(Ui.button(this, is, false, f), Ui.wide(this, 4)); }
    private static String name(DayOfWeek w) { return w.getDisplayName(java.time.format.TextStyle.FULL, Locale.UK); }
    private static boolean isFree(JSONObject p, int day) { JSONArray f = p.optJSONArray("free"); for (int i = 0; i < f.length(); i++) if (f.optInt(i) == day) return true; return false; }
    private void pickFree(final JSONObject p) {
        String[] n = new String[7]; final boolean[] on = new boolean[7]; for (int i = 0; i < 7; i++) { n[i] = name(DayOfWeek.of(i + 1)); on[i] = isFree(p, i + 1); }
        new AlertDialog.Builder(this).setTitle("Free days").setMultiChoiceItems(n, on, new DialogInterface.OnMultiChoiceClickListener() { @Override public void onClick(DialogInterface d, int i, boolean x) { on[i] = x; } }).setNegativeButton("Cancel", null)
            .setPositiveButton("OK", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { JSONArray f = new JSONArray(); for (int i = 0; i < 7; i++) if (on[i]) f.put(i + 1); put(p, "free", f); draw(); } }).show();
    }
    private String names(JSONArray a) { StringBuilder b = new StringBuilder(); for (int i = 0; i < a.length(); i++) if (!a.optJSONObject(i).optString("s").equals("read")) b.append(b.length() == 0 ? "" : ", ").append(subject(a.optJSONObject(i).optString("s")).optString("t")); return b.length() == 0 ? "no subjects" : b.toString(); }
    private ImageView bar(JSONObject s) { ImageView v = new ImageView(this); v.setImageResource(Widgets.bar(s.optString("c"))); v.setLayoutParams(new LinearLayout.LayoutParams(Ui.dp(this, 6), Ui.dp(this, 36))); v.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO); return v; }

    /** The subjects of one day. */
    private void items(LinearLayout to, final JSONArray a, boolean text) {
        if (a.length() == 0) to.addView(Ui.text(this, day == null ? "No subjects yet." : "A free day: nothing planned.", 15, R.color.soft, false), Ui.wide(this, 4));
        for (int i = 0; i < a.length(); i++) {
            final int n = i; final JSONObject o = a.optJSONObject(i); final boolean read = o.optString("s").equals("read"); JSONObject s = subject(o.optString("s")); String t = s.optString("t", "Other");
            LinearLayout r = Ui.box(this, true); r.addView(bar(s)); LinearLayout.LayoutParams g = Ui.grow(); g.setMarginStart(Ui.dp(this, 10));
            boolean tight = getResources().getConfiguration().screenWidthDp / getResources().getConfiguration().fontScale < 300; TextView n1 = Ui.text(this, t, 16, R.color.ink, true); // large text on a narrow screen: the name gets its own line
            if (tight) { to.addView(n1, Ui.wide(this, 12)); r.addView(new Space(this), g); } else r.addView(n1, g);
            final EditText m = Ui.field(this, read ? "auto" : "Minutes", true); m.setContentDescription("Minutes for " + t); if (o.optInt("m") > 0) m.setText(String.valueOf(o.optInt("m"))); m.setTag(o);
            m.addTextChangedListener(new Text() { @Override void now(String x) { int v = MainActivity.num(m); put(o, "m", v); } }); r.addView(m, new LinearLayout.LayoutParams(Ui.dp(this, 96 * Math.min(1.5f, getResources().getConfiguration().fontScale)), -2)); r.addView(Ui.text(this, "min", 14, R.color.soft, false), Ui.gap(this, 6));
            r.addView(Ui.icon(this, R.drawable.close, R.drawable.press, "Take " + t + " off this day", new View.OnClickListener() { @Override public void onClick(View v) { a.remove(n); draw(); } })); to.addView(r, Ui.wide(this, 8));
            if (o == open) { open = null; m.requestFocus(); }
            if (text) { EditText d = Ui.field(this, read ? "Fajr to sunrise" : "What to do, such as pages 20 to 35", false); d.setContentDescription("What to do for " + t); if (o.optString("d").length() > 500) d.setFilters(new InputFilter[0]); d.setText(o.optString("d")); d.setHorizontallyScrolling(false); d.setMaxLines(4); d.addTextChangedListener(new Text() { @Override void now(String x) { put(o, "d", x); } }); to.addView(d, Ui.wide(this, 6)); }
        }
        to.addView(Ui.button(this, "Add a subject", false, new View.OnClickListener() { @Override public void onClick(View v) { choose(a); } }), Ui.wide(this, 12));
    }
    private abstract static class Text implements TextWatcher { abstract void now(String s); @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {} @Override public void onTextChanged(CharSequence s, int a, int b, int c) {} @Override public void afterTextChanged(Editable s) { now(s.toString()); } }
    private void choose(final JSONArray a) {
        final List<String> ids = new ArrayList<String>(), names = new ArrayList<String>(); Set<String> had = new HashSet<String>(); for (int i = 0; i < a.length(); i++) had.add(a.optJSONObject(i).optString("s"));
        for (int i = 0; i < subjects().length(); i++) { JSONObject o = subjects().optJSONObject(i); if (!o.has("off") && !had.contains(o.optString("id"))) { ids.add(o.optString("id")); names.add(o.optString("t")); } }
        names.add("New subject");
        new AlertDialog.Builder(this).setTitle("Add a subject").setItems(names.toArray(new String[0]), new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int i) { if (i < ids.size()) add(a, ids.get(i)); else rename(null, a); } }).show();
    }
    private void add(JSONArray a, String id) { for (int i = 0; i < a.length(); i++) if (a.optJSONObject(i).optString("s").equals(id)) { draw(); return; } // the day has it already
        JSONObject o = new JSONObject(); put(o, "s", id); put(o, "m", id.equals("read") ? 0 : 60); put(o, "d", ""); a.put(o); open = o; draw(); }
    /** A new name for a subject, or a new subject (o is null), which then also goes on the day "to". */
    private void rename(final JSONObject o, final JSONArray to) {
        final EditText t = Ui.field(this, "Name, such as English", false); t.setId(R.id.name); t.setFilters(new InputFilter[]{new InputFilter.LengthFilter(60)}); if (o != null) t.setText(o.optString("t")); FrameLayout f = new FrameLayout(this); int p = Ui.dp(this, 20); f.setPadding(p, p, p, 0); f.addView(t);
        final AlertDialog d = new AlertDialog.Builder(this).setTitle(o == null ? "New subject" : "Rename").setView(f).setNegativeButton("Cancel", null).setPositiveButton("OK", null).show();
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) {
            String n = t.getText().toString().trim(); if (n.isEmpty()) { t.setError("It needs a name"); return; }
            JSONObject same = null; for (int i = 0; i < subjects().length(); i++) { JSONObject x = subjects().optJSONObject(i); if (x != o && x.optString("t").equalsIgnoreCase(n)) same = x; }
            if (same != null && (o != null || !same.has("off"))) { t.setError("You have this one already"); return; }
            JSONObject x = o != null ? o : same;
            if (x == null) { x = new JSONObject(); put(x, "id", "s" + Now.ms()); put(x, "c", "x" + (Math.max(0, subjects().length() - Plan.SUBJECTS.length) % 3 + 1)); subjects().put(x); }
            put(x, "t", n); x.remove("off"); d.dismiss(); if (to != null) add(to, x.optString("id")); else draw(); } });
    }

    private void save() {
        List<JSONArray> all = new ArrayList<JSONArray>(); if (day != null) all.add(draft.optJSONArray("items")); else for (int i = 0; i < draft.optJSONObject("plan").optJSONArray("days").length(); i++) all.add(draft.optJSONObject("plan").optJSONArray("days").optJSONArray(i));
        for (JSONArray a : all) for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); int m = o.optInt("m"); if (m > 1440 || m < 1 && !o.optString("s").equals("read")) { EditText e = body.findViewWithTag(o); e.setError("Between 1 and 1440 minutes"); e.requestFocus(); return; } }
        if (day == null) for (JSONArray a : all) if (a.length() == 0) { Toast.makeText(this, "One study day has no subjects. Add one, or remove that day.", Toast.LENGTH_LONG).show(); return; }
        JSONArray s = subjects(); try { if (new JSONObject(first).getJSONArray("subj").toString().equals(s.toString())) s = null; } catch (JSONException e) { throw new IllegalStateException(e); }
        try { if (day != null) Plan.saveDay(this, day, draft.optJSONArray("items"), s); else Plan.saveUsual(this, draft.optJSONObject("plan"), s); }
        catch (Check.Fault e) { new AlertDialog.Builder(this).setTitle("This plan cannot be saved").setMessage("Nothing was changed. The reason: " + e.getMessage() + ".").setPositiveButton("OK", null).show(); return; }
        finish();
    }
}
