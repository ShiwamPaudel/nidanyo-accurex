import { appendFileSync, existsSync, readFileSync } from "fs";
import { generateVAPIDKeys } from "web-push";

/**
 * Generates the VAPID key pair that signs push notifications and adds it to
 * .env.local (git-ignored). Copy the same two values to the hosting provider.
 *
 *   npm run push:keys
 *
 * Run once per lab. Never replaces existing keys: new keys disconnect every
 * device that has notifications turned on.
 */
const FILE = ".env.local";
const current = existsSync(FILE) ? readFileSync(FILE, "utf8") : "";

if (/^VAPID_(PUBLIC|PRIVATE)_KEY=/m.test(current)) {
  console.log(`${FILE} already has VAPID keys. Nothing changed.`);
} else {
  const { publicKey, privateKey } = generateVAPIDKeys();
  const gap = current && !current.endsWith("\n") ? "\n" : "";
  appendFileSync(FILE, `${gap}VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\n`);
  console.log(`VAPID keys added to ${FILE}.`);
}
