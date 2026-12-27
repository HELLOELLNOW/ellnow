// Ellnow static build.
// Vercel runs this on every deploy (see vercel.json). It reads the tool list
// from index.html and writes the finished site to dist/:
//   - index.html with the pre-rendered tool cards and category links
//   - /tools/<slug>      one page per tool
//   - /category/<slug>   one page per category
//   - sitemap.xml and llms.txt, generated from the same list
// To add or change a tool, edit the `tools` array in index.html only.

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "dist");
const SITE = "https://www.ellnow.com";
const TODAY = new Date().toISOString().slice(0, 10);
const YEAR = TODAY.slice(0, 4);

// Hosts of affiliate links. These get rel="sponsored" and a disclosure line.
// Value = the domain shown to visitors.
const AFFILIATE_HOSTS = { "try.elevenlabs.io": "elevenlabs.io", "get.murf.ai": "murf.ai", "trysoro.com": "trysoro.com" };

// Paid placements (see /advertise). Buttons open the booking form on /advertise, which posts to Forminit.
// Set a Stripe Payment Link URL and the form sends people to checkout after they submit;
// with "" they see "we'll email you a payment link".
const ADVERTISE = {
  spotlight: { name: "Homepage Spotlight", price: 99, url: "https://buy.stripe.com/aFa14h1C5ftb51n1c6g7e01" },
  category: { name: "Category Featured", price: 39, url: "https://buy.stripe.com/7sYeV72G9bcVfG15smg7e02" },
  categorySlots: 3,
};

// ---------- read source ----------
const src = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const start = src.indexOf("const tools = [");
if (start < 0) throw new Error("tools array not found in index.html");
const arrStart = start + "const tools = ".length;
const arrEnd = src.indexOf("];", arrStart);
const tools = new Function("return " + src.slice(arrStart, arrEnd + 1))();
if (!Array.isArray(tools) || tools.length < 50) throw new Error("tools array looks wrong: " + (tools && tools.length));

const styles = [...src.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]);
const mainCss = styles.find(s => s.includes(":root")) || "";
const gaMatch = src.match(/<!-- Google Analytics -->[\s\S]*?<\/script>\s*<script>[\s\S]*?<\/script>/);
const analytics = gaMatch ? gaMatch[0] : "";
const logoSvg = (src.match(/<a href="#" class="nav-logo">\s*(<svg[\s\S]*?<\/svg>)/) || [])[1] || "";

// ---------- helpers ----------
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const slug = s => String(s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const isAffiliate = url => { try { return Object.hasOwn(AFFILIATE_HOSTS, new URL(url).hostname); } catch { return false; } };
const isFeatured = t => !!t.featured && (!t.featuredUntil || t.featuredUntil >= TODAY);
// Paid and affiliate links are sponsored; every other listing link is nofollow (removes the backlink incentive for spam submissions).
const rel = (url, t) => (isAffiliate(url) || (t && isFeatured(t))) ? "sponsored noopener" : "nofollow noopener";
const byRating = (a, b) => b.rating - a.rating;
const displayHost = url => { const h = new URL(url).hostname; return AFFILIATE_HOSTS[h] || h.replace(/^www\./, ""); };
const score = r => Number(r).toFixed(1);
const lowerTitle = c => "AI " + catTitle(c).slice(3).toLowerCase();
const pricingText = p => ({ free: "Free", freemium: "Free plan + paid upgrades", paid: "Paid" }[p] || p);
const pricingPhrase = p => ({ free: "a free", freemium: "a freemium", paid: "a paid" }[p] || "an");
const catTitle = c => c === "Chatbots" ? "AI Chatbots" : c === "Presentations" ? "AI Presentation Tools" : `AI ${c} Tools`;
const listJoin = a => a.length <= 1 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1);
const write = (rel, content) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); };

const slugs = new Map();
for (const t of tools) {
  const s = slug(t.name);
  if (slugs.has(s)) throw new Error(`duplicate slug "${s}" for ${t.name} and ${slugs.get(s).name}`);
  slugs.set(s, t);
  t.slug = s;
}
const cats = [...new Set(tools.map(t => t.cat))];
const byCat = Object.fromEntries(cats.map(c => [c, tools.filter(t => t.cat === c).sort((a, b) => (isFeatured(b) - isFeatured(a)) || byRating(a, b))]));
cats.sort((a, b) => byCat[b].length - byCat[a].length);

