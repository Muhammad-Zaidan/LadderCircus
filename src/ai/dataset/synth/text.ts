import type { Lang, Text } from '../../../i18n';
import type { Rng } from './rng';

/* Vocabulary and phrasing helpers for synthetic prompts. Words are what people actually type in
   Indonesian workshops and English manuals, including casual and technician styles. */

export interface Thing extends Text { stem: string; kw: string[] }

/** Motor-driven machines (a contactor KM_<stem>). */
export const MACHINES: Thing[] = [
  { id: 'pompa air', en: 'water pump', stem: 'PUMP', kw: ['pompa', 'pump', 'air', 'water'] },
  { id: 'pompa transfer', en: 'transfer pump', stem: 'TPUMP', kw: ['pompa', 'pump', 'transfer'] },
  { id: 'pompa booster', en: 'booster pump', stem: 'BOOSTER', kw: ['pompa', 'pump', 'booster'] },
  { id: 'pompa hidrolik', en: 'hydraulic pump', stem: 'HPU', kw: ['hidrolik', 'hydraulic', 'pompa', 'pump'] },
  { id: 'konveyor', en: 'conveyor', stem: 'CONV', kw: ['konveyor', 'conveyor', 'belt'] },
  { id: 'screw conveyor', en: 'screw conveyor', stem: 'SCREW', kw: ['screw', 'konveyor', 'conveyor'] },
  { id: 'kipas exhaust', en: 'exhaust fan', stem: 'EXFAN', kw: ['kipas', 'fan', 'exhaust'] },
  { id: 'blower', en: 'blower', stem: 'BLOWER', kw: ['blower', 'kipas', 'fan'] },
  { id: 'kompresor', en: 'compressor', stem: 'COMP', kw: ['kompresor', 'compressor', 'angin', 'air'] },
  { id: 'mixer', en: 'mixer', stem: 'MIXER', kw: ['mixer', 'aduk', 'mix'] },
  { id: 'motor pengaduk', en: 'agitator', stem: 'AGIT', kw: ['pengaduk', 'agitator', 'aduk', 'mix'] },
  { id: 'crusher', en: 'crusher', stem: 'CRUSHER', kw: ['crusher', 'penghancur', 'batu'] },
  { id: 'mesin gerinda', en: 'grinder', stem: 'GRINDER', kw: ['gerinda', 'grinder'] },
  { id: 'mesin bubut', en: 'lathe', stem: 'LATHE', kw: ['bubut', 'lathe'] },
  { id: 'mesin gergaji', en: 'saw', stem: 'SAW', kw: ['gergaji', 'saw'] },
  { id: 'mesin bor', en: 'drill', stem: 'DRILL', kw: ['bor', 'drill'] },
  { id: 'feeder', en: 'feeder', stem: 'FEEDER', kw: ['feeder', 'pengumpan'] },
  { id: 'bucket elevator', en: 'bucket elevator', stem: 'BUCKET', kw: ['bucket', 'elevator', 'timba'] },
  { id: 'kipas cooling tower', en: 'cooling tower fan', stem: 'CTFAN', kw: ['cooling', 'tower', 'kipas', 'fan'] },
  { id: 'motor ball mill', en: 'ball mill', stem: 'MILL', kw: ['mill', 'giling', 'ball'] },
  { id: 'pompa celup', en: 'submersible pump', stem: 'SUBPUMP', kw: ['pompa', 'pump', 'celup', 'submersible'] },
  { id: 'rotary dryer', en: 'rotary dryer', stem: 'DRYER', kw: ['dryer', 'pengering', 'rotary'] },
  { id: 'mesin press', en: 'press', stem: 'PRESS', kw: ['press', 'pres'] },
  { id: 'mesin pencacah', en: 'shredder', stem: 'SHRED', kw: ['pencacah', 'shredder'] },
];

