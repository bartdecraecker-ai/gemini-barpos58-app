import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  ShoppingBag, Trash2, Banknote, BarChart3, Settings, Plus, Minus, X, 
  CheckCircle, PlayCircle, Lock, Loader2, User, ChevronDown, 
  Printer, Bluetooth, Store, MapPin, Delete, Calendar, AlertCircle, 
  LogOut, RefreshCcw, Building2, Save, Edit2, Globe, Cloud, PlusCircle, CreditCard, Download, Link as LinkIcon, Wifi, WifiOff,
  UserPlus, UserMinus, Receipt as ReceiptIcon, Package, RotateCcw, Share
} from 'lucide-react';
import { PaymentMethod, CloudConfig } from './types.ts';
import type { Product, CartItem, Transaction, CompanyDetails, SalesSession, DailySummary, PosVatPolicy } from './types.ts';
import { calculateCart, normalizeVatRate, regimeForSales, lineKind, vatLabel, summarizeFiscal } from './services/vat.ts';
import { DEFAULT_COMPANY, INITIAL_PRODUCTS, AVAILABLE_COLORS } from './constants.ts';
import { Receipt } from './components/Receipt.tsx';
import { apiService } from './services/api.ts';
import type { AppMode } from './services/api.ts';
import { btPrinterService } from './services/bluetoothPrinter.ts';

type ManagedProduct = Product & {
  active?: boolean;
  trackStock?: boolean;
  lowStockThreshold?: number;
  sortOrder?: number;
};

const productIsActive = (product: ManagedProduct) => product.active !== false;
const productTracksStock = (product: ManagedProduct) => product.trackStock !== false;

