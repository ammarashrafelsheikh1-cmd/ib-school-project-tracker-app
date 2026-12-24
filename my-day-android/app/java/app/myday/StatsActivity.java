package app.myday;

import android.content.res.Configuration;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import java.time.LocalDate;
import java.util.*;

/** Study time: the last 7 days, and each subject of this week next to the plan. */
public class StatsActivity extends Screen {
    @Override protected void onResume() { super.onResume(); draw(); }
    @Override public void onConfigurationChanged(Configuration n) { super.onConfigurationChanged(n); draw(); }

    void draw() {
        LinearLayout l = Ui.box(this, false), h = Ui.box(this, true); TextView t = Ui.text(this, "Stats", 28, R.color.ink, true); Ui.heading(t); h.addView(t, Ui.grow());
        h.addView(Ui.button(this, "Close", false, new View.OnClickListener() { @Override public void onClick(View v) { finish(); } })); l.addView(h);
        LocalDate now = Now.today(), first = now.minusDays(6), w = Study.week(now); long[] did = Study.days(this, first, 7); int[] plan = new int[7]; long most = 1, sum = 0;
        for (int i = 0; i < 7; i++) { for (Plan.Item x : Plan.of(this, first.plusDays(i))) plan[i] += x.minutes; most = Math.max(most, Math.max(did[i] / 60000, plan[i])); sum += did[i]; }
        LinearLayout c = card(l, "Last 7 days", Study.time(sum) + " in total. A longer bar means more time.");
        for (int i = 6; i >= 0; i--) { LocalDate d = first.plusDays(i); row(c, i == 6 ? "Today" : i == 5 ? "Yesterday" : Store.date(d, "EEE d MMM"), did[i], plan[i], most, true); }

        Study.Sum s = Study.sum(this, now); Map<String, Integer> want = new HashMap<String, Integer>(); int all = 0;
        for (int i = 0; i < 7; i++) for (Plan.Item x : Plan.of(this, w.plusDays(i))) { Integer m = want.get(x.id); want.put(x.id, (m == null ? 0 : m) + x.minutes); all += x.minutes; }
        c = card(l, "This week, by subject", Store.date(w, "EEE d MMM") + " to " + Store.date(w.plusDays(6), "EEE d MMM") + ": " + Study.time(s.week) + (all > 0 ? " of " + Plan.hours(all) + " planned" : "") + ". A full bar means that all of the plan is done.");
        for (Plan.Subject x : Study.shown(this, s)) { Integer m = want.get(x.id); int p = m == null ? 0 : m; if (p > 0 || s.week(x.id) > 0) row(c, x.title, s.week(x.id), p, p, false); }

        int p = Ui.dp(this, 16); FrameLayout f = new FrameLayout(this); f.setPadding(p, p, p, p); f.addView(l, new FrameLayout.LayoutParams(Math.min(Ui.dp(this, 680), getResources().getDisplayMetrics().widthPixels - 2 * p), -2, Gravity.CENTER_HORIZONTAL));
        ScrollView v = new ScrollView(this); v.setId(R.id.root); v.setFillViewport(true); v.addView(f); setContentView(v);
    }
    private LinearLayout card(LinearLayout to, String title, String says) { LinearLayout c = Ui.card(this, R.drawable.card); TextView t = Ui.text(this, title, 19, R.color.ink, true); Ui.heading(t); c.addView(t); c.addView(Ui.text(this, says, 14, R.color.soft, false)); to.addView(c, Ui.wide(this, 12)); return c; }
    private void row(LinearLayout to, String name, long ms, int plan, long full, boolean day) {
        View v = getLayoutInflater().inflate(R.layout.row_prog, to, false); v.findViewById(R.id.minus).setVisibility(View.GONE); v.findViewById(R.id.plus).setVisibility(View.GONE);
        ((TextView) v.findViewById(R.id.t)).setText(Store.cut(name)); ((TextView) v.findViewById(R.id.d)).setText(plan > 0 ? Study.time(ms) + " of " + Plan.hours(plan) : Study.time(ms) + (day ? ", free day" : ", not in the plan"));
        ProgressBar b = v.findViewById(R.id.pb); b.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO); if (full <= 0) b.setVisibility(View.GONE); else { b.setMax((int) full); b.setProgress((int) Math.min(full, ms / 60000)); } to.addView(v);
    }
}
