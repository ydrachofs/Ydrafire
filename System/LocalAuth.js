// Sessao do WhatsApp 100% local (System/session/<sessionId>/).
// Sem MongoDB: se apagar a pasta, escaneia o QR de novo.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { useMultiFileAuthState } from "@whiskeysockets/baileys";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SESSION_BASE_DIR = path.join(__dirname, "session");

export default class LocalAuth {
  constructor(sessionId) {
    this.sessionId = sessionId;
    this.dir = path.join(SESSION_BASE_DIR, sessionId);
  }

  async init() {
    console.log(`[ A.P.E.X ] Starting session: "${this.sessionId}" (local)`);
    const localExists = await fs.promises
      .access(path.join(this.dir, "creds.json"))
      .then(() => true)
      .catch(() => false);
    console.log(
      localExists
        ? `[ A.P.E.X ] [${this.sessionId}] Local session found ✓`
        : `[ A.P.E.X ] [${this.sessionId}] No existing session found — QR scan required.`,
    );
    await fs.promises.mkdir(this.dir, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(this.dir);
    const clearState = async () => {
      await fs.promises.rm(this.dir, { recursive: true, force: true });
      console.log(`[ A.P.E.X ] Session cleared from local storage.`);
    };
    return { state, saveCreds, clearState };
  }
}
