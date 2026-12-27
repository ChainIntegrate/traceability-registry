/**
 * Prova in Chromium del collegamento wallet delle pagine (EIP-6963), con
 * wallet simulati: elenco (UP Wallet primo, WalletConnect in fondo, ultimo
 * usato in cima), uso del provider scelto e mai di window.ethereum o del
 * primo annunciato, ripiego senza annunci, rete diversa da LUKSO,
 * disconnessione su accountsChanged, pulsante "Disconnetti" (anche con un
 * provider d'estensione che ha isUpWallet ma non disconnect()), revoca
 * EIP-2255, chiusura della sessione WalletConnect.
 *
 * Avvia da sé un server locale su frontend/. ethers arriva dal backend
 * (cd backend && npm ci); serve Playwright con Chromium. Nessuna richiesta
 * esterna: RPC, IPFS e WalletConnect sono bloccati.
 *
 *   node scripts/test-wallet-picker.js
 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const FRONTEND = path.join(ROOT, "frontend");
const ETHERS = path.join(ROOT, "backend", "node_modules", "ethers", "dist", "ethers.umd.min.js");
const UP = "it.chainintegrate.upwallet";
const ACCOUNT = "0x1111111111111111111111111111111111111111";
const USER_PAGES = ["user-alimentare-bidata.html", "user-alimentare-monodata.html", "user-industria.html"];

if (!fs.existsSync(ETHERS)) {
  console.error("Manca " + path.relative(ROOT, ETHERS) + ": esegui prima  cd backend && npm ci");
  process.exit(1);
}

const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".json": "application/json" };
function startServer() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    const file = url === "/shared/ethers/5.7.2/ethers.umd.min.js" ? ETHERS : path.join(FRONTEND, path.normalize(url).replace(/^(\.\.[/\\])+/, ""));
    if (!file.startsWith(FRONTEND) && file !== ETHERS) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// Wallet simulati, iniettati prima degli script della pagina.
function init({ wallets, legacy, account }) {
  window.__calls = [];
  window.__prov = {};
  const icon = "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="red"/></svg>');
  function mk(name, chain, extra) {
    const ls = {};
    return Object.assign({
      on(e, f) { (ls[e] = ls[e] || []).push(f); }, removeListener() {},
      emit(e, v) { (ls[e] || []).forEach((f) => f(v)); },
      async request({ method }) {
        window.__calls.push(name + ":" + method);
        if (method === "eth_requestAccounts" || method === "eth_accounts") return [account];
        if (method === "eth_chainId") return chain;
        if (method === "net_version") return String(parseInt(chain, 16));
        if (method === "wallet_revokePermissions") { (ls.accountsChanged || []).forEach((f) => f([])); return null; }
        throw Object.assign(new Error("non simulato: " + method), { code: 4200 });
      },
    }, extra || {});
  }
  window.addEventListener("eip6963:requestProvider", () => wallets.forEach(([name, rdns, chain, upFlag]) => {
    const p = window.__prov[rdns] = window.__prov[rdns] || mk(name, chain, upFlag ? { isUpWallet: true } : null);
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { name, rdns, uuid: rdns, icon }, provider: p }) }));
  }));
  if (legacy) window.ethereum = mk("legacy", "0x2a");
  window.alert = (m) => window.__calls.push("ALERT:" + m);
}

let failures = 0;
const ok = (cond, name) => { console.log((cond ? "ok   " : "FAIL ") + name); if (!cond) failures++; };

(async () => {
  const server = await startServer();
  const BASE = "http://127.0.0.1:" + server.address().port + "/";
  const browser = await chromium.launch();

  async function open(opts, page = USER_PAGES[0]) {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    p.errs = [];
    // le letture dal contratto non sono simulate: i loro errori non contano
    p.on("pageerror", (e) => { if (!/CALL_EXCEPTION/.test(e.message)) p.errs.push(e.message); });
    await p.route((url) => !url.href.startsWith(BASE), (r) => r.abort());
    await p.addInitScript(init, Object.assign({ wallets: [], legacy: false, account: ACCOUNT }, opts));
    await p.goto(BASE + page);
    p.ctx = ctx;
    return p;
  }
  const names = (p) => p.$$eval(".tw-item .tw-name", (els) => els.map((e) => e.childNodes[0].textContent));
  const calls = (p) => p.evaluate(() => window.__calls);
  const pick = async (p, label) => { await p.click("#connectBtn"); await p.waitForSelector(".tw-item"); await p.click(`.tw-item:has-text("${label}")`); };

  // --- elenco, scelta, scelta ricordata ---------------------------------------
  let p = await open({ wallets: [["MetaMask", "io.metamask", "0x2a"], ["Universal Profiles", "io.universaleverything", "0x2a"], ["UP Wallet", UP, "0x2a"]], legacy: true });
  await p.click("#connectBtn"); await p.waitForSelector(".tw-item");
  let n = await names(p);
  ok(n[0] === "UP Wallet" && n[n.length - 1] === "WalletConnect" && n.length === 4, "elenco: UP Wallet primo, WalletConnect ultimo, niente voce di ripiego (" + n + ")");
  ok((await p.textContent(".tw-hint")) === "", "nessun suggerimento se UP Wallet è annunciato");
  ok((await p.$$(".tw-item img.tw-ico")).length === 3, "icone data: mostrate");
  await p.click('.tw-item:has-text("Universal Profiles")');
  await p.waitForSelector("#disconnectBtn", { state: "visible" });
  let c = await calls(p);
  ok(c.includes("Universal Profiles:eth_requestAccounts") && !c.some((x) => /^(MetaMask|legacy|UP Wallet):eth_requestAccounts/.test(x)), "usa il provider scelto, non window.ethereum né il primo annunciato");
  await p.evaluate(() => window.__prov["io.universaleverything"].emit("accountsChanged", []));
  await p.waitForTimeout(300);
  ok(!(await p.isVisible("#disconnectBtn")), "accountsChanged vuoto → disconnesso");
  await p.reload(); await p.click("#connectBtn"); await p.waitForSelector(".tw-item");
  n = await names(p);
  ok(n[0] === "Universal Profiles" && (await p.$$(".tw-last")).length === 1, "ultima scelta in cima, con \"ultimo usato\"");
  await p.click(".tw-cancel");
  ok((await p.$$(".tw-back")).length === 0, "Annulla chiude l'elenco");
  ok(p.errs.length === 0, "nessun errore JS " + p.errs.join(" | "));
  await p.ctx.close();

  // --- nessun annuncio: voce di ripiego e suggerimento -------------------------
  p = await open({ legacy: true });
  await p.click("#connectBtn"); await p.waitForSelector(".tw-item");
  ok((await names(p)).join() === "Estensione del browser,WalletConnect", "senza annunci: \"Estensione del browser\" + WalletConnect");
  ok((await p.textContent(".tw-hint")).includes("Siti collegati"), "suggerimento \"Siti collegati\" se UP Wallet manca");
  await p.ctx.close();

  // --- rete diversa da LUKSO ---------------------------------------------------
  p = await open({ wallets: [["UP Wallet", UP, "0x1"]] });
  await pick(p, "UP Wallet"); await p.waitForTimeout(800);
  c = await calls(p);
  ok(c.some((x) => x.startsWith("ALERT:") && x.includes("rete diversa")) && !(await p.isVisible("#disconnectBtn")), "rete diversa → avviso e nessun collegamento");
  await p.ctx.close();

  // --- tutte le pagine: scelta, Disconnetti, revoca, WalletConnect --------------
  for (const page of USER_PAGES) {
    for (const upFlag of [true, false]) {
      p = await open({ wallets: [["UP Wallet", UP, "0x2a", upFlag], ["MetaMask", "io.metamask", "0x2a"]], legacy: true }, page);
      const tag = page + (upFlag ? " [isUpWallet]" : "");
      await pick(p, "UP Wallet");
      await p.waitForSelector("#disconnectBtn", { state: "visible" });
      ok(!(await calls(p)).some((x) => /^(MetaMask|legacy):eth_requestAccounts/.test(x)), tag + ": provider scelto");
      await p.click("#disconnectBtn"); await p.waitForTimeout(300);
      ok(!(await p.isVisible("#disconnectBtn")) && await p.isVisible("#connectBtn") && await p.isVisible("#welcomeCard"), tag + ": Disconnetti torna alla schermata iniziale");
      ok((await calls(p)).includes("UP Wallet:wallet_revokePermissions"), tag + ": revoca chiesta al wallet");
      if (!upFlag) {
        await p.evaluate((account) => {
          window.TraceabilityWalletConnect.connect = async (o) => {
            window.__calls.push("WC:" + o.projectId);
            return { isWalletConnect: true, isUpWallet: true, on() {}, removeListener() {},
              disconnect: async () => { window.__calls.push("WC_DISCONNECT"); },
              request: async ({ method }) => {
                window.__calls.push("wc:" + method);
                if (/accounts/i.test(method)) return [account];
                if (method === "eth_chainId") return "0x2a";
                if (method === "net_version") return "42";
                throw Object.assign(new Error("non simulato: " + method), { code: 4200 });
              } };
          };
        }, ACCOUNT);
        await pick(p, "WalletConnect");
        await p.waitForSelector("#disconnectBtn", { state: "visible" });
        ok((await calls(p)).includes("WC:8637086b2116ef7e5999e0fd0bcd147f"), page + ": WalletConnect con il project ID");
        await p.click("#disconnectBtn"); await p.waitForTimeout(300);
        c = await calls(p);
        ok(c.includes("WC_DISCONNECT") && !c.includes("wc:wallet_revokePermissions") && !(await p.isVisible("#disconnectBtn")), page + ": Disconnetti chiude la sessione WalletConnect");
      }
      ok(p.errs.length === 0, tag + ": nessun errore JS " + p.errs.join(" | "));
      await p.ctx.close();
    }
  }

  // --- admin: niente WalletConnect ----------------------------------------------
  p = await open({ wallets: [["UP Wallet", UP, "0x2a"], ["MetaMask", "io.metamask", "0x2a"]], legacy: true }, "admin.html");
  await p.click("#connectBtn"); await p.waitForSelector(".tw-item");
  n = await names(p);
  ok(n.join() === "UP Wallet,MetaMask", "admin: elenco senza WalletConnect");
  await p.click('.tw-item:has-text("UP Wallet")'); await p.waitForTimeout(800);
  ok((await calls(p)).some((x) => x === "UP Wallet:eth_requestAccounts"), "admin: provider scelto");
  ok(p.errs.length === 0, "admin: nessun errore JS " + p.errs.join(" | "));
  await p.ctx.close();

  // --- testi WalletConnect per l'app sul telefono --------------------------------
  const wc = fs.readFileSync(path.join(FRONTEND, "traceability-walletconnect.js"), "utf8");
  ok(wc.includes("apri l'app UP Wallet") && wc.includes("inquadra il codice"), "testi WalletConnect per l'app sul telefono");

  await browser.close();
  server.close();
  console.log(failures === 0 ? "\nTutti i test superati." : "\n" + failures + " test falliti.");
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => { console.error(err); process.exit(1); });
