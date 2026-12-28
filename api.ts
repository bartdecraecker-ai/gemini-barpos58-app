import type {
  Product,
  Transaction,
  SalesSession,
  CompanyDetails,
  CloudConfig,
  PosVatPolicy
} from '../types.ts';

import { validVatPolicy } from './vat.ts';

export type AppMode = 'SHOP' | 'TOUR';

const SERVER_URL =
  'https://www.krauker.be/pos-data/api.php';

const cleanSyncId = (s: string) =>
  (s || '').trim();

const cloudConfigKey = (mode: AppMode) =>
  `barpos_cloud_config_${mode}`;

const vatPolicyKey = (mode: AppMode) =>
  `barpos_vat_policy_${mode}`;

const pendingSalesKey = (mode: AppMode) =>
  `barpos_pending_sales_${mode}`;

const DEBUG = true;

function log(...args: any[]) {
  if (DEBUG) console.debug('[api]', ...args);
}

function warn(...args: any[]) {
  console.warn('[api]', ...args);
}

function isProductArray(x: any): x is Product[] {
  return (
    Array.isArray(x) &&
    x.every(
      p =>
        p &&
        typeof p === 'object' &&
        typeof p.name === 'string'
    )
  );
}

function isCompany(x: any): x is CompanyDetails {
  return (
    !!x &&
    typeof x === 'object' &&
    typeof x.name === 'string'
  );
}

function getPendingSales(
  mode: AppMode
): Transaction[] {

  try {

    const raw = localStorage.getItem(
      pendingSalesKey(mode)
    );

    if (!raw) return [];

    const parsed = JSON.parse(raw);

    return Array.isArray(parsed)
      ? parsed
      : [];

  } catch {
    return [];
  }
}

function savePendingSales(
  mode: AppMode,
  sales: Transaction[]
) {

  if (!sales.length) {

    localStorage.removeItem(
      pendingSalesKey(mode)
    );

  } else {

    localStorage.setItem(
      pendingSalesKey(mode),
      JSON.stringify(sales)
    );
  }
}

// ----------------------------------------------------
// CENTRALE BTW-CONFIGURATIE
// ----------------------------------------------------

function unknownVatPolicy(): PosVatPolicy {
  return {
    version: 1,
    configuredRegime: 'unknown',
    effectiveDate: null,
    normalReady: false,
    preparationOnly: true,
    priceBasis: 'inclusive',
    profilesAvailable: false,
    profiles: {}
  };
}

function cachePolicy(
  mode: AppMode,
  raw: unknown
) {

  // Oudere serverrespons:
  // behoud de bestaande offline-cache.
  if (raw === undefined) return;

  const policy: PosVatPolicy =
    validVatPolicy(raw)
      ? raw
      : unknownVatPolicy();

  localStorage.setItem(
    vatPolicyKey(mode),
    JSON.stringify(policy)
  );
}

interface Delta {
  active_session?: SalesSession | null;
  transactions?: Transaction[];
  sessions?: SalesSession[];
  products?: Product[];
  company?: CompanyDetails;
  deleted_session_ids?: string[];
  deleted_product_ids?: string[];
  vatPolicy?: PosVatPolicy;
}

