// Générateur du site statique « Le Grimoire de Minuit »
import fs from "fs";
import path from "path";
import vm from "vm";
import http from "http";
import crypto from "crypto";
import { createRequire } from "module";
const require = createRequire(import.meta.url);

const ROOT = process.cwd();
const SITE = "https://grimoire.endam-digital.com";
const RAW = path.join(ROOT, "build-raw");
const OUT = path.join(ROOT, "docs");
const TODAY = new Date().toISOString().slice(0, 10);
const rm = (p) => fs.rmSync(p, { recursive: true, force: true });
const mk = (p) => fs.mkdirSync(p, { recursive: true });
const write = (p, s) => { mk(path.dirname(p)); fs.writeFileSync(p, s); };

/* ---------- données ---------- */
const SLUG_JS = `
function gmSlug(s){return String(s).normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase().replace(/œ/g,"oe").replace(/æ/g,"ae").replace(/[’']/g,"-").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").replace(/^(le|la|les|l)-/,"")}
SPELLS.forEach(function(s){s.slug=gmSlug(s.n)});
RIT.forEach(function(r){r.slug=gmSlug(r.n)});
SAB.forEach(function(s){s.slug=s.id});
`;
const dataFiles = ["spells1.js", "spells2.js", "spells3.js", "history.js", "practice.js", "samhain.js", "sources.js", "ingredients.js", "images.js"];
const dataSrc = dataFiles.map((f) => fs.readFileSync(path.join(ROOT, "src", f), "utf8")).join("\n") + "\n" + SLUG_JS;
const ctx = { window: {} };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(dataSrc, ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "src", "dossiers.js"), "utf8"), ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "src", "lettres.js"), "utf8"), ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "src", "test.js"), "utf8"), ctx);
const { TEST_TYPES, TEST_Q } = ctx;
const { CHAPTERS, SPELLS, RIT, SAB, TOOLS, RECIPES, ERAS, FIGURES, GLOSS, DOSSIERS, INGREDIENTS, IMGMETA, IMGPLACE, LETTRES, ERAS: ERAS_, TAROT } = ctx;
/* version anglaise : traductions dans src/en/*.js (mêmes identifiants que les sorts français) */
const ENDIR = path.join(ROOT, "src", "en");
vm.runInContext(fs.readdirSync(ENDIR).filter((f) => f.endsWith(".js")).sort().map((f) => fs.readFileSync(path.join(ENDIR, f), "utf8")).join("\n"), ctx);
const { SPELLS_EN, CHAPTERS_EN, SAB_EN, RIT_EN, DOSSIERS_EN = {}, ERAS_EN, FIGURES_EN, FIG_GROUPS_EN, GLOSS_EN, ING_EN, CAPS_EN = {}, DAYS_EN, COLORS_EN, ELEMENTS_EN, HERBS_EN, STONES_EN, MOONS_EN, PHASES_EN, CANDLE_EN, SYMBOLS_EN, TAROT_EN, TOOLS_EN, RECIPES_EN } = ctx;
const figEN = (key, cls) => fig(key, cls, "en");
const capEN = (key) => CAPS_EN[key] || (IMG[key] || {}).cap || "";
const enOf = (s) => SPELLS_EN[s.id];
const enSpellUrl = (s) => `/en/spells/${SPELLS_EN[s.id].slug}/`;
// correspondances français <-> anglais (balises hreflang et drapeau)
const ALT_FR_EN = { "/": "/en/", "/sorts/": "/en/spells/" };
for (const s of SPELLS) if (SPELLS_EN[s.id]) ALT_FR_EN[`/sorts/${s.slug}/`] = enSpellUrl(s);
if (SAB_EN) { ALT_FR_EN["/sabbats/"] = "/en/sabbats/"; for (const sb of SAB) if (SAB_EN[sb.id]) ALT_FR_EN[`/sabbats/${sb.slug}/`] = `/en/sabbats/${SAB_EN[sb.id].slug}/`; }
if (Object.keys(DOSSIERS_EN).length) { ALT_FR_EN["/dossiers/"] = "/en/dossiers/"; for (const d of DOSSIERS) if (DOSSIERS_EN[d.slug]) ALT_FR_EN[`/dossiers/${d.slug}/`] = `/en/dossiers/${DOSSIERS_EN[d.slug].slug}/`; }
if (ERAS_EN) ALT_FR_EN["/histoire/"] = "/en/history/";
if (DAYS_EN) ALT_FR_EN["/correspondances/"] = "/en/correspondences/";
if (TAROT_EN) ALT_FR_EN["/divination/"] = "/en/divination/";
if (TOOLS_EN) ALT_FR_EN["/outils/"] = "/en/tools/";
if (RECIPES_EN) ALT_FR_EN["/recettes/"] = "/en/recipes/";
if (FIGURES_EN) ALT_FR_EN["/figures/"] = "/en/figures/";
ALT_FR_EN["/livres/"] = "/en/books/";
ALT_FR_EN["/nouveautes/"] = "/en/whats-new/";
ALT_FR_EN["/quelle-sorciere-es-tu/"] = "/en/what-kind-of-witch-are-you/";
if (GLOSS_EN) ALT_FR_EN["/glossaire/"] = "/en/glossary/";
if (ING_EN) { ALT_FR_EN["/ingredients/"] = "/en/plants-and-stones/"; for (const i of INGREDIENTS) if (ING_EN[i.slug]) ALT_FR_EN[`/ingredients/${i.slug}/`] = `/en/plants-and-stones/${ING_EN[i.slug].slug}/`; }
if (RIT_EN) { ALT_FR_EN["/rituels/"] = "/en/rituals/"; for (const r of RIT) if (RIT_EN[r.id]) ALT_FR_EN[`/rituels/${r.slug}/`] = `/en/rituals/${RIT_EN[r.id].slug}/`; }
const ALT_EN_FR = Object.fromEntries(Object.entries(ALT_FR_EN).map(([f, e]) => [e, f]));

/* ---------- illustrations (images-src/ -> assets/img/*.webp) ---------- */
const sharp = require("sharp");
const IMGSRC = path.join(ROOT, "images-src");
const CREDITS = fs.existsSync(path.join(IMGSRC, "credits.json")) ? JSON.parse(fs.readFileSync(path.join(IMGSRC, "credits.json"), "utf8")) : {};
const IMG = {};
for (const [key, meta] of Object.entries(IMGMETA)) {
  const c = CREDITS[key]; if (!c) continue;
  const f = path.join(IMGSRC, c.file); if (!fs.existsSync(f)) continue;
  const md = await sharp(f).metadata();
  const w = Math.min(1400, md.width), h = Math.round(md.height * w / md.width);
  IMG[key] = { src: `/assets/img/${key}.webp`, src2: `/assets/img/${key}-700.webp`, w, h, cap: meta.cap, page: c.page, file: f };
}
async function writeImages(dest) {
  mk(path.join(dest, "assets/img"));
  for (const [key, im] of Object.entries(IMG)) {
    await sharp(im.file).resize({ width: im.w }).webp({ quality: 78 }).toFile(path.join(dest, `assets/img/${key}.webp`));
    await sharp(im.file).resize({ width: Math.min(700, im.w) }).webp({ quality: 74 }).toFile(path.join(dest, `assets/img/${key}-700.webp`));
  }
}
function fig(key, cls = "plate", lang = "fr") {
  const im0 = IMG[key]; if (!im0) return "";
  const im = lang === "en" && (ctx.CAPS_EN || {})[key] ? { ...im0, cap: ctx.CAPS_EN[key] } : im0;
  return `<figure class="${cls}"><img src="${im.src2}" srcset="${im.src2} 700w, ${im.src} ${im.w}w" sizes="(max-width: 760px) 100vw, 900px" width="${im.w}" height="${im.h}" loading="lazy" decoding="async" alt="${esc(im.cap)}"><figcaption>${esc(im.cap)} <a href="${im.page}" target="_blank" rel="noopener">${lang === "en" ? "Public domain, Wikimedia Commons" : "Domaine public, Wikimedia Commons"}</a></figcaption></figure>`;
}
/* tarot : images-src/tarot/NN.jpg -> assets/img/tarot/NN.webp */
const TAROTDIR = path.join(IMGSRC, "tarot");
const TAROTCRED = fs.existsSync(path.join(TAROTDIR, "credits.json")) ? JSON.parse(fs.readFileSync(path.join(TAROTDIR, "credits.json"), "utf8")) : {};
const TAROTIMG = {};
for (let n = 0; n < 22; n++) { const k = String(n).padStart(2, "0"); if (fs.existsSync(path.join(TAROTDIR, k + ".jpg"))) TAROTIMG[n] = `/assets/img/tarot/${k}.webp`; }
async function writeTarot(dest) {
  mk(path.join(dest, "assets/img/tarot"));
  for (const n of Object.keys(TAROTIMG)) { const k = String(n).padStart(2, "0"); await sharp(path.join(TAROTDIR, k + ".jpg")).resize({ width: 240 }).webp({ quality: 80 }).toFile(path.join(dest, `assets/img/tarot/${k}.webp`)); }
}
/* ---------- les livres (Amazon KDP) ---------- */
// Prix à mettre à jour ici si tu les changes sur KDP.
const AMZ = (asin) => `https://www.amazon.fr/dp/${asin}`;
const BOOKS = {
  livre: { slug: "livre-des-ombres", n: "Livre des Ombres", sub: "57 sorts, rituels et correspondances, et des pages pour écrire les tiens", cover: "livre-des-ombres", pages: 194,
    buy: [["Livre broché", "24,99 €", AMZ("B0HSVBQ56P"), "amazon-livre-broche"], ["Ebook Kindle", "7,99 €", AMZ("B0HB2FLVQ1"), "amazon-livre-kindle"]],
    isbn: "9798145044393", spreads: [["livre-chapitre", "L’ouverture d’un chapitre : une gravure ancienne et ses sorts"], ["livre-sort", "Un sort sur une double page : moment, ingrédients, rituel, incantation, histoire et notes"], ["livre-pages", "Les pages à remplir : « Mes propres sorts » et le journal des lunes, mois par mois"]] },
  cal: { slug: "calendrier-lunaire-2027", n: "Calendrier lunaire 2027", sub: "Les lunes, les sabbats et les gestes de l’année, à l’heure de Paris", cover: "calendrier-lunaire-2027", pages: 30,
    buy: [["Livre broché", "13,99 €", AMZ("B0HSQCQVX4"), "amazon-calendrier-broche"]],
    isbn: "", spreads: [["calendrier-janvier", "Janvier : la lune du loup, ses quatre phases, le mois jour par jour et tes intentions"], ["calendrier-guide", "Le guide des phases, les huit sabbats de 2027 et l’année entière en un regard"]] },
};
const BOOKAUTHOR = "Théo Lunel";
/* page de vente : données Google (un livre, ses formats), FAQ, barre d'achat fixe sur mobile */
const bookLD = (b, lang, cur, url) => ({ "@context": "https://schema.org", "@type": "Book", name: b.n, alternativeHeadline: b.sub, author: { "@type": "Person", name: BOOKAUTHOR }, inLanguage: lang, numberOfPages: b.pages, image: `${SITE}/assets/livres/${b.cover}.webp`, url,
  workExample: b.buy.map(([f, pr, u]) => ({ "@type": "Book", bookFormat: /kindle|ebook/i.test(f) ? "https://schema.org/EBook" : "https://schema.org/Paperback", ...(b.isbn && !/kindle|ebook/i.test(f) ? { isbn: b.isbn } : {}), inLanguage: lang,
    offers: { "@type": "Offer", price: pr.replace(/[^0-9,.]/g, "").replace(",", "."), priceCurrency: cur, availability: "https://schema.org/InStock", url: u } })) });
const faqLD = (qa) => ({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: qa.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a.replace(/<[^>]+>/g, "") } })) });
const faqHTML = (title, qa) => `<section class="bk-faq"><h2>${title}</h2>${qa.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</section>`;
const whyHTML = (title, items) => `<div class="bk-why"><p class="label">${title}</p><ul>${items.map(([b, t]) => `<li><b>${b}</b>${t}</li>`).join("")}</ul></div>`;
const stickyHTML = (links, label = "Acheter sur Amazon") => `<div class="bk-sticky" aria-label="${label}">${links.map(([t, u, ev]) => `<a href="${u}" target="_blank" rel="noopener" data-goatcounter-click="${ev}-mobile">${t}</a>`).join("")}</div><div class="bk-sticky-pad" aria-hidden="true"></div>`;
const FAQ_FR = [
  ["Quelle différence avec le site, qui est gratuit ?", "Le site reste entièrement gratuit. Le livre réunit les 57 sorts, les tables de correspondances et les huit sabbats dans un seul objet, dans l’ordre d’un vrai grimoire, avec ce qu’un écran ne peut pas offrir : des lignes pour tes notes à chaque sort, des pages pour écrire tes propres sorts et un journal des lunes."],
  ["Livre broché ou ebook Kindle ?", "Le broché est fait pour être annoté et gardé près de l’autel : les pages à remplir n’ont de sens qu’en papier. L’ebook est pratique pour lire et retrouver un sort en un instant, sur liseuse Kindle, téléphone ou tablette (avec l’application Kindle gratuite)."],
  ["Le calendrier est-il à l’heure de Paris ?", "Oui. Toutes les heures de phases, d’équinoxes et de solstices sont données à l’heure de Paris, heure d’été comprise. Elles valent aussi pour la Belgique, la Suisse et le Luxembourg."],
  ["Puis-je l’offrir ?", "Oui. Sur Amazon, il suffit d’indiquer l’adresse de la personne au moment de la commande pour le faire livrer directement chez elle. Le calendrier est un joli cadeau pour Yule, Noël ou le Nouvel An."],
];
const FAQ_EN = [
  ["What is the difference with the website, which is free?", "The website stays entirely free. The book gathers the 57 spells, the tables of correspondences and the eight sabbats into one object, in the order of a real grimoire, with what a screen cannot give you: lines for your notes on every spell, pages to write your own spells and a moon journal."],
  ["Paperback or Kindle ebook?", "The paperback is made to be written in and kept by the altar: the pages to fill only make sense on paper. The ebook is handy for reading and finding a spell in seconds, on a Kindle, a phone or a tablet (with the free Kindle app)."],
  ["Can I give it as a gift?", "Yes. On Amazon, simply enter the recipient’s address when you order and it will be delivered straight to them."],
];
const BKDIR = path.join(IMGSRC, "boutique");
async function writeBooks(dest) {
  mk(path.join(dest, "assets/livres"));
  for (const f of fs.existsSync(BKDIR) ? fs.readdirSync(BKDIR).filter((x) => x.endsWith(".jpg")) : []) {
    const k = f.replace(/\.jpg$/, ""), src = path.join(BKDIR, f), md = await sharp(src).metadata();
    const big = md.width > md.height ? 1400 : 640, small = md.width > md.height ? 760 : 320;
    await sharp(src).resize({ width: big }).webp({ quality: 82 }).toFile(path.join(dest, `assets/livres/${k}.webp`));
    await sharp(src).resize({ width: small }).webp({ quality: 80 }).toFile(path.join(dest, `assets/livres/${k}-sm.webp`));
  }
}
const bkCover = (b, cls = "bk-cv", lazy = true) => `<img class="${cls}" src="/assets/livres/${b.cover}-sm.webp" srcset="/assets/livres/${b.cover}-sm.webp 320w, /assets/livres/${b.cover}.webp 640w" sizes="(max-width:760px) 45vw, 320px" width="640" height="905" ${lazy ? 'loading="lazy" ' : ""}decoding="async" alt="Couverture du livre « ${esc(b.n)} »">`;
const bkBtns = (b, small = false) => b.buy.map(([f, pr, u, ev], i) => `<a class="btn${i ? " ghost" : ""}${small ? " small" : ""}" href="${u}" target="_blank" rel="noopener" data-goatcounter-click="${ev}" data-goatcounter-title="${esc(b.n + " · " + f)}">${f} · ${pr}</a>`).join("");
// encart publicitaire réutilisable
function bookAd(key, kicker, title, text) {
  const b = BOOKS[key];
  return `<aside class="bk-ad" aria-label="${esc(b.n)} : le livre"><a class="bk-ad-cv" href="/livres/#${b.slug}">${bkCover(b)}</a><div><p class="label">${kicker}</p><h2>${title}</h2><p>${text}</p><div class="bk-btns">${bkBtns(b, true)}<a class="bk-more" href="/livres/#${b.slug}">Feuilleter un extrait →</a></div></div></aside>`;
}
const AD_LIVRE = (lead) => bookAd("livre", "Le grimoire en vrai livre", lead || "Ce sort, et les 56 autres, dans un vrai Livre des Ombres", "Une édition illustrée de 194 pages en couleur : chaque sort sur une double page avec des lignes pour tes notes, les tables de correspondances, les huit sabbats, et des pages pour écrire tes propres sorts.");
/* English editions (Amazon.com, same ASIN on Amazon.co.uk) */
const AMZC = (asin) => `https://www.amazon.com/dp/${asin}`, AMZUK = (asin) => `https://www.amazon.co.uk/dp/${asin}`;
const BOOKS_EN = {
  bos: { slug: "book-of-shadows", n: "Book of Shadows", sub: "An illustrated grimoire of 57 spells, rituals and correspondences, with pages to write your own", cover: "book-of-shadows", pages: 194,
    buy: [["Paperback", "$24.99", AMZC("B0HWCXXNBZ"), "amazon-en-book-paperback"], ["Kindle ebook", "$7.99", AMZC("B0HW2DGT8Y"), "amazon-en-book-kindle"]],
    uk: [["Paperback", AMZUK("B0HWCXXNBZ")], ["Kindle", AMZUK("B0HW2DGT8Y")]],
    isbn: "9798152169003", spreads: [["book-chapter", "A chapter opening: an old engraving and its spells"], ["book-spell", "One spell on a two-page spread: timing, ingredients, ritual, incantation, history and notes"], ["book-pages", "The pages to fill: “My own spells” and the moon journal, month by month"]] },
};
const bkCoverEN = (b, cls = "bk-cv", lazy = true) => bkCover(b, cls, lazy).replace(/alt="[^"]*"/, `alt="Cover of the book ${esc(b.n)}"`);
const bkBtnsEN = (b, small = false) => b.buy.map(([f, pr, u, ev], i) => `<a class="btn${i ? " ghost" : ""}${small ? " small" : ""}" href="${u}" target="_blank" rel="noopener" data-goatcounter-click="${ev}" data-goatcounter-title="${esc(b.n + " · " + f)}">${f} · ${pr}</a>`).join("");
const bkUK = (b) => `<p class="bk-spec">In the UK: ${b.uk.map(([f, u]) => `<a href="${u}" target="_blank" rel="noopener" style="color:var(--gold)">${f} on Amazon.co.uk</a>`).join(" · ")}</p>`;
const AD_BOS_EN = (lead) => { const b = BOOKS_EN.bos; return `<aside class="bk-ad" aria-label="${esc(b.n)}: the book"><a class="bk-ad-cv" href="/en/books/#${b.slug}">${bkCoverEN(b)}</a><div><p class="label">The grimoire as a real book</p><h2>${lead || "This spell, and 56 more, in a real Book of Shadows"}</h2><p>An illustrated edition of 194 pages in full colour: every spell on a two-page spread with lines for your notes, the tables of correspondences, the eight sabbats, and pages to write your own spells.</p><div class="bk-btns">${bkBtnsEN(b, true)}<a class="bk-more" href="/en/books/#${b.slug}">Look inside →</a></div></div></aside>`; };
const AD_CAL = () => bookAd("cal", "Pour suivre la lune en 2027", "Le Calendrier lunaire 2027", "Les douze lunes et leurs phases à l’heure de Paris, les huit sabbats, un geste et un sort par mois, et de la place pour noter tes intentions. Illustré de gravures anciennes.");
const IMGPUB = Object.fromEntries(Object.entries(IMG).map(([k, v]) => [k, { src: v.src, src2: v.src2, w: v.w, h: v.h, cap: v.cap, page: v.page }]));

/* ---------- ingrédients : sorts qui les utilisent ---------- */
const nrm = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const hasKw = (txt, kws) => kws.some((k) => new RegExp("(^|[^a-z])" + k.replace(/[()]/g, "\\$&") + "([^a-z]|$)").test(txt));
for (const ing of INGREDIENTS) {
  ing.spells = SPELLS.filter((s) => hasKw(nrm(s.ing.join(" | ") + " | " + s.steps.join(" | ")), ing.k));
  ing.recipes = RECIPES.filter((r) => hasKw(nrm(r.n + " " + r.ing), ing.k));
}
const INGBYSPELL = {};
for (const ing of INGREDIENTS) for (const s of ing.spells) (INGBYSPELL[s.id] = INGBYSPELL[s.id] || []).push(ing);
const CH = Object.fromEntries(CHAPTERS.map((c, i) => [c.id, { ...c, idx: i }]));
const ORDER = SPELLS.slice().sort((a, b) => CH[a.ch].idx - CH[b.ch].idx);
for (const arr of [SPELLS, RIT]) {
  const seen = new Set();
  for (const x of arr) { if (seen.has(x.slug)) throw new Error("slug en double " + x.slug); seen.add(x.slug); }
}

/* ---------- polices auto-hébergées ---------- */
const FONTS = [
  ["im-fell-english-sc", ["400"]],
  ["im-fell-english", ["400", "400-italic"]],
  ["spectral", ["300", "300-italic", "400", "400-italic", "600"]],
  ["ibm-plex-mono", ["400", "500"]],
  ["caveat", ["500", "600"]],
];
function buildFonts(dest) {
  let css = "";
  mk(path.join(dest, "assets/fonts"));
  for (const [pkg, variants] of FONTS) {
    const dir = path.dirname(require.resolve(`@fontsource/${pkg}/package.json`));
    for (const v of variants) {
      for (const sub of ["latin-ext", "latin"]) {
        const f = path.join(dir, `${sub}-${v}.css`);
        if (!fs.existsSync(f)) continue;
        let c = fs.readFileSync(f, "utf8");
        c = c.replace(/url\(\.\/files\/([^)]+?\.woff2)\) format\('woff2'\)(, url\([^)]+\) format\('woff'\))?/g, (m, file) => {
          fs.copyFileSync(path.join(dir, "files", file), path.join(dest, "assets/fonts", file));
          return `url(/assets/fonts/${file}) format('woff2')`;
        });
        css += c + "\n";
      }
    }
  }
  write(path.join(dest, "assets/fonts.css"), css);
}