// ---------- shared page shell ----------
const pageCss = `
.page { max-width: 920px; margin: 0 auto; padding: 118px 1.5rem 5rem; }
.page a { color: var(--accent); text-underline-offset: 3px; }
.crumbs { font-size: 13.5px; color: var(--text3); margin-bottom: 1.5rem; }
.crumbs a { color: var(--text2); text-decoration: none; }
.crumbs a:hover { color: var(--accent); }
.page h1 { font-family: var(--font-serif); font-weight: 400; font-size: clamp(2.2rem, 5vw, 3.4rem); letter-spacing: -0.03em; line-height: 1.08; margin-bottom: 1.1rem; text-wrap: balance; }
.page h3 { font-size: 17px; font-weight: 600; letter-spacing: -.01em; margin: 1.5rem 0 .45rem; }
.page h2 { font-family: var(--font-serif); font-weight: 400; font-size: clamp(1.55rem, 3vw, 2rem); letter-spacing: -0.025em; line-height: 1.15; margin: 3rem 0 1rem; }
.lead { font-size: 18px; line-height: 1.7; color: var(--text2); margin-bottom: 1.75rem; max-width: 68ch; text-wrap: pretty; }
.page p { max-width: 72ch; }
.facts { width: 100%; border-collapse: separate; border-spacing: 0; background: var(--card); border: 1px solid var(--border); border-radius: 18px; overflow: hidden; font-size: 15px; box-shadow: var(--shadow-sm); }
.facts th, .facts td { text-align: left; padding: .9rem 1.25rem; border-bottom: 1px solid var(--border); vertical-align: top; }
.facts th { color: var(--text3); font-weight: 500; width: 34%; background: #fafbfd; }
.facts tr:last-child th, .facts tr:last-child td { border-bottom: 0; }
.list { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 14.5px; background: var(--card); border: 1px solid var(--border); border-radius: 18px; overflow: hidden; box-shadow: var(--shadow-sm); }
.list th { text-align: left; font-weight: 500; font-size: 13px; color: var(--text3); background: #fafbfd; padding: .8rem 1.1rem; border-bottom: 1px solid var(--border); }
.list td { padding: .95rem 1.1rem; border-bottom: 1px solid var(--border); vertical-align: top; color: var(--text2); line-height: 1.55; }
.list tr:last-child td { border-bottom: 0; }
.list tbody tr { transition: background-color .15s; }
.list tbody tr:hover { background: #f8f9fd; }
.list td a { color: var(--text); font-weight: 600; text-decoration: none; }
.list td a:hover { color: var(--accent); }
.page .visit-btn { display: inline-flex; align-items: center; background: var(--text); color: #fff; text-decoration: none; padding: .9rem 1.7rem; border-radius: 999px; font-size: 15px; font-weight: 600; margin: 1rem 0 .5rem; transition: background-color .2s, box-shadow .2s, transform .15s; }
.page .visit-btn:hover { background: var(--accent); color: #fff; box-shadow: 0 14px 30px -12px rgba(36,71,224,.65); }
.page .visit-btn:active { transform: scale(.98); }
.note { font-size: 13px; color: var(--text3); margin-top: .75rem; line-height: 1.6; }
.chips { display: flex; flex-wrap: wrap; gap: .55rem; }
.chips a { border: 1px solid var(--border); border-radius: 999px; padding: .5rem 1rem; font-size: 13.5px; font-weight: 500; color: var(--text2); text-decoration: none; background: var(--card); transition: border-color .2s, color .2s, box-shadow .2s; }
.chips a:hover { border-color: var(--accent); color: var(--accent); box-shadow: var(--shadow-sm); }
.cat-links { max-width: 1264px; margin: 0 auto; padding: 0 1.5rem 1.5rem; }
.feat-pill { display: inline-block; font-family: var(--font-sans); font-size: 11.5px; font-weight: 600; letter-spacing: 0; background: var(--accent); color: #fff; padding: 3px 11px; border-radius: 999px; vertical-align: middle; margin-left: .5rem; }
.ad-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; margin: 1.25rem 0 .75rem; }
.ad-card { background: var(--card); border: 1px solid var(--border); border-radius: 20px; padding: 1.6rem; display: flex; flex-direction: column; gap: .5rem; box-shadow: var(--shadow-sm); transition: border-color .25s, box-shadow .25s; }
.ad-card:hover { border-color: rgba(36,71,224,.35); box-shadow: var(--shadow-md); }
.ad-card h3 { font-size: 17px; margin: 0; }
.ad-price { font-family: var(--font-serif); font-size: 38px; letter-spacing: -.03em; line-height: 1.1; }
.ad-price small { font-family: var(--font-sans); font-size: 13.5px; color: var(--text3); letter-spacing: 0; }
.ad-card ul { padding-left: 1.15rem; font-size: 14.5px; color: var(--text2); line-height: 1.7; flex: 1; }
.ad-status { font-size: 13.5px; color: var(--text3); }
.book { background: var(--card); border: 1px solid var(--border); border-radius: 22px; padding: 2rem; margin: 2rem 0; scroll-margin-top: 90px; box-shadow: var(--shadow-md); }
.book h2 { margin-top: 0; }
.book-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.book label { display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; font-weight: 600; color: var(--text2); }
.book label.full { grid-column: 1 / -1; }
.book input, .book select, .book textarea { font: inherit; font-size: 15px; font-weight: 400; color: var(--text); background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; width: 100%; box-sizing: border-box; transition: border-color .2s, box-shadow .2s, background-color .2s; }
.book input:focus, .book select:focus, .book textarea:focus { outline: none; border-color: var(--accent); background: #fff; box-shadow: 0 0 0 4px rgba(36,71,224,.12); }
.book textarea { min-height: 96px; resize: vertical; }
.book button { margin-top: 16px; background: var(--accent); color: #fff; border: none; border-radius: 12px; padding: 15px 22px; font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; transition: background-color .2s, transform .15s, box-shadow .2s; }
.book button:hover:not(:disabled) { background: var(--accent-hover); box-shadow: 0 14px 28px -12px rgba(36,71,224,.7); }
.book button:disabled { opacity: .6; cursor: default; }
.book-msg { display: none; margin-top: 14px; padding: 13px 16px; border-radius: 12px; background: var(--accent-light, #eef4ff); color: var(--text); font-size: 14.5px; }
.book-msg.err { background: #fdecec; }
@media (max-width: 640px) { .book-grid { grid-template-columns: 1fr; } .book { padding: 1.4rem; } }
@media (max-width: 640px) { .page { padding: 94px 1.25rem 3.5rem; } .lead { font-size: 16.5px; } .facts th { width: 40%; } .list .hide-sm { display: none; } .facts th, .facts td { padding: .8rem 1rem; } }
`;
write("assets/site.css", mainCss + "\n" + pageCss);

