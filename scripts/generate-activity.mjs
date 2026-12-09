import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const USERNAME = process.env.GITHUB_USERNAME || "RimunAce";
const TOKEN = process.env.GITHUB_TOKEN || "";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, "..", "assets");

const THEMES = {
  dark: {
    canvas: "#090B10",
    surface: "#151923",
    primary: "#F2F3F6",
    secondary: "#AEB5C4",
    accent: "#C9B780",
    border: "rgba(255,255,255,0.14)",
    rule: "rgba(255,255,255,0.10)",
    dotMuted: "#687387",
    barTrack: "rgba(255,255,255,0.08)",
    langPalette: ["#C9B780", "#7B93B2", "#7FA695", "#B88B72", "#AEB5C4", "#687387"],
  },
  light: {
    canvas: "#F8F7F4",
    surface: "#FFFFFF",
    primary: "#11141C",
    secondary: "#475063",
    accent: "#755E22",
    border: "rgba(17,20,28,0.12)",
    rule: "rgba(17,20,28,0.10)",
    dotMuted: "#8992A3",
    barTrack: "rgba(17,20,28,0.08)",
    langPalette: ["#755E22", "#3B5978", "#3A6B5C", "#8A563C", "#5B6475", "#8992A3"],
  },
};

function buildHeaders() {
  const headers = {
    "User-Agent": "RimunAce-Profile-Observatory",
    Accept: "application/vnd.github+json",
  };
  if (TOKEN) {
    headers.Authorization = `Bearer ${TOKEN}`;
  }
  return headers;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: buildHeaders() });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`GitHub API ${res.status} for ${url}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeText(value) {
  return String(value ?? "")
    .replace(/\u2014/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(text, maxLen = 48) {
  const clean = sanitizeText(text);
  if (!clean) return "No description provided.";
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3).trimEnd()}...`;
}

function formatDate(iso) {
  if (!iso) return "unknown";
  return String(iso).slice(0, 10);
}

function computeLanguageMix(languageMaps) {
  const totals = new Map();
  let grandTotal = 0;

  for (const langMap of languageMaps) {
    for (const [lang, bytes] of Object.entries(langMap)) {
      if (typeof bytes !== "number" || bytes <= 0) continue;
      totals.set(lang, (totals.get(lang) || 0) + bytes);
      grandTotal += bytes;
    }
  }

  if (grandTotal === 0) {
    return [];
  }

  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, 5);
  const restBytes = sorted.slice(5).reduce((sum, [, bytes]) => sum + bytes, 0);

  const items = top.map(([name, bytes]) => ({
    name,
    bytes,
    pct: (bytes / grandTotal) * 100,
  }));

  if (restBytes > 0 && (restBytes / grandTotal) * 100 > 0.5) {
    items.push({
      name: "Other",
      bytes: restBytes,
      pct: (restBytes / grandTotal) * 100,
    });
  }

  return items;
}

