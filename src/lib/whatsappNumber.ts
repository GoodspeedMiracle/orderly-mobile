/**
 * Vendor phone numbers → the digits WhatsApp's `wa.me/{digits}` link
 * expects (country code first, no plus, no trunk zero).
 *
 * Line-for-line port of the API's `WhatsappNumber` helper
 * (orderly.domain/Services/Helpers/WhatsappNumber.cs). The API is the
 * source of truth for the public storefront (it sends the resolved
 * `whatsappContactNumber`); this copy exists so the dashboards can show
 * the vendor which number their button will open before they save, and
 * so contact pages can link a phone the API never normalised.
 *
 * Shapes seen in production StoreSettings rows, all meaning the same
 * Nigerian number: `+234 805 904 1385`, `2348059041385`, `08059041385`,
 * `8059041385`. A few stores are abroad (+254, +27, +1). A few rows hold
 * junk ("N/A", "string"). Everything resolves to one answer or to null.
 */

export const DEFAULT_COUNTRY_CODE = "234";

const digitsOnly = (s: string | null | undefined): string =>
  (s ?? "").replace(/\D/g, "");

// E.164 allows up to 15 digits. Below 8 nothing real exists on WhatsApp.
const validInternational = (digits: string): string | null =>
  digits.length >= 8 && digits.length <= 15 && digits[0] !== "0" ? digits : null;

/** Dial code of a store as digits, Nigeria when the store has none. */
export function countryCodeOf(storeCountryDialCode: string | null | undefined): string {
  const d = digitsOnly(storeCountryDialCode);
  return d.length ? d : DEFAULT_COUNTRY_CODE;
}

/**
 * Normalise one raw phone string. Returns wa.me digits, or null when the
 * input is empty, junk, or too ambiguous to trust with a customer's chat.
 */
export function normaliseWhatsappNumber(
  raw: string | null | undefined,
  defaultCountryCode: string = DEFAULT_COUNTRY_CODE,
): string | null {
  if (!raw || !raw.trim()) return null;

  let country = digitsOnly(defaultCountryCode);
  if (!country) country = DEFAULT_COUNTRY_CODE;

  // "+27832447960 / 0746151560": vendors sometimes list two numbers.
  // Take the first; splitting is the only way either of them works.
  const text = raw.split(/[/,;|]/, 1)[0].trim();
  const digits = digitsOnly(text);
  if (!digits.length) return null;

  // 1. Explicit international form: "+234...", "00234...", "+1 (610) 417-7368".
  if (text.startsWith("+")) return validInternational(digits);
  if (digits.startsWith("00") && digits.length > 2) return validInternational(digits.slice(2));

  // 2. National form with a trunk zero: "08059041385". Drop it, add the country.
  if (digits.startsWith("0")) {
    const local = digits.replace(/^0+/, "");
    if (local.length < 7 || local.length > 10) return null;
    return validInternational(country + local);
  }

  // 3. Already carries a country code without the plus: "2348059041385", "254729400453".
  if (digits.length >= 11) return validInternational(digits);

  // 4. Ten digits, no zero, no country: "8059041385". Only a Nigerian
  //    mobile (7x, 8x, 9x) looks like this. Anything else is a foreign
  //    national number we can't place, so hide the button rather than guess.
  if (digits.length === 10) {
    if (country === DEFAULT_COUNTRY_CODE) {
      return /^[789]/.test(digits) ? validInternational(country + digits) : null;
    }
    return validInternational(country + digits);
  }

  // 5. Shorter than ten: landline without area code, partial entry, junk.
  return null;
}

/** First candidate that normalises, in order. */
export function resolveWhatsappNumber(
  candidates: Array<string | null | undefined>,
  defaultCountryCode: string = DEFAULT_COUNTRY_CODE,
): string | null {
  for (const c of candidates) {
    const n = normaliseWhatsappNumber(c, defaultCountryCode);
    if (n) return n;
  }
  return null;
}

/**
 * Human-readable form of wa.me digits for the dashboards:
 * "2348059041385" → "+234 805 904 1385". Nigerian numbers get the
 * familiar 3-3-4 grouping; others are grouped in threes after the code.
 */
export function formatWhatsappNumber(digits: string | null | undefined): string {
  if (!digits) return "";
  if (digits.startsWith("234") && digits.length === 13) {
    const rest = digits.slice(3);
    return `+234 ${rest.slice(0, 3)} ${rest.slice(3, 6)} ${rest.slice(6)}`;
  }
  // Best-effort grouping for other countries: 1 to 3 digit code is
  // unknowable without a table, so group the tail in threes.
  const groups = digits.match(/.{1,3}/g) ?? [digits];
  return `+${groups.join(" ")}`;
}

/** The link the storefront button opens. `text` is the prefilled message. */
export function whatsappChatUrl(digits: string, text?: string): string {
  const base = `https://wa.me/${digits}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
