# SAFU Form Validation Rules (Tracker task #41)

**Owner:** Makkin (Algorithms and Data) | **With:** Kyl Hepos (listing form, recorder), Vernald Laguican (dispute screens), John Kurt Montero (shipping), Lanz Sarip (staff review)
**Status:** DRAFT 2026-11-28. Written from Lanz's database schema and Makkin's upload code.

> **Honest status.** The "Database / server rule" column is taken from the code and schema, so it is reliable.
> The **"Real form"** column is EMPTY on purpose: nobody has tried bad input in the real screens yet.
> It is filled in during the check with Kyl and Vernald (see section 4). Rules marked **PROPOSED** are not in the
> database yet and need a team decision.

## 1. Rules that apply to every form

| Rule | Why |
|---|---|
| Trim spaces at the start and end of every text field before checking | The database counts characters after trimming, so "   " must count as empty |
| Check on the **server** too, not only in the browser | A browser check can be skipped; the server check cannot |
| Money is typed in pesos, stored as whole **centavos** (integer). Reject more than 2 decimal places, zero, negatives and non-numbers | The database stores money as integer centavos only |
| Percentages are typed as whole percents and stored as basis points (1% = 100) | Same: no decimals in the database |
| Every error message says **what is wrong and what to do**, in plain words | Requirement: "messages clear" |
| Never show a raw database error (such as code 23514 or 42501) to the user | Show the friendly message from section 3 |

## 2. Rules per form

### 2.1 Listing form (Kyl)
| Field | Rule (database / server) | Message to show | Real form |
|---|---|---|---|
| Title | Required, 3 to 120 characters after trimming | "Enter a title of 3 to 120 characters." | |
| Brand | Required, 1 to 60 characters | "Enter the brand (up to 60 characters)." | |
| Model | Required, 1 to 80 characters | "Enter the model (up to 80 characters)." | |
| Description | Optional, up to 4000 characters | "The description can be up to 4000 characters." | |
| Price (PHP) | Required, more than 0, at most 2 decimals | "Enter a price greater than 0, for example 8500.00." | |
| Price above PHP 10,000 | Deal needs declared-value insurance (database blocks an uninsured deal above 1,000,000 centavos) | "Items above PHP 10,000 need insurance. Insurance will be added to the deal." | |
| Component name (serial list) | Required, 1 to 60 characters; one serial per component per listing | "Enter the component name (for example Laptop, Battery, SSD)." / "This component is already listed." | |
| Serial number | Required, 3 to 80 characters. Staff can blacklist a serial | "Enter the serial number (3 to 80 characters)." | |
| Disclosure (unit or add-on) | Type must be unit or add-on; text 3 to 1000 characters | "Describe the item or add-on (3 to 1000 characters)." | |
| Disclosure present | **PROPOSED:** at least one unit disclosure and one serial before a listing can go live | "Add the unit details and at least one serial number before publishing." | |
| Price upper limit | **PROPOSED:** a sanity cap, to be set by the team | "That price looks too high. Check the amount." | |

### 2.2 Shipping step (John Kurt)
| Field | Rule | Message to show | Real form |
|---|---|---|---|
| Tracking / waybill number | **PROPOSED:** required, 6 to 40 characters, letters, digits and hyphens only. The database stores any text, so this is a gap unless the form checks it | "Enter the tracking number from your waybill (6 to 40 letters or numbers)." | |
| Who may enter it | Only the seller of the deal, only while the deal is in the right stage | "Only the seller can add the tracking number." | |
| Confirm receipt | Only the buyer, only after the courier shows delivered | "You can confirm receipt only after the parcel is delivered." | |

### 2.3 Dispute and offer screens (Vernald)
| Field | Rule (database) | Message to show | Real form |
|---|---|---|---|
| Issue type | Must be "physical condition" or "functional failure" | "Choose the type of problem." | |
| Issue description | Required, 10 to 4000 characters after trimming | "Describe the problem in 10 to 4000 characters." | |
| Report day | 1 to 7. Day 1 may report physical condition; days 2 to 7 only functional failures. **PROPOSED:** the server works out the day from the delivery date, the user does not type it | "After day 1 you can only report a problem that stops the device working." | |
| Buyer offer (%) | Whole percent, 1 to 20 in the database. The real maximum is the current discount cap in settings (15 to 20%). Only one offer per dispute | "Offer between 1% and 15%." (use the current cap) | |
| Seller counter (%) | 0 to 20. Allowed only after a buyer offer. Cannot be higher than the offer. Only one counter | "Your counter cannot be higher than the buyer's offer." | |
| Dispute exists | One dispute per deal | "A report was already filed for this deal." | |
| Unresolved case | Shows as "sent to staff" | n/a | |

