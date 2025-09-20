# Card Vault (PWA)

A lightweight, offline-first mobile web app to store credit card details **securely on-device**. Everything is encrypted with your passphrase using Web Crypto (AES‑GCM 256). No servers, no cloud.

## Features
- Local-only encryption (PBKDF2 → AES‑GCM 256)
- Add/edit/delete cards (number, expiry, CVV, billing phone, customer service number, notes)
- Masked display, copy number
- Auto‑lock after inactivity
- Installable PWA (Android Chrome, iOS Safari 16.4+)
- **Backup/Restore** to/from a single encrypted `.ccvault` file
  - On Android, use the file picker to save to a **USB drive** (OTG) if attached

> ⚠️ Your **passphrase is the key**. Lose it, and the data is unrecoverable.

## Quick Start
1. Put these files on any static host (GitHub Pages works).
2. Visit the site on your phone and **Install** when prompted.
3. Create a strong **passphrase** and unlock.
4. Add your cards.
5. **Backup**: Menu → *Backup to file (.ccvault)* → choose your USB drive in the picker.
6. **Restore** on another device: Menu → *Restore from file* → pick your `.ccvault`, then unlock with the same passphrase.

## Security Notes
- The vault is a single encrypted blob in IndexedDB to limit metadata leaks.
- Key derivation: PBKDF2 (SHA‑256, 250k iterations) with 128‑bit random salt.
- Cipher: AES‑GCM with unique IV per encryption.
- Passphrase never leaves your device. No network requests are made for data.
- Consider a memorable, high-entropy passphrase (e.g., 5+ random words).

## Dev
- Files:
  - `index.html`, `app.js`, `styles.css`, `manifest.json`, `sw.js`, icons
- Build: none. Just host statically.
- To test offline: install, then enable airplane mode.

## GitHub Pages
- Create a repo, upload files, enable Pages.
- Open your site URL on your phone, then add to home screen/install.

---

**Backup to USB:** On Android with a USB flash drive connected, the Chrome file picker will show the drive as a location. Choose it when saving the `.ccvault` file.
