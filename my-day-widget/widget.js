// Today's study plan (from the IB planner) and the person's own tasks, each with a tick.
const M = Modifier;
const K = { ground: ColorProvider("#E0C8FE", "#2E1C41"), ink: ColorProvider("#261736", "#F5EEFF"), soft: ColorProvider("#523E68", "#C2B7D0"), box: ColorProvider("#D5B2FF", "#3F2956"), line: ColorProvider("#907CA8", "#7A6C89"), accent: ColorProvider("#5D258B", "#D7B6FF"), onAccent: ColorProvider("#FFFFFF", "#2E1C41"), track: ColorProvider("#B9A3D4", "#5C4C6D"), mate: ColorProvider("#FFFFFF", "#F3D350"), mate2: ColorProvider("#DCB803", "#A5DDFE"), onMate: ColorProvider("#261736", "#2E1C41") };   // light purple

// THE PLAN. The same rotation as the planner: from Dec 18 2026, Thursdays free, two sessions a day that alternate.
const NAMES = { phys: ["Physics", "Physics"], math: ["Math", "Math"], chem: ["Chemistry", "Chem"], bm: ["Business", "Business"] };
// month-day: the long session (short text, long text), then the short session
const DETAIL = {
  "12-23": [["Complex numbers", "Ch 3: polynomials, factor theorem, complex numbers"], ["1.5 Growth", "Finish 1.5 Growth and evolution"]],
  "12-25": [["Pages 31–58", "Mechanics booklet, pages 31–58"], ["S1.1 to S1.3", "S1.1 to S1.3: matter, atom, electrons"]],
  "12-26": [["Calculus rules", "Ch 4: limits, chain, product, quotient rules"], ["1.1, 1.2", "1.1 Intro, 1.2 Types of business entities"]],
  "12-27": [["Pages 59–86", "Mechanics booklet, pages 59–86"], ["S1.4 to S2.1", "S1.4 Mole, S1.5 Gases, S2.1 Ionic model"]],
  "12-28": [["Tangents", "Ch 4: tangents, normals, optimisation"], ["1.3, 1.4", "1.3 Objectives, 1.4 Stakeholders"]],
  "12-29": [["Pages 87–113", "Mechanics booklet, pages 87–113"], ["S2.2 to S2.4", "S2.2 to S2.4: covalent, metallic, materials"]],
  "12-30": [["Paper 1 mix", "Ch 2 to 4, Paper 1 style, no calculator"], ["Unit 1 quiz", "Unit 1 questions from the bank"]],
  "1-1": [["To page 136", "Finish the booklet, pages 114–136"], ["S3.1, R1.1", "S3.1 Periodic table, R1.1 Enthalpy changes"]],
  "1-2": [["Paper 2 mix", "Ch 2 to 4, Paper 2 style, redo mistakes"], ["Case study", "Paper 1 case study, one-page summary"]],
  "1-3": [["A.4 Q1–30", "A.4 rigid body booklet Q1–30, pages 1–34"], ["R1.2, R1.3", "R1.2 Energy cycles, R1.3 Combustion"]],
};

// DATES
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const partsOf = day => { const d = new Date(day * DAY); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, n: d.getUTCDate(), weekday: d.getUTCDay() }; };
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });

