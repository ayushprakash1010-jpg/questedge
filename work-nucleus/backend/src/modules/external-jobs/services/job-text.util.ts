/**
 * Turns job descriptions into plain text, and finds the paragraphs a company repeats
 * across its postings ("About us", benefits, legal notes). Those say nothing about the
 * role, so card text and skill tags are taken from the rest.
 */

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '', shy: '',
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„',
  ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·',
  copy: '©', reg: '®', trade: '™', deg: '°', times: '×', rarr: '→',
  euro: '€', pound: '£', yen: '¥', cent: '¢',
};

function decodeEntities(text: string): string {
  return text.replace(
    // "&amp;nbsp;" and "&amp;amp;" are text that was escaped more than once.
    /&(?:amp;)*(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi,
    (entity: string, decimal?: string, hex?: string, name?: string) => {
      if (name) return NAMED_ENTITIES[name.toLowerCase()] ?? entity;
      const code = decimal ? parseInt(decimal, 10) : parseInt(hex!, 16);
      // Control characters and half pairs cannot be stored as text in Postgres.
      if (code < 32 || (code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff) return ' ';
      return String.fromCodePoint(code);
    },
  );
}

const BLOCK_TAG =
  /<\/?(?:p|div|li|ul|ol|br|hr|h[1-6]|t[rdh]|table|section|article|blockquote)\b[^>]*>/gi;
const ANY_TAG = /<\/?[a-z!][^>]*>/gi;

/** Splits a description into its paragraphs, headings and list items, as plain text. */
export function splitIntoBlocks(html: string): string[] {
  // Greenhouse sends its HTML escaped: decode once to see the tags, then again for the text.
  const markup = /<[a-z!/]/i.test(html) ? html : decodeEntities(html);
  return decodeEntities(
    markup
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(BLOCK_TAG, '\n')
      .replace(ANY_TAG, ' '),
  )
    .replace(ANY_TAG, ' ')
    .split('\n')
    .map((line) =>
      line
        .replace(/\s+/g, ' ')
        // "<b>React</b>, Node" must not become "React , Node".
        .replace(/ (?=[,;:!?)]|\.(?: |$))/g, '')
        .trim(),
    )
    .filter(Boolean);
}

/**
 * Finds the blocks that one company puts under many different job titles, in lower case.
 * Counting titles, not postings, keeps the text of one role that is open in ten cities.
 */
export function findRepeatedBlocks(
  jobs: { title: string; blocks: string[] }[],
  companyName: string,
): Set<string> {
  const titlesByBlock = new Map<string, Set<string>>();
  const allTitles = new Set<string>();
  for (const { title, blocks } of jobs) {
    const key = title.trim().toLowerCase();
    allTitles.add(key);
    for (const block of blocks) {
      const text = block.toLowerCase();
      const titles = titlesByBlock.get(text);
      if (titles) titles.add(key);
      else titlesByBlock.set(text, new Set([key]));
    }
  }
  // Big companies keep several versions of "Stripe is a financial platform…", so for a block that
  // opens with the company's name three titles are enough. Others need a quarter of all titles.
  const name = companyName.toLowerCase();
  const openings = name ? [name, `about ${name}`, `at ${name}`] : [];
  const enough = Math.max(3, allTitles.size / 4);
  const repeated = new Set<string>();
  for (const [block, titles] of titlesByBlock) {
    const needed = openings.some((opening) => block.startsWith(opening)) ? 3 : enough;
    if (titles.size >= needed) repeated.add(block);
  }
  return repeated;
}
