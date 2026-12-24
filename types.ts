 export enum PaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD'
}

export type VatRate = 0 | 6 | 12 | 21;

export type VatRegime = 'exempt' | 'normal';

export type VatKind =
  | 'standard'
  | 'exempt'
  | 'deposit'
  | 'bonus';

export type FutureVatKind =
  | 'standard'
  | 'deposit'
  | 'bonus'
  | 'pending';

export interface FutureVatProfile {
  kind: FutureVatKind;
  rate: VatRate | null;
}

export interface PosVatPolicy {
  version: 1;
  configuredRegime: VatRegime | 'unknown';
  effectiveDate: string | null;
  normalReady: boolean;
  preparationOnly: boolean;
  priceBasis: 'inclusive';
  profilesAvailable: boolean;
  profiles: Record<string, FutureVatProfile>;
}

export interface Product {
  id: string;
  name: string;

  // Consumentenprijs inclusief BTW waar van toepassing
  price: number;

  // Bestaand kassatarief
  vatRate: VatRate;

  color?: string;

  // Productbeheer
  active?: boolean;
  sortOrder?: number;

  // Voorraadbeheer
  trackStock?: boolean;
  stock?: number;
  lowStockThreshold?: number;

  updatedAt: number;
}

export interface CartItem extends Product {
  quantity: number;
}

export interface TransactionItem {
  productId: string;

  // Compatibiliteit met vorige kassa-app
  id?: string;
  price?: number;

  // Snapshot van de verkoopgegevens
  name: string;
  quantity: number;
  unitPrice: number;
  vatRate: VatRate;
  vatKind?: VatKind;

  grossTotal: number;
  netTotal: number;
  vatAmount: number;

  color?: string;
}

export interface VatBreakdownLine {
  vatRate: VatRate;
  kind?: VatKind;
  gross: number;
  net: number;
  vat: number;
}

export interface Transaction {
  id: string;
  sessionId: string;
  timestamp: number;
  dateStr: string;

  items: Array<TransactionItem | CartItem>;

  subtotal: number;

  // Historische compatibiliteit
  vat0: number;
  vatHigh: number;

  // Uitgebreide BTW-structuur
  vat6?: number;
  vat12?: number;
  vat21?: number;
  vatTotal?: number;

  vatBreakdown?:
    | VatBreakdownLine[]
    | Record<
        string,
        {
          gross: number;
          net: number;
          vat: number;
        }
      >;

  // BTW-stelsel op het moment van verkoop
  vatRegime?: VatRegime;

  // Afzonderlijke totalen
  depositTotal?: number;
  exemptTotal?: number;

  total: number;
  paymentMethod: PaymentMethod;
  salesmanName?: string;

  updatedAt: number;
}

export interface SalesSession {
  id: string;
  startTime: number;
  endTime?: number;
  startCash: number;
  endCash?: number;
  expectedCash?: number;
  status: 'OPEN' | 'CLOSED';
  summary?: DailySummary;
  updatedAt: number;
}

export interface CompanyDetails {
  name: string;
  address: string;
  address2?: string;
  vatNumber: string;
  website?: string;
  sellerName?: string;
  salesmen?: string[];
  footerMessage: string;
  managerPin?: string;
  masterPassword?: string;
  updatedAt: number;
}

export interface DailySummary {
  totalSales: number;
  transactionCount: number;
  cashTotal: number;
  cardTotal: number;

  // Historische compatibiliteit
  vat0Total: number;
  vatHighTotal: number;

  // Uitgebreide BTW-totalen
  vat6Total?: number;
  vat12Total?: number;
  vat21Total?: number;
  vatBreakdown?: VatBreakdownLine[];

  // Historische tickets afzonderlijk bewaren
  legacyTicketCount?: number;
  legacyGross?: number;
  legacyVat0Gross?: number;
  legacyVat6?: number;
  legacyVat12?: number;
  legacyVat21?: number;

  productSales?: Record<string, number>;
  firstTicketId?: string;
  lastTicketId?: string;
}

export interface CloudConfig {
  syncId: string;
  lastSync?: number;
  isAutoSync: boolean;
  endpoint?: string;
}
