import { Transaction, CompanyDetails, SalesSession } from "../types.ts";

/**
 * Bluetooth ESC/POS printing via Web Bluetooth.
 * Tuned for reliability on Android + low-cost 58mm BLE printers (e.g., NETUM NT-1809DD):
 * - Build one buffer per job (receipt / session report)
 * - Send in small chunks with delay (throttling)
 * - RESET only once per job (not per line)
 */
export class BluetoothPrinterService {
  private device: any = null;
  private server: any = null;
  private characteristic: any = null;

  private readonly encoder = new TextEncoder();

  // ESC/POS commands
  private readonly COMMANDS = {
    RESET: new Uint8Array([0x1b, 0x40]), // ESC @
    ALIGN_CENTER: new Uint8Array([0x1b, 0x61, 0x01]), // ESC a 1
    ALIGN_LEFT: new Uint8Array([0x1b, 0x61, 0x00]), // ESC a 0
    ALIGN_RIGHT: new Uint8Array([0x1b, 0x61, 0x02]), // ESC a 2
    BOLD_ON: new Uint8Array([0x1b, 0x45, 0x01]), // ESC E 1
    BOLD_OFF: new Uint8Array([0x1b, 0x45, 0x00]), // ESC E 0
    FEED_CUT: new Uint8Array([0x1d, 0x56, 0x00]), // GS V 0
    DRAWER_KICK: new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa]),
  };

  // Reliability tuning for Android BLE printers
  private readonly CHUNK_SIZE = 80;
  private readonly CHUNK_DELAY_MS = 70;

  isSupported(): boolean {
    return !!(navigator as any).bluetooth;
  }

  isConnected(): boolean {
    return !!this.characteristic;
  }

  getDeviceName(): string {
    return this.device?.name || "Geen printer";
  }

  async connect(): Promise<boolean> {
    try {
      this.device = await (navigator as any).bluetooth.requestDevice({
        filters: [
          { services: ["000018f0-0000-1000-8000-00805f9b34fb"] },
          { namePrefix: "InnerPrinter" },
          { namePrefix: "MTP" },
          { namePrefix: "RPP" },
          { namePrefix: "BlueP" },
          { namePrefix: "Thermal" },
          { namePrefix: "NETUM" },
        ],
        optionalServices: [
          "000018f0-0000-1000-8000-00805f9b34fb"
        ],
      });

      this.server = await this.device.gatt.connect();

      const service = await this.server.getPrimaryService(
        "000018f0-0000-1000-8000-00805f9b34fb"
      );

      const characteristics = await service.getCharacteristics();

      // Prefer writeWithoutResponse, fallback to normal write
      this.characteristic =
        characteristics.find(
          (c: any) => c.properties.writeWithoutResponse
        ) ||
        characteristics.find(
          (c: any) => c.properties.write
        );

      if (!this.characteristic) {
        throw new Error("No write characteristic found");
      }

      return true;
    } catch (error) {
      console.error("BT connection error:", error);
      return false;
    }
  }

  async disconnect() {
    try {
      if (this.server) {
        await this.server.disconnect();
      }
    } catch {
      // ignore
    }

    this.device = null;
    this.server = null;
    this.characteristic = null;
  }

  /** Replace characters that some printers can't render well */
  private prepareText(text: string): string {
    // Most cheap ESC/POS printers don't render € reliably; keep it ASCII.
    return text.replace(/€/g, "EUR");
  }

  private enc(text: string): Uint8Array {
    return this.encoder.encode(this.prepareText(text));
  }

  private concat(parts: Uint8Array[]): Uint8Array {
    const len = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(len);

    let o = 0;

    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }

    return out;
  }

  private lineBytes(
    text = "",
    align: "LEFT" | "CENTER" | "RIGHT" = "LEFT",
    bold = false
  ): Uint8Array {
    const parts: Uint8Array[] = [];

    if (align === "CENTER") {
      parts.push(this.COMMANDS.ALIGN_CENTER);
    } else if (align === "RIGHT") {
      parts.push(this.COMMANDS.ALIGN_RIGHT);
    } else {
      parts.push(this.COMMANDS.ALIGN_LEFT);
    }

    if (bold) {
      parts.push(this.COMMANDS.BOLD_ON);
    }

    parts.push(this.enc(text + "\n"));

    if (bold) {
      parts.push(this.COMMANDS.BOLD_OFF);
    }

    return this.concat(parts);
  }

  /**
   * Chunked writing is critical for reliability on Android BLE stacks
   * & low-cost printers.
   */
  private async writeChunked(
    data: Uint8Array,
    chunkSize = this.CHUNK_SIZE,
    delayMs = this.CHUNK_DELAY_MS
  ) {
    if (!this.characteristic) return;

    const anyChar = this.characteristic as any;

    for (let i = 0; i < data.length; i += chunkSize) {
      const chunk = data.slice(i, i + chunkSize);

      if (anyChar.writeValueWithoutResponse) {
        await anyChar.writeValueWithoutResponse(chunk);
      } else {
        await anyChar.writeValue(chunk);
      }

      if (delayMs) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }

  /**
   * Builds a full print job buffer
   * with reset + trailing feed/cut.
   */
  private async printJob(
    lines: Uint8Array[],
    options?: {
      cut?: boolean;
      extraFeedLines?: number;
    }
  ) {
    const cut = options?.cut ?? false;
    const extraFeedLines = options?.extraFeedLines ?? 4;

    const bytes: Uint8Array[] = [];

    // RESET once per print job
    bytes.push(this.COMMANDS.RESET);

    bytes.push(...lines);

    // Extra feed helps some printers flush buffered data
    bytes.push(
      new Uint8Array(
        Array(extraFeedLines).fill(0x0a)
      )
    );

    // Optional cutter
    if (cut) {
      bytes.push(this.COMMANDS.FEED_CUT);
    }

    await this.writeChunked(
      this.concat(bytes)
    );
  }

  async testPrint() {
    const lines: Uint8Array[] = [];

    lines.push(
      this.lineBytes(
        "PRINTER TEST",
        "CENTER",
        true
      )
    );

    lines.push(
      this.lineBytes(
        "BarPOS System OK",
        "CENTER"
      )
    );

    lines.push(
      this.lineBytes(
        "--------------------------------",
        "CENTER"
      )
    );

    for (let i = 1; i <= 20; i++) {
      lines.push(
        this.lineBytes(
          `LINE ${String(i).padStart(2, "0")} - Lorem ipsum dolor sit amet`,
          "LEFT"
        )
      );
    }

    await this.printJob(
      lines,
      {
        cut: false,
        extraFeedLines: 4
      }
    );
  }

  private getItemUnitPrice(item: any): number {
    if (Number.isFinite(item?.unitPrice)) return Number(item.unitPrice);
    if (Number.isFinite(item?.price)) return Number(item.price);
    return 0;
  }

  private getItemVatRate(item: any): 0 | 6 | 21 {
    const rate = Number(item?.vatRate || 0);
    return rate === 6 || rate === 21 ? rate : 0;
  }

  private getVatBreakdown(t: Transaction): Array<{ vatRate: 0 | 6 | 21; gross: number; net: number; vat: number }> {
    if (Array.isArray((t as any).vatBreakdown) && (t as any).vatBreakdown.length > 0) {
      return [...(t as any).vatBreakdown]
        .filter((x: any) => Number(x?.gross || 0) > 0)
        .sort((a: any, b: any) => Number(a.vatRate) - Number(b.vatRate));
    }

    const map = new Map<number, { vatRate: 0 | 6 | 21; gross: number; net: number; vat: number }>();

    for (const item of t.items || []) {
      const qty = Number((item as any)?.quantity || 0);
      const unitPrice = this.getItemUnitPrice(item);
      const vatRate = this.getItemVatRate(item);
      const gross = Number.isFinite((item as any)?.grossTotal)
        ? Number((item as any).grossTotal)
        : unitPrice * qty;
      const vat = Number.isFinite((item as any)?.vatAmount)
        ? Number((item as any).vatAmount)
        : vatRate === 0 ? 0 : gross * vatRate / (100 + vatRate);
      const net = Number.isFinite((item as any)?.netTotal)
        ? Number((item as any).netTotal)
        : gross - vat;

      const row = map.get(vatRate) || { vatRate, gross: 0, net: 0, vat: 0 };
      row.gross += gross;
      row.net += net;
      row.vat += vat;
      map.set(vatRate, row);
    }

    return Array.from(map.values())
      .filter(x => x.gross > 0)
      .sort((a, b) => a.vatRate - b.vatRate);
  }

  /**
   * Print normal sales receipt.
   *
   * Includes:
   * - Company name
   * - Address
   * - Postcode + city
   * - Website
   * - Ticket ID
   * - Date/time
   * - Salesman
   * - Products
   * - Total
   * - Payment method
   * - Footer
   */
  async printReceipt(
    t: Transaction,
    c: CompanyDetails
  ) {
    const lines: Uint8Array[] = [];

    // =========================================================
    // BEDRIJFSGEGEVENS
    // =========================================================

    lines.push(
      this.lineBytes(
        c.name || "Bedrijf",
        "CENTER",
        true
      )
    );

    if (c.address) {
      lines.push(
        this.lineBytes(
          c.address,
          "CENTER"
        )
      );
    }

    // POSTCODE + PLAATS
    if (c.address2) {
      lines.push(
        this.lineBytes(
          c.address2,
          "CENTER"
        )
      );
    }

    if (c.website) {
      lines.push(
        this.lineBytes(
          c.website,
          "CENTER"
        )
      );
    }

    lines.push(
      this.lineBytes(
        "--------------------------------",
        "CENTER"
      )
    );

    // =========================================================
    // TICKETGEGEVENS
    // =========================================================

    lines.push(
      this.lineBytes(
        `Ticket-ID: #${t.id}`,
        "LEFT",
        true
      )
    );

    lines.push(
      this.lineBytes(
        `Datum: ${new Date(t.timestamp).toLocaleString("nl-NL")}`,
        "LEFT"
      )
    );

    if (t.salesmanName) {
      lines.push(
        this.lineBytes(
          `Bediend door: ${t.salesmanName}`,
          "LEFT"
        )
      );
    }

    lines.push(
      this.lineBytes(
        "--------------------------------",
        "CENTER"
      )
    );

    // =========================================================
    // ARTIKELEN
    // =========================================================

    // 58mm printers:
    // Left column ~20 chars
    // Right column ~10 chars

    for (const item of t.items) {
      const qty = Number((item as any).quantity || 0);
      const unitPrice = this.getItemUnitPrice(item);
      const lineTotal = Number.isFinite((item as any).grossTotal)
        ? Number((item as any).grossTotal)
        : unitPrice * qty;
      const vatRate = this.getItemVatRate(item);

      // Productnaam + lijntotaal
      const name = String((item as any).name || "").substring(0, 20).padEnd(20);
      const totalText = lineTotal.toFixed(2).padStart(12);
      lines.push(this.lineBytes(name + totalText, "LEFT"));

      // Aantal x stukprijs + BTW-tarief
      const detailLeft = `${qty} x EUR ${unitPrice.toFixed(2)}`.substring(0, 20).padEnd(20);
      const detailRight = `BTW ${vatRate}%`.padStart(12);
      lines.push(this.lineBytes(detailLeft + detailRight, "LEFT"));
    }

    // =========================================================
    // BTW-OVERZICHT
    // =========================================================

    const vatBreakdown = this.getVatBreakdown(t);

    if (vatBreakdown.length > 0) {
      lines.push(this.lineBytes("--------------------------------", "CENTER"));
      lines.push(this.lineBytes("BTW-OVERZICHT", "LEFT", true));
      lines.push(this.lineBytes("Tarief    Basis     BTW    Bruto", "LEFT"));

      for (const row of vatBreakdown) {
        const rate = `${row.vatRate}%`.padEnd(7);
        const net = row.net.toFixed(2).padStart(8);
        const vat = row.vat.toFixed(2).padStart(8);
        const gross = row.gross.toFixed(2).padStart(8);
        lines.push(this.lineBytes(`${rate}${net}${vat}${gross}`, "LEFT"));
      }
    }

    // =========================================================
    // TOTAAL
    // =========================================================

    lines.push(
      this.lineBytes(
        "--------------------------------",
        "CENTER"
      )
    );

    lines.push(
      this.lineBytes(
        `TOTAAL: EUR ${t.total.toFixed(2)}`,
        "RIGHT",
        true
      )
    );

    // =========================================================
    // BETAALMETHODE
    // =========================================================

    lines.push(
      this.lineBytes(
        `BETAALWIJZE: ${t.paymentMethod}`,
        "LEFT"
      )
    );

    lines.push(
      this.lineBytes(
        "--------------------------------",
        "CENTER"
      )
    );

    // =========================================================
    // VOET
    // =========================================================

    lines.push(
      this.lineBytes(
        c.footerMessage || "Bedankt!",
        "CENTER"
      )
    );

    await this.printJob(
      lines,
      {
        cut: false,
        extraFeedLines: 5
      }
    );
  }

  async printSessionReport(
    s: SalesSession,
    txs: Transaction[],
    c: CompanyDetails
  ) {
    const lines: Uint8Array[] = [];

    lines.push(
      this.lineBytes(
        "SHIFT RAPPORT",
        "CENTER",
        true
      )
    );

    lines.push(
      this.lineBytes(
        c.name || "Bedrijf",
        "CENTER"
      )
    );

    lines.push(
      this.lineBytes(
        "--------------------------------",
        "CENTER"
      )
    );

    lines.push(
      this.lineBytes(
        `Shift ID: ${s.id?.slice(-8) || "-"}`,
        "LEFT"
      )
    );

    lines.push(
      this.lineBytes(
        `Datum: ${new Date(s.startTime).toLocaleDateString("nl-NL")}`,
        "LEFT"
      )
    );

    lines.push(
      this.lineBytes(
        "--------------------------------",
        "CENTER"
      )
    );

    if (s.summary?.productSales) {
      lines.push(
        this.lineBytes(
          "PRODUCTEN:",
          "LEFT",
          true
        )
      );

      for (
        const [name, qty]
        of Object.entries(s.summary.productSales)
      ) {
        const left =
          String(name)
            .substring(0, 22)
            .padEnd(25);

        const right =
          (`x${qty}`)
            .padStart(7);

        lines.push(
          this.lineBytes(
            left + right,
            "LEFT"
          )
        );
      }

      lines.push(
        this.lineBytes(
          "--------------------------------",
          "CENTER"
        )
      );
    }

    if (s.summary) {
      lines.push(
        this.lineBytes(
          `Tickets:   ${s.summary.transactionCount}`,
          "LEFT"
        )
      );

      lines.push(
        this.lineBytes(
          `OMZET:     EUR ${s.summary.totalSales.toFixed(2)}`,
          "LEFT",
          true
        )
      );

      lines.push(
        this.lineBytes(
          `CONTANT:   EUR ${s.summary.cashTotal.toFixed(2)}`,
          "LEFT"
        )
      );

      lines.push(
        this.lineBytes(
          `KAART:     EUR ${s.summary.cardTotal.toFixed(2)}`,
          "LEFT"
        )
      );

      lines.push(this.lineBytes("--------------------------------", "CENTER"));
      lines.push(this.lineBytes("BTW-OVERZICHT", "LEFT", true));

      const vat0 = Number(s.summary.vat0Total || 0);
      const vat6 = Number((s.summary as any).vat6Total || 0);
      const vat21 = Number((s.summary as any).vat21Total ?? s.summary.vatHighTotal ?? 0);

      lines.push(this.lineBytes(`BTW 0%:    EUR ${vat0.toFixed(2)}`, "LEFT"));
      if (vat6 !== 0) lines.push(this.lineBytes(`BTW 6%:    EUR ${vat6.toFixed(2)}`, "LEFT"));
      if (vat21 !== 0) lines.push(this.lineBytes(`BTW 21%:   EUR ${vat21.toFixed(2)}`, "LEFT"));

      lines.push(
        this.lineBytes(
          "--------------------------------",
          "CENTER"
        )
      );

      lines.push(
        this.lineBytes(
          `Begin Kas: EUR ${s.startCash.toFixed(2)}`,
          "LEFT"
        )
      );

      if (s.endCash !== undefined) {
        lines.push(
          this.lineBytes(
            `Geteld:    EUR ${s.endCash.toFixed(2)}`,
            "LEFT"
          )
        );

        const diff =
          s.endCash -
          (s.expectedCash || 0);

        lines.push(
          this.lineBytes(
            `Verschil:  EUR ${diff.toFixed(2)}`,
            "LEFT",
            true
          )
        );
      }
    } else {
      lines.push(
        this.lineBytes(
          "Geen summary data.",
          "LEFT"
        )
      );
    }

    // If printer has a cutter, set cut:true.
    await this.printJob(
      lines,
      {
        cut: false,
        extraFeedLines: 6
      }
    );
  }

  /** Optional: cash drawer kick */
  async openDrawer() {
    await this.writeChunked(
      this.concat([
        this.COMMANDS.RESET,
        this.COMMANDS.DRAWER_KICK,
        new Uint8Array([0x0a, 0x0a])
      ])
    );
  }
}

export const btPrinterService =
  new BluetoothPrinterService();
