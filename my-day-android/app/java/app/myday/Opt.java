package app.myday;

import android.content.Context;
import android.content.res.TypedArray;
import org.json.*;

/** The choices of the settings screen, with what holds when nothing was chosen. */
final class Opt {
    private static JSONObject all(Context c) { return Store.map(c, "set"); }
    /** "" follows the tablet; "light" or "dark". */
    static String look(Context c) { return all(c).optString("look"); }
    static int color(Context c) { return all(c).optInt("color"); }
    static boolean big(Context c) { return all(c).optBoolean("big"); }
    static boolean hide(Context c) { return all(c).optBoolean("hide"); }
    static boolean reading(Context c) { return !all(c).optBoolean("noread"); }
    /** Minutes of study before a break; 0 is off. */
    static int focus(Context c) { return all(c).optInt("focus"); }
    static int rest(Context c) { return all(c).optInt("rest", 10); }
    /** The daily reminder as a minute of the day; -1 is off. */
    static int bell(Context c) { return all(c).optInt("bell", -1); }
    /** Look and colour in one number, as gen.py counts them. */
    static int skin(Context c) { String l = look(c); return (l.equals("light") ? 4 : l.equals("dark") ? 8 : 0) + color(c); }
    /** The widget layout with the chosen look and colour. */
    static int layout(Context c, int covers) { TypedArray a = c.getResources().obtainTypedArray(covers); int id = a.getResourceId(skin(c), 0); a.recycle(); return id; }
    /** Null, false and 0 mean the default, and are not saved. */
    static void put(Context c, String k, Object v) {
        try { JSONObject o = Store.mapToEdit(c, "set"); if (v == null || v.equals(false) || v.equals("")) o.remove(k); else o.put(k, v); Store.save(c, "set", o.toString()); } catch (JSONException e) { throw new IllegalStateException(e); }
    }
}
