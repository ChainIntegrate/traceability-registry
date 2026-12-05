/**
 * Scelta del wallet con cui collegarsi (EIP-6963).
 *
 * Ogni wallet del browser si annuncia con l'evento "eip6963:announceProvider"
 * (nome, icona, rdns, provider): UP Wallet di ChainIntegrate
 * (it.chainintegrate.upwallet), l'estensione Universal Profiles di LUKSO,
 * MetaMask, Rabby… Non si dà per scontato che il wallet giusto sia
 * window.ethereum o il primo annunciato: con più wallet installati si
 * aprirebbe quello sbagliato. Si mostra l'elenco e si usa il provider scelto;
 * l'ultima scelta resta in cima.
 *
 * WalletConnect resta una voce dell'elenco: serve all'app UP Wallet sul
 * telefono (e a chi non ha estensioni).
 *
 * UP Wallet (estensione) si offre solo ai siti che l'utente ha collegato nel
 * suo pannello "Siti collegati": se manca, la finestra lo spiega.
 */
(function (global) {
  "use strict";

  const STORE_KEY = "traceability.lastWallet";
  const UP_WALLET_RDNS = "it.chainintegrate.upwallet";

  const TEXTS = {
    it: {
      title: "Scegli il wallet",
      intro: "Con quale wallet vuoi collegare la Universal Profile dell'azienda?",
      last: "ultimo usato",
      walletConnect: "WalletConnect",
      walletConnectSub: "app UP Wallet sul telefono o altro wallet",
      legacy: "Estensione del browser",
      none: "Nessun wallet trovato in questo browser.",
      hint: "Non vedi UP Wallet? Apri l'estensione, collega questo sito nel pannello \"Siti collegati\" e ricarica la pagina.",
      cancel: "Annulla",
    },
    en: {
      title: "Choose your wallet",
      intro: "Which wallet do you want to connect the company's Universal Profile with?",
      last: "last used",
      walletConnect: "WalletConnect",
      walletConnectSub: "UP Wallet app on your phone or another wallet",
      legacy: "Browser extension",
      none: "No wallet found in this browser.",
      hint: "Don't see UP Wallet? Open the extension, connect this site in the \"Connected sites\" panel and reload the page.",
      cancel: "Cancel",
    },
  };

  let getLang = () => "it";
  const tt = (k) => (TEXTS[getLang()] || TEXTS.it)[k] || TEXTS.it[k] || k;

  const store = {
    get() { try { return global.localStorage.getItem(STORE_KEY); } catch (e) { return null; } },
    set(v) { try { global.localStorage.setItem(STORE_KEY, v); } catch (e) { /* storage non disponibile */ } },
  };

  // ---- wallet annunciati -----------------------------------------------------
  const announced = new Map(); // rdns (o uuid) -> { info, provider }
  const listeners = new Set();
  function onAnnounce(event) {
    const d = event && event.detail;
    if (!d || !d.info || !d.provider || typeof d.provider.request !== "function") return;
    const key = String(d.info.rdns || d.info.uuid || d.info.name || "");
    if (!key || announced.has(key)) return; // un wallet per rdns: il primo annuncio vince
    announced.set(key, d);
    listeners.forEach((f) => { try { f(); } catch (e) { /* listener */ } });
  }
  global.addEventListener("eip6963:announceProvider", onAnnounce);
  function requestProviders() { global.dispatchEvent(new Event("eip6963:requestProvider")); }
  requestProviders();

  // Icona: solo immagini incorporate (data:image/...), come prevede EIP-6963:
  // niente URL esterni (tracciamento) né altro.
  function safeIcon(icon) {
    return typeof icon === "string" && /^data:image\/(svg\+xml|png|jpeg|webp|gif)[;,]/i.test(icon) ? icon : null;
  }

  /** Voci dell'elenco: wallet annunciati (UP Wallet per primo), estensione
   * "vecchio stile" se nessuno si annuncia ma window.lukso/ethereum c'è,
   * WalletConnect. L'ultimo usato va in cima. */
  function entries(walletConnect) {
    const list = Array.from(announced.entries()).map(([key, d]) => ({
      id: key, name: String(d.info.name || key), icon: safeIcon(d.info.icon), provider: d.provider, info: d.info,
    }));
    list.sort((a, b) => (b.id === UP_WALLET_RDNS) - (a.id === UP_WALLET_RDNS));
    const legacy = global.lukso || global.ethereum;
    if (list.length === 0 && legacy) list.push({ id: "legacy", name: tt("legacy"), icon: null, provider: legacy, info: null });
    if (walletConnect) list.push({ id: "walletconnect", name: tt("walletConnect"), sub: tt("walletConnectSub"), icon: null, walletConnect: true });
    const last = store.get();
    const i = list.findIndex((e) => e.id === last);
    if (i > 0) list.unshift(list.splice(i, 1)[0]);
    return list;
  }

  const CSS = `
.tw-back{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:1000;padding:16px}
.tw-modal{background:#fff;color:#222;border-radius:12px;max-width:420px;width:100%;max-height:90vh;overflow:auto;padding:18px 20px;box-shadow:0 8px 30px rgba(0,0,0,.25);font-size:.92rem}
.tw-modal h2{margin:0 0 6px;font-size:1.1rem}
.tw-list{display:flex;flex-direction:column;gap:8px;margin:12px 0}
.tw-item{display:flex;align-items:center;gap:12px;width:100%;text-align:left;padding:10px 12px;border:1px solid #d6dde8;border-radius:10px;background:#fbfcfe;cursor:pointer;font:inherit;color:inherit}
.tw-item:hover{border-color:#1e6bff;background:#f0f5ff}
.tw-ico{width:32px;height:32px;border-radius:8px;flex-shrink:0;object-fit:contain;background:#eef3fc;display:flex;align-items:center;justify-content:center;font-weight:700;color:#1e6bff}
.tw-name{font-weight:600}
.tw-sub{display:block;font-size:.78rem;color:#666;font-weight:400}
.tw-last{margin-left:auto;font-size:.72rem;color:#1e6bff;background:#e9f0ff;border-radius:999px;padding:2px 8px;white-space:nowrap}
.tw-dim{color:#666;font-size:.8rem;margin-top:6px}
.tw-btns{display:flex;justify-content:flex-end;margin-top:12px}
.tw-btns button{padding:7px 12px;border-radius:6px;border:1px solid #bbb;background:#f5f5f5;cursor:pointer}
`;
  function addCss() {
    if (document.getElementById("twWalletsCss")) return;
    const st = document.createElement("style");
    st.id = "twWalletsCss";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /**
   * Mostra l'elenco dei wallet e aspetta la scelta.
   * @param {object} p
   * @param {function(): string} [p.lang] lingua corrente ("it"/"en")
   * @param {boolean} [p.walletConnect] mostra la voce WalletConnect
   * @returns {Promise<{kind:"injected", provider, info}|{kind:"walletconnect"}|null>}
   */
  function choose({ lang, walletConnect } = {}) {
    if (lang) getLang = lang;
    requestProviders(); // un wallet collegato dopo il caricamento può annunciarsi ora
    addCss();
    const back = document.createElement("div");
    back.className = "tw-back";
    back.innerHTML = "<div class='tw-modal' role='dialog' aria-modal='true'><h2></h2><div class='tw-intro'></div>" +
      "<div class='tw-list'></div><div class='tw-dim tw-hint'></div><div class='tw-btns'><button type='button' class='tw-cancel'></button></div></div>";
    const $ = (s) => back.querySelector(s);
    $("h2").textContent = tt("title");
    $(".tw-intro").textContent = tt("intro");
    $(".tw-cancel").textContent = tt("cancel");
    document.body.appendChild(back);

    return new Promise((resolve) => {
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        listeners.delete(render);
        back.remove();
        resolve(value);
      };
      function render() {
        const list = entries(walletConnect);
        const last = store.get();
        const box = $(".tw-list");
        box.textContent = "";
        if (list.length === 0) {
          const p = document.createElement("div");
          p.className = "tw-dim";
          p.textContent = tt("none");
          box.appendChild(p);
        }
        list.forEach((e) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "tw-item";
          if (e.icon) {
            const img = document.createElement("img");
            img.className = "tw-ico";
            img.alt = "";
            img.src = e.icon;
            btn.appendChild(img);
          } else {
            const ph = document.createElement("span");
            ph.className = "tw-ico";
            ph.textContent = e.walletConnect ? "WC" : e.name.slice(0, 1).toUpperCase();
            btn.appendChild(ph);
          }
          const label = document.createElement("span");
          label.className = "tw-name";
          label.textContent = e.name; // nome dal wallet: solo testo
          if (e.sub) {
            const sub = document.createElement("span");
            sub.className = "tw-sub";
            sub.textContent = e.sub;
            label.appendChild(sub);
          }
          btn.appendChild(label);
          if (e.id === last) {
            const badge = document.createElement("span");
            badge.className = "tw-last";
            badge.textContent = tt("last");
            btn.appendChild(badge);
          }
          btn.addEventListener("click", () => {
            store.set(e.id);
            finish(e.walletConnect ? { kind: "walletconnect" } : { kind: "injected", provider: e.provider, info: e.info });
          });
          box.appendChild(btn);
        });
        // Suggerimento per UP Wallet solo se non è tra quelli annunciati
        $(".tw-hint").textContent = announced.has(UP_WALLET_RDNS) ? "" : tt("hint");
      }
      listeners.add(render);
      render();
      $(".tw-cancel").addEventListener("click", () => finish(null));
      back.addEventListener("click", (ev) => { if (ev.target === back) finish(null); });
    });
  }

  global.TraceabilityWallets = { choose, UP_WALLET_RDNS, _entries: entries };
})(typeof window !== "undefined" ? window : globalThis);
