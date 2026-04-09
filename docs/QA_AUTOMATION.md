# CSBuddyPro Playwright (Python) QA Suite

## Install

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements-test.txt
python -m playwright install chromium
```

## Environment Variables

```bash
export CSBUDDY_BASE_URL="http://localhost:5173"
export CSBUDDY_ADMIN_EMAIL="admin@csbuddypro.local"
export CSBUDDY_ADMIN_PASSWORD="admin123"
export CSBUDDY_USER_EMAIL="csm@csbuddypro.local"
export CSBUDDY_USER_PASSWORD="csm123"
export CSBUDDY_HEADLESS="true"
```

## Run Tests

```bash
pytest
```

## View HTML Report

Open:

```bash
reports/report.html
```

## Calculate Success Percentage

```bash
python scripts/success_percentage.py
```
