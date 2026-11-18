# EP-094 verification: bill photos

Branch `ep-094-photos`. Plan: docs/architecture/ep-094-plan.md (approved 2026-11-18, D1 to D9). ADR-042.

## Risk 1: backup size (plan section 4)

The approved layout (one encrypted JSON body, photos as base64 inside it) failed the 100-photo check:

| 100 photos of 500 KB (50 MB), Node 22 | Create | Open | File | Memory |
|---|---|---|---|---|
| Single JSON body, before the base64 fix | `RangeError: Invalid array length` | | | |
| Single JSON body, after the base64 fix | 53 s | 22 s | 88 MB | about 700 MB RSS |

The owner agreed on 2026-11-19 to the recommended change: format 3 stores photos as separate encrypted segments, with native AES-GCM (DECISIONS.md, "EP-094 backup layout"). Measured again:

| 100 photos | Create | Open | Restore | File |
|---|---|---|---|---|
| Node, pure JS AES (@noble/ciphers) | 2.1 s | 0.07 s | 2.0 s | 49.7 MB |
| Node, native AES (node:crypto, standing in for the platforms) | 0.13 s | 0.06 s | 0.11 s | 49.7 MB |
| Chromium (WebCrypto), 62 MB file | 3.0 s | 1.2 s | 2.7 s | 62.1 MB |
| Firefox (WebCrypto) | 2.7 s | 1.1 s | 3.5 s | 62.1 MB |
| WebKit (WebCrypto) | 3.0 s | 1.7 s | 3.5 s | 62.1 MB |
| Android emulator, release build (quick-crypto) | about 5 s, share sheet included | under 1 s | about 2 s | 62.1 MB |

Browser and Android times are from the test runner's clock around each step, so they include screen updates. The 62 MB file was made in Node from five 1.6 MB plasma-fractal JPEGs, cut to 600 KB each, and restored on the emulator from S01 and in each browser from S16; the emulator then made its own backup of the 100 photos. Emulator only: a real phone run is still owed (EP-025, EP-037).

## Camera on the emulator

The emulator's camera app (com.android.camera2, virtual scene) froze after the shutter: the preview stopped and the shutter stayed grey until the app was force-stopped. The app survived it and kept its state. The camera path is covered by Jest (permission refused, a cancelled capture) and is not tested on a device.
