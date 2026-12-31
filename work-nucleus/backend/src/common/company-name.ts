const LEGAL_ENDINGS =
  /(?: (?:private|pvt|limited|ltd|llp|llc|inc|plc|corp|corporation|co|company))+$/;

/**
 * What two spellings of one company's name have in common. Case, punctuation, spaces and legal
 * endings don't count, so "Acme Labs Pvt. Ltd." and "ACME-LABS" give the same key. The job form
 * compares names the same way (frontend `lib/employer-suggestion.ts`).
 */
export function companyNameKey(name?: string | null): string {
  const plain = (name ?? '').normalize('NFKC').toLowerCase().trim();
  const words = plain
    .replace(/&/g, ' and ')
    // "L.L.P." is one word, but the dot in "Pvt.Ltd" separates two
    .replace(/(?<![\p{L}\p{N}])(\p{L})\.(?=\p{L}(?!\p{L}))/gu, '$1')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
  // A name made only of symbols is compared as it is
  return words.replace(LEGAL_ENDINGS, '').replace(/ /g, '') || plain;
}
