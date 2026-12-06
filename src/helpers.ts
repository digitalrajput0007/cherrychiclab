export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatInr(amount: number | string | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') {
    return '₹0';
  }
  const val = Number(amount);
  if (Number.isNaN(val)) return '₹0';
  return '₹' + Math.round(val).toLocaleString('en-IN');
}

export function jsonArrayDecode(json: string | string[] | null | undefined): string[] {
  if (!json) return [];
  if (Array.isArray(json)) return json.map(String);
  try {
    const decoded = JSON.parse(json);
    return Array.isArray(decoded) ? decoded.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * Strips parenthetical clutter, special symbols, and long marketing tails
 * so Amazon/Nykaa/Myntra search pages return the exact target product at #1.
 */
export function cleanMerchantQuery(brandOrFull: string, name?: string): string {
  let raw = name ? `${brandOrFull} ${name}` : brandOrFull;
  if (name && name.toLowerCase().startsWith(brandOrFull.toLowerCase())) {
    raw = name;
  }

  let cleaned = raw
    // Remove parenthetical descriptions like "(Extreme Ferment)", "(Lattafa)", "(CDNIM)"
    .replace(/\([^)]*\)/g, ' ')
    // Remove marketing tails starting with "for Dry...", "with Mandarin..."
    .replace(/\b(for\s+(?:dry|oily|acne|all|sensitive|normal|indian|daily).*)$/i, '')
    // Replace slashes, ampersands, pluses, and dashes with spaces
    .replace(/[\/+&–—-]+/g, ' ')
    // Remove extra punctuation except apostrophes and %
    .replace(/[^\w\s'%.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Keep queries crisp (max 7 words) so Amazon search doesn't over-constrain
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length > 7) {
    cleaned = words.slice(0, 7).join(' ');
  }

  return cleaned || raw.trim();
}

export interface RetailerStrategy {
  primaryStore: 'amazon' | 'nykaa' | 'zara';
  primaryLabel: string;
  secondaryStore: 'nykaa' | 'amazon';
  secondaryLabel: string;
  isAmazonOfficial: boolean;
  authenticityNote: string;
}

const NYKAA_PRIMARY_BRANDS = [
  'nykaa',
  'kay beauty',
  'e.l.f.',
  'elf cosmetics',
  'the ordinary',
  'huda beauty',
  'charlotte tilbury',
  'fenty beauty',
];

export function getRetailerStrategy(brand: string | null | undefined): RetailerStrategy {
  const b = String(brand ?? '').toLowerCase();

  if (b.includes('zara')) {
    return {
      primaryStore: 'zara',
      primaryLabel: 'Check Official Zara India Store',
      secondaryStore: 'nykaa',
      secondaryLabel: 'Similar Scents on Nykaa',
      isAmazonOfficial: false,
      authenticityNote:
        'Zara fragrances are sold exclusively through Zara India stores and zara.com/in. Avoid unverified marketplace resellers charging above MRP.',
    };
  }

  if (NYKAA_PRIMARY_BRANDS.some((k) => b.includes(k))) {
    return {
      primaryStore: 'nykaa',
      primaryLabel: 'Shop Official Stock on Nykaa',
      secondaryStore: 'amazon',
      secondaryLabel: 'Compare on Amazon',
      isAmazonOfficial: false,
      authenticityNote:
        'This brand is officially distributed via Nykaa in India. If buying on Amazon, double-check the seller rating and MRP sticker to avoid grey-market stock.',
    };
  }

  return {
    primaryStore: 'amazon',
    primaryLabel: 'Check Price & Stock on Amazon',
    secondaryStore: 'nykaa',
    secondaryLabel: 'View on Nykaa',
    isAmazonOfficial: true,
    authenticityNote:
      'Choose listings marked Fulfilled by Amazon (Prime) or sold by the official brand storefront. Always inspect the sealed batch code and Indian importer MRP label on delivery.',
  };
}

export function affiliateBuyUrl(
  store: string,
  productQuery: string,
  asin?: string | null
): string {
  const cleanQ = cleanMerchantQuery(productQuery);
  const params = new URLSearchParams({
    store: store.toLowerCase(),
    q: cleanQ,
  });
  if (asin && /^[A-Z0-9]{10}$/i.test(asin.trim())) {
    params.set('asin', asin.trim().toUpperCase());
  }
  return `/buy.php?${params.toString()}`;
}

export function renderSwatchPill(
  hex: string | null | undefined,
  label = '',
  size: 'sm' | 'md' | 'lg' | 'xl' = 'md',
  showLabel = false
): string {
  const hasRealHex = typeof hex === 'string' && /^#[a-f0-9]{3,6}$/i.test(hex);
  const lowerLabel = label.toLowerCase();

  let bgStyle: string;
  if (hasRealHex) {
    bgStyle = `background: radial-gradient(circle at 30% 30%, rgba(255,255,255,0.5), transparent 50%), ${escapeHtml(hex)};`;
  } else if (
    lowerLabel.includes('perfume') ||
    lowerLabel.includes('edp') ||
    lowerLabel.includes('eau') ||
    lowerLabel.includes('extrait') ||
    lowerLabel.includes('parfum')
  ) {
    bgStyle = 'background: linear-gradient(135deg, #A855F7 0%, #6366F1 50%, #4338CA 100%);';
  } else if (
    lowerLabel.includes('sunscreen') ||
    lowerLabel.includes('spf') ||
    lowerLabel.includes('hydrat') ||
    lowerLabel.includes('hyaluronic') ||
    lowerLabel.includes('gel')
  ) {
    bgStyle = 'background: linear-gradient(135deg, #06B6D4 0%, #0EA5E9 50%, #0284C7 100%);';
  } else if (
    lowerLabel.includes('vitamin c') ||
    lowerLabel.includes('retinol') ||
    lowerLabel.includes('oil') ||
    lowerLabel.includes('glow')
  ) {
    bgStyle = 'background: linear-gradient(135deg, #F59E0B 0%, #D97706 50%, #EA580C 100%);';
  } else {
    bgStyle = 'background: linear-gradient(135deg, #F43F5E 0%, #E11D48 50%, #BE123C 100%);';
  }

  const dimensions =
    size === 'sm'
      ? 'w-8 h-8 rounded-xl'
      : size === 'lg'
        ? 'w-14 h-14 rounded-2xl'
        : size === 'xl'
          ? 'w-16 h-16 rounded-2xl'
          : 'w-12 h-12 rounded-2xl';

  const titleAttr = escapeHtml(label + (hasRealHex ? ` (${hex})` : ''));
  let html = `<div class="inline-flex items-center gap-2 shrink-0 group" title="${titleAttr}">`;
  html += `<span class="relative inline-block ${dimensions} transition-all group-hover:scale-105 shrink-0 overflow-hidden ring-2 ring-white/80 shadow-md" style="${bgStyle} box-shadow: inset 0 -3px 8px rgba(0,0,0,0.3), 0 4px 14px rgba(225,29,72,0.12);">`;
  html += `<span class="absolute inset-0 bg-gradient-to-tr from-black/15 via-transparent to-white/40 pointer-events-none"></span>`;
  html += `</span>`;

  if (showLabel && label) {
    html += `<span class="text-sm font-semibold text-slate-800 font-sans truncate">${escapeHtml(label)}</span>`;
  }
  if (showLabel && hasRealHex) {
    html += `<span class="text-xs font-mono text-slate-500 uppercase tracking-wider font-semibold">${escapeHtml(hex)}</span>`;
  }
  html += `</div>`;
  return html;
}

export function ucfirst(value: string | null | undefined): string {
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function safeJsonLd(obj: unknown): string {
  return JSON.stringify(obj, null, 2).replace(/</g, '\\u003c');
}

export function isValidHex(hex: string | null | undefined): boolean {
  return typeof hex === 'string' && /^#[a-f0-9]{3,6}$/i.test(hex);
}

export interface FragrancePyramid {
  top: string[];
  heart: string[];
  base: string[];
}

export function parseFragrancePyramid(notesJson: string | string[] | null | undefined): FragrancePyramid {
  const list = jsonArrayDecode(notesJson);
  const res: FragrancePyramid = { top: [], heart: [], base: [] };
  for (const item of list) {
    const str = item.trim();
    if (/^top:\s*/i.test(str)) {
      res.top = str
        .replace(/^top:\s*/i, '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (/^heart:\s*/i.test(str)) {
      res.heart = str
        .replace(/^heart:\s*/i, '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (/^base:\s*/i.test(str)) {
      res.base = str
        .replace(/^base:\s*/i, '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (str) {
      res.heart.push(str);
    }
  }
  return res;
}

export interface LongevityInfo {
  score: number; // 1-5 bars
  hoursLabel: string;
  projectionLabel: string;
}

export function parseLongevityInfo(notes: string | null | undefined, dupeName = ''): LongevityInfo {
  const t = `${notes ?? ''} ${dupeName}`.toLowerCase();

  let projectionLabel = 'Moderate Sillage';
  if (t.includes('beast-mode') || t.includes('nuclear') || t.includes('heavy') || t.includes('monstrous') || t.includes('room')) {
    projectionLabel = 'Room-Filler (Strong)';
  } else if (t.includes('strong') || t.includes('great') || t.includes('arm') || t.includes('loud')) {
    projectionLabel = "Arm's Length (Strong)";
  } else if (t.includes('office') || t.includes('intimate') || t.includes('skin scent') || t.includes('soft')) {
    projectionLabel = 'Close / Office-Safe';
  }

  // Extract explicit hour claim from the dupe's own notes (avoiding the original's "struggles with 3-4 hours" if dupe has higher hours)
  const allHourMatches = [...t.matchAll(/(\d{1,2})\s*(?:[-–to]+\s*(\d{1,2}))?\s*\+?\s*(?:hrs?|hours?)/gi)];
  if (allHourMatches.length > 0) {
    // Pick the highest mentioned hour range (which belongs to the clone's tested wear)
    let bestMax = 0;
    let bestLabel = '6–8 Hrs';
    for (const m of allHourMatches) {
      const low = Number(m[1]);
      const high = m[2] ? Number(m[2]) : low;
      const isPlus = m[0].includes('+');
      if (high >= bestMax) {
        bestMax = high;
        bestLabel = m[2] ? `${low}–${high}${isPlus ? '+' : ''} Hrs` : `${low}${isPlus ? '+' : ''} Hrs`;
      }
    }
    const score = bestMax >= 12 ? 5 : bestMax >= 10 ? 4 : bestMax >= 7 ? 3 : bestMax >= 5 ? 2 : 1;
    return { score, hoursLabel: bestLabel, projectionLabel };
  }

  if (t.includes('nuclear') || t.includes('beast-mode') || t.includes('extrait')) {
    return { score: 5, hoursLabel: '10–12+ Hrs', projectionLabel };
  }
  if (t.includes('long-lasting') || t.includes('edp') || t.includes('eau de parfum')) {
    return { score: 4, hoursLabel: '7–9 Hrs', projectionLabel };
  }
  if (t.includes('edt') || t.includes('mist') || t.includes('cologne')) {
    return { score: 2, hoursLabel: '4–6 Hrs', projectionLabel };
  }
  return { score: 3, hoursLabel: '6–8 Hrs', projectionLabel };
}

export interface ActiveOverlap {
  shared: string[];
  origOnly: string[];
  dupeOnly: string[];
}

function flattenActives(list: string[]): string[] {
  const tokens: string[] = [];
  for (const item of list) {
    const cleaned = item.replace(/^(top|heart|base):\s*/i, '');
    for (const part of cleaned.split(',')) {
      const trimmed = part.trim();
      if (trimmed) tokens.push(trimmed);
    }
  }
  return tokens;
}

export function compareActives(
  origActivesJson: string | null | undefined,
  dupeActivesJson: string | null | undefined
): ActiveOverlap {
  const origTokens = flattenActives(jsonArrayDecode(origActivesJson));
  const dupeTokens = flattenActives(jsonArrayDecode(dupeActivesJson));

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const shared: string[] = [];
  const origOnly: string[] = [];
  const matchedDupeIdx = new Set<number>();

  for (const o of origTokens) {
    const on = norm(o);
    let foundIdx = -1;
    for (let i = 0; i < dupeTokens.length; i++) {
      if (matchedDupeIdx.has(i)) continue;
      const dn = norm(dupeTokens[i]);
      if (dn === on || (on.length >= 4 && (dn.includes(on) || on.includes(dn)))) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx !== -1) {
      matchedDupeIdx.add(foundIdx);
      shared.push(o);
    } else {
      origOnly.push(o);
    }
  }

  const dupeOnly = dupeTokens.filter((_, idx) => !matchedDupeIdx.has(idx));
  return { shared, origOnly, dupeOnly };
}

export function buildHonestTradeoffs(params: {
  isPerfume: boolean;
  origCat: string;
  origBrand: string;
  dupeBrand: string;
  matchScore: number;
  savingsInr: number;
}): string[] {
  const notes: string[] = [];
  if (params.isPerfume) {
    notes.push(
      `Opening vs dry-down: ${params.dupeBrand} can feel slightly sharper in the first 10–15 minutes before settling into the ${params.matchScore}% similar heart & dry-down.`
    );
    const b = params.dupeBrand.toLowerCase();
    if (
      b.includes('armaf') ||
      b.includes('lattafa') ||
      b.includes('alhambra') ||
      b.includes('afnan') ||
      b.includes('paris corner')
    ) {
      notes.push(
        'Maceration tip: Middle Eastern clones often smell smoother and last 2+ hours longer after spraying 5–6 times and resting the bottle in a cool dark drawer for 2–3 weeks.'
      );
    }
    notes.push(
      `Bottle & atomizer: ${params.origBrand} offers heavier niche glass presentation; choose the alternative if you prioritize scent trail and value over vanity display.`
    );
  } else if (params.origCat === 'makeup' || params.origCat === 'foundation') {
    notes.push(
      `Finish & shade nuance: Expect ~${100 - params.matchScore}% variance under flash or warm indoor lighting—especially on deeper or olive Indian undertones.`
    );
    notes.push(
      `Packaging & wear: ${params.origBrand} typically uses heavier luxury hardware; prep lips/skin lightly so the ${params.dupeBrand} formula grips evenly through Indian humidity.`
    );
  } else {
    notes.push(
      `Sensory feel: ${params.dupeBrand} focuses on matching the core active molecules rather than luxury fragrance or silky silicones—always patch test on the jawline for 24 hours.`
    );
    notes.push(
      `Concentration check: Introduce one new active serum at a time and pair with SPF 50 during daytime use.`
    );
  }
  return notes;
}

export interface CategoryVisual {
  src: string;
  alt: string;
  caption: string;
}

export function getCategoryVisual(
  origCat: string | null | undefined,
  subCategory?: string | null,
  productName?: string | null
): CategoryVisual {
  const cat = String(origCat ?? '').toLowerCase();
  const sub = String(subCategory ?? '').toLowerCase();
  const text = String(productName ?? '').toLowerCase();

  if (cat === 'perfume') {
    const isFresh =
      /fresh|aqua|acqua|cool\s*water|citrus|bergamot|blue|bleu|sauvage|kuro|aventus|eros|apple|flora|orchid|summer|light\s*blue|neroli|green|marine|sport/i.test(
        text
      );
    if (isFresh) {
      return {
        src: '/images/editorial/perfume-summer.jpg',
        alt: 'Fresh citrus and aquatic summer eau de parfum flacon on sunlit limestone',
        caption: 'Fresh · Citrus & Aquatic Profile',
      };
    }
    return {
      src: '/images/editorial/perfume-oud.jpg',
      alt: 'Amber glass eau de parfum bottles beside cinnamon, saffron, and vanilla pods',
      caption: 'Amber · Oud, Vanilla & Spice Profile',
    };
  }

  if (cat === 'makeup' || cat === 'foundation' || sub === 'makeup') {
    return {
      src: '/images/editorial/lipsticks.jpg',
      alt: 'Velvet matte lipsticks and creamy shade swatches arranged on travertine stone',
      caption: 'Color Swatch & Finish Benchmark',
    };
  }

  if (
    sub === 'sunscreen-moisturizer' ||
    /sunscreen|spf|cream|moisturi|gel|butter|cleanser|wash|lotion|balm|lip\s*mask/i.test(text)
  ) {
    return {
      src: '/images/editorial/sunscreen.jpg',
      alt: 'Lightweight sunscreen gel and whipped ceramide barrier cream textures on stone',
      caption: 'Texture & Barrier Hydration Study',
    };
  }

  return {
    src: '/images/editorial/serums.jpg',
    alt: 'Amber and frosted glass skincare dropper serum bottles on warm travertine stone',
    caption: 'Active Molecule & Concentration Study',
  };
}

export function getIntentTag(params: {
  origCat: string;
  subCategory?: string;
  text: string;
}): string {
  const t = params.text.toLowerCase();
  if (params.origCat === 'perfume') {
    if (/fresh|aqua|acqua|citrus|office|sauvage|kuro|cool|summer|bleu|flora|apple|orchid|eros|aventus/i.test(t)) {
      return 'summer-office';
    }
    return 'evening-date';
  }
  if (/salicylic|bha|niacinamide|acne|oil|pore|matte|glycolic|clay/i.test(t)) {
    return 'oily-acne';
  }
  if (/ceramide|hyaluronic|snail|peptide|dry|barrier|sleeping\s*mask|butter|dewy|cream/i.test(t)) {
    return 'dry-barrier';
  }
  return 'everyday-wear';
}

