package app.myday;

import android.app.Activity;
import android.content.Context;
import android.content.res.Configuration;
import android.os.Bundle;
import android.view.*;
import android.widget.*;

/** The help. With "welcome" it is a few cards for the first opening; without it, everything on one page. */
public class GuideActivity extends Screen {
    static final String[][] NEW = {
        {"Welcome to My day", "Your study day in one place: what to do today, your own tasks, your study time and your books.\n\nThis takes one minute."},
        {"Put it on your home screen", "In the app, look for \"Put a widget on your home screen\" and tap a name, such as Today's list.\n\nThen you can see your day and tick things without opening the app."},
        {"Tick, add, start", "Tap a line to tick it.\n\nWrite a task under the list and tap Add. In the widget, tap the plus.\n\nTap the play button of a subject when you start to study. Tap it again when you stop."},
        {"Your data stays on this tablet", "The app does not use the internet and needs no account.\n\nTap \"Save a copy\" from time to time, and keep the file in a safe place.\n\nIf you need help, tap \"How to use\" at the top."}};
    static final String[][] UPDATE = {
        {"My day has new things", "Everything that you saved is still here.\n\nThis takes one minute."},
        {"A study timer", "Tap the play button of a subject when you start to study. Tap it again when you stop.\n\nYou see your time today and this week. There is a new widget for it too."},
        {"Your own plan", "Tap \"Change plan\" to choose the subjects, the minutes and the free days. So the app also works after the break.\n\nThe pencil next to a task changes its words or moves it to another day."},
        {"Save a copy", "Tap \"Save a copy\" from time to time, and keep the file in a safe place.\n\nIf you need help, tap \"How to use\" at the top."}};
    static final String[][] HELP = {
        {"Put a widget on the home screen", "1. In the app, find \"Put a widget on your home screen\".\n2. Tap the widget that you want. If a question comes up, say yes.\n\nIf nothing comes up:\n1. Go to the home screen.\n2. Pinch two fingers together on an empty spot, or hold one finger there.\n3. Tap Widgets or Service widgets.\n4. Look for My day in the list. It can be further down, or under More widgets.\n5. Hold the widget and drag it to the home screen.\n\nTo make a widget bigger, hold it and pull its edge."},
        {"Tick what you did", "Tap a line, in the app or in the Today widget. Tap it again if it was a mistake.\n\nThe arrows at the top show the day before and the day after. In \"Week ahead\" you can tap a day to open it."},
        {"Your own tasks", "Write it under \"Add a task\" and tap Add. In the Today widget, tap the plus.\n\nThe pencil changes the words, or moves the task to tomorrow or another day. The cross removes it.\n\nA task that you did not finish is not lost. It stays on the list of today, with the day it came from, until you tick it."},
        {"Tasks that repeat, exams and deadlines","To repeat a task, tap its pencil, then the button under \"Repeat\". Choose the days, or every day. You can also give it a last day. Each day has its own tick, and a day that you missed does not come back.\n\nFor an exam or a deadline, tap \"Add exam or deadline\" next to \"Coming up\". You can also give a due date and a subject to any task, with its pencil. \"Coming up\" shows the nearest first, and what is late."},
        {"Study timer", "Tap the play button of a subject to start. Tap the stop button when you stop. Only one subject can run: if you start another one, the first one stops and is saved.\n\nIt goes on when you close the app, and also if the tablet turns off.\n\nDid you forget to stop or to start? Tap Sessions. Tap a session to correct or delete it, or tap Add time.\n\n\"25 min of 3 h\" means: 25 minutes done, 3 hours in the plan. A week goes from Friday to Thursday. Less than 5 seconds is not saved.\n\nTap \"Stats\" to see your minutes of the last 7 days, and each subject of this week next to the plan."},
        {"Break timer","It is off at first. Tap Settings, then under \"Break timer\" choose how long you want to study, such as 45 min, and how long the break is.\n\nThe timer then shows when the break comes. If you change to another subject, the study time goes on counting. When the time is over, it says \"Time for a break\". It keeps counting until you tap stop. There is no sound. On the widget these words can come up to 10 minutes late."},
        {"Progress in a book", "Tap plus or minus for one page or one chapter. Tap the name to type the page number.\n\nTap \"Add book\" for a new one."},
        {"Change the plan", "One day only: open that day and tap \"Change today's plan\" or \"Change this day's plan\". You can change the subjects, the minutes and what to do, or make it a free day.\n\nAll days: tap \"Change plan\" next to \"Week ahead\". The study days take turns: Day 1, Day 2, then Day 1 again. Here you choose the free days, the subjects of each study day, and the date when the plan starts. The days before that date do not change.\n\nFor morning reading, leave the minutes empty. Then the app uses the time from Fajr to sunrise in Cairo."},
        {"Countdown", "Tap the yellow widget to give it a name and a date, such as IB exams. You can have more than one."},
        {"Notes", "Write anything in Notes. It is saved while you write."},
        {"Settings","Tap \"Settings\" at the top of the app.\n\nYou can choose a light or dark look and one of four colours. The widgets change too.\n\nYou can make the words on the widgets bigger, hide what you ticked on the Today widget, and hide morning reading."},
        {"Daily reminder","It is off at first. Tap Settings, then under \"Daily reminder\" tap On and choose a time. Android can ask if My day may show notifications: say yes.\n\nIt comes once a day, and only if something is left on the list. It can come some minutes late. If it never comes on a Huawei tablet, allow My day to run in the background, as in the last part of this page."},
        {"Save a copy of your data", "Tap \"Save a copy\" and choose a place, such as your Drive. One file holds everything.\n\nTo use it on a new tablet: tap \"Restore a copy\" and choose the file. The app checks the file first, and asks you. The copy takes the place of what is in the app. If that was a mistake, tap \"Put it back\"."},
        {"If a widget looks stuck", "1. Open the app once. That draws all the widgets again.\n2. If it is still wrong, remove the widget and add it again. Nothing is lost: your tasks stay, and a countdown keeps its name and date.\n3. Some Huawei tablets stop apps to save the battery. Then a new day can come late on the widget. In the tablet's Settings, search for \"App launch\", find My day, choose to manage it by hand, and allow it to run in the background."}};

