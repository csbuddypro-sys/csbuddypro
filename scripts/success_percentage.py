import re
from pathlib import Path

REPORT = Path("reports/report.html")

if not REPORT.exists():
    raise SystemExit("Report not found at reports/report.html. Run pytest first.")

html = REPORT.read_text(encoding="utf-8", errors="ignore")

passed_match = re.search(r"(\d+)\s+Passed", html, re.IGNORECASE)
failed_match = re.search(r"(\d+)\s+Failed", html, re.IGNORECASE)
skipped_match = re.search(r"(\d+)\s+Skipped", html, re.IGNORECASE)

passed = int(passed_match.group(1)) if passed_match else 0
failed = int(failed_match.group(1)) if failed_match else 0
skipped = int(skipped_match.group(1)) if skipped_match else 0
executed = passed + failed

if executed == 0:
    print("No executed tests found (passed + failed = 0).")
else:
    pct = (passed / executed) * 100
    print(f"Passed: {passed}")
    print(f"Failed: {failed}")
    print(f"Skipped: {skipped}")
    print(f"Success Percentage: {pct:.2f}%")
