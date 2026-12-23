package app.myday;

import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** The study plan: the same rotation as the IB planner. Thursdays are free. */
final class Plan {
    static final class Item {
        final String id, title, detail; final int minutes;
        Item(String id, String title, String detail, int minutes) { this.id = id; this.title = title; this.detail = detail; this.minutes = minutes; }
    }
    static final LocalDate START = LocalDate.of(2026, 12, 18);
    private static final Map<String, String[]> DETAIL = new HashMap<String, String[]>();
    private static void d(String day, String big, String small) { DETAIL.put(day, new String[]{big, small}); }
    static {
        d("2026-12-23", "Start chapter 3: polynomials, factor theorem, complex numbers", "Finish 1.5 Growth and evolution");
        d("2026-12-25", "Mechanics booklet, pages 31–58", "S1.1 Matter, S1.2 Nuclear atom, S1.3 Electron configurations");
        d("2026-12-26", "Chapter 4: limits, chain, product and quotient rules", "1.1 Intro, 1.2 Types of business entities");
        d("2026-12-27", "Mechanics booklet, pages 59–86", "S1.4 The mole, S1.5 Ideal gases, S2.1 Ionic model");
        d("2026-12-28", "Chapter 4: tangents, normals, optimisation", "1.3 Business objectives, 1.4 Stakeholders");
        d("2026-12-29", "Mechanics booklet, pages 87–113", "S2.2 Covalent, S2.3 Metallic, S2.4 Materials");
        d("2026-12-30", "Topics 2 to 4, Paper 1 style, no calculator", "Unit 1 questions, key-terms list");
        d("2027-01-01", "Mechanics booklet, pages 114–136, booklet done", "S3.1 Periodic table, R1.1 Enthalpy changes");
        d("2027-01-02", "Topics 2 to 4, Paper 2 style, redo mistakes", "Paper 1 case study, one-page Unit 1 summary");
        d("2027-01-03", "A.4 rigid body booklet, Q1–30, pages 1–34", "R1.2 Energy cycles, R1.3 Combustion");
    }
    static List<Item> of(LocalDate day) {
        List<Item> out = new ArrayList<Item>();
        if (day.getDayOfWeek() == DayOfWeek.THURSDAY) return out;
        long t = ChronoUnit.DAYS.between(START, day);
        boolean odd = Math.floorMod(t - Math.floorDiv(t, 7L), 2L) == 1;
        String[] s = DETAIL.get(day.toString());
        int[] sun = sun(day);
        out.add(new Item("read", "Morning reading", "Fajr " + clock(day, sun[0]) + " to sunrise " + clock(day, sun[1]), sun[1] - sun[0]));
        out.add(odd ? new Item("math", "Math", s == null ? "" : s[0], 180) : new Item("phys", "Physics", s == null ? "" : s[0], 180));
        out.add(odd ? new Item("bm", "Business", s == null ? "" : s[1], 90) : new Item("chem", "Chemistry", s == null ? "" : s[1], 90));
        return out;
    }
    static String subjects(LocalDate day) {
        List<Item> p = of(day);
        return p.isEmpty() ? "Free day" : p.get(1).title + ", " + p.get(2).title;
    }
    /** Fajr (19.5 degrees) and sunrise in Cairo, in minutes of the UTC day. */
    static int[] sun(LocalDate day) {
        double r = Math.PI / 180, lat = 30.0444, lon = 31.2357, n = ChronoUnit.DAYS.between(LocalDate.of(2000, 1, 1), day) - lon / 360;
        double g = (357.529 + .98560028 * n) * r, q = 280.459 + .98564736 * n, l = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, e = 23.439 * r;
        double ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / r / 15, dec = Math.asin(Math.sin(e) * Math.sin(l));
        double noon = 12 - lon / 15 - (((q / 15 - ra) % 24 + 36) % 24 - 12);
        return new int[]{(int) Math.round((noon - hour(19.5, lat, dec)) * 60), (int) Math.round((noon - hour(.833, lat, dec)) * 60)};
    }
    private static double hour(double a, double lat, double dec) {
        double r = Math.PI / 180;
        return Math.acos((-Math.sin(a * r) - Math.sin(lat * r) * Math.sin(dec)) / (Math.cos(lat * r) * Math.cos(dec))) / r / 15;
    }
    private static String clock(LocalDate day, int m) {
        ZonedDateTime z = day.atStartOfDay(ZoneOffset.UTC).plusMinutes(m).withZoneSameInstant(ZoneId.of("Africa/Cairo"));
        return z.getHour() + ":" + (z.getMinute() < 10 ? "0" : "") + z.getMinute();
    }
    static String hours(int m) { return m >= 60 ? m / 60 + " h" + (m % 60 > 0 ? " " + m % 60 : "") : m + " min"; }
}
