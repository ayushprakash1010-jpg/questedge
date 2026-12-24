/**
 * Works out where a job really is from the free text employers type, such as
 * "Remote - US; USA", "Hybrid - Bangalore" or "Remote, Global".
 *
 * The answer goes in the existing `country` column: a normal two-letter code, or
 * one of the two codes below. That is why no migration is needed.
 */

/** Remote with no country limit, or open to all of Asia: people in India can apply. */
export const OPEN_REMOTE = 'WW';

/** Outside India, but not one country we can name: "EMEA", "LATAM" or an unfamiliar place. */
export const UNKNOWN_PLACE = 'ZZ';

/** Country codes of jobs that people in India can apply for. */
export const OPEN_TO_INDIA = ['IN', OPEN_REMOTE];

export interface JobPlace {
  location?: string;
  city?: string;
  state?: string;
  country: string;
}

/** City name -> its state, plus other names people use for the city. */
const INDIAN_CITIES: Record<string, { state: string; aliases?: string[] }> = {
  Bengaluru: { state: 'Karnataka', aliases: ['bangalore', 'blr'] },
  Mumbai: { state: 'Maharashtra', aliases: ['bombay'] },
  'Navi Mumbai': { state: 'Maharashtra' },
  Thane: { state: 'Maharashtra' },
  Pune: { state: 'Maharashtra' },
  Nagpur: { state: 'Maharashtra' },
  Nashik: { state: 'Maharashtra' },
  'New Delhi': { state: 'Delhi', aliases: ['delhi ncr', 'delhi-ncr', 'delhi', 'ncr'] },
  Gurugram: { state: 'Haryana', aliases: ['gurgaon'] },
  Faridabad: { state: 'Haryana' },
  Noida: { state: 'Uttar Pradesh' },
  'Greater Noida': { state: 'Uttar Pradesh' },
  Ghaziabad: { state: 'Uttar Pradesh' },
  Lucknow: { state: 'Uttar Pradesh' },
  Kanpur: { state: 'Uttar Pradesh' },
  Hyderabad: { state: 'Telangana', aliases: ['secunderabad', 'hyd'] },
  Chennai: { state: 'Tamil Nadu', aliases: ['madras'] },
  Coimbatore: { state: 'Tamil Nadu' },
  Madurai: { state: 'Tamil Nadu' },
  Kolkata: { state: 'West Bengal', aliases: ['calcutta'] },
  Ahmedabad: { state: 'Gujarat' },
  Vadodara: { state: 'Gujarat', aliases: ['baroda'] },
  Surat: { state: 'Gujarat' },
  Gandhinagar: { state: 'Gujarat' },
  Jaipur: { state: 'Rajasthan' },
  Kochi: { state: 'Kerala', aliases: ['cochin'] },
  Thiruvananthapuram: { state: 'Kerala', aliases: ['trivandrum'] },
  Chandigarh: { state: 'Chandigarh' },
  Mohali: { state: 'Punjab' },
  Indore: { state: 'Madhya Pradesh' },
  Bhopal: { state: 'Madhya Pradesh' },
  Visakhapatnam: { state: 'Andhra Pradesh', aliases: ['vizag'] },
  Vijayawada: { state: 'Andhra Pradesh' },
  Mysuru: { state: 'Karnataka', aliases: ['mysore'] },
  Mangaluru: { state: 'Karnataka', aliases: ['mangalore'] },
  Bhubaneswar: { state: 'Odisha' },
  Patna: { state: 'Bihar' },
  Dehradun: { state: 'Uttarakhand' },
  Guwahati: { state: 'Assam' },
};

const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland',
  'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

const cityByAlias = new Map<string, string>();
for (const [city, { aliases = [] }] of Object.entries(INDIAN_CITIES)) {
  for (const name of [city, ...aliases]) cityByAlias.set(name.toLowerCase(), city);
}

/** Whole words only, longest first, so "New Delhi" wins over "Delhi" and "Hyde Park" is not "Hyd". */
const anyOf = (names: string[], flags = 'gi') =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${[...names]
      .sort((a, b) => b.length - a.length)
      .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|')})(?![\\p{L}\\p{N}])`,
    `${flags}u`,
  );

const INDIAN_CITY = anyOf([...cityByAlias.keys()]);
const INDIAN_STATE = anyOf(INDIAN_STATES);
const INDIA = /\bindia\b/i;
const INDIA_CODE = /\bIND\b/;