const shell = ({ title, description, canonical, body, jsonld }) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${canonical}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:site_name" content="Ellnow" />
  <meta property="og:image" content="${SITE}/og-image.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Ellnow: find the right AI tool, right now" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:image" content="${SITE}/og-image.png" />
  <link rel="preload" href="/fonts/geist.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="preload" href="/fonts/newsreader.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="stylesheet" href="/assets/site.css" />
  ${analytics}
  ${jsonld.map(j => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join("\n  ")}
</head>
<body>
<nav>
  <a href="/" class="nav-logo">
    ${logoSvg}
    <span class="nav-logo-text">ell<em>now</em></span>
  </a>
  <div class="nav-links">
    <a href="/#tools">Browse</a>
    <a href="https://www.youtube.com/@ellnowai?sub_confirmation=1" class="nav-yt" target="_blank" rel="noopener" aria-label="Subscribe to Ellnow on YouTube"><svg width="18" height="13" viewBox="0 0 18 13" aria-hidden="true"><rect width="18" height="13" rx="3.5" fill="#e62117"/><path d="M7.2 3.6v5.8L11.9 6.5z" fill="#fff"/></svg><span class="nav-yt-text">Subscribe</span></a>
    <a href="https://www.tiktok.com/@ellnow40" class="nav-yt nav-tt" target="_blank" rel="noopener" aria-label="Follow Ellnow on TikTok" title="Follow on TikTok"><svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path d="M10.2 0c.3 2.1 1.5 3.4 3.6 3.6v2.5c-1.2.1-2.3-.3-3.6-1v4.6C10.2 15.2 4.2 17 1.4 13 .1 11.1.2 8 2.9 6.5c1-.6 2.1-.8 3.3-.7v2.6c-.4-.1-.8-.1-1.2 0-1.5.4-2 2.1-1.1 3.3 1 1.3 3.5 1 3.5-1.5V0h2.8z" fill="currentColor"/></svg></a>
    <a href="/advertise">Advertise</a>
    <a href="/#submit" class="nav-cta">Submit a Tool</a>
  </div>
</nav>
<main class="page">
${body}
</main>
<footer>
  <div class="footer-links">
    <a href="/">Home</a>
    <a href="/#faq">FAQ</a>
    <a href="/#submit">Submit a Tool</a>
    <a href="/advertise">Advertise</a>
    <a href="/terms">Terms</a>
  </div>
  <p>© ${YEAR} Ellnow · Find the right AI tool, right now.</p>
</footer>
</body>
</html>
`;

const crumbsLd = items => ({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: items.map(([name, url], i) => ({ "@type": "ListItem", position: i + 1, name, item: url }))
});
const HEALTH_NOTE = `<p class="note">Health and wellness tools are for general information only. They are not medical advice. Talk to a qualified health professional about your own situation.</p>`;
const catChips = current => `<div class="chips">${cats.filter(c => c !== current).map(c => `<a href="/category/${slug(c)}">${esc(c)} (${byCat[c].length})</a>`).join("")}</div>`;

// ---------- tool pages ----------
for (const t of tools) {
  const url = `${SITE}/tools/${t.slug}`;
  const catUrl = `/category/${slug(t.cat)}`;
  const alts = [...byCat[t.cat]].sort(byRating).filter(x => x !== t).slice(0, 6);
  const aff = isAffiliate(t.url);
  const body = `<div class="crumbs"><a href="/">Ellnow</a> › <a href="${catUrl}">${esc(t.cat)}</a> › ${esc(t.name)}</div>
<h1>${esc(t.icon)} ${esc(t.name)}${isFeatured(t) ? ' <span class="feat-pill">Featured</span>' : ""}</h1>
<p class="lead">${esc(t.name)} is ${pricingPhrase(t.pricing)} AI ${esc(t.cat.toLowerCase())} tool. ${esc(t.desc)}</p>
<table class="facts">
  <tr><th>Category</th><td><a href="${catUrl}">${esc(t.cat)}</a></td></tr>
  <tr><th>Pricing</th><td>${pricingText(t.pricing)}</td></tr>
  <tr><th>Editor's score</th><td>${score(t.rating)} / 5</td></tr>
  <tr><th>Website</th><td>${esc(displayHost(t.url))}</td></tr>
</table>
<a class="visit-btn" href="${esc(t.url)}" target="_blank" rel="${rel(t.url, t)}">Visit ${esc(t.name)} →</a>
<p class="note">We cover AI tools like this in daily Shorts. <a href="https://www.youtube.com/@ellnowai?sub_confirmation=1" target="_blank" rel="noopener">Subscribe on YouTube →</a> or <a href="https://www.tiktok.com/@ellnow40" target="_blank" rel="noopener">follow on TikTok →</a></p>
${aff ? `<p class="note">Ellnow may earn a commission if you sign up through this link. It doesn't change the listing or score.</p>` : ""}
${t.cat === "Health" ? HEALTH_NOTE : ""}
${isFeatured(t) ? `<p class="note">This is a paid Featured placement. It doesn't change the tool's score.</p>` : ""}
${alts.length ? `<h2>Alternatives to ${esc(t.name)}</h2>
<table class="list">
  <tr><th>Tool</th><th class="hide-sm">What it does</th><th>Pricing</th><th>Score</th></tr>
${alts.map(a => `  <tr><td><a href="/tools/${a.slug}">${esc(a.name)}</a></td><td class="hide-sm">${esc(a.desc)}</td><td>${pricingText(a.pricing)}</td><td>${score(a.rating)}</td></tr>`).join("\n")}
</table>
<p class="note">See all ${byCat[t.cat].length} <a href="${catUrl}">${esc(catTitle(t.cat))}</a> on Ellnow.</p>` : ""}
<h2>More categories</h2>
${catChips(t.cat)}`;
  write(`tools/${t.slug}.html`, shell({
    title: `${t.name}: what it does, pricing and alternatives | Ellnow`,
    description: `${t.name} is ${pricingPhrase(t.pricing)} AI ${t.cat.toLowerCase()} tool. ${t.desc}`.slice(0, 300),
    canonical: url,
    body,
    jsonld: [
      { "@context": "https://schema.org", "@type": "SoftwareApplication", name: t.name, description: t.desc, applicationCategory: `${t.cat} AI tool`, operatingSystem: "Web", url: t.url },
      crumbsLd([["Ellnow", SITE + "/"], [t.cat, SITE + catUrl], [t.name, url]])
    ]
  }));
}

// ---------- guides ("best X for Y" pages) ----------
// Each guide is built from the tools array, so scores, pricing and links stay in sync.
// groups: tool names picked for each need (all must exist in the tools array).
const GUIDES = [
  {
    slug: "best-ai-writing-tools",
    cat: "Writing",
    pool: "category",
    noun: "AI writing tools",
    metaDesc: n => `Compare ${n} AI writing tools by what you need: editing, marketing copy, long-form articles, fiction and rewriting. Pricing and editor's scores included.`,
    exclude: ["Talkpal AI"],
    h1: `Best AI writing tools in ${YEAR}`,
    lead: n => `There's no single best AI writing tool, because "writing" covers very different jobs: polishing grammar, drafting marketing copy, producing long articles, writing fiction. This guide compares ${n} tools Ellnow lists, grouped by the job you need done, with each tool's pricing model and editor's score.`,
    groups: [
      { h: "Best for grammar, clarity and editing", names: ["Grammarly", "ProWritingAid", "Hemingway Editor"], why: "These check and improve text you've already written rather than drafting it for you. Grammarly has the highest editor's score of the writing tools here." },
      { h: "Best for marketing copy and ads", names: ["Jasper", "Copy.ai", "Anyword"], why: "Built for marketing teams who need ad copy, emails and product descriptions quickly. Anyword adds performance scores so you can compare versions of copy before publishing." },
      { h: "Best for long-form articles and SEO content", names: ["Writesonic", "Longshot AI"], why: "Aimed at blog posts and articles. Longshot AI pulls in real-time web search to fact-check what it writes." },
      { h: "Best for fiction and novels", names: ["Sudowrite", "Scrivener AI", "FicWeave"], why: "Made for storytellers. Sudowrite is a writing partner for novelists, Scrivener AI is a long-form writing environment, and FicWeave drafts fanfiction chapters while keeping characters and facts consistent." },
      { h: "Best for rewriting and paraphrasing", names: ["QuillBot", "Wordtune", "AI21 Wordspice"], why: "Take a sentence or paragraph you have and offer better ways to say it. AI21 Wordspice focuses on keeping your own voice." },
      { h: "Best for writing inside your documents", names: ["Notion AI", "Lex", "HyperWrite"], why: "Writing help where you already work. Notion AI lives inside Notion, Lex gives suggestions as you type, and HyperWrite learns your style over time." },
      { h: "Best on a budget", names: ["Rytr", "QuillBot", "Grammarly"], why: "Rytr is described as an affordable assistant for blogs, emails and social posts, and QuillBot and Grammarly both have a free plan." },
    ],
    faq: (list, free) => [
      ["What is the best AI writing tool?", `It depends on the job. Among the ${list.length} tools Ellnow compares here, ${list.slice().sort(byRating)[0].name} has the highest editor's score (${score(list.slice().sort(byRating)[0].rating)} / 5). For grammar and editing that's usually the first stop; for marketing copy, look at Jasper, Copy.ai or Anyword; for fiction, Sudowrite.`],
      ["Are there free AI writing tools?", `Yes. ${free.length} of the ${list.length} tools listed here are free or have a free plan, including ${listJoin(free.slice().sort(byRating).slice(0, 4).map(t => t.name))}. Free plans usually limit usage, so check each tool's own site for current limits.`],
      ["Can AI writing tools replace a human writer?", "They speed up drafting and editing, but their output still needs a person to check facts, tone and originality. Treat them as an assistant, not a replacement."],
      ["How are the scores on this page decided?", "They're Ellnow's own editor's scores out of 5, not user reviews. Paid placements and affiliate links never change a score."],
    ],
  },
  {
    slug: "best-ai-video-tools-for-training-teams",
    cat: "Video",
    noun: "AI video tools for training teams",
    metaDesc: n => `Compare ${n} AI video tools for training and L&D teams: avatar presenters, script-to-video, editing and captions. Pricing and editor's scores included, plus Synthesia alternatives.`,
    h1: `Best AI video tools for training teams in ${YEAR}`,
    lead: n => `Training videos used to mean a camera, a presenter and a lot of re-shoots. AI video tools let learning and development (L&D) teams turn a script or document into a finished video, often with an AI presenter. This guide compares ${n} tools Ellnow lists, grouped by the job you need done, with each tool's pricing model and editor's score.`,
    groups: [
      { h: "Best for training and L&D videos", names: ["Colossyan", "Synthesia", "HeyGen"], why: "Colossyan is listed as an AI video platform built for L&D teams, and Synthesia and HeyGen are the two highest-scoring avatar video tools here. All three create videos with AI presenters from a script." },
      { h: "Best AI avatar and presenter tools", names: ["Synthesia", "HeyGen", "Hour One", "D-ID", "Vidnoz"], why: "These put a talking AI presenter on screen. Synthesia needs no camera, Hour One is aimed at business communication, D-ID animates a still photo to speak your text, and Vidnoz has a free plan with templates and avatars." },
      { h: "Best for turning scripts and documents into video", names: ["Invideo AI", "Pictory", "Fliki", "Explainer Video Generator"], why: "Paste in a script, blog post or document and get a video with stock visuals and AI voiceover. Useful for turning existing training material into short videos quickly." },
      { h: "Best for editing recorded training and adding captions", names: ["Descript", "Veed.io", "Kapwing", "Captions"], why: "For videos you've already recorded. Descript lets you edit video by editing the transcript, and Veed.io, Kapwing and Captions add AI subtitles and cleanup." },
      { h: "Best for screen recordings", names: ["Supercut"], why: "A screen and video recorder with AI transcripts and shareable clip timestamps, handy for software walkthroughs." },
    ],
    faq: (list, free) => {
      const avatars = ["Synthesia", "HeyGen", "Colossyan", "Hour One", "D-ID", "Vidnoz"].map(n => list.find(t => t.name === n));
      const alts = avatars.filter(t => t.name !== "Synthesia").sort(byRating);
      const syn = list.find(t => t.name === "Synthesia");
      return [
        ["What is the best AI video tool for training videos?", `Colossyan is listed as built for L&D teams, while Synthesia and HeyGen have the highest editor's scores among avatar video tools here (${score(syn.rating)} / 5). The best fit depends on whether you want an AI presenter, a script-to-video tool, or an editor for footage you've already recorded.`],
        ["What are the best alternatives to Synthesia?", `Among the tools Ellnow lists, ${listJoin(alts.slice(0, 4).map(t => t.name))} also create AI presenter videos. Compare them with the table on this page, and check each tool's own site for current pricing and features.`],
        ["Do I need a camera to make an AI training video?", "Not with avatar tools. Synthesia, for example, is listed as creating videos with avatars from a script, with no camera needed. Tools like Descript and Veed.io are for editing footage you've already recorded."],
        ["Are there free AI video tools for training?", `Yes. ${free.length} of the ${list.length} tools listed here are free or have a free plan, including ${listJoin(free.slice().sort(byRating).slice(0, 4).map(t => t.name))}. Free plans are usually limited, so check each tool's site for current limits.`],
        ["How are the scores on this page decided?", "They're Ellnow's own editor's scores out of 5, not user reviews. Paid placements and affiliate links never change a score."],
      ];
    },
  },
];
const GUIDES_BY_CAT = Object.fromEntries(GUIDES.map(g => [g.cat, g]));

