export type AssetType = 'Acción' | 'ETF' | 'Otro';

export interface Asset {
  id: string;
  /** Ticker en formato Google Finance, p. ej. NYSE:MAIN, BME:LOG, HKG:0371 */
  ticker: string;
  name: string;
  currency: string;
  country: string;
  sector: string;
  type: AssetType;
  group?: string;
}

export type TxKind =
  | 'buy'
  | 'sell'
  | 'split'
  | 'dividend'
  | 'option'
  | 'deposit'
  | 'withdrawal'
  | 'realized';

export const TX_LABEL: Record<TxKind, string> = {
  buy: 'Compra',
  sell: 'Venta',
  split: 'Split',
  dividend: 'Dividendo',
  option: 'Prima opción',
  deposit: 'Ingreso',
  withdrawal: 'Retirada',
  realized: 'Venta cerrada (histórico)',
};

/**
 * Un movimiento.
 * - buy/sell: shares, price (divisa del activo), fee (divisa del activo), fx (divisa activo -> EUR en la fecha)
 * - split: shares = factor (2 = 2x1, 0.1 = contrasplit 1x10)
 * - dividend/option/deposit/withdrawal/realized: amount en EUR (neto)
 */
export interface Tx {
  id: string;
  assetId?: string;
  kind: TxKind;
  date: string; // YYYY-MM-DD
  seq: number; // orden estable dentro de la misma fecha
  shares?: number;
  price?: number;
  fee?: number;
  fx?: number;
  amount?: number;
  /** Para movimientos sin activo (ventas históricas / dividendos de posiciones cerradas) */
  label?: string;
  note?: string;
}

export interface Quote {
  /** ticker del activo, o FX:USD para tipos de cambio a EUR */
  key: string;
  value: number;
  updated: string; // ISO
}

export interface Settings {
  id: 'main';
  baseCurrency: string;
  startDate?: string;
  liquidity: number;
  costOfLiving: number;
  investGoal: number;
  priceCsvUrl: string;
  privacy: boolean;
  lastPriceUpdate?: string;
  /** hash del PIN de acceso (nunca el PIN) */
  pinHash?: string;
  pinSalt?: string;
  pinIter?: number;
  /** Modo conectado: dirección /exec del puente de Apps Script de la hoja de Google */
  sheetUrl?: string;
  /** clave secreta del puente (llega cifrada en el enlace privado) */
  sheetToken?: string;
  /** dirección de la hoja de Google, para abrirla */
  sheetDocUrl?: string;
  lastSync?: string;
}

export interface HistoryPoint {
  date: string; // YYYY-MM-DD
  /** rentabilidad acumulada (0.12 = 12 %) */
  rent: number;
  value?: number;
  invested?: number;
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'main',
  baseCurrency: 'EUR',
  liquidity: 0,
  costOfLiving: 0,
  investGoal: 0,
  priceCsvUrl: '',
  privacy: false,
};
