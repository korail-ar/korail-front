import type { Journey } from './useJourney';

/** The supplied 3D footage covers only the ticket office to platforms 11 and 12. */
export default function hasTicketOffice3DGuide(
  journey: Pick<Journey, 'start' | 'destination' | 'platformNumber' | 'mode' | 'status'>,
): boolean {
  const fromTicketOffice = journey.start.id === 'ticket-office'
    || journey.start.id === 'facility:32';
  return journey.status === 'ok'
    && journey.mode === 'normal'
    && fromTicketOffice
    && journey.destination?.id === 8
    && (journey.platformNumber === 11 || journey.platformNumber === 12);
}
