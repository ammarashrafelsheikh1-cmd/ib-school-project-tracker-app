package app.myday;

import android.app.Activity;
import android.os.Bundle;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;
import java.time.LocalDate;

/** The small window that the widget's plus opens. */
public class AddActivity extends Screen {
    EditText in;
    @Override boolean pop() { return true; }
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        LinearLayout l = Ui.box(this, false); int p = Ui.dp(this, 20); l.setPadding(p, p, p, p);
        l.addView(Ui.text(this, "Add to today", 20, R.color.ink, true));
        in = Ui.field(this, "What do you need to do?", false); in.setId(R.id.t); in.setImeOptions(EditorInfo.IME_ACTION_DONE);
        in.setOnEditorActionListener(new TextView.OnEditorActionListener() { @Override public boolean onEditorAction(TextView v, int a, KeyEvent e) { if (e != null && e.getAction() != KeyEvent.ACTION_DOWN) return true; save(); return true; } });
        l.addView(in, Ui.wide(this, 14));
        LinearLayout r = Ui.box(this, true); r.setGravity(Gravity.END);
        r.addView(Ui.button(this, "Cancel", false, new View.OnClickListener() { @Override public void onClick(View v) { finish(); } }));
        r.addView(Ui.button(this, "Add", true, new View.OnClickListener() { @Override public void onClick(View v) { save(); } }), Ui.gap(this, 8));
        l.addView(r, Ui.wide(this, 16));
        setContentView(l); in.requestFocus();
    }
    void save() { if (in.getText().toString().trim().isEmpty() || isFinishing()) return; Store.addTask(this, Now.today(), in.getText().toString()); finish(); }
}
