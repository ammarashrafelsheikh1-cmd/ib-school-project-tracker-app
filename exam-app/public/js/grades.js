/* Exam.grades: every sum about marks and grades, used by the server (require) and by the pages (script).
 *
 * Marks have at most two decimals and are added as whole hundredths, so nothing is lost to floating point.
 * A percentage is rounded once, at the end, to the nearest whole number (half up). That whole number is what is shown
 * and what is compared with the boundaries. A scale on marks compares the exact total.
 */
(function (root, make) {
  "use strict";
  var api = make();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.Exam = root.Exam || {}).grades = api;
})(typeof window === "undefined" ? this : window, function () {
  "use strict";
  var MAX_LABELS = 20;

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }

  /* A mark as whole hundredths, or null when it is not a usable mark. */
  function cents(n) {
    return typeof n === "number" && n >= 0 && n <= 1e6 ? Math.round(n * 100) : null;
  }
  /* Exact sum of marks. null counts as nothing. */
  function add(list) {
    return list.reduce(function (t, n) { return t + (cents(n) || 0); }, 0) / 100;
  }
  /* Whole percentage, half up. null without a usable total or maximum. */
  function percent(total, max) {
    var t = cents(total), m = cents(max);
    return t === null || !m ? null : Math.floor((200 * t + m) / (2 * m));
  }
  /* parts: [{total, max, weight}]. Whole percentage of the weights given, worked out as one exact fraction. */
  function weighted(parts) {
    var top = BigInt(0), bottom = BigInt(1), weights = 0;
    for (var i = 0; i < parts.length; i++) {
      var t = cents(parts[i].total), m = cents(parts[i].max), w = cents(parts[i].weight);
      if (t === null || !m || w === null) return null;
      top = top * BigInt(m) + BigInt(w) * BigInt(t) * bottom;
      bottom *= BigInt(m);
      weights += w;
    }
    if (!weights) return null;
    var d = bottom * BigInt(weights);
    return { weight: weights / 100, percent: Number((BigInt(200) * top + d) / (BigInt(2) * d)) };
  }

  /* Parts that count: all of them, or the ones the student chose, never more than allowed. */
  function chosenParts(exam, chosen) {
    if (!exam.choose) return exam.parts.slice();
    var ids = (Array.isArray(chosen) ? chosen : []).filter(function (id, i, all) {
      return all.indexOf(id) === i && exam.parts.some(function (p) { return p.id === id; });
    }).slice(0, exam.choose);
    return exam.parts.filter(function (p) { return ids.indexOf(p.id) >= 0; });
  }
  function questionsOf(part) { return part.questions || []; }
  function partMax(part) { return add(questionsOf(part).map(function (q) { return q.marks; })); }

  /* The most a student can get. Parts still to be chosen are counted as the ones worth most. */
  function maxFor(exam, chosen) {
    var parts = chosenParts(exam, chosen);
    var rest = exam.choose ? exam.parts.filter(function (p) { return parts.indexOf(p) < 0; }).map(partMax)
      .sort(function (a, b) { return b - a; }).slice(0, exam.choose - parts.length) : [];
    return add(parts.map(partMax).concat(rest));
  }

  /* Result of one paper. percent and any grade need every question that counts to have a mark (ready).
   * unmarked and noMax hold question numbers in the paper; missingParts is how many parts were still to be chosen. */
  function paper(exam, chosen, marks) {
    var counts = chosenParts(exam, chosen), scores = [], unmarked = [], noMax = [], n = 0;
    exam.parts.forEach(function (p) {
      questionsOf(p).forEach(function (q) {
        n++;
        if (counts.indexOf(p) < 0) return;
        if (!cents(q.marks)) { noMax.push(n); return; }
        var m = isObj(marks) && has(marks, q.id) ? marks[q.id] : null;
        var score = m && cents(m.score) !== null ? m.score : null;
        if (score === null) unmarked.push(n); else scores.push(score);
      });
    });
    var missing = exam.choose ? Math.max(0, exam.choose - counts.length) : 0;
    var total = scores.length ? add(scores) : null, max = maxFor(exam, chosen);
    var ready = !unmarked.length && !missing && total !== null;
    return {
      total: total, max: max, unmarked: unmarked, noMax: noMax, missingParts: missing, ready: ready,
      percent: ready && !noMax.length ? percent(total, max) : null
    };
  }

  /* Sum of the criteria marks, or null until every criterion has one within its maximum. */
  function criteriaTotal(list, given) {
    var marks = list.map(function (c) { var n = isObj(given) && has(given, c.id) ? given[c.id] : null; return cents(n) !== null && n <= c.max ? n : null; });
    return marks.indexOf(null) >= 0 ? null : add(marks);
  }

  /* checkScale(input) -> {scale, errors:[text]}. A scale is {name, basis:"marks"|"percent", bands:[{label, from}]}. */
  function checkScale(input) {
    var errors = [], x = isObj(input) ? input : {}, seen = {};
    var basis = x.basis === "marks" ? "marks" : "percent";
    if (x.basis !== "marks" && x.basis !== "percent") errors.push("Choose whether the boundaries are marks or percentages.");
    var list = Array.isArray(x.bands) ? x.bands : [];
    if (list.length < 2) errors.push("A scale needs at least two grades.");
    if (list.length > MAX_LABELS) errors.push("A scale can have at most " + MAX_LABELS + " grades.");
    var bands = list.slice(0, MAX_LABELS).map(function (raw, i) {
      var b = isObj(raw) ? raw : {};
      var label = typeof b.label === "string" ? b.label.replace(/\s+/g, " ").trim() : "";
      if (!label || label.length > 20) errors.push("Grade " + (i + 1) + " needs a name of up to 20 characters.");
      if (has(seen, " " + label)) errors.push("The grade " + label + " is there twice.");
      seen[" " + label] = true;
      var c = cents(b.from);
      if (c === null || c / 100 !== b.from || (basis === "percent" && (c % 100 || c > 10000))) {
        errors.push("The lowest " + (basis === "percent" ? "percentage for " + label + " must be a whole number from 0 to 100." : "mark for " + label + " must be a number of 0 or more, with at most two decimals."));
        c = 0;
      }
      return { label: label, from: c / 100 };
    });
    if (!errors.length) {
      bands.forEach(function (b, i) {
        if (i && b.from >= bands[i - 1].from) errors.push("The boundary for " + b.label + " must be lower than the one for " + bands[i - 1].label + ".");
      });
      if (bands[bands.length - 1].from !== 0) errors.push("The lowest grade must start at 0.");
    }
    var name = typeof x.name === "string" ? x.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    return { scale: { name: name, basis: basis, bands: bands }, errors: errors };
  }

  /* The label for a result from paper(), or null when there is no scale or marking is not finished. */
  function grade(scale, result) {
    if (!scale || !result || !result.ready) return null;
    var value = scale.basis === "marks" ? cents(result.total) : cents(result.percent);
    if (value === null) return null;
    for (var i = 0; i < scale.bands.length; i++) if (value >= cents(scale.bands[i].from)) return scale.bands[i].label;
    return null;
  }

  return {
    cents: cents, add: add, percent: percent, weighted: weighted, chosenParts: chosenParts, maxFor: maxFor,
    paper: paper, criteriaTotal: criteriaTotal, checkScale: checkScale, grade: grade
  };
});