/* ---------- gabarit ---------- */
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// menu en 4 familles ; [adresse, libellé, page, mis en avant, visible dans la barre du haut sur ordinateur]
const NAVG = [
  ["Pratiquer", [["/sorts/", "Sorts", "sorts", 0, 1], ["/rituels/", "Rituels", "rituels", 0, 1], ["/sabbats/", "Sabbats", "sabbats", 0, 1], ["/atelier/", "Atelier de sorts & sigils", "atelier"], ["/quelle-sorciere-es-tu/", "Quelle sorcière es-tu ?", "test"]]],
  ["Les savoirs", [["/divination/", "Divination & tarot", "divination", 0, 1], ["/correspondances/", "Correspondances", "correspondances"], ["/ingredients/", "Plantes & pierres", "ingredients"], ["/outils/", "Outils de la sorcière", "outils"], ["/recettes/", "Recettes", "recettes"]]],
  ["L’histoire", [["/histoire/", "Histoire", "histoire", 0, 1], ["/figures/", "Grandes figures", "figures"], ["/dossiers/", "Dossiers & enquêtes", "dossiers"], ["/glossaire/", "Glossaire", "glossaire"]]],
  ["Les livres", [["/livre-des-ombres/", "Livre des Ombres", "livre", 1, 1], ["/livres/", "Les livres", "livres", 0, 1]]],
];
const navHTML = (groups, isCur) => groups.map(([g, items]) => `<div class="nav-grp"><p class="nav-gt">${g}</p>${items.map(([h, t, k, hl, top]) => `<a class="${[hl ? "hl" : "", top ? "" : "sec"].filter(Boolean).join(" ")}" href="${h}"${isCur(k) ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</div>`).join("");
const SECTION = { sort: "sorts", rituel: "rituels", sabbat: "sabbats", dossier: "dossiers", ingredient: "ingredients" };
const MOONICON = `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 3.2A9 9 0 1 0 20.8 15 7.2 7.2 0 0 1 15.5 3.2Z" fill="none" stroke="#d9a95b" stroke-width="1.4"/><circle cx="18.5" cy="6" r="1" fill="#d9a95b"/></svg>`;
let VER = "1";
// pages qui ont besoin des données et du moteur de rendu (les autres sont entièrement statiques)
const APPPAGES = new Set(["en-home", "home", "livre", "sorts", "sort", "atelier", "rituels", "rituel", "sabbats", "sabbat", "outils", "recettes", "divination", "correspondances", "histoire", "figures", "glossaire", "apropos"]);
const GOATCOUNTER = "grimoire-endam";
const NEWSLETTER = "grimoiredeminuit"; // compte Buttondown (vide = formulaire masqué) // compte GoatCounter (vide = désactivé)
const ANALYTICS = GOATCOUNTER ? `<script data-goatcounter="https://${GOATCOUNTER}.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>` : "";

const FLAG_EN = `<svg class="fl-en" width="22" height="14" viewBox="0 0 60 30" aria-hidden="true"><clipPath id="fl-t"><path d="M30,15h30v15zv15h-30zh-30v-15zv-15h30z"/></clipPath><path d="M0,0v30h60v-30z" fill="#012169"/><path d="M0,0 60,30M60,0 0,30" stroke="#fff" stroke-width="6"/><path d="M0,0 60,30M60,0 0,30" clip-path="url(#fl-t)" stroke="#C8102E" stroke-width="4"/><path d="M30,0v30M0,15h60" stroke="#fff" stroke-width="10"/><path d="M30,0v30M0,15h60" stroke="#C8102E" stroke-width="6"/></svg>`;
const FLAG_FR = `<svg class="fl-fr" width="22" height="14" viewBox="0 0 3 2" aria-hidden="true"><path fill="#002395" d="M0 0h1v2H0z"/><path fill="#fff" d="M1 0h1v2H1z"/><path fill="#ED2939" d="M2 0h1v2H2z"/></svg>`;
const NAVG_EN = [
  ["Practice", [["/en/spells/", "Spells", "en-spells", 1, 1], ["/en/rituals/", "Rituals", "en-rituals", 0, 1], ["/en/sabbats/", "Sabbats", "en-sabbats", 0, 1], ["/en/what-kind-of-witch-are-you/", "What kind of witch are you?", "en-test"]]],
  ["Knowledge", [["/en/divination/", "Divination & tarot", "en-divination", 0, 1], ["/en/correspondences/", "Correspondences", "en-correspondences"], ["/en/plants-and-stones/", "Plants & stones", "en-ingredients"], ["/en/tools/", "The witch’s tools", "en-tools"], ["/en/recipes/", "Recipes", "en-recipes"]]],
  ["History", [["/en/history/", "History", "en-history", 0, 1], ["/en/figures/", "Famous figures", "en-figures"], ["/en/dossiers/", "Features & investigations", "en-dossiers"], ["/en/glossary/", "Glossary", "en-glossary"]]],
  ["Books", [["/en/books/", "Books", "en-books", 0, 1]]],
];
const SRCH_BTN_EN = `<button class="icon-btn" id="srch-btn" type="button" aria-label="Search the grimoire" title="Search (press /)"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m15.5 15.5 5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>`;
const SRCH_EN = `<div class="srch" id="srch" hidden role="dialog" aria-modal="true" aria-label="Search"><div class="srch-box"><div class="srch-top"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="#d9a95b" stroke-width="1.8"/><path d="m15.5 15.5 5 5" stroke="#d9a95b" stroke-width="1.8" stroke-linecap="round"/></svg><input id="srch-in" type="search" placeholder="Spell, plant, sabbat, witch…" aria-label="Search the whole grimoire" autocomplete="off"><button class="icon-btn" id="srch-close" type="button" aria-label="Close search">✕</button></div><div id="srch-res" aria-live="polite"></div></div></div>`;
const ENSEC = { "en-spell": "en-spells", "en-ritual": "en-rituals", "en-sabbat": "en-sabbats", "en-dossier": "en-dossiers", "en-ingredient": "en-ingredients" };
function headerEN(page, alt) {
  const fr = alt || "/";
  return `<header class="topbar"><div class="topbar-in">
<a class="brand" href="/en/" aria-label="Le Grimoire de Minuit, home">${MOONICON}<span>Le Grimoire de Minuit</span></a>
<div class="tb-actions"><a class="icon-btn lang-btn" href="${fr}" hreflang="fr" lang="fr" title="Lire en français" aria-label="Lire cette page en français">${FLAG_FR.replace('class="fl-fr"', 'class="fl-on"')}</a>${SRCH_BTN_EN}<button class="icon-btn" id="menu-btn" type="button" aria-label="Menu" aria-expanded="false" aria-controls="nav"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>
<nav class="nav" id="nav" aria-label="Sections">${navHTML(NAVG_EN, (k) => k && (page === k || ENSEC[page] === k))}</nav>
</div></header>
${SRCH_EN}`;
}
function header(page, url) {
  const cur = SECTION[page] || page;
  return `<header class="topbar"><div class="topbar-in">
<a class="brand" href="/" aria-label="Le Grimoire de Minuit, accueil">${MOONICON}<span>Le Grimoire de Minuit</span></a>
<div class="tb-actions">${ALT_FR_EN[url] ? `<a class="icon-btn lang-btn" href="${ALT_FR_EN[url]}" hreflang="en" lang="en" title="Read in English" aria-label="Read this page in English">${FLAG_EN.replace('class="fl-en"', 'class="fl-on"')}</a>` : `<a class="icon-btn lang-btn" id="lang-btn" href="https://grimoire-endam--digital-com.translate.goog/?_x_tr_sl=fr&amp;_x_tr_tl=en&amp;_x_tr_hl=en" rel="nofollow noopener" hreflang="en" lang="en" title="Read in English (automatic translation)" aria-label="Read this page in English (automatic translation)"><svg class="fl-en" width="22" height="14" viewBox="0 0 60 30" aria-hidden="true"><clipPath id="fl-t"><path d="M30,15h30v15zv15h-30zh-30v-15zv-15h30z"/></clipPath><path d="M0,0v30h60v-30z" fill="#012169"/><path d="M0,0 60,30M60,0 0,30" stroke="#fff" stroke-width="6"/><path d="M0,0 60,30M60,0 0,30" clip-path="url(#fl-t)" stroke="#C8102E" stroke-width="4"/><path d="M30,0v30M0,15h60" stroke="#fff" stroke-width="10"/><path d="M30,0v30M0,15h60" stroke="#C8102E" stroke-width="6"/></svg><svg class="fl-fr" width="22" height="14" viewBox="0 0 3 2" aria-hidden="true"><path fill="#002395" d="M0 0h1v2H0z"/><path fill="#fff" d="M1 0h1v2H1z"/><path fill="#ED2939" d="M2 0h1v2H2z"/></svg></a>`}<button class="icon-btn" id="srch-btn" type="button" aria-label="Rechercher dans le grimoire" title="Rechercher (touche /)"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m15.5 15.5 5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button><button class="icon-btn" id="menu-btn" type="button" aria-label="Menu" aria-expanded="false" aria-controls="nav"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>
<nav class="nav" id="nav" aria-label="Sections">${navHTML(NAVG, (k) => k === cur)}</nav>
</div></header>
<div class="srch" id="srch" hidden role="dialog" aria-modal="true" aria-label="Recherche"><div class="srch-box"><div class="srch-top"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="#d9a95b" stroke-width="1.8"/><path d="m15.5 15.5 5 5" stroke="#d9a95b" stroke-width="1.8" stroke-linecap="round"/></svg><input id="srch-in" type="search" placeholder="Sort, plante, sabbat, sorcière…" aria-label="Rechercher dans tout le grimoire" autocomplete="off"><button class="icon-btn" id="srch-close" type="button" aria-label="Fermer la recherche">✕</button></div><div id="srch-res" aria-live="polite"></div></div></div>`;
}
// réseaux sociaux : adresse complète du profil, ou "" pour ne pas l'afficher
const SOCIAL = [
  ["Instagram", "https://www.instagram.com/grimoiredeminuit/"],
  ["TikTok", "https://www.tiktok.com/@le.grimoire.de.mi"],
  ["Pinterest", "https://www.pinterest.fr/grimoiredeminuit/"],
  ["La lettre", NEWSLETTER ? `https://buttondown.com/${NEWSLETTER}` : ""],
].filter(([, u]) => u);
const SOCIALHTML = SOCIAL.length ? `<p class="socials">${SOCIAL.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener me">${n}</a>`).join("")}</p>` : "";
const TALLY = "PdK7EV"; // formulaire « Une idée pour le grimoire ? »
const ASK = (url, what) => TALLY ? `<p class="ask">Une remarque sur ${what} ? <a href="/contact/?page=${encodeURIComponent(url)}">Écris au grimoire</a></p>` : "";
function footer() {
  const col = (t, l) => `<div><h2>${t}</h2><ul>${l.map(([h, x]) => `<li><a href="${h}">${x}</a></li>`).join("")}</ul></div>`;
  return `<footer class="site-foot">
<div><a class="brand" href="/">${MOONICON}<span>Le Grimoire de Minuit</span></a>${SOCIALHTML}<p>Un grimoire en ligne de sorcellerie : histoire, sorts, rituels et traditions, rassemblés et réécrits en français. Contenu à visée culturelle. Un projet <a href="https://endam-digital.com" style="color:var(--gold)">Endam Digital</a> · <a href="https://endam-digital.com/soutenir/" style="color:var(--gold)">Soutenir</a>.</p></div>
${col("Pratiquer", [["/livres/", "Les livres (Amazon)"], ["/livre-des-ombres/", "Livre des Ombres"], ["/sorts/", "Tous les sorts"], ["/atelier/", "Atelier du sorcier"], ["/rituels/", "Rituels"], ["/sabbats/", "Roue de l’année"]])}
${col("Savoir", [["/outils/", "Outils"], ["/recettes/", "Recettes"], ["/divination/", "Divination & tarot"], ["/correspondances/", "Correspondances"], ["/ingredients/", "Plantes & pierres"]])}
${col("Culture", [["/dossiers/toussaint/", "Toussaint et jour des morts"], ["/dossiers/", "Tous les dossiers"], ["/histoire/", "Histoire"], ["/figures/", "Figures"], ["/glossaire/", "Glossaire"], ["/a-propos/", "À propos & sources"], ["/lettre/", "La lettre du samedi"], ["/nouveautes/", "Nouveautés"], ["/en/", "English version"], ["/contact/", "Une idée ? Écris-nous"], ["/mentions-legales/", "Mentions légales"]])}
</footer>`;
}
function footerEN() {
  const col = (t, l) => `<div><h2>${t}</h2><ul>${l.map(([h, x]) => `<li><a href="${h}"${h.startsWith("/en/") || h.startsWith("http") ? "" : ' hreflang="fr"'}>${x}</a></li>`).join("")}</ul></div>`;
  return `<footer class="site-foot">
<div><a class="brand" href="/en/">${MOONICON}<span>Le Grimoire de Minuit</span></a>${SOCIALHTML}<p>An online grimoire of witchcraft: spells, rituals and traditions from European folk magic, with their history. Written in French, translated into English. For cultural purposes. A project by <a href="https://endam-digital.com" style="color:var(--gold)">Endam Digital</a>.</p></div>
${col("The grimoire", [["/en/spells/", "All spells"], ["/en/rituals/", "Rituals"], ["/en/sabbats/", "The Wheel of the Year"], ["/en/dossiers/", "Features"], ...DOSSIERS.filter((d) => ["chasse-sauvage", "salem", "objets-caches-dans-les-murs"].includes(d.slug) && DOSSIERS_EN[d.slug]).map((d) => [`/en/dossiers/${DOSSIERS_EN[d.slug].slug}/`, DOSSIERS_EN[d.slug].n])])}
${col("Spells by chapter", Object.values(CHAPTERS_EN).map((c) => [`/en/spells/#${c.slug}`, c.n]))}
${col("Knowledge", [["/en/history/", "History of witchcraft"], ["/en/figures/", "Famous witches"], ["/en/plants-and-stones/", "Plants & stones"], ["/en/correspondences/", "Correspondences"], ["/en/divination/", "Divination & tarot"], ["/en/tools/", "The witch's tools"], ["/en/recipes/", "Recipes"], ["/en/glossary/", "Glossary"], ["/en/whats-new/", "What’s new"]])}
${col("The book", [["/en/books/", "Book of Shadows (Amazon)"], [AMZC("B0HWCXXNBZ"), "Paperback · $24.99"], [AMZC("B0HW2DGT8Y"), "Kindle ebook · $7.99"]])}
${col("En français", [["/", "Le Grimoire de Minuit"], ["/livres/", "The books (in French)"], ["/mentions-legales/", "Legal notice (FR)"]])}
</footer>`;
}
function crumbs(list, label = "Fil d’Ariane") {
  return `<nav class="crumbs" aria-label="${label}">${list.map(([h, t], i) => (i ? '<span aria-hidden="true">›</span>' : "") + (h ? `<a href="${h}">${esc(t)}</a>` : `<span aria-current="page">${esc(t)}</span>`)).join("")}</nav>`;
}
function crumbsLD(list) {
  return { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: list.map(([h, t], i) => ({ "@type": "ListItem", position: i + 1, name: t, item: SITE + (h || list.url) })) };
}
function head(num, title, intro) {
  return `<div class="chap-head"><p class="chap-num">${num}</p><div><h1>${title}</h1>${intro ? `<p>${intro}</p>` : ""}</div></div>`;
}
// Google affiche ~60 caractères : on retire le suffixe « | Le Grimoire de Minuit » quand le titre devient trop long
// (Google affiche déjà le nom du site au-dessus du résultat), puis on coupe proprement si besoin.
const BRAND_SUFFIX = " | Le Grimoire de Minuit";
function fitTitle(t, max = 65) {
  if (t.length <= max) return t;
  if (t.endsWith(BRAND_SUFFIX)) t = t.slice(0, -BRAND_SUFFIX.length);
  return t.length <= max ? t : t.slice(0, t.lastIndexOf(" ", max - 1)).replace(/[\s,:;—–-]+$/, "") + "…";
}
function shell({ url, page, id = "", title: ogTitle, desc: ogDesc, body, ld = [], type = "website", ogimg = "/assets/og.png", lang = "fr" }) {
  const full = SITE + url;
  const frU = lang === "en" ? ALT_EN_FR[url] : url, enU = lang === "en" ? url : ALT_FR_EN[url];
  const hreflang = frU && enU ? `\n<link rel="alternate" hreflang="fr" href="${SITE}${frU}">\n<link rel="alternate" hreflang="en" href="${SITE}${enU}">\n<link rel="alternate" hreflang="x-default" href="${SITE}${frU}">` : "";
  const title = fitTitle(ogTitle), desc = clip(ogDesc, 160);
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${full}">${hreflang}
<meta name="theme-color" content="#15121d">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="Le Grimoire de Minuit">
<meta property="og:locale" content="${lang === "en" ? "en_GB" : "fr_FR"}">
<meta property="og:title" content="${esc(ogTitle)}">
<meta property="og:description" content="${esc(clip(ogDesc, 300))}">
<meta property="og:url" content="${full}">
<meta property="og:image" content="${SITE}${ogimg}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${SITE}${ogimg}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/assets/fonts.css?v=${VER}">
<link rel="stylesheet" href="/assets/style.css?v=${VER}">
${ld.map((j) => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join("\n")}
</head>
<body data-page="${page}"${id ? ` data-id="${id}"` : ""}>
${lang === "en" ? headerEN(page, ALT_EN_FR[url]) : header(page, url)}
<main class="wrap" id="haut">
${body}
${lang === "en" ? footerEN() : footer()}
</main>
<div class="toast" id="toast" hidden></div>
${ANALYTICS}
${APPPAGES.has(page) ? `<script defer src="/assets/data.js?v=${VER}"></script>
<script defer src="/assets/app.js?v=${VER}"></script>
` : ""}${/^(en-)?test$/.test(page) ? `<script defer src="/assets/quiz.js?v=${VER}"></script>
` : ""}<script defer src="/assets/ui.js?v=${VER}"></script>
</body>
</html>`;
}

/* ---------- blocs réutilisés ---------- */
const RULES = `<div class="rules" aria-label="Les règles du grimoire">
<div><b>Ne nuis à personne</b><p>« Fais ce que tu veux, si tu ne nuis à personne. » C’est le Rede wiccan, popularisé par Doreen Valiente en 1964.</p></div>
<div><b>Le triple retour</b><p>Selon la tradition, ce que l’on envoie nous revient trois fois. Lance avec soin.</p></div>
<div><b>Le libre arbitre</b><p>On ne force jamais la volonté d’autrui. On agit sur soi, sur une situation, jamais sur le cœur d’un autre.</p></div>
<div><b>Le feu se surveille</b><p>Une bougie ne reste jamais seule. Les plantes toxiques ne se touchent pas. La magie ne remplace pas un médecin.</p></div></div>`;
const WARN = `<div class="warn" role="note"><span class="ico" aria-hidden="true">✠</span><div><h2 class="t4" style="color:var(--bone);font-family:var(--fell);font-size:20px;margin-bottom:6px">Précautions de la bonne sorcière</h2><ul>
<li>Ne laisse jamais une bougie, un fagot ou un charbon ardent sans surveillance. Garde un verre d’eau à portée de main.</li>
<li>Belladone, datura, mandragore, aconit, if et digitale entraient dans les légendaires « onguents de sorcière ». Ce sont des poisons mortels : ne les cueille pas, ne les ingère jamais.</li>
<li>Dilue toujours les huiles essentielles, et évite-les près des enfants, des femmes enceintes et des animaux. L’armoise est déconseillée pendant la grossesse.</li>
<li>La sauge blanche est surexploitée et sacrée pour plusieurs peuples autochtones d’Amérique. Le romarin, le laurier ou le thym la remplacent très bien.</li>
<li>Un rituel accompagne une démarche. Il ne remplace ni un médecin, ni un avocat, ni la police en cas de danger.</li></ul></div></div>`;
const CHAPWORD = { samhain: "rituel de Samhain et d’Halloween", protection: "sort de protection", purification: "sort de purification", liaison: "sort de liaison", amour: "sort d’amour", prosperite: "sort de prospérité", bienetre: "sort de bien-être", reves: "sort pour les rêves", divination: "divination", glamour: "sort de glamour", elements: "sort des éléments", lune: "magie lunaire", sceaux: "magie des sceaux" };
const clip = (s, n = 158) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(" ", n - 1)) + "…");
const howto = (name, desc, supplies, steps, url, lang = "fr") => ({ "@context": "https://schema.org", "@type": "HowTo", name, description: desc, inLanguage: lang, url: SITE + url, supply: supplies.map((x) => ({ "@type": "HowToSupply", name: x })), step: steps.map((t, i) => ({ "@type": "HowToStep", position: i + 1, text: t })) });

/* ---------- pages ---------- */
const pages = [];
const add = (p) => pages.push(p);

// Fil des nouveautés : ajoute une ligne en haut à chaque mise à jour du site (la plus récente en premier).
// [date, adresse, titre, texte, version anglaise [adresse, titre, texte]]. La version anglaise est obligatoire depuis
// l'ouverture du site anglais (12 décembre 2026) ; mettre null si la nouveauté ne concerne que la version française.
const NEWS = [
  ["2027-01-01", "/quelle-sorciere-es-tu/", "Test : Quelle sorcière es-tu ?", "Neuf questions, six sorcières, et une lecture à deux avec ta mère, ta fille ou une amie.",
    ["/en/what-kind-of-witch-are-you/", "Quiz: What kind of witch are you?", "Nine questions, six witches, and a reading for two with your mother, your daughter or a friend."]],
  ["2026-12-26", "/dossiers/chasse-sauvage/", "Dossier : La Chasse sauvage", "L’armée des morts des Douze Nuits, et pourquoi il ne fallait pas laisser son linge dehors.",
    ["/en/dossiers/wild-hunt-twelve-nights/", "Feature: The Wild Hunt", "The army of the dead that rides the Twelve Nights, and why no one left their washing out."]],
  ["2026-12-26", "/dossiers/befana-et-perchta/", "Dossier : La Befana et Perchta", "Les deux visiteuses de la nuit de l’Épiphanie, la généreuse et la terrible.",
    ["/en/dossiers/befana-and-perchta/", "Feature: La Befana and Perchta", "The two visitors of Epiphany night, one generous, the other terrible."]],
  ["2026-12-26", "/dossiers/objets-caches-dans-les-murs/", "Dossier : Les objets cachés dans les maisons", "La bouteille de Greenwich, la chaussure dans la cheminée et le chat derrière les briques.",
    ["/en/dossiers/witch-bottles-and-concealed-objects/", "Feature: Hidden in Old Houses", "The Greenwich witch bottle, the shoe up the chimney and the cat behind the bricks."]],
  ["2026-12-13", "/en/correspondences/", "Les correspondances, la divination, les outils et les recettes en anglais", "Le grimoire est désormais entièrement disponible en anglais.",
    ["/en/correspondences/", "Correspondences, divination, tools and recipes", "Days, colours, stones and moons, the tarot, the witch’s tools and the recipes join the English grimoire."]],
  ["2026-12-13", "/en/history/", "L’histoire, les figures, le glossaire et l’herbier en anglais", "Quatre mille ans d’histoire de la sorcellerie, 21 figures, 40 mots et 24 plantes et pierres, traduits pour les lecteurs anglophones.",
    ["/en/history/", "History, famous figures, glossary, plants and stones", "Four thousand years of witchcraft history, 21 figures, 40 words, and 24 plants and stones."]],
  ["2026-12-13", "/en/dossiers/", "Les sabbats, les rituels et les dossiers en anglais", "Les huit sabbats, les dix rituels et les huit grands dossiers (Salem, magie noire, vaudou…), traduits pour les lecteurs anglophones.",
    ["/en/dossiers/", "Sabbats, rituals and features", "The eight sabbats, ten rituals and eight long reads: Salem, black magic, Vodou…"]],
  ["2026-12-12", "/en/", "Le Grimoire de Minuit en anglais", "Les 57 sorts traduits en anglais, avec leur propre page : le grimoire s’ouvre aux lecteurs anglophones.",
    ["/en/", "The grimoire opens in English", "All 57 spells translated by hand, each with its own page."]],
  ["2026-11-25", "/livres/", "Le Livre des Ombres et le Calendrier lunaire 2027 en vrais livres", "L’édition illustrée du grimoire (194 pages) et le calendrier des lunes et des sabbats de 2027, sur Amazon."],
  ["2026-10-28", "/dossiers/salem/#serie", "La série « Salem » : vrai ou faux ?", "Mary Sibley, John Alden, les Mather, Tituba : ce que la série invente et ce qui est vrai."],
  ["2026-10-05", "/dossiers/et-les-sorciers/", "Dossier : Et les sorciers ?", "Pourquoi la sorcellerie a un visage de femme, et les milliers d’hommes oubliés des procès."],
  ["2026-10-02", "/dossiers/sorcellerie-au-cinema/", "Dossier : Les sorcières au cinéma", "De Méliès à The Witch, et notre classement des 15 meilleurs films."],
  ["2026-10-02", "/dossiers/sorciere-ou-chaman/", "Dossier : Sorcière ou chaman ?", "La transe, le sabbat et les benandanti, ces bons sorciers du Frioul."],
  ["2026-09-28", "/dossiers/magie-noire/", "Dossier : La magie noire", "Histoire d’une accusation, des Templiers aux messes noires de la cour de Louis XIV."],
  ["2026-09-27", "/contact/", "Écris au grimoire", "Une idée de sort, une question, une erreur repérée ? Le formulaire est ouvert."],
  ["2026-09-26", "/sabbats/samhain/", "Opération Samhain", "Huit nouveaux sorts et une page enrichie pour la nuit du 31 octobre."],
  ["2026-09-26", "/dossiers/salem/", "Dossiers : Salem et le vaudou", "Les vingt victimes de 1692, et le vaudou loin des clichés d’Hollywood."],
  ["2026-09-26", "/lettre/", "La lettre du samedi", "Chaque samedi, un sort de saison et une histoire du grimoire."],
];
const NEWS_DATE = (d) => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const newsList = (items) => `<ol class="news">${items.map(([d, u, t, x]) => `<li><time datetime="${d}">${NEWS_DATE(d)}</time><a href="${u}"><b>${t}</b><span>${x}</span></a></li>`).join("")}</ol>`;
// nouveautés propres à la version anglaise
const NEWS_EN_ONLY = [
  ["2026-12-16", "/en/books/", "The Book of Shadows, as a real book", "The illustrated edition of the grimoire, 194 pages in English, in paperback and on Kindle."],
];
const NEWS_EN = [...NEWS.filter((n) => n[4]).map((n) => [n[0], ...n[4]]), ...NEWS_EN_ONLY].sort((a, b) => b[0].localeCompare(a[0]));
const NEWS_DATE_EN = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const newsListEN = (items) => newsList(items).replace(/(<time datetime="([^"]+)">)[^<]*/g, (m, t, d) => t + NEWS_DATE_EN(d));

