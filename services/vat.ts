import type {
  CartItem,
  DailySummary,
  FutureVatProfile,
  PosVatPolicy,
  Transaction,
  TransactionItem,
  VatBreakdownLine,
  VatKind,
  VatRate,
  VatRegime
} from '../types.ts';

export const VAT_RATES: readonly VatRate[] = [0, 6, 12, 21];

export const normalizeVatRate = (v: unknown): VatRate => {
  const n = Number(v);
  return n === 6 || n === 12 || n === 21 ? n : 0;
};

export function validProfile(x: unknown): x is FutureVatProfile {
  if (!x || typeof x !== 'object') return false;

  const p = x as FutureVatProfile;

  return p.kind === 'standard'
    ? VAT_RATES.includes(p.rate as VatRate)
    : p.kind === 'deposit'
      ? p.rate === 0
      : (p.kind === 'bonus' || p.kind === 'pending') &&
        p.rate === null;
}

export function validVatPolicy(x: unknown): x is PosVatPolicy {
  if (!x || typeof x !== 'object') return false;

  const p = x as PosVatPolicy;

  return (
    p.version === 1 &&
    ['exempt', 'normal', 'unknown'].includes(p.configuredRegime) &&
    typeof p.normalReady === 'boolean' &&
    typeof p.preparationOnly === 'boolean' &&
    p.priceBasis === 'inclusive' &&
    typeof p.profilesAvailable === 'boolean' &&
    !!p.profiles &&
    typeof p.profiles === 'object' &&
    !Array.isArray(p.profiles) &&
    Object.values(p.profiles).every(validProfile)
  );
}

export function regimeForSales(
  p: PosVatPolicy | null,
  now = Date.now()
): VatRegime | null {

  // Huidige vrijstellingsfase blijft offline beschikbaar.
  if (!p || p.configuredRegime === 'exempt') {
    return 'exempt';
  }

  const date = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(now));

  if (
    p.configuredRegime === 'normal' &&
    p.normalReady &&
    !p.preparationOnly &&
    p.profilesAvailable &&
    p.effectiveDate &&
    date >= p.effectiveDate
  ) {
    return 'normal';
  }

  return null;
}

export function profileFor(
  item: Pick<CartItem, 'id' | 'name'>,
  p: PosVatPolicy | null
): FutureVatProfile {

  const raw = p?.profiles?.[item.id];

  const names = [item.id, item.name].map(
    v => String(v || '').trimStart()
  );

  // Waarborg: altijd afzonderlijk, zonder BTW.
  if (
    raw?.kind === 'deposit' ||
    names.some(v => /^waarborg(?:\s|$)/i.test(v))
  ) {
    return {
      kind: 'deposit',
      rate: 0
    };
  }

  // Hoeveelheidskorting: gratis bonusflesjes.
  if (
    raw?.kind === 'bonus' ||
    names.some(v => /^hoeveelheidskorting(?:\s|$)/i.test(v))
  ) {
    return {
      kind: 'bonus',
      rate: null
    };
  }

  return validProfile(raw)
    ? raw
    : {
        kind: 'pending',
        rate: null
      };
}

export function lineKind(
  item: Pick<CartItem, 'id' | 'name'>,
  regime: VatRegime | null,
  p: PosVatPolicy | null
): {
  kind: VatKind;
  rate: VatRate;
  pending: boolean;
} {

  const profile = profileFor(item, p);

  if (profile.kind === 'deposit') {
    return {
      kind: 'deposit',
      rate: 0,
      pending: false
    };
  }

  if (profile.kind === 'bonus') {
    return {
      kind: 'bonus',
      rate: 0,
      pending: false
    };
  }

  if (regime === 'normal') {
    return {
      kind: 'standard',
      rate: normalizeVatRate(profile.rate),
      pending: profile.kind !== 'standard'
    };
  }

  return {
    kind: 'exempt',
    rate: 0,
    pending: false
  };
}

export function vatLabel(
  kind: VatKind | undefined,
  rate: VatRate
): string {

  if (kind === 'exempt') return 'Vrijgesteld';
  if (kind === 'deposit') return 'Waarborg';
  if (kind === 'bonus') return 'Bonus';

  return `BTW ${rate}%`;
}

