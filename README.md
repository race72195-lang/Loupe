# Loupe

Drop in a CSV and see what is in it before you analyse it. Runs entirely in the browser; the file is never uploaded.

## What you get

- Column types (number, identifier, date, category, yes/no, free text) inferred from the values
- Missing values, including markers such as NA, N/A, null, `-` and `?`
- Exact duplicate rows, rows with the wrong number of fields
- Mixed columns (numbers with stray text), padded values, the same label written different ways
- Outliers by the 1.5 IQR and 3 IQR rules, negative values in columns that should not have them, dates in the future, ambiguous day/month order
- Per-column distribution (histogram, bars or timeline) with quartiles, mean, spread and skew
- The strongest numeric correlations with a scatter plot
- Copy a plain-text summary, or download a cleaned CSV (trims spaces, standardises missing markers, drops exact duplicates; nothing else is changed)

Comma, semicolon, tab and pipe delimiters are detected; quoted fields, escaped quotes, line breaks inside quotes and a BOM are handled; a decimal comma is read in semicolon files.

## Run

Open `index.html`. No build and no dependencies. The sample button generates a made-up orders table with problems planted on purpose (duplicates, a negative quantity, a 9999 price, mixed-case cities, a future date).

## Test

```bash
pip install playwright numpy && playwright install chromium
python tests/e2e.py
```

The test compares median, mean, standard deviation, quartiles, outlier count and correlation with numpy on a generated file with awkward quoting, then checks the semicolon format, that every planted problem in the sample is reported, the cleaned download, and that the phone layout does not scroll sideways.

## Limits

Everything is held in memory, so very large files (tens of MB) will be slow. Type detection is a heuristic: a column of ZIP codes will look numeric, and a date format that is not ISO, `dd.mm.yyyy` or `dd/mm/yyyy` will not be recognised. Outlier flags mark values worth a look, not errors.