const normalizeProduct = (product: Product, index = 0): ManagedProduct => ({
  ...product,
  vatRate: normalizeVatRate((product as any).vatRate),
  active: (product as any).active !== false,
  trackStock: (product as any).trackStock !== false,
  stock: Number.isFinite(Number((product as any).stock)) ? Number((product as any).stock) : 0,
  lowStockThreshold: Number.isFinite(Number((product as any).lowStockThreshold))
    ? Number((product as any).lowStockThreshold)
    : 24,
  sortOrder: Number.isFinite(Number((product as any).sortOrder))
    ? Number((product as any).sortOrder)
    : index,
});

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [activeMode, setActiveMode] = useState<AppMode | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [loginError, setLoginError] = useState(false);

  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [vatPolicy, setVatPolicy] = useState<PosVatPolicy | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [sessions, setSessions] = useState<SalesSession[]>([]);
  const [company, setCompany] = useState<CompanyDetails>(DEFAULT_COMPANY);

  // Cloud Sync State
  const [cloudConfig, setCloudConfig] = useState<CloudConfig>({ syncId: '', isAutoSync: false });
  const [syncIdDraft, setSyncIdDraft] = useState('');
  const [syncStatus, setSyncStatus] = useState<'IDLE' | 'SYNCING' | 'SUCCESS' | 'ERROR'>('IDLE');

  const [activeTab, setActiveTab] = useState<'POS' | 'REPORTS' | 'SETTINGS'>('POS');
  const [isInitialLoading, setIsInitialLoading] = useState(false);
  const [btConnected, setBtConnected] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [previewTransaction, setPreviewTransaction] = useState<Transaction | null>(null);
  const [previewSession, setPreviewSession] = useState<SalesSession | null>(null);
  const [showSalesmanSelection, setShowSalesmanSelection] = useState(false);
  const [currentSession, setCurrentSession] = useState<SalesSession | null>(null);
  const [startFloatAmount, setStartFloatAmount] = useState<string>('0');

  const [isClosingSession, setIsClosingSession] = useState(false);
  const [isPendingCardConfirmation, setIsPendingCardConfirmation] = useState(false);
  const [endCashInput, setEndCashInput] = useState('');
  const [editingProduct, setEditingProduct] = useState<ManagedProduct | null>(null);
  const [newStaffName, setNewStaffName] = useState('');

  // Refs voor stabiele multi-device synchronisatie zonder stale interval-state.
  const currentSessionRef = useRef<SalesSession | null>(null);
  const transactionsRef = useRef<Transaction[]>([]);
  const sessionsRef = useRef<SalesSession[]>([]);
  const syncInProgressRef = useRef(false);
  const lastServerSessionIdRef = useRef<string | null>(null);

  useEffect(() => {
    currentSessionRef.current = currentSession;
    transactionsRef.current = transactions;
    sessionsRef.current = sessions;
  }, [currentSession, transactions, sessions]);

  const themeBg = activeMode === 'SHOP' ? 'bg-amber-500' : 'bg-indigo-500';
  const themeAccent = activeMode === 'SHOP' ? 'text-amber-500' : 'text-indigo-500';

  useEffect(() => {
    setActiveMode(null);

    const interval = setInterval(() => {
      setBtConnected(btPrinterService.isConnected());
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  // De React-configuratie hoort altijd bij de gekozen kassamodus. Lees hem
  // voordat de login en de auto-sync van die modus kunnen starten.
  const selectMode = (mode: AppMode) => {
    apiService.setActiveMode(mode);
    const config = apiService.getCloudConfig();
    setCloudConfig(config);
    setSyncIdDraft(config.syncId || '');
    setSyncStatus('IDLE');
    setIsInitialLoading(true);
    setActiveTab('POS');
    setVatPolicy(apiService.getVatPolicy());
    setActiveMode(mode);
  };

  const leaveMode = () => {
    apiService.setActiveMode(null);
    setIsAuthenticated(false);
    setActiveMode(null);
    setCloudConfig({ syncId: '', isAutoSync: false });
    setSyncIdDraft('');
    setSyncStatus('IDLE');
    setPinInput('');
  };

  const saveSyncId = () => {
    const syncId = syncIdDraft.trim();
    if (!activeMode || apiService.getActiveMode() !== activeMode || !syncId) return;
    // Eerst de code volledig bewaren; niet synchroniseren tijdens het typen.
    // Na een nieuwe code eerst ophalen, zodat een oude productlijst niet
    // meteen naar de server wordt gepusht.
    const next = { ...cloudConfig, syncId, isAutoSync: false };
    apiService.setCloudConfig(next);
    setCloudConfig(next);
    setSyncStatus('IDLE');
  };

  const handlePinDigit = (digit: string) => {
    if (pinInput.length < 4) {
      const newVal = pinInput + digit;
      setPinInput(newVal);
      if (newVal.length === 4) {
        if (newVal === (company.masterPassword || '1984')) {
          setIsAuthenticated(true);
          setPinInput('');
        } else {
          setLoginError(true);
          setTimeout(() => {
            setLoginError(false);
            setPinInput('');
          }, 400);
        }
      }
    }
  };

  const loadContextData = async () => {
    if (!activeMode) return;
    setVatPolicy(apiService.getVatPolicy());
    setIsInitialLoading(true);

    try {
      await apiService.hydrateInitialData();

      const [p, t, c, s] = await Promise.all([
        apiService.getProducts(),
        apiService.getTransactions(),
        apiService.getCompany(),
        apiService.getSessions(),
      ]);

      setProducts((p && p.length > 0 ? p : INITIAL_PRODUCTS).map((product, index) => normalizeProduct(product, index)));
      setTransactions(t || []);
      setSessions(s || []);
      setCompany(c || DEFAULT_COMPANY);

      const openS = s?.find(sess => sess.status === 'OPEN');
      setCurrentSession(openS || null);
    } catch (err) {
      console.error("Data Load Error:", err);
    } finally {
      setIsInitialLoading(false);
    }
  };

  useEffect(() => { loadContextData(); }, [activeMode]);

  useEffect(() => {
    if (isAuthenticated && activeMode && apiService.getActiveMode() === activeMode && !isInitialLoading && (products.length > 0 || company.name)) {
      apiService.saveProducts(products);
      apiService.saveCompany(company);
      apiService.saveTransactions(transactions);
      apiService.saveSessions(sessions);
      apiService.setCloudConfig(cloudConfig);

      if (cloudConfig.isAutoSync && cloudConfig.syncId && syncStatus === 'IDLE') {
        performSync('PUSH');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, company, transactions, sessions, cloudConfig, isAuthenticated, activeMode, isInitialLoading]);

  const performSync = async (type: 'PUSH' | 'PULL') => {
    if (!cloudConfig.syncId || !activeMode || apiService.getActiveMode() !== activeMode) return;
    setSyncStatus('SYNCING');

    try {
      if (type === 'PUSH') {
        const success = await apiService.pushToCloud(cloudConfig, products, company);
        if (apiService.getActiveMode() !== activeMode) return;
        setSyncStatus(success ? 'SUCCESS' : 'ERROR');
      } else {
        const data = await apiService.pullFromCloud(cloudConfig);
        if (apiService.getActiveMode() !== activeMode) return;
        setVatPolicy(apiService.getVatPolicy());
        if (data) {
          setProducts((data.products || []).map((product: Product, index: number) => normalizeProduct(product, index)));
          setCompany(data.company);
          setSyncStatus('SUCCESS');
        } else {
          setSyncStatus('ERROR');
        }
      }
    } catch (e) {
      if (apiService.getActiveMode() !== activeMode) return;
      setSyncStatus('ERROR');
    }

    setTimeout(() => { if (apiService.getActiveMode() === activeMode) setSyncStatus('IDLE'); }, 3000);
  };

  const handleResetToDefaults = async () => {
    if (!confirm("Weet u zeker dat u de standaardgegevens voor deze modus wilt laden? Lokale aanpassingen gaan verloren.")) return;
    setIsInitialLoading(true);
    const data = await apiService.resetToDefaults();
    if (data) {
      setProducts(data.products.map((product: Product, index: number) => normalizeProduct(product, index)));
      setCompany(data.company);
      setSyncStatus('SUCCESS');
      setTimeout(() => setSyncStatus('IDLE'), 2000);
    }
    setIsInitialLoading(false);
  };

  const exportData = (type: 'PRODUCTS' | 'COMPANY') => {
    const data = type === 'PRODUCTS' ? products : company;
    const fileName = type === 'PRODUCTS'
      ? `products_${activeMode?.toLowerCase()}.json`
      : `company_${activeMode?.toLowerCase()}.json`;

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleBtDisconnect = async () => {
    try {
      await btPrinterService.disconnect();
    } catch (e) {
      console.warn("BT disconnect error", e);
    } finally {
      setBtConnected(false);
    }
  };

  const deleteProduct = async (product: ManagedProduct) => {
    if (!activeMode) return;

    const ok = confirm(`Product "${product.name}" verwijderen?\n\nDit product wordt ook op andere toestellen uit ${activeMode} verwijderd.`);
    if (!ok) return;

    try {
      const cfg = apiService.getCloudConfig();
      const res = await fetch(
        `https://www.krauker.be/pos-data/api.php?action=delete_product&_=${Date.now()}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({
            productId: product.id,
            mode: activeMode,
            syncId: cfg?.syncId || '',
          }),
        }
      );

      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.status !== 'success') {
        alert(
          `Product kon niet centraal verwijderd worden.\n\n` +
          `HTTP: ${res.status}\n` +
          `Melding: ${data?.message || 'Geen geldige serverrespons'}`
        );
        return;
      }

      // Meteen lokaal verwijderen én expliciet in localStorage bewaren,
      // zodat een onmiddellijke refresh het artikel niet terugbrengt.
      const nextProducts = products.filter(x => x.id !== product.id);
      setProducts(nextProducts);
      await apiService.saveProducts(nextProducts);

      // Ook uit een eventueel open winkelmandje verwijderen.
      setCart(prev => prev.filter(item => item.id !== product.id));
    } catch (e: any) {
      console.error('Delete product error:', e);
      alert(`Product verwijderen gaf een technische fout:\n\n${e?.message || String(e)}`);
    }
  };

  const deleteSessionFromHistory = async (sessionId: string) => {
    const sess = sessions.find(x => x.id === sessionId);
    if (!sess || !activeMode) return;

    const ok = confirm(
      `Shift verwijderen?\n\nID: ${sess.id.slice(-8)}\nDatum: ${
        sess.endTime ? new Date(sess.endTime).toLocaleDateString('nl-NL') : ''
      }\n\nLet op: bijhorende tickets worden verwijderd op alle toestellen. De voorraad van verkochte artikelen wordt teruggeboekt. Gebruik dit alleen voor foutieve of testshifts.`
    );
    if (!ok) return;

    try {
      // Rechtstreeks naar de centrale API, zodat deze functie niet afhankelijk is
      // van een mogelijk oudere services/api.ts in de browserbundel.
      const cfg = apiService.getCloudConfig();
      const res = await fetch(
        `https://www.krauker.be/pos-data/api.php?action=delete_session&_=${Date.now()}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({
            sessionId,
            mode: activeMode,
            syncId: cfg?.syncId || '',
          }),
        }
      );

      const data = await res.json().catch(() => null);

      if (!res.ok || !data || data.status !== 'success') {
        alert(
          `Shift kon niet centraal verwijderd worden.\n\n` +
          `HTTP: ${res.status}\n` +
          `Melding: ${data?.message || 'Geen geldige serverrespons'}`
        );
        return;
      }

      // Neem de gecorrigeerde centrale voorraad meteen over. Daardoor
      // hoeft de gebruiker niet te wachten op de volgende periodieke sync.
      if (Array.isArray(data.products)) {
        setProducts(data.products.map((product: Product, index: number) => normalizeProduct(product, index)));
      }
      // Meteen lokaal verwijderen.
      setSessions(prev => prev.filter(s => s.id !== sessionId));
      setTransactions(prev => prev.filter(t => t.sessionId !== sessionId));
      if (previewSession?.id === sessionId) setPreviewSession(null);

      // Server onmiddellijk opnieuw controleren.
      const verify = await fetch(
        `https://www.krauker.be/pos-data/api.php?action=get_delta&mode=${encodeURIComponent(activeMode)}&syncId=${encodeURIComponent(cfg?.syncId || '')}&_=${Date.now()}`,
        { cache: 'no-store' }
      );
      const delta = await verify.json().catch(() => null);

      if (!verify.ok || !delta || delta.status !== 'success') {
        alert(
          `Shift is verwijderd, maar controle van de historiek mislukte.\n\n` +
          `HTTP: ${verify.status}\n` +
          `Melding: ${delta?.message || 'Geen geldige serverrespons'}`
        );
        return;
      }

      const serverSessions = Array.isArray(delta.sessions) ? delta.sessions as SalesSession[] : [];
      const stillExists = serverSessions.some(s => s.id === sessionId);

      if (stillExists) {
        alert(
          `De server meldt "success", maar shift ${sessionId.slice(-8)} staat nog steeds in get_delta.\n\n` +
          `Dit wijst op een server-side opslagprobleem in api.php/orders.json/deleted_sessions.json.`
        );
        // Laat serverhistoriek zien zodat we geen schijnbare lokale delete tonen.
        setSessions(prev => reconcileSessionsFromServer(prev, serverSessions, Array.isArray(delta.deleted_session_ids) ? delta.deleted_session_ids : []));
        return;
      }

      // Definitief reconciliëren met centrale waarheid.
      setSessions(prev => reconcileSessionsFromServer(prev, serverSessions, Array.isArray(delta.deleted_session_ids) ? delta.deleted_session_ids : []));
      if (Array.isArray(delta.products)) {
        setProducts(delta.products.map((product: Product, index: number) => normalizeProduct(product, index)));
      }
      const correction = data.stock_restoration;
      if (correction) {
        const lines = (correction.restored || []).map((r: any) => `${r.name}: +${r.quantity} (stock ${r.stockAfter})`);
        const skipped = (correction.skipped || []).map((r: any) => `${r.name}: ${r.quantity}`);
        alert(`Shift verwijderd.\n\n${lines.length ? 'Voorraad teruggeboekt:\n' + lines.join('\n') : 'Geen voorraad teruggeboekt.'}${skipped.length ? '\n\nNiet teruggeboekt (product ontbreekt):\n' + skipped.join('\n') : ''}${correction.historical_lines ? '\n\nOude tickets: controleer de teruggeboekte aantallen.' : ''}`);
      }
    } catch (e: any) {
      console.error('Delete shift error:', e);
      alert(
        `Shift verwijderen gaf een technische fout:\n\n${e?.message || String(e)}`
      );
    }
  };

  const salesRegime = regimeForSales(vatPolicy);
  const totals = useMemo(() => calculateCart(cart, salesRegime, vatPolicy), [cart, salesRegime, vatPolicy]);
  const cartVatLabel = (item:CartItem) => {const f=lineKind(item,salesRegime,vatPolicy);return f.pending?'Tarief onbekend':vatLabel(f.kind,f.rate);};

  const initiatePayment = (method: PaymentMethod) => {
    if (!currentSession || cart.length === 0) return;
    if (!salesRegime || totals.errors.length) { alert(totals.errors.join('\n')||'BTW-regeling nog niet vrijgegeven.'); return; }
    if (!company.sellerName) {
      setShowSalesmanSelection(true);
      return;
    }

    // Bij kaartbetaling eerst bevestigen dat de terminalbetaling gelukt is.
    // Tot dan wordt er nog geen ticket opgeslagen, gesynchroniseerd,
    // afgedrukt of van de stock afgetrokken.
    if (method === PaymentMethod.CARD) {
      setIsPendingCardConfirmation(true);
      return;
    }

    // Contante betaling mag meteen worden afgehandeld.
    finalizePayment(method);
  };

  const applyStockReduction = (items: CartItem[]) => {
    const now = Date.now();
    setProducts(prev =>
      prev.map(product => {
        if (!productTracksStock(product)) return product;

        const soldQty = items
          .filter(item => item.id === product.id)
          .reduce((sum, item) => sum + Number(item.quantity || 0), 0);

        if (soldQty <= 0) return product;

        const currentStock = Number.isFinite(Number(product.stock)) ? Number(product.stock) : 0;
        return {
          ...product,
          stock: Math.max(0, currentStock - soldQty),
          updatedAt: now,
        };
      })
    );
  };

  const adjustProductStock = (productId: string, delta: number) => {
    setProducts(prev => prev.map(product => {
      if (product.id !== productId || !productTracksStock(product)) return product;
      const current = Number.isFinite(Number(product.stock)) ? Number(product.stock) : 0;
      return {
        ...product,
        stock: Math.max(0, current + delta),
        updatedAt: Date.now(),
      };
    }));
  };

  const addProductToCart = (product: ManagedProduct) => {
    if (!productIsActive(product)) return;

    const existing = cart.find(item => item.id === product.id);
    const nextQty = (existing?.quantity || 0) + 1;
    const stock = Number(product.stock || 0);

    if (productTracksStock(product) && nextQty > stock) {
      alert(`Onvoldoende voorraad voor ${product.name}. Beschikbaar: ${stock}.`);
      return;
    }

    if (existing) {
      setCart(cart.map(item => item.id === product.id ? { ...item, quantity: nextQty } : item));
    } else {
      setCart([...cart, { ...product, vatRate: normalizeVatRate(product.vatRate), quantity: 1 } as CartItem]);
    }
  };
    
  const mergeByIdNewest = <T extends { id: string; updatedAt?: number }>(local: T[], incoming: T[]) => {
    const map = new Map<string, T>();
    for (const x of local) map.set(x.id, x);
    for (const x of incoming) {
      const prev = map.get(x.id);
      const a = prev?.updatedAt || 0;
      const b = x?.updatedAt || 0;
      if (!prev || b >= a) map.set(x.id, x);
    }
    return Array.from(map.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  };

  const pendingOpenKey = () => `barpos_pending_open_${activeMode || 'NONE'}`;
  const pendingCloseKey = () => `barpos_pending_close_${activeMode || 'NONE'}`;

  // Behoud oudere lokale historiek, maar respecteer expliciete server-deletes.
  // Sommige oude shifts bestonden alleen lokaal en stonden nooit in orders.json.
  const reconcileSessionsFromServer = (
    local: SalesSession[],
    incoming: SalesSession[],
    deletedSessionIds: string[] = []
  ) => {
    const deleted = new Set(deletedSessionIds);

    const localFiltered = local.filter(s => !deleted.has(s.id));
    const incomingFiltered = incoming.filter(s => !deleted.has(s.id));

    return mergeByIdNewest(localFiltered, incomingFiltered);
  };

  const syncCentralShift = async () => {
    if (!activeMode || !isAuthenticated || syncInProgressRef.current) return;

    syncInProgressRef.current = true;
    try {
      const delta = await apiService.serverPullDelta();
      if (apiService.getActiveMode() !== activeMode) return;
      setVatPolicy(apiService.getVatPolicy());
      if (!delta) return;

      const remoteSession = delta.active_session || null;
      const remoteTransactions = (delta.transactions || []) as Transaction[];

      const deletedProductIds = new Set<string>(
        Array.isArray((delta as any).deleted_product_ids)
          ? ((delta as any).deleted_product_ids as string[])
          : []
      );

      if (delta.products?.length || deletedProductIds.size > 0) {
        setProducts(prev => {
          const localFiltered = prev.filter(product => !deletedProductIds.has(product.id));
          const incomingFiltered = (delta.products || [])
            .filter((product: Product) => !deletedProductIds.has(product.id))
            .map((product: Product, index: number) => normalizeProduct(product, index));

          return mergeByIdNewest(localFiltered, incomingFiltered);
        });
      }
      if (delta.company) {
        setCompany(delta.company as CompanyDetails);
      }

      if (remoteSession) {
        const pendingCloseId = localStorage.getItem(pendingCloseKey());
        const localClosed = pendingCloseId === remoteSession.id
          ? sessionsRef.current.find(s => s.id === pendingCloseId && s.status === 'CLOSED') : undefined;
        if (localClosed) {
          // Verzend eventueel ontbrekende tickets vóór de sluiting. Een
          // bevestigde sale is idempotent op de server.
          const remoteIds = new Set(remoteTransactions.map(t => t.id));
          for (const tx of transactionsRef.current.filter(t => t.sessionId === remoteSession.id && !remoteIds.has(t.id))) {
            if (apiService.getActiveMode() !== activeMode || !(await apiService.serverPushSale(tx))) return;
          }
          if (apiService.getActiveMode() !== activeMode) return;
          const closeOk = await apiService.serverPushSession(localClosed);
          if (apiService.getActiveMode() !== activeMode) return;
          if (closeOk) {
            localStorage.removeItem(pendingCloseKey());
            localStorage.removeItem(pendingOpenKey());
            lastServerSessionIdRef.current = null;
            setCurrentSession(null);
          }
          return;
        }
      }

      // Synchroniseer ook altijd de volledige shift-historiek.
      // Dit moet buiten de 'remoteSession'-controle staan, want zodra een
      // shift gesloten is, is active_session = null terwijl delta.sessions
      // net de gesloten shift(s) bevat.
      if (Array.isArray(delta.sessions)) {
        setSessions(prev => reconcileSessionsFromServer(prev, delta.sessions as SalesSession[], Array.isArray(delta.deleted_session_ids) ? delta.deleted_session_ids : []));
      }
      if (Array.isArray(delta.deleted_session_ids)) {
        const deleted = new Set(delta.deleted_session_ids);
        setTransactions(prev => prev.filter(t => !deleted.has(t.sessionId)));
      }

      if (remoteSession) {
        lastServerSessionIdRef.current = remoteSession.id;

        setCurrentSession(prev => {
          if (!prev || prev.id !== remoteSession.id) return remoteSession;
          return (remoteSession.updatedAt || 0) >= (prev.updatedAt || 0) ? remoteSession : prev;
        });

        setSessions(prev => mergeByIdNewest(prev, [remoteSession]));
        if (remoteTransactions.length) {
          setTransactions(prev => mergeByIdNewest(prev, remoteTransactions));
        }

        // Een lokaal geopende shift die intussen door de server is bevestigd.
        if (localStorage.getItem(pendingOpenKey()) === remoteSession.id) {
          localStorage.removeItem(pendingOpenKey());
        }

        // Push alleen lokale tickets van de centrale actieve shift die de server nog niet kent.
        const remoteIds = new Set(remoteTransactions.map(t => t.id));
        const pendingSales = transactionsRef.current.filter(
          t => t.sessionId === remoteSession.id && !remoteIds.has(t.id)
        );

        for (const tx of pendingSales) {
          await apiService.serverPushSale(tx);
        }
      } else {
        const localSession = currentSessionRef.current;
        const pendingOpenId = localStorage.getItem(pendingOpenKey());
        const pendingCloseId = localStorage.getItem(pendingCloseKey());

        // Alleen een expliciet als "offline geopend" gemarkeerde shift opnieuw openen.
        if (localSession && pendingOpenId === localSession.id) {
          const openOk = await apiService.serverPushSession(localSession);
          if (openOk) {
            localStorage.removeItem(pendingOpenKey());
            lastServerSessionIdRef.current = localSession.id;
          }
        } else if (
          localSession &&
          lastServerSessionIdRef.current === localSession.id
        ) {
          // Deze shift stond eerder centraal open en is nu op een ander toestel gesloten.
          setCurrentSession(null);
          setSessions(prev =>
            prev.filter(s => !(s.id === localSession.id && s.status === 'OPEN'))
          );
          lastServerSessionIdRef.current = null;
        }

        // Geen actieve shift betekent nog niet dat de sluiting gelukt is.
        // Houd de markering vast tot dezelfde shift centraal CLOSED staat.
        if (pendingCloseId && delta.sessions?.some(s => s.id === pendingCloseId && s.status === 'CLOSED')) {
          localStorage.removeItem(pendingCloseKey());
        }
      }
    } catch (e) {
      console.warn('Central shift sync failed', e);
    } finally {
      syncInProgressRef.current = false;
    }
  };

  useEffect(() => {
    if (!activeMode || !isAuthenticated || isInitialLoading) return;

    // Meteen één keer synchroniseren en daarna om de 10 seconden.
    syncCentralShift();
    const interval = window.setInterval(syncCentralShift, 10000);

    return () => window.clearInterval(interval);
    // syncCentralShift gebruikt refs voor de actuele transacties/sessies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode, isAuthenticated, isInitialLoading]);

  const finalizePayment = async (method: PaymentMethod) => {
    setIsPendingCardConfirmation(false);
    if (!currentSession || !cart.length || !salesRegime || totals.errors.length) {
      alert(totals.errors.join('\n')||'Geen geldige verkoop. Controleer een eventuele terminalbetaling.');
      return;
    }
    const now = Date.now();
    const tx: Transaction = {
      id: `TX-${now}`,
      sessionId: currentSession!.id,
      timestamp: now,
      dateStr: new Date(now).toLocaleDateString('nl-NL'),
      // Leg het werkelijk lokaal afgetrokken aantal vast voor een latere
      // terugboeking, ook als voorraadopvolging intussen veranderd is.
      items: totals.items.map(item => {
        const product = products.find(p => p.id === item.productId);
        const stock = product && Number.isFinite(Number(product.stock)) ? Math.max(0, Number(product.stock)) : 0;
        return {
          ...item,
          stockDeducted: product && productTracksStock(product) ? Math.min(stock, item.quantity) : 0,
        };
      }),
      vatRegime: salesRegime,
      depositTotal: totals.depositTotal,
      exemptTotal: totals.exemptTotal,
      subtotal: totals.sub,
      vat0: totals.v0,
      vatHigh: totals.vHigh,
      vat6: totals.v6,
      vat12: totals.v12,
      vat21: totals.vHigh,
      vatTotal: totals.vatTotal,
      vatBreakdown: totals.rows,
      total: totals.total,
      paymentMethod: method,
      salesmanName: company.sellerName,
      updatedAt: now
    };

    applyStockReduction(cart);

    setTransactions(prev => [tx, ...prev]);
    setCart([]);
    setShowSuccess(true);

    try {
      const pushed = await apiService.serverPushSale(tx);
      if (!pushed) {
        console.warn("Ticket lokaal bewaard; server sync wordt later opnieuw geprobeerd:", tx.id);
      }

      const delta = await apiService.serverPullDelta();
      if(apiService.getActiveMode()===activeMode)setVatPolicy(apiService.getVatPolicy());

      const deletedProductIds = new Set<string>(
        Array.isArray((delta as any)?.deleted_product_ids)
          ? ((delta as any).deleted_product_ids as string[])
          : []
      );

      if (delta?.products?.length || deletedProductIds.size > 0) {
        setProducts(prev => {
          const localFiltered = prev.filter(product => !deletedProductIds.has(product.id));
          const incomingFiltered = (delta?.products || [])
            .filter((product: Product) => !deletedProductIds.has(product.id))
            .map((product: Product, index: number) => normalizeProduct(product, index));

          return mergeByIdNewest(localFiltered, incomingFiltered);
        });
      }
      if (delta?.transactions?.length) {
        setTransactions(prev => mergeByIdNewest(prev, delta.transactions as any));
      }
      if (Array.isArray(delta?.sessions)) {
        setSessions(prev => reconcileSessionsFromServer(prev, delta.sessions as SalesSession[], Array.isArray(delta.deleted_session_ids) ? delta.deleted_session_ids : []));
      }
      if (delta?.company) {
        setCompany(delta.company as any);
      }
    } catch (e) {
      console.warn("Server sale sync/pull failed", e);
    }

    setTimeout(() => {
      setShowSuccess(false);
      setPreviewTransaction(tx);
    }, 1000);
  };

  const closeSession = (counted: number) => {
    if (!currentSession) return;

    const sessionTx = transactions.filter(t => t.sessionId === currentSession.id);

    const totalSales = sessionTx.reduce((s, t) => s + (t.total || 0), 0);
    const cashTotal  = sessionTx.filter(t => t.paymentMethod === PaymentMethod.CASH).reduce((s, t) => s + (t.total || 0), 0);
    const cardTotal  = sessionTx.filter(t => t.paymentMethod === PaymentMethod.CARD).reduce((s, t) => s + (t.total || 0), 0);

    const prodCounts: Record<string, number> = {};
    sessionTx.forEach(t => {
      (t.items || []).forEach(i => {
        const name = i?.name || 'Onbekend';
        const qty = Number(i?.quantity || 0);
        prodCounts[name] = (prodCounts[name] || 0) + qty;
      });
    });

    const summary: DailySummary = {
      totalSales,
      transactionCount: sessionTx.length,
      cashTotal,
      cardTotal,
      vat0Total: sessionTx.reduce((s, t) => s + (t.vat0 || 0), 0),
      vatHighTotal: sessionTx.reduce((s, t) => s + (t.vatHigh || 0), 0),
      ...({
        vat6Total: sessionTx.reduce((sum, t) => sum + Number((t as any).vat6 || 0), 0),
        vat21Total: sessionTx.reduce((sum, t) => sum + Number((t as any).vat21 ?? t.vatHigh ?? 0), 0),
        vat12Total: sessionTx.reduce((sum,t)=>sum+Number(t.vat12||0),0),
      } as any),
      productSales: prodCounts,
      ...summarizeFiscal(sessionTx),
    };

    const closed: SalesSession = {
      ...currentSession,
      status: 'CLOSED',
      endTime: Date.now(),
      endCash: counted,
      expectedCash: (currentSession.startCash || 0) + cashTotal,
      summary,
      updatedAt: Date.now(),
    };

    setSessions(prev => [closed, ...prev.filter(s => s.id !== currentSession.id)]);
    setPreviewSession(closed);
    setCurrentSession(null);
    setIsClosingSession(false);
    setActiveTab('REPORTS');

    localStorage.setItem(pendingCloseKey(), closed.id);
    (async () => {
      try {
        // Schrijf eerst eventuele lokale tickets weg om een te vroeg gesloten
        // centraal archief te vermijden.
        for (const tx of sessionTx) {
          if (apiService.getActiveMode() !== activeMode) return;
          if (!(await apiService.serverPushSale(tx))) {
            if (apiService.getActiveMode() === activeMode) alert('Shift lokaal afgesloten, maar tickets zijn nog niet centraal bevestigd. Wacht op synchronisatie.');
            return;
          }
        }
        if (apiService.getActiveMode() !== activeMode) return;
        const ok = await apiService.serverPushSession(closed);
        if (apiService.getActiveMode() !== activeMode) return;
        if (ok) {
          localStorage.removeItem(pendingCloseKey());
          localStorage.removeItem(pendingOpenKey());
          lastServerSessionIdRef.current = null;
        } else {
          localStorage.setItem(pendingCloseKey(), closed.id);
          alert('Shift lokaal afgesloten, maar nog niet centraal bevestigd. Controleer de synchronisatiecode en wacht op synchronisatie.');
        }
      } catch (e) {
        localStorage.setItem(pendingCloseKey(), closed.id);
        console.warn("Server session CLOSE sync failed", e);
      }

      if (btConnected) {
        try {
          await btPrinterService.printSessionReport(closed, sessionTx, company);
        } catch (e) {
          console.warn("BT session print failed", e);
        }
      }
    })();
  };

  const addStaff = () => {
    if (!newStaffName) return;
    setCompany({ ...company, salesmen: [...(company.salesmen || []), newStaffName], updatedAt: Date.now() });
    setNewStaffName('');
  };

  const removeStaff = (name: string) => {
    setCompany({ ...company, salesmen: (company.salesmen || []).filter(s => s !== name), updatedAt: Date.now() });
  };

  // -------------------------
  // UI: MODE SELECTION
  // -------------------------
  if (!activeMode) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex flex-col items-center justify-center p-6 text-center space-y-12">
        <div className="w-24 h-24 bg-indigo-500 rounded-3xl flex items-center justify-center mx-auto shadow-2xl relative">
          <Cloud size={48} className="text-white absolute top-4 left-4 opacity-20" />
          <Store size={48} className="text-white relative z-10" />
        </div>
        <div>
          <h1 className="text-white text-4xl font-extrabold tracking-tighter">BarPOS <span className="text-indigo-500">Cloud</span></h1>
          <p className="text-slate-500 text-[10px] uppercase tracking-[0.3em] font-black mt-2">Simultaan Beheer</p>
        </div>
        <div className="grid grid-cols-1 gap-4 w-full max-w-xs">
          <button onClick={() => selectMode('SHOP')} className="bg-white p-7 rounded-3xl flex items-center justify-between shadow-2xl hover:bg-amber-500 group transition-all active:scale-95">
            <h3 className="font-bold text-xl text-slate-900 group-hover:text-white transition-colors">Shop</h3>
            <Store size={28} className="text-amber-500 group-hover:text-white transition-colors" />
          </button>
          <button onClick={() => selectMode('TOUR')} className="bg-white p-7 rounded-3xl flex items-center justify-between shadow-2xl hover:bg-indigo-500 group transition-all active:scale-95">
            <h3 className="font-bold text-xl text-slate-900 group-hover:text-white transition-colors">Event / Tour</h3>
            <MapPin size={28} className="text-indigo-500 group-hover:text-white transition-colors" />
          </button>
        </div>
      </div>
    );
  }

  // -------------------------
  // UI: LOGIN
  // -------------------------
  if (!isAuthenticated) {
    return (
      <div className="fixed inset-0 bg-white flex flex-col items-center justify-center p-6">
        {isInitialLoading && (
          <div className="absolute inset-0 z-50 bg-white/50 backdrop-blur-sm flex items-center justify-center">
            <Loader2 size={24} className="animate-spin text-indigo-500" />
          </div>
        )}

        <div className="max-w-xs w-full text-center space-y-8">
          <div className={`w-20 h-20 ${themeBg} rounded-2xl flex items-center justify-center mx-auto text-white shadow-xl relative`}>
            <Lock size={32} />
          </div>
          <div className="space-y-1">
            <h2 className="text-2xl font-bold text-slate-900">{company.name}</h2>
            <p className="text-slate-400 text-[10px] uppercase font-black tracking-widest">Login Beheer</p>
          </div>
          <div className="flex justify-center gap-4">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className={`w-4 h-4 rounded-full border-2 transition-all duration-300 ${pinInput.length > i ? themeBg : 'border-slate-200'}`} />
            ))}
          </div>
          <div className={`grid grid-cols-3 gap-4 p-4 rounded-3xl bg-slate-50 border transition-all ${loginError ? 'animate-shake border-red-200' : 'border-slate-100'}`}>
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'X'].map(val => (
              <button
                key={val}
                onClick={() => {
                  if (val === 'C') setPinInput('');
                  else if (val === 'X') setPinInput(pinInput.slice(0, -1));
                  else handlePinDigit(val);
                }}
                className="h-16 rounded-2xl bg-white shadow-sm flex items-center justify-center font-bold text-xl active:scale-90 active:bg-slate-900 active:text-white transition-all"
              >
                {val === 'X' ? <Delete size={20} /> : val}
              </button>
            ))}
          </div>

          <button onClick={leaveMode} className="text-slate-400 text-xs font-bold uppercase tracking-widest py-2">
            Terug naar Selectie
          </button>
        </div>
      </div>
    );
  }

  // -------------------------
  // UI: MAIN APP
  // -------------------------
  return (
    <div className="fixed inset-0 flex flex-col bg-slate-50 overflow-hidden font-sans select-none">
      <header className="h-14 bg-slate-950 flex items-center justify-between px-6 shrink-0 z-50">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => { if (btConnected) handleBtDisconnect(); else btPrinterService.connect(); }}
            className="flex items-center gap-2"
            title={btConnected ? "Verbreek printer verbinding" : "Verbind printer"}
          >
            <div className={`w-2 h-2 rounded-full ${btConnected ? 'bg-emerald-500' : 'bg-red-500 animate-pulse'}`} />
            <span className="text-white/50 text-[9px] font-bold uppercase tracking-widest hover:text-white transition-colors">
              {btConnected ? btPrinterService.getDeviceName() : "Printer Offline"}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-4 text-white">
          <div className="flex items-center gap-3">
            <div className={`transition-all duration-500 p-1.5 rounded-full ${
              syncStatus === 'SYNCING' ? 'bg-indigo-500 sync-pulse' :
              syncStatus === 'SUCCESS' ? 'bg-emerald-500' :
              syncStatus === 'ERROR' ? 'bg-rose-500' : 'bg-white/10'
            }`}>
              <Cloud size={14} className={syncStatus === 'SYNCING' ? 'animate-pulse text-white' : 'text-white/40'} />
            </div>

            <div className="flex items-center gap-1.5 bg-white/10 px-2.5 py-1 rounded-full border border-white/10">
              <span className="text-[9px] font-bold uppercase tracking-widest">{activeMode}</span>
            </div>
          </div>

          <button onClick={leaveMode} className="text-white/20 hover:text-white transition-colors">
            <RefreshCcw size={14} />
          </button>
        </div>
      </header>

      <nav className="h-20 bg-white border-b flex items-center justify-around shrink-0 z-40 shadow-sm">
        <button onClick={() => setActiveTab('POS')} className={`flex flex-col items-center gap-1 transition-all ${activeTab === 'POS' ? themeAccent + ' scale-105 font-bold' : 'text-slate-300'}`}>
          <ShoppingBag size={24} /><span className="text-[9px] font-bold uppercase tracking-widest">Kassa</span>
        </button>
        <button onClick={() => setActiveTab('REPORTS')} className={`flex flex-col items-center gap-1 transition-all ${activeTab === 'REPORTS' ? themeAccent + ' scale-105 font-bold' : 'text-slate-300'}`}>
          <BarChart3 size={24} /><span className="text-[9px] font-bold uppercase tracking-widest">Historiek</span>
        </button>
        <button onClick={() => setActiveTab('SETTINGS')} className={`flex flex-col items-center gap-1 transition-all ${activeTab === 'SETTINGS' ? themeAccent + ' scale-105 font-bold' : 'text-slate-300'}`}>
          <Settings size={24} /><span className="text-[9px] font-bold uppercase tracking-widest">Beheer</span>
        </button>
      </nav>

      <main className="flex-1 overflow-hidden relative">
        {isInitialLoading && (
          <div className="absolute inset-0 z-[500] bg-white/80 backdrop-blur-sm flex items-center justify-center">
            <div className="flex flex-col items-center gap-3">
              <Loader2 size={32} className="animate-spin text-indigo-500" />
              <span className="text-[10px] font-black uppercase text-indigo-500 tracking-widest font-bold">Data Laden...</span>
            </div>
          </div>
        )}

        {activeTab === 'POS' && (
          <div className="h-full flex flex-col">
            {!currentSession ? (
              <div className="flex-1 flex items-center justify-center p-6">
                <div className="bg-white p-10 rounded-[2.5rem] shadow-2xl text-center max-w-sm w-full space-y-8 animate-in zoom-in-95">
                  <PlayCircle size={48} className={`${themeAccent} mx-auto`} />
                  <h3 className="font-bold text-2xl tracking-tighter">Nieuwe Shift</h3>
                  <div className="text-left space-y-2">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest text-center block">Startgeld Kassa (€)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={startFloatAmount}
                      onChange={e => setStartFloatAmount(e.target.value)}
                      className="w-full bg-slate-50 border-2 p-5 rounded-3xl font-bold text-3xl outline-none focus:border-indigo-400 transition-all text-center"
                    />
                  </div>
                  <button
                    onClick={async () => {
                      const now = Date.now();
                      const sess: SalesSession = {
                        id: `SES-${now}`,
                        startTime: now,
                        startCash: parseFloat(startFloatAmount) || 0,
                        status: 'OPEN',
                        updatedAt: now
                      };

                      // Eerst lokaal starten: de kassa blijft bruikbaar als internet tijdelijk uitvalt.
                      setCurrentSession(sess);
                      setSessions(prev => [sess, ...prev.filter(s => s.id !== sess.id)]);

                      try {
                        const ok = await apiService.serverPushSession(sess);
                        if (ok) {
                          localStorage.removeItem(pendingOpenKey());
                          lastServerSessionIdRef.current = sess.id;
                        } else {
                          // Alleen deze expliciet offline geopende shift mag later automatisch opnieuw gepusht worden.
                          localStorage.setItem(pendingOpenKey(), sess.id);

                          // Misschien bestaat er centraal al een shift van een ander toestel.
                          const delta = await apiService.serverPullDelta();
      if(apiService.getActiveMode()===activeMode)setVatPolicy(apiService.getVatPolicy());
                          if (delta?.active_session && delta.active_session.id !== sess.id) {
                            localStorage.removeItem(pendingOpenKey());
                            setCurrentSession(delta.active_session);
                            setSessions(prev => mergeByIdNewest(
                              prev.filter(s => s.id !== sess.id),
                              [delta.active_session as SalesSession]
                            ));
                            if (delta.transactions?.length) {
                              setTransactions(prev => mergeByIdNewest(
                                prev,
                                delta.transactions as Transaction[]
                              ));
                            }
                            lastServerSessionIdRef.current = delta.active_session.id;
                          }
                        }
                      } catch (e) {
                        localStorage.setItem(pendingOpenKey(), sess.id);
                        console.warn("Server session OPEN sync failed", e);
                      }
                    }}
                    className="w-full bg-slate-950 text-white py-5 rounded-3xl font-bold uppercase shadow-xl hover:bg-slate-800 active:scale-95 transition-all"
                  >
                    Start Shift
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="h-[35%] bg-white border-b flex flex-col overflow-y-auto p-4 space-y-2 relative shadow-inner custom-scrollbar">
                  <div className="flex justify-between items-center mb-2 sticky top-0 bg-white z-10 py-1">
                    <button onClick={() => setShowSalesmanSelection(true)} className="flex items-center gap-2 text-[10px] font-black uppercase text-slate-600 bg-slate-100 px-4 py-2 rounded-full border border-slate-200 shadow-sm active:scale-95 transition-all">
                      <User size={12} /> {company.sellerName || "Selecteer Medewerker"} <ChevronDown size={12} />
                    </button>
                    {cart.length > 0 && <button onClick={() => setCart([])} className="text-slate-300 hover:text-red-500 transition-colors p-1"><Trash2 size={18} /></button>}
                  </div>

                  {cart.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center opacity-10 py-10"><ShoppingBag size={48} /></div>
                  ) : cart.map(item => (
                    <div key={item.id} className="flex items-center justify-between p-3.5 bg-slate-50 rounded-[1.25rem] border border-slate-200 animate-in slide-in-from-right-4">
                      <div className="flex-1">
                        <div className="font-bold text-xs text-slate-800">{item.name}</div>
                        <div className="text-[9px] text-slate-400 font-mono">€{item.price.toFixed(2)} | {cartVatLabel(item)}</div>
                      </div>
                      <div className="flex items-center gap-3 bg-white p-1 rounded-xl border shadow-sm">
                        <button onClick={() => {
                          const ex = cart.find(i => i.id === item.id);
                          if (ex?.quantity === 1) setCart(cart.filter(i => i.id !== item.id));
                          else setCart(cart.map(i => i.id === item.id ? { ...i, quantity: i.quantity - 1 } : i));
                        }} className="p-1.5"><Minus size={14} /></button>
                        <span className="font-bold text-xs w-5 text-center">{item.quantity}</span>
                        <button onClick={() => { const product = products.find(p => p.id === item.id); if (product) addProductToCart(product); }} className="p-1.5"><Plus size={14} /></button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex-1 overflow-y-auto p-2 bg-slate-100 grid grid-cols-4 gap-2 pb-64 custom-scrollbar">
                  {products
                    .filter(productIsActive)
                    .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0))
                    .slice(0, 10)
                    .map(p => {
                      const outOfStock = productTracksStock(p) && Number(p.stock || 0) <= 0;
                      const lowStock = productTracksStock(p) && Number(p.stock || 0) <= Number(p.lowStockThreshold ?? 24);
                      return (
                        <button
                          key={p.id}
                          onClick={() => addProductToCart(p)}
                          disabled={outOfStock}
                          className={`${p.color || 'bg-white'} rounded-2xl border-b-2 border-black/10 p-2 h-24 flex flex-col items-center justify-center text-center active:scale-95 transition-all shadow-sm group relative overflow-hidden disabled:opacity-40 disabled:grayscale`}
                        >
                          <span className="text-[10px] font-black leading-tight text-slate-900 mb-1 line-clamp-2">{p.name}</span>
                          <span className="text-[9px] font-bold text-slate-950 bg-white/40 px-1.5 py-0.5 rounded-full font-mono border border-black/5">€{p.price.toFixed(2)}</span>
                          {productTracksStock(p) && (
                            <span className={`mt-1 text-[8px] font-black ${outOfStock ? 'text-rose-700' : lowStock ? 'text-amber-800' : 'text-slate-600'}`}>
                              {outOfStock ? 'UIT STOCK' : `Stock ${p.stock ?? 0}`}
                            </span>
                          )}
                        </button>
                      );
                    })}
                </div>

                <div className="absolute bottom-0 inset-x-0 p-6 bg-slate-950/95 backdrop-blur-xl rounded-t-[3rem] shadow-2xl space-y-4 border-t border-white/5 z-[100]">
                  <div className="flex justify-between items-end text-white px-2">
                    <div className="flex flex-col">
                      <div className="text-[10px] text-white/40 font-black uppercase tracking-[0.2em] mb-1">Totaal</div>
                      <div className="text-4xl font-black font-mono tracking-tighter tabular-nums">€{totals.total.toFixed(2)}</div>
                    </div>
                    <div className="text-[10px] text-white/30 font-bold uppercase">{salesRegime==='exempt'?'BTW vrijgesteld':salesRegime==='normal'?'BTW incl.':'BTW geblokkeerd'}</div>
                  </div>
                  {cart.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 px-2 text-[9px] font-mono text-white/55">
                      {totals.rows.filter(row=>row.gross!==0).map(row=>(
                        <div key={row.kind+':'+row.vatRate} className="bg-white/5 rounded-lg px-2 py-1 text-center">
                          {vatLabel(row.kind,row.vatRate)}: €{(row.kind==='standard'?row.vat:row.gross).toFixed(2)}
                        </div>
                      ))}
                    </div>
                  )}
                  {totals.errors.length>0&&<div className="text-xs text-amber-300">{totals.errors.join(" · ")}</div>}
                  <div className="grid grid-cols-2 gap-4">
                    <button onClick={() => initiatePayment(PaymentMethod.CASH)} disabled={cart.length === 0 || !salesRegime || totals.errors.length > 0} className="bg-emerald-600 text-white h-16 rounded-2xl font-black uppercase text-sm flex items-center justify-center gap-3 shadow-xl active:scale-95 disabled:opacity-50 transition-all border-b-4 border-emerald-800 font-bold">
                      <Banknote size={20} /> Contant
                    </button>
                    <button onClick={() => initiatePayment(PaymentMethod.CARD)} disabled={cart.length === 0 || !salesRegime || totals.errors.length > 0} className="bg-sky-600 text-white h-16 rounded-2xl font-black uppercase text-sm flex items-center justify-center gap-3 shadow-xl active:scale-95 disabled:opacity-50 transition-all border-b-4 border-sky-800 font-bold">
                      <CreditCard size={20} /> Kaart
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'REPORTS' && (
          <div className="h-full overflow-y-auto p-6 space-y-6 pb-24 custom-scrollbar">
            <h2 className="text-2xl font-black tracking-tighter">Shift Historiek</h2>

            {currentSession && (
              <div className="bg-white p-7 rounded-[2.5rem] shadow-xl border-l-[10px] border-amber-500">
                <div className="flex justify-between items-center gap-4">
                  <div>
                    <div className="text-[10px] text-slate-400 font-black uppercase tracking-widest">
                      Actieve Shift
                    </div>
                    <div className="text-3xl font-black font-mono text-amber-500">
                      €{transactions
                        .filter(t => t.sessionId === currentSession.id)
                        .reduce((sum, t) => sum + (t.total || 0), 0)
                        .toFixed(2)}
                    </div>
                    <div className="mt-2 space-y-0.5">
                      {Object.entries(
                        transactions
                          .filter(t => t.sessionId === currentSession.id)
                          .flatMap(t => t.items || [])
                          .reduce<Record<string, number>>((acc, item) => {
                            const name = String(item.name || 'Onbekend product');
                            acc[name] = (acc[name] || 0) + Number(item.quantity || 0);
                            return acc;
                          }, {})
                      ).map(([name, qty]) => (
                        <div
                          key={name}
                          className="flex justify-between gap-4 text-[10px] text-slate-500 font-bold"
                        >
                          <span className="truncate">{name}</span>
                          <span className="font-mono whitespace-nowrap">x{qty}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setEndCashInput('');
                      setIsClosingSession(true);
                    }}
                    className="flex items-center justify-center gap-2 px-5 py-3 bg-rose-500 text-white rounded-xl font-black text-xs uppercase shadow-lg hover:bg-rose-600 transition-all active:scale-95 whitespace-nowrap"
                  >
                    <Lock size={16} />
                    Shift sluiten
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-4">
              {sessions.filter(s => s.status === 'CLOSED').map(s => (
                <div key={s.id} className="bg-white p-6 rounded-[2rem] flex flex-col shadow-sm border border-slate-100 group transition-all">
                  <div className="flex justify-between items-start">
                    <div className="flex gap-4 items-center">
                      <div className="bg-slate-100 p-3.5 rounded-2xl text-slate-400 group-hover:bg-indigo-50 group-hover:text-indigo-500 transition-all">
                        <Calendar size={20} />
                      </div>
                      <div>
                        <div className="font-bold text-sm text-slate-800">{new Date(s.endTime!).toLocaleDateString('nl-NL')}</div>
                        <div className="text-[10px] text-slate-400 uppercase font-black tracking-tighter">ID: {s.id.slice(-8)}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-black text-emerald-600 font-mono text-xl">€{(s.summary?.totalSales || 0).toFixed(2)}</div>
                      <div className="text-[10px] text-slate-400 font-bold uppercase">{s.summary?.transactionCount} tickets</div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-3 mt-5 pt-4 border-t border-slate-50">
                    <button onClick={() => setPreviewSession(s)} className="flex items-center gap-2 px-4 py-2 bg-slate-50 text-slate-600 rounded-xl font-bold text-[10px] uppercase hover:bg-indigo-50 hover:text-indigo-600 transition-all">
                      Rapport
                    </button>
                    <button onClick={() => deleteSessionFromHistory(s.id)} className="flex items-center gap-2 px-4 py-2 bg-rose-50 text-rose-600 rounded-xl font-bold text-[10px] uppercase hover:bg-rose-100 transition-all">
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'SETTINGS' && (
          <div className="h-full overflow-y-auto p-6 space-y-8 pb-32 custom-scrollbar">
            <h2 className="text-2xl font-black tracking-tighter">Systeem Beheer</h2>

            {/* PRODUCTEN BEHEER */}
            <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-100 space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="font-bold text-lg text-slate-900">Producten Aanpassen</h3>
                <button
                  onClick={() => setEditingProduct({ id: `PRD-${Date.now()}`, name: '', price: 0, vatRate: 0, color: 'bg-white', stock: 0, active: true, trackStock: true, lowStockThreshold: 24, sortOrder: products.length, updatedAt: Date.now() } as ManagedProduct)}
                  className="p-2 bg-indigo-50 text-indigo-600 rounded-xl font-bold text-xs flex items-center gap-1"
                >
                  <Plus size={16} /> Nieuw Product
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {products
                  .slice()
                  .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0))
                  .map(p => (
                  <div key={p.id} className={`p-3 rounded-xl border ${productIsActive(p) ? 'bg-slate-50 border-slate-100' : 'bg-slate-100 border-slate-200 opacity-60'}`}>
                    <div className="flex justify-between items-center gap-3">
                      <div className="min-w-0">
                        <div className="font-bold text-xs truncate">{p.name || 'Naamloos product'}</div>
                        <div className="text-[10px] text-slate-400">
                          €{Number(p.price || 0).toFixed(2)} · Kassatarief {normalizeVatRate(p.vatRate)}% · {productTracksStock(p) ? `Stock ${p.stock ?? 0}` : 'Geen stockopvolging'}
                        </div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        {productTracksStock(p) && (
                          <>
                            <button onClick={() => adjustProductStock(p.id, -1)} className="p-2 text-slate-400 hover:text-rose-600" title="Stock -1"><Minus size={15} /></button>
                            <button onClick={() => adjustProductStock(p.id, 1)} className="p-2 text-slate-400 hover:text-emerald-600" title="Stock +1"><Plus size={15} /></button>
                          </>
                        )}
                        <button onClick={() => setEditingProduct({ ...p })} className="p-2 text-slate-400 hover:text-indigo-600"><Edit2 size={16} /></button>
                        <button
                          onClick={() => deleteProduct(p)}
                          className="p-2 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* MEDEWERKERS BEHEER */}
            <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-100 space-y-4">
              <h3 className="font-bold text-lg text-slate-900">Medewerkers</h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Naam medewerker..."
                  value={newStaffName}
                  onChange={e => setNewStaffName(e.target.value)}
                  className="flex-1 bg-slate-50 border p-3 rounded-xl text-sm font-bold outline-none"
                />
                <button onClick={addStaff} className="bg-slate-900 text-white px-4 rounded-xl font-bold text-xs">Toevoegen</button>
              </div>

              <div className="flex flex-wrap gap-2">
                {(company.salesmen || []).map(s => (
                  <span key={s} className="bg-slate-100 text-slate-700 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-2">
                    {s}
                    <button onClick={() => removeStaff(s)} className="text-slate-400 hover:text-rose-600"><X size={12} /></button>
                  </span>
                ))}
              </div>
            </div>

            {/* BEDRIJFSGEGEVENS */}
            <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-100 space-y-4">
              <h3 className="font-bold text-lg text-slate-900">Bedrijfsgegevens</h3>
              <div className="space-y-3">
                <input
                  type="text"
                  value={company.name}
                  onChange={e => setCompany({ ...company, name: e.target.value })}
                  placeholder="Bedrijfsnaam"
                  className="w-full bg-slate-50 border p-3 rounded-xl text-sm font-bold"
                />
                <input
                  type="text"
                  value={company.vatNumber}
                  onChange={e => setCompany({ ...company, vatNumber: e.target.value })}
                  placeholder="BTW Nummer"
                  className="w-full bg-slate-50 border p-3 rounded-xl text-sm font-bold"
                />
                <input
                  type="text"
                  value={company.address}
                  onChange={e => setCompany({ ...company, address: e.target.value })}
                  placeholder="Adres"
                  className="w-full bg-slate-50 border p-3 rounded-xl text-sm font-bold"
                />
              </div>
            </div>

            {/* CLOUD CONFIGURATION */}
            <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-100 space-y-4">
              <h3 className="font-bold text-lg text-slate-900">Cloud Sync</h3>
              <div className="space-y-3">
                <input
                  type="password"
                  value={syncIdDraft}
                  onChange={e => setSyncIdDraft(e.target.value)}
                  placeholder="Sync ID Key"
                  className="w-full bg-slate-50 border p-3 rounded-xl text-sm font-bold font-mono"
                />
                <button onClick={saveSyncId} disabled={!syncIdDraft.trim() || syncIdDraft.trim() === cloudConfig.syncId}
                  className="w-full bg-indigo-50 text-indigo-600 p-3 rounded-xl text-xs font-bold disabled:opacity-40">
                  Synchronisatiecode opslaan ({activeMode})
                </button>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-600">Automatische Sync</span>
                  <input
                    type="checkbox"
                    checked={cloudConfig.isAutoSync}
                    onChange={e => setCloudConfig({ ...cloudConfig, isAutoSync: e.target.checked })}
                    className="w-5 h-5 accent-indigo-600 rounded"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button onClick={() => performSync('PUSH')} className="bg-indigo-50 text-indigo-600 p-3 rounded-xl text-xs font-bold">Push naar Cloud</button>
                  <button onClick={() => performSync('PULL')} className="bg-amber-50 text-amber-600 p-3 rounded-xl text-xs font-bold">Pull van Cloud</button>
                </div>
              </div>
            </div>

            {/* RESET BUTTON */}
            <div className="pt-4">
              <button onClick={handleResetToDefaults} className="w-full bg-rose-50 text-rose-600 p-4 rounded-2xl font-bold text-xs uppercase border border-rose-100">
                Herstel Standaardinstellingen
              </button>
            </div>
          </div>
        )}
      </main>

      {/* MODAL: VERKOPER SELECTIE */}
      {showSalesmanSelection && (
        <div className="fixed inset-0 z-[600] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-6">
          <div className="bg-white w-full max-w-sm rounded-[2.5rem] p-6 space-y-6 animate-in zoom-in-95">
            <h3 className="font-bold text-xl text-center">Selecteer Verkoper</h3>
            <div className="grid grid-cols-1 gap-2">
              {(company.salesmen || []).map(s => (
                <button
                  key={s}
                  onClick={() => {
                    setCompany({ ...company, sellerName: s });
                    setShowSalesmanSelection(false);
                  }}
                  className="p-4 bg-slate-50 rounded-2xl text-left font-bold text-slate-800 hover:bg-indigo-500 hover:text-white transition-all"
                >
                  {s}
                </button>
              ))}
            </div>
            <button onClick={() => setShowSalesmanSelection(false)} className="w-full text-slate-400 font-bold text-xs py-2">
              Annuleren
            </button>
          </div>
        </div>
      )}

      {/* MODAL: KAARTBETALING BEVESTIGEN */}
      {isPendingCardConfirmation && (
        <div className="fixed inset-0 z-[700] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-6">
          <div className="bg-white w-full max-w-sm rounded-[2.5rem] p-6 space-y-6 animate-in zoom-in-95">
            <div className="text-center space-y-2">
              <h3 className="font-bold text-xl text-slate-900">Kaartbetaling</h3>
              <p className="text-sm text-slate-500">
                Is de kaartbetaling van <span className="font-black text-slate-900">€ {totals.total.toFixed(2)}</span> gelukt?
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <button
                onClick={() => finalizePayment(PaymentMethod.CARD)}
                className="p-4 bg-emerald-600 text-white rounded-2xl font-black text-sm uppercase shadow-lg active:scale-95 transition-all"
              >
                Ja, betaling gelukt
              </button>

              <button
                onClick={() => setIsPendingCardConfirmation(false)}
                className="p-4 bg-slate-100 text-slate-600 rounded-2xl font-bold text-sm uppercase active:scale-95 transition-all"
              >
                Nee, annuleren
              </button>
            </div>

            <p className="text-[11px] text-slate-400 text-center leading-relaxed">
              Bij annuleren blijft de winkelmand behouden en wordt geen ticket aangemaakt.
            </p>
          </div>
        </div>
      )}

      {/* MODAL: SHIFT SLUITEN */}
      {isClosingSession && (
        <div className="fixed inset-0 z-[600] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-6">
          <div className="bg-white w-full max-w-sm rounded-[2.5rem] p-6 space-y-6">
            <h3 className="font-bold text-xl text-center">Shift Sluiten</h3>
            <div className="space-y-2">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block text-center">Geteld Kasgeld (€)</label>
              <input
                type="number"
                step="0.01"
                value={endCashInput}
                onChange={e => setEndCashInput(e.target.value)}
                className="w-full bg-slate-50 border-2 p-4 rounded-2xl font-bold text-2xl text-center outline-none focus:border-rose-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button onClick={() => setIsClosingSession(false)} className="p-4 bg-slate-100 rounded-2xl font-bold text-slate-500 text-xs uppercase">
                Annuleren
              </button>
              <button onClick={() => closeSession(parseFloat(endCashInput) || 0)} className="p-4 bg-rose-500 text-white rounded-2xl font-bold text-xs uppercase shadow-lg">
                Bevestigen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRODUCT BEWERKEN */}
      {editingProduct && (
        <div className="fixed inset-0 z-[600] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-6">
          <div className="bg-white w-full max-w-sm rounded-[2.5rem] p-6 space-y-4">
            <h3 className="font-bold text-lg">Product Bewerken</h3>
            <input
              type="text"
              value={editingProduct.name}
              onChange={e => setEditingProduct({ ...editingProduct, name: e.target.value })}
              placeholder="Productnaam"
              className="w-full bg-slate-50 border p-3 rounded-xl font-bold text-sm"
            />
            <input
              type="number"
              step="0.01"
              value={editingProduct.price}
              onChange={e => setEditingProduct({ ...editingProduct, price: parseFloat(e.target.value) || 0 })}
              placeholder="Prijs (€)"
              className="w-full bg-slate-50 border p-3 rounded-xl font-bold text-sm"
            />
            <div className="space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Bestaand kassatarief (voorbereiding via Admin)</label>
              <select
                value={normalizeVatRate(editingProduct.vatRate)}
                onChange={e => setEditingProduct({ ...editingProduct, vatRate: normalizeVatRate(e.target.value) })}
                className="w-full bg-slate-50 border p-3 rounded-xl font-bold text-sm"
              >
                <option value={0}>0% BTW</option>
                <option value={6}>6% BTW</option>
                <option value={21}>21% BTW – alcoholisch</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex items-center justify-between gap-3 bg-slate-50 border p-3 rounded-xl text-xs font-bold">
                Actief
                <input
                  type="checkbox"
                  checked={productIsActive(editingProduct)}
                  onChange={e => setEditingProduct({ ...editingProduct, active: e.target.checked })}
                  className="w-5 h-5 accent-indigo-600"
                />
              </label>
              <label className="flex items-center justify-between gap-3 bg-slate-50 border p-3 rounded-xl text-xs font-bold">
                Stock volgen
                <input
                  type="checkbox"
                  checked={productTracksStock(editingProduct)}
                  onChange={e => setEditingProduct({ ...editingProduct, trackStock: e.target.checked })}
                  className="w-5 h-5 accent-indigo-600"
                />
              </label>
            </div>

            {productTracksStock(editingProduct) && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Voorraad</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={editingProduct.stock ?? 0}
                    onChange={e => setEditingProduct({ ...editingProduct, stock: Math.max(0, parseInt(e.target.value || '0', 10)) })}
                    className="w-full mt-1 bg-slate-50 border p-3 rounded-xl font-bold text-sm"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Lage stock</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={editingProduct.lowStockThreshold ?? 24}
                    onChange={e => setEditingProduct({ ...editingProduct, lowStockThreshold: Math.max(0, parseInt(e.target.value || '0', 10)) })}
                    className="w-full mt-1 bg-slate-50 border p-3 rounded-xl font-bold text-sm"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-2">Knopkleur</label>
              <div className="flex gap-2 flex-wrap">
              {AVAILABLE_COLORS.map(c => (
                <button
                  key={c}
                  onClick={() => setEditingProduct({ ...editingProduct, color: c })}
                  className={`w-8 h-8 rounded-full border-2 ${c} ${editingProduct.color === c ? 'border-indigo-600 scale-110' : 'border-transparent'}`}
                />
              ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button onClick={() => setEditingProduct(null)} className="p-3 bg-slate-100 rounded-xl font-bold text-xs">Annuleren</button>
              <button
                onClick={() => {
                  const cleanName = editingProduct.name.trim();
                  if (!cleanName) {
                    alert('Geef een productnaam in.');
                    return;
                  }

                  const saved: ManagedProduct = {
                    ...editingProduct,
                    name: cleanName,
                    price: Math.max(0, Number(editingProduct.price || 0)),
                    vatRate: normalizeVatRate(editingProduct.vatRate),
                    stock: Math.max(0, Number(editingProduct.stock || 0)),
                    lowStockThreshold: Math.max(0, Number(editingProduct.lowStockThreshold ?? 24)),
                    updatedAt: Date.now(),
                  };

                  setProducts(prev => {
                    const exists = prev.some(x => x.id === saved.id);
                    if (exists) return prev.map(x => x.id === saved.id ? saved : x);
                    return [...prev, saved];
                  });
                  setEditingProduct(null);
                }}
                className="p-3 bg-indigo-600 text-white rounded-xl font-bold text-xs"
              >
                Opslaan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: TICKET AFDRUKKEN? */}
      {previewTransaction && (
        <div className="fixed inset-0 z-[600] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-6">
          <div className="bg-white w-full max-w-sm rounded-[2.5rem] p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-3">
              <div>
                <h3 className="font-bold text-base text-slate-900">Ticket afdrukken?</h3>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
                  Betaling is geregistreerd
                </p>
              </div>
              <ReceiptIcon size={22} className="text-slate-300" />
            </div>

            <Receipt transaction={previewTransaction} company={company} />

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={async () => {
                  const tx = previewTransaction;
                  try {
                    if (!btPrinterService.isConnected()) {
                      await btPrinterService.connect();
                    }

                    setBtConnected(btPrinterService.isConnected());

                    if (!btPrinterService.isConnected()) {
                      alert("Geen Bluetooth printer verbonden.");
                      return;
                    }

                    await btPrinterService.printReceipt(tx, company);
                    await new Promise(resolve => setTimeout(resolve, 600));
                  } catch (e) {
                    console.warn("BT Print error", e);
                    alert("Ticket kon niet worden afgedrukt.");
                  } finally {
                    try {
                      await btPrinterService.disconnect();
                    } catch (e) {
                      console.warn("BT disconnect error", e);
                    }
                    setBtConnected(false);
                    setPreviewTransaction(null);
                  }
                }}
                className="p-4 bg-indigo-600 text-white rounded-xl font-black text-xs uppercase flex items-center justify-center gap-2 shadow-md active:scale-95"
              >
                <Printer size={16} /> Ticket afdrukken
              </button>

              <button
                type="button"
                onClick={() => setPreviewTransaction(null)}
                className="p-4 bg-slate-100 text-slate-700 rounded-xl font-black text-xs uppercase active:scale-95"
              >
                Geen ticket
              </button>
            </div>
          </div>
        </div>
      )}

     {/* ========================================================= */}
      {/* ⬇️ HIER PLATS JE STAP 2 (HET SHIFT RAPPORT MODAL) ⬇️      */}
      {/* ========================================================= */}
      {previewSession && (
        <div className="fixed inset-0 z-[600] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-6">
          <div className="bg-white w-full max-w-sm rounded-[2.5rem] p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-3">
              <div>
                <h3 className="font-bold text-base text-slate-900">Z-Rapport / Shift Details</h3>
                <p className="text-[10px] font-mono text-slate-400">ID: {previewSession.id}</p>
              </div>
              <button onClick={() => setPreviewSession(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-3 font-mono text-xs border-b pb-4">
              <div className="flex justify-between">
                <span className="text-slate-500">Datum:</span>
                <span className="font-bold">{new Date(previewSession.endTime || previewSession.startTime).toLocaleDateString('nl-NL')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Totaal Omzet:</span>
                <span className="font-bold text-emerald-600">€{(previewSession.summary?.totalSales || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Contant Ontvangen:</span>
                <span>€{(previewSession.summary?.cashTotal || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Kaart Ontvangen:</span>
                <span>€{(previewSession.summary?.cardTotal || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Aantal Transacties:</span>
                <span>{previewSession.summary?.transactionCount || 0}</span>
              </div>
            </div>

            {/* Productverkopen specificatie uit Stap 2 */}
            {previewSession.summary?.vatBreakdown && (
              <div className="border-t pt-3 space-y-1 text-xs">
                <div className="font-bold">BTW-overzicht</div>
                {previewSession.summary.vatBreakdown.map(row=>(
                  <div key={row.kind+':'+row.vatRate} className="flex justify-between gap-2">
                    <span>{vatLabel(row.kind,row.vatRate)}</span><span>Bruto €{row.gross.toFixed(2)} · BTW €{row.vat.toFixed(2)}</span>
                  </div>
                ))}
                {!!previewSession.summary.legacyTicketCount&&<div>Historische tickets (zonder btw-stelsel): {previewSession.summary.legacyTicketCount} · €{Number(previewSession.summary.legacyGross||0).toFixed(2)}</div>}
              </div>
            )}
            {previewSession.summary?.productSales && Object.keys(previewSession.summary.productSales).length > 0 ? (
              <div className="space-y-1 text-xs pt-2">
                <span className="font-bold text-[10px] uppercase text-slate-400 block mb-1">Verkochte Producten:</span>
                {Object.entries(previewSession.summary.productSales).map(([name, qty]) => (
                  <div key={name} className="flex justify-between text-slate-700 py-0.5 border-b border-slate-50">
                    <span>{name}</span>
                    <span className="font-bold font-mono">x{qty}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[10px] text-slate-400 italic text-center py-2">Nog geen producten verkocht in deze shift.</div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-3">
              <button
                onClick={async () => {
                  if (btConnected) {
                    const sessionTx = transactions.filter(t => t.sessionId === previewSession.id);
                    await btPrinterService.printSessionReport(previewSession, sessionTx, company);
                  } else {
                    alert("Geen Bluetooth printer verbonden.");
                  }
                }}
                className="p-3 bg-indigo-600 text-white rounded-xl font-bold text-xs uppercase flex items-center justify-center gap-2 shadow-md active:scale-95"
              >
                <Printer size={16} /> Afdrukken
              </button>
              <button
                onClick={() => setPreviewSession(null)}
                className="p-3 bg-slate-100 text-slate-700 rounded-xl font-bold text-xs uppercase"
              >
                Sluiten
              </button>
            </div>
          </div>
        </div>
      )}
      
      {/* SUCCESS OVERLAY */}
      {showSuccess && (
        <div className="fixed inset-0 z-[1000] bg-emerald-500 flex flex-col items-center justify-center text-white animate-in zoom-in-90">
          <CheckCircle size={80} className="animate-bounce" />
          <h2 className="text-3xl font-black mt-4 uppercase tracking-wider">Betaling Gelukt</h2>
        </div>
      )}
    </div>
  );
}