export const apiService = {

  // ----------------------------------------------------
  // ACTIEVE KASSAMODUS
  // ----------------------------------------------------

  getActiveMode(): AppMode | null {

    return (
      localStorage.getItem(
        'barpos_active_mode'
      ) as AppMode
    ) || null;
  },

  setActiveMode(mode: AppMode | null) {

    if (mode) {

      localStorage.setItem(
        'barpos_active_mode',
        mode
      );

    } else {

      localStorage.removeItem(
        'barpos_active_mode'
      );
    }
  },

  // ----------------------------------------------------
  // CLOUD-CONFIGURATIE
  // ----------------------------------------------------

  getCloudConfig(mode: AppMode | null = this.getActiveMode()): CloudConfig {

    if (!mode) {
      return {
        syncId: '',
        isAutoSync: false
      };
    }

    try {

      const raw = localStorage.getItem(
        cloudConfigKey(mode)
      );

      return raw
        ? JSON.parse(raw)
        : {
            syncId: '',
            isAutoSync: false
          };

    } catch {

      return {
        syncId: '',
        isAutoSync: false
      };
    }
  },

  setCloudConfig(config: CloudConfig, mode: AppMode | null = this.getActiveMode()) {

    if (!mode) {
      warn('setCloudConfig(): no active mode');
      return;
    }

    localStorage.setItem(
      cloudConfigKey(mode),
      JSON.stringify({
        ...config,
        syncId: cleanSyncId(config.syncId)
      })
    );
  },

  // ----------------------------------------------------
  // BTW-BELEID PER KASSAMODUS
  // ----------------------------------------------------

  getVatPolicy(): PosVatPolicy | null {

    const mode = this.getActiveMode();

    if (!mode) return null;

    try {

      const raw = localStorage.getItem(
        vatPolicyKey(mode)
      );

      if (!raw) return null;

      const p = JSON.parse(raw);

      return validVatPolicy(p)
        ? p
        : unknownVatPolicy();

    } catch {

      return unknownVatPolicy();
    }
  },

  // ----------------------------------------------------
  // LOCAL STORAGE
  // ----------------------------------------------------

  async get(key: string): Promise<any> {

    const mode = this.getActiveMode();

    if (!mode) return null;

    const storageKey =
      `barpos_${mode}_${key}`;

    const raw = localStorage.getItem(
      storageKey
    );

    if (!raw) return null;

    try {

      return JSON.parse(raw);

    } catch (e) {

      console.error(
        '[api] get(): JSON parse failed',
        {
          storageKey,
          e
        }
      );

      return null;
    }
  },

  async save(
    key: string,
    data: any
  ): Promise<void> {

    const mode = this.getActiveMode();

    if (!mode) return;

    localStorage.setItem(
      `barpos_${mode}_${key}`,
      JSON.stringify(data)
    );
  },

  // ----------------------------------------------------
  // CENTRALE SERVER SYNCHRONISATIE
  // ----------------------------------------------------

  async serverPullDelta(): Promise<Delta | null> {

    const mode = this.getActiveMode();

    if (!mode) return null;

    const config = this.getCloudConfig();

    const params = new URLSearchParams({
      action: 'get_delta',
      mode
    });

    if (config.syncId) {

      params.set(
        'syncId',
        cleanSyncId(config.syncId)
      );
    }

    try {

      const res = await fetch(
        `${SERVER_URL}?${params.toString()}`,
        {
          cache: 'no-store'
        }
      );

      const data = await res.json()
        .catch(() => null);

      if (
        !res.ok ||
        !data ||
        data.status === 'error'
      ) {

        warn(
          'serverPullDelta failed:',
          data?.message || `HTTP ${res.status}`
        );

        return null;
      }

      // Bewaar centrale BTW-configuratie apart
      // voor SHOP en TOUR.
      cachePolicy(
        mode,
        data.vatPolicy
      );

      return data;

    } catch (e) {

      warn(
        'serverPullDelta failed:',
        e
      );

      return null;
    }
  },

  async serverPushSale(
    transaction: Transaction
  ): Promise<boolean> {

    const mode = this.getActiveMode();

    if (!mode) return false;

    const config = this.getCloudConfig();

    try {

      const res = await fetch(
        `${SERVER_URL}?action=push_sale`,
        {
          method: 'POST',

          headers: {
            'Content-Type': 'application/json'
          },

          body: JSON.stringify({
            transaction,
            mode,
            syncId: cleanSyncId(config.syncId)
          })
        }
      );

      const data = await res.json()
        .catch(() => null);

      if (
        !res.ok ||
        !data ||
        data.status !== 'success'
      ) {

        warn(
          'serverPushSale failed:',
          data?.message || `HTTP ${res.status}`
        );

        return false;
      }

      return true;

    } catch (e) {

      warn(
        'serverPushSale failed:',
        e
      );

      return false;
    }
  },

  async serverPushSession(
    session: SalesSession | null
  ): Promise<boolean> {

    const mode = this.getActiveMode();

    if (!mode || !session) return false;

    const config = this.getCloudConfig();

    try {

      const res = await fetch(
        `${SERVER_URL}?action=push_session`,
        {
          method: 'POST',

          headers: {
            'Content-Type': 'application/json'
          },

          body: JSON.stringify({
            session,
            mode,
            syncId: cleanSyncId(config.syncId)
          })
        }
      );

      const data = await res.json()
        .catch(() => null);

      if (
        !res.ok ||
        !data ||
        data.status !== 'success'
      ) {

        warn(
          'serverPushSession failed:',
          data?.message || `HTTP ${res.status}`
        );

        return false;
      }

      return true;

    } catch (e) {

      warn(
        'serverPushSession failed:',
        e
      );

      return false;
    }
  },

  async pushToCloud(
    config: CloudConfig,
    products: Product[],
    company: CompanyDetails
  ): Promise<boolean> {

    const mode = this.getActiveMode();

    if (!mode || !config.syncId) {
      return false;
    }

    try {

      const payload = {
        products,
        company,
        timestamp: Date.now(),
        mode,
        syncId: cleanSyncId(config.syncId)
      };

      const res = await fetch(
        `${SERVER_URL}?action=push_config`,
        {
          method: 'POST',

          headers: {
            'Content-Type': 'application/json'
          },

          body: JSON.stringify(payload)
        }
      );

      const data = await res.json()
        .catch(() => null);

      if (
        res.ok &&
        data?.status === 'success'
      ) {

        // Een antwoord dat laat terugkomt mag nooit de andere modus of een
        // intussen gewijzigde synchronisatiecode overschrijven.
        const stored = this.getCloudConfig(mode);
        if (cleanSyncId(stored.syncId) === cleanSyncId(config.syncId)) {
          this.setCloudConfig({ ...stored, lastSync: Date.now() }, mode);
        }

        return true;
      }

      warn(
        'pushToCloud rejected:',
        data || res.status
      );

      return false;

    } catch (e) {

      console.error(
        '[api] Push to cloud failed',
        e
      );

      return false;
    }
  },

  async pullFromCloud(
    config: CloudConfig
  ): Promise<{
    products: Product[];
    company: CompanyDetails;
  } | null> {

    const mode = this.getActiveMode();

    if (!mode || !config.syncId) {
      return null;
    }

    const delta = await this.serverPullDelta();

    if (
      delta &&
      delta.products &&
      delta.company
    ) {

      const stored = this.getCloudConfig(mode);
      if (cleanSyncId(stored.syncId) === cleanSyncId(config.syncId)) {
        this.setCloudConfig({ ...stored, lastSync: Date.now() }, mode);
      }

      return {
        products: delta.products,
        company: delta.company
      };
    }

    return null;
  },

  // ----------------------------------------------------
  // STANDAARDGEGEVENS
  // ----------------------------------------------------

  async resetToDefaults(): Promise<{
    products: Product[];
    company: CompanyDetails;
  } | null> {

    const mode = this.getActiveMode();

    if (!mode) return null;

    try {

      const prodFile =
        mode === 'TOUR'
          ? '/data/products_tour.json'
          : '/data/products_shop.json';

      const compFile =
        mode === 'TOUR'
          ? '/data/company_tour.json'
          : '/data/company_shop.json';

      const [pResp, cResp] = await Promise.all([

        fetch(prodFile, {
          cache: 'no-store'
        }),

        fetch(compFile, {
          cache: 'no-store'
        })
      ]);

      if (!pResp.ok || !cResp.ok) {
        return null;
      }

      const products = await pResp.json();

      const company = await cResp.json();

      if (
        !isProductArray(products) ||
        !isCompany(company)
      ) {
        return null;
      }

      await this.saveProducts(products);

      await this.saveCompany(company);

      return {
        products,
        company
      };

    } catch (e) {

      console.error(
        '[api] Reset to defaults failed',
        e
      );

      return null;
    }
  },

  async hydrateInitialData() {

    const mode = this.getActiveMode();

    if (!mode) return;

    const existingProducts =
      localStorage.getItem(
        `barpos_${mode}_products`
      );

    const existingCompany =
      localStorage.getItem(
        `barpos_${mode}_company`
      );

    if (
      !existingProducts ||
      !existingCompany
    ) {

      await this.resetToDefaults();
    }
  },

  // ----------------------------------------------------
  // PRODUCTEN
  // ----------------------------------------------------

  async getProducts(): Promise<Product[]> {

    return (
      await this.get('products')
    ) || [];
  },

  async saveProducts(p: Product[]) {

    await this.save('products', p);
  },

  // ----------------------------------------------------
  // TRANSACTIES
  // ----------------------------------------------------

  async getTransactions(): Promise<Transaction[]> {

    return (
      await this.get('transactions')
    ) || [];
  },

  async saveTransactions(t: Transaction[]) {

    await this.save('transactions', t);
  },

  // ----------------------------------------------------
  // VERKOOPSESSIES
  // ----------------------------------------------------

  async getSessions(): Promise<SalesSession[]> {

    return (
      await this.get('sessions')
    ) || [];
  },

  async saveSessions(s: SalesSession[]) {

    await this.save('sessions', s);
  },

  // ----------------------------------------------------
  // BEDRIJFSGEGEVENS
  // ----------------------------------------------------

  async getCompany(): Promise<CompanyDetails | null> {

    return await this.get('company');
  },

  async saveCompany(c: CompanyDetails) {

    await this.save('company', c);
  }
};
