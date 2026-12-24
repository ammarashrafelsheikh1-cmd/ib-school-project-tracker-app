package app.myday;

import android.app.AlertDialog;
import android.content.DialogInterface;
import android.text.InputFilter;
import android.view.View;
import android.widget.*;
import java.time.*;
import java.util.*;
import org.json.*;

/** Everything about one task: words, day, due date, subject and repeating. Without a task it makes a new exam or deadline. */
final class TaskWindow {
    private final MainActivity a; private final JSONObject t; private final boolean fresh; private final String was;
    private final TextView day, due, subject, rep, until; private final LinearLayout untilBox, dueBox; private final LocalDate now = Now.today();

    TaskWindow(MainActivity a0, JSONObject old) {
        a = a0; fresh = old == null; try { t = fresh ? new JSONObject().put("t", "").put("done", "").put("day", now.plusDays(7).toString()).put("due", now.plusDays(7).toString()) : new JSONObject(old.toString()); } catch (JSONException e) { throw new IllegalStateException(e); }
        was = t.optString("day"); LinearLayout l = Ui.box(a, false); int p = Ui.dp(a, 20); l.setPadding(p, p, p, p);
        final EditText w = Ui.field(a, fresh ? "Name, such as Math mock exam" : "What do you need to do?", false); w.setId(R.id.t); String s = t.optString("t"); if (s.length() > 500) w.setFilters(new InputFilter[0]); w.setText(s); w.setHorizontallyScrolling(false); w.setMaxLines(5); l.addView(w);
        day = Ui.text(a, "", 15, R.color.ink, true); if (!fresh) l.addView(day, Ui.wide(a, 14));
        Ui.Flow f = new Ui.Flow(a);
        f.addView(Ui.button(a, "Today", false, new View.OnClickListener() { @Override public void onClick(View v) { put("day", now.toString()); } }));
        f.addView(Ui.button(a, "Tomorrow", false, new View.OnClickListener() { @Override public void onClick(View v) { put("day", now.plusDays(1).toString()); } }));
        f.addView(Ui.button(a, "Another day", false, new View.OnClickListener() { @Override public void onClick(View v) { LocalDate d = LocalDate.parse(t.optString("day")); Ui.date(a, d.isBefore(now) ? now : d, now, new Ui.Day() { @Override public void on(LocalDate d) { put("day", d.toString()); } }); } })); if (!fresh) l.addView(f, Ui.wide(a, 8));
        dueBox = Ui.box(a, false); due = line(dueBox, "Due date", new View.OnClickListener() { @Override public void onClick(View v) { due(); } }); l.addView(dueBox);
        subject = line(l, "Subject", new View.OnClickListener() { @Override public void onClick(View v) { subject(); } });
        LinearLayout r = Ui.box(a, false); rep = line(r, "Repeat", new View.OnClickListener() { @Override public void onClick(View v) { repeat(); } }); if (!fresh) l.addView(r);
        untilBox = Ui.box(a, false); until = line(untilBox, "Last day", new View.OnClickListener() { @Override public void onClick(View v) { until(); } }); l.addView(untilBox); show();
        ScrollView sc = new ScrollView(a); sc.addView(l);
        final AlertDialog d = new AlertDialog.Builder(a).setTitle(fresh ? "Exam or deadline" : "Edit task").setView(sc).setNegativeButton("Cancel", null).setPositiveButton("Save", null).show();
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) {
            if (w.getText().toString().trim().isEmpty()) { w.setError("Write something first"); w.requestFocus(); return; }
            if (t.has("until") && t.optString("until").compareTo(t.optString("day")) < 0) { Toast.makeText(a, "The last day is before the first day", Toast.LENGTH_LONG).show(); return; }
            if (t.has("until") && !comes()) { Toast.makeText(a, "The last day is before the first of these days", Toast.LENGTH_LONG).show(); return; }
            put("t", w.getText().toString()); if (!fresh) ticks(); Store.saveTask(a, t); d.dismiss(); a.drawTasks(); } });
    }
    /** Is there a day between the first and the last one on which the task comes? */
    private boolean comes() { LocalDate d = LocalDate.parse(t.optString("day")); for (int i = 0; i < 7; i++) if (Store.on(t, d.plusDays(i))) return true; return false; }
    /** The ticks as they are saved now: a widget can have changed them while this window was open. */
    private void ticks() {
        JSONObject o = Store.task(a, "t" + t.optLong("id")); if (o == null) return; String today = now.toString(), day = t.optString("day");
        try {
            JSONObject on = o.has("rep") ? new JSONObject(o.getJSONObject("on").toString()) : new JSONObject();
            if (t.has("rep")) { if (!o.has("rep") && o.optString("done").equals(today)) on.put(today, 1); t.put("on", on).put("done", ""); return; }
            if (!o.has("rep")) { t.put("done", was.equals(day) ? o.optString("done") : ""); return; } // on another day it is open again
            t.put("done", on.has(day) ? day : ""); boolean past = false; for (Iterator<String> i = on.keys(); i.hasNext(); ) if (i.next().compareTo(today) < 0) past = true;
            if (!past) return; // else the days before today stay as they were, and a single task goes on from here
            on.remove(today); String y = now.minusDays(1).toString(); JSONObject before = new JSONObject(o.toString()).put("on", on); if (!o.has("until") || o.optString("until").compareTo(y) > 0) before.put("until", y);
            Store.saveTask(a, before); t.remove("id");
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    private TextView line(LinearLayout to, String what, View.OnClickListener f) { to.addView(Ui.text(a, what, 14, R.color.soft, false), Ui.wide(a, 14)); TextView b = Ui.button(a, "", false, f); to.addView(b, Ui.wide(a, 4)); b.setTag(what); return b; }
    private void put(String k, Object v) { try { t.put(k, v); } catch (JSONException e) { throw new IllegalStateException(e); } show(); }
    private static String long_(String d) { return Store.date(LocalDate.parse(d), "EEE d MMM yyyy"); }
    private static void say(TextView v, String s) { v.setText(s); if (v.getTag() != null) v.setContentDescription(v.getTag() + ": " + s); }
    private void show() {
        String d = t.optString("day"); boolean r = t.has("rep"); if (day == null || until == null) return;
        say(day, (r ? "From " : d.equals(was) ? "Day: " : "Move to ") + (d.equals(now.toString()) ? "today, " : d.equals(now.plusDays(1).toString()) ? "tomorrow, " : "") + long_(d));
        say(due, t.has("due") ? long_(t.optString("due")) : "None"); dueBox.setVisibility(r ? View.GONE : View.VISIBLE);
        say(subject, t.has("s") ? Plan.title(a, t.optString("s")) : "None"); String e = r ? Store.repeats(without()) : "does not repeat"; say(rep, e.substring(0, 1).toUpperCase(Locale.UK) + e.substring(1));
        untilBox.setVisibility(r ? View.VISIBLE : View.GONE); say(until, t.has("until") ? long_(t.optString("until")) : "No end");
    }
    private JSONObject without() { try { JSONObject o = new JSONObject(t.toString()); o.remove("until"); return o; } catch (JSONException e) { throw new IllegalStateException(e); } }
    private void date(final String k, String clear) {
        LocalDate d = t.has(k) ? LocalDate.parse(t.optString(k)) : now; final Ui.Day set = new Ui.Day() { @Override public void on(LocalDate x) { if (k.equals("due") && (fresh || t.has("due") && t.optString("due").equals(t.optString("day")))) put("day", x.toString()); put(k, x.toString()); } };
        if (!t.has(k) || fresh) { Ui.date(a, d.isBefore(now) ? now : d, now, set); return; }
        final LocalDate at = d.isBefore(now) ? now : d;
        new AlertDialog.Builder(a).setItems(new CharSequence[]{"Choose a date", clear}, new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface x, int i) { if (i == 0) Ui.date(a, at, now, set); else { t.remove(k); show(); } } }).show();
    }
    private void due() { date("due", "No due date"); }
    private void until() { date("until", "No end"); }
    private void subject() {
        final List<String> id = new ArrayList<String>(), n = new ArrayList<String>(); id.add(null); n.add("None"); for (Plan.Subject s : Plan.all(a)) if (!s.off && !s.id.equals(Plan.OTHER) && !s.id.equals("read")) { id.add(s.id); n.add(s.title); }
        new AlertDialog.Builder(a).setTitle("Subject").setItems(n.toArray(new String[0]), new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface x, int i) { if (i == 0) { t.remove("s"); show(); } else put("s", id.get(i)); } }).show();
    }
    private void repeat() {
        String[] n = new String[7]; final boolean[] on = new boolean[7]; for (int i = 0; i < 7; i++) n[i] = DayOfWeek.of(i + 1).getDisplayName(java.time.format.TextStyle.FULL, Locale.UK);
        JSONArray r = t.optJSONArray("rep"); if (r != null) for (int i = 0; i < r.length(); i++) on[r.optInt(i) - 1] = true;
        new AlertDialog.Builder(a).setTitle("Repeat on").setMultiChoiceItems(n, on, new DialogInterface.OnMultiChoiceClickListener() { @Override public void onClick(DialogInterface d, int i, boolean x) { on[i] = x; } })
            .setNeutralButton("Every day", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { Arrays.fill(on, true); days(on); } })
            .setNegativeButton("Cancel", null).setPositiveButton("OK", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { days(on); } }).show();
    }
    private void days(boolean[] on) {
        JSONArray r = new JSONArray(); for (int i = 0; i < 7; i++) if (on[i]) r.put(i + 1);
        if (r.length() == 0 && !t.has("rep")) return;
        if (r.length() == 0) { t.remove("rep"); t.remove("on"); t.remove("until"); if (LocalDate.parse(t.optString("day")).isBefore(now)) put("day", now.toString()); show(); return; }
        if (!t.has("rep")) { // it was a single task: it starts today at the earliest
            t.remove("due"); if (LocalDate.parse(t.optString("day")).isBefore(now)) put("day", now.toString());
        }
        put("rep", r);
    }
}