add({ url: "/", page: "home", title: "Le Grimoire de Minuit — sorts, rituels et Livre des Ombres", desc: `Grimoire de sorcellerie en français : ${SPELLS.length} sorts détaillés, ${RIT.length} rituels, les 8 sabbats, la lune du jour, le tarot, les correspondances et l’histoire des sorcières.`,
  ld: [
    { "@context": "https://schema.org", "@type": "Organization", "@id": SITE + "/#organisation", name: "Le Grimoire de Minuit", alternateName: "Grimoire de Minuit", url: SITE + "/", logo: SITE + "/apple-touch-icon.png", ...(SOCIAL.length ? { sameAs: SOCIAL.map(([, u]) => u) } : {}), parentOrganization: { "@type": "Organization", name: "Endam Digital", url: "https://endam-digital.com/" } },
    { "@context": "https://schema.org", "@type": "WebSite", "@id": SITE + "/#site", name: "Le Grimoire de Minuit", alternateName: "Grimoire de Minuit", url: SITE + "/", publisher: { "@id": SITE + "/#organisation" }, inLanguage: "fr", description: "Grimoire de sorcellerie en ligne : sorts, rituels, sabbats et histoire." },
  ],
  body: `<section class="hero hero-art">
<div><p class="label">Grimoire complet · histoire, rituels &amp; sortilèges</p>
<h1 style="margin-top:14px">Le Grimoire de Minuit<em>un Livre des Ombres à feuilleter, des bûchers d’hier aux sorcières d’aujourd’hui</em></h1>
<p class="lede">Des tablettes de liaison grecques aux bouteilles de sorcière enterrées sous les seuils anglais, du Petit Albert des colporteurs à la Wicca de Gerald Gardner, ce grimoire rassemble ce que les sorcières ont écrit, pratiqué et transmis. Ouvre le Livre des Ombres, compose tes sorts, trace ton cercle et suis la roue de l’année.</p>
<div class="hero-links"><a class="btn" href="/livre-des-ombres/">Ouvrir le Livre des Ombres</a><a class="btn ghost" href="/atelier/">Composer un sort</a><a class="btn ghost" href="/histoire/">Lire l’histoire</a></div>
<div class="hero-count" id="hero-count"></div></div>
<p class="hero-credit">Francisco de Goya, <i>Le Vol des sorcières</i>, 1798. Musée du Prado.</p>
<aside class="moon-card" aria-labelledby="moon-title"><p class="label"><span id="moon-title">La lune, ce soir</span><span id="moon-date"></span></p>
<div class="moon-fig"><svg id="moon-svg" viewBox="-4 -4 108 108" role="img" aria-label="Phase actuelle de la lune"></svg></div>
<p class="moon-name" id="moon-name"></p><p class="moon-meta" id="moon-meta"></p><p class="moon-advice" id="moon-advice"></p><div class="tonight" id="tonight" aria-label="Sorts conseillés ce soir"></div></aside>
</section>
<section class="chap news-wrap"><div class="chap-head"><p class="chap-num">Nouveau</p><div><h2>Dernières mises à jour</h2></div></div>
<div class="body-col">${newsList(NEWS.slice(0, 4))}<div class="cta-line"><a class="btn ghost small" href="/nouveautes/">Toutes les nouveautés</a></div></div></section>
<section class="chap bk-home"><div class="chap-head"><p class="chap-num">En librairie</p><div><h2>Le grimoire, en vrai livre</h2><p>Deux livres illustrés, imprimés en couleur, pour garder le grimoire près de l’autel.</p></div></div>
<div class="body-col"><div class="bk-duo">${Object.values(BOOKS).map((b) => `<div class="bk-mini"><a href="/livres/#${b.slug}">${bkCover(b)}</a><div><h3>${b.n}</h3><p>${esc(b.sub)}</p><div class="bk-btns">${bkBtns(b, true)}</div></div></div>`).join("")}</div><div class="cta-line"><a class="btn ghost small" href="/livres/">Feuilleter les extraits</a></div></div></section>
<section class="chap"><div class="chap-head"><p class="chap-num">Le Livre</p><div><h2>Treize chapitres de sorts</h2><p>Chaque sort a sa page : le moment, les ingrédients, le rituel pas à pas, l’incantation, les variantes et son histoire.</p></div></div>
<div class="body-col"><div class="chapcards" id="chapcards"></div><div class="cta-line"><a class="btn" href="/livre-des-ombres/">Feuilleter le livre</a><a class="btn ghost" href="/sorts/">Voir tous les sorts</a></div></div></section>
<section class="chap"><div class="body-col" style="margin-left:0"><div class="sabteaser" id="sabteaser"></div></div></section>
${NL()}
<section class="chap" style="border-bottom:0"><div class="chap-head"><p class="chap-num">Explorer</p><div><h2>Tout le grimoire</h2></div></div>
<div class="body-col"><div class="explore">
<a href="/quelle-sorciere-es-tu/"><b>Quelle sorcière es-tu ?</b><span>Le test du grimoire, seul ou à deux</span></a>
<a href="/atelier/"><b>L’atelier</b><span>Générateur de sorts et forge à sigils</span></a>
<a href="/rituels/"><b>Les rituels</b><span>Cercle, autel, dédicace, esbat…</span></a>
<a href="/sabbats/"><b>Les sabbats</b><span>La roue de l’année et ses huit fêtes</span></a>
<a href="/divination/"><b>La divination</b><span>Tarot, flamme, cire et feuilles de thé</span></a>
<a href="/correspondances/"><b>Les correspondances</b><span>Jours, couleurs, plantes, pierres, lunes</span></a>
<a href="/recettes/"><b>Les recettes</b><span>Sel noir, eau de lune, encens, huiles</span></a>
<a href="/dossiers/"><b>Les dossiers</b><span>Toussaint, Salem, magie noire, sorciers, cinéma…</span></a>
<a href="/histoire/"><b>L’histoire</b><span>Quatre mille ans de magie et de procès</span></a>
<a href="/figures/"><b>Les figures</b><span>De Circé à Doreen Valiente</span></a>
</div></div></section>` });

add({ url: "/livres/", page: "livres", title: "Livre des Ombres illustré et Calendrier lunaire 2027", desc: "Le Livre des Ombres illustré (57 sorts, 194 pages en couleur) et le Calendrier lunaire 2027 du Grimoire de Minuit, en livre broché et en ebook Kindle sur Amazon.",
  ld: [bookLD(BOOKS.livre, "fr", "EUR", `${SITE}/livres/#${BOOKS.livre.slug}`), bookLD(BOOKS.cal, "fr", "EUR", `${SITE}/livres/#${BOOKS.cal.slug}`), faqLD(FAQ_FR)],
  body: `${crumbs([["/", "Accueil"], [null, "Les livres"]])}<section class="chap first" style="border-bottom:0">${head("Les Livres", "Le grimoire, en vrai livre", "Pour garder le grimoire sur une étagère, l’annoter au crayon et l’emporter près de l’autel. Deux livres illustrés, imprimés en couleur et disponibles sur Amazon.")}
<div class="body-col">
<article class="bk" id="${BOOKS.livre.slug}"><div class="bk-art">${bkCover(BOOKS.livre, "bk-cv", false)}</div><div class="bk-txt"><p class="label">Édition illustrée · ${BOOKS.livre.pages} pages en couleur</p><h2>${BOOKS.livre.n}</h2><p class="bk-sub">${esc(BOOKS.livre.sub)}</p>
<p>Un vrai Livre des Ombres illustré, à garder, à compléter et à transmettre. Les 57 sorts du grimoire, tirés de la magie populaire européenne, de la Wicca et de la sorcellerie moderne, classés en 13 chapitres. Chaque sort tient sur une double page : le moment conseillé, les ingrédients, le rituel pas à pas, l’incantation, les variantes, son histoire, et des lignes pour tes notes.</p>
<ul class="bk-list"><li>Les tables de correspondances : jours, couleurs, plantes, pierres, flamme, formes et les 22 arcanes du tarot</li><li>Les huit sabbats de la roue de l’année</li><li>10 pages pour écrire tes propres sorts et 12 pages de journal des lunes</li><li>Des gravures et peintures anciennes : Dürer, Schongauer, Füssli, Waterhouse, Goya…</li></ul>
<p class="bk-spec">Broché grand format 21,6 × 27,9 cm · ebook Kindle · par ${BOOKAUTHOR} · ISBN ${BOOKS.livre.isbn}</p><div class="bk-btns">${bkBtns(BOOKS.livre)}</div><p class="bk-ship">Imprimé en couleur · livré par Amazon</p></div></article>
${whyHTML("Pourquoi le livre, si le grimoire est gratuit ?", [["Loin de l’écran, près de l’autel. ", "On le lit à la bougie, on l’emporte au jardin, et le téléphone reste éteint pendant le rituel."], ["Il se remplit. ", "Des lignes de notes à chaque sort, 10 pages pour tes propres sorts et 12 pages de journal des lunes : au fil des années, il devient ton Livre des Ombres."], ["Un bel objet à garder et à transmettre. ", "194 pages illustrées en couleur, grand format, avec les gravures anciennes qui font l’âme du grimoire."]])}
<div class="bk-spreads">${BOOKS.livre.spreads.map(([k, c]) => `<figure><img src="/assets/livres/${k}-sm.webp" srcset="/assets/livres/${k}-sm.webp 760w, /assets/livres/${k}.webp 1400w" sizes="(max-width:760px) 100vw, 560px" width="1400" height="991" loading="lazy" decoding="async" alt="${esc(c)}"><figcaption>${esc(c)}</figcaption></figure>`).join("")}</div>
<article class="bk" id="${BOOKS.cal.slug}"><div class="bk-art">${bkCover(BOOKS.cal)}</div><div class="bk-txt"><p class="label">Calendrier illustré · ${BOOKS.cal.pages} pages en couleur</p><h2>${BOOKS.cal.n}</h2><p class="bk-sub">${esc(BOOKS.cal.sub)}</p>
<p>Douze lunes, huit sabbats, une année de magie. Chaque mois s’ouvre sur une double page : une gravure ancienne, le nom traditionnel de la lune, ses quatre phases à la minute près, le sabbat du mois, un geste de saison et le sort conseillé ; puis le mois jour par jour, avec des cadres pour noter tes intentions et ce que la lune t’a montré.</p>
<ul class="bk-list"><li>Un guide des phases : quoi commencer, quoi lâcher, quand</li><li>Les huit sabbats de 2027, avec les dates exactes des équinoxes et des solstices</li><li>L’année entière sur une seule page</li><li>Les grands rendez-vous du ciel : l’éclipse de Soleil du 2 août, les deux nouvelles lunes d’août</li></ul>
<p class="bk-spec">Broché grand format 21,6 × 27,9 cm · par ${BOOKAUTHOR}</p><div class="bk-btns">${bkBtns(BOOKS.cal)}</div><p class="bk-ship">Imprimé en couleur · livré par Amazon</p></div></article>
${whyHTML("Pourquoi un calendrier papier ?", [["Toute l’année sous les yeux. ", "Les phases à la minute près, les huit sabbats, le geste et le sort de chaque mois, sans rien avoir à chercher en ligne."], ["Déjà à l’heure de Paris. ", "Tout est calculé et converti pour toi, heure d’été comprise."], ["On écrit dedans. ", "Tes intentions du mois, ce que la lune t’a montré, et le bilan de l’année pour préparer 2028."]])}
<div class="bk-spreads">${BOOKS.cal.spreads.map(([k, c]) => `<figure><img src="/assets/livres/${k}-sm.webp" srcset="/assets/livres/${k}-sm.webp 760w, /assets/livres/${k}.webp 1400w" sizes="(max-width:760px) 100vw, 760px" width="1400" height="991" loading="lazy" decoding="async" alt="${esc(c)}"><figcaption>${esc(c)}</figcaption></figure>`).join("")}</div>
${faqHTML("Questions fréquentes", FAQ_FR)}
<p class="bk-taste">Pour goûter au livre avant de l’acheter, lis trois sorts complets sur le site : <a href="/sorts/bouteille-de-sorciere/">la bouteille de sorcière</a>, <a href="/sorts/eau-de-lune/">l’eau de lune</a> et <a href="/sorts/bocal-d-abondance/">le bocal d’abondance</a>.</p>
<aside class="dnote" style="margin-top:48px">Le grimoire en ligne reste entièrement gratuit. Acheter un livre, c’est aussi la meilleure façon de soutenir le site et de lui permettre de grandir.</aside>
</div></section>${stickyHTML([[`Livre des Ombres · ${BOOKS.livre.buy[0][1]}`, BOOKS.livre.buy[0][2], BOOKS.livre.buy[0][3]], [`Calendrier · ${BOOKS.cal.buy[0][1]}`, BOOKS.cal.buy[0][2], BOOKS.cal.buy[0][3]]])}` });

add({ url: "/livre-des-ombres/", page: "livre", title: "Le Livre des Ombres — grimoire de sorts à feuilleter | Le Grimoire de Minuit", desc: `Feuillette un Livre des Ombres de ${SPELLS.length} sorts : protection, amour, prospérité, bannissement, divination, magie lunaire. Recherche par ingrédient, lune ou niveau.`,
  body: `<section class="chap first" id="livre" style="border-bottom:0">
${head("Le Livre", "Le Livre des Ombres", "Treize chapitres, près de soixante sorts tirés de la magie populaire européenne, de la Wicca et de la sorcellerie moderne américaine. Feuillette-le page par page, ou cherche dans l’index.")}
${RULES}
<div class="bookbar">
<input id="q" type="search" placeholder="Chercher un sort, un ingrédient…" aria-label="Chercher dans le Livre des Ombres">
<select id="f-moon" aria-label="Filtrer par lune"><option value="">Toutes les lunes</option><option value="nouvelle">Nouvelle lune</option><option value="croissante">Lune croissante</option><option value="pleine">Pleine lune</option><option value="décroissante">Lune décroissante</option></select>
<select id="f-lvl" aria-label="Filtrer par niveau"><option value="">Tous niveaux</option><option value="1">Novice</option><option value="2">Initiée</option><option value="3">Adepte</option></select>
<div class="seg" role="group" aria-label="Affichage"><button type="button" id="v-book" aria-pressed="true">Feuilleter</button><button type="button" id="v-idx" aria-pressed="false">Index</button></div>
<span class="bookcount" id="bookcount"></span></div>
<div id="bookview"><div class="book-stage"><div class="tabs" id="tabs" aria-label="Chapitres du livre"></div>
<div class="book" id="book" tabindex="0" aria-label="Livre des Ombres, utilise les flèches pour tourner les pages"><div class="ribbon" aria-hidden="true"></div><div class="spread" id="spread" aria-live="polite"></div></div></div>
<div class="booknav"><button class="btn ghost small" type="button" id="prev">← Page précédente</button><span class="pos" id="pos"></span><button class="btn small" type="button" id="next">Page suivante →</button></div></div>
<div id="idxview" hidden></div>${AD_LIVRE("Le Livre des Ombres existe aussi en vrai livre")}</section>` });

add({ url: "/sorts/", page: "sorts", title: `Tous les sorts de sorcellerie (${SPELLS.length}) — index par chapitre | Le Grimoire de Minuit`, desc: `Index des ${SPELLS.length} sorts du Livre des Ombres : protection, purification, liens, amour, prospérité, bien-être, rêves, divination, glamour, éléments, lune et sceaux.`,
  ld: [crumbsLD(Object.assign([["/", "Accueil"], ["/sorts/", "Sorts"]], { url: "/sorts/" }))],
  body: `${crumbs([["/", "Accueil"], [null, "Sorts"]])}<section class="chap first" style="border-bottom:0">${head("Les Sorts", "Tous les sorts du grimoire", "Choisis un chapitre, puis un sort. Chaque page détaille le moment idéal, les ingrédients, le rituel pas à pas, l’incantation et l’histoire du sort.")}
${RULES}<div class="idx" id="spell-index"></div></section>` });

for (const s of ORDER) {
  const c = CH[s.ch], url = `/sorts/${s.slug}/`;
  const desc = clip(`${s.sub}. ${s.n} : ingrédients, rituel pas à pas, incantation, variantes et histoire. Lune ${s.moon.toLowerCase()}, ${s.day.toLowerCase()}.`);
  const cr = [["/", "Accueil"], ["/sorts/", "Sorts"], [`/sorts/#${c.id}`, c.n], [null, s.n]];
  add({ url, page: "sort", id: s.id, type: "article", title: `${s.n} — ${CHAPWORD[s.ch]} | Le Grimoire de Minuit`, desc,
    ld: [howto(s.n, s.sub, s.ing, s.steps, url), crumbsLD(Object.assign(cr.slice(0, 3).concat([[url, s.n]]), { url }))],
    body: `${crumbs(cr)}<section class="chap first" style="border-bottom:0">
<div class="book-stage solo"><div class="book"><div class="ribbon" aria-hidden="true"></div><div class="spread" id="spread"></div></div></div>
<div class="prevnext" id="prevnext"></div>
${ASK(url, "ce sort")}
<div class="related"><h2 class="t26" id="related-t" style="font-size:26px;margin-bottom:16px"></h2><div class="linkgrid" id="related"></div></div>
${(INGBYSPELL[s.id] || []).length ? `<div class="related"><h2 class="t26" style="font-size:26px;margin-bottom:14px">Les ingrédients de ce sort</h2><div class="ingchips">${INGBYSPELL[s.id].map((i) => `<a href="/ingredients/${i.slug}/">${esc(i.n)}</a>`).join("")}</div></div>` : ""}
${AD_LIVRE()}
<div class="cta-line"><a class="btn" href="/livre-des-ombres/#sort-${s.id}">Ouvrir dans le Livre des Ombres</a><a class="btn ghost" href="/atelier/">Composer mon propre sort</a></div>${NL()}</section>` });
}

