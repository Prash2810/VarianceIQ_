---
name: ExcelJS table-part compatibility
description: ExcelJS loading behavior for the VarianceIQ synthetic v3 workbook.
---

When parsing the VarianceIQ FY2026 synthetic v3 workbook with ExcelJS 4.x, ignore only `tableParts` and read the original worksheet cells by their headers. The workbook's absolute table relationship targets can otherwise prevent ExcelJS from loading the file.

**Why:** Table formatting is not financial data, while rewriting the uploaded workbook would violate the source-preservation requirement.

**How to apply:** Keep the uploaded source untouched, load with `ignoreNodes: ["tableParts"]`, then validate sheet names, headers, and values from the original workbook cells.
