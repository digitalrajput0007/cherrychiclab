export interface GuideSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface GuideFaq {
  question: string;
  answer: string;
}

export interface EditorialGuide {
  slug: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  category: 'Makeup' | 'Skincare' | 'Sunscreen' | 'Fragrance' | 'Buyer Trust';
  readTime: string;
  updatedDate: string;
  author: string;
  heroImage: string;
  heroAlt: string;
  summary: string;
  keyTakeaway: string;
  dupeSlugs: string[];
  sections: GuideSection[];
  faqs: GuideFaq[];
  relatedTool: {
    label: string;
    href: string;
    description: string;
  };
}

export const EDITORIAL_GUIDES: EditorialGuide[] = [
  {
    slug: 'best-charlotte-tilbury-mac-lipstick-dupes-india',
    title: 'Best Charlotte Tilbury & MAC Lipstick Dupes in India (Under ₹700)',
    metaTitle: 'Best Charlotte Tilbury & MAC Lipstick Dupes in India (2026) | CherryChic Lab',
    metaDescription:
      'Swatch-tested Indian dupes for Charlotte Tilbury Pillow Talk, MAC Whirl, Ruby Woo, and Fenty Gloss Bomb under ₹700. Verified undertone notes for NC25–NC45 skin.',
    category: 'Makeup',
    readTime: '6 min read',
    updatedDate: '2026-04-01',
    author: 'CherryChic Swatch & Color Desk',
    heroImage: '/images/editorial/lipsticks.jpg',
    heroAlt: 'Velvet matte lipsticks and creamy shade swatches arranged on pale travertine stone',
    summary:
      'Luxury nude and red lipsticks like Pillow Talk and MAC Whirl cost ₹2,300 to ₹3,450 in India—and often pull chalky on warm olive and deeper Indian skin tones. Here are the closest pigment-matched Indian alternatives under ₹700.',
    keyTakeaway:
      'For NC30–NC42 Indian skin tones, Maybelline Touch of Spice (₹329) and Swiss Beauty Cute Nude (₹299) actually deliver richer terracotta-rose depth than original Pillow Talk without washing out medium complexions.',
    dupeSlugs: [
      'charlotte-tilbury-pillow-talk-dupe',
      'charlotte-tilbury-pillow-talk-medium-dupe-swiss-beauty',
      'mac-whirl-dupe-maybelline-nude-nuance',
      'mac-ruby-woo-dupe',
      'fenty-gloss-bomb-dupe-maybelline-topaz',
      'charlotte-tilbury-powder-dupe-rimmel-stay-matte',
    ],
    sections: [
      {
        heading: 'Why Many Western Nudes Look Ashy on Indian Undertones',
        paragraphs: [
          'Most viral European and US lipstick shades are formulated around cool-pink or pale peach bases that oxidize slightly lighter on wheatish, olive, and deep Indian skin tones (MAC NC30 to NC45+). When shopping for a dupe in India, matching the undertone warmth matters more than matching the bullet colour inside the tube.',
          'Our swatch index pairs each luxury staple with drugstore alternatives that replicate the true dried-down pigment on golden and neutral Indian skin—often with better humidity resistance through monsoon and summer wear.',
        ],
      },
      {
        heading: 'How to Pick Between Creamy Matte and Liquid Matte Dupes',
        paragraphs: [
          'If you love Charlotte Tilbury Matte Revolution for its cushioned, non-drying glide, stick to creamy bullet formulas such as Maybelline Color Sensational Creamy Matte (Touch of Spice 660 or Nude Nuance 657) rather than drying liquid mattes.',
        ],
        bullets: [
          'For Pillow Talk Original (soft muted rose-brown): Maybelline Touch of Spice 660 gives a 92% match with comfortable 5-hour wear.',
          'For Pillow Talk Medium (warmer berry-pink for medium-deep skin): Swiss Beauty HD Matte 15 Cute Nude hits the exact warm berry balance under ₹300.',
          'For MAC Whirl (90s dirty rose-brown): Maybelline 657 Nude Nuance is widely considered India’s closest everyday drugstore twin.',
          'For Fenty Gloss Bomb Fenty Glow: Maybelline Lifter Gloss 009 Topaz replicates the exact warm peachy-gold shimmer with hyaluronic hydration.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Which Indian lipstick is the closest dupe for Charlotte Tilbury Pillow Talk?',
        answer:
          'Maybelline Color Sensational Creamy Matte in 660 Touch of Spice (₹329) is the closest drugstore match for Pillow Talk Original on Indian skin tones, while Swiss Beauty HD Matte 15 Cute Nude (₹299) closely mirrors Pillow Talk Medium.',
      },
      {
        question: 'Are Maybelline Creamy Matte lipsticks authentic on Amazon India?',
        answer:
          'Yes, provided you select listings sold by official distributors or Fulfilled by Amazon (Prime) and verify the L’Oréal India importer label and batch code on delivery.',
      },
      {
        question: 'How do I stop matte lipstick dupes from settling into lip lines?',
        answer:
          'Apply a thin layer of hydrating lip balm 5 minutes before makeup, blot the excess tissue-dry, and outline with a neutral brown lip liner to add depth on pigmented Indian lips.',
      },
    ],
    relatedTool: {
      label: 'Find Your Foundation Shade Equivalent',
      href: '/shade-finder',
      description: 'Match MAC NC25–NC45 shades across Maybelline Fit Me, L’Oréal Infallible, and Kay Beauty.',
    },
  },
  {
    slug: 'best-korean-skincare-dupes-india',
    title: 'Best Korean & Luxury Skincare Dupes in India (By Active Ingredients)',
    metaTitle: 'Best Korean & Luxury Skincare Dupes in India (2026) | CherryChic Lab',
    metaDescription:
      'INCI-matched Indian skincare dupes for Estée Lauder ANR, Paula’s Choice 2% BHA, COSRX Snail Mucin, Laneige Lip Mask, and Tatcha Dewy Cream starting at ₹295.',
    category: 'Skincare',
    readTime: '7 min read',
    updatedDate: '2026-04-01',
    author: 'CherryChic Formulation Desk',
    heroImage: '/images/editorial/serums.jpg',
    heroAlt: 'Minimalist amber and frosted glass skincare dropper serum bottles on travertine stone',
    summary:
      'Imported luxury and K-beauty staples carry 40–70% import duties in India. Because active skincare works via measurable molecule concentrations—not luxury perfume—homegrown Indian clinical brands now deliver nearly identical results at a fraction of the price.',
    keyTakeaway:
      'Minimalist Multi-Peptides 10% (₹699) and Minimalist 2% Salicylic Acid (₹549) deliver the core Bifida Ferment, Matrixyl 3000, and BHA pathways of Estée Lauder ANR and Paula’s Choice while saving over ₹11,000 combined.',
    dupeSlugs: [
      'estee-lauder-advanced-night-repair-dupe',
      'paulas-choice-2-percent-bha-dupe',
      'beauty-of-joseon-glow-serum-dupe-plum-niacinamide',
      'cosrx-snail-mucin-dupe-dot-and-key',
      'pixi-glow-tonic-dupe-minimalist-glycolic',
      'laneige-lip-sleeping-mask-dupe',
      'tatcha-dewy-skin-cream-dupe-dot-and-key',
    ],
    sections: [
      {
        heading: 'How We Benchmark Indian Skincare Dupes (INCI Over Marketing)',
        paragraphs: [
          'A genuine skincare dupe does not copy bottle colour—it replicates the primary therapeutic actives (such as 2% Salicylic Acid, 10% Niacinamide, Bifida Ferment Lysate, or 5-Ceramide complexes) at skin-effective pH and concentration ranges.',
          'Many Indian clinical formulations like Minimalist and Plum actually omit the essential oils and synthetic fragrance found in high-end department store jars, making them gentler on sensitized or acne-prone Indian skin.',
        ],
      },
      {
        heading: 'Safe Layering Rules When Switching to Active Serums',
        paragraphs: [
          'The biggest mistake buyers make when switching from luxury skincare to affordable Indian actives is stacking too many acids at once. Introduce one new serum every 10–14 days and avoid combining strong AHAs (Glycolic Acid) with Retinol in the same evening routine.',
        ],
        bullets: [
          'Morning routine: Gentle Cleanser → Niacinamide or Vitamin C → Broad-Spectrum SPF 50.',
          'Evening routine (alternate nights): Salicylic Acid 2% (for pores) OR Multi-Peptides / Ceramide Barrier Cream (for repair).',
          'Always verify ingredient compatibility in our free Routine Clash Checker before adding a new acid.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Is Minimalist Multi-Peptides really a dupe for Estée Lauder Advanced Night Repair?',
        answer:
          'Yes—both rely on Bifida Ferment Lysate and barrier-repair peptides. Minimalist pairs Bifida Ferment with 7% Matrixyl 3000 in a fragrance-free base for ₹699 versus ₹9,500 for Estée Lauder.',
      },
      {
        question: 'What is the best Indian alternative to Paula’s Choice 2% BHA Liquid Exfoliant?',
        answer:
          'Minimalist 2% Salicylic Acid Face Serum (₹549) delivers the exact same 2% BHA concentration for blackheads and clogged pores in a lightweight, non-oily base suited to humid Indian weather.',
      },
      {
        question: 'Can I use Niacinamide and Vitamin C together in Indian summer heat?',
        answer:
          'Yes, modern Ethyl Ascorbic Acid and Niacinamide serums pair safely. Apply Vitamin C first on clean dry skin, wait 60 seconds, then follow with Niacinamide or moisturizer and SPF 50.',
      },
    ],
    relatedTool: {
      label: 'Check Your Skincare Routine for Clashes',
      href: '/routine-checker',
      description: 'Test Retinol, Vitamin C, BHA, Glycolic Acid, and Niacinamide combos before buying.',
    },
  },
  {
    slug: 'best-no-white-cast-sunscreens-india',
    title: 'Best No-White-Cast Sunscreens Under ₹650 for Indian Skin Tones',
    metaTitle: 'Best No-White-Cast Sunscreens Under ₹650 in India (2026) | CherryChic Lab',
    metaDescription:
      'Zero-white-cast Indian sunscreen alternatives to Beauty of Joseon, Isntree, and Biore UV under ₹650. Tested for humid Indian summers and oily vs dry skin.',
    category: 'Sunscreen',
    readTime: '5 min read',
    updatedDate: '2026-04-01',
    author: 'CherryChic Formulation Desk',
    heroImage: '/images/editorial/sunscreen.jpg',
    heroAlt: 'Lightweight translucent sunscreen gel smear and whipped cream jar on ivory limestone',
    summary:
      'Korean and Japanese sunscreens like Beauty of Joseon Relief Sun and Biore UV Aqua Rich are beloved for zero white cast—but cost ₹1,200 to ₹1,650 for 50ml. These Indian SPF 50 PA++++ formulas match the invisible finish under ₹650.',
    keyTakeaway:
      'Pick Aqualogica Glow+ Dewy Sunscreen (₹399) if you have normal-to-dry skin and love a Beauty of Joseon glow, or Re’equil Ultra Matte Dry Touch Gel (₹645) if you have oily skin or sweat heavily outdoors.',
    dupeSlugs: [
      'beauty-of-joseon-sunscreen-dupe-aqualogica',
      'isntree-watery-sun-gel-dupe-aqualogica-dewy-sunscreen',
      'biore-uv-aqua-rich-dupe-foxtale-dewy-sunscreen',
      'clinique-moisture-surge-dupe-ponds-gel',
    ],
    sections: [
      {
        heading: 'Dewy Gel vs Silicone Matte: Choosing for Indian Humidity',
        paragraphs: [
          'In 38°C+ Indian summers and high coastal humidity, sunscreen texture determines whether you actually apply the recommended two-finger amount. Water-based dewy gels blend effortlessly with zero grey cast on medium-to-deep skin tones, while silicone-velvet gels act like a blurring primer under makeup and resist sweat.',
        ],
        bullets: [
          'Oily & Sweat-Prone Skin: Choose silicone-matte water-resistant gels (like Re’equil Ultra Matte SPF 50 PA++++) that will not sting eyes when sweating.',
          'Dry & Combination Skin: Choose hydrating dewy creams/gels (like Aqualogica Glow+ or Foxtale Dewy SPF 50) that double as a daytime moisturizer.',
          'Reapplication Tip: Use two full fingers for face and neck 15 minutes before stepping outdoors, and reapply every 3 hours under direct sun.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Which Indian sunscreen feels closest to Beauty of Joseon Relief Sun?',
        answer:
          'Aqualogica Glow+ Dewy Sunscreen SPF 50+ PA++++ (₹399) offers a similarly weightless, creamy-gel slip with zero white cast on Indian skin tones at one-fourth the price.',
      },
      {
        question: 'Which sunscreen under ₹650 does not make oily Indian skin greasy?',
        answer:
          'Re’equil Ultra Matte Dry Touch Sunscreen Gel SPF 50 PA++++ dries down to a completely velvety, oil-free matte finish that holds up well in humid Indian summers.',
      },
      {
        question: 'Do I still need moisturizer under a dewy sunscreen in Indian summers?',
        answer:
          'If you have oily or combination skin, most hydrating Indian gel sunscreens contain Hyaluronic Acid or Glycerin and can replace your morning moisturizer in humid weather.',
      },
    ],
    relatedTool: {
      label: 'Browse All Skincare & Sunscreen Dupes',
      href: '/dupes?category=sunscreen-moisturizer',
      description: 'Filter sunscreens and barrier moisturizers by price under ₹500.',
    },
  },
  {
    slug: 'best-middle-eastern-perfume-clones-india',
    title: 'Best Middle Eastern Perfume Clones in India: Lattafa, Armaf & Afnan Guide',
    metaTitle: 'Best Middle Eastern Perfume Clones in India (2026): Lattafa, Armaf & Afnan | CherryChic',
    metaDescription:
      'Verified UAE perfume clones for Creed Aventus, Baccarat Rouge 540, Kilian Angels’ Share, Dior Sauvage Elixir, and Tom Ford Tobacco Vanille in India.',
    category: 'Fragrance',
    readTime: '8 min read',
    updatedDate: '2026-04-01',
    author: 'CherryChic Olfactory Desk',
    heroImage: '/images/editorial/perfume-oud.jpg',
    heroAlt: 'Sculptural amber glass perfume flacons with cinnamon bark, saffron threads, and vanilla pods',
    summary:
      'UAE fragrance houses like Lattafa, Armaf, Afnan, and Maison Alhambra have transformed luxury perfumery in India—delivering 90–95% scent DNA matches to ₹25,000+ niche bottles with higher oil concentrations built to survive Indian heat.',
    keyTakeaway:
      'Start with Lattafa Khamrah (₹1,950) for winter/wedding evenings, Armaf CDNIM Pure Parfum (₹3,850) as an all-year signature compliment magnet, or Armaf CDN Untold (₹4,200) for a nuclear Baccarat Rouge 540 scent trail.',
    dupeSlugs: [
      'kilian-angels-share-clone-lattafa-khamrah',
      'creed-aventus-clone-club-de-nuit-intense-man',
      'baccarat-rouge-540-clone-club-de-nuit-untold',
      'tom-ford-tobacco-vanille-clone-tobacco-touch',
      'tom-ford-oud-wood-clone-woody-oud',
      'by-the-fireplace-clone-ameer-al-oudh',
    ],
    sections: [
      {
        heading: 'Why UAE Clones Often Outlast French Originals in India',
        paragraphs: [
          'Designer fragrances built for cool European climates frequently vanish within 3 hours in Indian humidity. Middle Eastern houses formulate higher Eau de Parfum and Pure Parfum oil concentrations anchored by dense amberwoods, musk, vanilla, and resinous bases that cling to fabric for 10 to 14 hours.',
        ],
      },
      {
        heading: 'The 2-Week Maceration Secret Every Buyer Should Know',
        paragraphs: [
          'Freshly bottled Lattafa and Armaf batches can smell slightly sharp or alcoholic on the very first spray. This does not mean your bottle is fake. Spray 6–8 times to introduce oxygen into the flacon, cap it, and let it rest in a cool dark cupboard for 2–3 weeks. The citrus opening rounds out smoothly and base-note longevity noticeably deepens.',
        ],
        bullets: [
          'Best Wedding & Winter Beast: Lattafa Khamrah (boozy cinnamon, dates, praline, vanilla — 12+ hours on clothes).',
          'Best All-Season Signature: Armaf Club De Nuit Intense Man Pure Parfum (smoky pineapple birchwood — Creed Aventus DNA).',
          'Best Unisex Head-Turner: Armaf Club De Nuit Untold (saffron, amberwood, spun-sugar — MFK BR540 DNA).',
          'Best Budget Evening Niche: Lattafa Ameer Al Oudh Intense Oud (₹1,450 smoky vanilla fireplace vibe).',
        ],
      },
    ],
    faqs: [
      {
        question: 'Which Lattafa perfume is the best blind buy in India?',
        answer:
          'Lattafa Khamrah EDP (around ₹1,950) is widely considered the safest sweet-spicy evening blind buy, offering 10–12+ hours of longevity with cinnamon, dates, praline, and vanilla notes.',
      },
      {
        question: 'Should I buy Armaf CDNIM EDT or Pure Parfum in India?',
        answer:
          'Choose CDNIM Pure Parfum (150ml) over the older EDT if your budget allows—its citrus opening is noticeably smoother and the smoky woody dry-down lasts 10–12 hours on Indian summer evenings.',
      },
      {
        question: 'How can I verify that my Lattafa or Armaf bottle is genuine on Amazon India?',
        answer:
          'Check for the intact 3D holographic Lattafa/Sterling sticker on the outer box, crisp cellophane seams, an embossed batch code matching both box and bottle, and buy only from high-rated Amazon Prime sellers.',
      },
    ],
    relatedTool: {
      label: 'Explore Full Fragrance Clone Vault',
      href: '/perfumes',
      description: 'Compare 66 luxury perfume clones by olfactory pyramid, longevity hours, and budget.',
    },
  },
  {
    slug: 'best-summer-perfumes-under-2000-india',
    title: 'Best Sweat-Proof Summer & Office Perfumes Under ₹2,000 in India',
    metaTitle: 'Best Summer & Office Perfumes Under ₹2,000 in India (2026) | CherryChic Lab',
    metaDescription:
      'Fresh, long-lasting designer perfume clones under ₹2,000 built for hot Indian summers and AC offices—featuring Ajmal Kuro, Maison Alhambra Libbra, and Armaf Aura Fresh.',
    category: 'Fragrance',
    readTime: '6 min read',
    updatedDate: '2026-04-01',
    author: 'CherryChic Olfactory Desk',
    heroImage: '/images/editorial/perfume-summer.jpg',
    heroAlt: 'Crystal perfume bottle in sunlit shallow water with fresh bergamot citrus slices',
    summary:
      'Heavy vanilla and oud perfumes become cloying in 40°C Indian heat. These crisp citrus, lavender, marine, and white-floral clones under ₹2,000 keep you smelling clean and expensive through office commutes and summer humidity.',
    keyTakeaway:
      'Ajmal Kuro (₹1,800) is the top office-ready Dior Sauvage alternative for men, while Maison Alhambra Libbra (₹1,450) and RENEE Bloom (₹599) deliver effortless all-day luxury florals for women.',
    dupeSlugs: [
      'dior-sauvage-clone-ajmal-kuro',
      'ysl-libre-clone-maison-alhambra-libbra',
      'versace-eros-clone-armaf-aura-fresh',
      'acqua-di-gio-clone-paris-corner',
      'carolina-herrera-good-girl-clone-renee-bloom',
      'gucci-flora-clone-zara-applejuice',
    ],
    sections: [
      {
        heading: 'How to Make Fresh Perfumes Last 8+ Hours in Indian Heat',
        paragraphs: [
          'Citrus and aquatic molecules are naturally lighter and evaporate faster on warm skin. To double wear time without over-spraying in an AC office, apply unscented moisturizer on pulse points before spraying, and put 2 sprays directly onto cotton shirt shoulders or collar lining where heat evaporation is slower.',
        ],
        bullets: [
          'Men’s Office Staple: Ajmal Kuro EDP (fresh bergamot, pepper, ambroxan — smells 88% like Dior Sauvage for ₹1,800).',
          'Women’s Boss-Lady Office Floral: Maison Alhambra Libbra EDP (lavender, orange blossom, soft vanilla — YSL Libre DNA).',
          'Under ₹600 Daily Pick: RENEE Bloom EDP (₹599 white floral-almond blend inspired by Carolina Herrera Good Girl).',
          'Fresh Aquatic Under ₹1,600: Paris Corner Pendora Allusion (crisp marine citrus inspired by Acqua Di Gio).',
        ],
      },
    ],
    faqs: [
      {
        question: 'Which perfume under ₹2,000 smells like Dior Sauvage in India?',
        answer:
          'Ajmal Kuro Eau De Parfum (90ml, ~₹1,800) captures the crisp peppery-ambroxan DNA of Dior Sauvage with solid 7–8 hour office performance and strong authenticity via Ajmal India.',
      },
      {
        question: 'Where should I buy Zara perfumes like Applejuice or Orchid in India?',
        answer:
          'Always purchase Zara fragrances directly from zara.com/in or physical Zara stores rather than third-party Amazon resellers, who often mark up ₹990 bottles to ₹2,200+.',
      },
    ],
    relatedTool: {
      label: 'Filter Perfumes Under ₹1,500',
      href: '/perfumes',
      description: 'Sort our entire fragrance vault by budget, summer/evening occasion, and longevity.',
    },
  },
  {
    slug: 'how-to-spot-fake-skincare-perfumes-amazon-india',
    title: 'How to Spot Fake Skincare & Perfumes on Amazon India (2026 Checklist)',
    metaTitle: 'How to Spot Fake Skincare & Perfumes on Amazon India (2026) | CherryChic Lab',
    metaDescription:
      'Practical 5-point checklist to avoid counterfeit cosmetics, serums, and Middle Eastern perfumes on Amazon India—including seller checks, batch codes, and brand-exclusive rules.',
    category: 'Buyer Trust',
    readTime: '6 min read',
    updatedDate: '2026-04-01',
    author: 'CherryChic Consumer Trust Team',
    heroImage: '/images/editorial/authenticity-lab.jpg',
    heroAlt: 'Overhead editorial flatlay of glass dropper bottles, brass magnifying loupe, and formulation test strips',
    summary:
      'Many Indian shoppers hesitate before clicking Buy Now on Amazon beauty listings because of counterfeit fears. Use this 5-point verification checklist to order authentic skincare, makeup, and perfumes safely every time.',
    keyTakeaway:
      'Always check the "Sold by" line below the Buy Box, know which brands are Nykaa/Zara exclusives, and inspect the Indian importer MRP sticker plus embossed batch code before breaking the inner seal.',
    dupeSlugs: [
      'estee-lauder-advanced-night-repair-dupe',
      'charlotte-tilbury-pillow-talk-dupe',
      'creed-aventus-clone-club-de-nuit-intense-man',
      'kilian-angels-share-clone-lattafa-khamrah',
      'dior-sauvage-clone-ajmal-kuro',
    ],
    sections: [
      {
        heading: 'The 5-Point Amazon India Beauty Authenticity Check',
        paragraphs: [
          'Amazon India hosts official brand storefronts alongside hundreds of third-party resellers. Authentic products are easy to buy once you know what to verify before adding to cart:',
        ],
        bullets: [
          '1. Check the "Sold By" Line: Look for the official brand storefront (e.g., Uprising Science Pvt Ltd for Minimalist, Pureplay Skin Sciences for Plum) or large authorized distributors like RK World Infocom Pvt Ltd.',
          '2. Avoid "Too Good To Be True" Discounts on Imported Perfumes: Genuine Lattafa or Armaf 100ml bottles rarely sell below ₹1,200–₹1,400. Listings at ₹599 are almost always counterfeit.',
          '3. Know Platform Exclusives: Brands like Kay Beauty, Nykaa Cosmetics, e.l.f., The Ordinary, and Zara are officially distributed via Nykaa or Zara India—CherryChic automatically routes those buttons straight to the official retailer.',
          '4. Verify the Indian Importer Sticker & Batch Code: Every legally imported cosmetic in India carries a white MRP/importer sticker and a matching printed/embossed batch code on both carton and bottle.',
          '5. Record a 15-Second Unboxing Video: For high-ticket perfumes above ₹1,500, a quick unboxing clip ensures hassle-free replacement if a bottle leaks or arrives damaged in transit.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Is it safe to buy Minimalist, Plum, and Dot & Key on Amazon India?',
        answer:
          'Yes—Indian D2C skincare brands operate official brand-fulfilled stores on Amazon India. Just confirm the listing is Prime-fulfilled or sold directly by the brand entity.',
      },
      {
        question: 'Why does CherryChic link some dupes to Nykaa or Zara instead of Amazon?',
        answer:
          'Because Nykaa-exclusive brands (like Kay Beauty, e.l.f., and The Ordinary) and Zara fragrances are not officially sold on Amazon India. Routing you to the authorized store protects you from inflated grey-market resellers.',
      },
      {
        question: 'What does "Direct Verified ASIN" mean on CherryChic?',
        answer:
          'Links marked Direct Verified ASIN open the exact canonical Amazon India product page (/dp/ASIN) rather than generic search results, minimizing the chance of clicking sponsored copycat listings.',
      },
    ],
    relatedTool: {
      label: 'Read Our Lab Testing Methodology',
      href: '/about',
      description: 'Learn how we score formulations, verify prices, and audit retailers.',
    },
  },
];

export function getGuideBySlug(slug: string): EditorialGuide | undefined {
  return EDITORIAL_GUIDES.find((g) => g.slug === slug);
}
