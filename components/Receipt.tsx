import React, { useMemo } from 'react';
import type {
  Transaction,
  CompanyDetails,
  VatBreakdownLine,
  VatRate
} from '../types';

interface ReceiptProps {
  transaction: Transaction;
  company: CompanyDetails;
}

const money = (value: number) => `€${Number(value || 0).toFixed(2)}`;

const getUnitPrice = (item: any): number => {
  if (Number.isFinite(item?.unitPrice)) return Number(item.unitPrice);
  if (Number.isFinite(item?.price)) return Number(item.price);
  return 0;
};

const getVatRate = (item: any): VatRate => {
  const rate = Number(item?.vatRate || 0);
  return rate === 6 || rate === 21 ? rate : 0;
};

const buildVatBreakdownFromItems = (transaction: Transaction): VatBreakdownLine[] => {
  const map = new Map<VatRate, VatBreakdownLine>();

  for (const item of transaction.items || []) {
    const quantity = Number((item as any)?.quantity || 0);
    const unitPrice = getUnitPrice(item);
    const vatRate = getVatRate(item);

    const gross =
      Number.isFinite((item as any)?.grossTotal)
        ? Number((item as any).grossTotal)
        : unitPrice * quantity;

    const vat =
      Number.isFinite((item as any)?.vatAmount)
        ? Number((item as any).vatAmount)
        : vatRate === 0
          ? 0
          : gross * vatRate / (100 + vatRate);

    const net =
      Number.isFinite((item as any)?.netTotal)
        ? Number((item as any).netTotal)
        : gross - vat;

    const existing = map.get(vatRate) || {
      vatRate,
      gross: 0,
      net: 0,
      vat: 0,
    };

    existing.gross += gross;
    existing.net += net;
    existing.vat += vat;

    map.set(vatRate, existing);
  }

  return Array.from(map.values())
    .filter(line => line.gross > 0)
    .sort((a, b) => a.vatRate - b.vatRate);
};

export const Receipt: React.FC<ReceiptProps> = ({ transaction, company }) => {
  const receiptHeader = (company as any).receiptHeader as string | undefined;
  const receiptFooter =
    ((company as any).receiptFooter as string | undefined) ||
    company.footerMessage;

  const timeStr = (transaction as any).timeStr as string | undefined;

  const vatBreakdown = useMemo(() => {
    if (
      Array.isArray(transaction.vatBreakdown) &&
      transaction.vatBreakdown.length > 0
    ) {
      return transaction.vatBreakdown
        .filter(line => Number(line.gross || 0) > 0)
        .sort((a, b) => a.vatRate - b.vatRate);
    }

    return buildVatBreakdownFromItems(transaction);
  }, [transaction]);

  return (
    <div className="bg-white p-4 rounded-xl border border-slate-200 text-left text-xs font-mono text-slate-800 space-y-3">

      {/* KOP: BEDRIJFSGEGEVENS */}
      <div className="text-center space-y-0.5 border-b border-slate-100 pb-2">
        <div className="font-bold text-sm text-slate-900 uppercase tracking-wide">
          {company.name}
        </div>

        {company.address && (
          <div className="text-slate-500">
            {company.address}
          </div>
        )}

        {company.address2 && (
          <div className="text-slate-500">
            {company.address2}
          </div>
        )}

        {company.vatNumber && (
          <div className="text-slate-500">
            BTW: {company.vatNumber}
          </div>
        )}

        {receiptHeader && (
          <div className="text-[10px] text-slate-400 italic mt-1">
            {receiptHeader}
          </div>
        )}
      </div>

      {/* METADATA: TICKET-ID & DATUM */}
      <div className="text-[11px] space-y-0.5 bg-slate-50 p-2 rounded-lg border border-slate-100">

        <div className="flex justify-between font-bold text-slate-900">
          <span>Ticket-ID:</span>
          <span>#{transaction.id}</span>
        </div>

        <div className="flex justify-between text-slate-500">
          <span>Datum:</span>
          <span>
            {transaction.dateStr}
            {timeStr ? ` ${timeStr}` : ''}
          </span>
        </div>

        {transaction.salesmanName && (
          <div className="flex justify-between text-slate-500">
            <span>Bediend door:</span>
            <span>{transaction.salesmanName}</span>
          </div>
        )}
      </div>

      {/* ARTIKELLIJST */}
      <div className="space-y-2 py-1">
        {transaction.items.map((item: any, index) => {
          const quantity = Number(item.quantity || 0);
          const unitPrice = getUnitPrice(item);
          const lineTotal =
            Number.isFinite(item.grossTotal)
              ? Number(item.grossTotal)
              : unitPrice * quantity;

          return (
            <div
              key={`${item.productId || item.id || item.name}-${index}`}
              className="border-b border-slate-100 pb-1.5 last:border-b-0"
            >
              <div className="flex justify-between items-start gap-2 text-[11px]">
                <span className="font-semibold text-slate-800">
                  {item.name}
                </span>

                <span className="font-bold whitespace-nowrap">
                  {money(lineTotal)}
                </span>
              </div>

              <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
                <span>
                  {quantity} × {money(unitPrice)}
                </span>

                <span>
                  BTW {getVatRate(item)}%
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* BTW-OVERZICHT */}
      {vatBreakdown.length > 0 && (
        <div className="border-t border-slate-200 pt-2 space-y-1">
          <div className="font-bold text-[10px] uppercase text-slate-700">
            BTW-overzicht
          </div>

          <div className="grid grid-cols-4 gap-1 text-[9px] text-slate-400 uppercase">
            <span>Tarief</span>
            <span className="text-right">Basis</span>
            <span className="text-right">BTW</span>
            <span className="text-right">Bruto</span>
          </div>

          {vatBreakdown.map(line => (
            <div
              key={line.vatRate}
              className="grid grid-cols-4 gap-1 text-[10px] text-slate-600"
            >
              <span>{line.vatRate}%</span>
              <span className="text-right">{money(line.net)}</span>
              <span className="text-right">{money(line.vat)}</span>
              <span className="text-right">{money(line.gross)}</span>
            </div>
          ))}
        </div>
      )}

      {/* TOTAAL & BETAALMETHODE */}
      <div className="border-t border-slate-200 pt-2 space-y-1">

        <div className="flex justify-between text-sm font-bold text-slate-900">
          <span>TOTAAL</span>
          <span>{money(transaction.total)}</span>
        </div>

        <div className="flex justify-between text-[10px] text-slate-500">
          <span>Betaalmethode:</span>
          <span className="font-semibold uppercase">
            {transaction.paymentMethod === 'CASH'
              ? 'Contant'
              : transaction.paymentMethod === 'CARD'
                ? 'Kaart'
                : transaction.paymentMethod}
          </span>
        </div>

      </div>

      {/* VOET: BEDANKT BERICHT */}
      {receiptFooter && (
        <div className="text-center text-[10px] text-slate-400 italic pt-1 border-t border-slate-100">
          {receiptFooter}
        </div>
      )}

    </div>
  );
};