// ---------- category pages ----------
for (const c of cats) {
  const list = byCat[c];
  const s = slug(c);
  const url = `${SITE}/category/${s}`;
  const top3 = [...list].sort(byRating).slice(0, 3).map(t => t.name);
  const freeCount = list.filter(t => t.pricing !== "paid").length;
  const title = `Best ${catTitle(c)} in ${YEAR}`;
  const body = `<div class="crumbs"><a href="/">Ellnow</a> › ${esc(c)}</div>
<h1>${esc(title)}</h1>
<p class="lead">The top-rated ${esc(lowerTitle(c))} on Ellnow are ${esc(listJoin(top3))}. Ellnow lists ${list.length} in this category, and ${freeCount} of them are free or have a free plan. Scores are editor's scores out of 5.</p>
<table class="list">
  <tr><th>Tool</th><th class="hide-sm">What it does</th><th>Pricing</th><th>Score</th></tr>
${list.map(t => `  <tr><td><a href="/tools/${t.slug}">${esc(t.name)}</a>${isFeatured(t) ? '<span class="feat-pill">Featured</span>' : ""}</td><td class="hide-sm">${esc(t.desc)}</td><td>${pricingText(t.pricing)}</td><td>${score(t.rating)}</td></tr>`).join("\n")}
</table>
${c === "Health" ? HEALTH_NOTE : ""}
${GUIDES_BY_CAT[c] ? `<p class="note">Not sure which to pick? Read our guide: <a href="/${GUIDES_BY_CAT[c].slug}">${esc(GUIDES_BY_CAT[c].h1)}</a>.</p>` : ""}
<h2>Other categories</h2>
${catChips(c)}`;
  write(`category/${s}.html`, shell({
    title: `${title}: ${list.length} compared | Ellnow`,
    description: `Compare ${list.length} ${lowerTitle(c)}. Top-rated: ${listJoin(top3)}. ${freeCount} are free or have a free plan.`,
    canonical: url,
    body,
    jsonld: [
      { "@context": "https://schema.org", "@type": "ItemList", name: title, numberOfItems: list.length,
        itemListElement: list.map((t, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/tools/${t.slug}`, name: t.name })) },
      crumbsLd([["Ellnow", SITE + "/"], [c, url]])
    ]
  }));
}

// ---------- home page ----------
let home = src;
const cards = tools.map(t => `<a class="tool-card${isFeatured(t) ? " is-featured" : ""}" href="${esc(t.url)}" target="_blank" rel="${rel(t.url, t)}">${isFeatured(t) ? '<span class="feat-badge">Featured</span>' : ""}<div class="tool-top"><div class="tool-icon">${t.icon}</div><div><div class="tool-name">${esc(t.name)}</div><div class="tool-cat">${esc(t.cat)}</div></div></div><div class="tool-desc">${esc(t.desc)}</div><div class="tool-foot"><span class="tbadge ${t.pricing}">${t.pricing}</span><span class="tool-rating"><span class="star">★</span> ${t.rating}</span><span class="visit">Visit →</span></div></a>`).join("\n");
const sm = /<!-- STATIC-TOOLS:START[^>]*-->\n[\s\S]*?\n<!-- STATIC-TOOLS:END -->/;
if (!sm.test(home)) throw new Error("STATIC-TOOLS markers not found in index.html");
home = home.replace(sm, m => m.split("\n")[0] + "\n" + cards + "\n<!-- STATIC-TOOLS:END -->");
const catSection = `<section class="cat-links" id="categories">
  <div class="section-title">Guides</div>
  <div class="chips">${GUIDES.map(g => `<a href="/${g.slug}">${esc(g.h1)}</a>`).join("")}</div>
  <div class="section-title" style="margin-top:1.25rem">Browse by category</div>
  <div class="chips">${cats.map(c => `<a href="/category/${slug(c)}">${esc(c)} (${byCat[c].length})</a>`).join("")}</div>
</section>

`;
const faqTag = '<section class="section faq" id="faq">';
if (!home.includes(faqTag)) throw new Error("FAQ section not found in index.html");
home = home.replace(faqTag, catSection + faqTag);
home = home.replace("</head>", `<style>${pageCss.match(/\.chips[\s\S]*?\.cat-links[^}]*}/)[0]}</style>\n</head>`);
home = home.replace(/(<strong id="totalCount">)[^<]*(<\/strong>)/, `$1${tools.length}$2`)
  .replace(/(<strong id="catCount">)[^<]*(<\/strong>)/, `$1${cats.length}$2`)
  .replace("<!-- TICKER -->", () => { const top = [...tools].sort(byRating).slice(0, 10); return [...top, ...top].map(t => `<div class="ticker-item"><span>${t.icon}</span>${esc(t.name)}</div>`).join(""); })
  .replace(/© \d{4} Ellnow/, `© ${YEAR} Ellnow`);
write("index.html", home);

// ---------- fonts (self-hosted) ----------
if (fs.existsSync(path.join(ROOT, "fonts"))) fs.cpSync(path.join(ROOT, "fonts"), path.join(OUT, "fonts"), { recursive: true });

// ---------- copy other root files ----------
const SKIP = new Set(["index.html", "fonts", "dist", "scripts", "node_modules", "vercel.json", "package.json", "package-lock.json", "README.md", "sitemap.xml", "sitemap.xml.xml", "llms.txt"]);
for (const f of fs.readdirSync(ROOT)) {
  if (SKIP.has(f) || f.startsWith(".")) continue;
  const p = path.join(ROOT, f);
  if (fs.statSync(p).isFile()) fs.copyFileSync(p, path.join(OUT, f));
}

// ---------- advertise page ----------
{
  const spot = tools.find(t => t.featured === "spotlight" && isFeatured(t));
  const catFeatured = Object.fromEntries(cats.map(c => [c, byCat[c].filter(isFeatured).length]));
  const full = cats.filter(c => catFeatured[c] >= ADVERTISE.categorySlots);
  const buy = (o, label) => `<a class="visit-btn" href="#book" onclick="pickPlan('${o === ADVERTISE.spotlight ? "spotlight" : "category"}')">${label}</a>`;
  const catOpts = cats.map(c => `<option value="${esc(c)}"${catFeatured[c] >= ADVERTISE.categorySlots ? " disabled" : ""}>${esc(c)}${catFeatured[c] >= ADVERTISE.categorySlots ? " (full)" : ""}</option>`).join("");
  const bookCfg = JSON.stringify({
    spotlight: { label: `${ADVERTISE.spotlight.name} ($${ADVERTISE.spotlight.price})`, url: ADVERTISE.spotlight.url, booked: !!spot },
    category: { label: `${ADVERTISE.category.name} ($${ADVERTISE.category.price})`, url: ADVERTISE.category.url, booked: false },
  });
  const body = `<div class="crumbs"><a href="/">Ellnow</a> › Advertise</div>
<h1>Advertise on Ellnow</h1>
<p class="lead">Put your AI tool in front of people who are choosing one. Every paid placement is labeled "Featured" and runs for 30 days. Paying never changes a tool's score.</p>
<div class="ad-grid">
  <div class="ad-card">
    <h3>${ADVERTISE.spotlight.name}</h3>
    <div class="ad-price">$${ADVERTISE.spotlight.price} <small>/ 30 days</small></div>
    <ul>
      <li>The one Spotlight slot at the top of the homepage tool list</li>
      <li>Top spot and Featured badge in your category</li>
      <li>Featured badge on your tool page</li>
    </ul>
    <p class="ad-status">${spot ? `Booked until ${esc(spot.featuredUntil || "further notice")}` : "Available now"}</p>
    ${buy(ADVERTISE.spotlight, `Book Spotlight · $${ADVERTISE.spotlight.price}`)}
  </div>
  <div class="ad-card">
    <h3>${ADVERTISE.category.name}</h3>
    <div class="ad-price">$${ADVERTISE.category.price} <small>/ 30 days</small></div>
    <ul>
      <li>Top of your category page and category filter</li>
      <li>Highlighted card with a Featured badge</li>
      <li>Up to ${ADVERTISE.categorySlots} tools per category</li>
    </ul>
    <p class="ad-status">${full.length ? `Full: ${esc(full.join(", "))}` : "Open in every category"}</p>
    ${buy(ADVERTISE.category, `Book Category Featured · $${ADVERTISE.category.price}`)}
  </div>
  <div class="ad-card">
    <h3>Fast-track review</h3>
    <div class="ad-price">$19 <small>one-time</small></div>
    <ul>
      <li>Reviewed within 48 hours</li>
      <li>Full refund if not approved</li>
      <li>A permanent standard listing</li>
    </ul>
    <p class="ad-status">Not listed yet? Start here.</p>
    <a class="visit-btn" href="/#submit">Submit a tool</a>
  </div>
</div>
<section class="book" id="book">
  <h2>Book a placement</h2>
  <p class="note" style="margin-top:0">Tell us which tool and placement you want. We'll confirm the start date by email${ADVERTISE.spotlight.url || ADVERTISE.category.url ? ". After you submit, you'll go to secure checkout" : " and send you a secure payment link. Nothing is charged until then"}.</p>
  <div class="book-grid">
    <label class="full">Placement
      <select id="bPlan" onchange="pickPlan(this.value)">
        <option value="spotlight">${ADVERTISE.spotlight.name}: $${ADVERTISE.spotlight.price} / 30 days${spot ? " (booked, join the waitlist)" : ""}</option>
        <option value="category">${ADVERTISE.category.name}: $${ADVERTISE.category.price} / 30 days</option>
      </select>
    </label>
    <label>Tool name<input type="text" id="bName" autocomplete="organization" /></label>
    <label>Tool website<input type="url" id="bUrl" placeholder="https://" /></label>
    <label id="bCatWrap" hidden>Category<select id="bCat"><option value="">Choose a category</option>${catOpts}</select></label>
    <label>Preferred start date<input type="date" id="bStart" /></label>
    <label>Your email<input type="email" id="bEmail" autocomplete="email" /></label>
    <label class="full">Anything else? (optional)<textarea id="bNotes" placeholder="For example: tool isn't listed yet, or a campaign you want to line up with"></textarea></label>
    <input type="text" id="bCompany" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0" />
  </div>
  <button id="bBtn" onclick="bookPlacement()">Request booking →</button>
  <div class="book-msg" id="bMsg" role="status"></div>
  <p class="note">By booking, you agree to the <a href="/terms">Listing Terms</a>. See <a href="/terms#not-accepted">what we don't accept</a>.</p>
</section>
<script>
const BOOK = ${bookCfg};
const BOOK_LOADED_AT = Date.now();
function pickPlan(p) {
  document.getElementById("bPlan").value = p;
  document.getElementById("bCatWrap").hidden = p !== "category";
}
function bookMsg(text, err) {
  const m = document.getElementById("bMsg");
  m.textContent = text; m.className = "book-msg" + (err ? " err" : ""); m.style.display = "block";
}
async function bookPlacement() {
  const v = id => document.getElementById(id).value.trim();
  const plan = v("bPlan");
  if (document.getElementById("bCompany").value || Date.now() - BOOK_LOADED_AT < 4000) { bookMsg("✓ Request received! We'll email you to confirm your start date."); return; }
  if (!v("bName") || !v("bUrl") || !v("bEmail")) { bookMsg("Please fill in the tool name, website and your email.", true); return; }
  if (!/^\\S+@\\S+\\.\\S+$/.test(v("bEmail"))) { bookMsg("Please enter a valid email address.", true); return; }
  if (plan === "category" && !v("bCat")) { bookMsg("Please choose a category.", true); return; }
  const btn = document.getElementById("bBtn");
  btn.disabled = true; btn.textContent = "Sending…";
  try {
    const res = await fetch("https://forminit.com/f/nbcomhc4z98", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ blocks: [
        { type: "sender", properties: { email: v("bEmail") } },
        { type: "text", name: "listing_type", value: "featured: " + BOOK[plan].label },
        { type: "text", name: "tool_name", value: v("bName") },
        { type: "text", name: "tool_url", value: v("bUrl") },
        { type: "text", name: "category", value: plan === "category" ? v("bCat") : "(homepage spotlight)" },
        { type: "text", name: "start_date", value: v("bStart") || "as soon as possible" },
        { type: "text", name: "description", value: v("bNotes") || "-" }
      ] })
    });
    if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.message || "Something went wrong. Please try again, or email hello@ellnow.com."); }
    ["bName","bUrl","bStart","bEmail","bNotes"].forEach(id => document.getElementById(id).value = "");
    if (BOOK[plan].url && !BOOK[plan].booked) {
      bookMsg("✓ Request received! Taking you to secure checkout…");
      setTimeout(() => { window.location.href = BOOK[plan].url; }, 1500);
    } else {
      bookMsg("✓ Request received! We'll check your tool and email you within 2 business days with your start date and a secure payment link.");
    }
  } catch (e) {
    bookMsg(e.message && e.message !== "Failed to fetch" ? e.message : "Network error. Please check your connection and try again.", true);
  } finally {
    btn.disabled = false; btn.textContent = "Request booking →";
  }
}
if (location.hash === "#book-category") { pickPlan("category"); document.getElementById("book").scrollIntoView(); }
</script>
<h2>How it works</h2>
<ul class="lead">
  <li>Your tool needs to be listed on Ellnow, or approved through Fast-track, before a placement starts.</li>
  <li>Book with the form above. We confirm the start date by email, then you pay. The placement runs for 30 days and then ends on its own. There's no subscription.</li>
  <li>Featured links are marked as sponsored, as search engines require for paid links.</li>
  <li>We don't sell placements to tools on our <a href="/terms#not-accepted">not-accepted list</a>. If we can't run your placement, you get a full refund.</li>
</ul>
<p class="note">Ellnow is a new, growing directory, and prices reflect that. Questions? Email <a href="mailto:hello@ellnow.com">hello@ellnow.com</a>. Placements are covered by the <a href="/terms">Listing Terms</a>.</p>`;
  write("advertise.html", shell({ title: "Advertise on Ellnow | Featured AI tool placements", description: `Feature your AI tool on Ellnow: Homepage Spotlight $${ADVERTISE.spotlight.price} or Category Featured $${ADVERTISE.category.price} for 30 days, clearly labeled.`, canonical: `${SITE}/advertise`, body, jsonld: [crumbsLd([["Ellnow", SITE + "/"], ["Advertise", SITE + "/advertise"]])] }));
}

const guideUrl = g => `${SITE}/${g.slug}`;
for (const g of GUIDES) {
  const poolNames = g.pool || [...new Set(g.groups.flatMap(x => x.names))];
  const list = g.pool === "category" ? byCat[g.cat].filter(t => !(g.exclude || []).includes(t.name)) : poolNames.map(n => { const t = tools.find(x => x.name === n); if (!t) throw new Error(`guide ${g.slug}: tool "${n}" not found`); return t; });
  const byName = Object.fromEntries(list.map(t => [t.name, t]));
  for (const grp of g.groups) for (const n of grp.names) if (!byName[n]) throw new Error(`guide ${g.slug}: tool "${n}" not found in ${g.cat}`);
  const free = list.filter(t => t.pricing !== "paid");
  const faq = g.faq(list, free);
  const body = `<div class="crumbs"><a href="/">Ellnow</a> › ${esc(g.h1)}</div>
<h1>${esc(g.h1)}</h1>
<p class="lead">${esc(g.lead(list.length))}</p>
<p class="note">Scores are Ellnow's editor's scores out of 5, not user reviews. Pricing is as listed by Ellnow, so confirm current prices on each tool's site. Some links may be affiliate links; see our <a href="/terms#scores">Terms</a>.</p>
${g.groups.map(grp => `<h2>${esc(grp.h)}</h2>
<p>${esc(grp.why)}</p>
<table class="list">
  <tr><th>Tool</th><th class="hide-sm">What it does</th><th>Pricing</th><th>Score</th></tr>
${grp.names.map(n => byName[n]).map(t => `  <tr><td><a href="/tools/${t.slug}">${esc(t.name)}</a></td><td class="hide-sm">${esc(t.desc)}</td><td>${pricingText(t.pricing)}</td><td>${score(t.rating)}</td></tr>`).join("\n")}
</table>`).join("\n")}
<h2>All ${list.length} ${esc(g.noun)} compared</h2>
<table class="list">
  <tr><th>Tool</th><th class="hide-sm">What it does</th><th>Pricing</th><th>Score</th></tr>
${[...list].sort(byRating).map(t => `  <tr><td><a href="/tools/${t.slug}">${esc(t.name)}</a>${isFeatured(t) ? '<span class="feat-pill">Featured</span>' : ""}</td><td class="hide-sm">${esc(t.desc)}</td><td>${pricingText(t.pricing)}</td><td>${score(t.rating)}</td></tr>`).join("\n")}
</table>
<h2>Frequently asked questions</h2>
${faq.map(([q, a]) => `<h3>${esc(q)}</h3>\n<p>${esc(a)}</p>`).join("\n")}
<p class="note">See every tool in the <a href="/category/${slug(g.cat)}">${esc(catTitle(g.cat))}</a> category, or browse <a href="/">all ${tools.length} AI tools</a>.</p>
<h2>More categories</h2>
${catChips(g.cat)}`;
  write(`${g.slug}.html`, shell({
    title: `${g.h1}: ${list.length} tools compared | Ellnow`,
    description: g.metaDesc(list.length),
    canonical: guideUrl(g),
    body,
    jsonld: [
      { "@context": "https://schema.org", "@type": "ItemList", name: g.h1, numberOfItems: list.length,
        itemListElement: [...list].sort(byRating).map((t, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/tools/${t.slug}`, name: t.name })) },
      { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
      crumbsLd([["Ellnow", SITE + "/"], [g.h1, guideUrl(g)]])
    ]
  }));
}

