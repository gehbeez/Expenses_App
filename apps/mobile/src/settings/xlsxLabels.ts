import { CSV_COLUMNS, type XlsxLabels } from '@expense-planner/application';
import { translate } from '@expense-planner/ui';

/** The workbook's sheet name and headers in the profile's language (EP-066, D4). */
export function xlsxLabels(locale: 'en' | 'ar'): XlsxLabels {
  return {
    sheet: translate(locale, 'export.sheet'),
    columns: Object.fromEntries(
      CSV_COLUMNS.map((c) => [c, translate(locale, `export.column.${c}`)]),
    ) as XlsxLabels['columns'],
  };
}