/** Simple on/off loads for timer and logic programs. */
export const LOADS: Thing[] = [
  { id: 'lampu', en: 'lamp', stem: 'LAMP', kw: ['lampu', 'lamp', 'light'] },
  { id: 'buzzer', en: 'buzzer', stem: 'BUZZER', kw: ['buzzer', 'alarm'] },
  { id: 'sirine', en: 'siren', stem: 'SIREN', kw: ['sirine', 'siren', 'alarm'] },
  { id: 'solenoid valve', en: 'solenoid valve', stem: 'VALVE', kw: ['valve', 'solenoid', 'katup'] },
  { id: 'kipas', en: 'fan', stem: 'FAN', kw: ['kipas', 'fan'] },
  { id: 'pemanas', en: 'heater', stem: 'HEATER', kw: ['pemanas', 'heater', 'heating'] },
  { id: 'pompa', en: 'pump', stem: 'PUMP', kw: ['pompa', 'pump'] },
  { id: 'konveyor', en: 'conveyor', stem: 'CONV', kw: ['konveyor', 'conveyor'] },
  { id: 'kunci pintu magnetik', en: 'magnetic door lock', stem: 'LOCK', kw: ['kunci', 'lock', 'pintu', 'door', 'magnetik'] },
  { id: 'lampu indikator', en: 'indicator lamp', stem: 'PILOT', kw: ['lampu', 'lamp', 'indikator', 'indicator', 'pilot'] },
  { id: 'horn', en: 'horn', stem: 'HORN', kw: ['horn', 'klakson', 'alarm'] },
  { id: 'silinder pneumatik', en: 'pneumatic cylinder', stem: 'CYL', kw: ['silinder', 'cylinder', 'pneumatik', 'pneumatic'] },
];

export const LOCATIONS: Text[] = [
  { id: 'panel', en: 'the panel' }, { id: 'lapangan', en: 'the field' }, { id: 'ruang kontrol', en: 'the control room' },
];

/** Run permissives: sensors that are ON when it is safe to run. */
export const PERMISSIVES: (Text & { name: string })[] = [
  { name: 'GUARD_OK', id: 'pintu pengaman tertutup', en: 'the guard door is closed' },
  { name: 'OIL_OK', id: 'tekanan oli cukup', en: 'oil pressure is OK' },
  { name: 'AIR_OK', id: 'tekanan angin cukup', en: 'air pressure is OK' },
  { name: 'WATER_OK', id: 'air di bak sumber cukup', en: 'there is water in the supply sump' },
  { name: 'COOL_OK', id: 'sistem pendingin normal', en: 'the cooling system is normal' },
  { name: 'DOOR_OK', id: 'pintu panel tertutup', en: 'the panel door is closed' },
];

export const ITEMS: (Text & { kw: string[] })[] = [
  { id: 'botol', en: 'bottles', kw: ['botol', 'bottle'] }, { id: 'kardus', en: 'boxes', kw: ['kardus', 'box'] },
  { id: 'produk', en: 'products', kw: ['produk', 'product'] }, { id: 'kaleng', en: 'cans', kw: ['kaleng', 'can'] },
  { id: 'karung', en: 'sacks', kw: ['karung', 'sack'] }, { id: 'paket', en: 'parcels', kw: ['paket', 'parcel'] },
  { id: 'galon', en: 'water jugs', kw: ['galon', 'jug'] }, { id: 'benda', en: 'parts', kw: ['benda', 'part'] },
];

export const pickName = <T>(r: Rng, xs: T[]) => r.pick(xs);

/** "5 detik", "0,5 detik", "2 menit" / "5 s", "2 minutes". */
export function dur(ms: number, lang: Lang, r?: Rng): string {
  if (ms >= 60000 && ms % 60000 === 0) {
    const m = ms / 60000;
    return lang === 'id' ? `${m} menit` : `${m} minute${m > 1 ? 's' : ''}`;
  }
  const s = ms / 1000;
  if (lang === 'id') {
    const n = String(s).replace('.', ',');
    return r && r.chance(0.25) ? `${n} dtk` : `${n} detik`;
  }
  return r ? r.pick([`${s} s`, `${s} seconds`, `${s} sec`]).replace(/^1 seconds$/, '1 second') : `${s} s`;
}

export function list(items: string[], lang: Lang): string {
  if (items.length <= 1) return items.join('');
  const and = lang === 'id' ? ' dan ' : ' and ';
  return items.slice(0, -1).join(', ') + and + items[items.length - 1];
}

/** English indefinite article: "an exhaust fan", "a pump". */
export const an = (w: string) => `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;

export const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Pick k different sentences (or all if fewer). */
export function choose(r: Rng, xs: string[], k: number): string[] {
  return r.sample([...new Set(xs.map((x) => x.replace(/\s+/g, ' ').replace(/\s+([,.:])/g, '$1').trim()))], k);
}
