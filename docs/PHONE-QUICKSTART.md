# Open Monika Engineers on your Android phone

Do these in order. Nothing needs to be opened on the laptop; the servers are already running in the background.

## Part 1 – Connect the phone to your private network
1. Play Store → install **Tailscale**.
2. Open it and sign in with the **same account** you approved on the laptop (the one that owns `monika-dev`). Allow the VPN prompt.
3. Turn the big switch **on**. You should see **monika-dev** in the device list.

## Part 2 – Check the private route
1. Open **Chrome** on the phone (Tailscale still on).
2. Go to: `https://monika-dev.tailc13e06.ts.net/api/method/ping`
3. You should see `{"message":"pong"}` and a padlock. If not, stop and tell me.

## Part 3 – Open the app
1. Play Store → install **Expo Go** and open it.
2. Tap **Enter URL manually**.
3. Type exactly: `exps://monika-dev.tailc13e06.ts.net:8443`
4. Tap **Connect**. The first load takes about a minute.
5. Sign in as `sales.test@example.test`. The password is in `backend/dev-user.env` on the laptop (open the file there; don't paste it into chat).

## What to try after signing in
1. **Customers** tab: 4 customers; search "synthetic" → 1.
2. **Products** tab: 3 items.
3. Account → **Sign out**, then sign in as `stock.test@example.test` (password in the same file).
4. **Scan** tab: type `SYN-VFD-00001` and tap **Look up** → VFD with status and stock. Then scan a QR / Code 128 label of that text with the camera.
5. As the sales user the same lookup should say **No access** (correct for that role).

## If it breaks
Tell me the part number and the exact message (or a screenshot).

## When you restart the laptop
1. `scripts\dev-up.ps1`
2. `scripts\tailscale-up.ps1`
3. `wsl -d monika-dev -- bash /mnt/d/new_monika_erp/platform/scripts/tailscale-wsl.sh serve`
4. `scripts\mobile-dev.ps1`

## iPhone notes (the same steps work; Expo Go runs on an iPhone without an Apple developer account)
- Install **Tailscale** and **Expo Go** from the **App Store** instead of the Play Store.
- If Expo Go has no "Enter URL manually": in **Safari** type `exps://monika-dev.tailc13e06.ts.net:8443` in the address bar and accept "Open in Expo Go".
- Allow **Camera** when Expo Go asks the first time (needed for scanning).