// Fajr (19.5 degrees) and sunrise in Cairo, as the planner works them out
const sunOf = day => {
  const r = Math.PI / 180, lat = 30.0444, lon = 31.2357, n = day + 0.5 - (dayAt(2000, 1, 1) + 0.5) - lon / 360;
  const g = (357.529 + 0.98560028 * n) * r, q = 280.459 + 0.98564736 * n, L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = 23.439 * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / r / 15, dec = Math.asin(Math.sin(e) * Math.sin(L));
  const eqt = ((q / 15 - ra) % 24 + 36) % 24 - 12, noon = 12 - lon / 15 - eqt;
  const h = a => Math.acos((-Math.sin(a * r) - Math.sin(lat * r) * Math.sin(dec)) / (Math.cos(lat * r) * Math.cos(dec))) / r / 15;
  const at = x => day * DAY + Math.round(x * 60) * 60000;
  return { fajr: at(noon - h(19.5)), rise: at(noon - h(0.833)) };
};
const clockOf = ms => formatOf("en-GB", { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit" }).format(new Date(ms)).replace(/^0/, "");
const hours = min => (min >= 60 ? Math.floor(min / 60) + " h" + (min % 60 ? " " + (min % 60) : "") : min + " min");

const START = dayAt(2026, 12, 18), LAST = dayAt(2027, 1, 3);
const planOf = day => {
  if (partsOf(day).weekday === 4) return [];
  const t = day - START, odd = (((t - Math.floor(t / 7)) % 2) + 2) % 2, p = partsOf(day), sun = sunOf(day);
  const detail = (day >= START && day <= LAST && DETAIL[p.month + "-" + p.n]) || [];
  const session = (id, min, d, color, ink) => ({ id, name: NAMES[id], min, short: d?.[0] ?? hours(min), long: d?.[1] ?? "Study session", color, ink });
  return [{ id: "read", name: ["Reading", "Reading"], min: Math.round((sun.rise - sun.fajr) / 60000), short: clockOf(sun.fajr) + "–" + clockOf(sun.rise), long: "Fajr " + clockOf(sun.fajr) + " to sunrise " + clockOf(sun.rise), color: K.mate2, ink: K.onMate },
    session(odd ? "math" : "phys", 180, detail[0], K.accent, K.onAccent), session(odd ? "bm" : "chem", 90, detail[1], K.mate, K.onMate)];
};
const namesOf = (day, i) => planOf(day).slice(1).map(x => x.name[i]).join(", ") || "Free day";

// SYSTEM
const edge = ctx => (ctx.width < 150 || ctx.height < 130 ? 16 : 20);
const say = (text, size, weight, color, m = M, more) => Text(String(text), m, { fontSize: size, fontWeight: weight, color, letterSpacing: 0, maxLines: 1, overflow: TextOverflow.Ellipsis, ...(more?.maxLines > 1 && size < 20 ? { lineHeight: size * 1.3 } : {}), ...more });
const heroSize = (value, room, most = 34) => [48, 34, 28].find(s => s <= most && [...String(value)].reduce((w, c) => w + (/[a-z .,:]/.test(c) ? 0.52 : c > '\u2E7F' ? 1 : 0.6), 0) * s <= room * 0.92) ?? 20;
const disc = (icon, says, onClick, fill, ink, m = M, size = 40, enabled = true) => FilledIconButton(m.size(size), { onClick, enabled, colors: IconButtonDefaults.filledIconButtonColors({ containerColor: fill, contentColor: ink }) }, Icon(icon, M.size(20), { bold: true, contentDescription: says }));
const tick = (done, ring, fill, mark, says) => Box((done ? M.size(22).background(fill, CircleShape) : M.size(22).border(2, ring, CircleShape)).semantics({ contentDescription: says }), { contentAlignment: Alignment.Center }, done ? Icon("check", M.size(14), { tint: mark, bold: true }) : null);
const fits = (room, pitch, ctx) => Math.max(1, Math.floor(room / (pitch * Math.min(ctx.fontScale, 1.2)) + (ctx.fontScale > 1 ? 0.15 : 0)));
const middle = { verticalAlignment: Alignment.CenterVertically };

const MAX = 60;   // own tasks kept at once
const tidy = (s, today) => { s.own = s.own.filter(o => !o.done || o.done >= today); for (const d in s.log) if (+d < today - 60) delete s.log[d]; };
const isFull = (s, today) => s.own.filter(o => !o.done || o.done >= today).length >= MAX || unescape(encodeURIComponent(JSON.stringify(s))).length > 58000;

widget = {
  // log: the ticks of the plan by day. own: the person's tasks. An open one stays until it is ticked
  initialState: { log: {}, own: [], next: 1 },
  refreshMinutes: 720,
  timeline(ctx) { return midnights(ctx.now); },
  leftOut: { small: ["remove"], tall: ["remove"] },
  actions: {
    add(ctx, a) {
      const today = dayOf(ctx.now, ctx.timeZone), text = String(a.text ?? "").trim();
      if (!text) throw new Error("empty");
      if (isFull(ctx.state, today)) throw new Error("full");
      tidy(ctx.state, today);
      ctx.state.own = [...ctx.state.own, { id: ctx.state.next++, text, day: today, done: 0 }];
    },
    toggle(ctx, a) {
      const today = dayOf(ctx.now, ctx.timeZone), s = ctx.state;
      tidy(s, today);
      if (a.own) s.own = s.own.map(o => (o.id === a.own ? { ...o, done: o.done ? 0 : today } : o));
      else { const d = { ...(s.log[today] ?? {}) }; if (d[a.id]) delete d[a.id]; else d[a.id] = 1; s.log = { ...s.log, [today]: d }; }
    },
    remove(ctx, a) { ctx.state.own = ctx.state.own.filter(o => o.id !== a.own); },
  },
  render(ctx) {
    const W = ctx.width, H = ctx.height, E = edge(ctx), size = ctx.size, wide = size === "wide", large = size === "large", small = size === "small", flat = H < 160;
    const s = ctx.state, today = dayOf(ctx.now, ctx.timeZone), log = s.log[today] ?? {}, plan = planOf(today);
    const own = s.own.filter(o => !o.done || o.done >= today), full = isFull(s, today);
    const rows = [...plan.map(p => ({ ...p, key: p.id, on: !!log[p.id], args: { id: p.id } })),
      ...own.map(o => ({ key: "o" + o.id, own: o.id, text: o.text, from: o.day < today ? "From " + sayDay(o.day, ctx.locale, { weekday: "short", day: "numeric", month: "short" }) : null, color: K.line, on: !!o.done, args: { own: o.id } }))];
    const left = rows.filter(r => !r.on).length;

    // Head: the date, how many are left, Add
    const headW = wide ? (W < 300 ? 112 : Math.max(126, Math.min(190, Math.round(W * 0.36)))) : W, inner = headW - E - (wide ? 0 : E), tight = inner < 150;
    const add = disc("add", full ? "Full" : "Add a task", action("add"), K.accent, K.onAccent, M, large ? 44 : 40, !full);
    // In a narrow head Add stands beside the date, so that the count has the whole line
    const wordOf = roomy => (left ? left + " left" : rows.length ? (roomy ? "All done" : "Done") : roomy ? "Free day" : "Free");
    const room = tight ? inner : inner - 52, word = wordOf(room > 105), headH = tight ? 88 : 66;
    const date = say(sayDay(today, ctx.locale, tight ? { weekday: "short", day: "numeric" } : undefined), 15, FontWeight.Normal, K.soft, tight ? M.weight(1) : M);
    const value = say(word, heroSize(word, room), FontWeight.Bold, K.ink, tight ? M : M.weight(1));
    const head = tight ? Column(M.fillMaxWidth(), { verticalArrangement: Arrangement.spacedBy(4) }, Row(M.fillMaxWidth().height(40), middle, date, add), Box(M.height(44), { contentAlignment: Alignment.CenterStart }, value))
      : Column(M.fillMaxWidth(), { verticalArrangement: Arrangement.spacedBy(4) }, date, Row(M.fillMaxWidth().height(44), middle, value, add));

    // The day as a lane: each block is a session in its subject's color, as long as its time. A done one goes pale
    const lane = high => plan.length ? Row(M.fillMaxWidth().height(high), { horizontalArrangement: Arrangement.spacedBy(4) }, plan.map(p => { const on = !!log[p.id];
      return Box(M.weight(p.min).fillMaxHeight().background(on ? K.track : p.color, RoundedCornerShape(high > 20 ? 10 : 6)), { contentAlignment: Alignment.Center },
        high > 20 ? say(hours(p.min), 13, FontWeight.SemiBold, on ? K.ink : p.ink) : null); })) : null;

    // Rows
    const flatHero = W < 340 ? 20 : 28, listW = flat ? W - 2 * E - 20 - 40 - flatHero * 3.9 : wide ? W - headW - 16 - E : W - 2 * E, narrow = listW < 125, textW = listW - (narrow ? 38 : 48), roomy = textW >= 230;
    const row = (r, i, k, meta) => { const lines = small || wide ? 1 : 2, says = (r.on ? "Done, " : "Not done, ") + (i + 1) + " of " + rows.length, ends = !small && size !== "tall" && textW >= 130;
      const second = meta && (r.own ? r.from : roomy ? r.long : r.short);
      return Row(M.fillMaxWidth().fillParentMaxHeight(1 / k).toggleable(r.on, action("toggle", r.args)), { ...middle, horizontalArrangement: Arrangement.spacedBy(narrow ? 6 : 10) },
        tick(r.on, K.soft, K.accent, K.onAccent, says),
        Box(M.size(narrow ? 4 : 6, meta ? 36 : 22).background(r.on ? K.track : r.color, CircleShape)),
        Column(M.weight(1), { verticalArrangement: Arrangement.spacedBy(4) },
          say(r.own ? r.text : r.name[narrow ? 1 : 0], narrow || (r.own && !meta) ? 13 : 15, FontWeight.SemiBold, r.on ? K.soft : K.ink, M, { maxLines: r.own && !second ? 2 : 1 }),
          second ? say(second, 13, FontWeight.Normal, K.soft, M, { maxLines: lines }) : null),
        ends && r.own ? IconButton(M.size(32), { onClick: action("remove", { own: r.own }) }, Icon("x", M.size(20), { tint: K.soft, contentDescription: "Remove " + (i + 1) + ", " + r.text })) : wide && roomy && !r.own ? say(hours(r.min), 15, FontWeight.Normal, K.soft) : null); };
    const next = planOf(today + 1).length ? today + 1 : today + 2, nextWord = next === today + 1 ? "Tomorrow" : sayDay(next, ctx.locale, { weekday: "long" });
    const list = (m, high) => {
      if (!rows.length) return Column(m.fillMaxWidth(), { verticalArrangement: Arrangement.Center, horizontalAlignment: small || flat ? Alignment.Start : Alignment.CenterHorizontally },
        small || flat ? [say(nextWord, 13, FontWeight.Normal, K.soft), say(namesOf(next, 1), 13, FontWeight.SemiBold, K.ink, M, { maxLines: 2 })]
          : [high > 110 ? [Icon("coffeeCup", M.size(44), { tint: K.accent }), Spacer(M.height(8))] : null, say(inner < 130 ? "No tasks" : "Nothing planned", 15, FontWeight.SemiBold, K.ink)]);
      const meta = !small && !flat && high >= 52 && textW >= (wide ? 118 : 76), k = fits(high, meta ? 56 : 38, ctx);
      return LazyColumn(m, itemsIndexed(rows, { key: (i, r) => r.key }, (i, r) => row(r, i, k, meta)));
    };
    const root = kid => MaterialTheme({ colorScheme: { primary: K.accent, onPrimary: K.onAccent } }, Surface({ color: K.ground, contentColor: K.ink }, kid));

    if (flat) return root(Row(M.fillMaxSize().padding({ horizontal: E, vertical: 12 }), { ...middle, horizontalArrangement: Arrangement.spacedBy(10) },
      say(wordOf(false), flatHero, FontWeight.Bold, K.ink), list(M.weight(1).fillMaxHeight(), H - 24), add));

    if (wide) return root(Row(M.fillMaxSize(), { horizontalArrangement: Arrangement.spacedBy(16) },
      Column(M.width(headW).fillMaxHeight().padding({ start: E, vertical: E }), head, Spacer(M.weight(1)),
        H >= 200 ? [say("Tomorrow", 13, FontWeight.Normal, K.soft), Spacer(M.height(4)), say(namesOf(today + 1, 1), 13, FontWeight.SemiBold, K.ink), plan.length ? Spacer(M.height(12)) : null] : null, lane(12)),
      list(M.weight(1).fillMaxHeight().padding({ end: E, vertical: 12 }), H - 24)));

    if (small) return root(Column(M.fillMaxSize().padding({ start: E, end: E, top: E, bottom: 12 }), head, Spacer(M.height(8)), list(M.weight(1), H - E - 12 - headH - 8)));

    // tall and large: the lane, the rows, then the days to come, as many as the height has room for
    const laneH = large ? 32 : 12, body = H - E - headH - 12 - laneH - 12 - 12 - 16, step = large ? 24 : W < 170 ? 64 : 48, pitch = 58 * Math.min(ctx.fontScale, 1.2);
    const count = Math.max(1, Math.min(7, Math.floor((body - 3 * pitch - 24) / (step * Math.min(ctx.fontScale, 1.2))))), nextH = body - count * step - 20 < 108 ? 0 : count * step + 20;
    const ahead = Column(M.fillMaxWidth().height(nextH).background(K.box, RoundedCornerShape(16)).padding({ horizontal: 14, vertical: 10 }), Array.from({ length: count }, (_, i) => { const d = today + 1 + i;
      const when = i ? sayDay(d, ctx.locale, large ? undefined : { weekday: "short", day: "numeric" }) : "Tomorrow", what = namesOf(d, tight || !large ? 1 : 0);
      return large ? Row(M.fillMaxWidth().weight(1), { ...middle, horizontalArrangement: Arrangement.spacedBy(8) }, say(when, 13, FontWeight.Normal, K.soft, M.weight(1)), say(what, 13, FontWeight.SemiBold, K.ink))
        : Column(M.fillMaxWidth().weight(1), { verticalArrangement: Arrangement.spacedBy(4, Alignment.CenterVertically) }, say(when, 13, FontWeight.Normal, K.soft), say(what, 13, FontWeight.SemiBold, K.ink, M, { maxLines: W < 170 ? 2 : 1 })); }));
    return root(Column(M.fillMaxSize().padding({ top: E, bottom: 16 }), Column(M.padding({ horizontal: E }), head, Spacer(M.height(12)), lane(laneH)), Spacer(M.height(12)),
      list(M.weight(1).padding({ horizontal: E }), body - nextH + (nextH ? 0 : 12) + (plan.length ? 0 : laneH)), nextH ? [Spacer(M.height(12)), Box(M.padding({ horizontal: 16 }), ahead)] : null));
  },
};