### 2.4 Staff review (Lanz)
| Field | Rule (database) | Message to show | Real form |
|---|---|---|---|
| Outcome | One of: discount, reject claim, return ordered, full refund, restocking settlement | "Choose an outcome." | |
| Discount (%) | Required when the outcome is discount (1 to 20), and not allowed for any other outcome | "Enter the discount percent." / "Remove the discount; it only applies to the discount outcome." | |
| Minor cosmetic box | Only allowed with the discount outcome | "This option only applies to a discount." | |
| Notes | Optional, up to 2000 characters | "Notes can be up to 2000 characters." | |
| Four-Eyes | The approver cannot be the staff member who prepared the case. One open review per dispute | "A different staff member must approve this case." | |

### 2.5 Video recorder and upload (Makkin code, Kyl screen)
These rules are already in `uploadValidation.ts` and are covered by tests. Messages are the real ones in the code.

| Rule | Code | Message |
|---|---|---|
| Not part of the deal | NOT_A_PARTY | "Only the buyer or the seller of this deal can upload videos." |
| Wrong role | WRONG_ROLE | "A buyer cannot upload a seller proof video." (role and kind change) |
| Wrong stage | WRONG_STAGE | "A seller proof video is only accepted while the deal is ESCROW_HELD." (**Suggest** friendlier wording for the screen) |
| 48-hour shipping window over | SHIPPING_WINDOW_EXPIRED | "The 48-hour shipping window has ended." |
| 24-hour unboxing window over | UNBOXING_WINDOW_EXPIRED | "The 24-hour unboxing window has ended." |
| Gallery upload | GALLERY_UPLOAD_BLOCKED | "Videos must be recorded live in the SAFU app. Gallery uploads are not accepted." |
| Empty file | EMPTY_FILE | "The file is empty." |
| Over 50 MB | FILE_TOO_LARGE | "The file is larger than 50 MB." |
| Not MP4 or WebM | BAD_FILE_TYPE | "Only MP4 and WebM videos are accepted." |
| Contents do not match type | FILE_TYPE_MISMATCH | "The file contents do not match its declared video type." |
| No code entered | CODE_MISSING | "The 4-character code is required for the live proof video." |
| No code issued | NO_ACTIVE_CODE | "No code has been issued for this deal. Request a new code first." |
| Wrong code | CODE_MISMATCH | "The code does not match the one issued for this deal." |
| Code already used | CODE_ALREADY_USED | "This code was already used. Request a new code." |
| Code older than 15 minutes | CODE_EXPIRED | "The code expired after 15 minutes. Request a new code." |
| Recording began before the code | RECORDING_BEFORE_CODE | "The recording must start after the code was issued." |
| Same file twice | DUPLICATE_VIDEO | "This exact video file was already uploaded." |
| Storage or database problem | UPLOAD_FAILED | "The file could not be stored. Please try again." |

### 2.6 Profile
| Field | Rule (database) | Message to show | Real form |
|---|---|---|---|
| Display name | 1 to 80 characters after trimming | "Enter a name of 1 to 80 characters." | |

## 3. Turning database errors into friendly messages
| Database error | Meaning | Show this |
|---|---|---|
| 23514 (check violation) | A value broke a rule (for example length, percent range) | The field message from section 2. If unknown: "Please check the highlighted fields." |
| 23505 (duplicate) | Already exists (serial, dispute, video) | "This already exists." plus the specific message above |
| 42501 (permission denied) | The user may not do this | "You are not allowed to do this." |
| 401 from a function | Not signed in | "Please sign in again." |
| 500 from a function | A bug on our side | "Something went wrong. Please try again." (never show details) |

## 4. How the check with Kyl and Vernald works
For every field above, try these bad inputs in the **real form** and write what happened in the "Real form" column (OK, or the gap):
empty, only spaces, one character too short, one too long, a negative number, zero, 1.234 pesos, letters in a number box, 0% and 150% for offers, a `.txt` file renamed to `.mp4`, a gallery video.

### Gap log
| # | Form / field | What went wrong | Who fixes | Date fixed | Re-tested OK |
|---|---|---|---|---|---|
| 1 | | | | | |

## 5. Open questions for the team
1. Tracking number format and length (couriers: LBC, J&T).
2. A sanity cap on price.
3. Must a listing have at least one unit disclosure and one serial before it goes live?
4. Should the server calculate the report day from the delivery date? (Recommended.)
