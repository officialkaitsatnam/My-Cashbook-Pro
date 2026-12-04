# Workspace Portal - v57

Ready-to-deploy static web application for GitHub Pages.

## Included Files
- `index.html`: Complete single-file application (HTML, CSS, and JavaScript) with:
  - Customer Name, WhatsApp Number, Amount (₹), Title, Details, UPI ID, and Status fields
  - One-click **Settle** (`Pending` -> `Completed`) and **Edit** modal
  - Direct **WhatsApp Reminder** link with Customer Name, Amount, Status, and UPI ID
  - Direct **UPI Pay** link (`upi://pay?...`) and one-click UPI ID copy
  - Live stats (`Total Entries`, `Completed`, `Pending`, `Pending Due`)
  - JSON Backup & Restore + Print / Save PDF layout with right-aligned signature block

## GitHub Pages Deployment
1. Extract `index.html` from this ZIP archive.
2. Upload `index.html` to the root of your GitHub repository.
3. Enable **GitHub Pages** from repository **Settings -> Pages** (`main` branch, `/ (root)`).
