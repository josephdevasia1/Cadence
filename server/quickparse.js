/**
 * Turns a single line like "Math revision tomorrow 3pm 90m" into a session.
 *
 * Each matcher strips what it consumed out of the string, so whatever survives
 * to the end becomes the title. Order matters: ranges before single times,
 * durations before bare numbers.
 */

const WEEKDAYS = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3, weds: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10,
  dec: 11, december: 11,
};

/** Rough parts of day, used when someone says "tomorrow evening" with no clock time. */
const DAY_PARTS = {
  morning: 9,
  noon: 12,
  afternoon: 14,
  evening: 19,
  tonight: 19,
  night: 20,
};

const clean = (s) => s.replace(/\s{2,}/g, ' ').trim();

function stripOnce(text, regex) {
  const match = text.match(regex);
  if (!match) return { text, match: null };
  return { text: clean(text.replace(match[0], ' ')), match };
}

/** "3pm" / "15:30" / "9.45am" / "7" -> minutes from midnight, or null. */
function toMinutes(hourStr, minuteStr, meridiem) {
  let hour = Number(hourStr);
  const minute = Number(minuteStr ?? 0);
  if (Number.isNaN(hour) || hour > 23 || minute > 59) return null;

  if (meridiem) {
    const pm = meridiem.toLowerCase().startsWith('p');
    if (hour === 12) hour = pm ? 12 : 0;
    else if (pm) hour += 12;
  }
  return hour * 60 + minute;
}

function nextOccurrenceOfWeekday(from, weekday) {
  const date = new Date(from);
  const delta = (weekday - date.getDay() + 7) % 7;
  date.setDate(date.getDate() + delta);
  return date;
}

