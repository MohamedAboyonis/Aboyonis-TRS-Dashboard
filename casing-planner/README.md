# Casing Running Planner

One file, `casing-planner.html`. Copy it to a laptop and open it in Chrome, Edge or Safari. It needs no internet, server or install. It opens with a sample 9-5/8" job.

Jobs are saved in the browser's local storage, on that device and browser only. Use **Backup** to keep a copy or move jobs to another device, and **Restore** to load it.

**iPad:** the Files app preview does not run the app. Serve the file from a web address and open it in Safari.

## Tally import

CSV or `.xlsx` (first sheet) with the columns `Joint #`, `Length (m)` or `Length (ft)`, `Type`, `Centralizer`. Rows are in **running order**: the first row goes in the hole first. Types: Casing, Pup Joint, Float Shoe, Float Collar, Stage Collar, Landing Joint. Old `.xls` files must be saved as `.xlsx` or CSV.

## What the numbers are, and what to verify

| Item | Basis | Before the job |
|---|---|---|
| Sizes, weights, grades | Common API 5CT casing, 4-1/2" to 20" | Match the mill certificate |
| STC / LTC torque | Optimum = 1 % of joint strength from the API 5C3 round-thread formula with approximate thread lengths; window 75–125 % | Check against API RP 5C1 or the maker's sheet, then tick **Torques checked** |
| BTC torque | Placeholder only. BTC is made up to the triangle mark | Set from the first joints on the rig |
| Premium torque | Not filled in | Enter from the maker's sheet |
| Buoyancy | `1 − MW / 65.5`, pipe filled with the same mud | |
| Pickup / slack-off | Soft-string torque and drag (Johancsik), one kick-off, build and hold | Excludes buckling, surge, hole cleaning and other doglegs. It does not replace the engineering model |
| Tool checks | Green < 75 %, amber 75–85 %, red > 85 % of rating | |
| Tension design factor | Lower of pipe body yield and connection rating ÷ max pickup; amber < 1.6, red < 1.3 | For BTC / premium, enter the connection rating |

## Change it

Sources are in `src/`. After editing, run `npm run test:casing` (rebuilds the file and runs the engine tests).
