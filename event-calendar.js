const EventCalendar = (() => {
  const timeZone = 'America/New_York';
  const eventLocation = 'Somos Reino Church, 2824 Michigan Ave Unit F, Kissimmee, FL 34744';
  const localDateTime = (date, time) => new Date(date + 'T' + time + ':00Z');
  const calendarDateTime = date => date.toISOString().replace(/[-:]/g, '').slice(0, 15);
  const escapeText = value => value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[,;]/g, '\\$&');

  function nextWeeklyDate(weekday) {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(now);
    const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const today = new Date(Date.UTC(date.year, Number(date.month) - 1, date.day));
    today.setUTCDate(today.getUTCDate() + (Number(weekday) - today.getUTCDay() + 7) % 7);
    return today.toISOString().slice(0, 10);
  }

  function foldLine(line) {
    const encoder = new TextEncoder();
    let result = '';
    let length = 0;
    for (const character of line) {
      const size = encoder.encode(character).length;
      if (length + size > 75) {
        result += '\r\n ';
        length = 1;
      }
      result += character;
      length += size;
    }
    return result;
  }

  function icsFile({ uid, title, details, start, end, recurrence }) {
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Somos Reino Church//Events//EN',
      'BEGIN:VTIMEZONE', 'TZID:' + timeZone,
      'BEGIN:DAYLIGHT', 'DTSTART:20070311T020000', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400',
      'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT',
      'BEGIN:STANDARD', 'DTSTART:20071104T020000', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500',
      'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD', 'END:VTIMEZONE',
      'BEGIN:VEVENT',
      'UID:' + uid + '@somosreino.org',
      'DTSTAMP:' + calendarDateTime(new Date()) + 'Z',
      'DTSTART;TZID=' + timeZone + ':' + start,
      'DTEND;TZID=' + timeZone + ':' + end,
      ...(recurrence ? [recurrence] : []),
      'SUMMARY:' + escapeText(title),
      'DESCRIPTION:' + escapeText(details),
      'LOCATION:' + escapeText(eventLocation),
      'END:VEVENT', 'END:VCALENDAR', ''
    ].map(foldLine).join('\r\n');
  }

  function createControl(source, occurrence) {
    const control = document.createElement('details');
    control.className = 'event-calendar-control';
    const trigger = document.createElement('summary');
    trigger.dataset.en = 'Add to calendar';
    trigger.dataset.es = 'Añadir al calendario';
    trigger.textContent = document.documentElement.lang === 'en' ? trigger.dataset.en : trigger.dataset.es;

    const options = document.createElement('div');
    options.className = 'event-calendar-options';
    const google = document.createElement('a');
    google.textContent = 'Google Calendar';
    google.target = '_blank';
    google.rel = 'noopener';
    const apple = document.createElement('a');
    apple.textContent = 'Apple Calendar';
    apple.download = 'somos-reino-event.ics';
    options.append(google, apple);
    control.append(trigger, options);

    function updateLinks() {
      const titleNode = source.querySelector('.event-title');
      const title = [...titleNode.childNodes].filter(node => node.nodeType === Node.TEXT_NODE)
        .map(node => node.textContent).join('').trim();
      const eventDetails = source.querySelector('.event-details').textContent.trim();
      const registration = source.querySelector('a.event-tag');
      const details = [eventDetails, registration?.href].filter(Boolean).join('\n');
      const { date, dow, start: startTime, endTime } = source.dataset;
      const recurring = !occurrence && dow !== undefined;
      const eventDate = occurrence || date || source.dataset.end || nextWeeklyDate(dow);
      const startDate = localDateTime(eventDate, startTime);
      // The site lists only a start time for some events. Reserve one hour for those.
      const endDate = endTime ? localDateTime(eventDate, endTime) : new Date(startDate.getTime() + 3600000);
      if (endDate < startDate) endDate.setUTCDate(endDate.getUTCDate() + 1);
      const start = calendarDateTime(startDate);
      const end = calendarDateTime(endDate);
      const recurrence = recurring ? 'RRULE:FREQ=WEEKLY' : '';
      const uidTitle = (titleNode.dataset.es || title).normalize('NFD').replace(/\p{M}/gu, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const uid = uidTitle + '-' + (recurring ? 'weekly-' + dow : start);

      const params = new URLSearchParams({
        action: 'TEMPLATE', text: title, details, location: eventLocation,
        dates: start + '/' + end, ctz: timeZone
      });
      if (recurrence) params.set('recur', recurrence);
      google.href = 'https://calendar.google.com/calendar/render?' + params;
      apple.href = 'data:text/calendar;charset=utf-8,' +
        encodeURIComponent(icsFile({ uid, title, details, start, end, recurrence }));
    }

    updateLinks();
    control.addEventListener('click', updateLinks);
    control.addEventListener('focusin', updateLinks);
    control.addEventListener('keydown', event => {
      if (event.key === 'Escape' && control.open) {
        control.open = false;
        trigger.focus();
      }
    });
    return control;
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-start]').forEach(source => {
      if (source.closest('#calendar-only-events')) return;
      source.querySelector('.event-details').after(createControl(source));
    });
  });

  return { createControl };
})();
