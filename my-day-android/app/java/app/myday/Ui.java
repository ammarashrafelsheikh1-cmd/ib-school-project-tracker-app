package app.myday;

import android.app.*;
import android.content.Context;
import android.graphics.Typeface;
import android.text.*;
import android.text.InputFilter;
import android.view.*;
import android.widget.*;
import java.time.LocalDate;

/** Small builders for plain Android views. */
final class Ui {
    static int dp(Context c, float n) { return Math.round(n * c.getResources().getDisplayMetrics().density); }
    static LinearLayout box(Context c, boolean row) { LinearLayout l = new LinearLayout(c); l.setOrientation(row ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL); if (row) l.setGravity(Gravity.CENTER_VERTICAL); return l; }
    static LinearLayout card(Context c, int bg) { LinearLayout l = box(c, false); l.setBackgroundResource(bg); int p = dp(c, 18); l.setPadding(p, dp(c, 14), p, dp(c, 14)); return l; }
    static TextView text(Context c, String s, float size, int color, boolean bold) {
        TextView t = new TextView(c); t.setText(s); t.setTextSize(size); t.setTextColor(c.getColor(color)); if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD)); t.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START); return t;
    }
    static ImageView icon(Context c, int src, int bg, String says, View.OnClickListener f) {
        ImageView v = new ImageView(c); v.setImageResource(src); v.setBackgroundResource(bg); int p = dp(c, 11); v.setPadding(p, p, p, p); v.setContentDescription(says); v.setOnClickListener(f);
        LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(dp(c, 46), dp(c, 46)); q.setMarginStart(dp(c, 6)); v.setLayoutParams(q); return v;
    }
    static TextView button(Context c, String s, boolean main, View.OnClickListener f) {
        TextView t = text(c, s, 15, main ? R.color.ondeep : R.color.ink, true); t.setBackgroundResource(main ? R.drawable.pill : R.drawable.soft_pill); t.setTextAlignment(View.TEXT_ALIGNMENT_CENTER); t.setGravity(Gravity.CENTER); t.setMinHeight(dp(c, 46)); t.setPadding(dp(c, 18), 0, dp(c, 18), 0); t.setOnClickListener(f); t.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View v, android.view.accessibility.AccessibilityNodeInfo n) { super.onInitializeAccessibilityNodeInfo(v, n); n.setClassName("android.widget.Button"); } });
        return t;
    }
    static EditText field(Context c, String hint, boolean number) {
        EditText e = new EditText(c); e.setHint(hint); e.setTextSize(16); e.setTextColor(c.getColor(R.color.ink)); e.setHintTextColor(c.getColor(R.color.soft)); e.setBackgroundResource(R.drawable.field); e.setPadding(dp(c, 14), dp(c, 8), dp(c, 14), dp(c, 8)); e.setSingleLine(true); e.setMinHeight(dp(c, 48)); e.setGravity(Gravity.CENTER_VERTICAL | Gravity.START); e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(number ? 9 : 500)});
        e.setInputType(number ? InputType.TYPE_CLASS_NUMBER : InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES); return e;
    }
    /** Buttons side by side with the same width, or one under the other when a word would not fit (large text, narrow screen). */
    static final class Flow extends LinearLayout {
        Flow(Context c) { super(c); }
        @Override protected void onMeasure(int w, int h) {
            int gap = dp(getContext(), 8), n = getChildCount(), room = View.MeasureSpec.getSize(w) - gap * (n - 1); boolean row = true;
            for (int i = 0; i < n; i++) { View v = getChildAt(i); v.measure(0, 0); if (v.getMeasuredWidth() * n > room) row = false; }
            if (View.MeasureSpec.getMode(w) == View.MeasureSpec.UNSPECIFIED) row = true;
            setOrientation(row ? HORIZONTAL : VERTICAL);
            for (int i = 0; i < n; i++) { LayoutParams p = (LayoutParams) getChildAt(i).getLayoutParams(); p.width = row ? 0 : LayoutParams.MATCH_PARENT; p.weight = row ? 1 : 0; p.setMarginStart(row && i > 0 ? gap : 0); p.topMargin = !row && i > 0 ? gap : 0; p.resolveLayoutDirection(getLayoutDirection()); }
            super.onMeasure(w, h);
        }
    }
    /** For a window that deletes or replaces: a tap does not count while another app's window lies over it. */
    static AlertDialog safe(AlertDialog.Builder b) { AlertDialog d = b.show(); d.getWindow().getDecorView().setFilterTouchesWhenObscured(true); return d; }
    static void heading(TextView t) { if (android.os.Build.VERSION.SDK_INT >= 28) t.setAccessibilityHeading(true); }
    interface Day { void on(LocalDate d); }
    /** The system's date window. "least" is the first day to choose, or null. */
    static void date(Context c, LocalDate at, LocalDate least, final Day f) {
        DatePickerDialog d = new DatePickerDialog(c, new DatePickerDialog.OnDateSetListener() { @Override public void onDateSet(DatePicker v, int y, int m, int x) { f.on(LocalDate.of(y, m + 1, x)); } }, at.getYear(), at.getMonthValue() - 1, at.getDayOfMonth());
        d.getDatePicker().setMinDate(Now.start(least == null ? LocalDate.of(2020, 1, 1) : least)); d.getDatePicker().setMaxDate(Now.start(LocalDate.of(2098, 12, 31))); d.show();
    }
    static LinearLayout.LayoutParams grow() { return new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1); }
    static LinearLayout.LayoutParams wide(Context c, int top) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); p.topMargin = dp(c, top); return p; }
    static LinearLayout.LayoutParams gap(Context c, int start) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT); p.setMarginStart(dp(c, start)); return p; }
}