    private boolean welcome; private int at; private String[][] cards; private FrameLayout frame;
    static boolean due(Context c) { return !Store.p(c).contains("welcome"); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); welcome = getIntent().getBooleanExtra("welcome", false); at = b == null ? 0 : b.getInt("at");
        cards = b != null && b.getBoolean("new") || b == null && Store.p(this).getAll().isEmpty() ? NEW : UPDATE;
        if (welcome) Store.p(this).edit().putString("welcome", "2").commit();
        draw();
    }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putInt("at", at); b.putBoolean("new", cards == NEW); }
    @Override public void onConfigurationChanged(Configuration n) { super.onConfigurationChanged(n); draw(); }
    @Override public void onBackPressed() { if (welcome && at > 0) { at--; draw(); } else super.onBackPressed(); }

    private void draw() {
        LinearLayout l = Ui.box(this, false); int p = Ui.dp(this, 16);
        if (welcome) {
            at = Math.max(0, Math.min(at, cards.length - 1)); LinearLayout c = Ui.card(this, at % 2 == 0 ? R.drawable.card : R.drawable.tintcard); int q = Ui.dp(this, 26); c.setPadding(q, q, q, q);
            c.addView(Ui.text(this, (at + 1) + " of " + cards.length, 14, R.color.soft, false)); TextView t = Ui.text(this, cards[at][0], 28, R.color.ink, true); Ui.heading(t); c.addView(t, Ui.wide(this, 6)); c.addView(Ui.text(this, cards[at][1], 18, R.color.ink, false), Ui.wide(this, 14)); l.addView(c);
            Ui.Flow f = new Ui.Flow(this); final boolean last = at == cards.length - 1;
            if (!last) f.addView(Ui.button(this, "Skip", false, new View.OnClickListener() { @Override public void onClick(View v) { finish(); } }));
            f.addView(Ui.button(this, last ? "Start" : "Next", true, new View.OnClickListener() { @Override public void onClick(View v) { if (last) finish(); else { at++; draw(); } } })); l.addView(f, Ui.wide(this, 16));
        } else {
            LinearLayout h = Ui.box(this, true); h.addView(Ui.text(this, "How to use", 28, R.color.ink, true), Ui.grow()); h.addView(Ui.button(this, "Close", false, new View.OnClickListener() { @Override public void onClick(View v) { finish(); } })); l.addView(h);
            for (String[] s : HELP) { LinearLayout c = Ui.card(this, R.drawable.card); TextView t = Ui.text(this, s[0], 19, R.color.ink, true); Ui.heading(t); c.addView(t); c.addView(Ui.text(this, s[1], 16, R.color.ink, false), Ui.wide(this, 6)); l.addView(c, Ui.wide(this, 12)); }
        }
        frame = new FrameLayout(this); frame.setPadding(p, p, p, p); frame.addView(l, new FrameLayout.LayoutParams(Math.min(Ui.dp(this, 680), getResources().getDisplayMetrics().widthPixels - 2 * p), -2, welcome ? Gravity.CENTER : Gravity.CENTER_HORIZONTAL));
        ScrollView s = new ScrollView(this); s.setId(R.id.root); s.setFillViewport(true); s.addView(frame); setContentView(s);
    }
}