/** Short names people type. Full country names come from Node's own list below. */
const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'US', us: 'US', 'u.s.': 'US', 'u.s.a.': 'US', 'united states of america': 'US',
  uk: 'GB', gbr: 'GB', england: 'GB', scotland: 'GB', wales: 'GB', 'northern ireland': 'GB',
  uae: 'AE', ksa: 'SA', korea: 'KR', 'hong kong': 'HK', 'czech republic': 'CZ', turkey: 'TR',
  can: 'CA', aus: 'AU', jpn: 'JP', deu: 'DE', swe: 'SE', macedonia: 'MK',
};

/**
 * "Georgia" and "Jersey" nearly always mean the US states, India is handled on its own,
 * and the rest are not countries (European Union, eurozone, United Nations, unknown).
 */
const SKIPPED_REGIONS = new Set(['GE', 'JE', 'IN', 'EU', 'EZ', 'UN', UNKNOWN_PLACE]);

const countryByName = new Map<string, string>(Object.entries(COUNTRY_ALIASES));
const regionNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
for (let i = 0; i < 26 * 26; i++) {
  const code = String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26));
  // Retired codes share a name with the current one: "DD" is also called Germany.
  const isCurrent = new Intl.Locale(`und-${code}`).region === code;
  const name = isCurrent && !SKIPPED_REGIONS.has(code) ? regionNames.of(code) : undefined;
  if (name && !countryByName.has(name.toLowerCase())) {
    countryByName.set(name.toLowerCase(), code);
  }
}
const COUNTRY = anyOf([...countryByName.keys()]);

const CANADIAN_PROVINCE =
  /[,-]\s*(?:ON|BC|QC|AB|MB|NS)\b|\b(?:Ontario|Quebec|British Columbia|Alberta)\b/;