// ---------- sitemap ----------
const urls = [[SITE + "/", "1.0"], [SITE + "/advertise", "0.5"], ...GUIDES.map(g => [guideUrl(g), "0.9"]), ...cats.map(c => [`${SITE}/category/${slug(c)}`, "0.8"]), ...tools.map(t => [`${SITE}/tools/${t.slug}`, "0.6"])];
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, p]) => `  <url><loc>${u}</loc><lastmod>${TODAY}</lastmod><priority>${p}</priority></url>`).join("\n")}
</urlset>
`);

// ---------- llms.txt ----------
write("llms.txt", `# Ellnow

> Ellnow (ellnow.com) is a free directory of ${tools.length} AI tools across ${cats.length} categories. Each listing shows what the tool does, whether it is free, freemium or paid, and an editor's score. New tools are added weekly.

Ellnow lists tools people can sign up for and use directly. Each product is listed once; duplicate or copycat listings are not accepted. Scores are editor's scores, not user reviews. Some outbound links are affiliate links; they do not affect listings or scores.

## Main pages

- [Ellnow home and full tool list](${SITE}/): all tools, searchable and filterable by category and pricing
- [FAQ](${SITE}/#faq): answers to common questions, such as the best AI video, image, writing, coding and voice tools
- [Submit a tool](${SITE}/#submit): how AI tool makers can request a listing

## Guides

${GUIDES.map(g => `- [${g.h1}](${guideUrl(g)}): ${g.cat} tools grouped by use case`).join("\n")}

## Categories

${cats.map(c => `- [Best ${catTitle(c)}](${SITE}/category/${slug(c)}): ${byCat[c].length} tools. Top-rated: ${[...byCat[c]].sort(byRating).slice(0, 4).map(t => t.name).join(", ")}`).join("\n")}

## Optional

- [Sitemap](${SITE}/sitemap.xml): every tool page is at ${SITE}/tools/<tool-name>
- Contact: hello@ellnow.com
`);

console.log(`Built ${tools.length} tool pages, ${cats.length} category pages, ${urls.length} sitemap URLs into dist/`);
