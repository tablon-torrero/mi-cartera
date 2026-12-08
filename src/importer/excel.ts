import * as XLSX from 'xlsx';
import { importBook, type Book, type ImportResult } from './book';

export type { ImportResult } from './book';
export { excelDate } from './book';

/** Lee un .xlsx descargado de la hoja «Cartera» */
export function importWorkbook(data: ArrayBuffer | Uint8Array): ImportResult {
  const wb = XLSX.read(data, { type: 'array', cellDates: false, cellFormula: false, cellHTML: false, cellText: false, cellStyles: false, cellNF: false });
  const book: Book = {
    sheets: wb.SheetNames.map((name) => {
      const ws = wb.Sheets[name];
      const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1:A1');
      return {
        name,
        lastRow: range.e.r + 1,
        get: (addr: string) => (ws[addr] as XLSX.CellObject | undefined)?.v,
      };
    }),
  };
  return importBook(book);
}