const US_STATE =
  /(?:^|[,;/-]\s*)(?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\b|\b(?:Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New (?:Hampshire|Jersey|Mexico|York)|(?:North|South) (?:Carolina|Dakota)|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|Tennessee|Texas|Utah|Vermont|Virginia|Washington|Wisconsin|Wyoming)\b/;

/** Big cities that employers often name without a country. */
const HUB_CITIES: Record<string, string> = {
  'san francisco': 'US', sf: 'US', nyc: 'US', chicago: 'US', seattle: 'US', austin: 'US',
  boston: 'US', denver: 'US', atlanta: 'US', 'palo alto': 'US', 'los angeles': 'US',
  london: 'GB', cardiff: 'GB', dublin: 'IE', paris: 'FR', berlin: 'DE', munich: 'DE',
  amsterdam: 'NL', stockholm: 'SE', madrid: 'ES', barcelona: 'ES', belgrade: 'RS',
  toronto: 'CA', vancouver: 'CA', montreal: 'CA', tokyo: 'JP', seoul: 'KR', sydney: 'AU',
  melbourne: 'AU', beijing: 'CN', shanghai: 'CN', dubai: 'AE', 'são paulo': 'BR',
  'sao paulo': 'BR', 'tel aviv': 'IL',
};
const HUB_CITY = anyOf(Object.keys(HUB_CITIES));

/** Words that say how people work, not where. */
const WORK_STYLE =
  /\b(?:fully|remotely|remote|friendly|travel[- ]required|hybrid|in[- ]office|on[- ]?site|office|distributed|home[- ]?based|work from home|wfh|flexible|multiple|various|locations?|n\/?a)\b/gi;
const ANY_COUNTRY = /^(?:world\s?wide|global(?:ly)?|anywhere|everywhere|international)$/i;
const ALL_OF_ASIA = /^(?:apac|apj|apjc|asia|asia[- ]pacific)$/i;

const tidy = (text?: string | null) => (text || '').replace(/\s+/g, ' ').trim();

const withoutWorkStyle = (text: string) =>
  tidy(text.replace(WORK_STYLE, ' ').replace(/[^\p{L}\p{N}.\s-]/gu, ' ')).replace(
    /^[\s.-]+|[\s-]+$/g,
    '',
  );

/** False for text like "Remote", "Hybrid" or "N/A", which says how people work but not where. */
export function namesAPlace(text?: string | null): boolean {
  return /\p{L}/u.test(withoutWorkStyle(text || ''));
}

/** Reads the work style that some boards only put in the location text. */
export function workplaceFromText(text?: string | null): 'Remote' | 'Hybrid' | 'OnSite' {
  if (/remote|distributed|home[- ]?based|work from home/i.test(text || '')) return 'Remote';
  return /hybrid/i.test(text || '') ? 'Hybrid' : 'OnSite';
}

/** Rewrites old or short city names: "Bangalore / Gurgaon" becomes "Bengaluru / Gurugram". */
export function canonicalizeCityNames(text: string): string {
  return text.replace(INDIAN_CITY, (name) => {
    const city = cityByAlias.get(name.toLowerCase()) || name;
    // Leave "Delhi" alone: "New Delhi" already contains it.
    return city.toLowerCase().includes(name.toLowerCase()) && name !== name.toLowerCase()
      ? name
      : city;
  });
}

/**
 * Two-letter code of the first country named in the text, or undefined.
 * Turn `usStates` off for places people type in their own profile: "Salem, TN" is Tamil Nadu.
 */
export function findCountry(text?: string | null, { usStates = true } = {}): string | undefined {
  const clean = tidy(text);
  if (!clean) return undefined;
  for (const [name] of clean.matchAll(COUNTRY)) {
    const lower = name.toLowerCase();
    // "us" and "can" are also English words, so they only count in capitals.
    if ((lower === 'us' || lower === 'can') && name !== name.toUpperCase()) continue;
    if (lower === 'mexico' && /\bnew mexico\b/i.test(clean)) continue;
    return countryByName.get(lower);
  }
  if (CANADIAN_PROVINCE.test(clean)) return 'CA';
  if (usStates && US_STATE.test(clean)) return 'US';
  const hub = clean.match(HUB_CITY)?.[0];
  return hub ? HUB_CITIES[hub.toLowerCase()] : undefined;
}

function isOpenToAnyCountry(text: string, knownPlace: string): boolean {
  if (!namesAPlace(text)) return !namesAPlace(knownPlace);
  if (/^(?:all|any)$/i.test(withoutWorkStyle(text))) return true;
  return text.split(';').some((place) => {
    const items = place.split(/[,(]/).map(withoutWorkStyle).filter(Boolean);
    return items.some(
      (item, i) =>
        ANY_COUNTRY.test(item) ||
        // "APAC, Europe" is a list of regions, but in "Sydney, Australia, APAC" it is only a label.
        (ALL_OF_ASIA.test(item) && (items.length === 1 || i < items.length - 1)),
    );
  });
}

/**
 * Some "work from anywhere" jobs say in their own text that they are not, such as "DO NOT APPLY IF
 * YOU ARE NOT LIVING IN THE UNITED STATES", or list the eligible countries without India.
 * Returns where the job is really open, or undefined when the text sets no such limit.
 */
export function findStatedLimit(description?: string | null): string | undefined {
  const text = tidy(description);
  const [, onlyIn] =
    text.match(
      /\bdo not apply\b[^.!?]{0,40}\b(?:not|unless|outside)\b((?:[^.!?]|\.(?=\S)){0,160})/i,
    ) || [];
  if (onlyIn && /\b(?:liv(?:e|ing)|based|located|resid(?:e|ing|ent))\b/i.test(onlyIn)) {
    const country = INDIA.test(onlyIn) ? undefined : findCountry(onlyIn);
    if (country) return country;
  }

  const [eligible = ''] = text.match(/\beligible countries\b.{0,800}/i) || [];
  const named = new Set([...eligible.matchAll(COUNTRY)].map(([name]) => name.toLowerCase()));
  const includesIndia = INDIA.test(eligible) || /\b(?:worldwide|anywhere|any country|all countries)\b/i.test(eligible);
  return named.size >= 5 && !includesIndia ? UNKNOWN_PLACE : undefined;
}

function describeIndia(
  text: string,
  cities: string[],
  city?: string,
  state?: string,
): string {
  const extraWords = withoutWorkStyle(
    text
      .replace(INDIAN_CITY, ' ')
      .replace(INDIAN_STATE, ' ')
      .replace(INDIA, ' ')
      .replace(/\b(?:india|IND?|apac|asia)\b/gi, ' '),
  );
  const isOnePlace = cities.length <= 1 && !/\p{L}/u.test(extraWords);
  if (isOnePlace) {
    if (city) return state && state !== city ? `${city}, ${state}` : city;
    return state ? `${state}, India` : 'India';
  }
  const label = canonicalizeCityNames(text);
  return INDIA.test(label) || cities.length || state ? label : `${label}, India`;
}

/** Finds the real place of a job. `isRemote` is the final answer on whether it is remote. */
export function resolveJobPlace(
  raw: { locationRaw?: string; city?: string; state?: string; country?: string },
  isRemote: boolean,
): JobPlace {
  const text = tidy(raw.locationRaw);
  const knownPlace = [raw.city, raw.state, raw.country].map(tidy).filter(Boolean).join(', ');
  const everything = `${text}; ${knownPlace}`;
  const label = (place: string) =>
    isRemote && !/remote/i.test(place) ? `${place} (Remote)` : place;

  const cities = [
    ...new Set(
      [...everything.matchAll(INDIAN_CITY)].map(([name]) => cityByAlias.get(name.toLowerCase())!),
    ),
  ];
  const stateMatch = everything.match(INDIAN_STATE)?.[0];
  const saysIndia =
    INDIA.test(everything) || INDIA_CODE.test(everything) || tidy(raw.country) === 'IN';
  const isIndia =
    saysIndia || ((cities.length > 0 || !!stateMatch) && !/\bpakistan\b/i.test(everything));

  if (isIndia) {
    const namedState = INDIAN_STATES.find((s) => s.toLowerCase() === stateMatch?.toLowerCase());
    // "Aligarh, Uttar Pradesh": a smaller city that is not in the list above.
    const smallCity = namedState
      ? text.match(new RegExp(`^([\\p{L} ]+),\\s*${namedState}`, 'iu'))?.[1]?.trim()
      : undefined;
    const givenCity = INDIA.test(raw.city || '') ? undefined : tidy(raw.city);
    const city = cities[0] || smallCity || givenCity || undefined;
    const state = (cities[0] && INDIAN_CITIES[cities[0]].state) || namedState;
    return {
      location: label(describeIndia(text || knownPlace, cities, city, state)),
      city,
      state,
      country: 'IN',
    };
  }

  const place = namesAPlace(text) ? text : knownPlace;
  const location = place ? label(place) : isRemote ? 'Remote' : undefined;
  if (isRemote && isOpenToAnyCountry(text, knownPlace)) {
    // Any city given here is only the employer's head office.
    return { location, country: OPEN_REMOTE };
  }
  const code = tidy(raw.country);
  return {
    location,
    city: tidy(raw.city) || undefined,
    state: tidy(raw.state) || undefined,
    country:
      findCountry(text) ||
      (/^[A-Z]{2}$/.test(code) ? code : findCountry(knownPlace)) ||
      UNKNOWN_PLACE,
  };
}

/**
 * The old code saved "IN" whenever it did not know the place. Those rows are left out
 * of India lists until a sync has read their real place.
 */
const SAVED_WITHOUT_A_PLACE = ['IN', 'Remote'];

/** Database filter for jobs that people in India can apply for. */
export const OPEN_TO_INDIA_FILTER = {
  country: { in: OPEN_TO_INDIA },
  NOT: { country: 'IN', city: null, location: { in: SAVED_WITHOUT_A_PLACE } },
};

/**
 * Keeps the jobs one person can take: in India, open remote, or abroad in a country or
 * city from their own profile.
 */
export function jobsWithinReach<
  T extends { country?: string | null; city?: string | null; location?: string | null },
>(jobs: T[], places: string[]): T[] {
  const named = places.filter((place) => namesAPlace(place) && !ANY_COUNTRY.test(place.trim()));
  const countries = new Set([
    ...OPEN_TO_INDIA,
    ...named.map((place) => findCountry(place, { usStates: false })),
  ]);
  // "Remote, India" names no city: its first part only says how the person wants to work.
  const cities = named.map((place) => place.split(',')[0].trim()).filter(namesAPlace);
  const namedCity = cities.length > 0 ? anyOf(cities, 'i') : undefined;

  return jobs.filter((job) => {
    if (!job.country) return true;
    if (job.country === 'IN') {
      return Boolean(job.city) || !SAVED_WITHOUT_A_PLACE.includes(job.location || '');
    }
    return countries.has(job.country) || Boolean(namedCity?.test(job.location || ''));
  });
}
