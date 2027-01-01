import "dotenv/config";
import { generateKeyPair, keyFingerprint, publicKeyOf } from "../modules/connect/protocol";

/**
 * npm run connect:keys
 *  - CENTRAL_SIGNING_PRIVATE_KEY is already set in .env -> prints only the PUBLIC key + fingerprint (what each school installation must pin).
 *  - not set yet -> creates a new key pair and prints the line for .env (the private key is shown ONCE here, never stored by this script).
 * It reads no database and writes no file.
 */
const existing = (process.env.CENTRAL_SIGNING_PRIVATE_KEY ?? "").trim();
if (existing) {
  const pub = publicKeyOf(existing);
  console.log("Central's connection key is configured.\n");
  console.log("PUBLIC key (give it to the school owner; it is not secret):\n" + pub);
  console.log("\nFingerprint (compare by eye):", keyFingerprint(pub));
} else {
  const k = generateKeyPair();
  console.log("A new Central connection key was created. Put this line in backend/.env (SECRET: keep it only there, never in git, chat or e-mail):\n");
  console.log(`CENTRAL_SIGNING_PRIVATE_KEY=${k.privateKey}\n`);
  console.log("PUBLIC key (not secret; each school installation pins it as MADAR_CENTRAL_PUBLIC_KEY):\n" + k.publicKey);
  console.log("\nFingerprint (compare by eye):", keyFingerprint(k.publicKey));
  console.log("\nRestart Central after saving .env. If you change this key later, EVERY installation must pin the new public key.");
}
