package app.myday;

import android.app.AlertDialog;
import android.content.*;
import android.net.Uri;
import android.view.View;
import android.widget.*;
import java.io.*;
import java.time.*;

/** Save a copy, restore a copy, and undo. The files go through the system's own file window, so the app needs no permission for storage. */
final class CopyCard {
    static final int SAVE = 41, OPEN = 42;
    private final MainActivity a; final LinearLayout card; private final LinearLayout undo;

    CopyCard(MainActivity a0) {
        a = a0; card = Ui.card(a, R.drawable.card); card.addView(Ui.text(a, "Your data", 18, R.color.ink, true));
        card.addView(Ui.text(a, "A copy holds everything: tasks, ticks, study time, plan, progress, countdowns, notes and settings. Keep one in a safe place, such as your Drive.", 14, R.color.soft, false), Ui.wide(a, 2));
        card.addView(pair(Ui.button(a, "Save a copy", true, new View.OnClickListener() { @Override public void onClick(View v) { pick(SAVE); } }), Ui.button(a, "Restore a copy", false, new View.OnClickListener() { @Override public void onClick(View v) { pick(OPEN); } })), Ui.wide(a, 10));
        undo = Ui.box(a, false); card.addView(undo); draw();
    }
    private LinearLayout pair(View x, View y) { Ui.Flow r = new Ui.Flow(a); r.addView(x); r.addView(y); return r; }
    void draw() {
        undo.removeAllViews(); File f = Copy.file(a, "undo.json"); if (!f.exists()) return;
        undo.addView(Ui.text(a, "Your earlier data, from " + stamp(f.lastModified()) + ", is still here.", 14, R.color.soft, false), Ui.wide(a, 12));
        undo.addView(pair(Ui.button(a, "Put it back", false, new View.OnClickListener() { @Override public void onClick(View v) { Copy.Data d = Copy.own(a, "undo.json"); if (d == null) say("That file cannot be read", "Nothing was changed."); else confirm(d, "Put the earlier data back?"); } }),
            Ui.button(a, "Delete it", false, new View.OnClickListener() { @Override public void onClick(View v) { a.ask("Delete the earlier data?", "You keep what is in the app now.", "Delete", new Runnable() { @Override public void run() { Copy.file(a, "undo.json").delete(); a.copy.draw(); } }); } })), Ui.wide(a, 8));
    }
    static String stamp(long ms) { ZonedDateTime z = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()); return Store.date(z.toLocalDate(), "EEE d MMM yyyy") + " at " + TimerCard.hm(z); }

    private void pick(int what) {
        a.saveNotes();
        Intent i = new Intent(what == SAVE ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(what == SAVE ? "application/json" : "*/*");
        if (what == SAVE) i.putExtra(Intent.EXTRA_TITLE, "My day " + Now.today() + ".json");
        try { a.startActivityForResult(i, what); } catch (ActivityNotFoundException e) { say("No file window", "This tablet has no app to choose a file with. Turn on the Files app in Settings, then try again."); }
    }
    void result(final int what, Intent i) {
        final Uri u = i == null ? null : i.getData(); if (u == null) return;
        final Context c = a.getApplicationContext(); final String text = what == SAVE ? Copy.build(a, false) : null;
        // A file can be in the cloud, so it is read away from the screen's own thread
        new Thread("copy") { @Override public void run() {
            Copy.Data d = null; String wrong = null, no = "The file could not be " + (what == SAVE ? "written" : "read") + ".";
            try { if (what == SAVE) Copy.store(c, u, text); else d = Copy.load(c, u); }
            catch (Check.Fault e) { wrong = "This file is not a sound copy of My day (" + e.getMessage() + ")."; } catch (IOException e) { wrong = no; } catch (RuntimeException e) { wrong = no; } catch (OutOfMemoryError e) { wrong = "The file is too big."; }
            final Copy.Data d1 = d; final String w = wrong;
            a.runOnUiThread(new Runnable() { @Override public void run() {
                if (w == null && what == SAVE) Toast.makeText(c, "Copy saved", Toast.LENGTH_LONG).show();
                else if (a.isFinishing() || a.isDestroyed()) Toast.makeText(c, w == null ? "Please choose the file again" : w, Toast.LENGTH_LONG).show();
                else if (w != null) say(what == SAVE ? "No copy was saved" : "Nothing was changed", w); else confirm(d1, "Restore this copy?");
            } });
        } }.start();
    }
    private void confirm(final Copy.Data d, String q) {
        Ui.safe(new AlertDialog.Builder(a).setTitle(q).setMessage("Saved on " + stamp(d.saved) + ", with " + count(d.tasks, "task") + " and " + count(d.sessions, "study session") + ".\n\nIt takes the place of everything that is in the app now. You can undo this afterwards.")
            .setNegativeButton("Cancel", null).setPositiveButton("Replace", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface x, int w) {
                a.saveNotes(); boolean ok = Copy.restore(a, d); a.reload(); if (ok) Toast.makeText(a, "Done", Toast.LENGTH_LONG).show(); else say("It did not work", "The data could not be written. Is the storage full?"); } }));
    }
    private static String count(int n, String s) { return n + " " + s + (n == 1 ? "" : "s"); }
    private void say(String t, String m) { new AlertDialog.Builder(a).setTitle(t).setMessage(m).setPositiveButton("OK", null).show(); }
}
