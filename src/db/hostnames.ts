import { hostName, type Reservation } from '../api/builds';
import { invalid } from '../api/errors';

// Only generated serial fields reach SQLite's printf as format directives.
// Both the template alphabet and all substitutions exclude percent signs.
export function hostFormat(input: Reservation, location: string, now: string) {
  const fields = new Map([
    ['family', input.family],
    ['location', location],
    ['provider', input.scope],
    ['zone', input.spec.zone],
    ['platform', input.kind === 'qemu' ? 'vm' : 'lxc'],
    ['timestamp', now.replace(/\D/g, '').slice(0, 14)],
  ]);
  let serials = 0;
  let random = false;
  const format = input.name_template.replace(
    /\{([^{}]*)\}/g,
    (_, field: string, offset: number) => {
      const value = fields.get(field);
      if (value !== undefined) return value;
      const serial = /^serial(?::0([1-9][0-9]?)d)?$/.exec(field);
      if (serial && Number(serial[1] ?? 1) <= 63) {
        serials++;
        return serial[1] ? '%0' + serial[1] + 'd' : '%d';
      }
      const count = Number(/^random:([1-9][0-9]?)$/.exec(field)?.[1]);
      if (count <= 63) {
        random = true;
        const symbols = 'abcdefghijklmnopqrstuvwxyz0123456789';
        const bytes = crypto.getRandomValues(new Uint8Array(count));
        return Array.from(bytes, (b, i) => symbols[b % (offset + i === 0 ? 26 : 36)]).join('');
      }
      throw invalid('Unknown hostname field or invalid width.');
    },
  );
  const preview = format.replace(/%0?(\d*)d/g, (_, n: string) => '1'.padStart(Number(n), '0'));
  if (!hostName.safeParse(preview).success)
    throw invalid(
      'The hostname must be a lowercase label of at most 63 characters starting with a letter.',
    );
  return { format, serials, random };
}
