export enum PaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD'
}

export type VatRate = 0 | 6 | 21;

export interface Product {
  id: string;
  name: string;

  // Verkoopprijs inclusief BTW
  price: number;

  // Toegestane BTW-tarieven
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

  // Snapshot van de verkoopgegevens op het moment van verkoop.
  // Oude tickets blijven hierdoor correct wanneer later naam,
  // prijs of BTW-tarief van het product wijzigt.
  name: string;
  quantity: number;
  unitPrice: number;
  vatRate: VatRate;

  grossTotal: number;
  netTotal: number;
  vatAmount: number;

  color?: string;
}

export interface VatBreakdownLine {
  vatRate: VatRate;
  gross: number;
  net: number;
  vat: number;
}

export interface Transaction {
  id: string;
  sessionId: string;
  timestamp: number;
  dateStr: string;

  /**
   * Nieuwe tickets mogen TransactionItem[] gebruiken.
   * CartItem[] blijft tijdelijk toegelaten voor compatibiliteit
   * met bestaande lokaal opgeslagen tickets.
   */
  items: Array<TransactionItem | CartItem>;

  subtotal: number;

  // Backwards compatibility
  vat0: number;
  vatHigh: number;

  // Nieuwe BTW-structuur
  vat6?: number;
  vat21?: number;
  vatBreakdown?: VatBreakdownLine[];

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

  // Backwards compatibility
  vat0Total: number;
  vatHighTotal: number;

  // Nieuwe BTW-totalen
  vat6Total?: number;
  vat21Total?: number;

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