function renderActivitySvg(mode, data) {
  const theme = THEMES[mode];
  const { recentRepos, languages, activeCount, totalPublicRepos, syncedDate } = data;

  const barX = 496;
  const barY = 80;
  const barW = 376;
  const barH = 9;

  // Compute exact integer-rounded bar segments summing to barW without gaps or overflow
  const totalShownBytes = languages.reduce((sum, item) => sum + item.bytes, 0);
  const barSegments = [];
  let cursorX = barX;
  for (let i = 0; i < languages.length; i += 1) {
    const isLast = i === languages.length - 1;
    const rawW = totalShownBytes > 0 ? Math.round((languages[i].bytes / totalShownBytes) * barW) : 0;
    const width = isLast ? Math.max(0, barX + barW - cursorX) : Math.max(2, rawW);
    barSegments.push({
      x: cursorX,
      width,
      color: theme.langPalette[i % theme.langPalette.length],
    });
    cursorX += width;
  }

  const repoRowsMarkup =
    recentRepos.length === 0
      ? `<text class="sans" x="28" y="96" font-size="13" fill="${theme.secondary}">No recent public repositories found.</text>`
      : recentRepos
          .map((repo, idx) => {
            const y = 86 + idx * 38;
            const dotFill = idx === 0 ? theme.accent : theme.dotMuted;
            const metaParts = [repo.language || "Text", formatDate(repo.pushed_at)];
            const metaText = escapeXml(metaParts.join(" · "));
            const nameText = escapeXml(repo.name);
            const descText = escapeXml(truncate(repo.description, 48));

            return `
    <g>
      <circle cx="33" cy="${y - 4}" r="2.8" fill="${dotFill}" />
      <text class="sans" x="45" y="${y}" font-size="13.5" font-weight="600" fill="${theme.primary}">${nameText}</text>
      <text class="mono" x="452" y="${y}" font-size="11" text-anchor="end" fill="${theme.secondary}">${metaText}</text>
      <text class="sans" x="45" y="${y + 16}" font-size="11.5" fill="${theme.secondary}">${descText}</text>
    </g>`;
          })
          .join("");

  const barMarkup =
    languages.length === 0
      ? `<text class="sans" x="${barX}" y="116" font-size="13" fill="${theme.secondary}">No language data available.</text>`
      : `
    <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4.5" fill="${theme.barTrack}" />
    <g clip-path="url(#bar-clip)">
      <g class="bar-reveal">
        ${barSegments
          .map(
            (seg) =>
              `<rect x="${seg.x}" y="${barY}" width="${seg.width}" height="${barH}" fill="${seg.color}" />`
          )
          .join("\n        ")}
      </g>
    </g>
    ${languages
      .map((lang, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const colX = col === 0 ? 496 : 696;
        const pctX = col === 0 ? 672 : 872;
        const rowY = 122 + row * 28;
        const swatchColor = theme.langPalette[idx % theme.langPalette.length];
        return `
    <g>
      <rect x="${colX}" y="${rowY - 9}" width="10" height="10" rx="2.5" fill="${swatchColor}" />
      <text class="sans" x="${colX + 18}" y="${rowY}" font-size="12.5" font-weight="500" fill="${theme.primary}">${escapeXml(lang.name)}</text>
      <text class="mono" x="${pctX}" y="${rowY}" font-size="11.5" text-anchor="end" fill="${theme.secondary}">${lang.pct.toFixed(1)}%</text>
    </g>`;
      })
      .join("")}`;

  const titleId = `activity-${mode}-title`;
  const descId = `activity-${mode}-desc`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 256" width="900" height="256" role="img" aria-labelledby="${titleId} ${descId}">
  <title id="${titleId}">Live Observatory for ${escapeXml(USERNAME)}</title>
  <desc id="${descId}">Recently pushed public repositories and language share across active repositories, synced ${escapeXml(syncedDate)} UTC.</desc>
  <defs>
    <clipPath id="card-clip">
      <rect x="1" y="1" width="898" height="254" rx="12" />
    </clipPath>
    <clipPath id="bar-clip">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4.5" />
    </clipPath>
    <linearGradient id="panel-grad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${theme.canvas}" />
      <stop offset="100%" stop-color="${theme.surface}" />
    </linearGradient>
  </defs>
  <style>
    .sans {
      font-family: 'Manrope', 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif;
    }
    .mono {
      font-family: 'IBM Plex Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;
    }
    .sync-pulse {
      transform-origin: 868px 28px;
      animation: sync-glow 3.4s ease-out infinite;
    }
    .bar-reveal {
      transform-origin: ${barX}px ${barY + barH / 2}px;
      animation: expand-bar 0.9s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    @keyframes sync-glow {
      0% { transform: scale(1); opacity: 0.65; }
      75% { transform: scale(2.4); opacity: 0; }
      100% { transform: scale(2.4); opacity: 0; }
    }
    @keyframes expand-bar {
      from { transform: scaleX(0.02); }
      to { transform: scaleX(1); }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
      }
      .sync-pulse {
        opacity: 0.25;
        transform: scale(1.6);
      }
      .bar-reveal {
        transform: scaleX(1);
      }
    }
  </style>

  <g clip-path="url(#card-clip)">
    <rect x="0" y="0" width="900" height="256" fill="url(#panel-grad)" />

    <!-- Top status bar -->
    <text class="mono" x="28" y="32" font-size="11" letter-spacing="1.2" fill="${theme.secondary}">◈ LIVE OBSERVATORY</text>
    <text class="mono" x="854" y="32" font-size="11" text-anchor="end" fill="${theme.secondary}">Synced ${escapeXml(syncedDate)} UTC</text>
    <circle class="sync-pulse" cx="868" cy="28" r="3.5" fill="${theme.accent}" />
    <circle cx="868" cy="28" r="3.5" fill="${theme.accent}" />

    <line x1="28" y1="46" x2="872" y2="46" stroke="${theme.rule}" stroke-width="1" />
    <line x1="472" y1="56" x2="472" y2="234" stroke="${theme.rule}" stroke-width="1" />

    <!-- Left panel: Recently pushed repositories -->
    <text class="mono" x="28" y="64" font-size="10.5" letter-spacing="1.1" fill="${theme.secondary}">RECENTLY PUSHED</text>
    ${repoRowsMarkup}

    <!-- Right panel: Language mix across active repositories -->
    <text class="mono" x="496" y="64" font-size="10.5" letter-spacing="1.1" fill="${theme.secondary}">LANGUAGE MIX (ACTIVE REPOS)</text>
    ${barMarkup}
    <text class="mono" x="496" y="224" font-size="11" fill="${theme.secondary}">${activeCount} active public repos · ${totalPublicRepos} public total · daily sync</text>
  </g>

  <rect x="1" y="1" width="898" height="254" rx="12" fill="none" stroke="${theme.border}" stroke-width="1" />
</svg>
`;
}

async function main() {
  const repos = await fetchJson(
    `https://api.github.com/users/${encodeURIComponent(USERNAME)}/repos?per_page=100&sort=pushed&type=owner`
  );

  if (!Array.isArray(repos)) {
    throw new Error("Expected an array of repositories from GitHub API.");
  }

  const totalPublicRepos = repos.length;
  const activeRepos = repos
    .filter((repo) => !repo.fork && !repo.archived && repo.name.toLowerCase() !== USERNAME.toLowerCase())
    .sort((a, b) => new Date(b.pushed_at) - new Date(a.pushed_at));

  const recentRepos = activeRepos.slice(0, 4);

  const languageMaps = await Promise.all(
    activeRepos.map((repo) => fetchJson(repo.languages_url))
  );
  const languages = computeLanguageMix(languageMaps);
  const syncedDate = new Date().toISOString().slice(0, 10);

  const payload = {
    recentRepos,
    languages,
    activeCount: activeRepos.length,
    totalPublicRepos,
    syncedDate,
  };

  await writeFile(path.join(ASSETS_DIR, "activity-dark.svg"), renderActivitySvg("dark", payload), "utf8");
  await writeFile(path.join(ASSETS_DIR, "activity-light.svg"), renderActivitySvg("light", payload), "utf8");

  console.log(
    `Generated activity-dark.svg and activity-light.svg (${recentRepos.length} recent repos, ${languages.length} languages, ${activeRepos.length}/${totalPublicRepos} active/total).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