// Geldbedragen intern berekenen in eurocenten.
const cents = (v: number) =>
  Math.sign(v) *
  Math.round(Math.abs(v) * 100 + 1e-8);

const roundRatio = (n: number, d: number) =>
  Math.sign(n) *
  Math.floor(
    (Math.abs(n) + Math.floor(d / 2)) / d
  );

const euro = (n: number) => n / 100;

export function calculateCart(
  cart: CartItem[],
  regime: VatRegime | null,
  policy: PosVatPolicy | null
) {

  const errors: string[] = [];

  if (!regime) {
    errors.push(
      'BTW-regeling niet vrijgegeven. Raadpleeg Admin en synchroniseer.'
    );
  }

  const groups = new Map<string, VatBreakdownLine>();

  let total = 0;
  let net = 0;
  let vat = 0;
  let deposit = 0;
  let exempt = 0;

  let hasPaid = false;
  let hasBonus = false;

  const items: TransactionItem[] = cart.map(i => {

    const f = lineKind(i, regime, policy);

    if (f.pending) {
      errors.push(
        'Toekomstig btw-profiel ontbreekt: ' + i.name
      );
    }

    const unit = cents(Number(i.price));
    const qty = Number(i.quantity);

    if (
      !Number.isSafeInteger(qty) ||
      qty < 1 ||
      !Number.isSafeInteger(unit) ||
      !Number.isSafeInteger(unit * qty)
    ) {
      errors.push(
        'Ongeldige verkoopregel: ' + i.name
      );
    }

    const gross = unit * qty;

    if (f.kind === 'bonus') {
      hasBonus = true;

      if (gross !== 0) {
        errors.push(
          'Bonusflesjes moeten gratis zijn: ' + i.name
        );
      }
    }

    if (
      (f.kind === 'standard' ||
        f.kind === 'exempt') &&
      gross > 0
    ) {
      hasPaid = true;
    }

    const base =
      f.kind === 'standard'
        ? roundRatio(gross * 100, 100 + f.rate)
        : gross;

    const tax = gross - base;

    total += gross;
    net += base;
    vat += tax;

    if (f.kind === 'deposit') {
      deposit += gross;
    }

    if (f.kind === 'exempt') {
      exempt += gross;
    }

    const key = f.kind + ':' + f.rate;

    const g = groups.get(key) || {
      kind: f.kind,
      vatRate: f.rate,
      gross: 0,
      net: 0,
      vat: 0
    };

    g.gross += gross;
    g.net += base;
    g.vat += tax;

    groups.set(key, g);

    return {
      productId: i.id,
      id: i.id,
      name: i.name,
      price: euro(unit),
      unitPrice: euro(unit),
      quantity: qty,
      vatKind: f.kind,
      vatRate: f.rate,
      grossTotal: euro(gross),
      netTotal: euro(base),
      vatAmount: euro(tax),
      color: i.color
    };
  });

  if (
    regime === 'normal' &&
    hasBonus &&
    !hasPaid
  ) {
    errors.push(
      'Bonusflesjes vereisen een betaalde verkoop.'
    );
  }

  const rows = Array.from(groups.values()).map(g => ({
    ...g,
    gross: euro(g.gross),
    net: euro(g.net),
    vat: euro(g.vat)
  }));

  const vatBreakdown = Object.fromEntries(
    VAT_RATES.map(rate => [
      rate,
      rows.find(
        r =>
          r.kind === 'standard' &&
          r.vatRate === rate
      ) || {
        gross: 0,
        net: 0,
        vat: 0
      }
    ])
  ) as Record<
    VatRate,
    {
      gross: number;
      net: number;
      vat: number;
    }
  >;

  return {
    items,
    rows,
    vatBreakdown,
    errors,
    total: euro(total),
    sub: euro(net),
    vatTotal: euro(vat),
    depositTotal: euro(deposit),
    exemptTotal: euro(exempt),

    v0:
      regime === 'exempt'
        ? euro(exempt + deposit)
        : vatBreakdown[0].gross,

    v6: vatBreakdown[6].vat,
    v12: vatBreakdown[12].vat,
    vHigh: vatBreakdown[21].vat
  };
}