export function parseQuickAdd(input, options = {}) {
  const {
    now = new Date(),
    defaultMinutes = 60,
    subjects = [],
    dayStartHour = 7,
  } = options;

  let text = clean(String(input ?? ''));
  if (!text) return null;

  const matched = {};

  /* ------------------------------ subject ------------------------------ */
  // Explicit #tag wins over a name mentioned in passing.
  const tag = stripOnce(text, /#([A-Za-z][\w-]*)/);
  let subject = null;
  if (tag.match) {
    text = tag.text;
    const wanted = tag.match[1].toLowerCase();
    subject =
      subjects.find((s) => s.name.toLowerCase().replace(/\s+/g, '') === wanted)?.name ??
      tag.match[1];
    matched.subject = subject;
  } else {
    for (const s of subjects) {
      const re = new RegExp(`\\b${s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (re.test(text)) {
        subject = s.name;
        matched.subject = subject;
        break; // leave the word in the title — it usually reads naturally there
      }
    }
  }

  /* -------------------------------- breaks -------------------------------- */
  // Parsed before anything else that reads numbers, so "10 minute break" does
  // not get swallowed by the duration matcher.
  let breakMinutes = null;
  let breakEvery = null;
  let breakCount = null;

  // Longest alternative first: with `m` leading, "minutes" matches just the "m"
  // and leaves "inutes" stranded in the title.
  const MINUTE_UNIT = '(?:minutes?|mins?|m)';
  const HOUR_UNIT = '(?:hours?|hrs?|h)';

  const pomodoro = stripOnce(text, /\bpomodoros?\b/i);
  if (pomodoro.match) {
    text = pomodoro.text;
    breakMinutes = 5;
    breakEvery = 25;
    matched.breaks = 'pomodoro';
  }

  // "10 min break every 45 minutes"
  if (breakMinutes === null) {
    const interval = stripOnce(
      text,
      new RegExp(
        `\\b(?:with\\s+)?(?:an?\\s+)?(\\d{1,3})\\s*${MINUTE_UNIT}?\\s*breaks?\\s*(?:every|per|each)\\s*(\\d{1,3})\\s*(${MINUTE_UNIT}|${HOUR_UNIT})?`,
        'i'
      )
    );
    if (interval.match) {
      text = interval.text;
      breakMinutes = Number(interval.match[1]);
      const every = Number(interval.match[2]);
      breakEvery = /^h/i.test(interval.match[3] ?? '') ? every * 60 : every;
      matched.breaks = interval.match[0].trim();
    }
  }

  // "two 5 minute breaks" / "3 x 10 min breaks".
  // The count and the per-break length must be clearly separated — a bare
  // "10 minute break" would otherwise be read as 1 break of 0 minutes.
  if (breakMinutes === null) {
    const WORD_NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5 };
    const counted = stripOnce(
      text,
      new RegExp(
        `\\b(?:with\\s+)?(?:(one|two|three|four|five)\\s+|(\\d{1,2})\\s*x\\s*)(\\d{1,3})\\s*${MINUTE_UNIT}\\s*breaks?`,
        'i'
      )
    );
    if (counted.match) {
      text = counted.text;
      const word = counted.match[1];
      breakCount = word ? WORD_NUMBERS[word.toLowerCase()] : Number(counted.match[2]);
      breakMinutes = Number(counted.match[3]);
      matched.breaks = counted.match[0].trim();
    }
  }

  // "with a 10 minute break in between" / "10m break" / "with a break"
  if (breakMinutes === null) {
    const simple = stripOnce(
      text,
      new RegExp(
        `\\b(?:with\\s+)?(?:an?\\s+)?(\\d{1,3})?\\s*${MINUTE_UNIT}?\\s*breaks?(?:\\s+in[\\s-]?between)?`,
        'i'
      )
    );
    if (simple.match) {
      text = simple.text;
      breakMinutes = simple.match[1] ? Number(simple.match[1]) : 10;
      matched.breaks = simple.match[0].trim();
    }
  }

  /* ------------------------------- priority ------------------------------- */
  let priority = 'normal';
  const high = stripOnce(text, /\b(mandatory|must[\s-]?do|important|critical|urgent|high[\s-]?priority)\b/i);
  if (high.match) {
    text = high.text;
    priority = 'high';
    matched.priority = high.match[1];
  } else {
    const low = stripOnce(text, /\b(optional|low[\s-]?priority|nice[\s-]to[\s-]have|if i have time)\b/i);
    if (low.match) {
      text = low.text;
      priority = 'low';
      matched.priority = low.match[1];
    }
  }

  /* -------------------------------- date -------------------------------- */
  let day = new Date(now);
  day.setHours(0, 0, 0, 0);
  let dateGiven = false;

  const relative = stripOnce(text, /\b(today|tonight|tomorrow|tmr|day after tomorrow)\b/i);
  if (relative.match) {
    text = relative.text;
    const word = relative.match[1].toLowerCase();
    if (word === 'tomorrow' || word === 'tmr') day.setDate(day.getDate() + 1);
    else if (word === 'day after tomorrow') day.setDate(day.getDate() + 2);
    dateGiven = true;
    matched.date = word;
    if (word === 'tonight') matched.dayPart = 'tonight';
  }

  if (!dateGiven) {
    const inDays = stripOnce(text, /\bin (\d{1,2}) (day|days|week|weeks)\b/i);
    if (inDays.match) {
      text = inDays.text;
      const count = Number(inDays.match[1]);
      day.setDate(day.getDate() + count * (/week/i.test(inDays.match[2]) ? 7 : 1));
      dateGiven = true;
      matched.date = inDays.match[0];
    }
  }

  if (!dateGiven) {
    const weekdayNames = Object.keys(WEEKDAYS).join('|');
    const weekday = stripOnce(text, new RegExp(`\\b(next\\s+)?(${weekdayNames})\\b`, 'i'));
    if (weekday.match) {
      text = weekday.text;
      const target = WEEKDAYS[weekday.match[2].toLowerCase()];
      day = nextOccurrenceOfWeekday(day, target);
      if (weekday.match[1]) day.setDate(day.getDate() + 7); // "next friday"
      dateGiven = true;
      matched.date = weekday.match[0].trim();
    }
  }

  if (!dateGiven) {
    // "aug 14", "14 aug"
    const monthNames = Object.keys(MONTHS).join('|');
    const monthFirst = stripOnce(
      text,
      new RegExp(`\\b(${monthNames})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i')
    );
    const dayFirst = monthFirst.match
      ? { text: monthFirst.text, match: null }
      : stripOnce(text, new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames})\\.?\\b`, 'i'));

    const hit = monthFirst.match ?? dayFirst.match;
    if (hit) {
      text = monthFirst.match ? monthFirst.text : dayFirst.text;
      const month = MONTHS[(monthFirst.match ? hit[1] : hit[2]).toLowerCase()];
      const dayNum = Number(monthFirst.match ? hit[2] : hit[1]);
      day = new Date(now.getFullYear(), month, dayNum);
      day.setHours(0, 0, 0, 0);
      if (day < new Date(now).setHours(0, 0, 0, 0)) day.setFullYear(day.getFullYear() + 1);
      dateGiven = true;
      matched.date = hit[0];
    }
  }

  /* -------------------------------- times -------------------------------- */
  let startMinutes = null;
  let endMinutes = null;

  // Range first: "7-8:30pm", "14:00-15:30", "9am to 11am"
  const range = stripOnce(
    text,
    /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|—|to|until|till)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/i
  );
  if (range.match) {
    const [, h1, m1, mer1, h2, m2, mer2] = range.match;
    // "7-8:30pm" — the meridiem on the end applies to both halves.
    const start = toMinutes(h1, m1, mer1 ?? mer2);
    const end = toMinutes(h2, m2, mer2 ?? mer1);
    if (start !== null && end !== null) {
      text = range.text;
      startMinutes = start;
      endMinutes = end > start ? end : end + 12 * 60; // "9-1" means 9am to 1pm
      matched.time = range.match[0].trim();
    }
  }

  // Duration: "90m", "1h", "1h30", "2 hours", "45 min"
  let durationMinutes = null;
  if (endMinutes === null) {
    const hm = stripOnce(text, /\b(\d{1,2})\s*h(?:rs?|ours?)?\s*(\d{1,2})?\s*m?(?:ins?|inutes?)?\b/i);
    if (hm.match && (hm.match[2] !== undefined || /h/i.test(hm.match[0]))) {
      text = hm.text;
      durationMinutes = Number(hm.match[1]) * 60 + Number(hm.match[2] ?? 0);
      matched.duration = hm.match[0].trim();
    } else {
      const mins = stripOnce(text, /\b(\d{1,3})\s*m(?:ins?|inutes?)?\b/i);
      if (mins.match) {
        text = mins.text;
        durationMinutes = Number(mins.match[1]);
        matched.duration = mins.match[0].trim();
      }
    }
  }

  // Single start time: "at 3pm", "3pm", "15:00"
  if (startMinutes === null) {
    const at = stripOnce(
      text,
      /\b(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))\s*(am|pm|a\.m\.|p\.m\.)?\b|\b(?:at\s+)?(\d{1,2})\s*(am|pm|a\.m\.|p\.m\.)\b/i
    );
    if (at.match) {
      const groups = at.match;
      const value =
        groups[1] !== undefined
          ? toMinutes(groups[1], groups[2], groups[3])
          : toMinutes(groups[4], null, groups[5]);
      if (value !== null) {
        text = at.text;
        startMinutes = value;
        matched.time = at.match[0].trim();
      }
    }
  }

  // "tomorrow evening" with no clock time.
  if (startMinutes === null) {
    const part = stripOnce(text, new RegExp(`\\b(${Object.keys(DAY_PARTS).join('|')})\\b`, 'i'));
    if (part.match) {
      text = part.text;
      startMinutes = DAY_PARTS[part.match[1].toLowerCase()] * 60;
      matched.dayPart = part.match[1];
    } else if (matched.dayPart === 'tonight') {
      startMinutes = DAY_PARTS.tonight * 60;
    }
  }

  /* ------------------------------ assemble ------------------------------ */
  const isToday = day.toDateString() === new Date(now).toDateString();

  if (startMinutes === null) {
    if (isToday) {
      // Next clean 15-minute boundary.
      const mins = now.getHours() * 60 + now.getMinutes();
      startMinutes = Math.ceil((mins + 5) / 15) * 15;
    } else {
      startMinutes = Math.max(dayStartHour, 9) * 60;
    }
  }

  const start = new Date(day);
  start.setMinutes(startMinutes, 0, 0);

  // "3pm" when it's already 6pm and no date was given means tomorrow.
  if (!dateGiven && start < now) {
    start.setDate(start.getDate() + 1);
  }

  let end;
  if (endMinutes !== null) {
    end = new Date(start);
    end.setHours(0, endMinutes, 0, 0);
  } else {
    end = new Date(start.getTime() + (durationMinutes ?? defaultMinutes) * 60000);
  }
  if (end <= start) end = new Date(start.getTime() + defaultMinutes * 60000);

  // Tidy leftovers: filler words and dangling punctuation.
  const title = clean(
    text
      .replace(/\b(at|on|for|from|this|the)\b/gi, ' ')
      .replace(/[,;:]\s*$/, '')
      .replace(/^\s*[-–—]\s*/, '')
  );

  // A zero-length break is not a break.
  if (breakMinutes !== null && breakMinutes <= 0) {
    breakMinutes = null;
    breakEvery = null;
    breakCount = null;
    delete matched.breaks;
  }

  // "two 5 minute breaks" across the block becomes an interval between them.
  const totalMinutes = (end - start) / 60000;
  if (breakMinutes !== null && breakEvery === null && breakCount) {
    const work = totalMinutes - breakMinutes * breakCount;
    breakEvery = Math.max(5, Math.round(work / (breakCount + 1)));
  }

  return {
    title: title || 'Study session',
    subject,
    priority,
    break_minutes: breakMinutes,
    break_every_minutes: breakEvery,
    start_at: start.toISOString(),
    end_at: end.toISOString(),
    matched,
  };
}
