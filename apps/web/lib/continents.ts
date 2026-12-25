/** Continent of each country (ISO alpha-2), for the visited-countries stats. */
const BY_CONTINENT: Record<string, string> = {
  Africa:
    'DZ AO BJ BW BF BI CM CV CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW',
  Asia:
    'AF AM AZ BH BD BT BN KH CN CY GE IN ID IR IQ IL JP JO KZ KW KG LA LB MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE HK MO',
  Europe:
    'AL AD AT BY BE BA BG HR CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA',
  'North America':
    'AG BS BB BZ CA CR CU DM DO SV GD GT HT HN JM MX NI PA KN LC VC TT US GL PR',
  'South America': 'AR BO BR CL CO EC GY PY PE SR UY VE FK',
  Oceania: 'AU FJ KI MH FM NR NZ PW PG WS SB TO TV VU NC',
  Antarctica: 'AQ TF',
};
const MAP = new Map<string, string>();
for (const [c, list] of Object.entries(BY_CONTINENT)) for (const a2 of list.split(' ')) MAP.set(a2, c);

export function continentOf(a2: string): string | null {
  return MAP.get(a2.toUpperCase()) ?? null;
}
/** The six inhabited continents people count. */
export const CONTINENT_COUNT = 6;
