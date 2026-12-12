// Installation facultative. Le navigateur garde la décision finale.
(() => {
  "use strict";
  const ua = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR/.test(ua);
  const edge = /Edg\//.test(ua);
  const mode = matchMedia("(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui), (display-mode: window-controls-overlay)");
  const key = "sama.install.later";
  let pending, busy = false, installed = false, until = 0, language = "fr";
  const cards = [];
  const words = {
    fr: {
      title:"SAMA BUSINESS en un geste", mobile:"Ajoutez l’application à votre écran d’accueil.", desktop:"Ouvrez l’application depuis votre ordinateur, sans chercher l’onglet.",
      install:"Installer", help:"Comment installer ?", later:"Plus tard", close:"Fermer", compact:"Installer SAMA BUSINESS",
      ios:["Dans Safari, touchez Partager (le carré avec une flèche vers le haut). Si besoin, ouvrez d’abord le menu …", "Choisissez « Sur l’écran d’accueil ». Si l’option manque, touchez « Modifier les actions » pour l’ajouter.", "Activez « Ouvrir comme app » si proposé, puis touchez « Ajouter »."],
      android:["Dans Chrome, ouvrez le menu ⋮.", "Touchez « Ajouter à l’écran d’accueil » ou « Installer l’application ».", "Confirmez avec « Installer » ou « Ajouter »."],
      mac:["Dans Safari, ouvrez le menu Fichier.", "Choisissez « Ajouter au Dock », puis « Ajouter ». Si l’option manque, essayez Chrome."],
      edge:["Dans Edge, ouvrez le menu … puis Applications.", "Choisissez l’option d’installation de ce site et confirmez."],
      desktopGuide:["Ouvrez ce site dans Chrome ou Edge.", "Cliquez sur l’icône d’installation dans la barre d’adresse si elle apparaît, puis confirmez. Dans Chrome, regardez aussi dans ⋮ puis « Caster, enregistrer et partager »."]
    },
    en: {
      title:"SAMA BUSINESS in one tap", mobile:"Add the app to your home screen.", desktop:"Open the app directly from your computer.",
      install:"Install", help:"How to install", later:"Later", close:"Close", compact:"Install SAMA BUSINESS",
      ios:["In Safari, tap Share (square with an up arrow). Open … first if needed.", "Choose Add to Home Screen. If missing, use Edit Actions.", "Enable Open as Web App if available, then tap Add."],
      android:["In Chrome, open the ⋮ menu.", "Choose Add to Home screen or Install app.", "Tap Install or Add."],
      mac:["In Safari, open File.", "Select Add to Dock, then Add. If unavailable, try Chrome."],
      edge:["In Edge, open … then Apps.", "Select the option to install this site and confirm."],
      desktopGuide:["Open this site in Chrome or Edge.", "Click the install icon in the address bar if available and confirm. In Chrome, also check ⋮ then Cast, save, and share."]
    },
    wo: {
      title:"Ubbi SAMA BUSINESS ci benn bës", mobile:"Yokk app bi ci séetu dalal bi.", desktop:"Ubbi app bi ci sa ordinatëër.",
      install:"Samp", help:"Naka lañu koy sampe ?", later:"Ci kanam", close:"Tëj", compact:"Samp SAMA BUSINESS",
      ios:["Ci Safari, bës « Partager » (xàll bi jëm ci kaw). Su laajee, ubbi …", "Tànn « Sur l’écran d’accueil ». Soo ko gisul, bës « Modifier les actions ».", "Tàmbalil « Ouvrir comme app » su feeñee, ba noppi bës « Ajouter »."],
      android:["Ci Chrome, ubbi menu ⋮.", "Tànn « Ajouter à l’écran d’accueil » walla « Installer l’application ».", "Bës « Installer » walla « Ajouter »."],
      mac:["Ci Safari, ubbi « Fichier ».", "Tànn « Ajouter au Dock », bës « Ajouter ». Soo ko gisul, jéemal Chrome."],
      edge:["Ci Edge, ubbi … ba noppi « Applications ».", "Tànn li lay may nga samp sit bi, ba noppi dëggal."],
      desktopGuide:["Ubbi sit bi ci Chrome walla Edge.", "Bës màndargay samp bi ci wetu màkkaan bi su feeñee, ba noppi dëggal. Ci Chrome, xoolal itam ci menu ⋮."]
    }
  };
  function standalone() { return installed || mode.matches || navigator.standalone === true; }
  function remember() {
    until = Date.now() + 7 * 86400000;
    try { localStorage.setItem(key,String(until)); } catch {}
    cards.forEach(c => c.open = false);
    render();
  }
  async function request(card) {
    if (busy || standalone()) return;
    if (card.open || !pending) {
      card.open = !card.open;
      render();
      return;
    }
    const event = pending;
    pending = null;
    busy = true;
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice?.outcome === "accepted") { installed = true; remember(); }
      else remember();
    } catch { card.open = true; }
    finally { busy = false; render(); }
  }
  function render() {
    const copy = ['wo','en'].includes(language) ? words[language] : words.fr;
    const guide = apple ? copy.ios : android ? copy.android : edge ? copy.edge : safari && /Mac/.test(ua) ? copy.mac : copy.desktopGuide;
    for (const c of cards) {
      c.host.hidden = standalone();
      const compact = until > Date.now() && !c.open;
      c.box.classList.toggle("compact",compact);
      c.title.textContent = copy.title;
      c.desc.textContent = apple || android ? copy.mobile : copy.desktop;
      c.action.textContent = c.open ? copy.close : compact ? copy.compact : pending ? copy.install : copy.help;
      c.action.setAttribute("aria-expanded",String(c.open));
      c.later.hidden = c.open || compact;
      c.later.textContent = copy.later;
      c.list.hidden = !c.open;
      c.list.replaceChildren(...guide.map(text => {
        const item = document.createElement("li");
        item.textContent = text;
        return item;
      }));
    }
  }
  addEventListener("beforeinstallprompt",event => {
    if (standalone() || !cards.length) return;
    event.preventDefault();
    pending = event;
    render();
  });
  addEventListener("appinstalled",()=>{ installed = true; pending = null; remember(); });
  mode.addEventListener?.("change",render);
  addEventListener("pageshow",render);
  try { until = Number(localStorage.getItem(key)); language = localStorage.getItem("sama_language") || "fr"; } catch {}
  const select = document.getElementById("language");
  select?.addEventListener("change",()=>{ language = select.value; render(); });
  for (const host of document.querySelectorAll("sama-install")) {
    const root = host.attachShadow({mode:"open"});
    root.innerHTML = `<style>
      :host{display:block;margin:14px 0;min-width:0;text-align:left}
      :host([hidden]),[hidden]{display:none!important}
      section{color:#103e32;border:1px solid #cbded5;background:#f2f8f5;border-radius:16px;padding:14px;display:flex;flex-wrap:wrap;align-items:center;gap:12px;font:14px/1.45 system-ui,sans-serif;overflow-wrap:anywhere}
      header{display:flex;align-items:center;flex:1 1 245px;gap:12px;min-width:0}
      img{height:46px;width:46px;background:white;border-radius:12px;border:1px solid #dfc487;object-fit:contain}
      strong{font-size:15px}span{display:block;color:#405e56;margin-top:2px}
      footer{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
      button{min-height:44px;padding:9px 12px;border:none;border-radius:10px;cursor:pointer;font:600 14px system-ui;color:#174a3c;background:transparent}
      button:first-child{background:#114939;color:white}
      button:focus-visible{outline:3px solid #b1872e;outline-offset:2px}
      ol{flex-basis:100%;padding:10px 0 0 22px;margin:0;border-top:1px solid #cbded5}
      li+li{margin-top:7px}li::marker{font-weight:bold}
      .compact{padding:0;border:0;background:none}.compact header{display:none}
      .compact button:first-child{padding:0;background:none;color:#115342;text-decoration:underline}
    </style><section><header><img alt="" src="assets/clean_modern_app_icon_style_logo_on_a_white_backgr.png"><div><strong></strong><span></span></div></header>
    <footer><button type="button" aria-controls="steps"></button><button type="button"></button></footer>
    <ol id="steps" hidden></ol></section>`;
    const find = selector => root.querySelector(selector);
    const c = {host,open:false,box:find("section"),title:find("strong"),desc:find("span"),action:find("button"),later:find("button:last-child"),list:find("ol")};
    c.action.onclick = () => request(c);
    c.later.onclick = remember;
    cards.push(c);
  }
  render();
})();
