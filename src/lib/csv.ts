import Papa from "papaparse";
import { format } from "date-fns";

export function exportToCSV(data: object[], moduleName: string) {
  const csv = Papa.unparse(data);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const filename = `${moduleName}_${format(new Date(), 'yyyy-MM-dd')}.csv`;
  
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