/* ---------- English version: /en/, /en/spells/, /en/spells/<slug>/ ---------- */
const LVL_EN = ["", "Beginner", "Intermediate", "Advanced"];
const starsH = (n) => "✦".repeat(n) + "✧".repeat(3 - n);
const chImgH = (id, cls) => { const k = (IMGPLACE.ch || {})[id], im = IMG[k]; return im ? `<img class="${cls}" src="${im.src2}" width="${im.w}" height="${im.h}" loading="lazy" decoding="async" alt="" title="${esc(capEN(k))}">` : ""; };
const crumbsEN = (l) => crumbs(l, "Breadcrumb");
const lcardEN = (x) => { const e = enOf(x); return `<a class="lcard" href="${enSpellUrl(x)}"><b>${esc(e.n)}</b><span>${esc(e.sub)}</span><em>${starsH(x.lvl)} · ${esc(e.moon)} · ${esc(e.dur)}</em></a>`; };
function spreadEN(s) {
  const e = enOf(s), c = CH[s.ch], ce = CHAPTERS_EN[s.ch], pl = (ORDER.indexOf(s) + 1) * 2 + 1;
  const L = `<div class="page left"><div class="rh"><span>Book of Shadows</span><span>Chapter ${c.r} · ${esc(ce.n)}</span></div>`
   + `<div class="chap-intro">${chImgH(s.ch, "ci-img")}<b>Chapter ${c.r} — ${esc(ce.n)}</b>${esc(ce.i)}</div>`
   + `<h1>${esc(e.n)}</h1><p class="sub">${esc(e.sub)}</p>` + (e.m ? `<p class="marg">${esc(e.m)}</p>` : "")
   + `<div class="meta4"><div><span>Moon</span><b>${esc(e.moon)}</b></div><div><span>Day</span><b>${esc(e.day)}</b></div><div><span>Duration</span><b>${esc(e.dur)}</b></div><div><span>Level</span><b><i class="lvl" aria-hidden="true">${starsH(s.lvl)}</i> ${LVL_EN[s.lvl]}</b></div></div>`
   + `<h2 class="h5">You will need</h2><ul class="ing">${e.ing.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`
   + `<h2 class="h5">History &amp; tradition</h2><p class="note">${esc(e.note)}</p><span class="folio">${pl}</span></div>`;
  const R = `<div class="page right"><div class="rh"><span>${esc(e.n)}</span><span>${starsH(s.lvl)}</span></div>`
   + `<h2 class="h5" style="margin-top:0">The ritual</h2><ol class="rite">${e.steps.map((x) => `<li><span>${esc(x)}</span></li>`).join("")}</ol>`
   + `<h2 class="h5">Incantation</h2><p class="incant">${esc(e.inc)}</p>`
   + (e.var && e.var.length ? `<h2 class="h5">Variations</h2><ul class="var">${e.var.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "")
   + `<h2 class="h5">After the spell</h2><p class="after">${esc(e.after)}</p>`
   + (e.warn ? `<p class="warnink"><b>Caution.</b> ${esc(e.warn)}</p>` : "")
   + `<div class="page-actions"><button class="inkbtn" type="button" data-print>Print for my Book of Shadows</button><a class="inkbtn" href="/sorts/${s.slug}/" hreflang="fr">Version française</a></div><span class="folio">${pl + 1}</span></div>`;
  return L + R;
}
const RULES_EN = `<div class="rules" aria-label="The rules of the grimoire">
<div><b>Harm none</b><p>“An it harm none, do what ye will.” The Wiccan Rede, popularised by Doreen Valiente in 1964.</p></div>
<div><b>The threefold return</b><p>According to tradition, whatever you send out comes back to you three times. Cast with care.</p></div>
<div><b>Free will</b><p>You never force another person's will. You work on yourself or on a situation, never on someone else's heart.</p></div>
<div><b>Watch the flame</b><p>A candle is never left alone. Toxic plants are not touched. Magic does not replace a doctor.</p></div></div>`;
const EN_FEAT = ["bouteille", "eaudelune", "sigil", "coupure", "selnoir", "armoise", "abondance", "esbatlune"];
const ENHOME = () => {
  const sp = {}; SPELLS.forEach((x) => { const e = enOf(x); if (e) sp[x.id] = [e.n, enSpellUrl(x)]; });
  const ch = {}; CHAPTERS.forEach((c) => { ch[c.id] = CHAPTERS_EN[c.id].n; });
  const sb = {}; SAB.forEach((x) => { const e = SAB_EN && SAB_EN[x.id]; if (e) sb[x.id] = [e.when, e.t[0], `/en/sabbats/${e.slug}/`]; });
  return JSON.stringify({ sp, ch, sb }).replace(/</g, "\\u003c");
};
add({ url: "/en/", page: "en-home", lang: "en", title: "Le Grimoire de Minuit — witchcraft spells, rituals and folklore", desc: `A witch's grimoire in English: ${SPELLS.length} spells from European folk magic and modern witchcraft, ${RIT.length} rituals, the eight sabbats, tonight's moon, the tarot, correspondences and the true history of witchcraft.`,
  ld: [{ "@context": "https://schema.org", "@type": "WebSite", name: "Le Grimoire de Minuit", alternateName: "Grimoire de Minuit", url: SITE + "/en/", inLanguage: "en", publisher: { "@id": SITE + "/#organisation" }, description: "Online witchcraft grimoire: spells, rituals, sabbats and the history of witchcraft." }],
  body: `<section class="hero hero-art">
<div><p class="label">A complete grimoire · history, rituals &amp; spells</p>
<h1 style="margin-top:14px">Le Grimoire de Minuit<em>a Book of Shadows to leaf through, from the witch trials of the past to the witches of today</em></h1>
<p class="lede">From Greek binding tablets to the witch bottles buried under English thresholds, from the pedlars’ Petit Albert to Gerald Gardner’s Wicca, this grimoire gathers what witches have written, practised and handed down. Open the Book of Shadows, cast your circle and follow the Wheel of the Year.</p>
<div class="hero-links"><a class="btn" href="/en/spells/">Open the Book of Shadows</a><a class="btn ghost" href="/en/rituals/">The rituals</a><a class="btn ghost" href="/en/history/">Read the history</a></div>
<div class="hero-count"><span><b>${SPELLS.length}</b>spells</span><span><b>${CHAPTERS.length}</b>chapters</span><span><b>${RIT.length}</b>rituals</span><span><b>8</b>sabbats</span><span><b>${RECIPES.length}</b>recipes</span></div></div>
<p class="hero-credit">Francisco de Goya, <i>Witches’ Flight</i>, 1798. Museo del Prado.</p>
<aside class="moon-card" aria-labelledby="moon-title"><p class="label"><span id="moon-title">Tonight’s moon</span><span id="moon-date"></span></p>
<div class="moon-fig"><svg id="moon-svg" viewBox="-4 -4 108 108" role="img" aria-label="Current phase of the moon"></svg></div>
<p class="moon-name" id="moon-name"></p><p class="moon-meta" id="moon-meta"></p><p class="moon-advice" id="moon-advice"></p><div class="tonight" id="tonight" aria-label="Spells for tonight"></div></aside>
</section>
<script>window.ENHOME=${ENHOME()}</script>
<section class="chap news-wrap"><div class="chap-head"><p class="chap-num">New</p><div><h2>Latest updates</h2></div></div>
<div class="body-col">${newsListEN(NEWS_EN.slice(0, 4))}<div class="cta-line"><a class="btn ghost small" href="/en/whats-new/">See everything new</a></div></div></section>
<section class="chap"><div class="chap-head"><p class="chap-num">The Book</p><div><h2>Thirteen chapters of spells</h2><p>Every spell has its own page: the right moment, the ingredients, the ritual step by step, the incantation, the variations and its history.</p></div></div>
<div class="body-col"><div class="chapcards">${CHAPTERS.map((c) => { const ce = CHAPTERS_EN[c.id], n = SPELLS.filter((x) => x.ch === c.id).length, im = chImgH(c.id, "chthumb"); return `<a class="chapcard${im ? " hasimg" : ""}" href="/en/spells/#${ce.slug}">${im}<i style="background:${c.c}">${c.r}</i><span><b>${esc(ce.n)}</b><span>${n} spells</span></span></a>`; }).join("")}</div><div class="cta-line"><a class="btn" href="/en/spells/">Browse all ${SPELLS.length} spells</a></div>${AD_BOS_EN("The whole grimoire, in a real Book of Shadows")}</div></section>
<section class="chap"><div class="body-col" style="margin-left:0"><div class="sabteaser" id="sabteaser"></div></div></section>
<section class="chap"><div class="chap-head"><p class="chap-num">The Rules</p><div><h2>Before you begin</h2><p>Four principles run through the whole grimoire.</p></div></div>
<div class="body-col">${RULES_EN}</div></section>
<section class="chap"><div class="chap-head"><p class="chap-num">Features</p><div><h2>Stories from the dark</h2></div></div>
<div class="body-col"><div class="linkgrid">${DOSSIERS.filter((d) => DOSSIERS_EN[d.slug]).map((d) => { const e = DOSSIERS_EN[d.slug]; return `<a class="lcard" href="/en/dossiers/${e.slug}/"><b>${esc(e.n)}</b><span>${esc(clip(e.dek, 110))}</span><em>${esc(e.kicker.replace(/^Feature · /, ""))}</em></a>`; }).join("")}</div></div></section>
<section class="chap" style="border-bottom:0"><div class="chap-head"><p class="chap-num">Explore</p><div><h2>The whole grimoire</h2></div></div>
<div class="body-col"><div class="explore">
<a href="/en/what-kind-of-witch-are-you/"><b>What kind of witch are you?</b><span>The grimoire’s quiz, alone or in pairs</span></a>
<a href="/en/rituals/"><b>The rituals</b><span>Circle, altar, dedication, esbat…</span></a>
<a href="/en/sabbats/"><b>The sabbats</b><span>The Wheel of the Year and its eight festivals</span></a>
<a href="/en/divination/"><b>Divination</b><span>Tarot, flame, wax and tea leaves</span></a>
<a href="/en/correspondences/"><b>Correspondences</b><span>Days, colours, plants, stones, moons</span></a>
<a href="/en/recipes/"><b>Recipes</b><span>Black salt, moon water, incense, oils</span></a>
<a href="/en/plants-and-stones/"><b>Plants &amp; stones</b><span>The witch’s herbarium and stones</span></a>
<a href="/en/dossiers/"><b>The features</b><span>Salem, black magic, the forgotten male witches…</span></a>
<a href="/en/history/"><b>The history</b><span>Four thousand years of magic and trials</span></a>
<a href="/en/figures/"><b>The figures</b><span>From Circe to Doreen Valiente</span></a>
</div>
<aside class="dnote" style="margin-top:48px">Le Grimoire de Minuit was first written in French, and every page has been translated into English by hand. <a href="/" hreflang="fr">Visit the French site</a>.</aside></div></section>` });
{ const b = BOOKS_EN.bos;
add({ url: "/en/books/", page: "en-books", lang: "en", title: "Book of Shadows: illustrated grimoire, paperback & Kindle", desc: "The Book of Shadows of Le Grimoire de Minuit: 57 spells, rituals and correspondences in an illustrated edition of 194 colour pages. Paperback and Kindle ebook on Amazon.",
  ld: [bookLD(b, "en", "USD", `${SITE}/en/books/#${b.slug}`), faqLD(FAQ_EN)],
  body: `${crumbsEN([["/en/", "Home"], [null, "Books"]])}<section class="chap first" style="border-bottom:0">${head("The Books", "The grimoire as a real book", "To keep the grimoire on a shelf, write in it with a pencil and carry it to the altar. An illustrated book, printed in colour and available on Amazon.")}
<div class="body-col">
<article class="bk" id="${b.slug}"><div class="bk-art">${bkCoverEN(b, "bk-cv", false)}</div><div class="bk-txt"><p class="label">Illustrated edition · ${b.pages} colour pages</p><h2>${b.n}</h2><p class="bk-sub">${esc(b.sub)}</p>
<p>A real Book of Shadows, illustrated, to keep, to fill and to hand down. The 57 spells of the grimoire, drawn from European folk magic, Wicca and modern witchcraft, arranged in 13 chapters. Each spell fills a two-page spread: the best moment to cast it, the ingredients, the ritual step by step, the incantation, variations, its history, and lines for your notes.</p>
<ul class="bk-list"><li>The tables of correspondences: days, colours, plants, stones, the flame, shapes and the 22 major arcana of the tarot</li><li>The eight sabbats of the Wheel of the Year</li><li>10 pages to write your own spells and a 12-month moon journal</li><li>Old engravings and paintings: Dürer, Schongauer, Fuseli, Waterhouse, Goya…</li></ul>
<p class="bk-spec">Large-format paperback, 8.5 × 11 in · Kindle ebook · by ${BOOKAUTHOR} · ISBN ${b.isbn}</p><div class="bk-btns">${bkBtnsEN(b)}</div><p class="bk-ship">Printed in colour · shipped by Amazon</p>${bkUK(b)}</div></article>
${whyHTML("Why the book, when the grimoire is free?", [["Away from the screen, by the altar. ", "Read it by candlelight, take it into the garden, and keep your phone switched off during the ritual."], ["It fills up. ", "Lines for notes on every spell, 10 pages for your own spells and 12 pages of moon journal: over the years, it becomes your own Book of Shadows."], ["A beautiful object to keep and hand down. ", "194 illustrated colour pages in large format, with the old engravings that give the grimoire its soul."]])}
<div class="bk-spreads">${b.spreads.map(([k, c]) => `<figure><img src="/assets/livres/${k}-sm.webp" srcset="/assets/livres/${k}-sm.webp 760w, /assets/livres/${k}.webp 1400w" sizes="(max-width:760px) 100vw, 560px" width="1400" height="991" loading="lazy" decoding="async" alt="${esc(c)}"><figcaption>${esc(c)}</figcaption></figure>`).join("")}</div>
${faqHTML("Frequently asked questions", FAQ_EN)}
<p class="bk-taste">To get a taste of the book before buying it, read three full spells on the site: <a href="/en/spells/witch-bottle/">the witch bottle</a>, <a href="/en/spells/how-to-make-moon-water/">moon water</a> and <a href="/en/spells/abundance-money-jar/">the abundance jar</a>.</p>
<aside class="dnote" style="margin-top:40px">The French editions, <i>Livre des Ombres</i> and <i>Calendrier lunaire 2027</i>, are on the <a href="/livres/" hreflang="fr">French site</a>.</aside>
</div></section>${stickyHTML([[`Paperback · ${b.buy[0][1]}`, b.buy[0][2], b.buy[0][3]], [`Kindle · ${b.buy[1][1]}`, b.buy[1][2], b.buy[1][3]]], "Buy on Amazon")}` });
}
add({ url: "/en/spells/", page: "en-spells", lang: "en", title: `All witchcraft spells (${SPELLS.length}) by chapter | Le Grimoire de Minuit`, desc: `Index of the ${SPELLS.length} spells in the Book of Shadows: protection, cleansing, binding, love, money and luck, healing, dreams, divination, glamour, elements, moon magic, sigils and Samhain.`,
  ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/spells/", "Spells"]], { url: "/en/spells/" }))],
  body: `${crumbsEN([["/en/", "Home"], [null, "Spells"]])}<section class="chap first" style="border-bottom:0">${head("The Spells", "Every spell in the grimoire", "Choose a chapter, then a spell. Each page gives the best moment to cast it, the ingredients, the ritual step by step, the incantation and the history of the spell.")}
${RULES_EN}<div class="idx">${CHAPTERS.map((c) => { const ce = CHAPTERS_EN[c.id], im = chImgH(c.id, "idx-img"); return `<div class="idx-ch" id="${ce.slug}">${im ? `<div class="idx-head">${im}<div>` : "<div>"}<h2 class="t26"><i>${c.r}</i>${esc(ce.n)}</h2><p class="subintro" style="margin:0 0 16px">${esc(ce.i)}</p></div>${im ? "</div>" : ""}<div class="linkgrid">${ORDER.filter((x) => x.ch === c.id).map(lcardEN).join("")}</div></div>`; }).join("")}</div>${AD_BOS_EN("The Book of Shadows also exists as a real book")}</section>` });
for (const s of ORDER) {
  const e = enOf(s); if (!e) continue;
  const ce = CHAPTERS_EN[s.ch], url = enSpellUrl(s), k = ORDER.indexOf(s), pv = ORDER[k - 1], nx = ORDER[k + 1];
  const desc = clip(`${e.sub}. ${e.n}: ingredients, step-by-step ritual, incantation, variations and history. ${e.moon} moon, ${e.day}.`);
  const cr = [["/en/", "Home"], ["/en/spells/", "Spells"], [`/en/spells/#${ce.slug}`, ce.n], [null, e.n]];
  add({ url, page: "en-spell", lang: "en", type: "article", title: `${e.n} — ${ce.n.toLowerCase().includes("spell") ? ce.n : ce.n + " spell"} | Le Grimoire de Minuit`, desc,
    ld: [howto(e.n, e.sub, e.ing, e.steps, url, "en"), crumbsLD(Object.assign(cr.slice(0, 3).concat([[url, e.n]]), { url }))],
    body: `${crumbsEN(cr)}<section class="chap first" style="border-bottom:0">
<div class="book-stage solo"><div class="book"><div class="ribbon" aria-hidden="true"></div><div class="spread" id="spread">${spreadEN(s)}</div></div></div>
<div class="prevnext">${pv ? `<a href="${enSpellUrl(pv)}"><span>← Previous spell</span><b>${esc(enOf(pv).n)}</b></a>` : "<span></span>"}${nx ? `<a class="nx" href="${enSpellUrl(nx)}"><span>Next spell →</span><b>${esc(enOf(nx).n)}</b></a>` : ""}</div>
${ING_EN && (INGBYSPELL[s.id] || []).length ? `<div class="related"><h2 class="t26" style="font-size:26px;margin-bottom:14px">Ingredients in this spell</h2><div class="ingchips">${INGBYSPELL[s.id].filter((i) => ING_EN[i.slug]).map((i) => `<a href="/en/plants-and-stones/${ING_EN[i.slug].slug}/">${esc(ING_EN[i.slug].n)}</a>`).join("")}</div></div>` : ""}
<div class="related"><h2 class="t26" style="font-size:26px;margin-bottom:16px">More from “${esc(ce.n)}”</h2><div class="linkgrid">${ORDER.filter((x) => x.ch === s.ch && x !== s).map(lcardEN).join("")}</div></div>
${AD_BOS_EN()}<div class="cta-line"><a class="btn" href="/en/spells/">All spells</a><a class="btn ghost" href="/sorts/${s.slug}/" hreflang="fr">Lire en français</a></div></section>` });
}

/* English rituals and sabbats */
const ritEnUrl = (r) => `/en/rituals/${RIT_EN[r.id].slug}/`, sabEnUrl = (sb) => `/en/sabbats/${SAB_EN[sb.id].slug}/`;
function ritualEN(r) {
  const e = RIT_EN[r.id], im = IMG["magic-circle"];
  return `<div class="ritual"><div><h1 class="rt40">${esc(e.n)}</h1><div class="meta-line"><span>Duration <b>${esc(e.dur)}</b></span><span>Moon <b>${esc(e.moon)}</b></span><span>Level <b>${esc(e.lvl)}</b></span></div><p class="intro">${esc(e.intro)}</p><div class="kit"><p class="label">You will need</p><ul>${e.kit.map((k) => `<li>${esc(k)}</li>`).join("")}</ul></div>${im ? `<img class="rit-vign" src="${im.src2}" width="${im.w}" height="${im.h}" loading="lazy" decoding="async" alt="" title="${esc(capEN("magic-circle"))}">` : ""}</div><ol class="steps">${e.steps.map((st) => `<li><div><h3 class="st">${esc(st[0])}</h3><p>${esc(st[1])}</p>${st[2] ? `<p class="say">“${esc(st[2])}”</p>` : ""}</div></li>`).join("")}</ol></div>`;
}
const sabRowEN = (cur) => `<nav class="sabrow" aria-label="The eight sabbats">${SAB.map((x) => `<a href="${sabEnUrl(x)}"${x === cur ? ' aria-current="page"' : ""}>${esc(x.n)}</a>`).join("")}</nav>`;
function sabbatEN(sb) {
  const e = SAB_EN[sb.id], M = e.more;
  const lk = (id) => { const x = SPELLS.find((y) => y.id === id); return x ? ` <a href="${enSpellUrl(x)}">${esc(enOf(x).n)} →</a>` : ""; };
  let h = `<p class="label">Sabbat</p><h1 class="rt46">${esc(sb.n)}</h1><p class="when">${esc(e.when)}</p><p class="alias">${esc(e.alias)}</p><div class="txt">${e.t.map((x) => `<p>${esc(x)}</p>`).join("")}</div>`
   + `<div class="corr"><div><span class="label">Colours</span>${esc(e.cols)}</div><div><span class="label">Herbs</span>${esc(e.herbs)}</div><div><span class="label">Stones</span>${esc(e.stones)}</div><div><span class="label">At the table</span>${esc(e.food)}</div><div><span class="label">Deities</span>${esc(e.gods)}</div><div><span class="label">Symbols</span>${esc(e.sym)}</div></div>`
   + `<div class="two"><div><h2 class="t4">Celebrating ${esc(sb.n)}</h2><ol>${e.rit.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></div><div class="cook"><p class="label" style="color:var(--sepia-3)">Seasonal recipe</p><h3 class="t4" style="margin:4px 0 6px">${esc(e.rec[0])}</h3><p>${esc(e.rec[1])}</p></div></div>`;
  if (M) h += `<h2 class="sub t30">The night of the 31st, hour by hour</h2><ol class="timeline night">${M.night.map((x) => `<li><span class="yr">${esc(x[0])}</span><div><p>${esc(x[1])}${lk(x[2])}</p></div></li>`).join("")}</ol>`
   + `<h2 class="sub t30">Samhain spells</h2><div class="linkgrid">${ORDER.filter((x) => x.ch === "samhain").concat(SPELLS.filter((x) => x.id === "pelure")).map(lcardEN).join("")}</div>`
   + `<h2 class="sub t30">From Samhain to Halloween</h2><div class="hist">${M.history.map((x) => `<div><h3 class="t21">${esc(x[0])}</h3><p>${esc(x[1])}</p></div>`).join("")}</div>`
   + `<h2 class="sub t30">Samhain food</h2><div class="recs">${M.recipes.map((r) => `<article class="rec"><p class="label">Recipe</p><h3 class="t24">${esc(r[0])}</h3><p style="font-size:15px">${esc(r[1])}</p>${r[2] ? `<p style="margin-top:8px"><a style="color:var(--redink)" href="${enSpellUrl(SPELLS.find((y) => y.id === r[2]))}">See the recipe →</a></p>` : ""}</article>`).join("")}</div>`;
  return h;
}
if (RIT_EN) {
  add({ url: "/en/rituals/", page: "en-rituals", lang: "en", title: `Witchcraft rituals step by step (${RIT.length}) | Le Grimoire de Minuit`, desc: "Setting up an altar, casting a circle, self-dedication, consecrating tools, the full moon esbat, cakes and ale, house blessing: the core rituals of modern witchcraft, step by step.",
    ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/rituals/", "Rituals"]], { url: "/en/rituals/" }))],
    body: `${crumbsEN([["/en/", "Home"], [null, "Rituals"]])}<section class="chap first" style="border-bottom:0">${head("The Rituals", "Rituals, step by step", "Spells need a framework. These are the core rituals of modern witchcraft, with the materials, every step and the words to say.")}<div class="body-col">${figEN(IMGPLACE.rituels)}<div class="linkgrid">${RIT.map((r) => { const e = RIT_EN[r.id]; return `<a class="lcard" href="${ritEnUrl(r)}"><b>${esc(e.n)}</b><span>${esc(clip(e.intro, 110))}</span><em>${esc(e.dur)} · ${esc(e.lvl)}</em></a>`; }).join("")}</div></div></section>` });
  RIT.forEach((r, k) => {
    const e = RIT_EN[r.id], url = ritEnUrl(r), pv = RIT[k - 1], nx = RIT[k + 1];
    add({ url, page: "en-ritual", lang: "en", type: "article", title: `${e.n} — witchcraft ritual step by step | Le Grimoire de Minuit`, desc: clip(e.intro),
      ld: [howto(e.n, e.intro, e.kit, e.steps.map((st) => st[0] + ": " + st[1] + (st[2] ? ` “${st[2]}”` : "")), url, "en"), crumbsLD(Object.assign([["/en/", "Home"], ["/en/rituals/", "Rituals"], [url, e.n]], { url }))],
      body: `${crumbsEN([["/en/", "Home"], ["/en/rituals/", "Rituals"], [null, e.n]])}<section class="chap first" style="border-bottom:0">${ritualEN(r)}<div class="prevnext" style="margin-top:48px">${pv ? `<a href="${ritEnUrl(pv)}"><span>← Previous ritual</span><b>${esc(RIT_EN[pv.id].n)}</b></a>` : "<span></span>"}${nx ? `<a class="nx" href="${ritEnUrl(nx)}"><span>Next ritual →</span><b>${esc(RIT_EN[nx.id].n)}</b></a>` : ""}</div><div class="cta-line"><button class="btn" type="button" data-print>Print this ritual</button><a class="btn ghost" href="/en/rituals/">All rituals</a><a class="btn ghost" href="/rituels/${r.slug}/" hreflang="fr">Lire en français</a></div></section>` });
  });
}
if (SAB_EN) {
  add({ url: "/en/sabbats/", page: "en-sabbats", lang: "en", title: "The Wheel of the Year: the 8 witches' sabbats | Le Grimoire de Minuit", desc: "Samhain, Yule, Imbolc, Ostara, Beltane, Litha, Lughnasadh and Mabon: dates, history, correspondences, rituals and recipes for the eight sabbats of the Wheel of the Year.",
    ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/sabbats/", "Sabbats"]], { url: "/en/sabbats/" }))],
    body: `${crumbsEN([["/en/", "Home"], [null, "Sabbats"]])}<section class="chap first" style="border-bottom:0">${head("The Sabbats", "The Wheel of the Year", "Eight festivals mark the witches' year: the solstices and equinoxes, and the four great Celtic festivals that fall between them. Dates are for the Northern Hemisphere.")}<div class="body-col">${figEN(IMGPLACE.sabbats)}<div class="linkgrid">${SAB.map((sb) => { const e = SAB_EN[sb.id]; return `<a class="lcard" href="${sabEnUrl(sb)}"><b>${esc(sb.n)}</b><span>${esc(e.alias)}</span><em>${esc(e.when)}</em></a>`; }).join("")}</div></div></section>` });
  for (const sb of SAB) {
    const e = SAB_EN[sb.id], url = sabEnUrl(sb);
    add({ url, page: "en-sabbat", lang: "en", type: "article", title: e.more ? `${sb.n}: how to celebrate the night of 31 October, spells and the history of Halloween | Le Grimoire de Minuit` : `${sb.n} (${e.when.replace(/ · .*/, "")}): history, rituals and recipe | Le Grimoire de Minuit`, desc: e.more ? "How to celebrate Samhain on 31 October: the night hour by hour, traditional spells (candle in the window, dumb supper, nuts in the fire, midnight mirror), the history of Halloween and recipes." : clip(`${sb.n}, ${e.alias.toLowerCase()}: ${e.t[0]}`),
      ld: [{ "@context": "https://schema.org", "@type": "Article", headline: `${sb.n}: history, correspondences and rituals`, inLanguage: "en", url: SITE + url, image: SITE + "/assets/og.png", author: { "@type": "Organization", name: "Endam Digital" } }, crumbsLD(Object.assign([["/en/", "Home"], ["/en/sabbats/", "Sabbats"], [url, sb.n]], { url }))],
      body: `${crumbsEN([["/en/", "Home"], ["/en/sabbats/", "Sabbats"], [null, sb.n]])}<section class="chap first" style="border-bottom:0"><div class="body-col" style="margin-left:0;max-width:900px"><div class="sab-detail solo">${sabbatEN(sb)}</div>${sabRowEN(sb)}<div class="cta-line"><a class="btn ghost" href="/en/sabbats/">The Wheel of the Year</a><a class="btn ghost" href="/sabbats/${sb.slug}/" hreflang="fr">Lire en français</a></div></div></section>` });
  }
}

add({ url: "/atelier/", page: "atelier", title: "Générateur de sorts et forge à sigils | Le Grimoire de Minuit", desc: "Compose ton propre sort selon les correspondances traditionnelles (lune, jour, couleur, herbes, pierres) et crée ton sigil avec la méthode d’Austin Osman Spare.",
  body: `${crumbs([["/", "Accueil"], [null, "Atelier"]])}<section class="chap first" style="border-bottom:0">${head("L’Atelier", "L’atelier du sorcier", "Quand tu connais les règles, tu peux écrire tes propres sorts. Un générateur assemble les correspondances traditionnelles, et une forge transforme une phrase en sigil.")}
<div class="body-col"><div class="forge"><div><p class="label">Générateur</p><h2 style="font-size:34px;margin-top:6px">Compose ton sort</h2><p class="intro">Choisis une intention et un geste. Le grimoire rassemble le moment, la couleur, les herbes et la pierre, puis écrit la formule.</p>
<div class="field"><label class="label" for="f-name">Ton prénom (facultatif)</label><input id="f-name" type="text" placeholder="ex. Cédric" maxlength="40" autocomplete="off"></div>
<div class="field"><span class="label" id="lbl-int">Intention</span><div class="chips" id="chips-int" role="group" aria-labelledby="lbl-int"></div></div>
<div class="field"><span class="label" id="lbl-form">Geste</span><div class="chips" id="chips-form" role="group" aria-labelledby="lbl-form"></div></div></div>
<div><article class="recipe" id="recipe" aria-live="polite"></article><div class="actions"><button class="btn" type="button" id="copy-spell">Copier le sort</button></div></div></div>
<div class="sigil"><div><p class="label">Méthode d’Austin Osman Spare</p><h2 class="sub" style="font-size:30px;margin-top:6px;margin-bottom:12px">La forge à sigils</h2>
<p class="subintro" style="margin:0">Écris ton intention au présent et en positif. La forge retire les voyelles et les lettres en double, puis relie les lettres restantes sur la roue de l’alphabet. Recopie le sigil à la main, charge-le, puis brûle-le et oublie-le. <a href="/sorts/sigil/">Lire le sort du sigil</a>.</p>
<div class="field"><label class="label" for="sig-in">Ton intention</label><input id="sig-in" type="text" value="Je suis serein et confiant" maxlength="80" autocomplete="off"></div><div class="sigil-steps" id="sig-steps"></div></div>
<div class="sigil-out"><svg id="sig-svg" viewBox="0 0 400 400" role="img" aria-label="Sigil généré"></svg></div></div></div></section>` });

