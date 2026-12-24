package app.myday;

import android.content.Context;
import android.os.SystemClock;
import android.provider.Settings;
import java.time.*;

/** The clock of the whole app, in one place so that the tests can move it. */
final class Now {
    /** Only the tests change these. */
    static long shift = 0, upShift = 0;

    static long ms() { return System.currentTimeMillis() + shift; }
    static LocalDate today() { return day(ms()); }
    static LocalDate day(long ms) { return Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).toLocalDate(); }
    /** The first moment of a day here, also when the clocks change on that night. */
    static long start(LocalDate d) { return d.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli(); }
    /** Time since the device started. It goes on while the device sleeps and does not follow the wall clock. */
    static long up() { return SystemClock.elapsedRealtime() + upShift; }
    /** Goes up by one at each start of the device; 0 if the system does not say. */
    static int boot(Context c) { return Settings.Global.getInt(c.getContentResolver(), Settings.Global.BOOT_COUNT, 0); }
}