export const getItemUnitPrice = (
  item: any
): number =>
  Number.isFinite(item?.unitPrice)
    ? Number(item.unitPrice)
    : Number.isFinite(item?.price)
      ? Number(item.price)
      : 0;

export function receiptLineLabel(
  t: Transaction,
  item: any
): string {

  return vatLabel(
    t.vatRegime ? item?.vatKind : undefined,
    normalizeVatRate(item?.vatRate)
  );
}

// Historische tickets gebruiken uitsluitend
// de oorspronkelijke opgeslagen verkoopgegevens.
export function receiptBreakdown(
  t: Transaction
): VatBreakdownLine[] {

  const raw = t.vatBreakdown;

  if (Array.isArray(raw) && raw.length) {

    return raw
      .filter(r => Number(r.gross) !== 0)
      .map(r => ({ ...r }))
      .sort((a, b) => a.vatRate - b.vatRate);
  }

  if (
    raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw)
  ) {

    const rows = Object.entries(raw)
      .filter(
        ([k, r]) =>
          VAT_RATES.includes(Number(k) as VatRate) &&
          r &&
          Number(r.gross) !== 0
      )
      .map(([k, r]) => ({
        ...r,
        vatRate: normalizeVatRate(k)
      }));

    if (rows.length) {
      return rows.sort(
        (a, b) => a.vatRate - b.vatRate
      );
    }
  }

  const groups = new Map<
    string,
    VatBreakdownLine
  >();

  for (const item of t.items || []) {

    const i = item as any;

    const rate = normalizeVatRate(i.vatRate);

    const kind = t.vatRegime
      ? i.vatKind as VatKind
      : undefined;

    const gross = Number.isFinite(i.grossTotal)
      ? i.grossTotal
      : getItemUnitPrice(i) *
        Number(i.quantity || 0);

    const vat = Number.isFinite(i.vatAmount)
      ? i.vatAmount
      : rate === 0
        ? 0
        : gross * rate / (100 + rate);

    const net = Number.isFinite(i.netTotal)
      ? i.netTotal
      : gross - vat;

    const key = String(kind) + ':' + rate;

    const row = groups.get(key) || {
      kind,
      vatRate: rate,
      gross: 0,
      net: 0,
      vat: 0
    };

    row.gross += gross;
    row.net += net;
    row.vat += vat;

    groups.set(key, row);
  }

  return Array.from(groups.values())
    .filter(r => r.gross !== 0)
    .sort((a, b) => a.vatRate - b.vatRate);
}

export function summarizeFiscal(
  tickets: Transaction[]
): Partial<DailySummary> {

  const map = new Map<
    string,
    VatBreakdownLine
  >();

  let legacyTicketCount = 0;
  let legacyGross = 0;
  let legacyVat0Gross = 0;
  let legacyVat6 = 0;
  let legacyVat12 = 0;
  let legacyVat21 = 0;

  for (const t of tickets) {

    const rows = receiptBreakdown(t);

    if (
      !t.vatRegime ||
      !Array.isArray(t.vatBreakdown) ||
      !t.vatBreakdown.every(r => !!r.kind)
    ) {

      legacyTicketCount++;

      legacyGross += Number(t.total || 0);
      legacyVat0Gross += Number(t.vat0 || 0);
      legacyVat6 += Number(t.vat6 || 0);
      legacyVat12 += Number(t.vat12 || 0);
      legacyVat21 += Number(
        t.vat21 ?? t.vatHigh ?? 0
      );

      continue;
    }

    for (const r of rows) {

      const key = r.kind + ':' + r.vatRate;

      const row = map.get(key) || {
        kind: r.kind,
        vatRate: r.vatRate,
        gross: 0,
        net: 0,
        vat: 0
      };

      row.gross += cents(r.gross);
      row.net += cents(r.net);
      row.vat += cents(r.vat);

      map.set(key, row);
    }
  }

  return {

    vatBreakdown: Array.from(map.values()).map(r => ({
      ...r,
      gross: euro(r.gross),
      net: euro(r.net),
      vat: euro(r.vat)
    })),

    legacyTicketCount,
    legacyGross,
    legacyVat0Gross,
    legacyVat6,
    legacyVat12,
    legacyVat21
  };
}