add({ url: "/rituels/", page: "rituels", title: `Rituels de sorcellerie pas à pas (${RIT.length}) | Le Grimoire de Minuit`, desc: "Monter son autel, tracer le cercle, auto-dédicace, consacrer ses outils, esbat de pleine lune, gâteaux et vin, bénir une maison : les rituels fondamentaux, étape par étape.",
  body: `${crumbs([["/", "Accueil"], [null, "Rituels"]])}<section class="chap first" style="border-bottom:0">${head("Les Rituels", "Rituels, pas à pas", "Les sorts ont besoin d’un cadre. Voici les rituels fondamentaux de la sorcellerie moderne, avec le matériel, chaque étape et les paroles à dire.")}<div class="body-col">${fig(IMGPLACE.rituels)}<div class="linkgrid" id="rit-index"></div></div></section>` });
for (const r of RIT) {
  const url = `/rituels/${r.slug}/`, cr = [["/", "Accueil"], ["/rituels/", "Rituels"], [null, r.n]];
  add({ url, page: "rituel", id: r.id, type: "article", title: `${r.n} — rituel de sorcellerie pas à pas | Le Grimoire de Minuit`, desc: clip(r.intro),
    ld: [howto(r.n, r.intro, r.kit, r.steps.map((s) => s[0] + " : " + s[1] + (s[2] ? " « " + s[2] + " »" : "")), url), crumbsLD(Object.assign([["/", "Accueil"], ["/rituels/", "Rituels"], [url, r.n]], { url }))],
    body: `${crumbs(cr)}<section class="chap first" style="border-bottom:0"><div id="rit-panel"></div><div class="prevnext" id="prevnext" style="margin-top:48px"></div>${ASK(url, "ce rituel")}<div class="cta-line"><button class="btn" type="button" data-print>Imprimer ce rituel</button><a class="btn ghost" href="/rituels/">Tous les rituels</a><a class="btn ghost" href="/livre-des-ombres/">Le Livre des Ombres</a></div></section>` });
}

add({ url: "/sabbats/", page: "sabbats", title: "La roue de l’année : les 8 sabbats des sorcières | Le Grimoire de Minuit", desc: "Samhain, Yule, Imbolc, Ostara, Beltane, Litha, Lughnasadh et Mabon : dates, histoire, correspondances, rituels et recettes des huit sabbats de la roue de l’année.",
  body: `${crumbs([["/", "Accueil"], [null, "Sabbats"]])}<section class="chap first" style="border-bottom:0">${head("Les Sabbats", "La roue de l’année", "Huit fêtes rythment l’année des sorcières : les solstices et équinoxes, et les quatre grandes fêtes celtiques entre eux. Le trait doré marque aujourd’hui (dates de l’hémisphère nord).")}
<div class="wheel-grid body-col"><div class="wheel" id="wheel"><svg viewBox="0 0 400 400" aria-hidden="true" id="wheel-svg"></svg><div class="wheel-center"><div><span class="label">Aujourd’hui</span><b id="today-label"></b></div></div></div><div class="sab-detail" id="sab-detail" aria-live="polite"></div></div>
<div class="body-col"><nav class="sabrow" id="sabrow" aria-label="Les huit sabbats"></nav>${fig(IMGPLACE.sabbats)}${AD_CAL()}</div></section>` });
for (const sb of SAB) {
  const url = `/sabbats/${sb.slug}/`;
  add({ url, page: "sabbat", id: sb.id, type: "article", title: sb.more ? `${sb.n} 2026 : rituels de la nuit du 31 octobre, sorts et histoire d’Halloween | Le Grimoire de Minuit` : `${sb.n} (${sb.when.replace(/ · .*/, "")}) — histoire, rituels et recette | Le Grimoire de Minuit`, desc: sb.more ? "Comment célébrer Samhain le 31 octobre : la nuit heure par heure, 8 sorts traditionnels (bougie à la fenêtre, repas muet, noix dans le feu, miroir de minuit), l’histoire d’Halloween et les recettes." : clip(`${sb.n}, ${sb.alias.toLowerCase()} : ${sb.t[0]}`),
    ld: [{ "@context": "https://schema.org", "@type": "Article", headline: `${sb.n} : histoire, correspondances et rituels`, inLanguage: "fr", url: SITE + url, image: SITE + "/assets/og.png", author: { "@type": "Organization", name: "Endam Digital" } }, crumbsLD(Object.assign([["/", "Accueil"], ["/sabbats/", "Sabbats"], [url, sb.n]], { url }))],
    body: `${crumbs([["/", "Accueil"], ["/sabbats/", "Sabbats"], [null, sb.n]])}<section class="chap first" style="border-bottom:0"><div class="body-col" style="margin-left:0;max-width:900px"><div class="sab-detail solo" id="sab-detail"></div>${sb.more ? `<div class="cta-line"><a class="btn" href="/dossiers/toussaint/">En France : la Toussaint et la nuit des âmes →</a><a class="btn ghost" href="/dossiers/france/">La sorcellerie en France</a></div>` : ""}<nav class="sabrow" id="sabrow" aria-label="Les huit sabbats"></nav>${AD_CAL()}</div>${NL()}</section>` });
}

const simple = (url, page, crumb, title, desc, inner) => add({ url, page, title, desc, body: `${crumbs([["/", "Accueil"], [null, crumb]])}<section class="chap first" style="border-bottom:0">${inner}</section>` });
simple("/outils/", "outils", "Outils", "Les outils de la sorcière : athamé, baguette, chaudron… | Le Grimoire de Minuit", "Athamé, baguette, calice, pentacle, chaudron, balai, boline, bougies, Livre des Ombres : rôle, élément et alternative bon marché pour chaque outil de sorcellerie.",
  `${head("Les Outils", "Les outils de la sorcière", "La plupart viennent des grimoires de magie cérémonielle de la Renaissance, comme la Clavicule de Salomon, repris par Gerald Gardner. Aucun n’est obligatoire.")}<div class="cards body-col" id="tools"></div>`);
simple("/recettes/", "recettes", "Recettes", "Recettes de sorcière : sel noir, eau de lune, encens, huiles | Le Grimoire de Minuit", "Sel noir, eau de lune, eau solaire, encens de protection, huiles magiques, eau de rose, vinaigre des quatre voleurs : les préparations de base du grimoire.",
  `${head("L’Officine", "Recettes du grimoire", "Sels, eaux, encens et huiles : les préparations de base qu’on garde en réserve, dans des bocaux étiquetés et datés.")}<div class="recs body-col" id="recs"></div>`);
simple("/divination/", "divination", "Divination", "Divination : tirage de tarot, flamme, cire et feuilles de thé | Le Grimoire de Minuit", "Tire trois cartes du tarot de Marseille, découvre les 22 arcanes majeurs, le langage de la flamme des bougies et le dictionnaire des formes pour lire le thé et la cire.",
  `${head("La Divination", "Lire les signes", "Le tarot, la flamme, la cire, les feuilles de thé. Pose une question claire, respire, et laisse venir la première impression.")}
<div class="body-col"><h2 class="sub" style="font-size:30px;margin-bottom:22px">Tirage des trois cartes</h2><p class="subintro">Pense à ta question, puis tire trois arcanes majeurs du tarot de Marseille : le passé, le présent, l’avenir. Une carte renversée nuance ou retourne son sens.</p>
<div class="actions" style="margin-bottom:22px"><button class="btn" type="button" id="draw">Tirer les cartes</button></div><div class="tarot" id="tarot"></div>${Object.keys(TAROTIMG).length ? `<p class="tcredit">Cartes : ${esc(TAROTCRED.deck || "Tarot de Jean Dodal, Lyon, vers 1701")}. Domaine public, <a href="https://commons.wikimedia.org/wiki/Category:Jean_Dodal_tarot" target="_blank" rel="noopener">Wikimedia Commons</a>.${TAROTIMG[0] ? (TAROTCRED["00"] && !/public domain|cc0|^pd/i.test(TAROTCRED["00"].license || "") ? ` Le Mat : <a href="${TAROTCRED["00"].page}" target="_blank" rel="noopener">${esc(TAROTCRED["00"].commons.replace(/^File:/, ""))}</a>${TAROTCRED["00"].artist ? ", " + esc(TAROTCRED["00"].artist) : ""}, licence ${esc(TAROTCRED["00"].license)}.` : "") : " Le Mat garde son dessin, faute de reproduction ancienne libre de droits."}</p>` : ""}
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">Les vingt-deux arcanes majeurs</h2><div class="arcana" id="arcana"></div></div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">Le langage de la flamme</h2><p class="subintro">Pendant un sort de bougie, les sorcières observent la flamme, la fumée et la cire. Vérifie d’abord qu’il n’y a ni courant d’air ni mèche trop longue.</p><div class="tbl-wrap"><table><thead><tr><th>Signe</th><th>Ce qu’on y lit</th></tr></thead><tbody id="candle"></tbody></table></div></div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">Dictionnaire des formes</h2><p class="subintro">Pour lire les feuilles de thé, le marc de café ou la cire figée dans l’eau froide. Voir aussi <a href="/sorts/tasse-de-the/">la tasse de thé</a> et <a href="/sorts/ceromancie/">la céromancie</a>.</p><div class="symgrid" id="symbols"></div></div></div>`);
simple("/correspondances/", "correspondances", "Correspondances", "Tables de correspondances magiques : jours, couleurs, plantes, pierres | Le Grimoire de Minuit", "Les correspondances de la sorcellerie : jours et planètes, éléments, couleurs des bougies, 30 plantes, 24 pierres, phases de la lune et pleines lunes de l’année.",
  `${head("Les Tables", "Tables de correspondances", "Le français garde la trace des planètes : lundi est le jour de la Lune, mardi de Mars, mercredi de Mercure, jeudi de Jupiter, vendredi de Vénus. Ces correspondances anciennes sont la grammaire de tous les sorts.")}
<div class="body-col"><h2 class="sub" style="font-size:30px;margin-bottom:22px">Les jours et les astres</h2><div class="tbl-wrap"><table><thead><tr><th>Jour</th><th>Astre</th><th>Couleurs</th><th>Pour…</th><th>Pierre</th></tr></thead><tbody id="days"></tbody></table></div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">Les éléments</h2><p class="subintro">Au XVIᵉ siècle, le médecin Paracelse leur associe des esprits : gnomes, sylphes, salamandres et ondines.</p><div class="tbl-wrap"><table><thead><tr><th>Élément</th><th>Direction</th><th>Saison</th><th>Outils</th><th>Signes</th><th>Pour…</th><th>Esprits</th></tr></thead><tbody id="elements"></tbody></table></div></div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">Les couleurs des bougies</h2><div class="swatches" id="colors"></div></div>
<div class="block corr-grid"><div><h2 class="sub" style="font-size:30px;margin-bottom:22px">L’herbier</h2><dl class="herb" id="herbs"></dl></div><div><h2 class="sub" style="font-size:30px;margin-bottom:22px">Les pierres</h2><dl class="herb" id="stones"></dl></div></div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">Les phases de la lune</h2><div class="phases" id="phases"></div></div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">Les pleines lunes de l’année</h2><p class="subintro">Les noms traditionnels de l’almanach nord-américain, que les sorcières utilisent pour leurs esbats.</p><div class="moons" id="moons"></div></div>${AD_CAL()}</div>`);
simple("/histoire/", "histoire", "Histoire", "Histoire de la sorcellerie : de l’Antiquité à la Wicca | Le Grimoire de Minuit", "Code d’Hammurabi, Malleus Maleficarum, procès de North Berwick, Pendle, Salem, affaire des poisons, Anna Göldi, Gerald Gardner : quatre mille ans d’histoire de la sorcellerie.",
  `${head("L’Histoire", "Une histoire de la sorcellerie", "Quatre mille ans de magie, de peur et de renouveau. Pendant des siècles, la sorcière a été à la fois une guérisseuse de village, une figure de légende et une accusée.")}
<div class="body-col"><div class="stat-row" aria-label="La chasse aux sorcières en chiffres"><div class="stat"><b>≈ 1450–1750</b><span>les trois siècles des grands procès en Europe</span></div><div class="stat"><b>40 à 60 000</b><span>exécutions selon les estimations d’historiens les plus citées</span></div><div class="stat"><b>≈ 80 %</b><span>de femmes parmi les personnes condamnées</span></div></div><div id="eras"></div></div>`);
simple("/figures/", "figures", "Figures", "Sorcières célèbres : mythes, accusées et fondatrices | Le Grimoire de Minuit", "Hécate, Circé, Baba Yaga, Morgane, Agnes Sampson, La Voisin, Tituba, Marie Laveau, Gerald Gardner, Doreen Valiente, Starhawk : les grandes figures de la sorcellerie.",
  `${head("Les Figures", "Magiciennes, accusées &amp; fondatrices", "Des déesses et héroïnes des mythes, des femmes bien réelles jugées pour sorcellerie, et celles et ceux qui ont fait renaître la sorcellerie au XXᵉ siècle.")}<div class="body-col"><div class="tabrow" id="fig-tabs" role="group" aria-label="Filtrer les figures"></div><div class="cards" id="figs"></div></div>`);
simple("/glossaire/", "glossaire", "Glossaire", "Glossaire de la sorcellerie : athamé, esbat, sigil, coven… | Le Grimoire de Minuit", "Les mots de la sorcellerie expliqués simplement : athamé, besom, coven, deosil, esbat, handfasting, pentacle, Rede, sabbat, sigil, skyclad, widdershins et bien d’autres.",
  `${head("Le Glossaire", "Les mots du métier", "Pour lire les vieux grimoires comme les livres modernes, en français comme en anglais.")}<dl class="gloss body-col" id="gloss"></dl>`);
simple("/a-propos/", "apropos", "À propos", "À propos et sources | Le Grimoire de Minuit", "Le Grimoire de Minuit rassemble et réécrit en français des sources historiques et des pratiques de la sorcellerie moderne. Précautions et liste des sources.",
  `${head("À propos", "À propos du grimoire", "")}<div class="body-col about"><p>Le Grimoire de Minuit est un projet d’<a href="https://endam-digital.com">Endam Digital</a>. Il rassemble l’histoire de la sorcellerie européenne, les pratiques de la sorcellerie moderne (Wicca, sorcellerie solitaire, magie populaire) et les traditions qui les nourrissent, réécrites en français à partir de sources historiques et de sites de référence français et américains.</p><p>Les rituels et les sorts relèvent de traditions et de croyances. Ils sont présentés pour leur intérêt culturel, historique et personnel, sans prétention scientifique.</p>
<div style="margin-block:36px">${WARN}</div><h2 class="sub" style="font-size:30px;margin-bottom:22px">Sources</h2><ul class="sources" id="sources-list"></ul></div>`);


/* ---------- dossiers ---------- */
function block(bk) {
  if (bk.p) return `<p>${esc(bk.p)}</p>`;
  if (bk.note) return `<aside class="dnote">${esc(bk.note)}</aside>`;
  if (bk.quote) return `<blockquote class="dquote"><p>« ${esc(bk.quote)} »</p><cite>${esc(bk.by)}</cite></blockquote>`;
  if (bk.timeline) return `<ol class="timeline dtl">${bk.timeline.map((x) => `<li><span class="yr">${esc(x[0])}</span><div><h3 class="t21">${esc(x[1])}</h3><p>${esc(x[2])}</p></div></li>`).join("")}</ol>`;
  if (bk.people) return `<div class="people">${bk.people.map((x) => `<div class="person"><p class="label">${esc(x[1])} 1692</p><h3>${esc(x[0])}</h3><p>${esc(x[2])}</p></div>`).join("")}</div>`;
  if (bk.links) return `<div class="linkgrid" style="margin:18px 0">${bk.links.map((x) => `<a class="lcard" href="${x[0]}"><b>${esc(x[1])}</b><span>${esc(x[2])}</span></a>`).join("")}</div>`;
  if (bk.cards) return `<div class="dcards">${bk.cards.map((x) => `<div class="dcard"><h3>${esc(x[0])}</h3><p class="dsub">${esc(x[1])}</p><p>${esc(x[2])}</p></div>`).join("")}</div>`;
  return "";
}
add({ url: "/dossiers/", page: "dossiers", title: "Dossiers : Chasse sauvage, Salem, vaudou, magie noire, Toussaint | Le Grimoire de Minuit", desc: "Les grands dossiers du Grimoire de Minuit : la Chasse sauvage, la Befana, les objets cachés dans les maisons, la Toussaint et la nuit des morts, la sorcellerie en France, des bûchers de Lorraine aux leveurs de sorts, l’affaire des sorcières de Salem en 1692, le vaudou, l’histoire de la magie noire, la différence entre sorcière et chaman, les sorciers oubliés des procès, et les meilleurs films de sorcières.",
  body: `${crumbs([["/", "Accueil"], [null, "Dossiers"]])}<section class="chap first" style="border-bottom:0">${head("Les Dossiers", "Les grands dossiers", "Des enquêtes longues pour comprendre les affaires et les traditions qui ont façonné l’image de la sorcière.")}
<div class="body-col dlist">${DOSSIERS.map((d) => { const im = IMG[((IMGPLACE.dossier || {})[d.slug] || [])[0]]; return `<a class="dteaser" href="/dossiers/${d.slug}/">${im ? `<img class="dimg" src="${im.src2}" width="${im.w}" height="${im.h}" loading="lazy" decoding="async" alt="" title="${esc(im.cap)}">` : `<div class="dimg dimg-none" aria-hidden="true">${MOONICON}</div>`}<p class="label">${esc(d.kicker)}</p><h2>${esc(d.n)}</h2><p>${esc(d.dek)}</p><span class="btn small">Lire le dossier →</span></a>`; }).join("")}</div></section>` });
for (const d of DOSSIERS) {
  const url = `/dossiers/${d.slug}/`, other = DOSSIERS.filter((x) => x !== d);
  add({ url, page: "dossier", id: d.slug, type: "article", title: `${d.title} | Le Grimoire de Minuit`, desc: d.desc,
    ld: [{ "@context": "https://schema.org", "@type": "Article", headline: d.n, description: d.desc, inLanguage: "fr", url: SITE + url, image: SITE + "/assets/og.png", author: { "@type": "Organization", name: "Endam Digital" }, publisher: { "@type": "Organization", name: "Le Grimoire de Minuit" } }, crumbsLD(Object.assign([["/", "Accueil"], ["/dossiers/", "Dossiers"], [url, d.n]], { url }))],
    body: `${crumbs([["/", "Accueil"], ["/dossiers/", "Dossiers"], [null, d.n]])}
<article class="dossier">
<header class="dhead"><p class="label">${esc(d.kicker)}</p><h1>${esc(d.n)}</h1><p class="dek">${esc(d.dek)}</p></header>
<div class="stat-row dfacts">${d.facts.map((f) => `<div class="stat"><b>${esc(f[0])}</b><span>${esc(f[1])}</span></div>`).join("")}</div>
<div class="dgrid">
<nav class="dtoc" aria-label="Sommaire"><p class="label">Sommaire</p><ol>${d.sections.map((s) => `<li><a href="#${s.id}">${esc(s.h)}</a></li>`).join("")}</ol></nav>
<div class="dbody"><p class="dlede">${esc(d.lede)}</p>
${fig(((IMGPLACE.dossier || {})[d.slug] || [])[0])}
${d.sections.map((s, i) => `${i === 3 ? fig(((IMGPLACE.dossier || {})[d.slug] || [])[1]) : ""}<section class="dsec" id="${s.id}"><h2>${esc(s.h)}</h2>${s.body.map(block).join("\n")}</section>`).join("\n")}
${ASK(url, "ce dossier")}<section class="dsec"><h2>Sources</h2><ul class="sources" style="columns:1">${d.sources.map((x) => `<li><a href="${x[1]}" target="_blank" rel="noopener">${esc(x[0])}</a> — ${esc(x[2])}</li>`).join("")}</ul></section>
<div class="cta-line">${other.map((o) => `<a class="btn" href="/dossiers/${o.slug}/">Lire aussi : ${esc(o.n)}</a>`).join("")}<a class="btn ghost" href="/histoire/">L’histoire de la sorcellerie</a></div>
</div></div></article>` });
}


/* ---------- English features (dossiers) ---------- */
const enHref = (h) => ALT_FR_EN[h] || h;
function blockEN(bk) {
  if (bk.p) return `<p>${esc(bk.p)}</p>`;
  if (bk.note) return `<aside class="dnote">${esc(bk.note)}</aside>`;
  if (bk.quote) return `<blockquote class="dquote"><p>“${esc(bk.quote)}”</p><cite>${esc(bk.by)}</cite></blockquote>`;
  if (bk.timeline) return `<ol class="timeline dtl">${bk.timeline.map((x) => `<li><span class="yr">${esc(x[0])}</span><div><h3 class="t21">${esc(x[1])}</h3><p>${esc(x[2])}</p></div></li>`).join("")}</ol>`;
  if (bk.people) return `<div class="people">${bk.people.map((x) => `<div class="person"><p class="label">${esc(x[1])} 1692</p><h3>${esc(x[0])}</h3><p>${esc(x[2])}</p></div>`).join("")}</div>`;
  if (bk.links) return `<div class="linkgrid" style="margin:18px 0">${bk.links.map((x) => { const h = enHref(x[0]); return `<a class="lcard" href="${h}"${h.startsWith("/en/") || h.startsWith("http") ? "" : ' hreflang="fr"'}><b>${esc(x[1])}</b><span>${esc(x[2])}</span></a>`; }).join("")}</div>`;
  if (bk.cards) return `<div class="dcards">${bk.cards.map((x) => `<div class="dcard"><h3>${esc(x[0])}</h3><p class="dsub">${esc(x[1])}</p><p>${esc(x[2])}</p></div>`).join("")}</div>`;
  return "";
}
const DEN = DOSSIERS.filter((d) => DOSSIERS_EN[d.slug]);
if (DEN.length) {
  const dUrl = (d) => `/en/dossiers/${DOSSIERS_EN[d.slug].slug}/`;
  add({ url: "/en/dossiers/", page: "en-dossiers", lang: "en", title: "Features: the Salem witch trials, male witches, black magic, Vodou, witch movies | Le Grimoire de Minuit", desc: "Long-read features from Le Grimoire de Minuit: the Wild Hunt, La Befana, witch bottles, the Salem witch trials of 1692, the forgotten male witches, the history of black magic, Vodou, witch or shaman, witchcraft in France, All Saints' Day and the best witch movies.",
    ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/dossiers/", "Features"]], { url: "/en/dossiers/" }))],
    body: `${crumbsEN([["/en/", "Home"], [null, "Features"]])}<section class="chap first" style="border-bottom:0">${head("The Features", "The great features", "Long reads to understand the affairs and traditions that shaped the image of the witch.")}
<div class="body-col dlist">${DEN.map((d) => { const e = DOSSIERS_EN[d.slug], im = IMG[((IMGPLACE.dossier || {})[d.slug] || [])[0]]; return `<a class="dteaser" href="${dUrl(d)}">${im ? `<img class="dimg" src="${im.src2}" width="${im.w}" height="${im.h}" loading="lazy" decoding="async" alt="" title="${esc(capEN(((IMGPLACE.dossier || {})[d.slug] || [])[0]))}">` : `<div class="dimg dimg-none" aria-hidden="true">${MOONICON}</div>`}<p class="label">${esc(e.kicker)}</p><h2>${esc(e.n)}</h2><p>${esc(e.dek)}</p><span class="btn small">Read the feature →</span></a>`; }).join("")}</div></section>` });
  for (const d of DEN) {
    const e = DOSSIERS_EN[d.slug], url = dUrl(d), other = DEN.filter((x) => x !== d), pics = (IMGPLACE.dossier || {})[d.slug] || [];
    add({ url, page: "en-dossier", lang: "en", type: "article", title: `${e.title} | Le Grimoire de Minuit`, desc: e.desc,
      ld: [{ "@context": "https://schema.org", "@type": "Article", headline: e.n, description: e.desc, inLanguage: "en", url: SITE + url, image: SITE + "/assets/og.png", author: { "@type": "Organization", name: "Endam Digital" }, publisher: { "@type": "Organization", name: "Le Grimoire de Minuit" } }, crumbsLD(Object.assign([["/en/", "Home"], ["/en/dossiers/", "Features"], [url, e.n]], { url }))],
      body: `${crumbsEN([["/en/", "Home"], ["/en/dossiers/", "Features"], [null, e.n]])}
<article class="dossier">
<header class="dhead"><p class="label">${esc(e.kicker)}</p><h1>${esc(e.n)}</h1><p class="dek">${esc(e.dek)}</p></header>
<div class="stat-row dfacts">${e.facts.map((f) => `<div class="stat"><b>${esc(f[0])}</b><span>${esc(f[1])}</span></div>`).join("")}</div>
<div class="dgrid">
<nav class="dtoc" aria-label="Contents"><p class="label">Contents</p><ol>${e.sections.map((x) => `<li><a href="#${x.id}">${esc(x.h)}</a></li>`).join("")}</ol></nav>
<div class="dbody"><p class="dlede">${esc(e.lede)}</p>
${figEN(pics[0])}
${e.sections.map((x, i) => `${i === 3 ? figEN(pics[1]) : ""}<section class="dsec" id="${x.id}"><h2>${esc(x.h)}</h2>${x.body.map(blockEN).join("\n")}</section>`).join("\n")}
<section class="dsec"><h2>Sources</h2><ul class="sources" style="columns:1">${e.sources.map((x) => `<li><a href="${x[1]}" target="_blank" rel="noopener">${esc(x[0])}</a> — ${esc(x[2])}</li>`).join("")}</ul></section>
<div class="cta-line">${other.map((o) => `<a class="btn" href="${dUrl(o)}">Read next: ${esc(DOSSIERS_EN[o.slug].n)}</a>`).join("")}<a class="btn ghost" href="/dossiers/${d.slug}/" hreflang="fr">Lire en français</a></div>
</div></div></article>` });
  }
}

