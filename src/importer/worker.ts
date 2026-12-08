import { importWorkbook } from './excel';

self.onmessage = (e: MessageEvent<ArrayBuffer>) => {
  try {
    const result = importWorkbook(e.data);
    (self as unknown as Worker).postMessage({ ok: true, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
