import React, { useMemo } from 'react';

import type {
  Transaction,
  CompanyDetails
} from '../types';

import {
  getItemUnitPrice,
  receiptBreakdown,
  receiptLineLabel,
  vatLabel
} from '../services/vat.ts';

interface ReceiptProps {
  transaction: Transaction;
  company: CompanyDetails;
}

const money = (value: number) =>
  `€${Number(value || 0).toFixed(2)}`;

export const Receipt: React.FC<ReceiptProps> = ({
  transaction,
  company
}) => {

  const receiptHeader =
    (company as any).receiptHeader as
      string | undefined;

  const receiptFooter =
    ((company as any).receiptFooter as
      string | undefined) ||
    company.footerMessage;

  const timeStr =
    (transaction as any).timeStr as
      string | undefined;

  const vatBreakdown = useMemo(
    () => receiptBreakdown(transaction),
    [transaction]
  );

  return (

    <div className="bg-white p-4 rounded-xl border border-slate-200 text-left text-xs font-mono text-slate-800 space-y-3">

      {/* BEDRIJFSGEGEVENS */}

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

      {/* TICKET-ID EN DATUM */}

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

          const quantity =
            Number(item.quantity || 0);

          const unitPrice =
            getItemUnitPrice(item);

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
                  {receiptLineLabel(transaction, item)}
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

            <span className="text-right">
              Basis
              {vatBreakdown.some(
                row => row.kind === 'deposit'
              ) ? '*' : ''}
            </span>

            <span className="text-right">
              BTW
            </span>

            <span className="text-right">
              Bruto
            </span>

          </div>

          {vatBreakdown.map((line, i) => (

            <div
              key={`${line.kind || 'legacy'}-${line.vatRate}-${i}`}
              className="grid grid-cols-4 gap-1 text-[10px] text-slate-600"
            >

              <span>
                {line.kind
                  ? vatLabel(
                      line.kind,
                      line.vatRate
                    )
                  : `${line.vatRate}%`
                }
              </span>

              <span className="text-right">
                {line.kind === 'deposit'
                  ? '—'
                  : money(line.net)}
              </span>

              <span className="text-right">
                {money(line.vat)}
              </span>

              <span className="text-right">
                {money(line.gross)}
              </span>

            </div>

          ))}

          {vatBreakdown.some(
            row => row.kind === 'deposit'
          ) && (

            <div className="text-[9px] text-slate-500">
              * Waarborg buiten btw-basis.
            </div>

          )}

        </div>

      )}

      {/* VRIJSTELLINGSREGELING */}

      {transaction.vatRegime === 'exempt' && (

        <div className="text-[10px] text-slate-600">

          Geen btw aangerekend – vrijstellingsregeling kleine ondernemingen.

        </div>

      )}

      {/* TOTAAL EN BETAALMETHODE */}

      <div className="border-t border-slate-200 pt-2 space-y-1">

        <div className="flex justify-between text-sm font-bold text-slate-900">

          <span>TOTAAL</span>

          <span>
            {money(transaction.total)}
          </span>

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

      {/* BEDANKTBERICHT */}

      {receiptFooter && (

        <div className="text-center text-[10px] text-slate-400 italic pt-1 border-t border-slate-100">

          {receiptFooter}

        </div>

      )}

    </div>

  );
};