/* ---------- English knowledge pages: history, figures, glossary, plants & stones ---------- */
const DLINK_EN = { "Les benandanti": "/dossiers/sorciere-ou-chaman/", "Salem": "/dossiers/salem/", "Tituba": "/dossiers/salem/", "Marie Laveau": "/dossiers/vaudou/", "L’affaire des poisons": "/dossiers/magie-noire/", "Les possédées de Loudun": "/dossiers/france/" };
if (ERAS_EN) {
  add({ url: "/en/history/", page: "en-history", lang: "en", title: "A history of witchcraft: from antiquity to Wicca | Le Grimoire de Minuit", desc: "The Code of Hammurabi, the Malleus Maleficarum, the North Berwick, Pendle and Salem trials, the Affair of the Poisons, Anna Göldi, Gerald Gardner: four thousand years of the history of witchcraft.",
    ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/history/", "History"]], { url: "/en/history/" }))],
    body: `${crumbsEN([["/en/", "Home"], [null, "History"]])}<section class="chap first" style="border-bottom:0">${head("The History", "A history of witchcraft", "Four thousand years of magic, fear and revival. For centuries the witch was at once a village healer, a figure of legend and an accused woman.")}
<div class="body-col"><div class="stat-row" aria-label="The witch hunt in numbers"><div class="stat"><b>≈ 1450–1750</b><span>the three centuries of the great trials in Europe</span></div><div class="stat"><b>40,000–60,000</b><span>executions, according to the most widely cited historians' estimates</span></div><div class="stat"><b>≈ 80%</b><span>of those condemned were women</span></div></div>
${ERAS.map((era, k) => { const e = ERAS_EN[k]; return `<div class="era"><div class="era-h"><h2 class="t32">${esc(e.n)}</h2><span>${esc(e.d)}</span></div><ol class="timeline">${era.items.map((it, j) => { const t = e.items[j], dl = DLINK_EN[it[1]], ik = (IMGPLACE.hist || {})[it[1]]; return `<li><span class="yr">${esc(t[0])}</span><div><h3 class="t21">${esc(t[1])}</h3><p>${esc(t[2])}${dl ? ` <a href="${enHref(dl)}">Read the feature →</a>` : ""}</p>${ik ? figEN(ik, "plate hist-fig") : ""}</div></li>`; }).join("")}</ol></div>`; }).join("")}</div></section>` });
}
if (FIGURES_EN) {
  add({ url: "/en/figures/", page: "en-figures", lang: "en", title: "Famous witches: myths, the accused and the founders | Le Grimoire de Minuit", desc: "Hecate, Circe, Baba Yaga, Morgan le Fay, Agnes Sampson, La Voisin, Tituba, Marie Laveau, Gerald Gardner, Doreen Valiente, Starhawk: the great figures of witchcraft.",
    ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/figures/", "Figures"]], { url: "/en/figures/" }))],
    body: `${crumbsEN([["/en/", "Home"], [null, "Figures"]])}<section class="chap first" style="border-bottom:0">${head("The Figures", "Sorceresses, the accused &amp; the founders", "Goddesses and heroines of myth, very real women and men tried for witchcraft, and those who revived witchcraft in the 20th century.")}<div class="body-col">
${Object.entries(FIG_GROUPS_EN).map(([g, lab]) => `<h2 class="sub" style="font-size:30px;margin:40px 0 18px">${esc(lab)}</h2><div class="cards">${FIGURES.map((f, k) => [f, FIGURES_EN[k]]).filter(([f]) => f.g === g).map(([f, e]) => { const key = (IMGPLACE.fig || {})[f.n], im = IMG[key], dl = DLINK_EN[f.n]; return `<article class="card">${im ? `<div class="cardimg"><img src="${im.src2}" width="${im.w}" height="${im.h}" loading="lazy" decoding="async" alt="${esc(capEN(key))}" title="${esc(capEN(key))}"></div>` : ""}<p class="label">${esc(e.o)}</p><h3 class="t25">${esc(e.n)}</h3><p>${esc(e.t)}</p><p class="k">${esc(e.k)}</p>${dl ? `<p class="k"><a href="${enHref(dl)}">Read the feature →</a></p>` : ""}</article>`; }).join("")}</div>`).join("")}</div></section>` });
}
if (GLOSS_EN) {
  add({ url: "/en/glossary/", page: "en-glossary", lang: "en", title: "Witchcraft glossary: athame, esbat, sigil, coven… | Le Grimoire de Minuit", desc: "The words of witchcraft explained simply: athame, besom, coven, deosil, esbat, handfasting, pentacle, Rede, sabbat, sigil, skyclad, widdershins and many more.",
    ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/glossary/", "Glossary"]], { url: "/en/glossary/" })), { "@context": "https://schema.org", "@type": "DefinedTermSet", name: "Witchcraft glossary", inLanguage: "en", hasDefinedTerm: GLOSS_EN.map(([t, d]) => ({ "@type": "DefinedTerm", name: t, description: d })) }],
    body: `${crumbsEN([["/en/", "Home"], [null, "Glossary"]])}<section class="chap first" style="border-bottom:0">${head("The Glossary", "The words of the craft", "To read old grimoires and modern books alike.")}<dl class="gloss body-col">${GLOSS_EN.slice().sort((a, b) => a[0].localeCompare(b[0], "en")).map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join("")}</dl></section>` });
}
if (ING_EN) {
  const ingUrl = (i) => `/en/plants-and-stones/${ING_EN[i.slug].slug}/`;
  const ITYPES_EN = [["Herbs & spices", ["Plante", "Épice", "Fruit", "Produit"]], ["Stones", ["Pierre"]], ["Minerals & tools", ["Minéral", "Outil"]]];
  add({ url: "/en/plants-and-stones/", page: "en-ingredients", lang: "en", title: "Witchcraft herbs, stones and ingredients: magical uses and spells | Le Grimoire de Minuit", desc: "Rosemary, lavender, bay, salt, cinnamon, mugwort, amethyst, rose quartz, black tourmaline… Their magical properties, their history and every spell in the grimoire that uses them.",
    ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/plants-and-stones/", "Plants & stones"]], { url: "/en/plants-and-stones/" }))],
    body: `${crumbsEN([["/en/", "Home"], [null, "Plants & stones"]])}<section class="chap first" style="border-bottom:0">${head("The Herbarium", "Herbs, stones &amp; ingredients", "The grimoire's most-used ingredients: their correspondences, their history, and every spell they appear in.")}
<div class="body-col">${ITYPES_EN.map(([lab, ts]) => `<h2 class="sub" style="font-size:30px;margin:40px 0 18px">${lab}</h2><div class="linkgrid">${INGREDIENTS.filter((i) => ts.includes(i.t) && ING_EN[i.slug]).map((i) => { const e = ING_EN[i.slug], n = i.spells.length; return `<a class="lcard" href="${ingUrl(i)}"><b>${esc(e.n)}</b><span>${esc(e.use)}</span><em>${n} spell${n > 1 ? "s" : ""}${e.el ? " · " + esc(e.el) : ""}</em></a>`; }).join("")}</div>`).join("")}</div></section>` });
  for (const i of INGREDIENTS) {
    const e = ING_EN[i.slug]; if (!e) continue;
    const url = ingUrl(i), n = i.spells.length;
    add({ url, page: "en-ingredient", lang: "en", type: "article", title: `${e.n} in witchcraft: magical properties and spells | Le Grimoire de Minuit`, desc: clip(`${e.n} in magic: ${e.use.toLowerCase()} ${e.h[0]}`),
      ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/plants-and-stones/", "Plants & stones"], [url, e.n]], { url }))],
      body: `${crumbsEN([["/en/", "Home"], ["/en/plants-and-stones/", "Plants & stones"], [null, e.n]])}<section class="chap first" style="border-bottom:0">
<div class="chap-head"><p class="chap-num">${esc(e.t)}</p><div><h1>${esc(e.n)}</h1>${i.lat && e.t !== "Food" && e.t !== "Tool" ? `<p class="dek" style="margin-top:6px">${esc(i.lat)}</p>` : ""}</div></div>
<div class="body-col"><div class="corr ingcorr"><div><span class="label">Magical uses</span>${esc(e.use)}</div><div><span class="label">Element</span>${esc(e.el || "—")}</div><div><span class="label">Planet</span>${esc(e.pl || "—")}</div></div>
<div class="dbody" style="margin-top:28px">${e.h.map((x) => `<p class="ingp">${esc(x)}</p>`).join("")}${e.warn ? `<aside class="dnote"><b>Caution.</b> ${esc(e.warn)}</aside>` : ""}</div>
<h2 class="sub" style="font-size:30px;margin:48px 0 18px">${n ? `The ${n} spell${n > 1 ? "s" : ""} in the grimoire that use ${esc(e.n.toLowerCase())}` : "In the grimoire"}</h2>
${n ? `<div class="linkgrid">${i.spells.filter((x) => SPELLS_EN[x.id]).map((x) => `<a class="lcard" href="${enSpellUrl(x)}"><b>${esc(enOf(x).n)}</b><span>${esc(enOf(x).sub)}</span><em>${esc(CHAPTERS_EN[x.ch].n)}</em></a>`).join("")}</div>` : `<p class="subintro">No spell uses this ingredient yet.</p>`}
<div class="cta-line"><a class="btn ghost" href="/en/plants-and-stones/">All plants &amp; stones</a><a class="btn ghost" href="/ingredients/${i.slug}/" hreflang="fr">Lire en français</a></div></div></section>` });
  }
}

