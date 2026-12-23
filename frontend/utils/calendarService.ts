/**
 * Générateur d'événements Calendrier Outlook / Teams (.ics)
 * et liens directs de réunion.
 */

export interface CalendarEventProps {
  title: string;
  description: string;
  location?: string;
  startDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  durationMinutes?: number;
  attendeeEmail?: string;
  organizerEmail?: string;
  teamsLink?: string;
}

export const buildIcsContent = (event: CalendarEventProps): string => {
  const duration = event.durationMinutes || 45;
  const startHour = event.startTime ? parseInt(event.startTime.split(':')[0] || '14', 10) : 14;
  const startMin = event.startTime ? parseInt(event.startTime.split(':')[1] || '00', 10) : 0;

  // Date parsing
  const dateParts = event.startDate ? event.startDate.split('-') : ['2026', '10', '15'];
  const year = parseInt(dateParts[0], 10);
  const month = parseInt(dateParts[1], 10) - 1;
  const day = parseInt(dateParts[2], 10);

  const startObj = new Date(year, month, day, startHour, startMin);
  const endObj = new Date(startObj.getTime() + duration * 60000);

  // Échappement RFC 5545 : un retour à la ligne ou un ";" dans un nom client ne doit pas casser le fichier
  const esc = (v: string) => (v || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

  const formatIcsDate = (d: Date) => {
    return d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  };

  const icsContent = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Q3 Expertise//Cabinet CRM//FR
CALSCALE:GREGORIAN
METHOD:REQUEST
BEGIN:VEVENT
UID:q3-${Date.now()}@q3expertise.fr
DTSTAMP:${formatIcsDate(new Date())}
DTSTART:${formatIcsDate(startObj)}
DTEND:${formatIcsDate(endObj)}
SUMMARY:${esc(event.title)}
DESCRIPTION:${esc(event.description)}${event.teamsLink ? `\\n\\nLien Réunion Teams : ${esc(event.teamsLink)}` : ''}
LOCATION:${esc(event.teamsLink || 'Visioconférence Microsoft Teams (Q3 Expertise)')}
STATUS:CONFIRMED
ORGANIZER;CN=Q3 Expertise:mailto:${event.organizerEmail || 'contact@q3expertise.fr'}
${event.attendeeEmail ? `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;CN=Client:mailto:${event.attendeeEmail}` : ''}
END:VEVENT
END:VCALENDAR`.trim();

  return icsContent;
};

export const generateIcsCalendarFile = (event: CalendarEventProps): void => {
  const icsContent = buildIcsContent(event);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `RDV_Q3_Expertise_${event.startDate}.ics`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
};
