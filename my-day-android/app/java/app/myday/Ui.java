package app.myday;

import android.content.Context;
import android.graphics.Typeface;
import android.text.InputType;
import android.view.*;
import android.widget.*;

/** Small builders for plain Android views. */
final class Ui {
    static int dp(Context c, float n) { return Math.round(n * c.getResources().getDisplayMetrics().density); }
    static LinearLayout box(Context c, boolean row) { LinearLayout l = new LinearLayout(c); l.setOrientation(row ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL); if (row) l.setGravity(Gravity.CENTER_VERTICAL); return l; }
    static LinearLayout card(Context c, int bg) { LinearLayout l = box(c, false); l.setBackgroundResource(bg); int p = dp(c, 18); l.setPadding(p, dp(c, 14), p, dp(c, 14)); return l; }
    static TextView text(Context c, String s, float size, int color, boolean bold) {
        TextView t = new TextView(c); t.setText(s); t.setTextSize(size); t.setTextColor(c.getColor(color)); if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD)); return t;
    }
    static ImageView icon(Context c, int src, int bg, String says, View.OnClickListener f) {
        ImageView v = new ImageView(c); v.setImageResource(src); v.setBackgroundResource(bg); int p = dp(c, 11); v.setPadding(p, p, p, p); v.setContentDescription(says); v.setOnClickListener(f);
        LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(dp(c, 46), dp(c, 46)); q.setMarginStart(dp(c, 6)); v.setLayoutParams(q); return v;
    }
    static TextView button(Context c, String s, boolean main, View.OnClickListener f) {
        TextView t = text(c, s, 15, main ? R.color.ondeep : R.color.ink, true); t.setBackgroundResource(main ? R.drawable.pill : R.drawable.soft_pill); t.setGravity(Gravity.CENTER); t.setMinHeight(dp(c, 46)); t.setPadding(dp(c, 18), 0, dp(c, 18), 0); t.setOnClickListener(f); t.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View v, android.view.accessibility.AccessibilityNodeInfo n) { super.onInitializeAccessibilityNodeInfo(v, n); n.setClassName("android.widget.Button"); } });
        return t;
    }
    static EditText field(Context c, String hint, boolean number) {
        EditText e = new EditText(c); e.setHint(hint); e.setTextSize(16); e.setTextColor(c.getColor(R.color.ink)); e.setHintTextColor(c.getColor(R.color.soft)); e.setBackgroundResource(R.drawable.field); e.setMinHeight(dp(c, 48)); e.setPadding(dp(c, 14), dp(c, 8), dp(c, 14), dp(c, 8)); e.setSingleLine(true);
        e.setInputType(number ? InputType.TYPE_CLASS_NUMBER : InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES); return e;
    }
    static LinearLayout.LayoutParams grow() { return new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1); }
    static LinearLayout.LayoutParams wide(Context c, int top) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); p.topMargin = dp(c, top); return p; }
    static LinearLayout.LayoutParams gap(Context c, int start) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT); p.setMarginStart(dp(c, start)); return p; }
}