/* ---------- English practice pages: correspondences, divination, tools, recipes ---------- */
function moonSvgH(p) {
  const r = 50, k = Math.cos(2 * Math.PI * p), rx = Math.abs(k) * r, top = "50,0", bot = "50,100", lit = (1 - k) / 2;
  const d = p < 0.5 ? `M${top} A${r},${r} 0 0 1 ${bot} A${rx},${r} 0 0 ${k > 0 ? 0 : 1} ${top}Z` : `M${top} A${r},${r} 0 0 0 ${bot} A${rx},${r} 0 0 ${k > 0 ? 1 : 0} ${top}Z`;
  return `<svg viewBox="-2 -2 104 104" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="#221d2e" stroke="#3a3249"/>${lit > 0.995 ? '<circle cx="50" cy="50" r="50" fill="#e9dfc4"/>' : lit > 0.005 ? `<path d="${d}" fill="#e9dfc4"/>` : ""}</svg>`;
}
if (DAYS_EN) {
  const nrmS = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const ingByName = Object.fromEntries(INGREDIENTS.map((i) => [nrmS(i.n), i]));
  const ilEN = (frName, enName) => { const i = ingByName[nrmS(frName)] || ingByName[nrmS(frName.replace(/ officinale$/, ""))]; return i && ING_EN[i.slug] ? `<a href="/en/plants-and-stones/${ING_EN[i.slug].slug}/">${esc(enName)}</a>` : esc(enName); };
  add({ url: "/en/correspondences/", page: "en-correspondences", lang: "en", title: "Magical correspondences: days, colours, herbs, stones and moons | Le Grimoire de Minuit", desc: "The correspondence tables of witchcraft: days and planets, the four elements, candle colours, 30 herbs, 24 stones, the phases of the moon and the full moons of the year.",
    ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/correspondences/", "Correspondences"]], { url: "/en/correspondences/" }))],
    body: `${crumbsEN([["/en/", "Home"], [null, "Correspondences"]])}<section class="chap first" style="border-bottom:0">${head("The Tables", "Correspondence tables", "English still carries the old gods in its weekdays: Monday is the Moon's day, Tuesday Tiw's, Wednesday Woden's, Thursday Thor's, Friday Frigg's and Saturday Saturn's. These ancient correspondences are the grammar of every spell.")}
<div class="body-col"><h2 class="sub" style="font-size:30px;margin-bottom:22px">Days and planets</h2><div class="tbl-wrap"><table><thead><tr><th>Day</th><th>Planet</th><th>Colours</th><th>For…</th><th>Stone</th></tr></thead><tbody>${DAYS_EN.map((d) => `<tr><td>${d[0]}</td><td>${d[1]} ${d[2]}</td><td>${d[3]}</td><td>${d[4]}</td><td>${d[5]}</td></tr>`).join("")}</tbody></table></div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">The elements</h2><p class="subintro">In the 16th century, the physician Paracelsus linked spirits to them: gnomes, sylphs, salamanders and undines.</p><div class="tbl-wrap"><table><thead><tr><th>Element</th><th>Direction</th><th>Season</th><th>Tools</th><th>Signs</th><th>For…</th><th>Spirits</th></tr></thead><tbody>${ELEMENTS_EN.map((d) => `<tr>${d.map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">Candle colours</h2><div class="swatches">${COLORS_EN.map((c, k) => `<div class="sw"><i style="background:${ctx.COLORS[k][1]}"></i><span><b>${c[0]}</b>${esc(c[1])}</span></div>`).join("")}</div></div>
<div class="block corr-grid"><div><h2 class="sub" style="font-size:30px;margin-bottom:22px">The herbal</h2><dl class="herb">${HERBS_EN.map((h, k) => `<dt>${ilEN(ctx.HERBS[k][0], h[0])}</dt><dd>${esc(h[1])}</dd>`).join("")}</dl></div><div><h2 class="sub" style="font-size:30px;margin-bottom:22px">The stones</h2><dl class="herb">${STONES_EN.map((h, k) => `<dt>${ilEN(ctx.STONES[k][0], h[0])}</dt><dd>${esc(h[1])}</dd>`).join("")}</dl></div></div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">The phases of the moon</h2><div class="phases">${PHASES_EN.map((l) => `<div class="phase">${moonSvgH(l[0])}<h3 class="t18">${l[1]}</h3><p>${l[2]}</p></div>`).join("")}</div></div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">The full moons of the year</h2><p class="subintro">The traditional names from the North American almanac, which witches use for their esbats.</p><div class="moons">${MOONS_EN.map((m) => `<div><span class="label">${m[0]}</span><b>${esc(m[1])}</b><span>${esc(m[2])}</span></div>`).join("")}</div></div></div></section>` });
}
if (TAROT_EN) {
  add({ url: "/en/divination/", page: "en-divination", lang: "en", title: "Divination: the 22 tarot major arcana, candle flames, wax and tea leaves | Le Grimoire de Minuit", desc: "The meaning of the 22 major arcana of the Tarot de Marseille, upright and reversed, the language of the candle flame and a dictionary of shapes for reading tea leaves and wax.",
    ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/divination/", "Divination"]], { url: "/en/divination/" }))],
    body: `${crumbsEN([["/en/", "Home"], [null, "Divination"]])}<section class="chap first" style="border-bottom:0">${head("Divination", "Reading the signs", "Tarot, flame, wax and tea leaves. Ask a clear question, breathe, and let the first impression come.")}
<div class="body-col"><div class="block" style="margin-top:0"><h2 class="sub" style="font-size:30px;margin-bottom:22px">The twenty-two major arcana</h2><p class="subintro">The cards of the Tarot de Marseille, with their upright and reversed meanings.</p><div class="arcana">${TAROT_EN.map((c, n) => `<div><i>${TAROTIMG[n] ? `<img src="${TAROTIMG[n]}" width="44" height="81" loading="lazy" alt="">` : c[0]}</i><span><b>${esc(c[1])}</b><br>${esc(c[2])}<small>Reversed: ${esc(c[3])}</small></span></div>`).join("")}</div>${Object.keys(TAROTIMG).length ? `<p class="tcredit">Cards: Tarot of Jean Dodal, Lyon, c. 1701. Public domain, <a href="https://commons.wikimedia.org/wiki/Category:Jean_Dodal_tarot" target="_blank" rel="noopener">Wikimedia Commons</a>.</p>` : ""}</div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">The language of the flame</h2><p class="subintro">During a candle spell, witches watch the flame, the smoke and the wax. First check there is no draught and the wick is not too long.</p><div class="tbl-wrap"><table><thead><tr><th>Sign</th><th>What it means</th></tr></thead><tbody>${CANDLE_EN.map((c) => `<tr><td>${esc(c[0])}</td><td>${esc(c[1])}</td></tr>`).join("")}</tbody></table></div></div>
<div class="block"><h2 class="sub" style="font-size:30px;margin-bottom:22px">A dictionary of shapes</h2><p class="subintro">For reading tea leaves, coffee grounds or wax set in cold water. See also <a href="/en/spells/tea-leaf-reading/">tea-leaf reading</a> and <a href="/en/spells/wax-reading-ceromancy/">ceromancy</a>.</p><div class="symgrid">${SYMBOLS_EN.map((x) => `<div><b>${esc(x[0])}</b>${esc(x[1])}</div>`).join("")}</div></div></div></section>` });
}
if (TOOLS_EN) {
  add({ url: "/en/tools/", page: "en-tools", lang: "en", title: "The witch's tools: athame, wand, chalice, cauldron… | Le Grimoire de Minuit", desc: "Athame, wand, chalice, pentacle, cauldron, besom, bolline, candles, Book of Shadows: the role, element and budget alternative for every witchcraft tool.",
    ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/tools/", "Tools"]], { url: "/en/tools/" }))],
    body: `${crumbsEN([["/en/", "Home"], [null, "Tools"]])}<section class="chap first" style="border-bottom:0">${head("The Tools", "The witch's tools", "Most of them come from the ceremonial magic grimoires of the Renaissance, such as the Key of Solomon, taken up by Gerald Gardner. None is compulsory.")}<div class="cards body-col">${TOOLS_EN.map((t) => `<article class="card"><p class="label">${esc(t.e)}</p><h2 class="t25">${esc(t.n)}</h2><p>${esc(t.t)}</p><p class="alt">${esc(t.a)}</p></article>`).join("")}</div></section>` });
}
if (RECIPES_EN) {
  add({ url: "/en/recipes/", page: "en-recipes", lang: "en", title: "Witch recipes: black salt, moon water, incense and magical oils | Le Grimoire de Minuit", desc: "Black salt, moon water, sun water, protection incense, magical oils, rose water, four thieves vinegar: the basic preparations of the grimoire.",
    ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/recipes/", "Recipes"]], { url: "/en/recipes/" }))],
    body: `${crumbsEN([["/en/", "Home"], [null, "Recipes"]])}<section class="chap first" style="border-bottom:0">${head("The Stillroom", "Recipes of the grimoire", "Salts, waters, incense and oils: the basic preparations you keep in stock, in labelled and dated jars.")}<div class="recs body-col">${RECIPES_EN.map((r) => `<article class="rec"><p class="label">${esc(r.c)}</p><h2 class="t24">${esc(r.n)}</h2><dl><div><dt>Ingredients</dt><dd>${esc(r.ing)}</dd></div><div><dt>Method</dt><dd>${esc(r.m)}</dd></div><div><dt>Uses</dt><dd>${esc(r.u)}</dd></div></dl></article>`).join("")}</div></section>` });
}

/* ---------- lettre d'information ---------- */
function NL() {
  if (!NEWSLETTER) return "";
  return `<section class="nl" aria-labelledby="nl-t"><div><p class="label">Lettre du samedi</p><h2 id="nl-t">Un sort chaque samedi, dans ta boîte mail</h2><p>Un sort, une légende et la lune de la semaine. Gratuit, sans publicité, désinscription en un clic.</p></div>
<form action="https://buttondown.com/api/emails/embed-subscribe/${NEWSLETTER}" method="post" target="_blank" class="nl-form"><label class="label" for="nl-mail">Ton adresse e-mail</label><div><input id="nl-mail" type="email" name="email" required placeholder="sorciere@exemple.fr" autocomplete="email"><button class="btn" type="submit">Je m’abonne</button></div><p class="nl-legal">Adresse utilisée uniquement pour la lettre, via Buttondown. <a href="/mentions-legales/">Données personnelles</a>.</p></form></section>`;
}

/* ---------- ingrédients ---------- */
const ITYPES = [["Plantes & épices", ["Plante", "Épice", "Fruit", "Produit"]], ["Pierres", ["Pierre"]], ["Minéraux & outils", ["Minéral", "Outil"]]];
add({ url: "/ingredients/", page: "ingredients", title: "Plantes, pierres et ingrédients de sorcellerie : usages et sorts | Le Grimoire de Minuit", desc: "Romarin, lavande, laurier, sel, cannelle, armoise, améthyste, quartz rose, tourmaline noire… Usages magiques, histoire et tous les sorts du grimoire qui utilisent chaque ingrédient.",
  body: `${crumbs([["/", "Accueil"], [null, "Plantes & pierres"]])}<section class="chap first" style="border-bottom:0">${head("L’Herbier", "Plantes, pierres &amp; ingrédients", "Les ingrédients les plus utilisés du grimoire : leurs correspondances, leur histoire, et tous les sorts où ils apparaissent.")}
<div class="body-col">${ITYPES.map(([lab, ts]) => `<h2 class="sub" style="font-size:30px;margin:40px 0 18px">${lab}</h2><div class="linkgrid">${INGREDIENTS.filter((i) => ts.includes(i.t)).map((i) => `<a class="lcard" href="/ingredients/${i.slug}/"><b>${esc(i.n)}</b><span>${esc(i.use)}</span><em>${i.spells.length} sort${i.spells.length > 1 ? "s" : ""}${i.el ? " · " + esc(i.el) : ""}</em></a>`).join("")}</div>`).join("")}</div></section>` });
for (const i of INGREDIENTS) {
  const url = `/ingredients/${i.slug}/`;
  add({ url, page: "ingredient", id: i.slug, type: "article", title: `${i.n} en sorcellerie : usages magiques et sorts | Le Grimoire de Minuit`, desc: clip(`${i.n} en magie : ${i.use.toLowerCase()} ${i.h[0]}`),
    ld: [crumbsLD(Object.assign([["/", "Accueil"], ["/ingredients/", "Plantes & pierres"], [url, i.n]], { url }))],
    body: `${crumbs([["/", "Accueil"], ["/ingredients/", "Plantes & pierres"], [null, i.n]])}<section class="chap first" style="border-bottom:0">
<div class="chap-head"><p class="chap-num">${esc(i.t)}</p><div><h1>${esc(i.n)}</h1>${i.lat ? `<p class="dek" style="margin-top:6px">${esc(i.lat)}</p>` : ""}</div></div>
<div class="body-col"><div class="corr ingcorr"><div><span class="label">Usages magiques</span>${esc(i.use)}</div><div><span class="label">Élément</span>${esc(i.el || "—")}</div><div><span class="label">Astre</span>${esc(i.pl || "—")}</div></div>
<div class="dbody" style="margin-top:28px">${i.h.map((p) => `<p class="ingp">${esc(p)}</p>`).join("")}${i.warn ? `<aside class="dnote"><b>Attention.</b> ${esc(i.warn)}</aside>` : ""}</div>
<h2 class="sub" style="font-size:30px;margin:48px 0 18px">${i.spells.length ? `Les ${i.spells.length} sort${i.spells.length > 1 ? "s" : ""} du grimoire avec ${i.t === "Pierre" ? "la pierre" : "l’ingrédient"} « ${esc(i.n.toLowerCase())} »` : "Dans le grimoire"}</h2>
${i.spells.length ? `<div class="linkgrid">${i.spells.map((s) => `<a class="lcard" href="/sorts/${s.slug}/"><b>${esc(s.n)}</b><span>${esc(s.sub)}</span><em>${esc(CH[s.ch].n)}</em></a>`).join("")}</div>` : `<p class="subintro">Aucun sort n’utilise encore cet ingrédient.</p>`}
${i.recipes.length ? `<h2 class="sub" style="font-size:30px;margin:48px 0 18px">Recettes</h2><div class="linkgrid">${i.recipes.map((r) => `<a class="lcard" href="/recettes/"><b>${esc(r.n)}</b><span>${esc(r.u)}</span><em>${esc(r.c)}</em></a>`).join("")}</div>` : ""}
<div class="cta-line"><a class="btn ghost" href="/ingredients/">Tous les ingrédients</a><a class="btn ghost" href="/correspondances/">Tables de correspondances</a></div></div></section>` });
}

/* ---------- mentions légales ---------- */
add({ url: "/nouveautes/", page: "nouveautes", title: "Nouveautés du grimoire | Le Grimoire de Minuit", desc: "Toutes les mises à jour du Grimoire de Minuit : nouveaux dossiers, sorts, rituels et pages, de la plus récente à la plus ancienne.",
  body: `${crumbs([["/", "Accueil"], [null, "Nouveautés"]])}<section class="chap first" style="border-bottom:0">${head("Nouveau", "Les nouveautés du grimoire", "Chaque ajout au site, du plus récent au plus ancien.")}
<div class="body-col">${newsList(NEWS)}</div></section>` });
add({ url: "/en/whats-new/", page: "en-news", lang: "en", title: "What's new in the grimoire | Le Grimoire de Minuit", desc: "Every update to the English edition of Le Grimoire de Minuit: new features, spells, rituals and pages, newest first.",
  body: `${crumbsEN([["/en/", "Home"], [null, "What’s new"]])}<section class="chap first" style="border-bottom:0">${head("New", "What’s new in the grimoire", "Every addition to the English edition, newest first.")}
<div class="body-col">${newsListEN(NEWS_EN)}</div></section>` });

add({ url: "/mentions-legales/", page: "legal", title: "Mentions légales | Le Grimoire de Minuit", desc: "Mentions légales, hébergement, statistiques et données personnelles du site Le Grimoire de Minuit.",
  body: `${crumbs([["/", "Accueil"], [null, "Mentions légales"]])}<section class="chap first" style="border-bottom:0">${head("Mentions", "Mentions légales", "")}
<div class="body-col dbody legal">
<h2>Éditeur</h2><p>Le site <b>grimoire.endam-digital.com</b> est un projet personnel publié sous la marque <b>Endam Digital</b>. Le site est gratuit ; il présente aussi des livres de l’auteur, vendus sur Amazon. Conformément à l’article 6, III, 2 de la loi n° 2004-575 du 21 juin 2004 pour la confiance dans l’économie numérique, l’éditeur, qui agit à titre non professionnel, a choisi de ne pas publier ses coordonnées personnelles ; son identité a été communiquée à l’hébergeur.</p>
<p>Contact : par le <a href="https://github.com/Endam-creator/Grimoire/issues" target="_blank" rel="noopener">formulaire de signalement du dépôt GitHub</a> du site.</p>
<h2>Hébergement</h2><p>GitHub, Inc. (GitHub Pages), 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, États-Unis. <a href="https://github.com" target="_blank" rel="noopener">github.com</a></p>
<h2>Statistiques de visite</h2><p>Le site mesure sa fréquentation avec <b>GoatCounter</b>, un outil qui ne dépose aucun cookie, n’enregistre pas d’adresse IP complète et ne suit pas les visiteurs d’un site à l’autre. Aucune bannière de consentement n’est donc nécessaire.</p>
<h2>Formulaire de contact</h2><p>Les messages envoyés depuis la page <a href="/contact/">Une idée pour le grimoire ?</a> sont recueillis par le service <b>Tally</b>, une entreprise belge, qui stocke les données en Europe. L’adresse e-mail est facultative et ne sert qu’à te répondre. Tu peux demander la suppression de ton message par ce même formulaire.</p>
<h2>Lettre d’information</h2><p>Si tu t’abonnes à la lettre du samedi, ton adresse e-mail est conservée par le service <b>Buttondown</b> uniquement pour t’envoyer la lettre. Tu peux te désabonner à tout moment par le lien présent dans chaque envoi. Conformément au RGPD, tu peux demander l’accès à tes données ou leur suppression en écrivant par le contact ci-dessus.</p>
<h2>Polices et ressources</h2><p>Les polices de caractères sont hébergées sur le site lui-même : aucune donnée n’est transmise à un service tiers comme Google Fonts lors de la consultation.</p>
<h2>Propriété intellectuelle</h2><p>Les textes du site sont rédigés pour Le Grimoire de Minuit à partir des sources citées sur la page <a href="/a-propos/">À propos</a>. Les illustrations sont des œuvres du domaine public, reproduites depuis Wikimedia Commons ; leurs références sont indiquées sous chaque image.</p>
<h2>Avertissement</h2><p>Les contenus du site ont une visée culturelle, historique et récréative. Les rituels et les sorts relèvent de traditions et de croyances et ne remplacent en aucun cas un avis médical, juridique ou psychologique.</p>
</div></section>` });

/* ---------- archives de la lettre ---------- */
const frDate = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const LSORTED = LETTRES.slice().sort((a, b) => b.date.localeCompare(a.date));
add({ url: "/lettre/", page: "lettre", title: "La lettre du samedi : archives | Le Grimoire de Minuit", desc: "Toutes les lettres du samedi du Grimoire de Minuit : un sort, une légende et la lune de la semaine. Abonnement gratuit.",
  body: `${crumbs([["/", "Accueil"], [null, "La lettre du samedi"]])}<section class="chap first" style="border-bottom:0">${head("La Lettre", "La lettre du samedi", "Chaque samedi, un sort, une légende et la lune de la semaine. Voici les lettres déjà envoyées.")}
<div class="body-col">${NL()}
<p class="subintro" id="lettre-vide"${LSORTED.some((l) => l.date <= TODAY) ? " hidden" : ""}>La première lettre part bientôt. Abonne-toi pour la recevoir.</p>
${LSORTED.map((l) => { const sp = SPELLS.find((x) => x.id === l.sort); return `<article class="lettre" id="${l.slug}" data-date="${l.date}"${l.date > TODAY ? " hidden" : ""}><p class="label">Lettre du ${frDate(l.date)}</p><h2>${esc(l.sujet)}</h2>${l.corps.map((c) => `<p${c.startsWith("« ") ? ' class="lincant"' : ""}>${esc(c).replace(/https:\/\/grimoire\.endam-digital\.com(\/[^\s<]*[^\s<.,])/g, '<a href="$1">grimoire.endam-digital.com$1</a>')}</p>`).join("")}${sp ? `<p><a class="btn small" href="/sorts/${sp.slug}/">Le sort complet : ${esc(sp.n)} →</a></p>` : ""}</article>`; }).join("\n")}
</div></section>` });

/* ---------- contact ---------- */
if (TALLY) add({ url: "/contact/", page: "contact", title: "Une idée pour le grimoire ? Suggestions et contact | Le Grimoire de Minuit", desc: "Suggérer une amélioration, signaler une erreur, proposer un sort ou une tradition de ta région : écris au Grimoire de Minuit.",
  body: `${crumbs([["/", "Accueil"], [null, "Une idée ?"]])}<section class="chap first" style="border-bottom:0">${head("Le Courrier", "Une idée pour le grimoire ?", "Un sort de ta grand-mère, une tradition de ta région, une erreur repérée, une page qui manque : écris-nous. Chaque message est lu, et les meilleures propositions entreront dans le grimoire.")}
<div class="body-col"><div class="tallybox"><iframe id="tally" data-form="${TALLY}" data-tally-src="https://tally.so/embed/${TALLY}?alignLeft=1&amp;hideTitle=1&amp;dynamicHeight=1" title="Formulaire : une idée pour le grimoire" loading="lazy" width="100%" height="700" frameborder="0" marginheight="0" marginwidth="0"></iframe></div>
<p class="subintro" style="margin-top:18px">Ton adresse e-mail est facultative : elle ne sert qu’à te répondre. <a href="/mentions-legales/">Données personnelles</a>.</p></div></section>` });

add({ url: "/404.html", page: "404", title: "Page introuvable | Le Grimoire de Minuit", desc: "Cette page s’est évaporée comme une fumée d’encens.", noindex: true,
  body: `<section class="lost"><p class="label">Erreur 404</p><h1>Cette page s’est évaporée</h1><p>Comme une fumée d’encens, la page que tu cherches a disparu. Le sort a peut-être été déplacé dans un autre chapitre.</p><div class="hero-links" style="justify-content:center"><a class="btn" href="/">Retour à l’accueil</a><a class="btn ghost" href="/sorts/">Tous les sorts</a></div></section>` });

/* ---------- test « Quelle sorcière es-tu ? » (textes dans src/test.js, comportement dans src/quiz.js) ---------- */
const TSVG = (t) => `<svg viewBox="0 0 100 100" aria-hidden="true">${t.svg}</svg>`;
const TUI = {
  fr: { question: "Question", back: "← Revenir", youare: "Tu es", force: "Ta force", ombre: "Ton ombre", moment: "Ton moment", ing: "Ton ingrédient", fig: "Ta figure", figurl: "/figures/", spells: "Trois sorts pour toi",
    duolab: "Votre grimoire à deux", and: ", ", same: "Vous avez la même magie et vous vous comprenez sans parler. Reste à écouter ce que l’autre ne dit pas.", duoq: "Une question à vous poser ce soir :", duodo: "À faire ensemble :",
    duot: "Et elle, quelle sorcière est-elle ?", duop: "Envoie le test à ta mère, ta fille, ta grand-mère ou une amie. À la fin, elle découvrira ce que vos deux magies donnent ensemble, avec une question à vous poser.",
    invite: "Inviter quelqu’un", card: "Image à partager", again: "Recommencer", copied: "Lien copié", copyask: "Copie ce lien :", title: "Quelle sorcière es-tu ?", msg: "Mon résultat : %. Et toi, quelle sorcière es-tu ?", invited: "% t’envoie ce test." },
  en: { question: "Question", back: "← Back", youare: "You are", force: "Your strength", ombre: "Your shadow", moment: "Your moment", ing: "Your ingredient", fig: "Your figure", figurl: "/en/figures/", spells: "Three spells for you",
    duolab: "Your grimoire for two", and: ", ", same: "You share the same magic and understand each other without speaking. Now listen for what the other leaves unsaid.", duoq: "A question to ask each other tonight:", duodo: "To do together:",
    duot: "And what kind of witch is she?", duop: "Send the quiz to your mother, your daughter, your grandmother or a friend. At the end, she will see what your two kinds of magic make together, with a question to ask each other.",
    invite: "Invite someone", card: "Image to share", again: "Start again", copied: "Link copied", copyask: "Copy this link:", title: "What kind of witch are you?", msg: "My result: %. What kind of witch are you?", invited: "% has sent you this quiz." },
};
function testData(lang) {
  const en = lang === "en", sp = (id) => { const s = SPELLS.find((x) => x.id === id); if (!s) throw new Error("test : sort inconnu " + id); const e = enOf(s); return en ? [e.n, enSpellUrl(s), e.sub] : [s.n, `/sorts/${s.slug}/`, s.sub]; };
  const types = Object.fromEntries(Object.entries(TEST_TYPES).map(([k, t]) => { const i = INGREDIENTS.find((x) => x.slug === t.ing), e = ING_EN[t.ing]; if (!i || !e) throw new Error("test : ingrédient inconnu " + t.ing);
    return [k, { key: t.key, svg: TSVG(t), ...t[lang], spells: t.spells.map(sp), duo: sp(t.duoSpell), ing: en ? [e.n, `/en/plants-and-stones/${e.slug}/`] : [i.n, `/ingredients/${i.slug}/`], card: `/assets/test/${lang}-${t.key}.jpg` }]; }));
  return JSON.stringify({ lang, ui: TUI[lang], q: TEST_Q[lang], types }).replace(/</g, "\\u003c");
}
const testList = (lang) => `<div class="linkgrid wt">${Object.values(TEST_TYPES).map((t) => `<div class="lcard">${TSVG(t)}<b>${esc(t[lang].n)}</b><span>${esc(t[lang].dek)}</span></div>`).join("")}</div>`;
add({ url: "/quelle-sorciere-es-tu/", page: "test", id: "quelle-sorciere-es-tu", title: "Quelle sorcière es-tu ? Le test | Le Grimoire de Minuit", desc: "Lune, herbes, flamme, miroir, encre ou seuil : neuf questions pour découvrir quelle sorcière tu es, avec trois sorts pour toi et une lecture à deux à partager.",
  ogx: { k: "Le test du grimoire", t: "Quelle sorcière es-tu ?", sub: "Neuf questions, six sorcières. Seul ou à deux.", meta: ["Lune", "Herbes", "Flamme", "Miroir", "Encre", "Seuil"] },
  ld: [crumbsLD(Object.assign([["/", "Accueil"], ["/quelle-sorciere-es-tu/", "Quelle sorcière es-tu ?"]], { url: "/quelle-sorciere-es-tu/" }))],
  body: `${crumbs([["/", "Accueil"], [null, "Quelle sorcière es-tu ?"]])}<section class="chap first" style="border-bottom:0">${head("Le Test", "Quelle sorcière es-tu ?", "Chaque famille a sa sorcière, et elle ne ressemble pas toujours à celle qu’on croit. Réponds sans trop réfléchir.")}
<div class="body-col"><div class="qz" id="qz"><p class="label">Neuf questions · deux minutes</p><h2>Ouvre la première page</h2><p>Fais le test, puis envoie-le à ta mère, ta fille ou une amie : vous saurez ce que vos deux magies donnent ensemble.</p><div class="cta-line"><button type="button" class="btn" data-start>Commencer</button></div></div>
<script type="application/json" id="qz-data">${testData("fr")}</script>
<p class="ask">Un jeu, pour le plaisir. Tes réponses restent sur ton appareil. Le site compte seulement combien de fois chaque résultat sort.</p>
<h2 class="sub" style="font-size:30px;margin:56px 0 18px">Les six sorcières du grimoire</h2>${testList("fr")}
${AD_LIVRE("Chaque sorcière tient son Livre des Ombres")}</div>${NL()}</section>` });
add({ url: "/en/what-kind-of-witch-are-you/", page: "en-test", lang: "en", id: "what-kind-of-witch-are-you", title: "What Kind of Witch Are You? The Quiz | Le Grimoire de Minuit", desc: "Moon, herbs, flame, mirror, ink or threshold: nine questions to find out what kind of witch you are, with three spells for you and a reading for two to share.",
  ogx: { k: "The grimoire’s quiz", t: "What kind of witch are you?", sub: "Nine questions, six witches. Alone or in pairs.", meta: ["Moon", "Herbs", "Flame", "Mirror", "Ink", "Threshold"] },
  ld: [crumbsLD(Object.assign([["/en/", "Home"], ["/en/what-kind-of-witch-are-you/", "What kind of witch are you?"]], { url: "/en/what-kind-of-witch-are-you/" }))],
  body: `${crumbsEN([["/en/", "Home"], [null, "What kind of witch are you?"]])}<section class="chap first" style="border-bottom:0">${head("The Quiz", "What kind of witch are you?", "Every family has its witch, and she is not always the one you think. Answer without thinking too long.")}
<div class="body-col"><div class="qz" id="qz"><p class="label">Nine questions · two minutes</p><h2>Open the first page</h2><p>Take the quiz, then send it to your mother, your daughter or a friend: you will find out what your two kinds of magic make together.</p><div class="cta-line"><button type="button" class="btn" data-start>Begin</button></div></div>
<script type="application/json" id="qz-data">${testData("en")}</script>
<p class="ask">A game, just for fun. Your answers stay on your device; the site only counts how often each result comes up.</p>
<h2 class="sub" style="font-size:30px;margin:56px 0 18px">The six witches of the grimoire</h2>${testList("en")}
${AD_BOS_EN("Every witch keeps her own Book of Shadows")}</div></section>` });
/* image verticale du résultat (1080 × 1920), pour les stories et TikTok */
function testCardHTML(t, lang, fontsCss) {
  const x = t[lang], en = lang === "en";
  return `<html><head><base href="http://localhost:4173/"><meta charset="utf-8"><style>${fontsCss}
*{box-sizing:border-box}body{margin:0;width:1080px;height:1920px;background:#15121d;background-image:radial-gradient(ellipse 80% 40% at 50% 28%,rgba(217,169,91,.20),transparent 65%);color:#e9e0cc;font-family:Spectral,Georgia,serif;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:120px 110px}
.fr{position:absolute;inset:44px;border:2px solid rgba(217,169,91,.35)}svg.e{width:400px;height:400px;fill:none;stroke:#d9a95b;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 50px rgba(217,169,91,.35))}
.k{font-family:'IBM Plex Mono',monospace;font-size:32px;letter-spacing:.16em;text-transform:uppercase;color:#d9a95b;margin-top:60px}h1{font-family:'IM Fell English SC',Georgia,serif;font-weight:400;font-size:112px;line-height:1.02;margin:22px 0 0;text-wrap:balance}
.d{font-family:'IM Fell English',Georgia,serif;font-style:italic;font-size:50px;line-height:1.25;color:#cbbfa6;margin:30px 0 0;text-wrap:balance}.f{font-size:42px;line-height:1.4;margin:56px 0 0;padding-top:48px;border-top:1px solid #3a3249;text-wrap:balance}
.q{font-family:'IM Fell English SC',Georgia,serif;font-size:54px;color:#d9a95b;margin:80px 0 0}.u{font-family:'IBM Plex Mono',monospace;font-size:31px;color:#b6ab97;margin:16px 0 0}</style></head><body><div class="fr"></div>
<svg class="e" viewBox="0 0 100 100">${t.svg}</svg><p class="k">${en ? "I am" : "Je suis"}</p><h1>${esc(x.n)}</h1><p class="d">${esc(x.dek)}</p><p class="f">${esc(x.force)}</p><p class="q">${en ? "And you?" : "Et toi ?"}</p><p class="u">grimoire.endam-digital.com</p></body></html>`;
}

/* ---------- images de partage par page ---------- */
const STARS = (n) => "★".repeat(n) + "☆".repeat(Math.max(0, 3 - n));
function ogOf(p) {
  if (p.ogx) return p.ogx;
  if (p.page === "sort") { const s = SPELLS.find((x) => x.id === p.id); return { k: "Sort · " + CH[s.ch].n, t: s.n, sub: s.sub, meta: ["Lune : " + s.moon.toLowerCase(), s.dur, "Niveau " + s.lvl + "/3"] }; }
  if (p.page === "rituel") { const r = RIT.find((x) => x.id === p.id); return { k: "Rituel pas à pas", t: r.n, sub: clip(r.intro, 95), meta: [r.dur, r.moon, r.lvl] }; }
  if (p.page === "sabbat") { const b = SAB.find((x) => x.id === p.id); return { k: "Sabbat · la roue de l’année", t: b.n, sub: b.when, meta: [], img: IMGPLACE[b.id] }; }
  if (p.page === "dossier") { const d = DOSSIERS.find((x) => x.slug === p.id); return { k: d.kicker, t: d.n, sub: clip(d.dek, 110), meta: [], img: ((IMGPLACE.dossier || {})[d.slug] || [])[0] }; }
  if (p.page === "ingredient") { const i = INGREDIENTS.find((x) => x.slug === p.id); return { k: (i.t === "Pierre" ? "Pierre" : "Ingrédient · " + i.t.toLowerCase()) + " · usages magiques", t: i.n, sub: i.use, meta: [i.el, i.pl].filter(Boolean) }; }
  return null;
}
for (const p of pages) {
  p.og = ogOf(p);
  if (p.og) { p.ogimg = `/assets/og/${p.page}-${p.id}.jpg`; for (const j of p.ld || []) if (j.image === SITE + "/assets/og.png") j.image = SITE + p.ogimg; }
}
function ogHTML(o, fontsCss) {
  const im = o.img && IMG[o.img];
  const tl = o.t.length > 34 ? 60 : o.t.length > 22 ? 72 : 84;
  return `<html><head><base href="http://localhost:4173/"><meta charset="utf-8"><style>${fontsCss}
body{margin:0;width:1200px;height:630px;box-sizing:border-box;background:#15121d;background-image:radial-gradient(ellipse 70% 60% at 85% 15%,rgba(217,169,91,.16),transparent 60%);color:#e9e0cc;font-family:Spectral,Georgia,serif;display:grid;grid-template-columns:1fr ${im ? "400px" : "300px"};gap:56px;align-items:center;padding:0 72px}
.k{font-family:'IBM Plex Mono',monospace;font-size:19px;letter-spacing:.16em;text-transform:uppercase;color:#d9a95b}
h1{font-family:'IM Fell English SC',Georgia,serif;font-weight:400;font-size:${tl}px;line-height:1.02;margin:20px 0 0}
.s{font-family:'IM Fell English',Georgia,serif;font-style:italic;font-size:31px;line-height:1.25;color:#cbbfa6;margin:18px 0 0}
.m{display:flex;gap:12px;flex-wrap:wrap;margin-top:26px}.m span{font-family:'IBM Plex Mono',monospace;font-size:17px;color:#b6ab97;border:1px solid #3a3249;padding:6px 12px;border-radius:3px}
.u{position:absolute;left:72px;bottom:40px;display:flex;align-items:center;gap:12px;font-family:'IM Fell English SC',Georgia,serif;font-size:24px;color:#e9e0cc}.u i{font-style:normal;font-family:'IBM Plex Mono',monospace;font-size:17px;color:#8a8095;margin-left:8px}
.pic{width:400px;height:520px;object-fit:cover;border-radius:4px;border:8px solid #efe4c8;box-shadow:0 30px 60px rgba(0,0,0,.6);filter:sepia(.15)}
.moon{width:300px;height:300px;filter:drop-shadow(0 0 50px rgba(233,224,204,.22))}
.frame{position:absolute;inset:22px;border:1px solid rgba(217,169,91,.28);pointer-events:none}
</style></head><body><div class="frame"></div><div><div class="k">${esc(o.k)}</div><h1>${esc(o.t)}</h1><p class="s">${esc(o.sub)}</p>${o.meta.length ? `<div class="m">${o.meta.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""}</div>
${im ? `<img class="pic" src="${im.src2}">` : `<svg class="moon" viewBox="-4 -4 108 108"><defs><radialGradient id="g" cx="40%" cy="38%" r="70%"><stop offset="0" stop-color="#f4ecd8"/><stop offset="1" stop-color="#cdbf9f"/></radialGradient></defs><circle cx="50" cy="50" r="50" fill="#221d2e" stroke="#3a3249"/><path d="M50,0 A50,50 0 0 1 50,100 A30,50 0 0 1 50,0Z" fill="url(#g)"/></svg>`}
<div class="u"><svg width="30" height="30" viewBox="0 0 24 24"><path d="M15.5 3.2A9 9 0 1 0 20.8 15 7.2 7.2 0 0 1 15.5 3.2Z" fill="none" stroke="#d9a95b" stroke-width="1.4"/></svg>Le Grimoire de Minuit<i>grimoire.endam-digital.com</i></div></body></html>`;
}

/* ---------- épingles Pinterest (1000 × 1500) ---------- */
const PIN_START = "2026-09-28"; // premier jour de publication du lot 1
const PIN_SLOTS = ["05:00:00", "10:00:00", "17:00:00"]; // heures UTC : 7 h, 12 h et 19 h à Paris
const PINS = [];
const join = (x) => (Array.isArray(x) ? x.join(", ") : String(x || ""));
for (const s of SPELLS) {
  const url = `/sorts/${s.slug}/`, sam = s.ch === "samhain" || s.id === "pelure";
  PINS.push({ key: "sort-" + s.slug, url, prio: sam ? 0 : 2, board: sam ? "Samhain et Halloween" : "Sorts et sortilèges",
    k: "Sort · " + CH[s.ch].n, t: s.n, sub: s.sub, lt: "Il te faut", list: s.ing.slice(0, 6), quote: s.inc.split("\n").slice(0, 4).join("\n"), cta: "Le sort pas à pas",
    title: `${s.n} : ${CHAPWORD[s.ch]} pas à pas`, desc: `${s.sub}. ${clip(s.note, 230)} Ingrédients, rituel, incantation et variantes sur Le Grimoire de Minuit.`,
    kw: ["sorcellerie", CHAPWORD[s.ch], "sort", "livre des ombres", "witchcraft", sam ? "samhain" : "wicca"] });
}
for (const r of RIT) {
  const q = (r.steps.find((x) => x[2]) || [])[2];
  PINS.push({ key: "rituel-" + r.slug, url: `/rituels/${r.slug}/`, prio: r.id === "ancetres" ? 0 : 3, board: r.id === "ancetres" ? "Samhain et Halloween" : "Rituels de sorcière",
    k: "Rituel pas à pas", t: r.n, sub: clip(r.intro, 120), lt: "Les étapes", list: r.steps.map((x) => x[0]).slice(0, 7), ol: true, quote: q ? "« " + q + " »" : "", cta: "Le rituel complet",
    title: `${r.n} : rituel de sorcellerie pas à pas`, desc: `${clip(r.intro, 300)} Le matériel, chaque étape et les paroles à dire sur Le Grimoire de Minuit.`,
    kw: ["rituel sorcellerie", "wicca", "autel", "sorcière", "witchcraft"] });
}
for (const b of SAB) {
  PINS.push({ key: "sabbat-" + b.slug, url: `/sabbats/${b.slug}/`, prio: b.id === "samhain" ? 0 : b.id === "yule" ? 1 : 4, board: b.id === "samhain" ? "Samhain et Halloween" : "La roue de l'année",
    k: "Sabbat · " + b.when, t: b.n, sub: b.alias || "", img: IMGPLACE[b.id], lt: "Correspondances", defs: [["Couleurs", join(b.cols)], ["Plantes", join(b.herbs)], ["Pierres", join(b.stones)], ["À table", join(b.food)]], cta: "Rituels et recettes",
    title: b.id === "samhain" ? "Samhain : que faire la nuit du 31 octobre ? Rituels, sorts et histoire" : `${b.n} : histoire, rituels et correspondances du sabbat`, desc: `${b.when}. ${clip(b.t[0], 320)} Rituel, recette et correspondances sur Le Grimoire de Minuit.`,
    kw: ["sabbat", "roue de l’année", b.n.toLowerCase(), "wicca", "paganisme"] });
}
for (const d of DOSSIERS) {
  const im = ((IMGPLACE.dossier || {})[d.slug] || [])[0];
  PINS.push({ key: "dossier-" + d.slug, url: `/dossiers/${d.slug}/`, prio: d.slug === "toussaint" || d.slug === "salem" ? 0 : ["magie-noire", "sorciere-ou-chaman", "sorcellerie-au-cinema", "et-les-sorciers", "chasse-sauvage", "befana-et-perchta", "objets-caches-dans-les-murs"].includes(d.slug) ? 99 : 1, board: d.slug === "toussaint" ? "Samhain et Halloween" : "Histoire de la sorcellerie",
    k: d.kicker, t: d.n, sub: clip(d.dek, 150), img: im, lt: "En bref", defs: d.facts.slice(0, 4), cta: "Lire le dossier",
    title: clip(d.title, 100), desc: clip(`${d.dek} ${d.lede}`, 480), kw: ["histoire de la sorcellerie", "sorcières", d.n.toLowerCase(), "procès en sorcellerie"] });
}
function pinHTML(o, fontsCss) {
  const im = o.img && IMG[o.img];
  const tl = o.t.length > 30 ? 66 : o.t.length > 18 ? 80 : 96;
  const body = o.defs ? `<dl>${o.defs.map((x) => `<div><dt>${esc(x[0])}</dt><dd>${esc(clip(x[1], 90))}</dd></div>`).join("")}</dl>`
    : `<${o.ol ? "ol" : "ul"}>${o.list.map((x) => `<li>${esc(clip(x, 70))}</li>`).join("")}</${o.ol ? "ol" : "ul"}>`;
  return `<html><head><base href="http://localhost:4173/"><meta charset="utf-8"><style>${fontsCss}
*{box-sizing:border-box}body{margin:0;width:1000px;height:1500px;background:#15121d;background-image:radial-gradient(ellipse 80% 40% at 80% 5%,rgba(217,169,91,.18),transparent 60%);color:#e9e0cc;font-family:Spectral,Georgia,serif;display:flex;flex-direction:column;padding:56px 64px 0}
.top{display:flex;align-items:center;gap:12px;font-family:'IM Fell English SC',Georgia,serif;font-size:28px;color:#d9a95b}
.pic{width:100%;height:440px;flex:none;object-fit:cover;border:8px solid #efe4c8;border-radius:4px}
.k{font-family:'IBM Plex Mono',monospace;font-size:22px;letter-spacing:.14em;text-transform:uppercase;color:#d9a95b;margin-top:30px}
h1{font-family:'IM Fell English SC',Georgia,serif;font-weight:400;font-size:${tl}px;line-height:1.02;margin:14px 0 0}
.s{font-family:'IM Fell English',Georgia,serif;font-style:italic;font-size:32px;line-height:1.25;color:#cbbfa6;margin:14px 0 0}
.main{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;overflow:hidden}.orn{display:block;margin:0 auto 10px;width:190px;height:190px;filter:drop-shadow(0 0 40px rgba(233,224,204,.2))}
.card{margin-top:34px;background:#efe4c8;background-image:radial-gradient(ellipse at 10% 10%,rgba(255,255,255,.5),transparent 55%),radial-gradient(ellipse at 100% 100%,rgba(140,95,40,.22),transparent 55%);color:#2e2116;border-radius:4px;padding:34px 40px}
h2{font-family:'IM Fell English SC',Georgia,serif;font-weight:400;font-size:36px;color:#8c2f2a;margin:0 0 18px}
ul,ol{margin:0;padding:0;list-style:none;display:grid;gap:10px;font-size:32px;line-height:1.3}ul li{padding-left:30px;position:relative}ul li::before{content:"❧";position:absolute;left:0;color:#8c2f2a}
ol{counter-reset:r}ol li{counter-increment:r;padding-left:60px;position:relative}ol li::before{content:counter(r,upper-roman)".";position:absolute;left:0;width:42px;text-align:right;font-family:'IM Fell English SC',serif;color:#8c2f2a}
dl{margin:0;display:grid;gap:14px}dl div{display:grid;grid-template-columns:200px 1fr;gap:18px;font-size:30px;line-height:1.3}dt{font-family:'IM Fell English SC',serif;color:#8c2f2a}dd{margin:0}
.q{font-family:'IM Fell English',Georgia,serif;font-style:italic;font-size:33px;line-height:1.35;white-space:pre-line;border-top:1px solid rgba(90,66,48,.3);margin-top:24px;padding-top:20px;text-align:center}
.cta{margin:0 -64px;padding:30px 64px;background:#8c2f2a;display:flex;justify-content:space-between;align-items:center;margin-top:34px}
.cta b{font-family:'IM Fell English SC',serif;font-weight:400;font-size:38px;color:#f4ecd8}.cta span{font-family:'IBM Plex Mono',monospace;font-size:21px;color:#f4ecd8;opacity:.9}
</style></head><body>
<div class="top"><svg width="34" height="34" viewBox="0 0 24 24"><path d="M15.5 3.2A9 9 0 1 0 20.8 15 7.2 7.2 0 0 1 15.5 3.2Z" fill="none" stroke="#d9a95b" stroke-width="1.4"/></svg>Le Grimoire de Minuit</div>
<div class="main">${im ? `<img class="pic" src="${im.src2}">` : `<svg class="orn" viewBox="-4 -4 108 108"><defs><radialGradient id="g" cx="40%" cy="38%" r="70%"><stop offset="0" stop-color="#f4ecd8"/><stop offset="1" stop-color="#cdbf9f"/></radialGradient></defs><circle cx="50" cy="50" r="50" fill="#221d2e" stroke="#3a3249"/><path d="M50,0 A50,50 0 0 1 50,100 A30,50 0 0 1 50,0Z" fill="url(#g)"/></svg>`}
<div class="k">${esc(o.k)}</div><h1>${esc(o.t)}</h1>${o.sub ? `<p class="s">${esc(o.sub)}</p>` : ""}
<div class="card"><h2>${esc(o.lt)}</h2>${body}${o.quote ? `<p class="q">${esc(o.quote)}</p>` : ""}</div></div>
<div class="cta"><b>${esc(o.cta)} →</b><span>grimoire.endam-digital.com</span></div></body></html>`;
}

/* ---------- écriture ---------- */
rm(RAW); rm(OUT); mk(RAW);
const appSrc = fs.readFileSync(path.join(ROOT, "src/app.js"), "utf8");
const quizSrc = fs.readFileSync(path.join(ROOT, "src/quiz.js"), "utf8");
const uiSrc = fs.readFileSync(path.join(ROOT, "src/ui.js"), "utf8");
const styleSrc = fs.readFileSync(path.join(ROOT, "assets/style.css"), "utf8");
VER = crypto.createHash("md5").update(dataSrc + appSrc + uiSrc + quizSrc + styleSrc + JSON.stringify(TAROTIMG)).digest("hex").slice(0, 8);
buildFonts(RAW);
await writeImages(RAW);
await writeTarot(RAW);
await writeBooks(RAW);
write(path.join(RAW, "assets/data.js"), dataSrc + "\nwindow.IMG=" + JSON.stringify(IMGPUB) + ";\nwindow.INGLINK=" + JSON.stringify(Object.fromEntries(INGREDIENTS.map((i) => [nrm(i.n), i.slug]))) + ";\nwindow.TAROTIMG=" + JSON.stringify(TAROTIMG) + ";");
write(path.join(RAW, "assets/app.js"), appSrc);
write(path.join(RAW, "assets/ui.js"), uiSrc);
write(path.join(RAW, "assets/quiz.js"), quizSrc);
/* index de recherche : une entrée par page ou élément */
const SX = [];
const sx = (u, k, t, d, extra = "") => SX.push({ u, k, t, d: clip(String(d), 110), x: nrm([t, d, extra].join(" ")).replace(/\s+/g, " ") });
for (const s of SPELLS) sx(`/sorts/${s.slug}/`, "Sort · " + CH[s.ch].n, s.n, s.sub, s.ing.join(" ") + " " + (s.moon || ""));
for (const r of RIT) sx(`/rituels/${r.slug}/`, "Rituel", r.n, r.intro);
for (const b of SAB) sx(`/sabbats/${b.slug}/`, "Sabbat", b.n, b.when + ". " + b.t[0]);
for (const d of DOSSIERS) { sx(`/dossiers/${d.slug}/`, "Dossier", d.n, d.dek); for (const x of d.sections) sx(`/dossiers/${d.slug}/#${x.id}`, "Dossier · " + d.n, x.h, x.body.map((b) => b.p || "").join(" ").slice(0, 400), x.body.map((b) => JSON.stringify(b.cards || b.timeline || b.people || "")).join(" ")); }
for (const i of INGREDIENTS) sx(`/ingredients/${i.slug}/`, "Ingrédient · " + i.t, i.n, i.use, i.lat || "");
for (const f of FIGURES) sx("/figures/", "Figure", f.n, f.t, f.o);
for (const e of ERAS_) for (const it of e.items) sx("/histoire/", "Histoire · " + e.n, it[1], it[2], it[0]);
for (const g of GLOSS) sx("/glossaire/", "Glossaire", g[0], g[1]);
for (const r of RECIPES) sx("/recettes/", "Recette", r.n, r.u, r.ing);
for (const t of TOOLS) sx("/outils/", "Outil", t.n, t.t);
for (const c of TAROT) sx("/divination/", "Tarot", c[1], c[2]);
{ const t = pages.find((p) => p.page === "test"); sx(t.url, "Test", "Quelle sorcière es-tu ?", t.desc, "quiz " + Object.values(TEST_TYPES).map((x) => x.fr.n).join(" ")); }
for (const l of LETTRES) sx(`/lettre/#${l.slug}`, "Lettre du samedi", l.sujet, l.corps[0]);
for (const p of pages) if (!p.noindex && !p.id && p.url !== "/" && !SX.some((e) => e.u === p.url)) sx(p.url, "Page", p.title.split(" | ")[0], p.desc);
write(path.join(RAW, "assets/search.json"), JSON.stringify(SX));
/* English search index */
const SXE = [], sxe = (u, k, t, d, extra = "") => SXE.push({ u, k, t, d: clip(String(d), 110), x: nrm([t, d, extra].join(" ")).replace(/\s+/g, " ") });
for (const s of SPELLS) { const e = enOf(s); if (e) sxe(enSpellUrl(s), "Spell · " + CHAPTERS_EN[s.ch].n, e.n, e.sub, (e.ing || []).join(" ") + " " + (e.moon || "")); }
for (const p of pages) if (p.lang === "en" && !p.noindex && p.url !== "/en/" && !SXE.some((e) => e.u === p.url)) {
  const k = /\/en\/rituals\/./.test(p.url) ? "Ritual" : /\/en\/sabbats\/./.test(p.url) ? "Sabbat" : /\/en\/dossiers\/./.test(p.url) ? "Feature" : /\/en\/plants-and-stones\/./.test(p.url) ? "Plant or stone" : "Page";
  sxe(p.url, k, p.title.split(" | ")[0].split(" — ")[0], p.desc);
}
for (const g of GLOSS_EN) sxe("/en/glossary/", "Glossary", g[0], g[1]);
for (const f of FIGURES_EN) sxe("/en/figures/", "Figure", f.n, f.t, f.o);
for (const e of ERAS_EN) for (const it of e.items) sxe("/en/history/", "History · " + e.n, it[1], it[2], it[0]);
for (const x of RECIPES_EN) sxe("/en/recipes/", "Recipe", x.n, x.m || x.c, x.ing);
for (const x of TOOLS_EN) sxe("/en/tools/", "Tool", x.n, x.t);
for (const c of TAROT_EN) sxe("/en/divination/", "Tarot", c[1], c[2]);
write(path.join(RAW, "assets/search-en.json"), JSON.stringify(SXE));
write(path.join(RAW, "assets/style.css"), styleSrc);
const esb = require("esbuild");
for (const f of ["assets/app.js", "assets/data.js", "assets/ui.js", "assets/quiz.js", "assets/style.css"]) { const p = path.join(RAW, f); const r = await esb.transform(fs.readFileSync(p, "utf8"), { loader: f.endsWith(".css") ? "css" : "js", minify: true, charset: "utf8" }); fs.writeFileSync(p, r.code); }
for (const p of pages) {
  let html = shell(p);
  if (p.noindex) html = html.replace("<link rel=\"canonical\"", '<meta name="robots" content="noindex">\n<link rel="canonical"');
  const file = p.url.endsWith(".html") ? p.url : p.url + "index.html";
  write(path.join(RAW, file), html);
}

/* ---------- pré-rendu ---------- */
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".xml": "application/xml", ".txt": "text/plain", ".json": "application/json", ".webp": "image/webp" };
const server = http.createServer((req, res) => {
  let u = decodeURIComponent(req.url.split("?")[0].split("#")[0]);
  if (u.endsWith("/")) u += "index.html";
  const f = path.join(RAW, u);
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(fs.readFileSync(path.join(RAW, "404.html"))); }
  res.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream" });
  res.end(fs.readFileSync(f));
});
await new Promise((r) => server.listen(4173, r));
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) { ({ chromium } = require(path.join(process.env.NODE_PATH || "", "playwright"))); }
const browser = await chromium.launch(fs.existsSync("/opt/pw-browsers/chromium") ? { executablePath: "/opt/pw-browsers/chromium" } : {});
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const errors = [];
fs.cpSync(RAW, OUT, { recursive: true });
for (const p of pages) {
  const pg = await ctxB.newPage();
  pg.on("pageerror", (e) => errors.push(p.url + " : " + e.message));
  await pg.goto("http://localhost:4173" + p.url, { waitUntil: "load" });
  await pg.waitForTimeout(80);
  let html = await pg.evaluate(() => "<!doctype html>\n" + document.documentElement.outerHTML);
  html = html.replace(/ class="(turnR|turnL)"/g, "").replace(/class="spread (turnR|turnL)"/g, 'class="spread"');
  const file = p.url.endsWith(".html") ? p.url : p.url + "index.html";
  write(path.join(OUT, file), html);
  await pg.close();
}

/* ---------- image de partage, icônes ---------- */
const fontsCss = fs.readFileSync(path.join(RAW, "assets/fonts.css"), "utf8");
const og = await ctxB.newPage();
await og.setViewportSize({ width: 1200, height: 630 });
await og.goto("http://localhost:4173/");
await og.setContent(`<html><head><base href="http://localhost:4173/"><style>${fontsCss}
body{margin:0;width:1200px;height:630px;background:#15121d;background-image:radial-gradient(ellipse 70% 60% at 80% 20%,rgba(217,169,91,.18),transparent 60%);color:#e9e0cc;font-family:Spectral,Georgia,serif;display:grid;grid-template-columns:1fr 360px;align-items:center;padding:0 80px;box-sizing:border-box}
.k{font-family:'IBM Plex Mono',monospace;font-size:20px;letter-spacing:.18em;text-transform:uppercase;color:#8a8095}
h1{font-family:'IM Fell English SC',Georgia,serif;font-weight:400;font-size:92px;line-height:1;margin:18px 0 0}
p{font-family:'IM Fell English',Georgia,serif;font-style:italic;font-size:34px;color:#d9a95b;margin:18px 0 0}
.u{font-family:'IBM Plex Mono',monospace;font-size:20px;color:#b6ab97;margin-top:44px}
svg{width:320px;height:320px;filter:drop-shadow(0 0 60px rgba(233,224,204,.25))}
</style></head><body><div><div class="k">${SPELLS.length} sorts · ${RIT.length} rituels · 8 sabbats</div><h1>Le Grimoire<br>de Minuit</h1><p>Livre des Ombres, rituels &amp; histoire des sorcières</p><div class="u">grimoire.endam-digital.com</div></div>
<svg viewBox="-4 -4 108 108"><defs><radialGradient id="g" cx="40%" cy="38%" r="70%"><stop offset="0" stop-color="#f4ecd8"/><stop offset="1" stop-color="#cdbf9f"/></radialGradient></defs><circle cx="50" cy="50" r="50" fill="#221d2e" stroke="#3a3249"/><path d="M50,0 A50,50 0 0 1 50,100 A30,50 0 0 1 50,0Z" fill="url(#g)"/></svg></body></html>`);
await og.waitForTimeout(400);
await og.screenshot({ path: path.join(OUT, "assets/og.png") });
mk(path.join(OUT, "assets/og"));
mk(path.join(OUT, "assets/pins"));
await og.setViewportSize({ width: 1000, height: 1500 });
for (const o of PINS) {
  await og.setContent(pinHTML(o, fontsCss), { waitUntil: "load" });
  await og.evaluate(() => document.fonts.ready);
  if (await og.evaluate(() => { const m = document.querySelector(".main"); return m.scrollHeight > m.clientHeight + 2; })) console.log("épingle trop longue : " + o.key);
  await og.screenshot({ path: path.join(OUT, `assets/pins/${o.key}.jpg`), type: "jpeg", quality: 82 });
}
mk(path.join(OUT, "assets/test"));
await og.setViewportSize({ width: 1080, height: 1920 });
for (const t of Object.values(TEST_TYPES)) for (const lang of ["fr", "en"]) {
  await og.setContent(testCardHTML(t, lang, fontsCss), { waitUntil: "load" });
  await og.evaluate(() => document.fonts.ready);
  await og.screenshot({ path: path.join(OUT, `assets/test/${lang}-${t.key}.jpg`), type: "jpeg", quality: 86 });
}
await og.setViewportSize({ width: 1200, height: 630 });
for (const p of pages.filter((x) => x.og)) {
  await og.setContent(ogHTML(p.og, fontsCss), { waitUntil: "load" });
  await og.evaluate(() => document.fonts.ready);
  await og.screenshot({ path: path.join(OUT, p.ogimg), type: "jpeg", quality: 84 });
}
const FAV = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#15121d"/><path d="M40 12A22 22 0 1 0 52 42 17 17 0 0 1 40 12Z" fill="#d9a95b"/><circle cx="46" cy="18" r="2.5" fill="#e9e0cc"/></svg>`;
write(path.join(OUT, "favicon.svg"), FAV);
await og.setViewportSize({ width: 180, height: 180 });
await og.setContent(`<body style="margin:0">${FAV.replace("<svg ", '<svg width="180" height="180" ')}</body>`);
await og.screenshot({ path: path.join(OUT, "apple-touch-icon.png") });
await browser.close();
server.close();

/* ---------- fichiers GitHub Pages ---------- */
write(path.join(OUT, "CNAME"), "grimoire.endam-digital.com\n");
// Clé IndexNow (Bing, Yandex…) : le workflow .github/workflows/indexnow.yml l'utilise pour signaler les pages modifiées.
const INDEXNOW_KEY = "f329665dc7719beb66bd7284954e3565";
write(path.join(OUT, INDEXNOW_KEY + ".txt"), INDEXNOW_KEY);
write(path.join(OUT, ".nojekyll"), "");
write(path.join(OUT, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
const prio = (u) => (u === "/" ? "1.0" : /^\/(livre-des-ombres|sorts|rituels|sabbats|dossiers)\/$/.test(u) || u.startsWith("/dossiers/") ? "0.9" : u.startsWith("/sorts/") ? "0.8" : "0.7");
/* sitemap : dates de mise à jour stables (changent seulement quand le contenu change) + équivalents FR/EN */
const LMF = "lastmod.json", LM = fs.existsSync(LMF) ? JSON.parse(fs.readFileSync(LMF, "utf8")) : {};
for (const p of pages) { const h = crypto.createHash("sha1").update(String(p.title) + String(p.desc) + String(p.body)).digest("hex").slice(0, 16); if (!LM[p.url] || LM[p.url][0] !== h) LM[p.url] = [h, TODAY]; }
fs.writeFileSync(LMF, JSON.stringify(Object.fromEntries(Object.entries(LM).filter(([u]) => pages.some((p) => p.url === u)).sort()), null, 0).replace(/\],/g, "],\n") + "\n");
const altLinks = (p) => { const fr = p.lang === "en" ? ALT_EN_FR[p.url] : p.url, en = p.lang === "en" ? p.url : ALT_FR_EN[p.url]; return fr && en ? `<xhtml:link rel="alternate" hreflang="fr" href="${SITE}${fr}"/><xhtml:link rel="alternate" hreflang="en" href="${SITE}${en}"/><xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${fr}"/>` : ""; };
write(path.join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${pages.filter((p) => !p.noindex).map((p) => `  <url><loc>${SITE}${p.url}</loc><lastmod>${LM[p.url][1]}</lastmod><priority>${prio(p.url)}</priority>${altLinks(p)}</url>`).join("\n")}\n</urlset>\n`);
/* fichiers d'import Pinterest : 3 épingles par jour, par lots de 14 jours maximum */
{
  const order = PINS.slice().sort((a, b) => a.prio - b.prio);
  const csvq = (v) => '"' + String(v).replace(/"/g, '""') + '"';
  const head = "Title,Media URL,Pinterest board,Thumbnail,Description,Link,Publish date,Keywords";
  const lots = []; const d0 = new Date(PIN_START + "T00:00:00Z");
  order.forEach((o, i) => {
    const day = Math.floor(i / PIN_SLOTS.length), lot = Math.floor(day / 14);
    const dt = new Date(d0.getTime() + day * 864e5).toISOString().slice(0, 10) + "T" + PIN_SLOTS[i % PIN_SLOTS.length];
    (lots[lot] = lots[lot] || []).push([o.title.slice(0, 100), `${SITE}/assets/pins/${o.key}.jpg`, o.board, "", o.desc.slice(0, 500), SITE + o.url, dt, o.kw.join(", ")].map(csvq).join(","));
  });
  mk(path.join(ROOT, "social/pinterest"));
  lots.forEach((rows, n) => write(path.join(ROOT, `social/pinterest/lot-${n + 1}.csv`), head + "\n" + rows.join("\n") + "\n"));
  console.log(`${PINS.length} épingles, ${lots.length} lots Pinterest`);
}
rm(RAW);
console.log(`${pages.length} pages générées dans docs/`);
/* Garde-fou bilingue : toute page française doit avoir sa version anglaise (ALT_FR_EN), sauf les pages volontairement en français */
const FR_ONLY = /^\/(404\.html$|(lettre|contact|livres|mentions-legales|a-propos|livre-des-ombres|atelier)\/)/;
const sansEN = pages.filter((p) => p.lang !== "en" && !ALT_FR_EN[p.url] && !FR_ONLY.test(p.url)).map((p) => p.url);
const nEN = pages.filter((p) => p.lang === "en").length;
if (sansEN.length) console.log(`\n⚠ ${sansEN.length} page(s) française(s) SANS version anglaise :\n  ${sansEN.join("\n  ")}\n  → traduire et ajouter la correspondance dans ALT_FR_EN.\n`);
else console.log(`✓ Bilingue : chaque page française a sa version anglaise (${nEN} pages en anglais).`);
const newsSansEN = NEWS.filter((n) => n[0] >= "2026-12-12" && n[4] === undefined);
if (newsSansEN.length) console.log(`\n⚠ Nouveauté(s) SANS version anglaise dans NEWS :\n  ${newsSansEN.map((n) => n[2]).join("\n  ")}\n`);
if (errors.length) { console.log("ERREURS JS :\n" + errors.join("\n")); process.exitCode = 1; }
