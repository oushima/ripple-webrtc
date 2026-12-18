// "Add to calendar" for a scheduled meeting: Google Calendar and Outlook open their own "new event"
// page with the details filled in; Apple Calendar (and any other app) gets a standard .ics file.
// Nothing is sent anywhere until the person picks one.
export type CalendarEvent = { title: string; start: Date; minutes: number; link: string }

const utc = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
const end = (e: CalendarEvent) => new Date(e.start.getTime() + e.minutes * 60_000)
const details = (e: CalendarEvent) => 'Join the Ripple meeting: ' + e.link

export function googleLink(e: CalendarEvent) {
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    dates: utc(e.start) + '/' + utc(end(e)),
    details: details(e),
    location: e.link,
  })
  return 'https://calendar.google.com/calendar/render?' + q
}

export function outlookLink(e: CalendarEvent) {
  const q = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: e.title,
    startdt: e.start.toISOString(),
    enddt: end(e).toISOString(),
    body: details(e),
    location: e.link,
  })
  return 'https://outlook.live.com/calendar/0/deeplink/compose?' + q
}

const escape = (text: string) =>
  text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

export function icsFile(e: CalendarEvent, uid: string) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ripple//Meetings//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:' + uid + '@ripple',
    'DTSTAMP:' + utc(new Date()),
    'DTSTART:' + utc(e.start),
    'DTEND:' + utc(end(e)),
    'SUMMARY:' + escape(e.title),
    'DESCRIPTION:' + escape(details(e)),
    'LOCATION:' + escape(e.link),
    'URL:' + e.link,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' })
}

export function downloadIcs(e: CalendarEvent, uid: string) {
  const url = URL.createObjectURL(icsFile(e, uid))
  const a = document.createElement('a')
  a.href = url
  a.download = (e.title.replace(/[^\w\- ]+/g, '').trim() || 'Ripple meeting') + '.ics'
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
